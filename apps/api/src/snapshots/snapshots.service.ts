import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import {
  ApiSnapshot, Folder, FolderItem, IdempotencyRecord, NavGroup, NavItem,
  Note, NoteCategory, Prompt, Skill, SkillFile, Todo, User,
} from '../entities';
import {
  collectBlobRefs, expandBlobRefs, externalizeLongStrings, gcSkillFileBlobs, hasBlob, putBlob,
} from '../common/skill-file-storage';

export type SnapshotResource = 'bookmarks' | 'notes' | 'prompts' | 'skills' | 'todos' | 'all';
const RESOURCES: SnapshotResource[] = ['bookmarks', 'notes', 'prompts', 'skills', 'todos'];

/**
 * 写前快照 + 恢复 + 批量幂等：
 * - token 批量写入/整理/删除前自动快照受影响资源，保留最近 N 份。
 * - 快照只存清单：整包文件与长文本落盘内容寻址存储，快照 JSON 只留哈希引用（KB 级）；
 *   旧版全量 JSON 快照兼容恢复。
 * - 恢复只允许登录会话（守卫层 token 访问 /snapshots 一律 403）；恢复前再存一份当前状态。
 * - 恢复用新 id 重映射关系，不依赖旧 id 是否被复用；公共内容永不被快照/恢复触碰。
 * - 幂等：同用户同 key 重复提交返回第一次响应，网络中断重试不重复创建。
 */
@Injectable()
export class SnapshotsService {
  constructor(@Optional() private ds?: DataSource) {}

  private repo(entity: any, m?: EntityManager): any {
    if (m) return m.getRepository(entity);
    if (!this.ds) throw new Error('SnapshotsService 需要 DataSource');
    return this.ds.getRepository(entity);
  }
  private keep(): number {
    const n = parseInt(process.env.SNAPSHOT_KEEP ?? '20', 10);
    return Number.isFinite(n) && n > 0 ? n : 20;
  }

  /* ---- 捕获 ---- */
  private async dumpBookmarks(user: User, m?: EntityManager) {
    const groups = await this.repo(NavGroup, m).find({ where: { ownerId: user.id, visibility: 'private' } });
    const gids = groups.map((g: any) => g.id);
    const items = gids.length ? await this.repo(NavItem, m).find({ where: { groupId: In(gids), ownerId: user.id } }) : [];
    const folders = gids.length ? await this.repo(Folder, m).find({ where: { groupId: In(gids), ownerId: user.id } }) : [];
    const fids = folders.map((f: any) => f.id);
    const folderItems = fids.length ? await this.repo(FolderItem, m).find({ where: { folderId: In(fids) } }) : [];
    const strip = (rows: any[]) => rows.map(({ owner, group, folder, item, ...r }: any) => r);
    return { groups: strip(groups), items: strip(items), folders: strip(folders), folderItems: strip(folderItems) };
  }
  private async dumpNotes(user: User, m?: EntityManager) {
    const strip = (rows: any[]) => rows.map(({ owner, ...r }: any) => r);
    return {
      categories: strip(await this.repo(NoteCategory, m).find({ where: { ownerId: user.id } })),
      notes: strip(await this.repo(Note, m).find({ where: { ownerId: user.id, visibility: 'private' } })),
    };
  }
  private async dumpContent(entity: any, user: User, m?: EntityManager) {
    const rows = await this.repo(entity, m).find({ where: { ownerId: user.id, visibility: 'private' } });
    return { rows: rows.map(({ owner, ...r }: any) => r) };
  }
  /**
   * Skill 快照含整包文件清单（按旧 skill id 分组），恢复时重映射到新 id。
   * 文件本体不进快照 JSON：只留 storageKey 引用；旧行 content 在捕获时顺手落盘外部化。
   */
  private async dumpSkills(user: User, m?: EntityManager) {
    const base = await this.dumpContent(Skill, user, m);
    const ids = base.rows.map((r: any) => r.id);
    let files: any[] = [];
    try {
      files = ids.length
        ? await this.repo(SkillFile, m).find({ where: { skillId: In(ids) } })
        : [];
    } catch { files = []; }
    const manifest = [];
    for (const f of files) {
      const { skill, content, ...rest } = f;
      if (content != null && !rest.storageKey) {
        rest.storageKey = await putBlob(String(content));
        // 存量行顺手迁移（SQLite 无迁移脚本靠这里；失败不阻断快照，清单引用已成立）
        try {
          await this.repo(SkillFile, m).save({ ...f, content: null, storageKey: rest.storageKey });
        } catch { /* 清单引用已落盘，行迁移下次再试 */ }
      }
      manifest.push(rest);
    }
    return { ...base, files: manifest };
  }
  private async dump(user: User, resource: SnapshotResource, m?: EntityManager): Promise<any> {
    switch (resource) {
      case 'bookmarks': return this.dumpBookmarks(user, m);
      case 'notes': return this.dumpNotes(user, m);
      case 'prompts': return this.dumpContent(Prompt, user, m);
      case 'skills': return this.dumpSkills(user, m);
      case 'todos': return this.dumpContent(Todo, user, m);
      case 'all': {
        const out: Record<string, any> = {};
        for (const r of RESOURCES) out[r] = await this.dump(user, r, m);
        return out;
      }
    }
  }

