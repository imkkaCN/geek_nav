import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  NavItem, PREF_LAYOUTS, SiteMeta, User, UserClick, UserPin, UserPref, UserRecent,
  UserWallpaper, WALLPAPERS,
} from '../entities';
import { sniffAvatar } from '../users/avatar';
import { readUpload, removeUpload, saveUpload } from '../common/uploads';

/**
 * 第六阶段个人数据：prefs/pins/recent/clicks/site_meta/wallpaper。
 * 隔离原则：一切以登录用户 id 为界，查不到/别人的 item 统一 404；
 * pins/recent/clicks 只能指向自己可见的 item（公共或自己私有）。
 */
export const WALLPAPER_MAX_BYTES = 5 * 1024 * 1024;
const RECENT_CAP = 30;
const PIN_CAP = 100;

export interface PrefsDto {
  wallpaper: string; wallpaperUrl: string | null; layout: string;
  dockerView: string; monitorView: string; showClockWeather: boolean;
  weatherCity: string; weatherMode: string; weatherLat: number | null;
  weatherLon: number | null; weatherPlace: string;
  theme: string; linkMode: string; searchEngine: string; collapsedGroupIds: number[];
  showSearch: boolean; autoHideHeader: boolean; showAiAccess: boolean; liquidGlass: boolean; tourSeen: boolean;
}
export const PREF_DEFAULTS: PrefsDto = {
  wallpaper: 'aurora', wallpaperUrl: null, layout: 'cozy',
  dockerView: 'card', monitorView: 'card', showClockWeather: true,
  weatherCity: '北京', weatherMode: 'city', weatherLat: null, weatherLon: null,
  weatherPlace: '', theme: 'dark', linkMode: 'lan', searchEngine: 'google', collapsedGroupIds: [],
  showSearch: true, autoHideHeader: false, showAiAccess: true, liquidGlass: true, tourSeen: false,
};

@Injectable()
export class PersonalService {
  constructor(
    @InjectRepository(UserPref) private prefs: Repository<UserPref>,
    @InjectRepository(UserPin) private pins: Repository<UserPin>,
    @InjectRepository(UserRecent) private recent: Repository<UserRecent>,
    @InjectRepository(UserClick) private clicks: Repository<UserClick>,
    @InjectRepository(SiteMeta) private meta: Repository<SiteMeta>,
    @InjectRepository(UserWallpaper) private wallpapers: Repository<UserWallpaper>,
    @InjectRepository(NavItem) private items: Repository<NavItem>,
  ) {}

