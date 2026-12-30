import { HttpStatus, Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WebSocketServer, WebSocket } from 'ws';
import { IncomingMessage } from 'http';
import { randomUUID } from 'crypto';
import { StringDecoder } from 'string_decoder';
import { Server, User } from '../entities';
import { sha256Hex } from '../common/crypto';
import { apiError } from '../common/errors';
import { publicAgentUrl } from '../common/agent-url';
import { ServersService } from '../servers/servers.service';
import { AuthConfigService } from '../auth/auth-config.service';
import { AuditService } from './audit.service';
import { MonitorService } from './monitor.service';
import { MetricInput } from './metrics';
import { dockerEnabled, monitorEnabled, DockerResponse } from './docker-transport';
import { COMPOSE_FILENAMES, isPathInScanDirs, isSafeAbsPath } from './compose';
import { STACK_NAME_RE } from './compose-edit';

/**
 * Agent 反连 WS Hub（2026-12-24，设计见 AGENT-REVERSE-DESIGN.md）。
 * 阶段一：监控 + Docker 只读；阶段二：写操作 / Compose / 终端。
 *
 * - 路径 /api/agent/ws，同进程 upgrade（复用 terminal 的 noServer 模式）。
 *   Agent 必须直连（AGENT_PUBLIC_URL），面板 CDN 域名不进 agent 配置。
 * - 认证：握手头 x-agent-token（每服务器独立 token，库里只存 SHA-256 哈希，
 *   复用 servers.agent_token_hash）；token 轮换/服务器删除即吊销在线连接。
 *   错 token 统一 401，不区分服务器是否存在；连接/拒绝/断开全部审计。
 * - 一服务器一连接：新连接踢旧（close 4001），防双开抢数据。
 * - 限流：消息大小上限 8MB、指标最小间隔 2s、命令并发上限 4、
 *   命令超时 30s（扫描/校验 60s、部署按 OPS_DEPLOY_TIMEOUT_MS）、终端会话上限 4。
 * - 能力分级（默认只监控，逐档单独授权，默认全关）：
 *   docker_read（列表/详情/日志/Compose 扫描读取）、
 *   docker_write（容器启停重启、Compose 编辑/新建/部署，另需全局 OPS_WRITE_ENABLED）、
 *   terminal（容器/宿主 shell，另需 OPS_TERMINAL_ENABLED + OPS_WRITE_ENABLED）。
 *   逐命令校验：调用者必须是连接所属服务器 owner、能力开关查库最新值
 *   （关开关立即生效不等重连）、全局开关、方法/路径/目录白名单；
 *   越权/关开关统一拒绝并审计，命令不下发。agent 侧同样白名单双保险。
 * - hello/metrics 落现有 monitor 存储（monitor_metrics，source='agent'）。
 * - 协议：server→agent {type:'cmd',id,cmdType,params}（设计文档 cmd.type 与
 *   消息 type 冲突，改名 cmdType）；agent→server result{id,ok,data,error,errorCode}
 *   / log{id,chunk}（部署流式日志）/ term{id,dataB64|exit,code,codeName}。
 */

export const AGENT_WS_PATH = '/api/agent/ws';
export const AGENT_MAX_MESSAGE_BYTES = 8 * 1024 * 1024;
export const AGENT_METRICS_MIN_INTERVAL_MS = 2000;
export const AGENT_MAX_CONCURRENT_CMDS = 4;
export const AGENT_MAX_TERM_SESSIONS = 4;
export const AGENT_CMD_TIMEOUT_MS = 30000;
/** 只读 Docker 路径白名单（GET）：列表/详情/日志/版本/信息。 */
export const AGENT_DOCKER_READ_PATH_RE =
  /^\/(containers\/json|containers\/[A-Za-z0-9][A-Za-z0-9_.-]{0,127}\/(json|logs)|images\/json|volumes|networks|version|info)(\?.*)?$/;
/** 写 Docker 路径白名单（POST）：仅容器 start/stop/restart（可带 ?t=超时秒）。 */
export const AGENT_DOCKER_WRITE_PATH_RE =
  /^\/containers\/[A-Za-z0-9][A-Za-z0-9_.-]{0,127}\/(start|stop|restart)(\?t=\d{1,3})?$/;

export type AgentCapability = 'docker_read' | 'docker_write' | 'terminal' | 'compose_read';

export interface AgentTermSession {
  input(data: string): void;
  resize(cols: number, rows: number): void;
  close(): void;
}
export interface AgentTermExit { code: number | null; codeName?: string; error?: string }

