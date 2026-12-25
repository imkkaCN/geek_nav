import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { Folder, FolderItem, NavGroup, NavItem, User, UserHiddenPublic, Visibility } from '../entities';
import * as D from './dto';
import { probeUrl } from './status-probe';
import { fetchSiteIcon, matchSiteIconItem } from './site-icon';
import { sniffAvatar } from '../users/avatar';
import { saveUpload } from '../common/uploads';

/**
 * 权限模型：
 * - 访客：只看 public；登录：public + 自己 private（管理员另可管理全部 public）。
 * - 普通用户只能建 private；建/改 public 仅管理员，后端 403。
 * - 改删：private 仅 owner；public 仅管理员。看不见的对象一律 404（不泄露存在性），
 *   看得见但无权操作 403。
 * - 隐藏公共内容：user_hidden_public 按人记录，只影响自己。
 */
@Injectable()
export class NavService {
  constructor(
    @InjectRepository(NavGroup) private groups: Repository<NavGroup>,
    @InjectRepository(NavItem) private items: Repository<NavItem>,
    @InjectRepository(Folder) private folders: Repository<Folder>,
    @InjectRepository(FolderItem) private folderItems: Repository<FolderItem>,
    @InjectRepository(UserHiddenPublic) private hidden: Repository<UserHiddenPublic>,
    private ds: DataSource,
  ) {}

