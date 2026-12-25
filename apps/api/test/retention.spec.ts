/**
 * 监控数据保留策略：原始 7 天 → 5 分钟聚合 30 天 → 1 小时聚合 365 天。
 * 覆盖：跨 bucket 聚合正确性（avg/max/速率/样本数）、未闭合 bucket 不聚合、
 * 幂等重跑、清理只删过期且先聚合（删前兜底）、按 owner 配置清理、
 * 保留期校验与每用户隔离、折线图 range 读对应表、占用估算只算本人、
 * 防重入、迁移 SQL 中文注释 + 唯一键 + MySQL 5.7 兼容。
 */
import { setupOps } from './ops-setup';
import { other, user } from './fake-repo';
import { MonitorRetention1735900000000 } from '../src/database/migrations/1735900000000-MonitorRetention';

const DAY = 24 * 3600_000;
let seq = 1000;
const rawPoint = (serverId: number, ts: Date, over: any = {}) => ({
  id: ++seq, serverId, ts, source: 'agent',
  cpuPct: 10, memUsedMb: 1000, memTotalMb: 4000, diskUsedMb: 5000, diskTotalMb: 20000,
  load1: 1, load5: 0.5, load15: 0.25, netRxBytes: '1000', netTxBytes: '2000', uptimeSec: 100,
  ...over,
});
const aggRow = (serverId: number, bucketTs: Date, over: any = {}) => ({
  id: ++seq, serverId, bucketTs, samples: 12,
  cpuPctAvg: 40, memUsedMbAvg: 1000, memTotalMbAvg: 4000, diskUsedMbAvg: 5000, diskTotalMbAvg: 20000,
  load1Avg: 1, load5Avg: 0.5, load15Avg: 0.25,
  netRxBytesMax: '9000', netTxBytesMax: '8000', netRxBpsAvg: 100, netTxBpsAvg: 50,
  ...over,
});

describe('聚合 + 清理', () => {
  it('跨 bucket 聚合：avg/max/速率/样本数正确，未闭合 bucket 不聚合，过期原始先聚合后删', async () => {
    const { servers, retention, metricsRepo, m5Repo } = setupOps();
    const s: any = await servers.create(user, { name: 'a', host: 'h' });
    const now = new Date('2026-12-24T12:07:30+08:00');
    const base = Math.floor(now.getTime() / 300_000) * 300_000; // 当前 5m bucket 起始 12:05
    const A = base - 15 * 60_000; // 11:50 bucket
    metricsRepo.rows.push(
      rawPoint(s.id, new Date(A), { cpuPct: 10, netRxBytes: '1000' }),
      rawPoint(s.id, new Date(A + 60_000), { cpuPct: 20, netRxBytes: '3000' }),
      rawPoint(s.id, new Date(A + 120_000), { cpuPct: 30, netRxBytes: '6000' }),
      rawPoint(s.id, new Date(base - 10 * 60_000), { cpuPct: 50 }), // 11:55 bucket 单样本
      rawPoint(s.id, new Date(base + 10_000), { cpuPct: 99 }), // 未闭合 bucket
      rawPoint(s.id, new Date(now.getTime() - 8 * DAY), { cpuPct: 77 }), // 原始已过期（默认 7 天）
    );
    const r: any = await retention.runOnce(now);
    expect(r.skipped).toBe(false);
    expect(r.errors).toBe(0);
    const byBucket = new Map(m5Repo.rows.map((x: any) => [new Date(x.bucketTs).getTime(), x]));
    const a = byBucket.get(A);
    expect(a).toMatchObject({ samples: 3, cpuPctAvg: 20, netRxBytesMax: '6000' });
    expect(a.netRxBpsAvg).toBeCloseTo((6000 - 1000) / 120, 3); // 首末差分速率
    expect(byBucket.get(base - 10 * 60_000)).toMatchObject({ samples: 1, cpuPctAvg: 50, netRxBpsAvg: null });
    expect(byBucket.has(base)).toBe(false); // 未闭合不聚合
    // 过期原始：先聚合（bucket 在）后删除（原始行没了）；未过期原始保留
    const expiredBucket = Math.floor((now.getTime() - 8 * DAY) / 300_000) * 300_000;
    expect(byBucket.get(expiredBucket)).toMatchObject({ samples: 1, cpuPctAvg: 77 });
    expect(r.deletedRaw).toBe(1);
    expect(metricsRepo.rows).toHaveLength(5);
    expect(metricsRepo.rows.every((x: any) => new Date(x.ts).getTime() > now.getTime() - 7 * DAY)).toBe(true);
  });

  it('幂等重跑：同 now 再跑一轮，聚合行数/数值不变、不重复删', async () => {
    const { servers, retention, metricsRepo, m5Repo, h1Repo } = setupOps();
    const s: any = await servers.create(user, { name: 'a', host: 'h' });
    const now = new Date('2026-12-24T12:07:30+08:00');
    const base = Math.floor(now.getTime() / 300_000) * 300_000;
    metricsRepo.rows.push(
      rawPoint(s.id, new Date(base - 20 * 60_000), { cpuPct: 10 }),
      rawPoint(s.id, new Date(base - 19 * 60_000), { cpuPct: 30 }),
      rawPoint(s.id, new Date(now.getTime() - 9 * DAY), { cpuPct: 60 }),
    );
    await retention.runOnce(now);
    const snap = JSON.stringify(m5Repo.rows.map((x: any) => ({ ...x })));
    const h1Count = h1Repo.rows.length;
    const r2: any = await retention.runOnce(now);
    expect(JSON.stringify(m5Repo.rows.map((x: any) => ({ ...x })))).toBe(snap);
    expect(h1Repo.rows).toHaveLength(h1Count);
    expect(r2.deletedRaw).toBe(0);
  });

  it('5m 过期先聚合进 1h 再删；1h 过期删除、未过期保留', async () => {
    const { servers, retention, m5Repo, h1Repo } = setupOps();
    const s: any = await servers.create(user, { name: 'a', host: 'h' });
    const now = new Date('2026-12-24T12:07:30+08:00');
    const old5m = new Date(now.getTime() - 40 * DAY); // 5m 默认留 30 天
    m5Repo.rows.push(aggRow(s.id, old5m, { cpuPctAvg: 44, samples: 30 }));
    h1Repo.rows.push(
      aggRow(s.id, new Date(now.getTime() - 400 * DAY), { cpuPctAvg: 1 }), // 1h 默认留 365 天
      aggRow(s.id, new Date(now.getTime() - 100 * DAY), { cpuPctAvg: 2 }),
    );
    const r: any = await retention.runOnce(now);
    expect(r.deleted5m).toBe(1);
    expect(m5Repo.rows).toHaveLength(0);
    const hourBucket = Math.floor(old5m.getTime() / 3600_000) * 3600_000;
    const h = h1Repo.rows.find((x: any) => new Date(x.bucketTs).getTime() === hourBucket);
    expect(h).toMatchObject({ cpuPctAvg: 44, samples: 30 }); // 删 5m 前已聚合进 1h
    expect(r.deleted1h).toBe(1);
    expect(h1Repo.rows.some((x: any) => x.cpuPctAvg === 2)).toBe(true); // 100 天的保留
    expect(h1Repo.rows.some((x: any) => x.cpuPctAvg === 1)).toBe(false);
  });

  it('清理按 owner 配置：我设 rawDays=1 则 2 天前原始删，他人默认 7 天保留', async () => {
    const { servers, retention, metricsRepo } = setupOps();
    const mine: any = await servers.create(user, { name: 'a', host: 'h' });
    const theirs: any = await servers.create(other, { name: 'b', host: 'h' });
    await retention.updateRetention(user, { rawDays: 1 });
    const now = new Date();
    metricsRepo.rows.push(
      rawPoint(mine.id, new Date(now.getTime() - 2 * DAY)),
      rawPoint(theirs.id, new Date(now.getTime() - 2 * DAY)),
    );
    await retention.runOnce(now);
    expect(metricsRepo.rows.map((x: any) => x.serverId)).toEqual([theirs.id]);
  });

  it('防重入：并发第二轮 skipped', async () => {
    const { retention } = setupOps();
    const p1 = retention.runOnce();
    const r2: any = await retention.runOnce();
    expect(r2.skipped).toBe(true);
    await p1;
  });
});

