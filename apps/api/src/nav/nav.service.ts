import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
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
  private assertCanCreateVisibility(user: User, v: Visibility, viaToken = false) {
    if (v === 'public' && viaToken) throw new ForbiddenException('API token 写入的内容只能私有，不能设为公共');
    if (v === 'public' && user.role !== 'admin') throw new ForbiddenException('只有管理员可以创建公共内容');
  }
  private visibleTo<T extends { visibility: Visibility; ownerId: number | null }>(row: T, user: User | null) {
    return row.visibility === 'public' || (user != null && row.ownerId === user.id);
  }
  private assertCanManage(row: { visibility: Visibility; ownerId: number | null }, user: User, viaToken = false) {
    // API token 只能动自己的私有内容：公共分组/条目/文件夹一律不碰（管理员令牌也不行）
    if (viaToken && row.visibility === 'public')
      throw new ForbiddenException('API token 不能修改或删除公共内容');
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
    // 文件夹树：parentId 自引用多层嵌套，空文件夹也是合法节点（照常返回）。
    // 隐藏文件夹须整棵子树隐藏：后代文件夹与其中链接都不能散显到分组直属区；
    // 若同一条目也在未隐藏文件夹里，保留（只在该文件夹内出现，不散显）。
    const folderById = new Map(visFolders.map((f) => [f.id, f]));
    const isShown = (f: Folder, seen = new Set<number>()): boolean => {
      if (hiddenSet.has(`folder:${f.id}`) || seen.has(f.id)) return false;
      if (f.parentId == null) return true;
      const parent = folderById.get(f.parentId);
      // 父级不在可见集（被隐藏/不可见/已删）：整棵不展示，避免子文件夹冒到根层
      if (!parent) return false;
      seen.add(f.id);
      return isShown(parent, seen);
    };
    const shownFolders = visFolders.filter((f) => isShown(f));
    const shownFolderIds = new Set(shownFolders.map((f) => f.id));
    const inShownFolder = new Set(fis.filter((fi) => shownFolderIds.has(fi.folderId)).map((fi) => fi.itemId));
    const inHiddenFolderOnly = new Set(
      fis.filter((fi) => !shownFolderIds.has(fi.folderId) && !inShownFolder.has(fi.itemId)).map((fi) => fi.itemId),
    );
    type FolderNode = Folder & { items: unknown[]; folders: FolderNode[] };
    const buildTree = (groupId: number): FolderNode[] => {
      const nodes = new Map<number, FolderNode>();
      for (const f of shownFolders.filter((x) => x.groupId === groupId))
        nodes.set(f.id, {
          ...f,
          items: fis.filter((fi) => fi.folderId === f.id)
            .map((fi) => itemById.get(fi.itemId))
            .filter((i) => i && !hiddenSet.has(`item:${i.id}`)),
          folders: [],
        });
      const roots: FolderNode[] = [];
      for (const node of nodes.values()) {
        const parent = node.parentId != null ? nodes.get(node.parentId) : undefined;
        if (parent) parent.folders.push(node);
        else roots.push(node); // 根层（parentId 为空）；异常孤儿也兜底到根层不丢数据
      }
      const sortTree = (list: FolderNode[]) => {
        list.sort((a, b) => a.sort - b.sort || a.id - b.id);
        list.forEach((n) => sortTree(n.folders));
      };
      sortTree(roots);
      return roots;
    };
    return {
      groups: groups
        .filter((g) => !hiddenSet.has(`group:${g.id}`))
        .map((g) => ({
          ...g,
          items: visItems.filter((i) => i.groupId === g.id && !hiddenSet.has(`item:${i.id}`) && !inHiddenFolderOnly.has(i.id)),
          folders: buildTree(g.id),
        })),
    };
  }

  // ---- groups ----
  async createGroup(user: User, dto: D.CreateGroupDto, viaToken = false) {
    const visibility = dto.visibility ?? 'private';
    this.assertCanCreateVisibility(user, visibility, viaToken);
    const max = await this.groups.maximum('sort', visibility === 'public' ? { visibility } : { ownerId: user.id }) ?? -1;
    return this.groups.save(this.groups.create({ name: dto.name.trim(), icon: this.cleanIcon(dto.icon), visibility, ownerId: visibility === 'public' ? null : user.id, sort: max + 1 }));
  }
  private async getGroup(user: User | null, id: number) {
    const g = await this.groups.findOne({ where: { id } });
    if (!g || !this.visibleTo(g, user)) throw new NotFoundException('分组不存在');
    return g;
  }
  async updateGroup(user: User, id: number, dto: D.UpdateGroupDto, viaToken = false) {
    const g = await this.getGroup(user, id);
    this.assertCanManage(g, user, viaToken);
    if (dto.visibility && dto.visibility !== g.visibility) {
      this.assertCanCreateVisibility(user, dto.visibility, viaToken);
      g.ownerId = dto.visibility === 'public' ? null : user.id;
    }
    Object.assign(g, { name: dto.name?.trim() ?? g.name, icon: dto.icon !== undefined ? this.cleanIcon(dto.icon) : g.icon, visibility: dto.visibility ?? g.visibility });
    return this.groups.save(g);
  }
  async deleteGroup(user: User, id: number, viaToken = false) {
    const g = await this.getGroup(user, id);
    this.assertCanManage(g, user, viaToken);
    await this.groups.remove(g);
    return { ok: true };
  }
  async reorderGroups(user: User, entries: D.ReorderEntry[], viaToken = false) {
    await this.ds.transaction(async (m) => {
      for (const e of entries) {
        const g = await m.findOne(NavGroup, { where: { id: e.id } });
        if (!g || !this.visibleTo(g, user)) throw new NotFoundException(`分组 ${e.id} 不存在`);
        this.assertCanManage(g, user, viaToken);
        await m.update(NavGroup, e.id, { sort: e.sort });
      }
    });
    return { ok: true };
  }

  // ---- items ----
  async createItem(user: User, dto: D.CreateItemDto, viaToken = false) {
    const g = await this.getGroup(user, dto.groupId);
    const visibility = dto.visibility ?? g.visibility;
    this.assertCanCreateVisibility(user, visibility, viaToken);
    if (g.visibility === 'public' && (viaToken || user.role !== 'admin')) throw new ForbiddenException('不能往公共分组添加内容');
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
  async updateItem(user: User, id: number, dto: D.UpdateItemDto, viaToken = false) {
    const i = await this.getItem(user, id);
    this.assertCanManage(i, user, viaToken);
    if (dto.visibility && dto.visibility !== i.visibility) {
      this.assertCanCreateVisibility(user, dto.visibility, viaToken);
      i.ownerId = dto.visibility === 'public' ? null : user.id;
    }
    if (dto.groupId && dto.groupId !== i.groupId) {
      const g = await this.getGroup(user, dto.groupId);
      if (g.visibility === 'private' && g.ownerId !== user.id) throw new NotFoundException('分组不存在');
      if (g.visibility === 'public' && (viaToken || user.role !== 'admin')) throw new ForbiddenException('不能移入公共分组');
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
  async deleteItem(user: User, id: number, viaToken = false) {
    const i = await this.getItem(user, id);
    this.assertCanManage(i, user, viaToken);
    await this.items.remove(i);
    return { ok: true };
  }
  async reorderItems(user: User, entries: D.ReorderEntry[], viaToken = false) {
    await this.ds.transaction(async (m) => {
      for (const e of entries) {
        const i = await m.findOne(NavItem, { where: { id: e.id } });
        if (!i || !this.visibleTo(i, user)) throw new NotFoundException(`条目 ${e.id} 不存在`);
        this.assertCanManage(i, user, viaToken);
        await m.update(NavItem, e.id, { sort: e.sort });
      }
    });
    return { ok: true };
  }

  // ---- folders（多层嵌套：parentId 自引用，空文件夹合法，深度上限防失控）----
  static readonly MAX_FOLDER_DEPTH = 10;
  private async getFolder(user: User | null, id: number) {
    const f = await this.folders.findOne({ where: { id } });
    if (!f || !this.visibleTo(f, user)) throw new NotFoundException('文件夹不存在');
    return f;
  }
  /** 同组全部文件夹（含不可见的同组行只用于结构校验，调用方已先验权限） */
  private async groupFolders(groupId: number) {
    return this.folders.find({ where: { groupId } });
  }
  /** 文件夹深度：根层=1；环/断链按已走步数截断，不死循环 */
  private folderDepth(byId: Map<number, Folder>, f: Folder): number {
    let depth = 1; let cur = f; const seen = new Set([f.id]);
    while (cur.parentId != null) {
      const parent = byId.get(cur.parentId);
      if (!parent || seen.has(parent.id)) break;
      seen.add(parent.id); depth++; cur = parent;
    }
    return depth;
  }
  /** 子树高度：叶子=1 */
  private folderHeight(byId: Map<number, Folder>, root: Folder): number {
    const children = new Map<number, Folder[]>();
    for (const f of byId.values())
      if (f.parentId != null) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f]);
    const walk = (f: Folder, seen: Set<number>): number => {
      if (seen.has(f.id)) return 0;
      seen.add(f.id);
      const kids = children.get(f.id) ?? [];
      return kids.length ? 1 + Math.max(...kids.map((k) => walk(k, seen))) : 1;
    };
    return walk(root, new Set());
  }
  /**
   * 校验父文件夹可挂：同分组、同可见性、同 owner（公共树/私有树不混挂，
   * 免得访客看到公共父级下冒出私有子级或反之）；深度不超上限。
   * moving 传入时另查防环（不能挂到自己/后代下）与子树总高。
   */
  private async assertParentFolder(
    user: User, parentId: number, groupId: number, visibility: Visibility,
    ownerId: number | null, moving?: Folder,
  ): Promise<Folder> {
    const parent = await this.getFolder(user, parentId);
    this.assertCanManage(parent, user); // 父文件夹结构校验
    if (parent.groupId !== groupId) throw new BadRequestException('父文件夹不在同一分组');
    if (parent.visibility !== visibility || parent.ownerId !== ownerId)
      throw new BadRequestException('父文件夹与当前文件夹可见性不一致');
    const all = await this.groupFolders(groupId);
    const byId = new Map(all.map((f) => [f.id, f]));
    if (moving) {
      // 沿新父级向上走，碰到自己即成环
      let cur: Folder | undefined = parent; const seen = new Set<number>();
      while (cur) {
        if (cur.id === moving.id) throw new BadRequestException('不能把文件夹移到自己或子文件夹下面');
        if (seen.has(cur.id)) break;
        seen.add(cur.id);
        cur = cur.parentId != null ? byId.get(cur.parentId) : undefined;
      }
    }
    const depth = this.folderDepth(byId, parent) + (moving ? this.folderHeight(byId, moving) : 1);
    if (depth > NavService.MAX_FOLDER_DEPTH)
      throw new BadRequestException(`文件夹嵌套不能超过 ${NavService.MAX_FOLDER_DEPTH} 层`);
    return parent;
  }
  async createFolder(user: User, dto: D.CreateFolderDto, viaToken = false) {
    const g = await this.getGroup(user, dto.groupId);
    const visibility = dto.visibility ?? g.visibility;
    this.assertCanCreateVisibility(user, visibility, viaToken);
    if (g.visibility === 'public' && (viaToken || user.role !== 'admin')) throw new ForbiddenException('不能在公共分组建文件夹');
    if (g.visibility === 'private' && g.ownerId !== user.id) throw new NotFoundException('分组不存在');
    const ownerId = visibility === 'public' ? null : user.id;
    const parentId = dto.parentId ?? null;
    if (parentId != null) await this.assertParentFolder(user, parentId, g.id, visibility, ownerId);
    // 根层与链接同一 sort 空间混排；子文件夹只与同父级兄弟排序
    const max = parentId == null
      ? await this.folders.maximum('sort', { groupId: g.id, parentId: IsNull() }) ?? -1
      : await this.folders.maximum('sort', { parentId }) ?? -1;
    const rootItemMax = parentId == null ? await this.items.maximum('sort', { groupId: g.id }) ?? -1 : -1;
    return this.folders.save(this.folders.create({
      groupId: g.id, parentId, name: dto.name.trim(),
      description: dto.description?.trim() || null, icon: this.cleanIcon(dto.icon),
      visibility, ownerId, sort: Math.max(max, rootItemMax) + 1,
    }));
  }
  async updateFolder(user: User, id: number, dto: D.UpdateFolderDto, viaToken = false) {
    const f = await this.getFolder(user, id);
    this.assertCanManage(f, user, viaToken);
    const visibility = dto.visibility ?? f.visibility;
    const ownerId = visibility === 'public' ? null : (dto.visibility && dto.visibility !== f.visibility ? user.id : f.ownerId);
    if (dto.visibility && dto.visibility !== f.visibility) this.assertCanCreateVisibility(user, dto.visibility, viaToken);
    // 移动：parentId 不传不动，null 移到根层，数字挂到该文件夹下
    let parentId = f.parentId ?? null;
    if (dto.parentId !== undefined && dto.parentId !== parentId) {
      parentId = dto.parentId;
      if (parentId != null) await this.assertParentFolder(user, parentId, f.groupId, visibility, ownerId, f);
      const max = parentId == null
        ? Math.max(
            await this.folders.maximum('sort', { groupId: f.groupId, parentId: IsNull() }) ?? -1,
            await this.items.maximum('sort', { groupId: f.groupId }) ?? -1)
        : await this.folders.maximum('sort', { parentId }) ?? -1;
      f.sort = max + 1;
    } else if (dto.visibility && dto.visibility !== f.visibility && parentId != null) {
      // 只改可见性：与父级不一致则脱离父级到根层，整棵子树随之改（见下）
      const parent = await this.folders.findOne({ where: { id: parentId } });
      if (!parent || parent.visibility !== visibility || parent.ownerId !== ownerId) parentId = null;
    }
    Object.assign(f, {
      name: dto.name?.trim() ?? f.name,
      description: dto.description !== undefined ? (dto.description.trim() || null) : f.description,
      icon: dto.icon !== undefined ? this.cleanIcon(dto.icon) : f.icon,
      visibility, ownerId, parentId,
    });
    const saved = await this.folders.save(f);
    if (dto.visibility && dto.visibility !== undefined) {
      // 可见性级联整棵子树，保持同树同可见性/owner 不变量
      const all = await this.groupFolders(f.groupId);
      const queue = all.filter((x) => x.parentId === f.id);
      const seen = new Set<number>([f.id]);
      while (queue.length) {
        const cur = queue.shift()!;
        if (seen.has(cur.id)) continue;
        seen.add(cur.id);
        if (cur.visibility !== visibility || cur.ownerId !== ownerId) {
          cur.visibility = visibility; cur.ownerId = ownerId;
          await this.folders.save(cur);
        }
        queue.push(...all.filter((x) => x.parentId === cur.id));
      }
    }
    return saved;
  }
  /**
   * 解散文件夹：只删本层，链接保留在分组里；子文件夹提升到被解散层的父级
   * （根层解散则子文件夹变根层），不连带删整棵树。
   */
  async dissolveFolder(user: User, id: number, viaToken = false) {
    const f = await this.getFolder(user, id);
    this.assertCanManage(f, user, viaToken);
    await this.ds.transaction(async (m) => {
      const children = await m.find(Folder, { where: { parentId: f.id }, order: { sort: 'ASC', id: 'ASC' } });
      let max = f.parentId == null
        ? Math.max(
            await m.maximum(Folder, 'sort', { groupId: f.groupId, parentId: IsNull() }) ?? -1,
            await m.maximum(NavItem, 'sort', { groupId: f.groupId }) ?? -1)
        : await m.maximum(Folder, 'sort', { parentId: f.parentId }) ?? -1;
      for (const child of children)
        await m.update(Folder, child.id, { parentId: f.parentId ?? null, sort: ++max });
      await m.delete(FolderItem, { folderId: f.id });
      await m.delete(Folder, { id: f.id });
    });
    return { ok: true };
  }
  /** 文件夹转为分组：同名分组复用否则新建；子文件夹升为新分组根层，整棵子树书签跟随 */
  async folderToGroup(user: User, id: number, viaToken = false) {
    const f = await this.getFolder(user, id);
    this.assertCanManage(f, user, viaToken);
    return this.ds.transaction(async (m) => {
      let group = await m.findOne(NavGroup, { where: { name: f.name, ownerId: f.ownerId ?? IsNull(), visibility: f.visibility } });
      if (!group) {
        const max = await m.maximum(NavGroup, 'sort', { ownerId: f.ownerId ?? IsNull() }) ?? -1;
        group = await m.save(NavGroup, m.create(NavGroup, { name: f.name, icon: null, visibility: f.visibility, ownerId: f.ownerId, sort: max + 1 }));
      }
      const all = await m.find(Folder, { where: { groupId: f.groupId } });
      const subtree: Folder[] = []; const queue = [f]; const seen = new Set<number>();
      while (queue.length) { const cur = queue.shift()!; if (seen.has(cur.id)) continue; seen.add(cur.id); subtree.push(cur); queue.push(...all.filter((x) => x.parentId === cur.id)); }
      const fis = await m.find(FolderItem, { where: { folderId: In(subtree.map((x) => x.id)) } });
      for (const fi of fis) await m.update(NavItem, fi.itemId, { groupId: group.id });
      for (const sub of subtree) {
        if (sub.id === f.id) continue;
        await m.update(Folder, sub.id, { groupId: group.id, parentId: sub.parentId === f.id ? null : sub.parentId });
      }
      await m.delete(FolderItem, { folderId: f.id });
      await m.delete(Folder, { id: f.id });
      return { ok: true, groupId: group.id, groupName: group.name };
    });
  }
  async addItemToFolder(user: User, folderId: number, itemId: number, viaToken = false) {
    const f = await this.getFolder(user, folderId);
    this.assertCanManage(f, user, viaToken);
    const i = await this.getItem(user, itemId);
    this.assertCanManage(i, user, viaToken);
    if (i.groupId !== f.groupId) throw new BadRequestException('条目与文件夹不在同一分组');
    // 一个条目在同分组内至多进一个文件夹：先移出旧文件夹
    const siblings = await this.folders.find({ where: { groupId: f.groupId }, select: ['id'] });
    await this.folderItems.delete({ itemId, folderId: In(siblings.map((s) => s.id)) });
    const max = await this.folderItems.maximum('sort', { folderId }) ?? -1;
    await this.folderItems.save(this.folderItems.create({ folderId, itemId, sort: max + 1 }));
    return { ok: true };
  }
  async removeItemFromFolder(user: User, folderId: number, itemId: number, viaToken = false) {
    const f = await this.getFolder(user, folderId);
    this.assertCanManage(f, user, viaToken);
    await this.folderItems.delete({ folderId, itemId });
    return { ok: true };
  }
  async reorderFolderItems(user: User, folderId: number, entries: D.ReorderEntry[], viaToken = false) {
    const f = await this.getFolder(user, folderId);
    this.assertCanManage(f, user, viaToken);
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
  async reorderFolders(user: User, entries: D.ReorderEntry[], viaToken = false) {
    await this.ds.transaction(async (m) => {
      for (const e of entries) {
        const f = await m.findOne(Folder, { where: { id: e.id } });
        if (!f || !this.visibleTo(f, user)) throw new NotFoundException(`文件夹 ${e.id} 不存在`);
        this.assertCanManage(f, user, viaToken);
        await m.update(Folder, e.id, { sort: e.sort });
      }
    });
    return { ok: true };
  }

  /** 书签搜索（AI 工具先搜后写）：可见条目按标题/URL/描述匹配，扁平返回 */
  async searchItems(user: User | null, q?: string) {
    const where = user
      ? [{ visibility: 'public' as Visibility }, { ownerId: user.id }]
      : [{ visibility: 'public' as Visibility }];
    let rows = await this.items.find({ where, order: { sort: 'ASC', id: 'ASC' } });
    if (q?.trim()) {
      const needle = q.trim().toLowerCase();
      rows = rows.filter((r) => [r.title, r.url, r.description]
        .some((x) => typeof x === 'string' && x.toLowerCase().includes(needle)));
    }
    return { items: rows };
  }
  async getItemDetail(user: User | null, id: number) { return this.getItem(user, id); }

  /**
   * 扁平书签批量导入（AI 工具友好）：entries 每条带 group（分组名，默认「书签」）与
   * folderPath（文件夹路径，如 开发/文档，自动建、≤10 层）。转成 importNav 结构复用去重：
   * 分组同名复用、同组同 URL 跳过、文件夹同父同名复用，全部私有。
   */
  async importBookmarks(user: User, entries: D.ImportBookmarkEntryDto[]) {
    type FolderNode = { name: string; itemUrls: string[]; folders: FolderNode[] };
    const groups = new Map<string, { name: string; items: any[]; folders: FolderNode[] }>();
    for (const e of entries) {
      const gname = (e.group ?? '').trim() || '书签';
      let g = groups.get(gname);
      if (!g) { g = { name: gname, items: [], folders: [] }; groups.set(gname, g); }
      g.items.push({ title: e.title, url: e.url, lanUrl: e.lanUrl ?? null, description: e.description ?? null, iconUrl: e.iconUrl ?? null });
      const parts = (e.folderPath ?? '').split('/').map((x) => x.trim()).filter(Boolean).slice(0, 10);
      let level = g.folders;
      parts.forEach((part, idx) => {
        let node = level.find((f) => f.name === part);
        if (!node) { node = { name: part, itemUrls: [], folders: [] }; level.push(node); }
        if (idx === parts.length - 1) node.itemUrls.push(e.url);
        level = node.folders;
      });
    }
    return this.importNav(user, { groups: [...groups.values()] } as D.ImportNavDto);
  }

  // ---- 批量导入（书签/备份导航部分）----
  /**
   * 一片一事务：分组同名复用、同组同 URL 跳过、文件夹同名复用并补齐归属关系，
   * 全部建为导入者私有。链接只验格式（http/https/ftp，允许 localhost/内网 IP/无后缀主机名），
   * 绝不探活/抓图标——能不能访问不影响导入。坏条目逐条计 failed，不中断整片。
   * 前端分片（约 100 条/片）调用以驱动进度条；文件夹放在所属分组最后一片，
   * itemUrls 按 URL 解析到本组已有+本片新建条目。
   */
  async importNav(user: User, dto: D.ImportNavDto) {
    const res = { created: 0, skipped: 0, failed: 0, errors: [] as string[] };
    const fail = (label: string, msg: string) => {
      res.failed++;
      if (res.errors.length < 8) res.errors.push(`${label}：${msg}`);
    };
    const validUrl = (raw: string): string | null => {
      const url = (raw ?? '').trim();
      if (!url || url.length > 2048) return null;
      try {
        const u = new URL(url);
        if (!['http:', 'https:', 'ftp:'].includes(u.protocol) || !u.hostname) return null;
      } catch { return null; }
      return url;
    };
    await this.ds.transaction(async (m) => {
      const groupsRepo = m.getRepository(NavGroup);
      const itemsRepo = m.getRepository(NavItem);
      const foldersRepo = m.getRepository(Folder);
      const folderItemsRepo = m.getRepository(FolderItem);
      let groupSort = await groupsRepo.maximum('sort', { ownerId: user.id }) ?? -1;
      const myGroups = new Map(
        (await groupsRepo.find({ where: { ownerId: user.id, visibility: 'private' } })).map((g) => [g.name, g]),
      );
      for (const g of dto.groups) {
        const name = (g.name ?? '').trim().slice(0, 128) || '浏览器书签';
        let group = myGroups.get(name);
        if (!group) {
          group = await groupsRepo.save(groupsRepo.create({
            name, icon: this.cleanIcon(g.icon?.slice(0, 512)), visibility: 'private',
            ownerId: user.id, sort: ++groupSort,
          }));
          myGroups.set(name, group);
          if (g.countGroup !== false) res.created++;
        } else if (g.countGroup !== false) res.skipped++;

        // 条目：已有 URL 跳过，批内重复跳过，其余整批落库
        const existingItems = await itemsRepo.find({ where: { groupId: group.id } });
        const idByUrl = new Map(existingItems.map((i) => [i.url, i.id]));
        let itemSort = existingItems.reduce((mx, i) => Math.max(mx, i.sort), -1);
        const toCreate: NavItem[] = [];
        const pendingUrls = new Set<string>();
        for (const item of g.items ?? []) {
          const title = (item.title ?? '').trim().slice(0, 255);
          const url = validUrl(item.url);
          if (!url) { fail(`链接「${title || item.url}」`, '地址格式不正确'); continue; }
          if (idByUrl.has(url) || pendingUrls.has(url)) { res.skipped++; continue; }
          pendingUrls.add(url);
          let lanUrl: string | null = null;
          try { lanUrl = this.cleanLanUrl(item.lanUrl); } catch { lanUrl = null; }
          toCreate.push(itemsRepo.create({
            groupId: group.id, title: title || new URL(url).hostname, url, lanUrl,
            description: item.description?.trim().slice(0, 512) || null,
            iconUrl: this.cleanIcon(item.iconUrl?.slice(0, 512)),
            visibility: 'private', ownerId: user.id, sort: ++itemSort,
          }));
        }
        if (toCreate.length) {
          const saved = await itemsRepo.save(toCreate);
          for (const i of saved) idByUrl.set(i.url, i.id);
          res.created += saved.length;
        }

        // 文件夹树：同父级同名复用（仍补归属与子级，支持中断后重导），空文件夹照建；
        // 多层嵌套按真实层级落库，深度上限 10 层，超限逐条计 failed。
        const existingFolders = await foldersRepo.find({ where: { groupId: group.id } });
        const folderByParentName = new Map(existingFolders.map((f) => [`${f.parentId ?? 0}:${f.name}`, f]));
        const sortByParent = new Map<number, number>();
        for (const f of existingFolders)
          sortByParent.set(f.parentId ?? 0, Math.max(sortByParent.get(f.parentId ?? 0) ?? -1, f.sort));
        const wanted = new Map<number, number>(); // itemId -> folderId（同条目多文件夹时后者胜）
        const importFolder = async (
          folder: D.ImportFolderDto, parentId: number | null, depth: number,
        ): Promise<void> => {
          const fname = (folder.name ?? '').trim().slice(0, 128);
          if (!fname) { fail('文件夹', '名称为空'); return; }
          if (depth > 10) { fail(`文件夹「${fname}」`, '嵌套超过 10 层'); return; }
          const key = `${parentId ?? 0}:${fname}`;
          let row = folderByParentName.get(key);
          if (row) res.skipped++;
          else {
            const sort = (sortByParent.get(parentId ?? 0) ?? -1) + 1;
            sortByParent.set(parentId ?? 0, sort);
            row = await foldersRepo.save(foldersRepo.create({
              groupId: group.id, parentId, name: fname,
              description: folder.description?.trim().slice(0, 512) || null,
              icon: this.cleanIcon(folder.icon?.slice(0, 512)),
              visibility: 'private', ownerId: user.id, sort,
            }));
            folderByParentName.set(key, row);
            res.created++;
          }
          for (const url of folder.itemUrls ?? []) {
            const itemId = idByUrl.get(url.trim());
            if (itemId) wanted.set(itemId, row.id);
          }
          for (const sub of folder.folders ?? []) await importFolder(sub, row.id, depth + 1);
        };
        for (const folder of g.folders ?? []) await importFolder(folder, null, 1);
        if (wanted.size) {
          const groupFolderIds = [...folderByParentName.values()].map((f) => f.id);
          const relations = await folderItemsRepo.find({ where: { folderId: In(groupFolderIds) } });
          const current = new Map(relations.map((r) => [r.itemId, r]));
          const sortByFolder = new Map<number, number>();
          for (const r of relations)
            sortByFolder.set(r.folderId, Math.max(sortByFolder.get(r.folderId) ?? -1, r.sort));
          const toInsert: FolderItem[] = [];
          for (const [itemId, folderId] of wanted) {
            const cur = current.get(itemId);
            if (cur?.folderId === folderId) continue;
            if (cur) await folderItemsRepo.delete({ id: cur.id });
            const sort = (sortByFolder.get(folderId) ?? -1) + 1;
            sortByFolder.set(folderId, sort);
            toInsert.push(folderItemsRepo.create({ folderId, itemId, sort }));
          }
          if (toInsert.length) await folderItemsRepo.save(toInsert);
        }
      }
    });
    return res;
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
    const flatFolder = (f: any): any[] => [...(f.items ?? []), ...(f.folders ?? []).flatMap(flatFolder)];
    const items = groups.flatMap((g) => [...g.items, ...g.folders.flatMap(flatFolder)]).filter(Boolean);
    // 精确 url/icon 优先，禁止按 iconUrl origin 匹配（公共图标同经 favicon 代理站，会串站）
    const match = matchSiteIconItem(items as any[], target);
    const isPrivate = /^(localhost|.*\.local)$/i.test(tu.hostname)
      || /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(tu.hostname)
      || !tu.hostname.includes('.');
    if (!match && !(user && isPrivate)) return null;
    return fetchSiteIcon(match?.iconUrl ?? '', [match?.url ?? '', match?.lanUrl ?? '', target]);
  }
}