  // ---------- prefs ----------
  private toPrefsDto(row: UserPref | null): PrefsDto {
    if (!row) return { ...PREF_DEFAULTS };
    return {
      wallpaper: row.wallpaper, wallpaperUrl: row.wallpaperUrl ?? null, layout: row.layout,
      dockerView: row.dockerView, monitorView: row.monitorView,
      showClockWeather: !!row.showClockWeather, weatherCity: row.weatherCity ?? '',
      weatherMode: row.weatherMode,
      weatherLat: row.weatherLat == null ? null : Number(row.weatherLat),
      weatherLon: row.weatherLon == null ? null : Number(row.weatherLon),
      weatherPlace: row.weatherPlace ?? '', theme: row.theme ?? 'dark',
      linkMode: row.linkMode ?? 'lan', searchEngine: row.searchEngine ?? 'google',
      collapsedGroupIds: (row.collapsedGroupIds ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0),
      showSearch: row.showSearch == null ? true : !!row.showSearch,
      autoHideHeader: !!row.autoHideHeader,
      showAiAccess: row.showAiAccess == null ? true : !!row.showAiAccess,
      liquidGlass: row.liquidGlass == null ? true : !!row.liquidGlass,
      tourSeen: !!row.tourSeen,
    };
  }
  async getPrefs(user: User) {
    return { prefs: this.toPrefsDto(await this.prefs.findOne({ where: { userId: user.id } })) };
  }
  /** 部分更新 + 白名单校验；layout 接受前端 comfortable 别名，落库 cozy（现网口径）。 */
  async updatePrefs(user: User, patch: Record<string, unknown>) {
    const cur = this.toPrefsDto(await this.prefs.findOne({ where: { userId: user.id } }));
    const next: PrefsDto = { ...cur };
    const bad = (k: string) => new BadRequestException(`prefs.${k} 不合法`);
    for (const [k, v] of Object.entries(patch ?? {})) {
      switch (k) {
        case 'wallpaper':
          if (!(WALLPAPERS as readonly string[]).includes(v as string) &&
            !(typeof v === 'string' && /^solid-[0-9a-f]{6}$/.test(v))) throw bad(k);
          next.wallpaper = v as string; break;
        case 'wallpaperUrl':
          if (v !== null && (typeof v !== 'string' || v.length > 2048 ||
            (v !== '' && !/^https?:\/\//.test(v) && !v.startsWith('/api/') && !v.startsWith('/uploads/')))) throw bad(k);
          next.wallpaperUrl = (v as string) || null; break;
        case 'layout': {
          const layout = v === 'comfortable' ? 'cozy' : v;
          if (!(PREF_LAYOUTS as readonly string[]).includes(layout as string)) throw bad(k);
          next.layout = layout as string; break;
        }
        case 'dockerView': case 'monitorView':
          if (v !== 'card' && v !== 'list') throw bad(k);
          next[k] = v; break;
        case 'showClockWeather': case 'showSearch': case 'autoHideHeader': case 'showAiAccess': case 'liquidGlass': case 'tourSeen':
          if (typeof v !== 'boolean') throw bad(k);
          next[k] = v; break;
        case 'weatherCity': case 'weatherPlace':
          if (typeof v !== 'string' || v.length > 60) throw bad(k);
          next[k] = v.trim(); break;
        case 'weatherMode':
          if (v !== 'city' && v !== 'geo') throw bad(k);
          next.weatherMode = v; break;
        case 'weatherLat': case 'weatherLon': {
          if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) ||
            Math.abs(v) > (k === 'weatherLat' ? 90 : 180))) throw bad(k);
          next[k] = v as number | null; break;
        }
        case 'theme':
          if (!['dark', 'light', 'system'].includes(v as string)) throw bad(k);
          next.theme = v as string; break;
        case 'linkMode':
          if (v !== 'lan' && v !== 'wan') throw bad(k);
          next.linkMode = v; break;
        case 'searchEngine':
          if (typeof v !== 'string' || !/^[a-z0-9_-]{1,32}$/i.test(v)) throw bad(k);
          next.searchEngine = v; break;
        case 'collapsedGroupIds': {
          if (!Array.isArray(v) || v.length > 500 ||
            v.some((n) => !Number.isInteger(n) || (n as number) <= 0)) throw bad(k);
          next.collapsedGroupIds = [...new Set(v as number[])]; break;
        }
        default:
          throw new BadRequestException(`未知 prefs 字段：${k}`);
      }
    }
    const existing = await this.prefs.findOne({ where: { userId: user.id } });
    const row = { userId: user.id, ...next, collapsedGroupIds: next.collapsedGroupIds.join(',') || null } as Partial<UserPref>;
    if (existing) await this.prefs.save(Object.assign(existing, row));
    else await this.prefs.save(this.prefs.create(row));
    return { prefs: next };
  }

  // ---------- pins / recent / clicks ----------
  private async assertVisibleItem(user: User, itemId: number) {
    const item = await this.items.findOne({ where: { id: itemId } });
    if (!item || (item.visibility !== 'public' && item.ownerId !== user.id))
      throw new NotFoundException('链接不存在');
    return item;
  }
  private traceOut<T extends { itemId: number }>(rows: T[], extra: (r: T) => object) {
    return rows.map((r) => ({ itemId: r.itemId, ...extra(r) }));
  }

