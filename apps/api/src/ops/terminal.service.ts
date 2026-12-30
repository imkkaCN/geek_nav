import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WebSocketServer, WebSocket } from 'ws';
import { IncomingMessage } from 'http';
import { Server, User } from '../entities';
import { RedisService } from '../redis/redis.service';
import { SESSION_COOKIE } from '../common/auth.guard';
import { sha256Hex } from '../common/crypto';
import { ServersService } from '../servers/servers.service';
import { FeaturesService } from '../users/features.service';
import { AuditService } from './audit.service';
import { dockerEnabled, isMockMode, isWriteEnabled } from './docker-transport';
import { requestTimeoutMs, shellQuote, sshConnect, sshExecOn } from './ssh';
import { openDockerExec, probeDockerShell, terminalCmd, TERMINAL_ENV } from './docker-exec';
import { AgentHubService } from './agent-hub.service';
import { AuthConfigService } from '../auth/auth-config.service';

/**
 * 容器终端 WebSocket 骨架（默认禁用，未真连生产验证）：
 * - 路径 /api/terminal/ws?serverId=&containerId=，会话 cookie 鉴权 + 服务器归属校验。
 * - 三重门控全开才接受连接：用户功能开关 terminal、OPS_TERMINAL_ENABLED=true、
 *   写操作开启（OPS_WRITE_ENABLED 或 mock）。任一关闭 upgrade 直接 403。
 * - 协议：客户端发 JSON {type:'input',data} / {type:'resize',cols,rows}；
 *   服务端发原始文本帧（终端输出）与 JSON {type:'exit',code}。
 * - 执行：SSH 服务器走 ssh2 PTY `docker exec -it <id> sh`（id 白名单+转义）；
 *   docker_socket / docker_tcp_tls 走 Docker exec API 劫持连接（docker-exec.ts）；
 *   Agent 型经反连 hub 下发 term.open，agent 起 PTY（容器 docker exec /
 *   无 containerId 时宿主 shell）双向转发，另验 terminal 能力开关；
 *   mock 模式 echo 假 shell（staging 验证链路，Agent 型除外走真实通道）。
 * - 会话打开/关闭写审计（不记录输入内容）。
 */
export const CONTAINER_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
/** 终端 shell 白名单（第五阶段前端 shell 选择）：只接受裸名，防命令注入；容器内不存在时 exec 报错回显。 */
export const TERMINAL_SHELLS = ['sh', 'bash', 'ash', 'zsh'] as const;
/** 自动探测顺序：bash 体验最好，其次 sh/ash/zsh；全无（如 scratch 镜像）友好提示无 shell。 */
export const SHELL_PROBE_ORDER = ['bash', 'sh', 'ash', 'zsh'] as const;
export const NO_SHELL_MESSAGE = '该容器无 shell（镜像里没有 sh/bash/ash/zsh，如 scratch 精简镜像），无法打开终端。可改看「日志」。';
export type TerminalShell = typeof TERMINAL_SHELLS[number];
export function parseShell(v: string | null | undefined): TerminalShell {
  return (TERMINAL_SHELLS as readonly string[]).includes(v ?? '') ? (v as TerminalShell) : 'sh';
}

@Injectable()
export class TerminalService implements OnModuleInit {
  private readonly logger = new Logger(TerminalService.name);
  constructor(
    private cfg: ConfigService,
    private redis: RedisService,
    @InjectRepository(User) private users: Repository<User>,
    private servers: ServersService,
    private features: FeaturesService,
    private audit: AuditService,
    @Optional() private httpAdapterHost?: HttpAdapterHost,
    @Optional() private agentHub?: AgentHubService,
    @Optional() private authConfig?: AuthConfigService,
  ) {}