  async capture(user: User, resource: SnapshotResource, label: string, tokenName?: string | null) {
    // 清单化：长文本（正文/描述等）落盘引用，快照 JSON 保持 KB 级，不撞 max_allowed_packet
    const data = await externalizeLongStrings(await this.dump(user, resource));
    const repo = this.repo(ApiSnapshot);
    const row = await repo.save(repo.create({
      ownerId: user.id, resource, label: label.slice(0, 255),
      tokenName: tokenName ?? null, data: JSON.stringify(data),
    }));
    // 保留最近 N 份（每用户），旧的删掉；被删快照独占的文件由 GC 回收
    const all = await repo.find({ where: { ownerId: user.id }, order: { id: 'DESC' } });
    const excess = all.slice(this.keep());
    for (const old of excess) await repo.remove(old);
    if (excess.length) await gcSkillFileBlobs(this.ds);
    return { id: row.id, resource, label: row.label, createdAt: row.createdAt };
  }

  async list(user: User) {
    const rows = await this.repo(ApiSnapshot).find({
      where: { ownerId: user.id }, order: { id: 'DESC' }, take: 100,
    });
    return rows.map(({ data, ...r }: any) => ({ ...r, size: (data ?? '').length }));
  }

  async remove(user: User, id: number) {
    const row = await this.repo(ApiSnapshot).findOne({ where: { id } });
    if (!row || row.ownerId !== user.id) throw new NotFoundException('快照不存在');
    await this.repo(ApiSnapshot).remove(row);
    await gcSkillFileBlobs(this.ds);
    return { ok: true };
  }

  /* ---- 恢复 ---- */
  private clean(row: any) {
    const { id, createdAt, updatedAt, owner, group, folder, item, ...rest } = row;
    return rest;
  }
  private async restoreBookmarks(user: User, data: any, m: EntityManager) {
    const groupsRepo = m.getRepository(NavGroup);
    const mine = await groupsRepo.find({ where: { ownerId: user.id, visibility: 'private' } });
    for (const g of mine) await groupsRepo.remove(g); // 级联删条目/文件夹/归属
    const groupIdMap = new Map<number, number>();
    for (const g of data.groups ?? []) {
      const saved: any = await groupsRepo.save(groupsRepo.create({ ...this.clean(g), ownerId: user.id, visibility: 'private' }));
      groupIdMap.set(g.id, saved.id);
    }
    const foldersRepo = m.getRepository(Folder);
    const folderIdMap = new Map<number, number>();
    // 父文件夹先建：按 parent 链拓扑排序
    const pending = [...(data.folders ?? [])];
    let guard = pending.length * pending.length + 10;
    while (pending.length && guard-- > 0) {
      const idx = pending.findIndex((f: any) => f.parentId == null || folderIdMap.has(f.parentId));
      if (idx < 0) break;
      const [f] = pending.splice(idx, 1);
      const saved: any = await foldersRepo.save(foldersRepo.create({
        ...this.clean(f), groupId: groupIdMap.get(f.groupId),
        parentId: f.parentId == null ? null : folderIdMap.get(f.parentId),
        ownerId: user.id, visibility: 'private',
      }));
      folderIdMap.set(f.id, saved.id);
    }
    const itemsRepo = m.getRepository(NavItem);
    const itemIdMap = new Map<number, number>();
    for (const i of data.items ?? []) {
      const saved: any = await itemsRepo.save(itemsRepo.create({
        ...this.clean(i), groupId: groupIdMap.get(i.groupId), ownerId: user.id, visibility: 'private',
      }));
      itemIdMap.set(i.id, saved.id);
    }
    const fiRepo = m.getRepository(FolderItem);
    for (const fi of data.folderItems ?? []) {
      const folderId = folderIdMap.get(fi.folderId);
      const itemId = itemIdMap.get(fi.itemId);
      if (folderId && itemId)
        await fiRepo.save(fiRepo.create({ folderId, itemId, sort: fi.sort ?? 0 }));
    }
  }
  private async restoreNotes(user: User, data: any, m: EntityManager) {
    const notesRepo = m.getRepository(Note);
    const catsRepo = m.getRepository(NoteCategory);
    for (const n of await notesRepo.find({ where: { ownerId: user.id, visibility: 'private' } }))
      await notesRepo.remove(n);
    for (const c of await catsRepo.find({ where: { ownerId: user.id } }))
      await catsRepo.remove(c);
    const catIdMap = new Map<number, number>();
    const pending = [...(data.categories ?? [])];
    let guard = pending.length * pending.length + 10;
    while (pending.length && guard-- > 0) {
      const idx = pending.findIndex((c: any) => c.parentId == null || catIdMap.has(c.parentId));
      if (idx < 0) break;
      const [c] = pending.splice(idx, 1);
      const saved: any = await catsRepo.save(catsRepo.create({
        ...this.clean(c), parentId: c.parentId == null ? null : catIdMap.get(c.parentId), ownerId: user.id,
      }));
      catIdMap.set(c.id, saved.id);
    }
    for (const n of data.notes ?? []) {
      await notesRepo.save(notesRepo.create({
        ...this.clean(n),
        categoryId: n.categoryId == null ? null : (catIdMap.get(n.categoryId) ?? null),
        ownerId: user.id, visibility: 'private',
        pinned: !!n.pinned,
        remindAt: n.remindAt ? new Date(n.remindAt) : null,
        lastVerifiedAt: n.lastVerifiedAt ? new Date(n.lastVerifiedAt) : null,
      }));
    }
  }
  private async restoreContent(entity: any, user: User, data: any, m: EntityManager) {
    const repo = m.getRepository(entity);
    for (const r of await repo.find({ where: { ownerId: user.id, visibility: 'private' } }))
      await repo.remove(r); // Skill 级联删整包文件
    const idMap = new Map<number, number>();
    for (const r of data.rows ?? []) {
      const row = { ...this.clean(r), ownerId: user.id, visibility: 'private' };
      for (const k of ['dueAt', 'remindAt', 'lastVerifiedAt'])
        if (row[k]) row[k] = new Date(row[k]);
      if ('done' in row) row.done = !!row.done;
      if ('pinned' in row) row.pinned = !!row.pinned;
      const saved: any = await repo.save(repo.create(row));
      idMap.set(r.id, saved.id);
    }
    return idMap;
  }
  private async restoreSkills(user: User, data: any, m: EntityManager) {
    const idMap = await this.restoreContent(Skill, user, data, m);
    const filesRepo = m.getRepository(SkillFile);
    for (const f of data.files ?? []) {
      const skillId = idMap.get(f.skillId);
      if (!skillId) continue;
      // 新清单带 storageKey 直接引用落盘文件；旧快照带 content 现场落盘
      const { content, ...rest } = this.clean(f);
      const storageKey = rest.storageKey
        ?? (typeof content === 'string' ? await putBlob(content) : null);
      await filesRepo.save(filesRepo.create({
        ...rest, content: null, storageKey, skillId, isBinary: !!f.isBinary,
      }));
    }
  }
  private async applyRestore(user: User, resource: SnapshotResource, data: any, m: EntityManager) {
    switch (resource) {
      case 'bookmarks': return this.restoreBookmarks(user, data, m);
      case 'notes': return this.restoreNotes(user, data, m);
      case 'prompts': return this.restoreContent(Prompt, user, data, m);
      case 'skills': return this.restoreSkills(user, data, m);
      case 'todos': return this.restoreContent(Todo, user, data, m);
      case 'all':
        for (const r of RESOURCES) await this.applyRestore(user, r, data[r] ?? {}, m);
    }
  }