  async listPins(user: User) {
    const rows = await this.pins.find({ where: { userId: user.id }, order: { sort: 'ASC', id: 'ASC' } });
    return { pins: this.traceOut(rows, (r) => ({ sort: r.sort })) };
  }
  async addPin(user: User, itemId: number) {
    await this.assertVisibleItem(user, itemId);
    const rows = await this.pins.find({ where: { userId: user.id }, order: { sort: 'ASC', id: 'ASC' } });
    if (!rows.some((r) => r.itemId === itemId)) {
      if (rows.length >= PIN_CAP) throw new BadRequestException(`置顶最多 ${PIN_CAP} 个`);
      await this.pins.save(this.pins.create({
        userId: user.id, itemId, sort: rows.length ? Math.max(...rows.map((r) => r.sort)) + 1 : 0,
      }));
    }
    return this.listPins(user);
  }
  async removePin(user: User, itemId: number) {
    await this.pins.delete({ userId: user.id, itemId });
    return this.listPins(user);
  }
  /** 全量替换置顶顺序（拖拽排序）；任一 item 不可见整批拒绝。 */
  async replacePins(user: User, itemIds: number[]) {
    const ids = [...new Set(itemIds)];
    if (ids.length > PIN_CAP) throw new BadRequestException(`置顶最多 ${PIN_CAP} 个`);
    for (const id of ids) await this.assertVisibleItem(user, id);
    await this.pins.delete({ userId: user.id });
    for (const [i, itemId] of ids.entries())
      await this.pins.save(this.pins.create({ userId: user.id, itemId, sort: i }));
    return this.listPins(user);
  }

  async listRecent(user: User) {
    const rows = await this.recent.find({ where: { userId: user.id }, order: { atMs: 'DESC', updatedAt: 'DESC', id: 'DESC' } });
    return { recent: this.traceOut(rows.slice(0, RECENT_CAP), (r) => ({ atMs: Number(r.atMs), sort: r.sort })) };
  }
  async touchRecent(user: User, itemId: number) {
    await this.assertVisibleItem(user, itemId);
    const now = Date.now();
    const exist = await this.recent.findOne({ where: { userId: user.id, itemId } });
    if (exist) { exist.atMs = String(now); exist.sort = 0; exist.updatedAt = new Date(now); await this.recent.save(exist); }
    else await this.recent.save(this.recent.create({ userId: user.id, itemId, atMs: String(now), sort: 0 }));
    // 超出上限的旧记录清理（按 at_ms 倒序保留 RECENT_CAP 条）
    const rows = await this.recent.find({ where: { userId: user.id }, order: { atMs: 'DESC', id: 'DESC' } });
    for (const r of rows.slice(RECENT_CAP)) await this.recent.delete({ id: r.id });
    return this.listRecent(user);
  }
  async removeRecent(user: User, itemId: number) {
    await this.recent.delete({ userId: user.id, itemId });
    return this.listRecent(user);
  }
  async clearRecent(user: User) {
    await this.recent.delete({ userId: user.id });
    return { recent: [] };
  }

  async listClicks(user: User) {
    const rows = await this.clicks.find({ where: { userId: user.id }, order: { clicks: 'DESC', id: 'ASC' } });
    return { clicks: this.traceOut(rows, (r) => ({ clicks: r.clicks })) };
  }
  /** 点击计数 +1 并同步最近使用（点开即用过）；前端一次调用即可。 */
  async recordClick(user: User, itemId: number) {
    await this.assertVisibleItem(user, itemId);
    const exist = await this.clicks.findOne({ where: { userId: user.id, itemId } });
    if (exist) { exist.clicks = Math.min(99999, exist.clicks + 1); await this.clicks.save(exist); }
    else await this.clicks.save(this.clicks.create({ userId: user.id, itemId, clicks: 1 }));
    await this.touchRecent(user, itemId);
    return { ok: true, itemId, clicks: exist ? exist.clicks : 1 };
  }
  async clearClicks(user: User) {
    await this.clicks.delete({ userId: user.id });
    return { clicks: [] };
  }