interface PendingCmd {
  resolve: (data: any) => void;
  reject: (e: any) => void;
  timer: NodeJS.Timeout;
  onLog?: (chunk: string) => void;
}
interface TermEntry {
  onData: (text: string) => void;
  onExit: (exit: AgentTermExit) => void;
  decoder: StringDecoder;
}
interface AgentConn {
  ws: WebSocket;
  serverId: number;
  ownerId: number;
  dockerRead: boolean;
  dockerWrite: boolean;
  terminal: boolean;
  ip: string | null;
  connectedAt: number;
  lastMetricsAt: number;
  hello: { version?: string; hostname?: string; os?: string; arch?: string; dockerAvailable?: boolean } | null;
  pending: Map<string, PendingCmd>;
  termSessions: Map<string, TermEntry>;
}

const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
const basename = (p: string) => p.split('/').filter(Boolean).pop() ?? '';
const parentDir = (p: string) => p.slice(0, p.lastIndexOf('/')) || '/';

const CAP_DENIED: Record<AgentCapability, { code: string; message: string }> = {
  docker_read: {
    code: 'AGENT_DOCKER_READ_DISABLED',
    message: '该服务器未开启 Agent 只读 Docker 能力（默认只监控）：在个人中心编辑该服务器，打开「Docker 只读」后再试',
  },
  compose_read: {
    code: 'AGENT_DOCKER_READ_DISABLED',
    message: '该服务器未开启 Agent Docker 只读/写能力（默认只监控）：在个人中心编辑该服务器，打开「Docker 只读」或「Docker 写」后再试',
  },
  docker_write: {
    code: 'AGENT_DOCKER_WRITE_DISABLED',
    message: '该服务器未开启 Agent Docker 写能力（默认关）：在个人中心编辑该服务器，打开「Docker 写」后再试（启停容器、Compose 编辑/部署都靠它）',
  },
  terminal: {
    code: 'AGENT_TERMINAL_DISABLED',
    message: '该服务器未开启 Agent 终端能力（默认关）：在个人中心编辑该服务器，打开「终端」后再试',
  },
};

@Injectable()
export class AgentHubService implements OnModuleInit {
  private readonly logger = new Logger(AgentHubService.name);
  private conns = new Map<number, AgentConn>();

  constructor(
    private cfg: ConfigService,
    @InjectRepository(Server) private serversRepo: Repository<Server>,
    private servers: ServersService,
    private monitor: MonitorService,
    private audit: AuditService,
    @Optional() private httpAdapterHost?: HttpAdapterHost,
    @Optional() private authConfig?: AuthConfigService,
  ) {
    // token 轮换/删服务器即吊销在线连接（ServersService 回调，避免模块循环依赖）
    this.servers.onAgentTokenRotated = (serverId) => this.disconnect(serverId, 'token-rotated');
    this.servers.onServerRemoved = (serverId) => this.disconnect(serverId, 'server-removed');
  }

  onModuleInit() {
    const httpServer = this.httpAdapterHost?.httpAdapter?.getHttpServer?.();
    if (!httpServer) return;
    const wss = new WebSocketServer({ noServer: true, maxPayload: AGENT_MAX_MESSAGE_BYTES });
    httpServer.on('upgrade', (req: IncomingMessage, socket: any, head: Buffer) => {
      const url = new URL(req.url ?? '', 'http://localhost');
      if (url.pathname !== AGENT_WS_PATH) return;
      this.handleUpgrade(wss, req, socket, head).catch((e) => {
        this.logger.warn(`agent upgrade failed: ${e?.message}`);
        try { socket.destroy(); } catch {}
      });
    });
  }

  /** Agent 直连地址（安装命令用）：AGENT_PUBLIC_URL 独立配置，绝不用面板 CDN 域名。 */
  agentPublicUrl(): string | null {
    return publicAgentUrl(this.cfg.get<string>('AGENT_PUBLIC_URL'));
  }
  /** 安装脚本下载基址：由直连地址推导（ws->http / wss->https），与 agent 同入口。 */
  agentInstallBaseUrl(): string | null {
    const u = this.agentPublicUrl();
    if (!u) return null;
    return u.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:');
  }
  /** 全局开关（管理员设置，默认关；env 仅首次初始值）：写操作 / 终端。 */
  globalWriteEnabled(): boolean { return this.authConfig ? this.authConfig.opsWriteEnabled : this.cfg.get<string>('OPS_WRITE_ENABLED') === 'true'; }
  globalTerminalEnabled(): boolean { return this.authConfig ? this.authConfig.opsTerminalEnabled : this.cfg.get<string>('OPS_TERMINAL_ENABLED') === 'true'; }

