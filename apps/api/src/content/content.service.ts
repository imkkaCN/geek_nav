import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HiddenTarget, Note, Prompt, Skill, Todo, User, UserHiddenPublic, Visibility } from '../entities';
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
  ) {}

  private repo(kind: ContentKind): Repository<any> {
    return { prompt: this.prompts, skill: this.skills, note: this.notes, todo: this.todos }[kind];
  }
  private visibleTo(row: Row, user: User | null) {
    return row.visibility === 'public' || (user != null && row.ownerId === user.id);
  }
  private assertCanCreateVisibility(user: User, v: Visibility) {
    if (v === 'public' && user.role !== 'admin') throw new ForbiddenException('只有管理员可以创建公共内容');
  }
  private assertCanManage(row: Row, user: User) {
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
      if (k === 'remindAt' || k === 'dueAt') out[k] = v ? new Date(v) : null;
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

  async create(kind: ContentKind, user: User, dto: Record<string, any>) {
    const visibility: Visibility = dto.visibility ?? 'private';
    this.assertCanCreateVisibility(user, visibility);
    const ownerId = visibility === 'public' ? null : user.id;
    const repo = this.repo(kind);
    const max = (await repo.maximum('sort', visibility === 'public' ? { visibility } : { ownerId: user.id })) ?? -1;
    return this.serialize(kind, await repo.save(repo.create({ ...this.fields(dto), visibility, ownerId, sort: max + 1 })));
  }

  async update(kind: ContentKind, user: User, id: number, dto: Record<string, any>) {
    const row = await this.getVisible(kind, user, id);
    this.assertCanManage(row, user);
    if (dto.visibility && dto.visibility !== row.visibility) {
      this.assertCanCreateVisibility(user, dto.visibility);
      row.visibility = dto.visibility;
      // 公共 owner 置空；转私有归当前管理员本人，避免无主私有行
      row.ownerId = dto.visibility === 'public' ? null : user.id;
    }
    Object.assign(row, this.fields(dto));
    return this.serialize(kind, await this.repo(kind).save(row));
  }

  async remove(kind: ContentKind, user: User, id: number) {
    const row = await this.getVisible(kind, user, id);
    this.assertCanManage(row, user);
    await this.repo(kind).remove(row);
    return { ok: true };
  }

  async reorder(kind: ContentKind, user: User, entries: ContentReorderEntry[]) {
    // 逐项校验归属后再写，任一越权整批拒绝（拖拽跨可见性是越权高发点）
    const rows: any[] = [];
    for (const e of entries) {
      const row = await this.getVisible(kind, user, e.id);
      this.assertCanManage(row, user);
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
}