  async restore(user: User, id: number) {
    const row = await this.repo(ApiSnapshot).findOne({ where: { id } });
    if (!row || row.ownerId !== user.id) throw new NotFoundException('快照不存在');
    if (![...RESOURCES, 'all'].includes(row.resource)) throw new BadRequestException('快照资源类型不合法');
    let parsed: any;
    try { parsed = JSON.parse(row.data); } catch { throw new BadRequestException('快照数据损坏'); }
    // 清单引用的落盘文件必须都在，缺了就明确报错，不恢复出残缺数据
    for (const hash of collectBlobRefs(parsed))
      if (!hasBlob(hash)) throw new BadRequestException('快照引用的文件缺失，无法恢复（数据目录可能被清理）');
    let data: any;
    try { data = await expandBlobRefs(parsed); }
    catch (e) { throw new BadRequestException(e instanceof Error ? e.message : '快照数据损坏'); }
    // 恢复前先存当前状态，恢复错了还能再回来
    await this.capture(user, row.resource as SnapshotResource, `恢复快照 #${row.id} 前的自动快照`, null);
    if (!this.ds) throw new Error('SnapshotsService 需要 DataSource');
    await this.ds.transaction(async (m) => {
      await this.applyRestore(user, row.resource as SnapshotResource, data, m);
    });
    return { ok: true, restored: row.id, resource: row.resource };
  }

  /* ---- 幂等 ---- */
  async runIdempotent<T>(user: User, key: string | undefined, path: string, fn: () => Promise<T>): Promise<T> {
    const k = (key ?? '').trim();
    if (!k) return fn();
    if (k.length > 191) throw new BadRequestException('Idempotency-Key 太长');
    const repo = this.repo(IdempotencyRecord);
    const exist = await repo.findOne({ where: { ownerId: user.id, key: k } });
    if (exist) {
      try { return JSON.parse(exist.response) as T; } catch { return fn(); }
    }
    const result = await fn();
    try {
      await repo.save(repo.create({
        ownerId: user.id, key: k, path: path.slice(0, 128),
        response: JSON.stringify(result ?? { ok: true }),
      }));
    } catch { /* 并发同键撞唯一索引：结果已产生，忽略记录失败 */ }
    return result;
  }
}
