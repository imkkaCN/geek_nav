import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, LessThan, Repository } from 'typeorm';
import {
  MonitorMetric, MonitorMetric1h, MonitorMetric5m, MonitorRetentionConfig, Server, User,
} from '../entities';
import { FeaturesService } from '../users/features.service';

/**
 * 监控数据保留策略：原始点不无限存。
 *   monitor_metrics（原始，默认 7 天）→ monitor_metrics_5m（默认 30 天）
 *   → monitor_metrics_1h（默认 365 天），之后删除。
 * 定时任务每 10 分钟一轮（MONITOR_RETENTION_DISABLED=true 可关，风格同 NEZHA checker）：
 * 每台服务器严格先聚合、后清理——聚合失败则本轮不删该服务器任何数据，保证不丢。
 * 聚合范围两段：①即将过期的源数据全量聚合（删前兜底，含停机/改小保留期/迟到回填）；
 * ②水位（目标表最大 bucket）往前重叠 2 小时的已闭合 bucket（迟到点修正，幂等 upsert）。
 * 删除按 bucket 边界对齐（原始对齐 5 分钟、5m 对齐 1 小时），避免删掉半个 bucket
 * 后重聚合用残缺数据覆盖；分批删（每批 1000 行）防长事务。
 * 保留期每用户一份（monitor_retention_configs，无行=默认），清理按服务器 owner 配置执行。
 */
export const RETENTION_DEFAULTS = { rawDays: 7, m5Days: 30, h1Days: 365 };
export const RETENTION_LIMITS: Record<keyof typeof RETENTION_DEFAULTS, [number, number]> = {
  rawDays: [1, 90], m5Days: [7, 365], h1Days: [30, 1825],
};
export type RetentionConfig = typeof RETENTION_DEFAULTS;
export const RETENTION_INTERVAL_MS = 600_000; // 10 分钟
const OVERLAP_MS = 2 * 3600_000; // 重聚合重叠窗口（迟到上报修正）
const FETCH_BATCH = 5000;
const DELETE_BATCH = 1000;
const DELETE_MAX_BATCHES = 200; // 单轮单表上限，删不完下轮继续
/** 占用估算的平均行长（字节，含索引粗估）；information_schema 有真实 AVG_ROW_LENGTH 时优先用它。 */
const AVG_ROW_BYTES = { raw: 220, m5: 190, h1: 190 };

const DAY_MS = 24 * 3600_000;
export const bucketStartMs = (ms: number, bucketSec: number) =>
  Math.floor(ms / (bucketSec * 1000)) * bucketSec * 1000;
const round4 = (v: number) => Math.round(v * 10000) / 10000;

/** 校验保留期补丁（部分更新）：给了的字段必须是范围内整数。返回干净补丁。 */
export function validateRetentionPatch(dto: any): Partial<RetentionConfig> {
  const patch: Partial<RetentionConfig> = {};
  for (const key of Object.keys(RETENTION_LIMITS) as Array<keyof RetentionConfig>) {
    const v = dto?.[key];
    if (v === undefined) continue;
    const [min, max] = RETENTION_LIMITS[key];
    if (!Number.isInteger(v) || v < min || v > max)
      throw new BadRequestException(`${key} 必须是 ${min}~${max} 的整数（天）`);
    patch[key] = v;
  }
  return patch;
}

interface RawPoint {
  tsMs: number;
  cpuPct: number | null; memUsedMb: number | null; memTotalMb: number | null;
  diskUsedMb: number | null; diskTotalMb: number | null;
  load1: number | null; load5: number | null; load15: number | null;
  netRxBytes: number | null; netTxBytes: number | null;
}
const AVG_FIELDS = ['cpuPct', 'memUsedMb', 'memTotalMb', 'diskUsedMb', 'diskTotalMb', 'load1', 'load5', 'load15'] as const;