  isOnline(serverId: number): boolean {
    return this.conns.get(serverId)?.ws.readyState === WebSocket.OPEN;
  }
  onlineInfo(serverId: number) {
    const c = this.conns.get(serverId);
    if (!c || c.ws.readyState !== WebSocket.OPEN) return null;
    return { connectedAt: new Date(c.connectedAt).toISOString(), hello: c.hello };
  }

  /** 连接失效统一收尾：在途命令失败、终端会话退出通知。 */
  private failConn(conn: AgentConn, code: string, message: string) {
    for (const p of conn.pending.values()) {
      clearTimeout(p.timer);
      p.reject(apiError(HttpStatus.BAD_GATEWAY, code, message));
    }
    conn.pending.clear();
    for (const t of conn.termSessions.values())
      try { t.onExit({ code: null, codeName: code }); } catch {}
    conn.termSessions.clear();
  }

  /** 主动断开（token 轮换/删服务器）：在途命令全部失败，审计记吊销。 */
  disconnect(serverId: number, reason: string) {
    const conn = this.conns.get(serverId);
    if (!conn) return;
    this.conns.delete(serverId);
    this.failConn(conn, 'AGENT_DISCONNECTED', 'Agent 连接已断开（token 已轮换或服务器已删除）');
    try { conn.ws.close(4003, reason); } catch {}
    void this.audit.record({
      userId: conn.ownerId, action: 'agent.disconnect', targetType: 'server',
      targetId: String(serverId), serverId, result: 'ok', detail: `revoked:${reason}`, ip: conn.ip,
    });
  }

  private reject(socket: any, status: number, code: string) {
    try {
      socket.write(`HTTP/1.1 ${status} ${code}\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n${JSON.stringify({ code })}`);
      socket.destroy();
    } catch {}
  }

  /** token -> 服务器（哈希等值查）；无效统一 null，不区分不存在/错误。 */
  async authenticate(token: string | undefined): Promise<Server | null> {
    if (!token || token.length < 32) return null;
    const server = await this.serversRepo.findOne({
      where: { agentTokenHash: sha256Hex(token) },
      select: {
        id: true, ownerId: true, name: true, connType: true, agentTokenHash: true,
        enableMonitor: true, enableDocker: true, agentDockerRead: true,
        agentDockerWrite: true, agentTerminal: true,
      } as any,
    });
    return server ?? null;
  }