describe('保留期配置', () => {
  it('默认 7/30/365；部分更新合并；每用户隔离', async () => {
    const { retention } = setupOps();
    expect(await retention.getRetention(user)).toMatchObject({ rawDays: 7, m5Days: 30, h1Days: 365 });
    const saved = await retention.updateRetention(user, { rawDays: 14 });
    expect(saved).toMatchObject({ rawDays: 14, m5Days: 30, h1Days: 365 });
    expect((await retention.getRetention(user)).rawDays).toBe(14);
    expect((await retention.getRetention(other)).rawDays).toBe(7); // 他人仍默认
    const again = await retention.updateRetention(user, { h1Days: 730 });
    expect(again).toMatchObject({ rawDays: 14, h1Days: 730 }); // 不覆盖已有字段
  });

  it('范围校验：越界/非整数 400，边界值可存', async () => {
    const { retention } = setupOps();
    for (const bad of [{ rawDays: 0 }, { rawDays: 91 }, { rawDays: 1.5 }, { m5Days: 6 },
      { m5Days: 366 }, { h1Days: 29 }, { h1Days: 1826 }, { rawDays: '7' }])
      await expect(retention.updateRetention(user, bad as any)).rejects.toMatchObject({ status: 400 });
    expect(await retention.updateRetention(user, { rawDays: 1, m5Days: 7, h1Days: 30 }))
      .toMatchObject({ rawDays: 1, m5Days: 7, h1Days: 30 });
    expect(await retention.updateRetention(user, { rawDays: 90, m5Days: 365, h1Days: 1825 }))
      .toMatchObject({ rawDays: 90, m5Days: 365, h1Days: 1825 });
  });
});

