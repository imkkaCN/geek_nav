import { Injectable, Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Folder, FolderItem, NavGroup, NavItem, SiteMeta } from '../entities';
// 初始数据：public「常用网站」16 文件夹 / 219 站，图标为仓库内本地文件
// （apps/web-react/public/nav-icons/，对外路径 /nav-icons/<hash>.<ext>，不外链不失效）
import commonSites from './common-sites-seed.json';

export type SeedMode = 'off' | 'staging' | 'prod';
/**
 * 种子冲突策略：
 * - SEED_MODE=off：永不种（数据迁移目标库用，避免与迁入公共分组重复）。
 * - SEED_MODE=staging / prod：空库首启种一次「常用网站」；已有同名 public
 *   分组（旧版本种的/迁入的/用户改过的）一律不覆盖，只补 seededCommonSites=1
 *   标记，之后管理员删掉也不复活。重启幂等。
 * 未设置时按 DB_NAME 推断：含 staging -> staging，否则 prod（保持旧行为）。
 */
export function resolveSeedMode(cfg?: { get(k: string): string | undefined }): SeedMode {
  const raw = (cfg?.get('SEED_MODE') || process.env.SEED_MODE || '').toLowerCase();
  if (raw === 'off' || raw === 'staging' || raw === 'prod') return raw;
  const db = cfg?.get('DB_NAME') || process.env.DB_NAME || '';
  return db.includes('staging') ? 'staging' : 'prod';
}

interface SeedItem { title: string; url: string; description: string | null; iconUrl: string | null; sort: number }
interface SeedFolder { name: string; description: string | null; icon: string | null; sort: number; items: SeedItem[] }

/** 常用网站公共分组只种一次；种后写 site_meta.seededCommonSites=1 防重种。 */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);
  constructor(@InjectRepository(NavGroup) private groups: Repository<NavGroup>,
    @InjectRepository(NavItem) private items: Repository<NavItem>,
    @Optional() @InjectRepository(SiteMeta) private meta?: Repository<SiteMeta>,
    @Optional() private cfg?: ConfigService,
    @Optional() @InjectRepository(Folder) private folders?: Repository<Folder>,
    @Optional() @InjectRepository(FolderItem) private folderItems?: Repository<FolderItem>) {}
  async onApplicationBootstrap() {
    const mode = resolveSeedMode(this.cfg);
    if (mode === 'off') { this.logger.log('seed disabled (SEED_MODE=off)'); return; }
    try {
      // 已种过/已迁移：永不重种
      const seeded = await this.meta?.findOne({ where: { key: 'seededCommonSites' } }).catch(() => null);
      if (seeded?.value === '1') return;
      const exist = await this.groups.findOne({ where: { name: '常用网站', visibility: 'public' } });
      if (exist) {
        // 默认分组图标不外链：清掉旧默认外链/本地图，icon 为空时前端显示 lucide 图标
        if (exist.icon === 'https://www.google.com/favicon.ico' || exist.icon === '/group-common.svg')
          await this.groups.update(exist.id, { icon: null }).catch(() => undefined);
        // 种子已在：补标记，之后删掉也不复活（只种一次），不覆盖用户改动
        await this.markSeeded();
        return;
      }
      const data = commonSites as unknown as { name: string; folders: SeedFolder[] };
      const g = await this.groups.save(this.groups.create({
        name: data.name, visibility: 'public', ownerId: null, sort: 0,
      }));
      let itemCount = 0;
      for (const f of data.folders) {
        const folder = this.folders
          ? await this.folders.save(this.folders.create({
              groupId: g.id, name: f.name, description: f.description, icon: f.icon,
              visibility: 'public', ownerId: null, sort: f.sort,
            }))
          : null;
        const saved = await this.items.save(f.items.map((it) => this.items.create({
          groupId: g.id, title: it.title, url: it.url, description: it.description,
          iconUrl: it.iconUrl, visibility: 'public', ownerId: null, sort: it.sort,
        })));
        itemCount += saved.length;
        if (folder && this.folderItems)
          await this.folderItems.save(saved.map((it, idx) => this.folderItems!.create({
            folderId: folder.id, itemId: it.id, sort: f.items[idx].sort,
          })));
      }
      await this.markSeeded();
      this.logger.log(`seeded 常用网站 ${data.folders.length} folders / ${itemCount} items (SEED_MODE=${mode})`);
    } catch (e: any) {
      this.logger.warn(`seed skipped (db not ready?): ${e.message}`);
    }
  }
  private async markSeeded() {
    if (this.meta)
      await this.meta.save(this.meta.create({ key: 'seededCommonSites', value: '1' })).catch(() => undefined);
  }
}