  // ---------- site_meta ----------
  async getMeta() {
    const rows = await this.meta.find({ order: { key: 'ASC' } });
    return { meta: Object.fromEntries(rows.map((r) => [r.key, r.value])) };
  }
  async getMetaKey(key: string) {
    const row = await this.meta.findOne({ where: { key } });
    if (!row) throw new NotFoundException('meta 不存在');
    return { key: row.key, value: row.value, updatedAt: row.updatedAt };
  }
  async setMeta(key: string, value: string) {
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(key)) throw new BadRequestException('meta key 不合法');
    if (typeof value !== 'string' || value.length > 500) throw new BadRequestException('meta value 最长 500');
    const exist = await this.meta.findOne({ where: { key } });
    if (exist) { exist.value = value; await this.meta.save(exist); }
    else await this.meta.save(this.meta.create({ key, value }));
    return this.getMetaKey(key);
  }
  async deleteMeta(key: string) {
    await this.meta.delete({ key });
    return { ok: true };
  }
  /** 站点 icon/favicon 上传（仅管理员，控制器 @Roles）：文件落 UPLOAD_DIR/site，meta 只存链接。 */
  async uploadSiteIcon(kind: 'icon' | 'favicon', file: { buffer: Buffer; mimetype?: string } | undefined) {
    if (!file?.buffer?.length)
      throw new BadRequestException({ code: 'SITE_ICON_EMPTY', message: '未收到图片文件（字段名 file）' });
    if (file.buffer.length > 2 * 1024 * 1024)
      throw new BadRequestException({ code: 'SITE_ICON_TOO_LARGE', message: '图标不能超过 2MB' });
    const b = file.buffer;
    const isIco = b.length >= 4 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0;
    const info = sniffAvatar(b);
    const mime = info?.mime ?? (isIco ? 'image/x-icon' : null);
    if (!mime)
      throw new BadRequestException({ code: 'SITE_ICON_BAD_FORMAT', message: '只支持 PNG/JPEG/WebP/GIF/ICO 图片' });
    const key = kind === 'icon' ? 'iconUrl' : 'faviconUrl';
    const old = (await this.meta.findOne({ where: { key } }))?.value;
    const saved = await saveUpload('site', 0, b, mime);
    try { await this.setMeta(key, saved.url); }
    catch (e) { await removeUpload(saved.filePath); throw e; }
    if (old?.startsWith('/uploads/site/')) await removeUpload(old.replace('/uploads/', ''));
    return { key, url: saved.url, mime, size: b.length };
  }

  // ---------- wallpaper ----------
  async uploadWallpaper(user: User, file: { buffer: Buffer; mimetype?: string } | undefined) {
    if (!file?.buffer?.length)
      throw new BadRequestException({ code: 'WALLPAPER_EMPTY', message: '未收到壁纸文件（字段名 file）' });
    if (file.buffer.length > WALLPAPER_MAX_BYTES)
      throw new BadRequestException({ code: 'WALLPAPER_TOO_LARGE', message: '壁纸不能超过 5MB' });
    const info = sniffAvatar(file.buffer); // 同头像魔数嗅探（PNG/JPEG/WebP/GIF）
    if (!info)
      throw new BadRequestException({ code: 'WALLPAPER_BAD_FORMAT', message: '只支持 PNG/JPEG/WebP/GIF 图片' });
    // 图片落文件存储（UPLOAD_DIR/wallpapers），DB 只存 file_path + wallpaper_url 链接
    const saved = await saveUpload('wallpapers', user.id, file.buffer, info.mime);
    const row = {
      userId: user.id, mime: info.mime, size: file.buffer.length,
      width: info.width, height: info.height, filePath: saved.filePath,
    };
    const exist = await this.wallpapers.findOne({ where: { userId: user.id } });
    const oldPath = exist?.filePath;
    try {
      if (exist) await this.wallpapers.save(Object.assign(exist, row));
      else await this.wallpapers.save(this.wallpapers.create(row));
    } catch (e) { await removeUpload(saved.filePath); throw e; }
    if (oldPath && oldPath !== saved.filePath) await removeUpload(oldPath);
    const url = saved.url;
    await this.updatePrefs(user, { wallpaper: 'custom', wallpaperUrl: url });
    return { wallpaperUrl: url, mime: info.mime, size: row.size, width: info.width, height: info.height };
  }
  async getWallpaper(userId: number) {
    const row = await this.wallpapers.findOne({ where: { userId } });
    if (!row) throw new NotFoundException('该用户未上传壁纸');
    let data: Buffer;
    try { data = await readUpload(row.filePath); }
    catch { throw new NotFoundException('壁纸文件不存在'); }
    return { mime: row.mime, data, updatedAt: row.updatedAt };
  }
  async removeWallpaper(user: User) {
    const exist = await this.wallpapers.findOne({ where: { userId: user.id } });
    await this.wallpapers.delete({ userId: user.id });
    await removeUpload(exist?.filePath); // 删记录同步删文件
    const { prefs } = await this.getPrefs(user);
    if (prefs.wallpaper === 'custom' || prefs.wallpaperUrl?.startsWith('/api/users/me/wallpaper') || prefs.wallpaperUrl?.startsWith('/uploads/wallpapers/'))
      await this.updatePrefs(user, { wallpaper: 'aurora', wallpaperUrl: null });
    return { ok: true };
  }
}