describe('折线图 range 数据源 + 占用估算', () => {
  it('1h 读原始、6h/24h/7d/30d 读 5m、1y 读 1h；聚合为空时 <=7d 回退原始', async () => {
    const { servers, monitor, metricsRepo, m5Repo, h1Repo } = setupOps();
    const s: any = await servers.create(user, { name: 'a', host: 'h' });
    const now = Date.now();
    metricsRepo.rows.push(rawPoint(s.id, new Date(now - 10 * 60_000), { cpuPct: 11 }));
    // 回退：无聚合时 24h 读原始
    let q: any = await monitor.monitorMetrics(user, s.id, '24h');
    expect(q.source).toBe('raw');
    expect(q.history[0].cpuPct).toBe(11);
    m5Repo.rows.push(
      aggRow(s.id, new Date(now - 20 * DAY), { cpuPctAvg: 21 }),
      aggRow(s.id, new Date(now - 3 * 3600_000), { cpuPctAvg: 22 }),
      aggRow(s.id, new Date(now - 30 * 60_000), { cpuPctAvg: 23 }),
    );
    h1Repo.rows.push(
      aggRow(s.id, new Date(now - 200 * DAY), { cpuPctAvg: 31 }),
      aggRow(s.id, new Date(now - 2 * 3600_000), { cpuPctAvg: 32 }),
    );
    q = await monitor.monitorMetrics(user, s.id, '1h');
    expect(q.source).toBe('raw');
    for (const range of ['6h', '24h', '7d', '30d']) {
      q = await monitor.monitorMetrics(user, s.id, range);
      expect(q.source).toBe('m5');
      expect(q.history.length).toBeGreaterThanOrEqual(2);
      expect(q.history.every((h: any) => [21, 22, 23].includes(h.cpuPct))).toBe(true);
    }
    q = await monitor.monitorMetrics(user, s.id, '30d');
    expect(q.history.map((h: any) => h.cpuPct)).toContain(21); // 20 天前的 5m 点在 30d 内
    q = await monitor.monitorMetrics(user, s.id, '1y');
    expect(q.source).toBe('h1');
    expect(q.history.map((h: any) => h.cpuPct)).toEqual(expect.arrayContaining([31, 32]));
  });

  it('占用估算只算本人服务器，行数×行长并标注估算', async () => {
    const { servers, retention, metricsRepo, m5Repo, h1Repo } = setupOps();
    const mine: any = await servers.create(user, { name: 'a', host: 'h' });
    const theirs: any = await servers.create(other, { name: 'b', host: 'h' });
    metricsRepo.rows.push(rawPoint(mine.id, new Date()), rawPoint(mine.id, new Date()),
      rawPoint(theirs.id, new Date()));
    m5Repo.rows.push(aggRow(mine.id, new Date()));
    h1Repo.rows.push(aggRow(theirs.id, new Date()));
    const u: any = await retention.usage(user);
    expect(u.serverCount).toBe(1);
    expect(u.tables).toEqual([
      expect.objectContaining({ key: 'raw', rows: 2 }),
      expect.objectContaining({ key: 'm5', rows: 1 }),
      expect.objectContaining({ key: 'h1', rows: 0 }),
    ]);
    expect(u.totalRows).toBe(3);
    expect(u.totalBytesEst).toBe(u.tables.reduce((a: number, t: any) => a + t.bytesEst, 0));
    expect(u.totalBytesEst).toBeGreaterThan(0);
    expect(u.estimated).toBe(true);
    expect(u.note).toContain('估算');
  });
});

describe('MonitorRetention migration', () => {
  it('up 建三表：中文注释、唯一键、FK 级联、MySQL 5.7 兼容；down 删三表', async () => {
    const sql: string[] = [];
    const runner = { query: async (q: string) => { sql.push(q); return []; } };
    await new MonitorRetention1735900000000().up(runner as any);
    const all = sql.join('\n');
    for (const t of ['monitor_metrics_5m', 'monitor_metrics_1h', 'monitor_retention_configs'])
      expect(all).toContain(`CREATE TABLE IF NOT EXISTS ${t}`);
    expect(all).toContain("COMMENT='监控5分钟聚合指标'");
    expect(all).toContain("COMMENT '聚合桶起始时间'");
    expect(all).toContain("COMMENT '原始指标保留天数'");
    expect(all).toContain('UNIQUE KEY uq_metrics_5m_server_bucket (server_id, bucket_ts)');
    expect(all).toContain('UNIQUE KEY uq_metrics_1h_server_bucket (server_id, bucket_ts)');
    expect(all).toContain('REFERENCES servers(id) ON DELETE CASCADE');
    expect(all).toContain('REFERENCES users(id) ON DELETE CASCADE');
    expect(all).not.toMatch(/JSON_TABLE|\bJSON\b|CHECK\s*\(|OVER\s*\(|ROW_NUMBER/i);
    expect(all.match(/ENGINE=InnoDB DEFAULT CHARSET=utf8mb4/g)).toHaveLength(3);

    const downSql: string[] = [];
    await new MonitorRetention1735900000000().down({ query: async (q: string) => { downSql.push(q); return []; } } as any);
    for (const t of ['monitor_retention_configs', 'monitor_metrics_1h', 'monitor_metrics_5m'])
      expect(downSql.join('\n')).toContain(`DROP TABLE IF EXISTS ${t}`);
  });
});
