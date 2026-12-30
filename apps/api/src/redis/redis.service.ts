import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/** Redis 会话/限流存储；Redis 不可用时降级内存（单实例 staging/测试可用，多实例须修 Redis）。 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private mem = new Map<string, { v: string; exp: number }>();
  constructor(private cfg: ConfigService) {
    if (cfg.get<string>('DISABLE_REDIS') === 'true') return;
    // REDIS_URL 配了用外部 Redis（redis://[user:pass@]host:port[/db]）；
    // 没配用内部 Redis：镜像内嵌 Redis（REDIS_HOST=127.0.0.1），
    // docker run 单容器由镜像 entrypoint 内嵌启动（127.0.0.1:6379）。
    // 都连不上时降级内存（见下方 fallback），不阻塞启动。
    const common = {
      keyPrefix: cfg.get<string>('REDIS_PREFIX') || undefined,
      lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1,
      connectTimeout: 2000, retryStrategy: (t: number) => Math.min(t * 500, 5000),
    };
    const url = cfg.get<string>('REDIS_URL');
    this.client = url
      ? new Redis(url, common)
      : new Redis({
          host: cfg.get<string>('REDIS_HOST', '127.0.0.1'),
          port: parseInt(cfg.get<string>('REDIS_PORT', '6379'), 10),
          // 现有 Redis 实例共用：独立 db index + key 前缀隔离（staging REDIS_DB=5）
          db: parseInt(cfg.get<string>('REDIS_DB', '0'), 10),
          password: cfg.get<string>('REDIS_PASSWORD') || undefined,
          ...common,
        });
    this.client.on('error', (e) => this.logger.warn(`redis error: ${e.message} (memory fallback)`));
    this.client.connect().catch(() => this.logger.warn('redis connect failed, memory fallback'));
  }
  onModuleDestroy() { this.client?.disconnect(); }
  private memGet(k: string) { const e = this.mem.get(k); if (!e) return null; if (e.exp < Date.now()) { this.mem.delete(k); return null; } return e.v; }
  async get(k: string): Promise<string | null> {
    // set 时 Redis 未 ready 只写了内存、get 时已 ready 只查 Redis 会误判不存在
    // （OAuth state / Passkey challenge 一次性校验因此间歇失败）：Redis miss 再查内存。
    try {
      if (this.client?.status === 'ready') {
        const v = await this.client.get(k);
        if (v !== null) return v;
      }
    } catch {}
    return this.memGet(k);
  }
  async set(k: string, v: string, ttlSec: number) {
    this.mem.set(k, { v, exp: Date.now() + ttlSec * 1000 });
    try { if (this.client?.status === 'ready') await this.client.set(k, v, 'EX', ttlSec); } catch {}
  }
  async del(k: string) { this.mem.delete(k); try { if (this.client?.status === 'ready') await this.client.del(k); } catch {} }
  /** 固定窗口限流计数，返回窗口内次数 */
  async incrWindow(k: string, windowSec: number): Promise<number> {
    return (await this.incrWindowTtl(k, windowSec)).count;
  }
  /** 同 incrWindow，另返回窗口剩余秒数（限流提示「请 X 分钟后再试」用） */
  async incrWindowTtl(k: string, windowSec: number): Promise<{ count: number; ttlSec: number }> {
    try {
      if (this.client?.status === 'ready') {
        const n = await this.client.incr(k);
        if (n === 1) await this.client.expire(k, windowSec);
        let ttl = await this.client.ttl(k);
        if (ttl < 0) { await this.client.expire(k, windowSec); ttl = windowSec; }
        return { count: n, ttlSec: ttl };
      }
    } catch {}
    const cur = parseInt(this.memGet(k) ?? '0', 10) + 1;
    const old = this.mem.get(k);
    const exp = old && old.exp > Date.now() ? old.exp : Date.now() + windowSec * 1000;
    this.mem.set(k, { v: String(cur), exp });
    return { count: cur, ttlSec: Math.max(0, Math.ceil((exp - Date.now()) / 1000)) };
  }
  /** 键剩余秒数（不存在/无过期返回 0），冷却提示用 */
  async ttlSec(k: string): Promise<number> {
    try {
      if (this.client?.status === 'ready') {
        const ttl = await this.client.ttl(k);
        if (ttl > 0) return ttl;
      }
    } catch {}
    const e = this.mem.get(k);
    return e && e.exp > Date.now() ? Math.ceil((e.exp - Date.now()) / 1000) : 0;
  }
  private memLists = new Map<string, string[]>();
  /** 指标近期序列：LPUSH + LTRIM 封顶 + 过期；内存降级同语义（新→旧）。 */
  async pushList(k: string, v: string, cap: number, ttlSec: number) {
    const arr = this.memLists.get(k) ?? [];
    arr.unshift(v); this.memLists.set(k, arr.slice(0, cap));
    try {
      if (this.client?.status === 'ready') {
        await this.client.lpush(k, v);
        await this.client.ltrim(k, 0, cap - 1);
        await this.client.expire(k, ttlSec);
      }
    } catch {}
  }
  async getList(k: string, cap: number): Promise<string[]> {
    try { if (this.client?.status === 'ready') return await this.client.lrange(k, 0, cap - 1); } catch {}
    return (this.memLists.get(k) ?? []).slice(0, cap);
  }
  async ping(): Promise<'ok' | 'memory-fallback'> {
    try { if (this.client?.status === 'ready' && (await this.client.ping()) === 'PONG') return 'ok'; } catch {}
    return 'memory-fallback';
  }
}
