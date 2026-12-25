import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FEATURE_DEFAULTS, FEATURE_KEYS, FeatureKey, User, UserFeature } from '../entities';

/** 功能开关按用户存取：无行用默认值；菜单显隐依据 + ops 接口服务端校验（关了菜单也调不了接口）。 */
@Injectable()
export class FeaturesService {
  constructor(@InjectRepository(UserFeature) private features: Repository<UserFeature>) {}

  async getForUser(userId: number): Promise<Record<FeatureKey, boolean>> {
    const rows = await this.features.find({ where: { userId } });
    const out = { ...FEATURE_DEFAULTS };
    for (const r of rows) if ((FEATURE_KEYS as readonly string[]).includes(r.featureKey)) out[r.featureKey] = !!r.enabled;
    return out;
  }

  async updateForUser(userId: number, patch: Record<string, unknown>) {
    const entries = Object.entries(patch ?? {});
    if (!entries.length) throw new BadRequestException('features 不能为空');
    for (const [k, v] of entries) {
      if (!(FEATURE_KEYS as readonly string[]).includes(k)) throw new BadRequestException(`未知功能开关：${k}`);
      if (typeof v !== 'boolean') throw new BadRequestException(`功能开关 ${k} 必须是布尔值`);
    }
    const existing = await this.features.find({ where: { userId } });
    for (const [k, v] of entries as [FeatureKey, boolean][]) {
      const row = existing.find((r) => r.featureKey === k);
      if (row) { row.enabled = v; await this.features.save(row); }
      else await this.features.save(this.features.create({ userId, featureKey: k, enabled: v }));
    }
    return { features: await this.getForUser(userId) };
  }

  /** ops 接口门控：开关关闭 → 403 FEATURE_DISABLED。 */
  async assertEnabled(user: User, key: FeatureKey) {
    const f = await this.getForUser(user.id);
    if (!f[key]) throw new ForbiddenException({ code: 'FEATURE_DISABLED', message: `功能「${key}」已在设置中关闭` });
  }
}