  onModuleInit() {
    const httpServer = this.httpAdapterHost?.httpAdapter?.getHttpServer?.();
    if (!httpServer) return;
    const wss = new WebSocketServer({ noServer: true });
    httpServer.on('upgrade', (req: IncomingMessage, socket: any, head: Buffer) => {
      const url = new URL(req.url ?? '', 'http://localhost');
      if (url.pathname !== '/api/terminal/ws') return; // 非终端 upgrade 不处理
      this.handleUpgrade(wss, req, socket, head, url).catch((e) => {
        this.logger.warn(`terminal upgrade failed: ${e?.message}`);
        try { socket.destroy(); } catch {}
      });
    });
  }

  private reject(socket: any, status: number, code: string) {
    try {
      socket.write(`HTTP/1.1 ${status} ${code}\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n${JSON.stringify({ code })}`);
      socket.destroy();
    } catch {}
  }

  /** 门控+归属校验（单测直接覆盖）：通过返回 server，否则抛 {status,code}。 */
  async authorize(user: User | null, serverId: number, containerId: string): Promise<Server> {
    if (!user) throw { status: 401, code: 'UNAUTHORIZED' };
    // containerId 为空仅 Agent 型宿主 shell 允许（其余类型必须指定容器）
    if (containerId && !CONTAINER_ID_RE.test(containerId)) throw { status: 400, code: 'BAD_CONTAINER_ID' };
    const server = await this.servers.getOwned(user, serverId).catch(() => null);
    if (!server) throw { status: 404, code: 'SERVER_NOT_FOUND' };
    if (!containerId && server.connType !== 'agent') throw { status: 400, code: 'BAD_CONTAINER_ID' };
    if (!dockerEnabled(server)) throw { status: 403, code: 'DOCKER_DISABLED' };
    if (!(await this.features.getForUser(user.id)).terminal) throw { status: 403, code: 'FEATURE_DISABLED' };
    if (!(this.authConfig ? this.authConfig.opsTerminalEnabled : this.cfg.get<string>('OPS_TERMINAL_ENABLED') === 'true')) throw { status: 403, code: 'TERMINAL_DISABLED' };
    if (server.connType === 'agent') {
      // Agent 型：全局写开关以 env 为准（mock 不冒充）+ terminal 能力开关；
      // hub openTerminal 逐命令再查库校验，这里先给友好拒绝码
      if (!(this.authConfig ? this.authConfig.opsWriteEnabled : this.cfg.get<string>('OPS_WRITE_ENABLED') === 'true')) throw { status: 403, code: 'OPS_WRITE_DISABLED' };
      if (!(server as any).agentTerminal) throw { status: 403, code: 'AGENT_TERMINAL_DISABLED' };
      if (!this.agentHub) throw { status: 503, code: 'AGENT_NOT_CONFIGURED' };
    } else if (!((this.authConfig ? this.authConfig.opsWriteEnabled : this.cfg.get<string>('OPS_WRITE_ENABLED') === 'true') || isMockMode(this.cfg))) throw { status: 403, code: 'OPS_WRITE_DISABLED' };
    return server;
  }

  /** shell 探测缓存（serverId:containerId → shell|null，5 分钟），避免每次连接连探 4 次。 */
  private shellCache = new Map<string, { shell: string | null; at: number }>();

  /**
   * 自动探测容器可用 shell：依次试 bash/sh/ash/zsh（preferred 优先），
   * 全无返回 null。mock 模式恒 sh。探测失败（容器未运行等）也返回 null，
   * 调用方给友好提示，不甩 OCI 原始报错。
   */
  async probeShell(server: Server, containerId: string, preferred?: string, user?: User): Promise<string | null> {
    if (server.connType === 'agent') {
      // Agent 型经 hub 下发 term.probe（验 terminal 能力+全局开关）；无用户上下文不探测
      if (!user || !this.agentHub) return null;
      const candidates = [...new Set([
        ...(preferred && (TERMINAL_SHELLS as readonly string[]).includes(preferred) ? [preferred] : []),
        ...SHELL_PROBE_ORDER,
      ])];
      try { return await this.agentHub.termProbe(user, server, containerId, candidates); }
      catch { return null; }
    }
    if (isMockMode(this.cfg)) return 'sh';
    const key = `${server.id}:${containerId}`;
    const hit = this.shellCache.get(key);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.shell;
    const candidates = [...new Set([
      ...(preferred && (TERMINAL_SHELLS as readonly string[]).includes(preferred) ? [preferred] : []),
      ...SHELL_PROBE_ORDER,
    ])];
    let shell: string | null = null;
    try {
      if (server.connType === 'ssh') {
        const client = await sshConnect(server, this.cfg);
        try {
          for (const s of candidates) {
            const r = await sshExecOn(client,
              `docker exec ${shellQuote(containerId)} ${s} -c 'exit 0'`,
              Math.min(requestTimeoutMs(this.cfg), 15000));
            if (r.code === 0) { shell = s; break; }
          }
        } finally { client.end(); }
      } else {
        shell = await probeDockerShell(server, this.cfg, containerId, candidates);
      }
    } catch { shell = null; }
    this.shellCache.set(key, { shell, at: Date.now() });
    return shell;
  }

