import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { execFile } from 'child_process';
import * as net from 'net';
import * as tls from 'tls';
import {
  ALERT_DEFAULTS, AlertBinding, AlertConfig, NotifyChannel, NotifyChannelScope, Server,
  ServerStatusSummary, ServiceMonitor, User,
} from '../entities';
import { MasterKeyError, decryptSecret, encryptSecret } from '../common/crypto';
import { notConfigured } from '../common/errors';
import { DockerClient } from '../ops/docker-client';
import { createDockerTransport } from '../ops/docker-transport';
import { AgentHubService } from '../ops/agent-hub.service';
import {
  CreateChannelDto, CreateServiceDto, UpdateAlertConfigDto, UpdateChannelDto, UpdateServiceDto,
  UpsertBindingDto,
} from './dto';
import {
  AlertDeduper, barkPushUrl, isAllowedHttpUrl, isBlockedHost, isValidPingHost, parseHostTarget,
  sslDaysLeft, truncate,
} from './nezha.util';

/**
 * 监控后端：服务监控（http/tcp/ping/ssl）、通知渠道
 * （webhook/bark/telegram/email，个人中心统一维护）、告警配置 +
 * 单项告警绑定（alert_bindings）+ 后台 checker（30s 轮询）。
 * 触发规则：某项有启用绑定 → 只发绑定渠道（忽略 scope）、规则列非空覆盖全局；
 * 无绑定 → 全局 alert_configs + 渠道 scope 分流（存量行为不变，用户已实测）。
 * Docker 容器告警只有绑定才触发（无全局对应），checker 按绑定轮询容器状态。
 * 邮件通道经 Resend（env RESEND_API_KEY/MAIL_FROM，与验证码共用），
 * 未配置明确报不可用，不假装发送。
 * 全部按 user_id 隔离（他人资源统一 404，管理员无特权）；
 * secret（渠道）AES 加密存储、只进不出。
 * SSRF：LAN 允许（家庭用途），只拦云元数据主机（见 nezha.util），重定向逐跳校验。
 */

export const CHECKER_INTERVAL_MS = 30_000;
export const OFFLINE_ALERT_AFTER_SEC = 300; // 离线超过 5 分钟告警（alert_configs 只开关，无阈值列）
const CHECK_TIMEOUT_MS = 10_000;
export const SSL_CERT_CHECK_INTERVAL_MS = 24 * 3600_000; // 证书到期日一天读一次，可用性检查仍按服务间隔

const timeOf = (v: Date | string | null | undefined): number => {
  if (!v) return 0;
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? 0 : t;
};
const bool = (v: boolean | number | null | undefined, dflt = true) => (v == null ? dflt : !!v);

export interface RecentCheck { ts: string; status: string; latencyMs: number | null }
export function parseRecentChecks(raw: string | null | undefined): RecentCheck[] {
  try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v.slice(-30) : []; } catch { return []; }
}
export interface HourlyCheck { hour: string; up: number; down: number; latencySum: number; latencyCount: number }
export function parseHourlyChecks(raw: string | null | undefined): HourlyCheck[] {
  try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v.slice(-72) : []; } catch { return []; }
}
/** 把一次检查并入每小时聚合（UTC 整点分桶，前端按本地时区展示），保留最近 72 小时。 */
export function mergeHourlyCheck(raw: string | null | undefined, at: Date, status: string, latencyMs: number | null): string {
  const hour = new Date(at); hour.setUTCMinutes(0, 0, 0);
  const key = hour.toISOString();
  const list = parseHourlyChecks(raw);
  let bucket = list.find((b) => b.hour === key);
  if (!bucket) { bucket = { hour: key, up: 0, down: 0, latencySum: 0, latencyCount: 0 }; list.push(bucket); }
  if (status === 'up') bucket.up++; else bucket.down++;
  if (latencyMs != null) { bucket.latencySum += latencyMs; bucket.latencyCount++; }
  const cutoff = Date.now() - 72 * 3600_000;
  return JSON.stringify(list.filter((b) => new Date(b.hour).getTime() >= cutoff)
    .sort((a, b) => a.hour.localeCompare(b.hour)).slice(-72));
}
export function publicService(s: ServiceMonitor) {
  return {
    id: s.id, name: s.name, iconUrl: s.iconUrl ?? null, type: s.type, target: s.target, port: s.port ?? null,
    intervalSec: s.intervalSec ?? 60, enabled: bool(s.enabled), isPublic: bool(s.isPublic, false),
    groupName: s.groupName ?? null, sortOrder: s.sortOrder ?? 0,
    lastStatus: s.lastStatus ?? 'unknown', lastLatencyMs: s.lastLatencyMs ?? null,
    lastMessage: s.lastMessage ?? null, lastCheckedAt: s.lastCheckedAt ?? null,
    sslExpiresAt: s.sslExpiresAt ?? null,
    sslDaysLeft: s.sslExpiresAt ? sslDaysLeft(s.sslExpiresAt) : null,
    recentChecks: parseRecentChecks(s.recentChecks),
    createdAt: s.createdAt ?? null, updatedAt: s.updatedAt ?? null,
  };
}
/** 公开状态汇总：全 up=全部正常；有 down 且有 up=部分异常；全 down=全部异常；无公开/全未知=未知。 */
export function summarizeStatus(statuses: string[]) {
  const total = statuses.length;
  const up = statuses.filter((s) => s === 'up').length;
  const down = statuses.filter((s) => s === 'down').length;
  const overall = total === 0 || (up === 0 && down === 0) ? 'unknown'
    : down === 0 ? 'up' : up === 0 ? 'down' : 'partial';
  const label = overall === 'up' ? '全部服务正常' : overall === 'partial' ? '部分服务异常'
    : overall === 'down' ? '全部服务异常' : '暂无公开服务';
  return { overall, label, total, up, down };
}
/** 存量/异常 scope 一律按 both（两边都收），不让旧渠道漏告警。 */
export function normalizeScope(scope: string | null | undefined): NotifyChannelScope {
  return scope === 'server' || scope === 'service' ? scope : 'both';
}
export function publicChannel(c: NotifyChannel) {
  return {
    id: c.id, name: c.name, type: c.type, url: c.url, enabled: bool(c.enabled),
    scope: normalizeScope(c.scope),
    hasSecret: !!c.secretEnc, createdAt: c.createdAt ?? null, updatedAt: c.updatedAt ?? null,
  };
}
/** channel_ids 逗号串 → id 数组（脏数据/空串一律空数组）。 */
export function parseChannelIds(raw: string | null | undefined): number[] {
  return [...new Set(String(raw ?? '').split(',').map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0))];
}
export function publicBinding(b: AlertBinding) {
  const nb = (v: boolean | number | null | undefined) => (v == null ? null : !!v);
  return {
    id: b.id, targetType: b.targetType, targetKey: b.targetKey,
    targetName: b.targetName ?? null, serverId: b.serverId ?? null, serviceId: b.serviceId ?? null,
    channelIds: parseChannelIds(b.channelIds), enabled: bool(b.enabled),
    cpuThreshold: b.cpuThreshold ?? null, memThreshold: b.memThreshold ?? null,
    diskThreshold: b.diskThreshold ?? null, offlineAlert: nb(b.offlineAlert),
    serviceDownAlert: nb(b.serviceDownAlert), sslExpiryDays: b.sslExpiryDays ?? null,
    containerStoppedAlert: nb(b.containerStoppedAlert),
    containerUnhealthyAlert: nb(b.containerUnhealthyAlert),
    createdAt: b.createdAt ?? null, updatedAt: b.updatedAt ?? null,
  };
}
/** 容器状态归类：stopped=未运行（exited/created/paused/dead/restarting），unhealthy=运行但健康检查失败。 */
export function containerAlertKind(state?: string | null, status?: string | null): 'stopped' | 'unhealthy' | null {
  const s = `${state ?? ''}`.toLowerCase();
  const st = `${status ?? ''}`.toLowerCase();
  if (/unhealthy/.test(st) || /unhealthy/.test(s)) return 'unhealthy';
  if (s === 'running' || /^up\b/.test(st)) return null;
  return 'stopped';
}
interface AlertValues {
  cpuThreshold: number; memThreshold: number; diskThreshold: number;
  offlineAlert: boolean; serviceDownAlert: boolean; sslExpiryDays: number;
  serverGlobalEnabled: boolean; serviceGlobalEnabled: boolean;
}
/** 告警类别：server=服务器离线/阈值，service=服务 down/SSL 到期。 */
export type AlertScope = 'server' | 'service';
interface CheckResult { status: 'up' | 'down'; latencyMs: number | null; message: string; sslExpiresAt?: Date | null; sslCheckedAt?: Date | null; sslCheckedTarget?: string | null }
type SslCachePatch = Pick<CheckResult, 'sslExpiresAt' | 'sslCheckedAt' | 'sslCheckedTarget'>;

