import { Controller, Get } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RedisService } from '../redis/redis.service';

/** GET /api/health 与 /api/healthz 同义；db 异常时 status=degraded（仍 200，探针看 status 字段）。 */
@Controller()
export class HealthController {
  constructor(private ds: DataSource, private redis: RedisService) {}
  @Get('health') health() { return this.check(); }
  @Get('healthz') healthz() { return this.check(); }
  private async check() {
    let db: string = 'ok';
    try { await this.ds.query('SELECT 1'); } catch (e: any) { db = 'error'; }
    const redis = await this.redis.ping();
    return {
      status: db === 'ok' ? 'ok' : 'degraded',
      checks: { db, redis },
      db, redis, // 兼容旧字段
      uptimeSec: Math.floor(process.uptime()),
      // 时区自查：serverTime 为北京时间墙钟，timezone 应为 Asia/Shanghai
      serverTime: new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  }
}