/** 单个 bucket 的原始点累加器（流式喂入，内存只随 bucket 数增长）。 */
export class RawBucketAcc {
  samples = 0;
  private sums: Record<string, { sum: number; n: number }> = {};
  netRxMax: number | null = null;
  netTxMax: number | null = null;
  private rxFirst: { ts: number; v: number } | null = null;
  private rxLast: { ts: number; v: number } | null = null;
  private txFirst: { ts: number; v: number } | null = null;
  private txLast: { ts: number; v: number } | null = null;

  add(p: RawPoint) {
    this.samples++;
    for (const f of AVG_FIELDS) {
      const v = p[f];
      if (v != null && Number.isFinite(v)) {
        const s = (this.sums[f] ??= { sum: 0, n: 0 });
        s.sum += v; s.n++;
      }
    }
    if (p.netRxBytes != null) {
      this.netRxMax = Math.max(this.netRxMax ?? -Infinity, p.netRxBytes);
      if (!this.rxFirst || p.tsMs < this.rxFirst.ts) this.rxFirst = { ts: p.tsMs, v: p.netRxBytes };
      if (!this.rxLast || p.tsMs >= this.rxLast.ts) this.rxLast = { ts: p.tsMs, v: p.netRxBytes };
    }
    if (p.netTxBytes != null) {
      this.netTxMax = Math.max(this.netTxMax ?? -Infinity, p.netTxBytes);
      if (!this.txFirst || p.tsMs < this.txFirst.ts) this.txFirst = { ts: p.tsMs, v: p.netTxBytes };
      if (!this.txLast || p.tsMs >= this.txLast.ts) this.txLast = { ts: p.tsMs, v: p.netTxBytes };
    }
  }
  private avg(f: string): number | null {
    const s = this.sums[f];
    return s?.n ? round4(s.sum / s.n) : null;
  }
  /** 速率 = 首末计数器差 / 时间差；计数器回绕（重启清零）或单样本时为 null，不编造。 */
  private rate(first: { ts: number; v: number } | null, last: { ts: number; v: number } | null) {
    if (!first || !last || last.ts <= first.ts || last.v < first.v) return null;
    return round4((last.v - first.v) / ((last.ts - first.ts) / 1000));
  }
  finalize(serverId: number, bucketMs: number) {
    return {
      serverId, bucketTs: new Date(bucketMs), samples: this.samples,
      cpuPctAvg: this.avg('cpuPct'), memUsedMbAvg: this.avg('memUsedMb'), memTotalMbAvg: this.avg('memTotalMb'),
      diskUsedMbAvg: this.avg('diskUsedMb'), diskTotalMbAvg: this.avg('diskTotalMb'),
      load1Avg: this.avg('load1'), load5Avg: this.avg('load5'), load15Avg: this.avg('load15'),
      netRxBytesMax: this.netRxMax != null ? String(Math.floor(this.netRxMax)) : null,
      netTxBytesMax: this.netTxMax != null ? String(Math.floor(this.netTxMax)) : null,
      netRxBpsAvg: this.rate(this.rxFirst, this.rxLast),
      netTxBpsAvg: this.rate(this.txFirst, this.txLast),
    };
  }
}