  /** lanUrl 清洗：空串/空白 -> null（清除）；非空必须是 http(s) URL。 */
  private cleanLanUrl(raw?: string | null): string | null {
    if (raw == null || raw.trim() === '') return null;
    let u: URL;
    try { u = new URL(raw.trim()); } catch { throw new BadRequestException('内网地址格式不正确'); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:')
      throw new BadRequestException('内网地址只支持 http/https');
    return u.toString();
  }
  /** 图标清洗：空串=清除（null）；非空 trim 后存（URL 或 /uploads/... 链接） */
  private cleanIcon(raw?: string | null): string | null {
    if (raw == null || raw.trim() === '') return null;
    return raw.trim();
  }
  /** 分组/标签/文件夹图标上传（登录用户）：文件落 UPLOAD_DIR/nav-icons，DB 只存链接。 */
  async uploadIcon(user: User, file: { buffer: Buffer; mimetype?: string } | undefined) {
    if (!file?.buffer?.length)
      throw new BadRequestException({ code: 'NAV_ICON_EMPTY', message: '未收到图片文件（字段名 file）' });
    if (file.buffer.length > 2 * 1024 * 1024)
      throw new BadRequestException({ code: 'NAV_ICON_TOO_LARGE', message: '图标不能超过 2MB' });
    const b = file.buffer;
    const isIco = b.length >= 4 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0;
    const mime = sniffAvatar(b)?.mime ?? (isIco ? 'image/x-icon' : null);
    if (!mime)
      throw new BadRequestException({ code: 'NAV_ICON_BAD_FORMAT', message: '只支持 PNG/JPEG/WebP/GIF/ICO 图片' });
    const saved = await saveUpload('nav-icons', user.id, b, mime);
    return { url: saved.url, mime, size: b.length };
  }
  private assertCanCreateVisibility(user: User, v: Visibility) {
    if (v === 'public' && user.role !== 'admin') throw new ForbiddenException('只有管理员可以创建公共内容');
  }
  private visibleTo<T extends { visibility: Visibility; ownerId: number | null }>(row: T, user: User | null) {
    return row.visibility === 'public' || (user != null && row.ownerId === user.id);
  }
  private assertCanManage(row: { visibility: Visibility; ownerId: number | null }, user: User) {
    if (row.visibility === 'public') {
      if (user.role !== 'admin') throw new ForbiddenException('只有管理员可以修改公共内容');
    } else if (row.ownerId !== user.id) throw new NotFoundException('不存在');
  }

  async listGroups(user: User | null) {
    const where = user
      ? [{ visibility: 'public' as Visibility }, { ownerId: user.id }]
      : [{ visibility: 'public' as Visibility }];
    const groups = await this.groups.find({ where, order: { sort: 'ASC', id: 'ASC' } });
    if (!groups.length) return { groups: [] };
    const gids = groups.map((g) => g.id);
    const [items, folders] = await Promise.all([
      this.items.find({ where: { groupId: In(gids) }, order: { sort: 'ASC', id: 'ASC' } }),
      this.folders.find({ where: { groupId: In(gids) }, order: { sort: 'ASC', id: 'ASC' } }),
    ]);
    const visItems = items.filter((i) => this.visibleTo(i, user));
    const visFolders = folders.filter((f) => this.visibleTo(f, user));
    const fis = visFolders.length
      ? await this.folderItems.find({ where: { folderId: In(visFolders.map((f) => f.id)) }, order: { sort: 'ASC', id: 'ASC' } })
      : [];
    let hiddenSet = new Set<string>();
    if (user) {
      const hs = await this.hidden.find({ where: { userId: user.id } });
      hiddenSet = new Set(hs.map((h) => `${h.targetType}:${h.targetId}`));
    }
    const itemById = new Map(visItems.map((i) => [i.id, i]));
    // 隐藏文件夹须整体隐藏：其子项不能因文件夹被滤掉而散显到分组直属区。
    // 若同一条目也在未隐藏文件夹里，保留（只在该文件夹内出现，不散显）。
    const shownFolderIds = new Set(visFolders.filter((f) => !hiddenSet.has(`folder:${f.id}`)).map((f) => f.id));
    const inShownFolder = new Set(fis.filter((fi) => shownFolderIds.has(fi.folderId)).map((fi) => fi.itemId));
    const inHiddenFolderOnly = new Set(
      fis.filter((fi) => !shownFolderIds.has(fi.folderId) && !inShownFolder.has(fi.itemId)).map((fi) => fi.itemId),
    );
    return {
      groups: groups
        .filter((g) => !hiddenSet.has(`group:${g.id}`))
        .map((g) => ({
          ...g,
          items: visItems.filter((i) => i.groupId === g.id && !hiddenSet.has(`item:${i.id}`) && !inHiddenFolderOnly.has(i.id)),
          folders: visFolders
            .filter((f) => f.groupId === g.id && !hiddenSet.has(`folder:${f.id}`))
            .map((f) => ({
              ...f,
              items: fis.filter((fi) => fi.folderId === f.id)
                .map((fi) => itemById.get(fi.itemId))
                .filter((i) => i && !hiddenSet.has(`item:${i.id}`)),
            })),
        })),
    };
  }

  // ---- groups ----
  async createGroup(user: User, dto: D.CreateGroupDto) {
    const visibility = dto.visibility ?? 'private';
    this.assertCanCreateVisibility(user, visibility);
    const max = await this.groups.maximum('sort', visibility === 'public' ? { visibility } : { ownerId: user.id }) ?? -1;
    return this.groups.save(this.groups.create({ name: dto.name.trim(), icon: this.cleanIcon(dto.icon), visibility, ownerId: visibility === 'public' ? null : user.id, sort: max + 1 }));
  }
  private async getGroup(user: User | null, id: number) {
    const g = await this.groups.findOne({ where: { id } });
    if (!g || !this.visibleTo(g, user)) throw new NotFoundException('分组不存在');
    return g;
  }
  async updateGroup(user: User, id: number, dto: D.UpdateGroupDto) {
    const g = await this.getGroup(user, id);
    this.assertCanManage(g, user);
    if (dto.visibility && dto.visibility !== g.visibility) {
      this.assertCanCreateVisibility(user, dto.visibility);
      g.ownerId = dto.visibility === 'public' ? null : user.id;
    }
    Object.assign(g, { name: dto.name?.trim() ?? g.name, icon: dto.icon !== undefined ? this.cleanIcon(dto.icon) : g.icon, visibility: dto.visibility ?? g.visibility });
    return this.groups.save(g);
  }
  async deleteGroup(user: User, id: number) {
    const g = await this.getGroup(user, id);
    this.assertCanManage(g, user);
    await this.groups.remove(g);
    return { ok: true };
  }
  async reorderGroups(user: User, entries: D.ReorderEntry[]) {
    await this.ds.transaction(async (m) => {
      for (const e of entries) {
        const g = await m.findOne(NavGroup, { where: { id: e.id } });
        if (!g || !this.visibleTo(g, user)) throw new NotFoundException(`分组 ${e.id} 不存在`);
        this.assertCanManage(g, user);
        await m.update(NavGroup, e.id, { sort: e.sort });
      }
    });
    return { ok: true };
  }

  // ---- items ----
  async createItem(user: User, dto: D.CreateItemDto) {
    const g = await this.getGroup(user, dto.groupId);
    const visibility = dto.visibility ?? g.visibility;
    this.assertCanCreateVisibility(user, visibility);
    if (g.visibility === 'public' && user.role !== 'admin') throw new ForbiddenException('不能往公共分组添加内容');
    if (g.visibility === 'private' && g.ownerId !== user.id) throw new NotFoundException('分组不存在');
    const max = await this.items.maximum('sort', { groupId: g.id }) ?? -1;
    return this.items.save(this.items.create({
      groupId: g.id, title: dto.title.trim(), url: dto.url, lanUrl: this.cleanLanUrl(dto.lanUrl),
      description: dto.description ?? null,
      iconUrl: this.cleanIcon(dto.iconUrl), visibility, ownerId: visibility === 'public' ? null : user.id, sort: max + 1,
    }));
  }
  private async getItem(user: User | null, id: number) {
    const i = await this.items.findOne({ where: { id } });
    if (!i || !this.visibleTo(i, user)) throw new NotFoundException('条目不存在');
    return i;
  }
  async updateItem(user: User, id: number, dto: D.UpdateItemDto) {
    const i = await this.getItem(user, id);
    this.assertCanManage(i, user);
    if (dto.visibility && dto.visibility !== i.visibility) {
      this.assertCanCreateVisibility(user, dto.visibility);
      i.ownerId = dto.visibility === 'public' ? null : user.id;
    }
    if (dto.groupId && dto.groupId !== i.groupId) {
      const g = await this.getGroup(user, dto.groupId);
      if (g.visibility === 'private' && g.ownerId !== user.id) throw new NotFoundException('分组不存在');
      if (g.visibility === 'public' && user.role !== 'admin') throw new ForbiddenException('不能移入公共分组');
      i.groupId = g.id;
    }
    Object.assign(i, {
      title: dto.title?.trim() ?? i.title, url: dto.url ?? i.url,
      lanUrl: dto.lanUrl !== undefined ? this.cleanLanUrl(dto.lanUrl) : i.lanUrl,
      description: dto.description !== undefined ? (dto.description.trim() || null) : i.description, iconUrl: dto.iconUrl !== undefined ? this.cleanIcon(dto.iconUrl) : i.iconUrl,
      visibility: dto.visibility ?? i.visibility,
    });
    return this.items.save(i);
  }
  async deleteItem(user: User, id: number) {
    const i = await this.getItem(user, id);
    this.assertCanManage(i, user);
    await this.items.remove(i);
    return { ok: true };
  }
  async reorderItems(user: User, entries: D.ReorderEntry[]) {
    await this.ds.transaction(async (m) => {
      for (const e of entries) {
        const i = await m.findOne(NavItem, { where: { id: e.id } });
        if (!i || !this.visibleTo(i, user)) throw new NotFoundException(`条目 ${e.id} 不存在`);
        this.assertCanManage(i, user);
        await m.update(NavItem, e.id, { sort: e.sort });
      }
    });
    return { ok: true };
  }

  // ---- folders ----
  async createFolder(user: User, dto: D.CreateFolderDto) {
    const g = await this.getGroup(user, dto.groupId);
    const visibility = dto.visibility ?? g.visibility;
    this.assertCanCreateVisibility(user, visibility);
    if (g.visibility === 'public' && user.role !== 'admin') throw new ForbiddenException('不能在公共分组建文件夹');
    if (g.visibility === 'private' && g.ownerId !== user.id) throw new NotFoundException('分组不存在');
    const max = await this.folders.maximum('sort', { groupId: g.id }) ?? -1;
    return this.folders.save(this.folders.create({ groupId: g.id, name: dto.name.trim(), description: dto.description?.trim() || null, icon: this.cleanIcon(dto.icon), visibility, ownerId: visibility === 'public' ? null : user.id, sort: max + 1 }));
  }
  private async getFolder(user: User | null, id: number) {
    const f = await this.folders.findOne({ where: { id } });
    if (!f || !this.visibleTo(f, user)) throw new NotFoundException('文件夹不存在');
    return f;
  }
  async updateFolder(user: User, id: number, dto: D.UpdateFolderDto) {
    const f = await this.getFolder(user, id);
    this.assertCanManage(f, user);
    if (dto.visibility && dto.visibility !== f.visibility) {
      this.assertCanCreateVisibility(user, dto.visibility);
      f.ownerId = dto.visibility === 'public' ? null : user.id;
    }
    Object.assign(f, { name: dto.name?.trim() ?? f.name, description: dto.description !== undefined ? (dto.description.trim() || null) : f.description, icon: dto.icon !== undefined ? this.cleanIcon(dto.icon) : f.icon, visibility: dto.visibility ?? f.visibility });
    return this.folders.save(f);
  }
  /** 解散文件夹：只删文件夹与归属关系，条目保留在分组里 */
  async dissolveFolder(user: User, id: number) {
    const f = await this.getFolder(user, id);
    this.assertCanManage(f, user);
    await this.folders.remove(f); // folder_items 外键 CASCADE
    return { ok: true };
  }
  async addItemToFolder(user: User, folderId: number, itemId: number) {
    const f = await this.getFolder(user, folderId);
    this.assertCanManage(f, user);
    const i = await this.getItem(user, itemId);
    this.assertCanManage(i, user);
    if (i.groupId !== f.groupId) throw new BadRequestException('条目与文件夹不在同一分组');
    // 一个条目在同分组内至多进一个文件夹：先移出旧文件夹
    const siblings = await this.folders.find({ where: { groupId: f.groupId }, select: ['id'] });
    await this.folderItems.delete({ itemId, folderId: In(siblings.map((s) => s.id)) });
    const max = await this.folderItems.maximum('sort', { folderId }) ?? -1;
    await this.folderItems.save(this.folderItems.create({ folderId, itemId, sort: max + 1 }));
    return { ok: true };
  }
  async removeItemFromFolder(user: User, folderId: number, itemId: number) {
    const f = await this.getFolder(user, folderId);
    this.assertCanManage(f, user);
    await this.folderItems.delete({ folderId, itemId });
    return { ok: true };
  }
  async reorderFolderItems(user: User, folderId: number, entries: D.ReorderEntry[]) {
    const f = await this.getFolder(user, folderId);
    this.assertCanManage(f, user);
    await this.ds.transaction(async (m) => {
      for (const e of entries) {
        const fi = await m.findOne(FolderItem, { where: { folderId, itemId: e.id } });
        if (!fi) throw new NotFoundException(`条目 ${e.id} 不在该文件夹`);
        await m.update(FolderItem, fi.id, { sort: e.sort });
      }
    });
    return { ok: true };
  }

  /** 文件夹自身排序（与链接同一 sort 空间，卡片混排定位） */
  async reorderFolders(user: User, entries: D.ReorderEntry[]) {
    await this.ds.transaction(async (m) => {
      for (const e of entries) {
        const f = await m.findOne(Folder, { where: { id: e.id } });
        if (!f || !this.visibleTo(f, user)) throw new NotFoundException(`文件夹 ${e.id} 不存在`);
        this.assertCanManage(f, user);
        await m.update(Folder, e.id, { sort: e.sort });
      }
    });
    return { ok: true };
  }

  // ---- 状态点探测 ----
  private statusCache = new Map<string, { at: number; status: string; ms: number | null }>();
  /**
   * 只探测带 lanUrl 的条目（自托管内网服务）：普通收藏链接不探，避免服务端
   * 批量请求公网站点。mode=lan 探 lanUrl，mode=wan 探 url（仍限带 lanUrl 的条目）。
   * 不可见/无 lanUrl 的 id 返回 unknown，不泄露存在性。并发 8、单探 2.5s、缓存 30s。
   */
  async itemStatus(user: User | null, dto: D.ItemStatusDto) {
    const mode = dto.mode ?? 'lan';
    const ids = [...new Set(dto.ids)].slice(0, 200);
    const rows = ids.length ? await this.items.find({ where: { id: In(ids) } }) : [];
    const byId = new Map(rows.filter((i) => this.visibleTo(i, user)).map((i) => [i.id, i]));
    const results: Array<{ id: number; status: string; ms: number | null }> = [];
    const queue = ids.map((id) => async () => {
      const item = byId.get(id);
      if (!item || !item.lanUrl) { results.push({ id, status: 'unknown', ms: null }); return; }
      const target = mode === 'lan' ? item.lanUrl : item.url;
      const key = `${id}:${mode}:${target}`;
      const hit = this.statusCache.get(key);
      if (hit && Date.now() - hit.at < 30000) { results.push({ id, status: hit.status, ms: hit.ms }); return; }
      const r = await probeUrl(target);
      this.statusCache.set(key, { at: Date.now(), status: r.status, ms: r.ms });
      if (this.statusCache.size > 1000) this.statusCache.clear();
      results.push({ id, status: r.status, ms: r.ms });
    });
    for (let i = 0; i < queue.length; i += 8) await Promise.all(queue.slice(i, i + 8).map((f) => f()));
    results.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    return { mode, results };
  }

  // ---- 隐藏公共内容（按人） ----
  async setHidden(user: User, targetType: 'group' | 'item' | 'folder', targetId: number, hide: boolean) {
    const row = targetType === 'group' ? await this.getGroup(user, targetId)
      : targetType === 'item' ? await this.getItem(user, targetId) : await this.getFolder(user, targetId);
    if (row.visibility !== 'public') throw new BadRequestException('只能隐藏公共内容，私有内容请直接删除');
    if (hide) {
      const exist = await this.hidden.findOne({ where: { userId: user.id, targetType, targetId } });
      if (!exist) await this.hidden.save(this.hidden.create({ userId: user.id, targetType, targetId }));
    } else {
      await this.hidden.delete({ userId: user.id, targetType, targetId });
    }
    return { ok: true, hidden: hide };
  }
  async listHidden(user: User) {
    const rows = await this.hidden.find({ where: { userId: user.id }, order: { id: 'ASC' } });
    // 导航类补名称供「已隐藏」恢复列表展示；内容类（prompt 等）由内容页自行取标题
    const idsOf = (t: string) => rows.filter((r) => r.targetType === t).map((r) => r.targetId);
    const [gs, is, fs] = await Promise.all([
      idsOf('group').length ? this.groups.find({ where: { id: In(idsOf('group')) } }) : [],
      idsOf('item').length ? this.items.find({ where: { id: In(idsOf('item')) } }) : [],
      idsOf('folder').length ? this.folders.find({ where: { id: In(idsOf('folder')) } }) : [],
    ]);
    const nameOf = (t: string, id: number) =>
      t === 'group' ? gs.find((g) => g.id === id)?.name
      : t === 'item' ? is.find((i) => i.id === id)?.title
      : t === 'folder' ? fs.find((f) => f.id === id)?.name : undefined;
    return { hidden: rows.map((r) => ({ ...r, name: nameOf(r.targetType, r.targetId) ?? null })) };
  }

  /** 站点图标：仅对当前用户可见链接的 origin/icon 代理，防任意 SSRF */
  async siteIcon(user: User | null, target: string) {
    let tu: URL;
    try { tu = new URL(target); } catch { return null; }
    if (tu.protocol !== 'http:' && tu.protocol !== 'https:') return null;
    const { groups } = await this.listGroups(user);
    const items = groups.flatMap((g) => [...g.items, ...g.folders.flatMap((f) => f.items)]).filter(Boolean);
    // 精确 url/icon 优先，禁止按 iconUrl origin 匹配（公共图标同经 favicon 代理站，会串站）
    const match = matchSiteIconItem(items as any[], target);
    const isPrivate = /^(localhost|.*\.local)$/i.test(tu.hostname)
      || /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(tu.hostname)
      || !tu.hostname.includes('.');
    if (!match && !(user && isPrivate)) return null;
    return fetchSiteIcon(match?.iconUrl ?? '', [match?.url ?? '', match?.lanUrl ?? '', target]);
  }
}