  private async userFromRequest(req: IncomingMessage): Promise<User | null> {
    const cookie = req.headers.cookie ?? '';
    const m = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
    if (!m) return null;
    const uid = await this.redis.get(`sess:${sha256Hex(decodeURIComponent(m[1]))}`);
    if (!uid) return null;
    return (await this.users.findOne({ where: { id: parseInt(uid, 10) } })) ?? null;
  }

  private async handleUpgrade(wss: WebSocketServer, req: IncomingMessage, socket: any, head: Buffer, url: URL) {
    const serverId = parseInt(url.searchParams.get('serverId') ?? '', 10);
    const containerId = url.searchParams.get('containerId') ?? '';
    const user = await this.userFromRequest(req);
    let server: Server;
    try {
      if (!Number.isInteger(serverId)) throw { status: 400, code: 'BAD_SERVER_ID' };
      server = await this.authorize(user, serverId, containerId);
    } catch (e: any) {
      await this.audit.record({
        userId: user?.id ?? null, action: 'terminal.open', targetType: 'container',
        targetId: containerId.slice(0, 128), serverId: Number.isInteger(serverId) ? serverId : null,
        result: e?.status === 403 ? 'disabled' : 'denied', detail: e?.code ?? 'TERMINAL_DENIED',
        ip: req.socket?.remoteAddress ?? null,
      });
      return this.reject(socket, e?.status ?? 403, e?.code ?? 'TERMINAL_DENIED');
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      // 不带 shell 参数 = 自动探测（bash 优先，有补全/彩色）；带了才优先该 shell
      this.openSession(ws, user!, server, containerId, req.socket?.remoteAddress ?? null,
        url.searchParams.get('shell') ? parseShell(url.searchParams.get('shell')) : undefined)
        .catch((e) => { try { ws.close(1011, 'terminal error'); } catch {} this.logger.warn(`terminal session: ${e?.message}`); });
    });
  }

  private async openSession(ws: WebSocket, user: User, server: Server, containerId: string, ip: string | null, shell?: TerminalShell) {
    await this.audit.record({
      userId: user.id, action: 'terminal.open', targetType: 'container', targetId: containerId,
      serverId: server.id, result: 'ok', detail: isMockMode(this.cfg) ? `mock shell ${shell}` : `shell=${shell}`, ip,
    });
    const closeAudit = () => this.audit.record({
      userId: user.id, action: 'terminal.close', targetType: 'container', targetId: containerId,
      serverId: server.id, result: 'ok', ip,
    });

    if (server.connType === 'agent') {
      // Agent PTY 转发：容器终端先探测 shell（NO_SHELL 友好提示），宿主 shell 直接开
      let agentShell = shell;
      if (containerId) {
        const probedAgent = await this.probeShell(server, containerId, shell, user);
        if (!probedAgent) {
          ws.send(`\x1b[33m${NO_SHELL_MESSAGE}\x1b[0m\r\n`);
          ws.send(JSON.stringify({ type: 'exit', code: null, codeName: 'NO_SHELL' }));
          ws.close(1000, 'no shell');
          void closeAudit();
          return;
        }
        agentShell = probedAgent as TerminalShell;
      }
      let exited = false;
      const session = await this.agentHub!.openTerminal(user, server, {
        containerId: containerId || undefined, shell: agentShell, cols: 120, rows: 32,
      }, (text) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(text);
      }, (exit) => {
        if (exited) return;
        exited = true;
        if (ws.readyState === WebSocket.OPEN) {
          if (exit.codeName === 'NO_SHELL')
            ws.send(`\x1b[33m${NO_SHELL_MESSAGE}\x1b[0m\r\n`);
          ws.send(JSON.stringify({ type: 'exit', code: exit.code, codeName: exit.codeName }));
          ws.close(1000, 'exit');
        }
        void closeAudit();
      });
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'input') session.input(String(msg.data ?? ''));
          else if (msg.type === 'resize') session.resize(Number(msg.cols) || 120, Number(msg.rows) || 32);
        } catch { session.input(raw.toString()); }
      });
      ws.on('close', () => session.close());
      return;
    }
    if (isMockMode(this.cfg)) {
      ws.send('[mock terminal] connected (staging fake shell, echo only)\r\n$ ');
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'input') ws.send(String(msg.data ?? '').replace(/\r/g, '\r\n$ '));
        } catch { ws.send(raw.toString()); }
      });
      ws.on('close', () => void closeAudit());
      return;
    }
    // 自动探测可用 shell（不信任前端选择）：全无友好提示，不甩 OCI 报错
    const probed = await this.probeShell(server, containerId, shell);
    if (!probed) {
      ws.send(`\x1b[33m${NO_SHELL_MESSAGE}\x1b[0m\r\n`);
      ws.send(JSON.stringify({ type: 'exit', code: null, codeName: 'NO_SHELL' }));
      ws.close(1000, 'no shell');
      void closeAudit();
      return;
    }
    shell = probed as TerminalShell;
    if (server.connType !== 'ssh') {
      // docker_socket / docker_tcp_tls：Docker exec API（Tty 原始流）
      const session = await openDockerExec(server, this.cfg, containerId, 120, 32, shell);
      session.stream.on('data', (d: Buffer) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(d.toString('utf8'));
      });
      session.stream.on('close', () => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'exit', code: null }));
          ws.close(1000, 'exit');
        }
        void closeAudit();
      });
      session.stream.on('error', () => { try { ws.close(1011, 'exec error'); } catch {} });
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'input') session.stream.write(String(msg.data ?? ''));
          else if (msg.type === 'resize') void session.resize(Number(msg.cols) || 120, Number(msg.rows) || 32);
        } catch { session.stream.write(raw.toString()); }
      });
      ws.on('close', () => session.close());
      return;
    }
    const client = await sshConnect(server, this.cfg);
    const envArgs = TERMINAL_ENV.map((e) => `-e ${shellQuote(e)}`).join(' ');
    const cmdArgs = terminalCmd(shell).map((a) => shellQuote(a)).join(' ');
    const cmd = `docker exec -it ${envArgs} ${shellQuote(containerId)} ${cmdArgs}`; // shell 已白名单校验
    client.exec(cmd, { pty: { term: 'xterm-256color', cols: 120, rows: 32 } }, (err, stream) => {
      if (err) { ws.close(1011, 'exec failed'); client.end(); void closeAudit(); return; }
      stream.on('data', (d: Buffer) => { if (ws.readyState === WebSocket.OPEN) ws.send(d.toString('utf8')); });
      stream.stderr?.on('data', (d: Buffer) => { if (ws.readyState === WebSocket.OPEN) ws.send(d.toString('utf8')); });
      stream.on('close', (code: number | null) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'exit', code }));
          ws.close(1000, 'exit');
        }
        client.end();
        void closeAudit();
      });
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'input') stream.write(String(msg.data ?? ''));
          else if (msg.type === 'resize') stream.setWindow(Number(msg.rows) || 32, Number(msg.cols) || 120, 0, 0);
        } catch { stream.write(raw.toString()); }
      });
      ws.on('close', () => { try { stream.close(); } catch {} client.end(); });
    });
  }
}