/** 5m → 1h 累加器：均值按样本数加权，计数器取最大值，速率加权平均。 */
export class AggBucketAcc {
  samples = 0;
  private sums: Record<string, { sum: number; w: number }> = {};
  netRxMax: number | null = null;
  netTxMax: number | null = null;
  add(row: any) {
    const w = row.samples ?? 0;
    this.samples += w;
    const fields: Array<[string, any]> = [
      ['cpuPctAvg', row.cpuPctAvg], ['memUsedMbAvg', row.memUsedMbAvg], ['memTotalMbAvg', row.memTotalMbAvg],
      ['diskUsedMbAvg', row.diskUsedMbAvg], ['diskTotalMbAvg', row.diskTotalMbAvg],
      ['load1Avg', row.load1Avg], ['load5Avg', row.load5Avg], ['load15Avg', row.load15Avg],
      ['netRxBpsAvg', row.netRxBpsAvg], ['netTxBpsAvg', row.netTxBpsAvg],
    ];
    for (const [f, v] of fields) {
      if (v != null && w > 0) {
        const s = (this.sums[f] ??= { sum: 0, w: 0 });
        s.sum += Number(v) * w; s.w += w;
      }
    }
    if (row.netRxBytesMax != null) this.netRxMax = Math.max(this.netRxMax ?? -Infinity, Number(row.netRxBytesMax));
    if (row.netTxBytesMax != null) this.netTxMax = Math.max(this.netTxMax ?? -Infinity, Number(row.netTxBytesMax));
  }
  private avg(f: string): number | null {
    const s = this.sums[f];
    return s?.w ? round4(s.sum / s.w) : null;
  }
  finalize(serverId: number, bucketMs: number) {
    return {
      serverId, bucketTs: new Date(bucketMs), samples: this.samples,
      cpuPctAvg: this.avg('cpuPctAvg'), memUsedMbAvg: this.avg('memUsedMbAvg'), memTotalMbAvg: this.avg('memTotalMbAvg'),
      diskUsedMbAvg: this.avg('diskUsedMbAvg'), diskTotalMbAvg: this.avg('diskTotalMbAvg'),
      load1Avg: this.avg('load1Avg'), load5Avg: this.avg('load5Avg'), load15Avg: this.avg('load15Avg'),
      netRxBytesMax: this.netRxMax != null ? String(Math.floor(this.netRxMax)) : null,
      netTxBytesMax: this.netTxMax != null ? String(Math.floor(this.netTxMax)) : null,
      netRxBpsAvg: this.avg('netRxBpsAvg'), netTxBpsAvg: this.avg('netTxBpsAvg'),
    };
  }
}

