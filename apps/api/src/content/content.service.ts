import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import { ApiToken, HiddenTarget, Note, NoteCategory, Prompt, Skill, Todo, User, UserHiddenPublic, Visibility } from '../entities';
import { sha256Hex } from '../common/crypto';
import { normalizeScopes } from '../common/api-scopes';
import { ContentReorderEntry } from './dto';

export type ContentKind = 'prompt' | 'skill' | 'note' | 'todo';
type Row = { id: number; visibility: Visibility; ownerId: number | null; sort: number; title: string };

/**
 * prompts/skills/notes/todos 共用权限逻辑（后端强制，不靠前端）：
 * - 默认私有（owner_id=本人）；只有管理员可建/改公共（public 时 owner_id=NULL），普通用户建公共 403。
 * - 列表：访客只看公共，登录看公共+自己私有，再扣掉个人隐藏（user_hidden_public，只影响自己）。
 * - 他人私有与不存在统一 404（不泄露存在性）；公共内容人人可见，普通用户写公共明确 403。
 */
@Injectable()
export class ContentService {
  constructor(
    @InjectRepository(Prompt) private prompts: Repository<Prompt>,
    @InjectRepository(Skill) private skills: Repository<Skill>,
    @InjectRepository(Note) private notes: Repository<Note>,
    @InjectRepository(Todo) private todos: Repository<Todo>,
    @InjectRepository(UserHiddenPublic) private hidden: Repository<UserHiddenPublic>,
    @InjectRepository(NoteCategory) private categories: Repository<NoteCategory>,
    @InjectRepository(ApiToken) private apiTokens: Repository<ApiToken>,
    @Optional() private ds?: DataSource,
  ) {}

  /** 批量写入事务化：中途失败全回滚，不留整理一半的状态（无 DataSource 的单测走直写） */
  private async tx<T>(fn: (m: EntityManager | null) => Promise<T>): Promise<T> {
    return this.ds ? this.ds.transaction(fn) : fn(null);
  }
  private repoTx(kind: ContentKind, m: EntityManager | null): Repository<any> {
    if (!m) return this.repo(kind);
    return m.getRepository({ prompt: Prompt, skill: Skill, note: Note, todo: Todo }[kind]);
  }

