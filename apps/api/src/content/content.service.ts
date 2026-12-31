import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import { ApiToken, HiddenTarget, Note, NoteCategory, Prompt, Skill, SkillFile, Todo, User, UserHiddenPublic, Visibility } from '../entities';
import { sha256Hex } from '../common/crypto';
import { gcSkillFileBlobs, getBlob, putBlob } from '../common/skill-file-storage';
import { normalizeScopes } from '../common/api-scopes';
import { ContentReorderEntry } from './dto';
import {
  applyPackageLimits, buildSkillMd, diffPackage, diffSummary, extractSkillFromZip,
  fetchSkillFromUrl, isBinaryPath, isSafeRelPath, packageHash, parseSkillMd,
  sha256, skillSlug, SkillFetchError, SkillPackageFile, SkippedFile,
} from './skill-import';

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
    @Optional() @InjectRepository(SkillFile) private skillFiles?: Repository<SkillFile>,
  ) {}

  private filesRepo(m?: EntityManager | null): Repository<SkillFile> {
    if (m) return m.getRepository(SkillFile);
    if (this.skillFiles) return this.skillFiles;
    if (this.ds) return this.ds.getRepository(SkillFile);
    throw new Error('SkillFile 仓库未注入');
  }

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
      if (v === undefined || k === 'visibility' || k === 'files') continue;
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

  /* ---- Skill 整包文件 ---- */

  /**
   * 规范化外部传入的整包文件（API 同步/导入）：校验路径、按内容重算大小/哈希（不信客户端）、
   * 二进制只记录、限额裁剪。超限逐条进 skipped，不整批失败。
   */
  normalizeSkillFiles(input: any): { files: SkillPackageFile[]; skipped: SkippedFile[] } {
    if (!Array.isArray(input)) return { files: [], skipped: [] };
    const seen = new Set<string>();
    const files: SkillPackageFile[] = []; const skipped: SkippedFile[] = [];
    for (const raw of input) {
      const path = String(raw?.path ?? '').trim();
      if (!isSafeRelPath(path)) { skipped.push({ path: path.slice(0, 80) || '(空路径)', reason: '路径不合法' }); continue; }
      if (seen.has(path)) { skipped.push({ path, reason: '路径重复，已跳过后一份' }); continue; }
      seen.add(path);
      const content = typeof raw?.content === 'string' ? raw.content : null;
      const binary = raw?.binary === true || content == null || isBinaryPath(path) || content.includes('\0');
      if (binary) {
        const size = Number.isFinite(raw?.size) && raw.size >= 0 ? Math.floor(raw.size) : 0;
        const hash = typeof raw?.hash === 'string' && raw.hash ? raw.hash.slice(0, 80) : sha256(`binary:${path}:${size}`);
        files.push({ path, content: null, size, hash, binary: true });
      } else {
        files.push({
          path, content, size: Buffer.byteLength(content, 'utf8'),
          hash: sha256(content), binary: false,
        });
      }
    }
    const limited = applyPackageLimits(files);
    return { files: limited.files, skipped: [...skipped, ...limited.skipped] };
  }

  /**
   * 整包替换某 Skill 的文件（先删后建）；files 为空数组即清空。
   * 文件本体按内容哈希落盘（DATA_DIR/skill-files），DB 只存元数据+storageKey；
   * 二进制只记录路径/大小/哈希。被替换掉的旧文件由 GC 在宽限期后回收。
   */
  async replaceSkillFiles(skillId: number, files: SkillPackageFile[], m?: EntityManager | null) {
    const repo = this.filesRepo(m);
    await repo.delete({ skillId });
    for (const f of files) {
      const storageKey = f.content != null ? await putBlob(f.content) : null;
      await repo.save(repo.create({
        skillId, path: f.path, pathHash: sha256(f.path),
        content: null, storageKey, size: f.size, hash: f.hash, isBinary: f.binary,
      } as Partial<SkillFile>));
    }
    if (!m) await gcSkillFileBlobs(this.ds);
  }

  /** 整包文件行；hydrate=true 时把落盘内容读回 content（旧行 content 直读兼容） */
  async skillFilesOf(skillId: number, m?: EntityManager | null, hydrate = false): Promise<SkillFile[]> {
    try {
      const rows = await this.filesRepo(m).find({ where: { skillId }, order: { path: 'ASC' } });
      if (hydrate) {
        for (const r of rows)
          if (r.content == null && r.storageKey) r.content = await getBlob(r.storageKey);
      }
      return rows;
    } catch { return []; } // 旧库/单测无表时按无整包处理，不报错
  }

  /** 当前整包哈希集合：SKILL.md 以正文为准 + 已存文件（旧 Skill 无文件时只有 SKILL.md） */
  private currentPackage(row: Skill, stored: SkillFile[]): Array<{ path: string; hash: string }> {
    const map = new Map<string, string>();
    for (const f of stored) map.set(f.path, f.hash);
    map.set('SKILL.md', sha256(row.content));
    return [...map.entries()].map(([path, hash]) => ({ path, hash }));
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
    const saved = await repo.save(repo.create({ ...this.fields(dto), visibility, ownerId, sort: max + 1 }));
    if (kind === 'skill' && Array.isArray(dto.files)) {
      const { files } = this.normalizeSkillFiles(dto.files);
      await this.replaceSkillFiles(saved.id, files);
    }
    return this.serialize(kind, saved);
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
    if (kind === 'todo') {
      // 改了截止时间/提醒提前量才重置已发标记（只改标题等不重发）；完成状态不影响
      const f = this.fields(dto);
      const dueChanged = 'dueAt' in f
        && (f.dueAt?.getTime() ?? null) !== (row.dueAt ? new Date(row.dueAt).getTime() : null);
      const remindChanged = 'remindBeforeMin' in f
        && (f.remindBeforeMin ?? null) !== (row.remindBeforeMin ?? null);
      if (dueChanged || remindChanged) row.remindedAt = null;
    }
    Object.assign(row, this.fields(dto));
    const saved = await this.repo(kind).save(row);
    if (kind === 'skill' && Array.isArray(dto.files)) {
      const { files } = this.normalizeSkillFiles(dto.files);
      await this.replaceSkillFiles(saved.id, files);
    }
    return this.serialize(kind, saved);
  }

  async remove(kind: ContentKind, user: User, id: number, viaToken = false) {
    const row = await this.getVisible(kind, user, id);
    this.assertCanManage(row, user, viaToken);
    await this.repo(kind).remove(row); // Skill 级联删文件行；落盘文件由 GC 回收（快照引用不误删）
    if (kind === 'skill') await gcSkillFileBlobs(this.ds);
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
    const result = await this.tx(async (m) => {
    const repo = this.repoTx(kind, m);
    const mine: any[] = await repo.find({ where: { ownerId: user.id, visibility: 'private' } });
    const keyOf = (r: any) => kind === 'skill'
      ? String(r.name?.trim() || r.title?.trim() || '')
      : String(r.title?.trim() || '');
    const byKey = new Map(mine.map((r) => [keyOf(r), r]));
    let created = 0; let updated = 0; const ids: number[] = [];
    // 整包同步结果逐条报告：文件数 + 跳过项（超限不整批失败）
    const fileReports: Array<{ id: number; title: string; fileCount: number; skipped: SkippedFile[] }> = [];
    let sort = (await repo.maximum('sort', { ownerId: user.id })) ?? -1;
    for (const e of entries) {
      if (e.visibility === 'public')
        throw new ForbiddenException('批量导入的内容只能私有，不能设为公共');
      const key = keyOf(e);
      const exist = key ? byKey.get(key) : undefined;
      let row: any;
      if (exist) {
        if (kind === 'todo') {
          const f = this.fields(e);
          const dueChanged = 'dueAt' in f
            && (f.dueAt?.getTime() ?? null) !== (exist.dueAt ? new Date(exist.dueAt).getTime() : null);
          const remindChanged = 'remindBeforeMin' in f
            && (f.remindBeforeMin ?? null) !== (exist.remindBeforeMin ?? null);
          if (dueChanged || remindChanged) exist.remindedAt = null;
        }
        Object.assign(exist, this.fields(e));
        row = await repo.save(exist);
        updated++; ids.push(row.id);
      } else {
        row = await repo.save(repo.create({
          ...this.fields(e), visibility: 'private' as Visibility, ownerId: user.id, sort: ++sort,
        }));
        if (key) byKey.set(key, row);
        created++; ids.push(row.id);
      }
      if (kind === 'skill' && Array.isArray(e.files)) {
        const { files, skipped } = this.normalizeSkillFiles(e.files);
        await this.replaceSkillFiles(row.id, files, m);
        // 带整包同步时刷新整包哈希（本地改过判定基准）；未带 files 的旧路径不动
        if (files.length) {
          row.importPackageHash = packageHash(this.currentPackage(row, files as any));
          await repo.save(row);
        }
        fileReports.push({ id: row.id, title: row.title, fileCount: files.length, skipped });
      }
    }
    return { ok: true, created, updated, ids, ...(fileReports.length ? { files: fileReports } : {}) };
    });
    if (kind === 'skill') await gcSkillFileBlobs(this.ds);
    return result;
  }

  /* ---- Skill 开源导入 / 更新检查 / 导出 ---- */

  /** 同名冲突（本人私有，name||title 与批量导入去重键一致，大小写不敏感提示） */
  private async skillConflict(user: User, name: string | null, title: string) {
    const key = (name?.trim() || title.trim()).toLowerCase();
    const mine: Skill[] = await this.skills.find({ where: { ownerId: user.id, visibility: 'private' } });
    const hit = mine.find((r) => (r.name?.trim() || r.title.trim()).toLowerCase() === key);
    return hit ? { id: hit.id, name: hit.name, title: hit.title } : null;
  }

  /**
   * 导入预览（不写库）：粘贴全文 / 链接后端安全拉取 / zip 解析。
   * 确认写入走既有 POST /skills/import（快照+幂等+强制私有），entry 即其入参。
   */
  async previewSkillImport(user: User, dto: { mode: string; text?: string; url?: string; zipBase64?: string; fileName?: string }) {
    try {
      let parsed; let sourceUrl: string | null = null; let licenseUrl: string | null = null;
      let commit: string | null = null; let hash = ''; const warnings: string[] = [];
      let files: SkillPackageFile[] = []; let skipped: SkippedFile[] = [];
      if (dto.mode === 'paste') {
        if (!dto.text?.trim()) throw new BadRequestException('请先粘贴 SKILL.md 全文');
        parsed = parseSkillMd(dto.text);
        hash = sha256(dto.text);
        files = [{ path: 'SKILL.md', content: dto.text, size: Buffer.byteLength(dto.text, 'utf8'), hash, binary: false }];
      } else if (dto.mode === 'url') {
        if (!dto.url?.trim()) throw new BadRequestException('请填 GitHub 仓库或 SKILL.md 文件链接');
        const f = await fetchSkillFromUrl(dto.url);
        if (f.candidates?.length) return { candidates: f.candidates, warnings: f.warnings };
        parsed = f.parsed; sourceUrl = f.sourceUrl; licenseUrl = f.licenseUrl; commit = f.commit; hash = f.hash;
        files = f.files; skipped = f.skipped;
        warnings.push(...f.warnings);
      } else if (dto.mode === 'zip') {
        if (!dto.zipBase64) throw new BadRequestException('请选择 zip 文件');
        const buf = Buffer.from(dto.zipBase64, 'base64');
        if (buf.length > 6 * 1024 * 1024) throw new BadRequestException('zip 文件超过 6MB 上限');
        const z = extractSkillFromZip(buf);
        parsed = z.parsed; hash = z.hash; files = z.files; skipped = z.skipped;
        if (z.files.length > 1)
          warnings.push(`整包共 ${z.files.length} 个文件（含 scripts/references 等源码），一起导入`);
        if (z.hasLicense) warnings.push('zip 内含许可证文件，正文已原样保留署名');
        warnings.push(`已从 ${z.filePath} 读取`);
      } else throw new BadRequestException('不支持的导入方式');
      if (parsed.content.length > 100000) throw new BadRequestException('SKILL.md 正文超过 10 万字上限');
      const entry = {
        name: parsed.name ?? undefined, title: parsed.title, content: parsed.content,
        description: parsed.description ?? undefined, version: parsed.version ?? undefined,
        sourceUrl: sourceUrl ?? undefined, licenseUrl: licenseUrl ?? undefined,
        importHash: hash, importCommit: commit ?? undefined,
        importPackageHash: packageHash(files),
        files,
      };
      return {
        entry, warnings, skipped,
        preview: {
          name: parsed.name, title: parsed.title, description: parsed.description,
          contentLength: parsed.content.length, sourceUrl, licenseUrl, commit, hash,
          fileCount: files.length,
          files: files.map((f) => ({ path: f.path, size: f.size, binary: f.binary })),
        },
        conflict: await this.skillConflict(user, parsed.name, parsed.title),
      };
    } catch (e) {
      if (e instanceof SkillFetchError) throw new BadRequestException(e.message);
      throw e;
    }
  }

  private async ownSkillForUpdate(user: User, id: number): Promise<Skill> {
    const row: Skill = await this.getVisible('skill', user, id);
    const mine = row.ownerId === user.id;
    if (!mine && !(row.visibility === 'public' && user.role === 'admin'))
      throw new ForbiddenException('只能检查自己收藏的 Skill');
    if (!row.sourceUrl) throw new BadRequestException('这个 Skill 没有开源来源，无法检查更新');
    return row;
  }

  /** 检查上游更新（只读不写）：哈希对比 + 差异摘要 + 本地是否改过 */
  async checkSkillUpdate(user: User, id: number) {
    const row = await this.ownSkillForUpdate(user, id);
    let f;
    try { f = await fetchSkillFromUrl(row.sourceUrl!); }
    catch (e) {
      if (e instanceof SkillFetchError) throw new BadRequestException(e.message);
      throw e;
    }
    if (f.candidates?.length)
      throw new BadRequestException('来源是仓库链接且含多个 Skill，请把来源改成具体的 SKILL.md 文件链接再检查');
    const stored = await this.skillFilesOf(row.id);
    const currentPkg = this.currentPackage(row, stored);
    const pkgDiff = diffPackage(currentPkg, f.files);
    const baseHash = row.importHash || sha256(row.content);
    // 本地改过：正文偏离导入哈希，或整包偏离导入整包哈希（含文件被改/增删）
    const localModified = (!!row.importHash && sha256(row.content) !== row.importHash)
      || (!!row.importPackageHash && packageHash(currentPkg) !== row.importPackageHash);
    const hasUpdate = f.hash !== baseHash
      || pkgDiff.added.length > 0 || pkgDiff.modified.length > 0 || pkgDiff.removed.length > 0;
    return {
      status: hasUpdate ? 'update-available' : 'latest',
      localModified,
      current: {
        name: row.name, title: row.title, description: row.description, commit: row.importCommit,
        fileCount: currentPkg.length,
      },
      upstream: {
        name: f.parsed.name, title: f.parsed.title, description: f.parsed.description,
        contentLength: f.parsed.content.length, sourceUrl: f.sourceUrl,
        licenseUrl: f.licenseUrl, commit: f.commit, hash: f.hash,
        fileCount: f.files.length, skipped: f.skipped,
      },
      diff: hasUpdate ? {
        nameChanged: (f.parsed.name ?? null) !== (row.name ?? null),
        descriptionChanged: (f.parsed.description ?? null) !== (row.description ?? null),
        ...diffSummary(row.content, f.parsed.content),
        files: pkgDiff,
      } : null,
    };
  }

  /** 确认更新（调用方先快照）：重新拉上游，覆盖或另存为新 Skill，刷新哈希/commit */
  async applySkillUpdate(user: User, id: number, mode: 'overwrite' | 'save-as') {
    const row = await this.ownSkillForUpdate(user, id);
    let f;
    try { f = await fetchSkillFromUrl(row.sourceUrl!); }
    catch (e) {
      if (e instanceof SkillFetchError) throw new BadRequestException(e.message);
      throw e;
    }
    if (f.candidates?.length) throw new BadRequestException('来源含多个 Skill，无法自动更新');
    const fields = {
      title: f.parsed.title, content: f.parsed.content,
      description: f.parsed.description, version: f.parsed.version ?? row.version,
      sourceUrl: f.sourceUrl, licenseUrl: f.licenseUrl ?? row.licenseUrl,
      importHash: f.hash, importCommit: f.commit,
      importPackageHash: packageHash(f.files),
    };
    if (mode === 'overwrite') {
      Object.assign(row, fields, { name: f.parsed.name ?? row.name });
      const saved = await this.skills.save(row);
      await this.replaceSkillFiles(saved.id, f.files);
      return { ok: true, mode, skill: this.serialize('skill', saved), fileCount: f.files.length, skipped: f.skipped };
    }
    const mine: Skill[] = await this.skills.find({ where: { ownerId: user.id, visibility: 'private' } });
    const taken = new Set(mine.map((r) => (r.name?.trim() || r.title.trim()).toLowerCase()));
    let name = f.parsed.name; let title = `${f.parsed.title}（上游新版）`;
    if (name) {
      let n = 2; let cand = `${name}-upstream`;
      while (taken.has(cand.toLowerCase())) cand = `${name}-upstream-${n++}`;
      name = cand.slice(0, 100);
    } else {
      let n = 2;
      while (taken.has(title.toLowerCase())) title = `${f.parsed.title}（上游新版 ${n++}）`;
    }
    const max = (await this.skills.maximum('sort', { ownerId: user.id })) ?? -1;
    const created = await this.skills.save(this.skills.create({
      ...fields, name, title: title.slice(0, 255), tags: row.tags,
      visibility: 'private' as Visibility, ownerId: user.id, sort: max + 1,
    } as Partial<Skill>));
    await this.replaceSkillFiles(created.id, f.files);
    return { ok: true, mode, skill: this.serialize('skill', created), fileCount: f.files.length, skipped: f.skipped };
  }

  /** 整包文件列表（元信息，不含内容）；可见性与 Skill 本身一致，他人私有 404 */
  async listSkillFiles(user: User | null, id: number) {
    const row: Skill = await this.getVisible('skill', user, id);
    const stored = await this.skillFilesOf(row.id);
    const files = stored.length
      ? stored.map((f) => ({
        id: f.id, path: f.path, size: f.size, hash: f.hash, binary: !!f.isBinary,
        hasContent: f.content != null || f.storageKey != null,
      }))
      : [{ id: 0, path: 'SKILL.md', size: Buffer.byteLength(row.content, 'utf8'), hash: sha256(row.content), binary: false, hasContent: true }];
    return { files, hasPackage: stored.length > 0 };
  }

  /** 单个整包文件内容（源码只展示不执行）；二进制回 content=null */
  async getSkillFile(user: User | null, id: number, path: string) {
    const row: Skill = await this.getVisible('skill', user, id);
    if (/^skill\.md$/i.test(path))
      return { path: 'SKILL.md', content: row.content, size: Buffer.byteLength(row.content, 'utf8'), binary: false };
    const stored = await this.skillFilesOf(row.id, null, true);
    const hit = stored.find((f) => f.path === path);
    if (!hit) throw new NotFoundException('文件不存在');
    return { path: hit.path, content: hit.content, size: hit.size, binary: !!hit.isBinary };
  }

  /** 导出数据：SKILL.md + 整包文件原结构 + slug + 来源说明 */
  async exportSkill(user: User | null, id: number) {
    const row: Skill = await this.getVisible('skill', user, id);
    const md = buildSkillMd(row);
    const stored = await this.skillFilesOf(row.id, null, true);
    const notes: string[] = [];
    if (row.sourceUrl) notes.push(`- 来源：${row.sourceUrl}`);
    if (row.licenseUrl) notes.push(`- 许可证：${row.licenseUrl}`);
    if (row.importCommit) notes.push(`- 导入时上游 commit：${row.importCommit}`);
    const binaryOnly = stored.filter((f) => f.content == null && !/^skill\.md$/i.test(f.path));
    if (binaryOnly.length)
      notes.push(`- 以下二进制文件只记录未保存内容，请到来源获取：${binaryOnly.map((f) => f.path).join('、')}`);
    const sourceNote = notes.length
      ? `# 来源说明

${notes.join('\n')}

请遵守原 Skill 的许可证。
`
      : null;
    const files = stored
      .filter((f) => f.content != null && !/^skill\.md$/i.test(f.path))
      .map((f) => ({ path: f.path, content: f.content as string }));
    return { slug: skillSlug(row), md, sourceNote, files };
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