@Injectable()
export class RetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RetentionService.name);
  private timer: NodeJS.Timeout | null = null;
  private initTimer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @InjectRepository(Server) private serversRepo: Repository<Server>,
    @InjectRepository(MonitorMetric) private metrics: Repository<MonitorMetric>,
    @InjectRepository(MonitorMetric5m) private m5Repo: Repository<MonitorMetric5m>,
    @InjectRepository(MonitorMetric1h) private h1Repo: Repository<MonitorMetric1h>,
    @InjectRepository(MonitorRetentionConfig) private configRepo: Repository<MonitorRetentionConfig>,
    private cfg: ConfigService,
    private features?: FeaturesService,
  ) {}

  // ---------- 定时任务（防重入，env 可禁用，风格同 NEZHA checker） ----------
  onModuleInit() {
    if (this.cfg.get<string>('MONITOR_RETENTION_DISABLED') === 'true') {
      this.logger.log('monitor retention disabled by MONITOR_RETENTION_DISABLED');
      return;
    }
    const interval = Math.max(60_000,
      parseInt(this.cfg.get<string>('MONITOR_RETENTION_INTERVAL_MS') ?? '', 10) || RETENTION_INTERVAL_MS);
    // 启动后 1 分钟先跑一轮（部署后尽快回填聚合），之后每 interval 一轮
    this.initTimer = setTimeout(() => void this.tick(), 60_000);
    this.initTimer.unref?.();
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.initTimer) clearTimeout(this.initTimer);
    this.timer = null; this.initTimer = null;
  }
  private async tick() {
    try {
      const r = await this.runOnce();
      if (!r.skipped && (r.aggregated5m || r.aggregated1h || r.deletedRaw || r.deleted5m || r.deleted1h))
        this.logger.log(`retention: agg5m=${r.aggregated5m} agg1h=${r.aggregated1h} ` +
          `del raw=${r.deletedRaw} 5m=${r.deleted5m} 1h=${r.deleted1h} errors=${r.errors}`);
    } catch (e: any) {
      this.logger.warn(`monitor retention tick failed: ${String(e?.message ?? e).slice(0, 200)}`);
    }
  }

  // ---------- 配置（每用户一份，无行=默认） ----------
  async configOf(userId: number): Promise<RetentionConfig> {
    const row = await this.configRepo.findOne({ where: { userId } });
    return row
      ? { rawDays: row.rawDays, m5Days: row.m5Days, h1Days: row.h1Days }
      : { ...RETENTION_DEFAULTS };
  }
  async getRetention(user: User) {
    await this.features?.assertEnabled(user, 'monitor');
    return {
      ...(await this.configOf(user.id)),
      defaults: { ...RETENTION_DEFAULTS },
      limits: RETENTION_LIMITS,
    };
  }
  async updateRetention(user: User, dto: any) {
    await this.features?.assertEnabled(user, 'monitor');
    const patch = validateRetentionPatch(dto);
    const next = { ...(await this.configOf(user.id)), ...patch };
    const existing = await this.configRepo.findOne({ where: { userId: user.id } });
    if (existing) await this.configRepo.save(Object.assign(existing, next));
    else await this.configRepo.save(this.configRepo.create({ userId: user.id, ...next }));
    return { ...next, defaults: { ...RETENTION_DEFAULTS }, limits: RETENTION_LIMITS };
  }

  /** 占用估算：只统计本人服务器行数 × 平均行长（information_schema 优先），明确标注估算。 */
  async usage(user: User) {
    await this.features?.assertEnabled(user, 'monitor');
    const servers = await this.serversRepo.find({ where: { ownerId: user.id }, select: { id: true } });
    const ids = servers.map((s) => s.id);
    const count = async (repo: Repository<any>) =>
      ids.length ? repo.count({ where: { serverId: In(ids) } }) : 0;
    const [rawRows, m5Rows, h1Rows] = await Promise.all([
      count(this.metrics), count(this.m5Repo), count(this.h1Repo),
    ]);
    const avgBytes = { ...AVG_ROW_BYTES };
    let method = 'rows×avgRowBytes(内置估算行长)';
    try {
      const q = (this.metrics as any).query?.bind(this.metrics);
      if (q) {
        const rows = await q(
          `SELECT TABLE_NAME AS t, AVG_ROW_LENGTH AS l FROM information_schema.TABLES
           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('monitor_metrics','monitor_metrics_5m','monitor_metrics_1h')`);
        const map: Record<string, keyof typeof AVG_ROW_BYTES> = {
          monitor_metrics: 'raw', monitor_metrics_5m: 'm5', monitor_metrics_1h: 'h1',
        };
        let used = false;
        for (const r of rows ?? []) {
          const k = map[r.t];
          if (k && Number(r.l) > 0) { avgBytes[k] = Number(r.l); used = true; }
        }
        if (used) method = 'rows×information_schema.AVG_ROW_LENGTH';
      }
    } catch { /* 估算失败不影响行数 */ }
    const tables = [
      { key: 'raw', label: '原始指标', rows: rawRows, bytesEst: rawRows * avgBytes.raw },
      { key: 'm5', label: '5 分钟聚合', rows: m5Rows, bytesEst: m5Rows * avgBytes.m5 },
      { key: 'h1', label: '1 小时聚合', rows: h1Rows, bytesEst: h1Rows * avgBytes.h1 },
    ];
    return {
      serverCount: ids.length,
      tables,
      totalRows: tables.reduce((a, t) => a + t.rows, 0),
      totalBytesEst: tables.reduce((a, t) => a + t.bytesEst, 0),
      estimated: true,
      method,
      note: '占用为估算（行数 × 平均行长，含索引粗估），实际以数据库为准；只统计你自己的服务器。',
    };
  }

  // ---------- 聚合 + 清理一轮 ----------
  async runOnce(now = new Date()) {
    if (this.running) return { skipped: true as const, aggregated5m: 0, aggregated1h: 0, deletedRaw: 0, deleted5m: 0, deleted1h: 0, errors: 0 };
    this.running = true;
    const stats = { skipped: false as const, aggregated5m: 0, aggregated1h: 0, deletedRaw: 0, deleted5m: 0, deleted1h: 0, errors: 0 };
    try {
      const servers = await this.serversRepo.find({ select: { id: true, ownerId: true } });
      const cfgCache = new Map<number, RetentionConfig>();
      for (const s of servers) {
        try {
          const ownerId = s.ownerId ?? 0;
          let cfg = cfgCache.get(ownerId);
          if (!cfg) { cfg = await this.configOf(ownerId); cfgCache.set(ownerId, cfg); }
          const r = await this.processServer(s.id, cfg, now);
          stats.aggregated5m += r.aggregated5m; stats.aggregated1h += r.aggregated1h;
          stats.deletedRaw += r.deletedRaw; stats.deleted5m += r.deleted5m; stats.deleted1h += r.deleted1h;
        } catch (e: any) {
          // 单台失败不拖垮整轮；该台本轮未删任何数据（聚合在删除之前，失败即中止该台）
          stats.errors++;
          this.logger.warn(`retention server=${s.id} failed: ${String(e?.message ?? e).slice(0, 200)}`);
        }
      }
      return stats;
    } finally {
      this.running = false;
    }
  }

  private async processServer(serverId: number, cfg: RetentionConfig, now: Date) {
    const nowMs = now.getTime();
    const rawCutoff = bucketStartMs(nowMs - cfg.rawDays * DAY_MS, 300);
    const m5Cutoff = bucketStartMs(nowMs - cfg.m5Days * DAY_MS, 3600);
    const h1Cutoff = bucketStartMs(nowMs - cfg.h1Days * DAY_MS, 3600);
    // 顺序保证：先 raw→5m、再 5m→1h，全部成功后才删除任何一层
    const aggregated5m = await this.aggregateRawTo5m(serverId, nowMs, rawCutoff);
    const aggregated1h = await this.aggregate5mTo1h(serverId, nowMs, m5Cutoff);
    const deletedRaw = await this.deleteBatched(this.metrics, { serverId, ts: LessThan(new Date(rawCutoff)) });
    const deleted5m = await this.deleteBatched(this.m5Repo, { serverId, bucketTs: LessThan(new Date(m5Cutoff)) });
    const deleted1h = await this.deleteBatched(this.h1Repo, { serverId, bucketTs: LessThan(new Date(h1Cutoff)) });
    return { aggregated5m, aggregated1h, deletedRaw, deleted5m, deleted1h };
  }

  private async watermark(repo: Repository<any>, serverId: number): Promise<number | null> {
    const rows = await repo.find({ where: { serverId }, order: { bucketTs: 'DESC' }, take: 1 });
    return rows.length ? new Date(rows[0].bucketTs).getTime() : null;
  }

  /** 分批读源行喂给回调（按时间升序，速率首末样本依赖此序）。 */
  private async scanBatched(repo: Repository<any>, where: any, order: any, feed: (row: any) => void) {
    for (let skip = 0; ; skip += FETCH_BATCH) {
      const rows = await repo.find({ where, order, take: FETCH_BATCH, skip });
      for (const r of rows) feed(r);
      if (rows.length < FETCH_BATCH) break;
    }
  }

  /** 幂等 upsert 聚合行：按 (server_id,bucket_ts) 找存量行更新、无则插入；重跑结果一致。 */
  private async upsertBuckets(repo: Repository<any>, serverId: number, rows: any[]): Promise<number> {
    if (!rows.length) return 0;
    const times = rows.map((r) => r.bucketTs.getTime());
    const existing = await repo.find({
      where: { serverId, bucketTs: Between(new Date(Math.min(...times)), new Date(Math.max(...times))) },
    });
    const byBucket = new Map(existing.map((r: any) => [new Date(r.bucketTs).getTime(), r]));
    const toSave = rows.map((r) => {
      const old = byBucket.get(r.bucketTs.getTime());
      return old ? Object.assign(old, r) : repo.create(r);
    });
    await repo.save(toSave);
    return rows.length;
  }

  private async aggregateRawTo5m(serverId: number, nowMs: number, rawCutoff: number): Promise<number> {
    const closedBefore = bucketStartMs(nowMs, 300); // bucket 起始 < 此值 = 已闭合
    const wm = await this.watermark(this.m5Repo, serverId);
    const recentFrom = Math.max(wm != null ? wm - OVERLAP_MS : rawCutoff, rawCutoff);
    const buckets = new Map<number, RawBucketAcc>();
    const feed = (r: any) => {
      const tsMs = new Date(r.ts).getTime();
      const b = bucketStartMs(tsMs, 300);
      if (b >= closedBefore) return; // 未闭合 bucket 不聚合（下轮再说）
      let acc = buckets.get(b);
      if (!acc) { acc = new RawBucketAcc(); buckets.set(b, acc); }
      acc.add({
        tsMs, cpuPct: r.cpuPct, memUsedMb: r.memUsedMb, memTotalMb: r.memTotalMb,
        diskUsedMb: r.diskUsedMb, diskTotalMb: r.diskTotalMb,
        load1: r.load1, load5: r.load5, load15: r.load15,
        netRxBytes: r.netRxBytes != null ? Number(r.netRxBytes) : null,
        netTxBytes: r.netTxBytes != null ? Number(r.netTxBytes) : null,
      });
    };
    // ① 即将过期的原始点全量聚合（删除前兜底）
    await this.scanBatched(this.metrics,
      { serverId, ts: LessThan(new Date(rawCutoff)) }, { ts: 'ASC' }, feed);
    // ② 水位重叠窗口内的已闭合 bucket（新数据 + 迟到修正）
    if (recentFrom < closedBefore)
      await this.scanBatched(this.metrics,
        { serverId, ts: Between(new Date(recentFrom), new Date(closedBefore - 1)) }, { ts: 'ASC' }, feed);
    const rows = [...buckets.entries()].map(([b, acc]) => acc.finalize(serverId, b));
    return this.upsertBuckets(this.m5Repo, serverId, rows);
  }

  private async aggregate5mTo1h(serverId: number, nowMs: number, m5Cutoff: number): Promise<number> {
    const closedBefore = bucketStartMs(nowMs, 3600);
    const wm = await this.watermark(this.h1Repo, serverId);
    const recentFrom = Math.max(wm != null ? wm - OVERLAP_MS : m5Cutoff, m5Cutoff);
    const buckets = new Map<number, AggBucketAcc>();
    const feed = (r: any) => {
      const b = bucketStartMs(new Date(r.bucketTs).getTime(), 3600);
      if (b >= closedBefore) return;
      let acc = buckets.get(b);
      if (!acc) { acc = new AggBucketAcc(); buckets.set(b, acc); }
      acc.add(r);
    };
    await this.scanBatched(this.m5Repo,
      { serverId, bucketTs: LessThan(new Date(m5Cutoff)) }, { bucketTs: 'ASC' }, feed);
    if (recentFrom < closedBefore)
      await this.scanBatched(this.m5Repo,
        { serverId, bucketTs: Between(new Date(recentFrom), new Date(closedBefore - 1)) }, { bucketTs: 'ASC' }, feed);
    const rows = [...buckets.entries()].map(([b, acc]) => acc.finalize(serverId, b));
    return this.upsertBuckets(this.h1Repo, serverId, rows);
  }

  /** 分批删除过期行（先查 id 再按 id 删，MySQL 5.7 兼容、无长事务）。 */
  private async deleteBatched(repo: Repository<any>, where: any): Promise<number> {
    let total = 0;
    for (let i = 0; i < DELETE_MAX_BATCHES; i++) {
      const rows = await repo.find({ where, order: { id: 'ASC' }, take: DELETE_BATCH, select: { id: true } });
      if (!rows.length) break;
      await repo.delete({ id: In(rows.map((r: any) => r.id)) });
      total += rows.length;
      if (rows.length < DELETE_BATCH) break;
    }
    return total;
  }
}

