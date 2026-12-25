import { Injectable, Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NavGroup, NavItem, SiteMeta } from '../entities';

const SEED: Array<[string, string]> = [
  ['百度', 'https://www.baidu.com'], ['Google', 'https://www.google.com'],
  ['GitHub', 'https://github.com'], ['B站', 'https://www.bilibili.com'],
  ['知乎', 'https://www.zhihu.com'], ['微博', 'https://weibo.com'],
  ['淘宝', 'https://www.taobao.com'], ['京东', 'https://www.jd.com'],
  ['YouTube', 'https://www.youtube.com'], ['X', 'https://x.com'],
  ['ChatGPT', 'https://chatgpt.com'], ['Cloudflare', 'https://dash.cloudflare.com'],
  ['V2EX', 'https://www.v2ex.com'], ['维基百科', 'https://www.wikipedia.org'],
];

export type SeedMode = 'off' | 'staging' | 'prod';
/**
 * 种子冲突策略（迁移 dry-run 阻塞 8）：
 * - SEED_MODE=off：永不种。迁移 apply 的目标库必须先设 off（或迁移脚本清种），
 *   否则种子「常用网站」14 条与迁入公共分组重复、对账差 14。
 * - SEED_MODE=staging（staging 默认）：空库种一次；已有同名 public 分组跳过。
 * - SEED_MODE=prod：生产首启保留种子（同 staging 行为）；迁移切流后生产库已有
 *   迁入数据且 site_meta.seededCommonSites=1 时永不重种，管理员删掉也不复活。
 * 未设置时按 DB_NAME 推断：含 staging -> staging，否则 prod（保持旧行为）。
 */
export function resolveSeedMode(cfg?: { get(k: string): string | undefined }): SeedMode {
  const raw = (cfg?.get('SEED_MODE') || process.env.SEED_MODE || '').toLowerCase();
  if (raw === 'off' || raw === 'staging' || raw === 'prod') return raw;
  const db = cfg?.get('DB_NAME') || process.env.DB_NAME || '';
  return db.includes('staging') ? 'staging' : 'prod';
}

/** 常用网站公共分组只种一次；种后写 site_meta.seededCommonSites=1 防重种。 */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);
  constructor(@InjectRepository(NavGroup) private groups: Repository<NavGroup>,
    @InjectRepository(NavItem) private items: Repository<NavItem>,
    @Optional() @InjectRepository(SiteMeta) private meta?: Repository<SiteMeta>,
    @Optional() private cfg?: ConfigService) {}
  async onApplicationBootstrap() {
    const mode = resolveSeedMode(this.cfg);
    if (mode === 'off') { this.logger.log('seed disabled (SEED_MODE=off)'); return; }
    try {
      // 迁移库带 seededCommonSites=1（现网 hn_meta 原样迁入）：已种过/已迁移，永不重种
      const seeded = await this.meta?.findOne({ where: { key: 'seededCommonSites' } }).catch(() => null);
      if (seeded?.value === '1') return;
      const exist = await this.groups.findOne({ where: { name: '常用网站', visibility: 'public' } });
      if (exist) {
        // 默认分组图标不外链：清掉旧默认外链/本地图，icon 为空时前端显示 lucide 图标
        if (exist.icon === 'https://www.google.com/favicon.ico' || exist.icon === '/group-common.svg')
          await this.groups.update(exist.id, { icon: null }).catch(() => undefined);
        // 种子已在（旧版本种的/迁入的）：补标记，之后删掉也不复活（只种一次）
        if (this.meta)
          await this.meta.save(this.meta.create({ key: 'seededCommonSites', value: '1' })).catch(() => undefined);
        return;
      }
      // icon 留空：前端默认显示 lucide 图标，不引用外链图片
      const g = await this.groups.save(this.groups.create({ name: '常用网站', visibility: 'public', ownerId: null, sort: 0 }));
      await this.items.save(SEED.map(([title, url], idx) =>
        this.items.create({ groupId: g.id, title, url, visibility: 'public', ownerId: null, sort: idx })));
      if (this.meta)
        await this.meta.save(this.meta.create({ key: 'seededCommonSites', value: '1' })).catch(() => undefined);
      this.logger.log(`seeded 常用网站 with ${SEED.length} items (SEED_MODE=${mode})`);
    } catch (e: any) {
      this.logger.warn(`seed skipped (db not ready?): ${e.message}`);
    }
  }
}