  private repo(kind: ContentKind): Repository<any> {
    return { prompt: this.prompts, skill: this.skills, note: this.notes, todo: this.todos }[kind];
  }
  private visibleTo(row: Row, user: User | null) {
    return row.visibility === 'public' || (user != null && row.ownerId === user.id);
  }
  private assertCanCreateVisibility(user: User, v: Visibility) {
    if (v === 'public' && user.role !== 'admin') throw new ForbiddenException('只有管理员可以创建公共内容');
  }
  private assertCanManage(row: Row, user: User, viaToken = false) {
    // API token 只能动自己的私有内容：公共内容（含管理员的）一律不碰
    if (viaToken && row.visibility === 'public')
      throw new ForbiddenException('API token 不能修改或删除公共内容');
    if (row.visibility === 'public') {
      if (user.role !== 'admin') throw new ForbiddenException('只有管理员可以修改公共内容');
    } else if (row.ownerId !== user.id) throw new NotFoundException('不存在');
  }
  private async getVisible(kind: ContentKind, user: User | null, id: number): Promise<any> {
    const row = await this.repo(kind).findOne({ where: { id } });
    if (!row || !this.visibleTo(row, user)) throw new NotFoundException('不存在');
    return row;
  }
  /** DTO -> 实体字段：日期字符串转 Date，空字符串转 null，未传字段不覆盖 */
  private fields(dto: Record<string, any>): Record<string, any> {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(dto)) {
      if (v === undefined || k === 'visibility') continue;
      if (k === 'remindAt' || k === 'dueAt' || k === 'lastVerifiedAt') out[k] = v ? new Date(v) : null;
      else if (k === 'title') out[k] = String(v).trim();
      else out[k] = v === '' ? null : v;
    }
    return out;
  }

  /** MySQL tinyint(1) 经驱动可能回 0/1，统一成布尔再出接口 */
  private serialize(kind: ContentKind, row: any) {
    if (!row) return row;
    if (kind === 'note') row.pinned = !!row.pinned;
    if (kind === 'todo') row.done = !!row.done;
    return row;
  }

  async list(kind: ContentKind, user: User | null, q?: string) {
    const where = user
      ? [{ visibility: 'public' as Visibility }, { ownerId: user.id }]
      : [{ visibility: 'public' as Visibility }];
    let rows: any[] = await this.repo(kind).find({ where, order: { sort: 'ASC', id: 'ASC' } });
    if (user) {
      const hs = await this.hidden.find({ where: { userId: user.id, targetType: kind as HiddenTarget } });
      const hiddenIds = new Set(hs.map((h) => h.targetId));
      rows = rows.filter((r) => !hiddenIds.has(r.id));
    }
    if (q?.trim()) {
      const needle = q.trim().toLowerCase();
      rows = rows.filter((r) => [r.title, r.name, r.content, r.description, r.tags, r.category]
        .some((s) => typeof s === 'string' && s.toLowerCase().includes(needle)));
    }
    if (kind === 'note') rows.sort((a, b) => Number(b.pinned ?? 0) - Number(a.pinned ?? 0) || a.sort - b.sort || a.id - b.id);
    if (kind === 'todo') rows.sort((a, b) => Number(a.done ?? 0) - Number(b.done ?? 0) || a.sort - b.sort || a.id - b.id);
    return rows.map((r) => this.serialize(kind, r));
  }

  async get(kind: ContentKind, user: User | null, id: number) {
    return this.serialize(kind, await this.getVisible(kind, user, id));
  }

  async create(kind: ContentKind, user: User, dto: Record<string, any>, viaToken = false) {
    const visibility: Visibility = dto.visibility ?? 'private';
    // 知识库条目含家庭实验室等私有细节：一律私有，去掉公共切换（存量公共条目可转私有，不可新建/转公共）
    if (kind === 'note' && visibility === 'public')
      throw new ForbiddenException('知识库条目只能私有，不能设为公共');
    if (viaToken && visibility === 'public')
      throw new ForbiddenException('API token 写入的内容只能私有，不能设为公共');
    if (kind === 'note') await this.assertNoteRefs(user, dto);
    this.assertCanCreateVisibility(user, visibility);
    const ownerId = visibility === 'public' ? null : user.id;
    const repo = this.repo(kind);
    const max = (await repo.maximum('sort', visibility === 'public' ? { visibility } : { ownerId: user.id })) ?? -1;
    return this.serialize(kind, await repo.save(repo.create({ ...this.fields(dto), visibility, ownerId, sort: max + 1 })));
  }

  async update(kind: ContentKind, user: User, id: number, dto: Record<string, any>, viaToken = false) {
    const row = await this.getVisible(kind, user, id);
    this.assertCanManage(row, user, viaToken);
    if (viaToken && dto.visibility === 'public')
      throw new ForbiddenException('API token 写入的内容只能私有，不能设为公共');
    if (kind === 'note' && dto.visibility === 'public')
      throw new ForbiddenException('知识库条目只能私有，不能设为公共');
    if (kind === 'note') await this.assertNoteRefs(user, dto, id);
    if (dto.visibility && dto.visibility !== row.visibility) {
      this.assertCanCreateVisibility(user, dto.visibility);
      row.visibility = dto.visibility;
      // 公共 owner 置空；转私有归当前管理员本人，避免无主私有行
      row.ownerId = dto.visibility === 'public' ? null : user.id;
    }
    Object.assign(row, this.fields(dto));
    return this.serialize(kind, await this.repo(kind).save(row));
  }

  async remove(kind: ContentKind, user: User, id: number, viaToken = false) {
    const row = await this.getVisible(kind, user, id);
    this.assertCanManage(row, user, viaToken);
    await this.repo(kind).remove(row);
    return { ok: true };
  }

  async reorder(kind: ContentKind, user: User, entries: ContentReorderEntry[], viaToken = false) {
    // 逐项校验归属后再写，任一越权整批拒绝（拖拽跨可见性是越权高发点）
    const rows: any[] = [];
    for (const e of entries) {
      const row = await this.getVisible(kind, user, e.id);
      this.assertCanManage(row, user, viaToken);
      rows.push([row, e.sort]);
    }
    for (const [row, sort] of rows) { row.sort = sort; await this.repo(kind).save(row); }
    return { ok: true };
  }

  async setHidden(kind: ContentKind, user: User, id: number, hide: boolean) {
    const row = await this.getVisible(kind, user, id);
    if (row.visibility !== 'public') throw new BadRequestException('只能隐藏公共内容，私有内容请直接删除');
    const targetType = kind as HiddenTarget;
    if (hide) {
      const exist = await this.hidden.findOne({ where: { userId: user.id, targetType, targetId: id } });
      if (!exist) await this.hidden.save(this.hidden.create({ userId: user.id, targetType, targetId: id }));
    } else {
      await this.hidden.delete({ userId: user.id, targetType, targetId: id });
    }
    return { ok: true, hidden: hide };
  }

  /* ================= 知识库（notes 升级） ================= */

  /** 笔记引用校验：分类必须归本人；sourcePath 在本人范围内唯一 */
  private async assertNoteRefs(user: User, dto: Record<string, any>, selfId?: number) {
    if (dto.categoryId != null) {
      const cat = await this.categories.findOne({ where: { id: dto.categoryId } });
      if (!cat || cat.ownerId !== user.id) throw new BadRequestException('分类不存在');
    }
    if (dto.sourcePath) {
      const exist = await this.notes.findOne({ where: { ownerId: user.id, sourcePath: dto.sourcePath } });
      if (exist && exist.id !== selfId) throw new BadRequestException('sourcePath 已存在，请用导入接口更新');
    }
  }

  private noteSummary(row: any) {
    const { content, ...rest } = row;
    const plain = String(content ?? '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[#>*`_~|[\]()!-]/g, ' ')
      .replace(/\s+/g, ' ').trim();
    return { ...rest, excerpt: plain.slice(0, 200) };
  }

  /**
   * 知识库列表：服务端筛选 categoryId（数字/ none 未分类）/ tag / q。
   * 默认只回摘要（excerpt），full=1 回全文（备份导出用，兼容旧路径）。
   * 可见范围与 list 一致：公共 + 自己私有 - 个人隐藏。
   */
  async listNotes(user: User | null, opts: { q?: string; categoryId?: string; tag?: string; full?: boolean } = {}) {
    let rows = await this.list('note', user, opts.q);
    if (opts.categoryId === 'none') rows = rows.filter((r: any) => r.categoryId == null);
    else if (opts.categoryId) {
      const cid = parseInt(opts.categoryId, 10);
      // 选父分类时含全部子分类条目
      const ids = new Set<number>([cid]);
      if (user) {
        const cats = await this.categories.find({ where: { ownerId: user.id } });
        let grew = true;
        while (grew) {
          grew = false;
          for (const c of cats)
            if (c.parentId != null && ids.has(c.parentId) && !ids.has(c.id)) { ids.add(c.id); grew = true; }
        }
      }
      rows = rows.filter((r: any) => r.categoryId != null && ids.has(r.categoryId));
    }
    if (opts.tag?.trim()) {
      const tag = opts.tag.trim().toLowerCase();
      rows = rows.filter((r: any) =>
        String(r.tags ?? '').split(/[,，、\s]+/).some((t: string) => t.trim().toLowerCase() === tag));
    }
    return opts.full ? rows : rows.map((r: any) => this.noteSummary(r));
  }

  /* ---- 分类树 ---- */
  private async ownCategories(user: User): Promise<NoteCategory[]> {
    return this.categories.find({ where: { ownerId: user.id }, order: { sort: 'ASC', id: 'ASC' } });
  }
  private async getOwnCategory(user: User, id: number): Promise<NoteCategory> {
    const cat = await this.categories.findOne({ where: { id } });
    if (!cat || cat.ownerId !== user.id) throw new NotFoundException('分类不存在');
    return cat;
  }
  /** 节点深度（根=1）；同时防环：链上出现重复即报错 */
  private depthOf(cat: NoteCategory, byId: Map<number, NoteCategory>): number {
    let depth = 1;
    const seen = new Set<number>([cat.id]);
    let cur = cat;
    while (cur.parentId != null) {
      if (seen.has(cur.parentId)) throw new BadRequestException('分类树存在环');
      seen.add(cur.parentId);
      const parent = byId.get(cur.parentId);
      if (!parent) break;
      depth++;
      cur = parent;
    }
    return depth;
  }
  private subtreeHeight(cat: NoteCategory, all: NoteCategory[]): number {
    const kids = all.filter((c) => c.parentId === cat.id);
    return kids.length ? 1 + Math.max(...kids.map((k) => this.subtreeHeight(k, all))) : 1;
  }
  private async assertCategoryParent(user: User, parentId: number | null, self?: NoteCategory) {
    if (parentId == null) return;
    const parent = await this.getOwnCategory(user, parentId);
    const all = await this.ownCategories(user);
    const byId = new Map(all.map((c) => [c.id, c]));
    if (self) {
      // 不能挂到自己或自己的子孙下（防环）
      let cur: NoteCategory | undefined = parent;
      const seen = new Set<number>();
      while (cur) {
        if (cur.id === self.id) throw new BadRequestException('不能把分类移动到自己或子分类下');
        if (seen.has(cur.id)) throw new BadRequestException('分类树存在环');
        seen.add(cur.id);
        cur = cur.parentId != null ? byId.get(cur.parentId) : undefined;
      }
      if (this.depthOf(parent, byId) + this.subtreeHeight(self, all) > 10)
        throw new BadRequestException('分类层级不能超过 10 层');
    } else if (this.depthOf(parent, byId) >= 10) {
      throw new BadRequestException('分类层级不能超过 10 层');
    }
  }

  async listCategories(user: User) {
    const all = await this.ownCategories(user);
    const notes = await this.notes.find({ where: { ownerId: user.id } });
    const counts = new Map<number, number>();
    for (const n of notes) if (n.categoryId != null) counts.set(n.categoryId, (counts.get(n.categoryId) ?? 0) + 1);
    type Node = NoteCategory & { noteCount: number; children: Node[] };
    const nodes = new Map<number, Node>(all.map((c) => [c.id, { ...c, noteCount: counts.get(c.id) ?? 0, children: [] }]));
    const roots: Node[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentId != null ? nodes.get(node.parentId) : undefined;
      if (parent) parent.children.push(node);
      else roots.push(node); // 孤儿兜底到根层不丢数据
    }
    const sortTree = (list: Node[]) => {
      list.sort((a, b) => a.sort - b.sort || a.id - b.id);
      list.forEach((n) => sortTree(n.children));
    };
    sortTree(roots);
    return roots;
  }

  async createCategory(user: User, dto: { name: string; parentId?: number | null }) {
    const parentId = dto.parentId ?? null;
    await this.assertCategoryParent(user, parentId);
    const siblings = (await this.ownCategories(user)).filter((c) => (c.parentId ?? null) === parentId);
    const sort = siblings.length ? Math.max(...siblings.map((c) => c.sort)) + 1 : 0;
    return this.categories.save(this.categories.create({
      ownerId: user.id, parentId, name: dto.name.trim(), sort,
    }));
  }

  async updateCategory(user: User, id: number, dto: { name?: string; parentId?: number | null; sort?: number }) {
    const cat = await this.getOwnCategory(user, id);
    if (dto.parentId !== undefined && dto.parentId !== cat.parentId) {
      await this.assertCategoryParent(user, dto.parentId, cat);
      cat.parentId = dto.parentId;
    }
    if (dto.name !== undefined) cat.name = dto.name.trim();
    if (dto.sort !== undefined) cat.sort = dto.sort;
    return this.categories.save(cat);
  }

  async removeCategory(user: User, id: number) {
    const cat = await this.getOwnCategory(user, id);
    const all = await this.ownCategories(user);
    // 子分类提升到上一层，条目变未分类，都不丢数据
    for (const child of all.filter((c) => c.parentId === id)) {
      child.parentId = cat.parentId ?? null;
      await this.categories.save(child);
    }
    const notes = await this.notes.find({ where: { ownerId: user.id, categoryId: id } });
    for (const n of notes) { n.categoryId = null; await this.notes.save(n); }
    await this.categories.remove(cat);
    return { ok: true };
  }

  /** 按路径找/建分类链（如 基础设施/家庭服务器），同父同名复用 */
  private async ensureCategoryPath(user: User, path: string, m?: EntityManager | null): Promise<number | null> {
    const parts = path.split('/').map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return null;
    if (parts.length > 10) throw new BadRequestException('分类路径不能超过 10 层');
    const cats = m ? m.getRepository(NoteCategory) : this.categories;
    let parentId: number | null = null;
    for (const name of parts.slice(0, 10)) {
      const all = await cats.find({ where: { ownerId: user.id } });
      const exist = all.find((c) => (c.parentId ?? null) === parentId && c.name === name);
      if (exist) { parentId = exist.id; continue; }
      const siblings = all.filter((c) => (c.parentId ?? null) === parentId);
      const sort = siblings.length ? Math.max(...siblings.map((c) => c.sort)) + 1 : 0;
      const created: NoteCategory = await cats.save(cats.create({
        ownerId: user.id, parentId, name: name.slice(0, 128), sort,
      }));
      parentId = created.id;
    }
    return parentId;
  }

  /* ---- 批量导入（sourcePath 去重更新） ---- */
  async importNotes(user: User, entries: Array<Record<string, any>>) {
    return this.tx(async (m) => {
    const notes = this.repoTx('note', m);
    let created = 0; let updated = 0;
    const ids: number[] = [];
    for (const e of entries) {
      const categoryId = e.categoryPath ? await this.ensureCategoryPath(user, String(e.categoryPath), m) : undefined;
      const exist = await notes.findOne({ where: { ownerId: user.id, sourcePath: e.sourcePath } });
      const fields: Record<string, any> = {
        title: String(e.title).trim(), content: e.content,
        tags: e.tags ? String(e.tags) : null,
        pinned: !!e.pinned,
        lastVerifiedAt: e.lastVerifiedAt ? new Date(e.lastVerifiedAt) : new Date(),
        sourcePath: e.sourcePath,
      };
      if (categoryId !== undefined) fields.categoryId = categoryId;
      if (exist) {
        Object.assign(exist, fields, { visibility: 'private' as Visibility, ownerId: user.id });
        await notes.save(exist);
        updated++; ids.push(exist.id);
      } else {
        const max = (await notes.maximum('sort', { ownerId: user.id })) ?? -1;
        const row = await notes.save(notes.create({
          ...fields, categoryId: categoryId ?? null,
          visibility: 'private' as Visibility, ownerId: user.id, sort: max + 1,
        } as Partial<Note>));
        created++; ids.push(row.id);
      }
    }
    return { ok: true, created, updated, ids };
    });
  }

  /* ---- 提示词/Skill/待办批量导入（upsert 去重，强制私有） ---- */
  /**
   * 去重键（本人私有范围内）：提示词 title、Skill name（无 name 用 title）、待办 title。
   * 命中更新、未命中新建；重复导入不产生重复。visibility 传 public 直接 403。
   */
  async importContent(kind: 'prompt' | 'skill' | 'todo', user: User, entries: Array<Record<string, any>>) {
    return this.tx(async (m) => {
    const repo = this.repoTx(kind, m);
    const mine: any[] = await repo.find({ where: { ownerId: user.id, visibility: 'private' } });
    const keyOf = (r: any) => kind === 'skill'
      ? String(r.name?.trim() || r.title?.trim() || '')
      : String(r.title?.trim() || '');
    const byKey = new Map(mine.map((r) => [keyOf(r), r]));
    let created = 0; let updated = 0; const ids: number[] = [];
    let sort = (await repo.maximum('sort', { ownerId: user.id })) ?? -1;
    for (const e of entries) {
      if (e.visibility === 'public')
        throw new ForbiddenException('批量导入的内容只能私有，不能设为公共');
      const key = keyOf(e);
      const exist = key ? byKey.get(key) : undefined;
      if (exist) {
        Object.assign(exist, this.fields(e));
        await repo.save(exist);
        updated++; ids.push(exist.id);
      } else {
        const row = await repo.save(repo.create({
          ...this.fields(e), visibility: 'private' as Visibility, ownerId: user.id, sort: ++sort,
        }));
        if (key) byKey.set(key, row);
        created++; ids.push(row.id);
      }
    }
    return { ok: true, created, updated, ids };
    });
  }

  /* ---- API token（个人内容五类 scope） ---- */
  private tokenView(t: ApiToken) {
    const { tokenHash: _hash, ...rest } = t as any;
    return rest;
  }
  async listApiTokens(user: User) {
    const rows = await this.apiTokens.find({ where: { ownerId: user.id }, order: { id: 'DESC' } });
    return rows.map((t) => this.tokenView(t));
  }
  async createApiToken(user: User, dto: { name: string; expiresAt?: string; scopes?: string[] }) {
    let scopes: string[];
    try { scopes = normalizeScopes(dto.scopes); }
    catch (e) { throw new BadRequestException(e instanceof Error ? e.message : '权限范围不合法'); }
    // 有效期像 GitHub：可设过期时间，但必须在未来；不传为永不过期
    if (dto.expiresAt) {
      const exp = new Date(dto.expiresAt);
      if (Number.isNaN(exp.getTime()) || exp.getTime() <= Date.now())
        throw new BadRequestException('过期时间必须在未来');
    }
    const plain = `gk_${randomBytes(32).toString('base64url')}`;
    const row = await this.apiTokens.save(this.apiTokens.create({
      ownerId: user.id, name: dto.name.trim(),
      tokenHash: sha256Hex(plain),
      scopes: scopes.join(','),
      expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      lastUsedAt: null, revokedAt: null,
    }));
    // 明文只在这一次响应里出现，库里只有哈希
    return { ...this.tokenView(row), token: plain };
  }
  async revokeApiToken(user: User, id: number) {
    const row = await this.apiTokens.findOne({ where: { id } });
    if (!row || row.ownerId !== user.id) throw new NotFoundException('令牌不存在');
    if (!row.revokedAt) { row.revokedAt = new Date(); await this.apiTokens.save(row); }
    return { ok: true };
  }
}