  private async handleUpgrade(wss: WebSocketServer, req: IncomingMessage, socket: any, head: Buffer) {
    const ip = req.socket?.remoteAddress ?? null;
    const token = req.headers['x-agent-token'];
    const server = await this.authenticate(typeof token === 'string' ? token : undefined);
    if (!server) {
      await this.audit.record({
        userId: null, action: 'agent.connect', targetType: 'server', targetId: null,
        serverId: null, result: 'denied', detail: 'AGENT_TOKEN_INVALID', ip,
      });
      return this.reject(socket, 401, 'AGENT_TOKEN_INVALID');
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      void this.accept(ws, server, ip);
    });
  }

  /** 连接建立：踢旧、登记、审计、消息分发（单测可直接喂假 ws）。 */
  async accept(ws: WebSocket, server: Server, ip: string | null) {
    const old = this.conns.get(server.id);
    if (old) {
      this.conns.delete(server.id);
      this.failConn(old, 'AGENT_REPLACED', 'Agent 已被新连接替换');
      try { old.ws.close(4001, 'replaced-by-new-connection'); } catch {}
    }
    const conn: AgentConn = {
      ws, serverId: server.id, ownerId: server.ownerId,
      dockerRead: !!(server as any).agentDockerRead,
      dockerWrite: !!(server as any).agentDockerWrite,
      terminal: !!(server as any).agentTerminal,
      ip, connectedAt: Date.now(), lastMetricsAt: 0, hello: null,
      pending: new Map(), termSessions: new Map(),
    };
    this.conns.set(server.id, conn);
    // 先挂监听再落库：agent 握手后立即发 hello，await 期间到达的消息不能丢
    ws.on('message', (raw: Buffer) => { void this.onMessage(conn, raw); });
    ws.on('close', () => { void this.onClose(conn); });
    ws.on('error', () => { /* close 事件随后处理 */ });
    // 连接只更新在线状态，绝不覆盖用户勾选：只监控的不能因重连被塞进 Docker 页，
    // 取消监控的也不能因重连重新出现在监控中（存量不一致由迁移修复）
    await this.serversRepo.update({ id: server.id },
      { agentConnectedAt: new Date(), status: 'online', lastSeenAt: new Date() } as any);
    await this.audit.record({
      userId: server.ownerId, action: 'agent.connect', targetType: 'server',
      targetId: String(server.id), serverId: server.id, result: 'ok',
      detail: old ? 'replaced-old-connection' : null, ip,
    });
    return conn;
  }

  private async onClose(conn: AgentConn) {
    const isCurrent = this.conns.get(conn.serverId) === conn;
    if (isCurrent) this.conns.delete(conn.serverId);
    this.failConn(conn, 'AGENT_DISCONNECTED', 'Agent 连接已断开');
    await this.audit.record({
      userId: conn.ownerId, action: 'agent.disconnect', targetType: 'server',
      targetId: String(conn.serverId), serverId: conn.serverId, result: 'ok',
      detail: isCurrent ? null : 'replaced', ip: conn.ip,
    });
  }

  private async onMessage(conn: AgentConn, raw: Buffer) {
    if (raw.length > AGENT_MAX_MESSAGE_BYTES) {
      try { conn.ws.close(1009, 'message-too-large'); } catch {}
      return;
    }
    let msg: any;
    try { msg = JSON.parse(raw.toString('utf8')); } catch { return; }
    try {
      switch (msg?.type) {
        case 'hello': return await this.onHello(conn, msg);
        case 'metrics': return await this.onMetrics(conn, msg);
        case 'result': return this.onResult(conn, msg);
        case 'log': return this.onLog(conn, msg);
        case 'term': return this.onTerm(conn, msg);
        case 'pong': return;
        default: return; // 未知消息忽略，不回错（防探测）
      }
    } catch (e: any) {
      this.logger.warn(`agent message failed server=${conn.serverId} type=${msg?.type}: ${e?.message}`);
    }
  }

  private async onHello(conn: AgentConn, msg: any) {
    conn.hello = {
      version: str(msg.version, 32) ?? undefined,
      hostname: str(msg.hostname, 128) ?? undefined,
      os: str(msg.os, 64) ?? undefined,
      arch: str(msg.arch, 32) ?? undefined,
      dockerAvailable: msg.dockerAvailable === true,
    };
    // 先回 ack（安装 --once 靠它判成功），hello 落库随后；能力以连接时值为准，
    // 逐命令仍查库最新开关，ack 里的能力仅作提示
    try {
      conn.ws.send(JSON.stringify({
        type: 'hello-ack', serverId: conn.serverId,
        dockerRead: conn.dockerRead, dockerWrite: conn.dockerWrite, terminal: conn.terminal,
      }));
    } catch {}
    await this.serversRepo.update({ id: conn.serverId }, {
      agentVersion: conn.hello.version ?? null,
      agentHostname: conn.hello.hostname ?? null,
      agentOs: conn.hello.os ?? null,
      agentArch: conn.hello.arch ?? null,
      agentDockerAvailable: conn.hello.dockerAvailable,
      agentConnectedAt: new Date(), status: 'online', lastSeenAt: new Date(),
    } as any);
  }

  private async onMetrics(conn: AgentConn, msg: any) {
    const now = Date.now();
    if (now - conn.lastMetricsAt < AGENT_METRICS_MIN_INTERVAL_MS) return; // 过密丢弃
    conn.lastMetricsAt = now;
    const data = (msg.data ?? {}) as MetricInput & { dockerAvailable?: unknown };
    if (typeof data.dockerAvailable === 'boolean' && conn.hello
      && conn.hello.dockerAvailable !== data.dockerAvailable) {
      conn.hello.dockerAvailable = data.dockerAvailable;
      await this.serversRepo.update({ id: conn.serverId },
        { agentDockerAvailable: data.dockerAvailable } as any);
    }
    // 监控开关关时不入库（连接保留，hello/在线状态仍更新）；默认开
    const server = await this.serversRepo.findOne({
      where: { id: conn.serverId }, select: { id: true, enableMonitor: true },
    });
    if (server && !monitorEnabled(server as Server)) return;
    await this.monitor.ingest(conn.serverId, data, 'agent', new Date());
  }

  private onResult(conn: AgentConn, msg: any) {
    const id = typeof msg.id === 'string' ? msg.id : '';
    const p = conn.pending.get(id);
    if (!p) return;
    conn.pending.delete(id);
    clearTimeout(p.timer);
    if (msg.ok) {
      p.resolve(msg.data ?? null);
    } else {
      const code = typeof msg.errorCode === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(msg.errorCode)
        ? msg.errorCode : 'AGENT_CMD_FAILED';
      p.reject(apiError(HttpStatus.BAD_GATEWAY, code,
        `Agent 执行失败：${String(msg.error ?? '未知错误').slice(0, 300)}`));
    }
  }

  private onLog(conn: AgentConn, msg: any) {
    const p = conn.pending.get(typeof msg.id === 'string' ? msg.id : '');
    if (p?.onLog && typeof msg.chunk === 'string') {
      try { p.onLog(msg.chunk.slice(0, 65536)); } catch {}
    }
  }

  private onTerm(conn: AgentConn, msg: any) {
    const id = typeof msg.id === 'string' ? msg.id : '';
    const entry = conn.termSessions.get(id);
    if (!entry) return;
    if (typeof msg.dataB64 === 'string' && msg.dataB64) {
      const text = entry.decoder.write(Buffer.from(msg.dataB64, 'base64'));
      if (text) { try { entry.onData(text); } catch {} }
    }
    if (msg.exit) {
      conn.termSessions.delete(id);
      const tail = entry.decoder.end();
      if (tail) { try { entry.onData(tail); } catch {} }
      try {
        entry.onExit({
          code: typeof msg.code === 'number' ? msg.code : null,
          codeName: typeof msg.codeName === 'string' ? msg.codeName.slice(0, 64) : undefined,
          error: typeof msg.error === 'string' ? msg.error.slice(0, 300) : undefined,
        });
      } catch {}
    }
  }

  // ---------- 逐命令校验 + 下发 ----------

  private async denyAudit(
    user: User, server: Server, detail: string, status: HttpStatus, code: string, message: string,
  ): Promise<never> {
    await this.audit.record({
      userId: user.id, action: 'agent.cmd', targetType: 'server',
      targetId: String(server.id), serverId: server.id,
      result: status === HttpStatus.FORBIDDEN ? 'disabled' : 'denied',
      detail: `${code} ${detail}`.slice(0, 512),
    });
    throw apiError(status, code, message);
  }

  /**
   * 校验链（顺序即提示优先级）：owner/连接归属 → 服务器类型 → enable_docker →
   * 能力开关（查库最新值）→ 全局开关 → 路径等前置校验 → agent 在线。
   * 任一不过：拒绝 + 审计，命令不下发。
   */
  private async checkAccess(
    user: User, server: Server, capability: AgentCapability, detail: string,
    preCheck?: () => { code: string; message: string } | null,
  ): Promise<AgentConn> {
    const deny = (status: HttpStatus, code: string, message: string) =>
      this.denyAudit(user, server, detail, status, code, message);
    if (server.ownerId !== user.id)
      return deny(HttpStatus.NOT_FOUND, 'SERVER_NOT_FOUND', '服务器不存在');
    const conn = this.conns.get(server.id);
    if (conn && conn.ownerId !== user.id)
      return deny(HttpStatus.NOT_FOUND, 'SERVER_NOT_FOUND', '服务器不存在');
    const fresh: any = await this.serversRepo.findOne({
      where: { id: server.id },
      select: {
        id: true, ownerId: true, connType: true, enableDocker: true,
        agentDockerRead: true, agentDockerWrite: true, agentTerminal: true,
      } as any,
    });
    if (!fresh || fresh.ownerId !== user.id || fresh.connType !== 'agent')
      return deny(HttpStatus.NOT_FOUND, 'SERVER_NOT_FOUND', '服务器不存在');
    if (!dockerEnabled(fresh as Server))
      return deny(HttpStatus.FORBIDDEN, 'DOCKER_DISABLED', '该服务器已关闭 Docker 功能（enable_docker=0）');
    const capOn = capability === 'docker_read' ? !!fresh.agentDockerRead
      : capability === 'compose_read' ? !!(fresh.agentDockerRead || fresh.agentDockerWrite)
      : capability === 'docker_write' ? !!fresh.agentDockerWrite
      : !!fresh.agentTerminal;
    if (!capOn) {
      const d = CAP_DENIED[capability];
      return deny(HttpStatus.FORBIDDEN, d.code, d.message);
    }
    if ((capability === 'docker_write' || capability === 'terminal') && !this.globalWriteEnabled())
      return deny(HttpStatus.FORBIDDEN, 'OPS_WRITE_DISABLED',
        '写操作已被禁用（默认关闭）：管理员在「管理后台 → 站点设置 → 运维功能」开启');
    if (capability === 'terminal' && !this.globalTerminalEnabled())
      return deny(HttpStatus.FORBIDDEN, 'TERMINAL_DISABLED',
        '终端已被禁用（默认关闭）：管理员在「管理后台 → 站点设置 → 运维功能」开启');
    const pre = preCheck?.();
    if (pre) return deny(HttpStatus.FORBIDDEN, pre.code, pre.message);
    if (!conn || conn.ws.readyState !== WebSocket.OPEN)
      return deny(HttpStatus.BAD_GATEWAY, 'AGENT_OFFLINE', 'Agent 不在线：确认被管机器上的 geeknav-agent 正在运行且能直连 nav');
    return conn;
  }

  /** 通用命令下发：并发上限、超时、流式 log、审计（ok/error）。 */
  private async dispatch(
    user: User, server: Server,
    opts: {
      cmdType: string; params: Record<string, unknown>; capability: AgentCapability;
      detail: string; timeoutMs?: number; onLog?: (chunk: string) => void;
      preCheck?: () => { code: string; message: string } | null;
    },
  ): Promise<any> {
    const conn = await this.checkAccess(user, server, opts.capability, opts.detail, opts.preCheck);
    if (conn.pending.size >= AGENT_MAX_CONCURRENT_CMDS)
      return this.denyAudit(user, server, opts.detail, HttpStatus.TOO_MANY_REQUESTS,
        'AGENT_BUSY', 'Agent 命令并发已满，稍后再试');
    const id = randomUUID();
    const started = Date.now();
    const timeoutMs = opts.timeoutMs ?? AGENT_CMD_TIMEOUT_MS;
    try {
      const data = await new Promise<any>((resolve, reject) => {
        const timer = setTimeout(() => {
          conn.pending.delete(id);
          reject(apiError(HttpStatus.GATEWAY_TIMEOUT, 'AGENT_CMD_TIMEOUT',
            `Agent 命令超时（${Math.round(timeoutMs / 1000)} 秒）`));
        }, timeoutMs);
        conn.pending.set(id, { resolve, reject, timer, onLog: opts.onLog });
        try {
          conn.ws.send(JSON.stringify({ type: 'cmd', id, cmdType: opts.cmdType, params: opts.params }));
        } catch {
          conn.pending.delete(id);
          clearTimeout(timer);
          reject(apiError(HttpStatus.BAD_GATEWAY, 'AGENT_OFFLINE', 'Agent 连接已断开'));
        }
      });
      await this.audit.record({
        userId: user.id, action: 'agent.cmd', targetType: 'server',
        targetId: String(server.id), serverId: server.id, result: 'ok',
        detail: `${opts.cmdType} ${opts.detail} ${Date.now() - started}ms`.slice(0, 512),
      });
      return data;
    } catch (e: any) {
      await this.audit.record({
        userId: user.id, action: 'agent.cmd', targetType: 'server',
        targetId: String(server.id), serverId: server.id, result: 'error',
        detail: `${e?.response?.code ?? 'AGENT_CMD_FAILED'} ${opts.cmdType} ${opts.detail}`.slice(0, 512),
      });
      throw e;
    }
  }

  /**
   * Docker Engine API 代理：GET 只读白名单（docker_read），
   * POST 仅容器 start/stop/restart（docker_write + 全局写开关）。
   * 其余方法/路径一律 AGENT_READ_ONLY 拒绝（agent 侧同样白名单）。
   */
  async dockerRequest(user: User, server: Server, method: string, path: string): Promise<DockerResponse> {
    const detail = `${method} ${path.split('?')[0]}`;
    let capability: AgentCapability;
    if (method === 'GET' && AGENT_DOCKER_READ_PATH_RE.test(path)) capability = 'docker_read';
    else if (method === 'POST' && AGENT_DOCKER_WRITE_PATH_RE.test(path)) capability = 'docker_write';
    else {
      // 越权也要先判 owner（不泄露），再报白名单拒绝；checkAccess 顺序同理，
      // 这里直接走 denyAudit 前先做 owner 检查
      if (server.ownerId !== user.id)
        return this.denyAudit(user, server, detail, HttpStatus.NOT_FOUND, 'SERVER_NOT_FOUND', '服务器不存在');
      return this.denyAudit(user, server, detail, HttpStatus.FORBIDDEN, 'AGENT_READ_ONLY',
        'Agent 仅放行只读 GET（列表/详情/日志）与容器 start/stop/restart，其余 Docker 操作不下发');
    }
    const data = await this.dispatch(user, server, {
      cmdType: 'docker.request', params: { method, path }, capability, detail,
    });
    if (!data || typeof data.status !== 'number')
      throw apiError(HttpStatus.BAD_GATEWAY, 'AGENT_CMD_FAILED', 'Agent 返回格式异常');
    const body = typeof data.bodyB64 === 'string'
      ? Buffer.from(data.bodyB64, 'base64') : Buffer.alloc(0);
    return { status: data.status, body };
  }

  // ---------- Compose（扫描/读/写/新建/校验/部署，路径必须在扫描目录内） ----------

  private composePathCheck(
    dir: string, files: Array<{ path: string; kind: 'compose' | 'env' }>, scanDirs: string[],
  ): { code: string; message: string } | null {
    const forbidden = (what: string) => ({
      code: 'AGENT_PATH_FORBIDDEN',
      message: `${what}不在扫描目录内，已拒绝（防路径穿越）：如需操作该目录，先在个人中心编辑该服务器，把目录加进「Compose 扫描目录」`,
    });
    if (!isPathInScanDirs(dir, scanDirs)) return forbidden(`目录 ${dir} `);
    for (const f of files) {
      if (!isSafeAbsPath(f.path) || parentDir(f.path) !== dir.replace(/\/+$/, '')
        || !isPathInScanDirs(f.path, scanDirs))
        return forbidden(`文件 ${f.path} `);
      const base = basename(f.path);
      if (f.kind === 'compose' && !COMPOSE_FILENAMES.includes(base)) return forbidden(`文件 ${f.path} `);
      if (f.kind === 'env' && base !== '.env') return forbidden(`文件 ${f.path} `);
    }
    return null;
  }

  /** Compose 目录扫描（agent 扫描配置目录，返回含未部署栈的 compose 文件列表）。 */
  async composeScan(user: User, server: Server, dirs: string[]): Promise<{ files: Array<{ path: string; head?: string }> }> {
    const data = await this.dispatch(user, server, {
      cmdType: 'compose.scan', params: { dirs }, capability: 'compose_read',
      detail: `dirs=${dirs.join(',')}`.slice(0, 200), timeoutMs: 60000,
    });
    if (!data || !Array.isArray(data.files))
      throw apiError(HttpStatus.BAD_GATEWAY, 'AGENT_CMD_FAILED', 'Agent 扫描返回格式异常');
    return data;
  }

  /** 读栈 compose + .env（只读/写能力任一开即可，为编辑做准备）。 */
  async composeRead(
    user: User, server: Server,
    p: { dir: string; composePath: string; envPath: string; scanDirs: string[] },
  ): Promise<{ composeContent: string | null; envContent: string | null }> {
    return this.dispatch(user, server, {
      cmdType: 'compose.read',
      params: { dir: p.dir, composePath: p.composePath, envPath: p.envPath, scanDirs: p.scanDirs },
      capability: 'compose_read', detail: p.composePath,
      preCheck: () => this.composePathCheck(p.dir, [
        { path: p.composePath, kind: 'compose' }, { path: p.envPath, kind: 'env' },
      ], p.scanDirs),
    });
  }

  /** 写栈 compose/.env（写前备份 .bak.时间戳，agent 侧原子替换）。 */
  async composeWrite(
    user: User, server: Server,
    p: {
      dir: string; composePath: string; envPath: string;
      composeContent: string; envContent?: string; scanDirs: string[];
    },
  ): Promise<{ backups: string[] }> {
    return this.dispatch(user, server, {
      cmdType: 'compose.write',
      params: {
        dir: p.dir, composePath: p.composePath, envPath: p.envPath,
        composeContent: p.composeContent,
        ...(p.envContent !== undefined ? { envContent: p.envContent } : {}),
        scanDirs: p.scanDirs,
      },
      capability: 'docker_write', detail: p.composePath,
      preCheck: () => this.composePathCheck(p.dir, [
        { path: p.composePath, kind: 'compose' }, { path: p.envPath, kind: 'env' },
      ], p.scanDirs),
    });
  }

  /** 新建栈：父目录必须在扫描目录内且已存在，目标不存在或为空（agent 侧再验）。 */
  async composeCreate(
    user: User, server: Server,
    p: { parentDir: string; name: string; composeContent: string; envContent: string; scanDirs: string[] },
  ): Promise<{ workingDir: string }> {
    const workingDir = `${p.parentDir.replace(/\/+$/, '')}/${p.name}`;
    return this.dispatch(user, server, {
      cmdType: 'compose.create',
      params: { ...p, workingDir },
      capability: 'docker_write', detail: workingDir,
      preCheck: () => {
        if (!STACK_NAME_RE.test(p.name))
          return { code: 'AGENT_PATH_FORBIDDEN', message: '栈名不合法，已拒绝' };
        if (!isPathInScanDirs(p.parentDir, p.scanDirs) || !isPathInScanDirs(workingDir, p.scanDirs))
          return {
            code: 'AGENT_PATH_FORBIDDEN',
            message: `父目录 ${p.parentDir} 不在扫描目录内，已拒绝（防路径穿越）：先在个人中心编辑该服务器，把目录加进「Compose 扫描目录」`,
          };
        return null;
      },
    });
  }

  /** docker compose config -q 校验（agent 临时目录跑，不碰原栈文件）。 */
  async composeValidate(
    user: User, server: Server, p: { composeContent: string; envContent?: string },
  ): Promise<{ ok: boolean; errors: string[] }> {
    return this.dispatch(user, server, {
      cmdType: 'compose.validate',
      params: { composeContent: p.composeContent, envContent: p.envContent ?? '' },
      capability: 'docker_write', detail: 'compose config -q', timeoutMs: 60000,
    });
  }

  /** Compose 部署：agent 执行 docker compose up -d，输出经 log 消息流式回传。 */
  async composeDeploy(
    user: User, server: Server,
    p: { dir: string; configFiles: string[]; pull: boolean; scanDirs: string[] },
    onLog: (chunk: string) => void, timeoutMs: number,
  ): Promise<{ exitCode: number; output: string }> {
    return this.dispatch(user, server, {
      cmdType: 'compose.deploy',
      params: { dir: p.dir, configFiles: p.configFiles, pull: p.pull, scanDirs: p.scanDirs },
      capability: 'docker_write', detail: `${p.dir}${p.pull ? ' pull' : ''}`,
      timeoutMs, onLog,
      preCheck: () => this.composePathCheck(
        p.dir, p.configFiles.map((f) => ({ path: f, kind: 'compose' as const })), p.scanDirs),
    });
  }

  // ---------- 终端（容器 docker exec / 宿主 PTY，经 WS 双向转发） ----------

  /** 探测容器可用 shell（bash→sh→ash→zsh），全无返回 null（NO_SHELL 语义）。 */
  async termProbe(user: User, server: Server, containerId: string, candidates: readonly string[]): Promise<string | null> {
    const data = await this.dispatch(user, server, {
      cmdType: 'term.probe', params: { containerId, candidates: [...candidates] },
      capability: 'terminal', detail: `probe ${containerId}`, timeoutMs: 60000,
    });
    return typeof data?.shell === 'string' ? data.shell : null;
  }

  /**
   * 打开终端会话：逐命令校验 terminal 能力 + 全局开关后下发 term.open，
   * agent 起 PTY（容器 docker exec -it 语义 / 无 containerId 时宿主 shell），
   * 输出经 term 消息回传 onData，输入/resize/close 经 term.* 命令转发。
   */
  async openTerminal(
    user: User, server: Server,
    p: { containerId?: string; shell?: string; cols: number; rows: number },
    onData: (text: string) => void, onExit: (exit: AgentTermExit) => void,
  ): Promise<AgentTermSession> {
    const detail = p.containerId ? `term ${p.containerId}` : 'term host';
    const conn = await this.checkAccess(user, server, 'terminal', detail);
    if (conn.termSessions.size >= AGENT_MAX_TERM_SESSIONS)
      return this.denyAudit(user, server, detail, HttpStatus.TOO_MANY_REQUESTS,
        'AGENT_BUSY', 'Agent 终端会话已满，关掉其它终端再试');
    const id = randomUUID();
    conn.termSessions.set(id, { onData, onExit, decoder: new StringDecoder('utf8') });
    const send = (cmdType: string, params: Record<string, unknown>) => {
      try {
        conn.ws.send(JSON.stringify({ type: 'cmd', id: randomUUID(), cmdType, params }));
      } catch {}
    };
    try {
      conn.ws.send(JSON.stringify({
        type: 'cmd', id, cmdType: 'term.open',
        params: {
          termId: id, containerId: p.containerId ?? null,
          shell: p.shell ?? null, cols: p.cols, rows: p.rows,
        },
      }));
    } catch {
      conn.termSessions.delete(id);
      return this.denyAudit(user, server, detail, HttpStatus.BAD_GATEWAY,
        'AGENT_OFFLINE', 'Agent 连接已断开');
    }
    await this.audit.record({
      userId: user.id, action: 'agent.cmd', targetType: 'server',
      targetId: String(server.id), serverId: server.id, result: 'ok',
      detail: `term.open ${detail}`.slice(0, 512),
    });
    let closed = false;
    return {
      input: (data: string) => {
        if (!closed && data) send('term.input', { termId: id, dataB64: Buffer.from(data, 'utf8').toString('base64') });
      },
      resize: (cols: number, rows: number) => {
        if (!closed) send('term.resize', { termId: id, cols, rows });
      },
      close: () => {
        if (closed) return;
        closed = true;
        conn.termSessions.delete(id);
        send('term.close', { termId: id });
      },
    };
  }
}