@Injectable()
export class NezhaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NezhaService.name);
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  readonly deduper = new AlertDeduper();
  /** 测试可注入 fake fetch（邮件 Resend 发送） */
  fetchFn: typeof fetch = fetch;
  /** Docker 绑定轮询节流：serverId → 上次轮询时刻（checker 30s，容器状态 60s 一查足够） */
  private dockerPolledAt = new Map<number, number>();
  /** 测试可注入容器列表来源，绕开真实 Docker 通道 */
  dockerListFn: ((server: Server) => Promise<Array<{ name: string; state?: string; status?: string }>>) | null = null;

  constructor(
    @InjectRepository(ServiceMonitor) private services: Repository<ServiceMonitor>,
    @InjectRepository(NotifyChannel) private channels: Repository<NotifyChannel>,
    @InjectRepository(AlertConfig) private alertConfigs: Repository<AlertConfig>,
    @InjectRepository(Server) private serversRepo: Repository<Server>,
    @InjectRepository(ServerStatusSummary) private statusRepo: Repository<ServerStatusSummary>,
    private cfg: ConfigService,
    @Optional() @InjectRepository(AlertBinding) private bindings?: Repository<AlertBinding>,
    @Optional() private agentHub?: AgentHubService,
    @Optional() @InjectRepository(User) private usersRepo?: Repository<User>,
  ) {}

  // ---------- 后台 checker ----------
  onModuleInit() {
    if (this.cfg.get<string>('NEZHA_CHECKER_DISABLED') === 'true') {
      this.logger.log('nezha checker disabled by NEZHA_CHECKER_DISABLED');
      return;
    }
    this.timer = setInterval(() => {
      this.tick().catch((e) => this.logger.warn(`nezha checker tick failed: ${String(e?.message ?? e).slice(0, 200)}`));
    }, CHECKER_INTERVAL_MS);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** 一轮检查：到期服务检查 + 告警（不再执行计划任务/DDNS）。防重入，单项失败不拖垮整轮。 */
  async tick(now = new Date()) {
    if (this.ticking) return { skipped: true as const };
    this.ticking = true;
    try {
      const nowMs = now.getTime();
      const dueServices = (await this.services.find({ where: { enabled: true } }))
        .filter((s) => nowMs - timeOf(s.lastCheckedAt) >= (s.intervalSec ?? 60) * 1000);
      await Promise.allSettled(dueServices.map((s) => this.checkServiceRow(s)));

      await this.runAlerts(now);
      return { skipped: false as const, services: dueServices.length };
    } finally {
      this.ticking = false;
    }
  }

  private async alertValues(userId: number, cache: Map<number, AlertValues>): Promise<AlertValues> {
    let v = cache.get(userId);
    if (!v) {
      const row = await this.alertConfigs.findOne({ where: { userId } });
      v = row
        ? {
            cpuThreshold: row.cpuThreshold, memThreshold: row.memThreshold, diskThreshold: row.diskThreshold,
            offlineAlert: bool(row.offlineAlert), serviceDownAlert: bool(row.serviceDownAlert),
            sslExpiryDays: row.sslExpiryDays ?? ALERT_DEFAULTS.sslExpiryDays,
            serverGlobalEnabled: bool(row.serverGlobalEnabled ?? 1), serviceGlobalEnabled: bool(row.serviceGlobalEnabled ?? 1),
          }
        : { ...ALERT_DEFAULTS };
      cache.set(userId, v);
    }
    return v;
  }

  /**
   * 去重后发送：无可用渠道/未真正尝试发送时不记去重，渠道补好后下一轮还能发。
   * binding 存在 → 只发绑定渠道（忽略 scope）；否则全局 scope 分流（存量行为）。
   */
  private async alertOnce(
    key: string, userId: number, scope: AlertScope, title: string, body: string,
    binding?: AlertBinding | null,
  ) {
    if (!this.deduper.canAlert(key)) return;
    const res = binding
      ? await this.notifyChannels(userId, parseChannelIds(binding.channelIds), title, body)
      : await this.notifyUser(userId, title, body, scope);
    if (res.attempted > 0) this.deduper.mark(key);
  }

  /** 全部启用绑定 → `${userId}:${targetType}:${targetKey}` 索引（checker 每轮查一次）。 */
  private async bindingIndex(): Promise<Map<string, AlertBinding>> {
    const map = new Map<string, AlertBinding>();
    if (!this.bindings) return map;
    for (const b of await this.bindings.find({ where: { enabled: true } }))
      map.set(`${b.userId}:${b.targetType}:${b.targetKey}`, b);
    return map;
  }

  private async runAlerts(now: Date) {
    const cache = new Map<number, AlertValues>();
    const bindings = await this.bindingIndex();
    // 服务告警：down + SSL 到期；有绑定用绑定规则/渠道，无绑定全局+scope
    const enabledServices = await this.services.find({ where: { enabled: true } });
    for (const s of enabledServices) {
      const global = await this.alertValues(s.userId, cache);
      const binding = bindings.get(`${s.userId}:service:${s.id}`) ?? null;
      if (!binding && !global.serviceGlobalEnabled) continue; // 全局关：只停全局，单项绑定不受影响
      const downAlert = binding?.serviceDownAlert != null ? !!binding.serviceDownAlert : global.serviceDownAlert;
      const sslDays = binding?.sslExpiryDays != null ? binding.sslExpiryDays : global.sslExpiryDays;
      if (downAlert && s.lastStatus === 'down')
        await this.alertOnce(`service:${s.id}:down`, s.userId, 'service', `服务不可用：${s.name}`,
          `${s.type} ${s.target}${s.port ? `:${s.port}` : ''}\n${s.lastMessage ?? ''}`.trim(), binding);
      if ((s.type === 'ssl' || s.type === 'http') && s.sslExpiresAt && sslDays > 0) {
        const days = sslDaysLeft(s.sslExpiresAt, now);
        if (days <= sslDays) {
          const expiry = new Date(s.sslExpiresAt).toISOString().slice(0, 10);
          await this.alertOnce(`service:${s.id}:ssl-expiry`, s.userId, 'service',
            days >= 0 ? `SSL 证书即将到期：${s.name}` : `SSL 证书已过期：${s.name}`,
            `${s.target}${s.port ? `:${s.port}` : ''}\n${days >= 0 ? `证书剩余 ${days} 天` : `证书已过期 ${-days} 天`}（到期 ${expiry}）`,
            binding);
        }
      }
    }

    // 服务器离线 / CPU / 内存 / 磁盘超阈值（指标来自 server_status 摘要）
    const [servers, statuses] = await Promise.all([this.serversRepo.find(), this.statusRepo.find()]);
    const statusByServer = new Map(statuses.map((s) => [s.serverId, s]));
    for (const server of servers) {
      const global = await this.alertValues(server.ownerId, cache);
      const binding = bindings.get(`${server.ownerId}:server:${server.id}`) ?? null;
      if (!binding && !global.serverGlobalEnabled) continue; // 全局关：只停全局，单项绑定不受影响
      const cfg: AlertValues = binding ? {
        ...global,
        cpuThreshold: binding.cpuThreshold ?? global.cpuThreshold,
        memThreshold: binding.memThreshold ?? global.memThreshold,
        diskThreshold: binding.diskThreshold ?? global.diskThreshold,
        offlineAlert: binding.offlineAlert != null ? !!binding.offlineAlert : global.offlineAlert,
      } : global;
      const st = statusByServer.get(server.id);
      const lastSeenMs = Math.max(timeOf(st?.lastSeenAt), timeOf(server.lastSeenAt));
      if (!lastSeenMs) continue; // 从未上报过：不告警（多半还没装 agent）
      const ageSec = (now.getTime() - lastSeenMs) / 1000;
      if (cfg.offlineAlert && ageSec > OFFLINE_ALERT_AFTER_SEC)
        await this.alertOnce(`server:${server.id}:offline`, server.ownerId, 'server', `服务器离线：${server.name}`,
          `已 ${Math.floor(ageSec / 60)} 分钟无上报（${server.host}）`, binding);
      if (!st || ageSec > 600) continue; // 指标太旧不拿来告警
      const checks: Array<[string, number | null, number, string]> = [
        ['cpu', st.cpuPct, cfg.cpuThreshold, 'CPU'],
        ['mem', st.memPct, cfg.memThreshold, '内存'],
        ['disk', st.diskPct, cfg.diskThreshold, '磁盘'],
      ];
      for (const [key, pct, threshold, label] of checks)
        if (pct != null && pct > threshold)
          await this.alertOnce(`server:${server.id}:${key}`, server.ownerId, 'server', `${label}告警：${server.name}`,
            `${label}使用率 ${pct.toFixed(1)}%，超过阈值 ${threshold}%`, binding);
    }

    await this.runDockerAlerts(now, servers, [...bindings.values()].filter((b) => b.targetType === 'docker'));
  }

  /**
   * Docker 容器告警：只查有绑定的服务器（60s 节流），容器停止/不健康按绑定触发。
   * 列表拉取失败（服务器离线/通道未就绪）整台跳过，绝不误报停止；
   * 容器不在列表（已删除/改名）按停止告警并写明。去重与其它告警共用 30 分钟。
   */
  private async runDockerAlerts(now: Date, servers: Server[], dockerBindings: AlertBinding[]) {
    if (!dockerBindings.length) return;
    const serverById = new Map(servers.map((s) => [s.id, s]));
    const byServer = new Map<number, AlertBinding[]>();
    for (const b of dockerBindings) {
      const sid = b.serverId ?? Number(String(b.targetKey).split(':')[0]);
      if (!Number.isInteger(sid) || sid <= 0) continue;
      byServer.set(sid, [...(byServer.get(sid) ?? []), b]);
    }
    for (const [serverId, list] of byServer) {
      const server = serverById.get(serverId);
      if (!server) continue;
      if (now.getTime() - (this.dockerPolledAt.get(serverId) ?? 0) < 60_000) continue;
      this.dockerPolledAt.set(serverId, now.getTime());
      let containers: Array<{ name: string; state?: string; status?: string }>;
      try {
        containers = await this.listContainers(server);
      } catch (e: any) {
        this.logger.warn(`docker alert poll failed server=${serverId}: ${String(e?.message ?? e).slice(0, 160)}`);
        continue;
      }
      const byName = new Map(containers.map((c) => [c.name, c]));
      for (const b of list) {
        if (b.userId !== server.ownerId) continue; // 绑定与服务器归属不一致不触发（防脏数据串户）
        const name = String(b.targetKey).slice(String(serverId).length + 1);
        const c = byName.get(name);
        const kind = c ? containerAlertKind(c.state, c.status) : 'stopped';
        if (!kind) continue;
        const enabled = kind === 'stopped'
          ? b.containerStoppedAlert == null || !!b.containerStoppedAlert
          : b.containerUnhealthyAlert == null || !!b.containerUnhealthyAlert;
        if (!enabled) continue;
        await this.alertOnce(
          `docker:${serverId}:${name}:${kind}`, b.userId, 'server',
          kind === 'stopped' ? `容器已停止：${name}` : `容器不健康：${name}`,
          c
            ? `服务器「${server.name}」容器 ${name} 状态 ${c.state ?? ''} ${c.status ?? ''}`.trim()
            : `服务器「${server.name}」上未找到容器 ${name}（可能已删除或改名）`,
          b,
        );
      }
    }
  }

  /** 容器列表：复用 Docker 通道（SSH/TCP+TLS/socket/Agent 反连），只读。 */
  private async listContainers(server: Server) {
    if (this.dockerListFn) return this.dockerListFn(server);
    const client = new DockerClient(createDockerTransport(server, this.cfg, undefined, {
      user: { id: server.ownerId } as User, agentChannel: this.agentHub,
    }));
    try { return await client.containers(); } finally { await client.close(); }
  }

  // ---------- 通用 ----------
  private encrypt(plain: string): string {
    try {
      return encryptSecret(plain, this.cfg.get<string>('MASTER_KEY'));
    } catch (e) {
      if (e instanceof MasterKeyError) throw notConfigured(e.code, e.message);
      throw e;
    }
  }

  /** 带 SSRF 校验的 fetch：逐跳校验重定向目标（防 302 跳元数据地址），统一超时。 */
  private async fetchGuarded(rawUrl: string, init: any = {}, timeoutMs = CHECK_TIMEOUT_MS): Promise<Response> {
    return (await this.fetchGuardedFinal(rawUrl, init, timeoutMs)).res;
  }

  /** 同 fetchGuarded，另回重定向后的最终 URL（http 跳 https 时读最终站点的证书）。 */
  private async fetchGuardedFinal(rawUrl: string, init: any = {}, timeoutMs = CHECK_TIMEOUT_MS): Promise<{ res: Response; url: string }> {
    let url = rawUrl;
    let method = (init.method ?? 'GET') as string;
    let body = init.body;
    for (let hop = 0; hop <= 3; hop++) {
      if (!isAllowedHttpUrl(url)) throw new Error('目标地址被拦截（云元数据地址）');
      const res: Response = await fetch(url, {
        ...init, method, body, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
      });
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location') && hop < 3) {
        url = new URL(res.headers.get('location')!, url).toString();
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
          method = 'GET'; body = undefined;
        }
        await res.body?.cancel().catch(() => {});
        continue;
      }
      return { res, url };
    }
    throw new Error('重定向次数过多');
  }

  // ---------- 服务监控 ----------
  private normalizeHttpTarget(target: string): string {
    const t = target.trim();
    return /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(t) ? t : `http://${t}`;
  }
  private validateServiceTarget(type: string, target: string, port?: number | null) {
    if (type === 'http') {
      if (!isAllowedHttpUrl(this.normalizeHttpTarget(target)))
        throw new BadRequestException('http 目标必须是合法 http(s) URL，且不能是云元数据地址');
      return;
    }
    const { host, port: embedded } = parseHostTarget(target);
    if (!isValidPingHost(host)) throw new BadRequestException(`目标主机不合法：${host.slice(0, 64)}`);
    if (isBlockedHost(host)) throw new BadRequestException('目标不能是云元数据地址');
    if (type === 'tcp' && !port && !embedded) throw new BadRequestException('tcp 监控需要填写端口（或 target 写 host:port）');
  }

  async listServices(user: User) {
    const rows = await this.services.find({ where: { userId: user.id }, order: { sortOrder: 'ASC', id: 'ASC' } });
    return { services: rows.map(publicService), statusSlug: await this.ensureStatusSlug(user) };
  }
  private async getServiceOwned(userId: number, id: number) {
    const row = await this.services.findOne({ where: { id, userId } });
    if (!row) throw new NotFoundException('服务监控不存在');
    return row;
  }
  async createService(user: User, dto: CreateServiceDto) {
    this.validateServiceTarget(dto.type, dto.target, dto.port);
    const row = await this.services.save(this.services.create({
      userId: user.id, name: dto.name.trim(), iconUrl: dto.iconUrl?.trim() || null, type: dto.type, target: dto.target.trim(),
      port: dto.port ?? null, intervalSec: dto.intervalSec ?? 60, enabled: dto.enabled ?? true,
      isPublic: dto.isPublic ?? false, groupName: dto.groupName?.trim() || null, sortOrder: dto.sortOrder ?? 0,
      lastStatus: 'unknown', lastLatencyMs: null, lastMessage: null, lastCheckedAt: null,
      sslExpiresAt: null, sslCheckedAt: null, sslCheckedTarget: null,
    }));
    return publicService(row);
  }
  async updateService(user: User, id: number, dto: UpdateServiceDto) {
    const row = await this.getServiceOwned(user.id, id);
    const type = dto.type ?? row.type;
    const target = dto.target ?? row.target;
    const port = dto.port !== undefined ? dto.port : row.port;
    this.validateServiceTarget(type, target, port);
    if (dto.name !== undefined) row.name = dto.name.trim();
    // 目标变了旧证书到期日即失效，清掉等下次检查重读，避免卡片显示上个站点的剩余天数
    if (type !== row.type || target.trim() !== row.target || (port ?? null) !== (row.port ?? null)) {
      row.sslExpiresAt = null; row.sslCheckedAt = null; row.sslCheckedTarget = null;
    }
    row.type = type; row.target = target.trim(); row.port = port ?? null;
    if (dto.intervalSec !== undefined) row.intervalSec = dto.intervalSec;
    if (dto.enabled !== undefined) row.enabled = dto.enabled;
    if (dto.isPublic !== undefined) row.isPublic = dto.isPublic;
    if (dto.groupName !== undefined) row.groupName = dto.groupName?.trim() || null;
    if (dto.sortOrder !== undefined) row.sortOrder = dto.sortOrder;
    if (dto.iconUrl !== undefined) row.iconUrl = dto.iconUrl?.trim() || null;
    return publicService(await this.services.save(row));
  }
  async removeService(user: User, id: number) {
    await this.services.remove(await this.getServiceOwned(user.id, id));
    return { ok: true };
  }
  async checkService(user: User, id: number) {
    return publicService(await this.checkServiceRow(await this.getServiceOwned(user.id, id)));
  }

  /** 个人状态页 slug：用户名合法则用用户名（小写），否则 u<id>；生成后落库不变。 */
  async ensureStatusSlug(user: User): Promise<string> {
    if (user.statusSlug) return user.statusSlug;
    const name = (user.username || '').toLowerCase();
    const reserved = ['badge', 'api', 'admin', 'login', 'register', 'profile', 'status'];
    let slug = /^[a-z0-9][a-z0-9_-]{1,63}$/.test(name) && !/^u\d+$/.test(name) && !reserved.includes(name)
      ? name : `u${user.id}`;
    if (this.usersRepo) {
      const taken = await this.usersRepo.findOne({ where: { statusSlug: slug } });
      if (taken && taken.id !== user.id) slug = `${slug}-${user.id}`;
      await this.usersRepo.update(user.id, { statusSlug: slug });
    }
    user.statusSlug = slug;
    return slug;
  }
  private async resolveStatusOwner(slug: string): Promise<User> {
    const clean = (slug || '').trim().toLowerCase();
    const owner = clean && this.usersRepo
      ? await this.usersRepo.findOne({ where: { statusSlug: clean } }) : null;
    if (!owner) throw new NotFoundException('状态页不存在');
    return owner;
  }

  /**
   * 个人公开状态页（免登录，/api/status/<slug>）：只回该用户主动开启
   * is_public 且启用的服务，不回 target/port/message/userId；
   * 每人独立 slug，用户间完全隔离（无全局汇总接口）。
   */
  async publicStatus(slug: string) {
    const owner = await this.resolveStatusOwner(slug);
    const rows = await this.services.find({
      where: { userId: owner.id, isPublic: true, enabled: true }, order: { sortOrder: 'ASC', id: 'ASC' },
    });
    const services = rows.map((s) => ({
      name: s.name, iconUrl: s.iconUrl ?? null, type: s.type, group: s.groupName?.trim() || null,
      status: s.lastStatus ?? 'unknown', latencyMs: s.lastLatencyMs ?? null,
      sslDaysLeft: s.sslExpiresAt ? sslDaysLeft(s.sslExpiresAt) : null,
      lastCheckedAt: s.lastCheckedAt ?? null,
      hourly: parseHourlyChecks(s.hourlyChecks).map((b) => ({
        hour: b.hour, up: b.up, down: b.down,
        avgLatencyMs: b.latencyCount ? Math.round(b.latencySum / b.latencyCount) : null,
      })),
    }));
    return {
      ...summarizeStatus(services.map((s) => s.status)), services,
      owner: { slug: owner.statusSlug, nickname: owner.nickname || owner.username || owner.statusSlug },
      updatedAt: new Date().toISOString(),
    };
  }
  /** 个人页脚徽章（免登录、跨站可嵌）：只回该用户汇总。 */
  async publicBadge(slug: string) {
    const owner = await this.resolveStatusOwner(slug);
    const rows = await this.services.find({
      where: { userId: owner.id, isPublic: true, enabled: true }, select: ['lastStatus'],
    });
    return { ...summarizeStatus(rows.map((s) => s.lastStatus ?? 'unknown')), updatedAt: new Date().toISOString() };
  }

  /** 执行一次检查并落库（手动与 checker 共用；失败也落库为 down，不抛错）。 */
  async checkServiceRow(row: ServiceMonitor): Promise<ServiceMonitor> {
    let r: CheckResult;
    try {
      r = row.type === 'http' ? await this.checkHttp(row)
        : row.type === 'tcp' ? await this.checkTcp(row)
        : row.type === 'ping' ? await this.checkPing(row)
        : await this.checkSsl(row);
    } catch (e: any) {
      r = { status: 'down', latencyMs: null, message: truncate(String(e?.message ?? e ?? '检查失败'), 512) };
    }
    row.lastStatus = r.status;
    row.lastLatencyMs = r.latencyMs;
    row.lastMessage = truncate(r.message, 512);
    row.lastCheckedAt = new Date();
    if (r.sslExpiresAt !== undefined) row.sslExpiresAt = r.sslExpiresAt;
    if (r.sslCheckedAt !== undefined) row.sslCheckedAt = r.sslCheckedAt;
    if (r.sslCheckedTarget !== undefined) row.sslCheckedTarget = r.sslCheckedTarget;
    row.recentChecks = JSON.stringify([...parseRecentChecks(row.recentChecks),
      { ts: row.lastCheckedAt.toISOString(), status: r.status, latencyMs: r.latencyMs }].slice(-30));
    row.hourlyChecks = mergeHourlyCheck(row.hourlyChecks, row.lastCheckedAt, r.status, r.latencyMs);
    return this.services.save(row);
  }

  /** 证书缓存是否仍在 24 小时内（只节流读证书，不影响可用性检查频率）。 */
  private sslCacheFresh(row: ServiceMonitor, now = Date.now()): boolean {
    const checkedAt = timeOf(row.sslCheckedAt);
    const age = now - checkedAt;
    return checkedAt > 0 && age >= 0 && age < SSL_CERT_CHECK_INTERVAL_MS;
  }

  /** 24 小时内跳过读证书；最终目标变了则清掉旧目标到期日，避免误显。 */
  private sslCacheSkipPatch(row: ServiceMonitor, target: string): SslCachePatch {
    return row.sslCheckedTarget === target ? {} : { sslExpiresAt: null, sslCheckedTarget: target };
  }

  /**
   * 同一服务证书到期日最多一天读一次：命中缓存直接用落库的 sslExpiresAt；
   * 到期才读，并记录尝试时间/目标（失败也记，避免每次可用性检查都重试读证书）。
   */
  private async certExpiryDaily(row: ServiceMonitor, host: string, port: number): Promise<SslCachePatch> {
    const target = `${host.toLowerCase()}:${port}`;
    if (this.sslCacheFresh(row)) return this.sslCacheSkipPatch(row, target);
    const expiresAt = await this.certExpiry(host, port).catch(() => null);
    return {
      ...(expiresAt ? { sslExpiresAt: expiresAt }
        : row.sslCheckedTarget !== target ? { sslExpiresAt: null } : {}),
      sslCheckedAt: new Date(), sslCheckedTarget: target,
    };
  }

  private async checkHttp(row: ServiceMonitor): Promise<CheckResult> {
    const url = this.normalizeHttpTarget(row.target);
    const started = Date.now();
    let initialHttps: { host: string; port: number } | null = null;
    try {
      const u = new URL(url);
      if (u.protocol === 'https:' && !isBlockedHost(u.hostname))
        initialHttps = { host: u.hostname, port: Number(u.port) || 443 };
    } catch { /* URL 不合法时 fetchGuarded 会报 */ }
    try {
      const { res, url: finalUrl } = await this.fetchGuardedFinal(url, { method: 'GET', headers: { 'User-Agent': 'geeknav-monitor/1.0' } });
      await res.body?.cancel().catch(() => {});
      const latencyMs = Date.now() - started;
      // 可用性每次都查；证书只在最终 https 目标上按天读（裸域名 301 跳 https 读最终站点）。
      // 不再与请求并行预读初始证书，避免重定向换域名时同一服务一天读两次。
      let sslPatch: SslCachePatch = { sslExpiresAt: null }; // 最终是 http：无证书，清旧到期日防误显
      try {
        const f = new URL(finalUrl);
        if (f.protocol === 'https:' && !isBlockedHost(f.hostname))
          sslPatch = await this.certExpiryDaily(row, f.hostname, Number(f.port) || 443);
      } catch { /* finalUrl 必合法，忽略 */ }
      // 2xx/3xx 视为可用；4xx/5xx 判 down 并把状态码写进 message 供排查
      return { status: res.status < 400 ? 'up' : 'down', latencyMs, message: `HTTP ${res.status}`, ...sslPatch };
    } catch (e: any) {
      // 请求失败也按天补读初始 https 证书（失败不影响可用性判定）
      const sslPatch = initialHttps
        ? await this.certExpiryDaily(row, initialHttps.host, initialHttps.port) : {};
      return { status: 'down', latencyMs: Date.now() - started,
        message: `请求失败：${truncate(String(e?.cause?.code ?? e?.message ?? e), 200)}`, ...sslPatch };
    }
  }

  /** TLS 连接（rejectUnauthorized:false 只为读日期/判连通，不传凭据）；抽出便于单测注入。 */
  private tlsSocket(host: string, port: number): tls.TLSSocket {
    return tls.connect({
      host, port, servername: net.isIP(host) ? undefined : host,
      rejectUnauthorized: false, timeout: CHECK_TIMEOUT_MS,
    });
  }

  /** 读 TLS 证书到期时间。 */
  private certExpiry(host: string, port: number): Promise<Date | null> {
    return new Promise((resolve) => {
      const socket = this.tlsSocket(host, port);
      const done = (v: Date | null) => { socket.destroy(); resolve(v); };
      socket.once('secureConnect', () => {
        const validTo = socket.getPeerCertificate()?.valid_to;
        const d = validTo ? new Date(validTo) : null;
        done(d && !Number.isNaN(d.getTime()) ? d : null);
      });
      socket.once('timeout', () => done(null));
      socket.once('error', () => done(null));
    });
  }

  private checkTcp(row: ServiceMonitor): Promise<CheckResult> {
    const { host, port: embedded } = parseHostTarget(row.target);
    const port = row.port ?? embedded;
    if (!port) return Promise.resolve({ status: 'down', latencyMs: null, message: '未配置端口' });
    if (isBlockedHost(host)) return Promise.resolve({ status: 'down', latencyMs: null, message: '目标被拦截（云元数据地址）' });
    const started = Date.now();
    return new Promise((resolve) => {
      const socket = net.connect({ host, port });
      const done = (r: CheckResult) => { socket.destroy(); resolve(r); };
      socket.setTimeout(CHECK_TIMEOUT_MS);
      socket.once('connect', () => done({ status: 'up', latencyMs: Date.now() - started, message: `TCP ${host}:${port} 可连接` }));
      socket.once('timeout', () => done({ status: 'down', latencyMs: Date.now() - started, message: `TCP ${host}:${port} 连接超时` }));
      socket.once('error', (e: any) => done({ status: 'down', latencyMs: Date.now() - started, message: `TCP 连接失败：${e?.code ?? e?.message ?? '未知错误'}` }));
    });
  }

  private checkPing(row: ServiceMonitor): Promise<CheckResult> {
    const { host } = parseHostTarget(row.target);
    if (!isValidPingHost(host))
      return Promise.resolve({ status: 'down', latencyMs: null, message: '目标主机不合法，已拒绝执行 ping' });
    if (isBlockedHost(host))
      return Promise.resolve({ status: 'down', latencyMs: null, message: '目标被拦截（云元数据地址）' });
    const started = Date.now();
    // execFile 无 shell + host 白名单校验，双重防注入；-W 2 为单包等待秒数（Linux iputils）
    return new Promise((resolve) => {
      execFile('ping', ['-c', '1', '-W', '2', host], { timeout: CHECK_TIMEOUT_MS }, (err, stdout) => {
        const elapsed = Date.now() - started;
        const m = String(stdout ?? '').match(/time[=<]([\d.]+)\s*ms/);
        const latencyMs = m ? Math.round(parseFloat(m[1])) : elapsed;
        if (!err) return resolve({ status: 'up', latencyMs, message: `ping ${host} 通` });
        const code = (err as any)?.code;
        resolve({
          status: 'down', latencyMs: null,
          message: code === 'ENOENT' ? '系统无 ping 命令' : `ping ${host} 不通`,
        });
      });
    });
  }

  private checkSsl(row: ServiceMonitor): Promise<CheckResult> {
    const { host, port: embedded } = parseHostTarget(row.target);
    const port = row.port ?? embedded ?? 443;
    if (isBlockedHost(host)) return Promise.resolve({ status: 'down', latencyMs: null, message: '目标被拦截（云元数据地址）' });
    const started = Date.now();
    const target = `${host.toLowerCase()}:${port}`;
    const fresh = this.sslCacheFresh(row);
    return new Promise((resolve) => {
      // TLS 连通性每次都查；证书到期日 24 小时内用缓存，不重复解析/更新。
      const socket = this.tlsSocket(host, port);
      const done = (r: CheckResult) => { socket.destroy(); resolve(r); };
      const failPatch = (): SslCachePatch => fresh
        ? this.sslCacheSkipPatch(row, target)
        : {
            sslCheckedAt: new Date(), sslCheckedTarget: target,
            ...(row.sslCheckedTarget !== target ? { sslExpiresAt: null } : {}),
          };
      socket.once('secureConnect', () => {
        let expiresAt: Date | null;
        let sslPatch: SslCachePatch;
        if (fresh) {
          expiresAt = row.sslCheckedTarget === target ? row.sslExpiresAt : null;
          sslPatch = this.sslCacheSkipPatch(row, target);
        } else {
          const validTo = socket.getPeerCertificate()?.valid_to;
          const parsed = validTo ? new Date(validTo) : null;
          expiresAt = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
          sslPatch = { sslExpiresAt: expiresAt, sslCheckedAt: new Date(), sslCheckedTarget: target };
        }
        if (!expiresAt)
          return done({ status: 'down', latencyMs: Date.now() - started, message: '未取到证书到期时间', ...sslPatch });
        const days = sslDaysLeft(expiresAt);
        done({
          status: days >= 0 ? 'up' : 'down', latencyMs: Date.now() - started, ...sslPatch,
          message: days >= 0 ? `证书剩余 ${days} 天（到期 ${expiresAt.toISOString().slice(0, 10)}）` : `证书已过期 ${-days} 天`,
        });
      });
      socket.once('timeout', () => done({ status: 'down', latencyMs: Date.now() - started, message: `SSL ${host}:${port} 连接超时`, ...failPatch() }));
      socket.once('error', (e: any) => done({ status: 'down', latencyMs: Date.now() - started, message: `SSL 连接失败：${e?.code ?? e?.message ?? '未知错误'}`, ...failPatch() }));
    });
  }

  // ---------- 通知渠道 ----------
  /** 邮件通道是否可发：与验证码共用 Resend env，缺一即不可用（明确提示，不假装）。 */
  get emailConfigured(): boolean {
    return !!(this.cfg.get<string>('RESEND_API_KEY') && this.cfg.get<string>('MAIL_FROM'));
  }
  private validateChannel(type: string, url: string) {
    if (type === 'telegram') {
      if (!/^(-?\d+|@[A-Za-z0-9_]{5,})$/.test(url.trim()))
        throw new BadRequestException('Telegram 应填 chat_id（数字，如 -1001234567890，或 @频道名），bot token 填密钥栏');
      return;
    }
    if (type === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url.trim()))
        throw new BadRequestException('邮件通道应填收件邮箱，如 you@example.com');
      return;
    }
    if (!isAllowedHttpUrl(url.trim()))
      throw new BadRequestException(type === 'bark'
        ? 'Bark 应填推送基址，如 https://api.day.app/你的Key'
        : 'Webhook 应填完整 http(s) 地址，如 https://example.com/hook');
  }
  private static CHANNEL_SELECT = {
    id: true, userId: true, name: true, type: true, url: true, secretEnc: true,
    scope: true, enabled: true, createdAt: true, updatedAt: true,
  } as const;

  async listChannels(user: User) {
    const rows = await this.channels.find({
      where: { userId: user.id }, order: { id: 'ASC' }, select: NezhaService.CHANNEL_SELECT,
    });
    // emailConfigured 让前端明确提示邮件通道可用性（未配置 Resend 时不可发）
    return { channels: rows.map(publicChannel), emailConfigured: this.emailConfigured };
  }
  private async getChannelOwned(userId: number, id: number) {
    const row = await this.channels.findOne({ where: { id, userId }, select: NezhaService.CHANNEL_SELECT });
    if (!row) throw new NotFoundException('通知渠道不存在');
    return row;
  }
  async createChannel(user: User, dto: CreateChannelDto) {
    this.validateChannel(dto.type, dto.url);
    const row = await this.channels.save(this.channels.create({
      userId: user.id, name: dto.name.trim(), type: dto.type, url: dto.url.trim(),
      secretEnc: dto.secret ? this.encrypt(dto.secret) : null, enabled: dto.enabled ?? true,
      scope: dto.scope ?? 'both',
    }));
    return publicChannel(row);
  }
  async updateChannel(user: User, id: number, dto: UpdateChannelDto) {
    const row = await this.getChannelOwned(user.id, id);
    const type = dto.type ?? row.type;
    const url = dto.url ?? row.url;
    this.validateChannel(type, url);
    if (dto.name !== undefined) row.name = dto.name.trim();
    row.type = type; row.url = url.trim();
    if (dto.enabled !== undefined) row.enabled = dto.enabled;
    if (dto.scope !== undefined) row.scope = dto.scope;
    if (dto.secret !== undefined) row.secretEnc = dto.secret ? this.encrypt(dto.secret) : null;
    return publicChannel(await this.channels.save(row));
  }
  async removeChannel(user: User, id: number) {
    await this.channels.remove(await this.getChannelOwned(user.id, id));
    return { ok: true };
  }
  /** 测试发送：停用的渠道也能测；失败回 200 + ok:false（同 servers/test 模式），不回 secret。 */
  async testChannel(user: User, id: number) {
    const row = await this.getChannelOwned(user.id, id);
    const r = await this.sendToChannel(row, 'GeekNav 测试通知', `渠道「${row.name}」配置正常，这是一条测试消息。`);
    return { ok: r.ok, message: r.message, channel: publicChannel(row) };
  }

  /**
   * 给某用户启用渠道发通知（告警用）；scope 给定时只发 scope=both 或与类别
   * 匹配的渠道，缺省发全部。单渠道失败不影响其他。
   */
  async notifyUser(userId: number, title: string, body: string, scope?: AlertScope) {
    const all = await this.channels.find({
      where: { userId, enabled: true }, select: NezhaService.CHANNEL_SELECT,
    });
    const rows = scope
      ? all.filter((r) => { const sc = normalizeScope(r.scope); return sc === 'both' || sc === scope; })
      : all;
    const results = [];
    for (const row of rows) {
      const r = await this.sendToChannel(row, title, body);
      results.push({ channelId: row.id, ok: r.ok, message: r.message });
    }
    return { attempted: rows.length, okCount: results.filter((r) => r.ok).length, results };
  }

  /**
   * 按绑定渠道发送：只发本人启用中的指定渠道（忽略 scope，绑定即明确选择）。
   * 渠道被删/停用则 attempted 相应减少；全不可用时 attempted=0，去重不记录。
   */
  async notifyChannels(userId: number, channelIds: number[], title: string, body: string) {
    const all = await this.channels.find({
      where: { userId, enabled: true }, select: NezhaService.CHANNEL_SELECT,
    });
    const rows = all.filter((r) => channelIds.includes(r.id));
    const results = [];
    for (const row of rows) {
      const r = await this.sendToChannel(row, title, body);
      results.push({ channelId: row.id, ok: r.ok, message: r.message });
    }
    return { attempted: rows.length, okCount: results.filter((r) => r.ok).length, results };
  }

  private async sendToChannel(row: NotifyChannel, title: string, body: string): Promise<{ ok: boolean; message: string }> {
    let secret: string | null = null;
    if (row.secretEnc) {
      try {
        secret = decryptSecret(row.secretEnc, this.cfg.get<string>('MASTER_KEY'));
      } catch {
        return { ok: false, message: 'secret 无法解密（MASTER_KEY 未配置或已更换）' };
      }
    }
    if (row.type === 'email') return this.sendEmailChannel(row, title, body);
    try {
      let res: Response;
      if (row.type === 'webhook') {
        res = await this.fetchGuarded(row.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
          },
          body: JSON.stringify({ title, content: body, message: body, source: 'geeknav', ts: new Date().toISOString() }),
        });
      } else if (row.type === 'bark') {
        res = await this.fetchGuarded(barkPushUrl(row.url, title, body), { method: 'GET' });
      } else {
        if (!secret) return { ok: false, message: 'telegram 渠道未配置 bot token（secret）' };
        res = await this.fetchGuarded(`https://api.telegram.org/bot${secret}/sendMessage`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: row.url.trim(), text: `${title}\n${body}` }),
        });
      }
      await res.body?.cancel().catch(() => {});
      return res.ok
        ? { ok: true, message: `发送成功（HTTP ${res.status}）` }
        : { ok: false, message: `发送失败（HTTP ${res.status}）` };
    } catch (e: any) {
      // 错误信息脱敏：绝不带 secret / 渠道 URL（bark URL 含 key）
      let msg = String(e?.cause?.code ?? e?.message ?? e ?? '未知错误');
      if (secret) msg = msg.replaceAll(secret, '***');
      if (row.url) msg = msg.replaceAll(row.url, '***');
      return { ok: false, message: `发送失败：${truncate(msg, 200)}` };
    }
  }

  /** 邮件通道：经 Resend 真实发送（与验证码共用 env）；未配置明确失败，不假装。 */
  private async sendEmailChannel(
    row: NotifyChannel, title: string, body: string,
  ): Promise<{ ok: boolean; message: string }> {
    if (!this.emailConfigured)
      return { ok: false, message: '邮件通道不可用：服务端未配置 Resend（RESEND_API_KEY / MAIL_FROM）' };
    try {
      const res = await this.fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.cfg.get<string>('RESEND_API_KEY')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.cfg.get<string>('MAIL_FROM'),
          to: [row.url.trim()],
          subject: `[GeekNav] ${title}`,
          text: `${title}\n\n${body}\n\n— GeekNav 告警`,
        }),
        signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      });
      await res.body?.cancel().catch(() => {});
      return res.ok
        ? { ok: true, message: `邮件已发送（HTTP ${res.status}）` }
        : { ok: false, message: `邮件发送失败（Resend HTTP ${res.status}）` };
    } catch (e: any) {
      return { ok: false, message: `邮件发送失败：${truncate(String(e?.cause?.code ?? e?.message ?? e), 200)}` };
    }
  }

  // ---------- 告警配置 ----------
  async getAlertConfig(user: User) {
    const row = await this.alertConfigs.findOne({ where: { userId: user.id } });
    if (!row) return { ...ALERT_DEFAULTS, updatedAt: null };
    return {
      cpuThreshold: row.cpuThreshold, memThreshold: row.memThreshold,
      diskThreshold: row.diskThreshold, offlineAlert: bool(row.offlineAlert),
      serviceDownAlert: bool(row.serviceDownAlert),
      sslExpiryDays: row.sslExpiryDays ?? ALERT_DEFAULTS.sslExpiryDays,
      serverGlobalEnabled: bool(row.serverGlobalEnabled ?? 1),
      serviceGlobalEnabled: bool(row.serviceGlobalEnabled ?? 1),
      updatedAt: row.updatedAt ?? null,
    };
  }
  async putAlertConfig(user: User, dto: UpdateAlertConfigDto) {
    const existing = await this.alertConfigs.findOne({ where: { userId: user.id } });
    const row = existing ?? this.alertConfigs.create({ userId: user.id, ...ALERT_DEFAULTS });
    if (dto.cpuThreshold !== undefined) row.cpuThreshold = dto.cpuThreshold;
    if (dto.memThreshold !== undefined) row.memThreshold = dto.memThreshold;
    if (dto.diskThreshold !== undefined) row.diskThreshold = dto.diskThreshold;
    if (dto.offlineAlert !== undefined) row.offlineAlert = dto.offlineAlert;
    if (dto.serviceDownAlert !== undefined) row.serviceDownAlert = dto.serviceDownAlert;
    if (dto.sslExpiryDays !== undefined) row.sslExpiryDays = dto.sslExpiryDays;
    if (dto.serverGlobalEnabled !== undefined) row.serverGlobalEnabled = dto.serverGlobalEnabled;
    if (dto.serviceGlobalEnabled !== undefined) row.serviceGlobalEnabled = dto.serviceGlobalEnabled;
    await this.alertConfigs.save(row);
    return this.getAlertConfig(user);
  }

  // ---------- 单项告警绑定 ----------
  async listBindings(user: User) {
    if (!this.bindings) return { bindings: [] };
    const rows = await this.bindings.find({ where: { userId: user.id }, order: { id: 'ASC' } });
    return { bindings: rows.map(publicBinding) };
  }

  /**
   * upsert 绑定：目标必须属于本人（服务器/服务不存在或他人 → 404；
   * docker 校验服务器归属 + 容器名格式），channelIds 必须全是本人渠道。
   */
  async upsertBinding(user: User, dto: UpsertBindingDto) {
    if (!this.bindings) throw notConfigured('ALERT_BINDINGS_UNAVAILABLE', '告警绑定暂不可用');
    let serverId: number | null = null;
    let serviceId: number | null = null;
    if (dto.targetType === 'server') {
      serverId = Number(dto.targetKey);
      const server = Number.isInteger(serverId)
        ? await this.serversRepo.findOne({ where: { id: serverId, ownerId: user.id } }) : null;
      if (!server) throw new NotFoundException('服务器不存在');
    } else if (dto.targetType === 'service') {
      serviceId = Number(dto.targetKey);
      const svc = Number.isInteger(serviceId)
        ? await this.services.findOne({ where: { id: serviceId, userId: user.id } }) : null;
      if (!svc) throw new NotFoundException('服务监控不存在');
    } else {
      const m = String(dto.targetKey).match(/^(\d+):([A-Za-z0-9][A-Za-z0-9_.-]{0,127})$/);
      if (!m) throw new BadRequestException('Docker 绑定目标格式应为「服务器ID:容器名」');
      serverId = Number(m[1]);
      const server = await this.serversRepo.findOne({ where: { id: serverId, ownerId: user.id } });
      if (!server) throw new NotFoundException('服务器不存在');
    }
    const channelIds = parseChannelIds(dto.channelIds.join(','));
    if (channelIds.length) {
      const mine = await this.channels.find({ where: { userId: user.id } });
      const mineIds = new Set(mine.map((c) => c.id));
      if (channelIds.some((id) => !mineIds.has(id)))
        throw new BadRequestException('所选通知渠道不存在（或不属于你）');
    }
    const existing = await this.bindings.findOne({
      where: { userId: user.id, targetType: dto.targetType, targetKey: dto.targetKey },
    });
    const row = existing ?? this.bindings.create({ userId: user.id, targetType: dto.targetType, targetKey: dto.targetKey });
    row.targetName = dto.targetName?.trim() || row.targetName || null;
    row.serverId = serverId;
    row.serviceId = serviceId;
    row.channelIds = channelIds.join(',');
    row.enabled = dto.enabled ?? true;
    row.cpuThreshold = dto.cpuThreshold ?? null;
    row.memThreshold = dto.memThreshold ?? null;
    row.diskThreshold = dto.diskThreshold ?? null;
    row.offlineAlert = dto.offlineAlert ?? null;
    row.serviceDownAlert = dto.serviceDownAlert ?? null;
    row.sslExpiryDays = dto.sslExpiryDays ?? null;
    row.containerStoppedAlert = dto.containerStoppedAlert ?? null;
    row.containerUnhealthyAlert = dto.containerUnhealthyAlert ?? null;
    return publicBinding(await this.bindings.save(row));
  }

  async removeBinding(user: User, id: number) {
    if (!this.bindings) throw notConfigured('ALERT_BINDINGS_UNAVAILABLE', '告警绑定暂不可用');
    const row = await this.bindings.findOne({ where: { id, userId: user.id } });
    if (!row) throw new NotFoundException('告警绑定不存在');
    await this.bindings.remove(row);
    return { ok: true };
  }
}
