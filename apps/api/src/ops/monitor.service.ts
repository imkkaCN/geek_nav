import { HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { MonitorMetric, MonitorMetric1h, MonitorMetric5m, Server, ServerStatusSummary, User } from '../entities';
import { ServersService, publicServer } from '../servers/servers.service';
import { RedisService } from '../redis/redis.service';
import { sha256Hex } from '../common/crypto';
import { apiError } from '../common/errors';
import { COLLECT_SCRIPT, MetricInput, downsample, parseCollectOutput, summarize } from './metrics';
import { requestTimeoutMs, sshExec } from './ssh';
import { isMockMode, monitorEnabled } from './docker-transport';
import { FeaturesService } from '../users/features.service';

/**
 * 监控：agent 上报（token 哈希鉴权）+ 只读查询 + SSH 只读采集。
 * 存储三层：Redis 最新值+近期序列（TTL 10min）、monitor_metrics 历史点、
 * server_status 状态摘要（一台一行）+ servers.status/last_seen_at。
 * 在线判定：last_seen 在 180s 内（agent 建议 30~60s 上报一次）。
 */
export const ONLINE_WINDOW_SEC = 180;
const RANGES: Record<string, number> = {
  '1h': 3600, '6h': 6 * 3600, '24h': 24 * 3600,
  '7d': 7 * 24 * 3600, '30d': 30 * 24 * 3600, '1y': 365 * 24 * 3600,
};
/** 折线图数据源：1h 原始点；6h/24h/7d/30d 读 5 分钟聚合；1y 读 1 小时聚合（点数抽稀到 <=500）。 */
const RANGE_SOURCE: Record<string, 'raw' | 'm5' | 'h1'> = {
  '1h': 'raw', '6h': 'm5', '24h': 'm5', '7d': 'm5', '30d': 'm5', '1y': 'h1',
};

@Injectable()
export class MonitorService {
  constructor(
    @InjectRepository(Server) private serversRepo: Repository<Server>,
    @InjectRepository(MonitorMetric) private metrics: Repository<MonitorMetric>,
    @InjectRepository(ServerStatusSummary) private statusRepo: Repository<ServerStatusSummary>,
    private servers: ServersService,
    private redis: RedisService,
    private cfg: ConfigService,
    private features?: FeaturesService,
    @InjectRepository(MonitorMetric5m) private m5Repo?: Repository<MonitorMetric5m>,
    @InjectRepository(MonitorMetric1h) private h1Repo?: Repository<MonitorMetric1h>,
  ) {}

  private async assertMonitor(user: User) { await this.features?.assertEnabled(user, 'monitor'); }

  /** agent 上报：Bearer/x-agent-token 明文只用于算哈希比对，库里只有哈希。错 token 统一 401，不区分服务器是否存在。 */
  async agentReport(token: string | undefined, dto: MetricInput & { ts?: string }) {
    if (!token || token.length < 32) throw new UnauthorizedException('agent token 无效');
    const hash = sha256Hex(token);
    const server = await this.serversRepo.findOne({
      where: { agentTokenHash: hash },
      select: { id: true, ownerId: true, name: true, agentTokenHash: true, status: true, enableMonitor: true },
    });
    if (!server) throw new UnauthorizedException('agent token 无效');
    // 尊重用户勾选：未勾选监控则不入库、不自动开启（新建 agent 默认监控开，
    // 关掉是用户明确选择；旧自动开启会让取消勾选的服务器又出现在监控中）
    if (!monitorEnabled(server))
      return { ok: true, ignored: true, reason: 'MONITOR_DISABLED', serverId: server.id };
    // 防刷：每台每分钟至多 120 次（正常 1~2 次/分钟）
    const n = await this.redis.incrWindow(`agent-rate:${server.id}`, 60);
    if (n > 120) throw apiError(HttpStatus.TOO_MANY_REQUESTS, 'AGENT_RATE_LIMITED', '上报过于频繁');
    const ts = dto.ts && !Number.isNaN(Date.parse(dto.ts)) ? new Date(dto.ts) : new Date();
    await this.ingest(server.id, dto, 'agent', ts);
    return { ok: true, serverId: server.id, ts: ts.toISOString() };
  }

  /** 指标入 Redis + 历史落库（10s 内重复上报只更新最新/摘要，不写历史点）+ 摘要落库。 */
  async ingest(serverId: number, m: MetricInput, source: 'agent' | 'ssh', ts = new Date()) {
    // 网络速率：与上一条累计值差分（旧 agent 无流量字段时为 null，不编造）
    let netRxBps: number | null = null, netTxBps: number | null = null;
    try {
      const prevRaw = await this.redis.get(`metrics:latest:${serverId}`);
      if (prevRaw && m.netRxBytes != null && m.netTxBytes != null) {
        const prev = JSON.parse(prevRaw);
        const dt = (ts.getTime() - new Date(prev.ts).getTime()) / 1000;
        if (dt > 0 && dt < 3600 && prev.netRxBytes != null && prev.netTxBytes != null
          && m.netRxBytes >= prev.netRxBytes && m.netTxBytes >= prev.netTxBytes) {
          netRxBps = Math.round((m.netRxBytes - prev.netRxBytes) / dt);
          netTxBps = Math.round((m.netTxBytes - prev.netTxBytes) / dt);
        }
      }
    } catch {}
    const latest = { ...m, netRxBps, netTxBps, source, ts: ts.toISOString(), summary: summarize(m) };
    await this.redis.set(`metrics:latest:${serverId}`, JSON.stringify(latest), 600);
    await this.redis.pushList(`metrics:recent:${serverId}`, JSON.stringify(latest), 180, 3600);

    const lastHistKey = `metrics:hist-ts:${serverId}`;
    const lastHist = await this.redis.get(lastHistKey);
    if (!lastHist || ts.getTime() - Number(lastHist) >= 10000) {
      await this.redis.set(lastHistKey, String(ts.getTime()), 3600);
      await this.metrics.save(this.metrics.create({
        serverId, ts, source,
        cpuPct: m.cpuPct ?? null, memUsedMb: m.memUsedMb ?? null, memTotalMb: m.memTotalMb ?? null,
        diskUsedMb: m.diskUsedMb ?? null, diskTotalMb: m.diskTotalMb ?? null,
        load1: m.load1 ?? null, load5: m.load5 ?? null, load15: m.load15 ?? null,
        netRxBytes: m.netRxBytes != null ? String(Math.floor(m.netRxBytes)) : null,
        netTxBytes: m.netTxBytes != null ? String(Math.floor(m.netTxBytes)) : null,
        uptimeSec: m.uptimeSec ?? null,
        extra: JSON.stringify({ hostname: m.hostname ?? null, cpuCores: m.cpuCores ?? null }),
      }));
    }

    const sum = summarize(m);
    const existing = await this.statusRepo.findOne({ where: { serverId } });
    const row = {
      serverId, status: 'online' as const, ...sum,
      lastError: null, lastSeenAt: ts,
    };
    if (existing) await this.statusRepo.save(Object.assign(existing, row));
    else await this.statusRepo.save(this.statusRepo.create(row));
    await this.serversRepo.update({ id: serverId }, { status: 'online', lastSeenAt: ts });
    return latest;
  }

  private async latestFor(serverId: number) {
    const raw = await this.redis.get(`metrics:latest:${serverId}`);
    if (raw) { try { return JSON.parse(raw); } catch {} }
    const st = await this.statusRepo.findOne({ where: { serverId } });
    if (!st || !st.lastSeenAt) return null;
    return {
      source: 'summary', ts: st.lastSeenAt,
      cpuPct: st.cpuPct, load1: st.load1, uptimeSec: st.uptimeSec,
      containerRunning: st.containerRunning, containerTotal: st.containerTotal,
      summary: {
        cpuPct: st.cpuPct, memPct: st.memPct, diskPct: st.diskPct, load1: st.load1,
        uptimeSec: st.uptimeSec, containerRunning: st.containerRunning, containerTotal: st.containerTotal,
      },
    };
  }

  private onlineOf(lastSeenAt: Date | string | null | undefined): boolean {
    if (!lastSeenAt) return false;
    return Date.now() - new Date(lastSeenAt).getTime() <= ONLINE_WINDOW_SEC * 1000;
  }


  /** 无数据时的明确说明：区分没装 agent / 装了没上报，并给出下一步入口（前端按钮同名）。 */
  private noDataMessage(s: { connType?: string | null; hasAgentToken?: boolean; sshUser?: string | null; lastSeenAt?: unknown }) {
    if (s.connType === 'agent')
      return s.hasAgentToken
        ? '已生成 agent token，但 agent 还没连上——可能没装、没在运行，或被管机器连不上 nav 的直连地址（AGENT_PUBLIC_URL 不能走 CDN）。点「Agent 一键安装」重新复制命令到被管机器执行，装好后自动上报。'
        : '这台是 Agent 反连型，还没生成安装命令。点「Agent 一键安装」，把命令复制到被管机器执行一次，agent 连上后自动上报。';
    const sshAlt = s.connType === 'ssh' || s.sshUser
      ? '也可以点「SSH 采集」先手动采一次。'
      : '这类连接不能 SSH 采集，只能靠 agent 上报。';
    return s.hasAgentToken
      ? `已生成 agent token，但还没收到这台机器的上报——agent 可能没装、没在运行，或连不上 nav，所以暂时没有 CPU/内存等指标。点下方「Agent 一键安装」重新复制命令，到这台机器上执行一次（装好后每分钟自动上报）；${sshAlt}`
      : `这台还没装监控 agent，所以没有 CPU/内存等指标。点下方「Agent 一键安装」，把命令复制到这台机器上执行一次，装好后每分钟自动上报；${sshAlt}`;
  }

  async monitorServers(user: User) {
    await this.assertMonitor(user);
    const { servers: all } = await this.servers.list(user);
    // 没勾选监控的服务器不出现在监控页（2026-12-25 用户要求）
    const servers = all.filter((s) => s.enableMonitor);
    const out = [];
    for (const s of servers) {
      const latest = await this.latestFor(s.id);
      // CPU 历史曲线（卡片 sparkline）：近期序列最近 120 个点带时间，旧→新，前端抽稀
      let history: Array<{ ts: string | null; cpuPct: number; memPct: number | null; diskPct: number | null; load1: number | null; netRxBps: number | null; netTxBps: number | null }> = [];
      try {
        const recent = await this.redis.getList(`metrics:recent:${s.id}`, 120);
        history = recent.reverse().map((r) => {
          try {
            const m = JSON.parse(r);
            if (typeof m.cpuPct !== 'number') return null;
            const pctOf = (u: any, t: any) => typeof u === 'number' && typeof t === 'number' && t > 0 ? Math.round(u / t * 1000) / 10 : null;
            return { ts: m.ts ?? null, cpuPct: m.cpuPct, memPct: pctOf(m.memUsedMb, m.memTotalMb),
              diskPct: pctOf(m.diskUsedMb, m.diskTotalMb), load1: m.load1 ?? null,
              netRxBps: m.netRxBps ?? null, netTxBps: m.netTxBps ?? null };
          } catch { return null; }
        }).filter((v): v is NonNullable<typeof v> => !!v);
      } catch {}
      out.push({
        ...s,
        online: this.onlineOf(latest?.ts ?? s.lastSeenAt),
        metrics: latest,
        history,
        ...(latest ? {} : { code: 'METRICS_NOT_AVAILABLE', message: this.noDataMessage(s) }),
      });
    }
    return { configured: servers.length > 0, code: servers.length ? undefined : 'NO_SERVER', servers: out };
  }

  /** 聚合行 → 折线图点（形状与原始点一致，前端不用区分）。 */
  private aggPoint(r: MonitorMetric5m | MonitorMetric1h, source: 'm5' | 'h1') {
    return {
      ts: r.bucketTs, source, samples: r.samples, cpuPct: r.cpuPctAvg,
      memUsedMb: r.memUsedMbAvg, memTotalMb: r.memTotalMbAvg,
      diskUsedMb: r.diskUsedMbAvg, diskTotalMb: r.diskTotalMbAvg,
      load1: r.load1Avg, load5: r.load5Avg, load15: r.load15Avg,
      netRxBytes: r.netRxBytesMax != null ? Number(r.netRxBytesMax) : null,
      netTxBytes: r.netTxBytesMax != null ? Number(r.netTxBytesMax) : null,
      netRxBps: r.netRxBpsAvg, netTxBps: r.netTxBpsAvg,
      uptimeSec: null as number | null,
    };
  }

  async monitorMetrics(user: User, serverId: number, range = '24h') {
    await this.assertMonitor(user);
    const server = await this.servers.getOwned(user, serverId); // 非本人 404
    const rangeSec = RANGES[range] ?? RANGES['24h'];
    const since = new Date(Date.now() - rangeSec * 1000);
    let source = RANGE_SOURCE[range] ?? 'm5';
    let history: Array<Omit<ReturnType<MonitorService['aggPoint']>, 'source'> & { source: string }> = [];
    const aggRepo = source === 'm5' ? this.m5Repo : source === 'h1' ? this.h1Repo : undefined;
    if (aggRepo) {
      const rows = await aggRepo.find({
        where: { serverId, bucketTs: MoreThan(since) },
        order: { bucketTs: 'ASC' }, take: 10000,
      });
      history = downsample(rows.map((r) => this.aggPoint(r, source as 'm5' | 'h1')), 500);
    }
    // 聚合还没跑出来（刚部署/任务被关）时回退原始点，别让图空着；30d/1y 原始留存不够长，不回退冒充
    if (source !== 'raw' && history.length < 2 && rangeSec <= 7 * 24 * 3600) source = 'raw';
    if (source === 'raw') {
      const rows = await this.metrics.find({
        where: { serverId, ts: MoreThan(since) },
        order: { ts: 'ASC' }, take: 10000,
      });
      history = downsample(rows.map((r) => ({
        ts: r.ts, source: r.source as string, samples: 1, cpuPct: r.cpuPct,
        memUsedMb: r.memUsedMb, memTotalMb: r.memTotalMb,
        diskUsedMb: r.diskUsedMb, diskTotalMb: r.diskTotalMb,
        load1: r.load1, load5: r.load5, load15: r.load15,
        netRxBytes: r.netRxBytes != null ? Number(r.netRxBytes) : null,
        netTxBytes: r.netTxBytes != null ? Number(r.netTxBytes) : null,
        netRxBps: null as number | null, netTxBps: null as number | null,
        uptimeSec: r.uptimeSec,
      })), 500);
    }
    // 合并 Redis 近期序列（实时点，DB 历史 10s 节流落库）：按 ts 去重排序；仅 <=24h
    if (rangeSec <= 24 * 3600) try {
      const recent = await this.redis.getList(`metrics:recent:${serverId}`, 180);
      const seen = new Set(history.map((h) => new Date(h.ts).getTime()));
      for (const raw of recent) {
        try {
          const m = JSON.parse(raw);
          const t = new Date(m.ts).getTime();
          if (t >= since.getTime() && !seen.has(t)) {
            history.push({ ts: m.ts, source: m.source, samples: 1, netRxBps: m.netRxBps ?? null, netTxBps: m.netTxBps ?? null, cpuPct: m.cpuPct ?? null, memUsedMb: m.memUsedMb ?? null, memTotalMb: m.memTotalMb ?? null, diskUsedMb: m.diskUsedMb ?? null, diskTotalMb: m.diskTotalMb ?? null, load1: m.load1 ?? null, load5: m.load5 ?? null, load15: m.load15 ?? null, netRxBytes: m.netRxBytes ?? null, netTxBytes: m.netTxBytes ?? null, uptimeSec: m.uptimeSec ?? null });
          }
        } catch {}
      }
      history.sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());
    } catch {}
    const latest = await this.latestFor(serverId);
    return {
      server: publicServer(server),
      online: this.onlineOf(latest?.ts ?? server.lastSeenAt),
      metrics: latest,
      range, source, history,
      ...(latest ? {} : { code: 'METRICS_NOT_AVAILABLE', message: this.noDataMessage({ ...publicServer(server), lastSeenAt: server.lastSeenAt }) }),
    };
  }

  /**
   * SSH 只读采集：固定脚本读 /proc + df + docker 计数，解析后走同一 ingest。
   * 仅 connType=ssh；mock 模式返回明确标记的假指标（staging 验证）。
   * 未真连生产验证（本轮禁止连生产做写，采集本身只读但同样未对生产执行）。
   */
  async collect(user: User, serverId: number) {
    await this.assertMonitor(user);
    const server = await this.servers.getOwned(user, serverId);
    if (!monitorEnabled(server))
      throw apiError(HttpStatus.FORBIDDEN, 'MONITOR_DISABLED', '该服务器已关闭监控（enable_monitor=0）');
    if (server.connType === 'agent')
      throw apiError(HttpStatus.SERVICE_UNAVAILABLE, 'AGENT_COLLECT_UNSUPPORTED',
        'Agent 型靠 agent 主动上报，无需 SSH 采集：没数据时检查被管机器 geeknav-agent 是否运行、能否直连 nav');
    if (isMockMode(this.cfg)) {
      const fake: MetricInput = {
        cpuPct: 12.5, memUsedMb: 2048, memTotalMb: 8192, diskUsedMb: 20480, diskTotalMb: 102400,
        load1: 0.42, load5: 0.35, load15: 0.3, netRxBytes: 123456789, netTxBytes: 98765432,
        uptimeSec: 864000, hostname: 'mock-host', cpuCores: 4, containerRunning: 2, containerTotal: 3,
      };
      const latest = await this.ingest(serverId, fake, 'ssh');
      return { ok: true, mock: true, source: 'ssh', metrics: latest };
    }
    if (server.connType !== 'ssh' && !server.sshUser)
      throw apiError(HttpStatus.SERVICE_UNAVAILABLE, 'MONITOR_COLLECT_UNSUPPORTED',
        '这台没配 SSH，采不了指标：点「Agent 一键安装」装 agent 上报，或编辑服务器补填 SSH 用户后用 SSH 采集');
    try {
      const { stdout, code } = await sshExec(server, this.cfg, COLLECT_SCRIPT, requestTimeoutMs(this.cfg));
      const parsed = parseCollectOutput(stdout);
      if (parsed.cpuPct == null && parsed.memTotalMb == null && parsed.uptimeSec == null)
        throw apiError(HttpStatus.BAD_GATEWAY, 'MONITOR_COLLECT_FAILED', `采集输出无法解析（exit=${code}），远端可能不是 Linux`);
      const latest = await this.ingest(serverId, parsed, 'ssh');
      return { ok: true, source: 'ssh', metrics: latest };
    } catch (e: any) {
      // 摘要记友好错误（code），不记凭据/原始报错
      const code = e?.response?.code ?? 'MONITOR_COLLECT_FAILED';
      const existing = await this.statusRepo.findOne({ where: { serverId } });
      if (existing) await this.statusRepo.save(Object.assign(existing, { lastError: code }));
      throw e;
    }
  }
}
