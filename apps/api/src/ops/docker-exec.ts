import * as http from 'http';
import * as https from 'https';
import type { Socket } from 'net';
import { ConfigService } from '@nestjs/config';
import { Server } from '../entities';
import { apiError, notConfigured } from '../common/errors';
import { HttpStatus } from '@nestjs/common';
import { decryptOr503, requestTimeoutMs } from './ssh';
import { dockerEnabled, dockerTcpEndpoint, usesDockerTcp } from './docker-transport';

/**
 * Docker exec 终端（docker_socket / docker_tcp_tls）：
 * POST /containers/:id/exec 建 exec（Tty:true，原始字节流无多路复用帧），
 * POST /exec/:id/start 带 Connection: Upgrade 劫持连接双向透传；
 * resize 走 POST /exec/:id/resize。SSH 类型仍走 ssh2 PTY（terminal.service）。
 * 门控（terminal 功能开关 + OPS_TERMINAL_ENABLED + 写操作开启）在 service 层，
 * 本机 socket 额外要求 OPS_ALLOW_LOCAL_SOCKET=true（与只读传输层同一开关）。
 */
export interface ExecSession {
  stream: Socket;
  resize(cols: number, rows: number): Promise<void>;
  close(): void;
}

type ConnOpts = http.RequestOptions & { ca?: string; cert?: string; key?: string };

function connOpts(server: Server, cfg: ConfigService): { opts: ConnOpts; tls: boolean } {
  if (!dockerEnabled(server))
    throw apiError(HttpStatus.FORBIDDEN, 'DOCKER_DISABLED', '该服务器已关闭 Docker 功能（enable_docker=0）');
  if (server.connType === 'docker_socket') {
    if (cfg.get<string>('OPS_ALLOW_LOCAL_SOCKET') !== 'true')
      throw notConfigured('DOCKER_SOCKET_DISABLED', '本机 Docker socket 未开启（仅 staging 可用 OPS_ALLOW_LOCAL_SOCKET=true 开启）');
    return { opts: { socketPath: cfg.get<string>('OPS_DOCKER_SOCKET', '/var/run/docker.sock') }, tls: false };
  }
  if (usesDockerTcp(server)) { // 纯 tcp 型或 ssh 混合型
    const ca = decryptOr503(server.dockerTlsCaEnc, cfg);
    const cert = decryptOr503(server.dockerTlsCertEnc, cfg);
    const key = decryptOr503(server.dockerTlsKeyEnc, cfg);
    if (!ca || !cert || !key) throw notConfigured('DOCKER_NOT_CONFIGURED', '该服务器未配置 Docker TLS 证书');
    const { host, port } = dockerTcpEndpoint(server);
    return {
      opts: { host, port, ca, cert, key, rejectUnauthorized: true, servername: host } as ConnOpts,
      tls: true,
    };
  }
  throw apiError(HttpStatus.SERVICE_UNAVAILABLE, 'TERMINAL_UNSUPPORTED', '该连接类型不支持 exec 终端');
}

function jsonRequest(opts: ConnOpts, tls: boolean, method: string, path: string, body: unknown, timeoutMs: number): Promise<any> {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(body ?? {}));
    const req = (tls ? https.request : http.request)({
      ...opts, method, path,
      headers: { 'Content-Type': 'application/json', 'Content-Length': payload.length },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if ((res.statusCode ?? 0) >= 400)
          return reject(apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_EXEC_FAILED',
            `Docker exec 请求失败（HTTP ${res.statusCode}）：${text.slice(0, 200)}`));
        try { resolve(text ? JSON.parse(text) : {}); } catch { resolve({}); }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('exec request timeout')));
    req.on('error', (e) => reject(apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_EXEC_FAILED', `Docker exec 连接失败：${e.message}`)));
    req.write(payload);
    req.end();
  });
}

/**
 * 非 TTY 一次性 exec（shell 探测用）：建 exec → start 劫持收集输出 →
 * GET /exec/:id/json 取 ExitCode。shell 不存在时 Docker 返回 126/OCI 错误文本，
 * 调用方只看 exitCode，不把 OCI 报错甩给用户。
 */
export async function runDockerExecOnce(
  server: Server, cfg: ConfigService, containerId: string, cmd: string[],
): Promise<{ exitCode: number | null; output: string }> {
  const { opts, tls } = connOpts(server, cfg);
  const timeoutMs = Math.min(requestTimeoutMs(cfg), 15000);
  const created = await jsonRequest(opts, tls, 'POST',
    `/containers/${encodeURIComponent(containerId)}/exec`, {
      AttachStdin: false, AttachStdout: true, AttachStderr: true, Tty: false, Cmd: cmd,
    }, timeoutMs);
  const execId = created?.Id as string | undefined;
  if (!execId) throw apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_EXEC_FAILED', 'Docker 未返回 exec id');
  const output = await new Promise<string>((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify({ Detach: false, Tty: false }));
    const req = (tls ? https.request : http.request)({
      ...opts, method: 'POST', path: `/exec/${encodeURIComponent(execId)}/start`,
      headers: {
        'Content-Type': 'application/json', 'Content-Length': payload.length,
        Connection: 'Upgrade', Upgrade: 'tcp',
      },
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('exec once timeout')));
    req.on('upgrade', (_res, socket: Socket, head: Buffer) => {
      const chunks: Buffer[] = head?.length ? [head] : [];
      socket.on('data', (d: Buffer) => chunks.push(d));
      socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      socket.on('error', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('response', (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', (e) => reject(apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_EXEC_FAILED', `Docker exec 连接失败：${e.message}`)));
    req.write(payload);
    req.end();
  });
  const info = await jsonRequest(opts, tls, 'GET',
    `/exec/${encodeURIComponent(execId)}/json`, {}, timeoutMs).catch(() => ({}));
  return { exitCode: typeof info?.ExitCode === 'number' ? info.ExitCode : null, output: output.slice(-500) };
}

/** 依次探测容器可用 shell（bash→sh→ash→zsh），全无返回 null（scratch 镜像）。 */
export async function probeDockerShell(
  server: Server, cfg: ConfigService, containerId: string, candidates: readonly string[],
): Promise<string | null> {
  for (const shell of candidates) {
    try {
      const { exitCode } = await runDockerExecOnce(server, cfg, containerId, [shell, '-c', 'exit 0']);
      if (exitCode === 0) return shell;
    } catch { /* 该 shell 探测失败，试下一个 */ }
  }
  return null;
}

/**
 * 彩色终端启动命令：容器里 bash/sh 默认 PS1 无色、ls 无别名，看起来全灰。
 * 写一份临时 rc（彩色提示符 + ls/grep 彩色别名）再 exec 交互 shell；
 * bash 用 --rcfile，sh/ash 用 ENV，zsh 靠 PS1 环境变量。shell 已白名单校验。
 */
export function terminalCmd(shell: string): string[] {
  const rc = [
    `PS1='\\[\\033[01;32m\\]\\u@\\h\\[\\033[00m\\]:\\[\\033[01;34m\\]\\w\\[\\033[00m\\]\\$ '`,
    `alias ls='ls --color=auto'`, `alias grep='grep --color=auto'`, `alias ll='ls -alF --color=auto'`,
  ].join('\n');
  const write = `printf '%s\\n' ${rc.split('\n').map((l) => `'${l.replace(/'/g, `'\\''`)}'`).join(' ')} > /tmp/.hn-termrc 2>/dev/null; `;
  if (shell === 'bash') return ['bash', '-c', `${write}exec bash --rcfile /tmp/.hn-termrc -i`];
  if (shell === 'zsh') return ['zsh', '-i'];
  return [shell, '-c', `${write}ENV=/tmp/.hn-termrc exec ${shell} -i`];
}
export const TERMINAL_ENV = [
  'TERM=xterm-256color', 'COLORTERM=truecolor', 'LANG=C.UTF-8',
  'LS_COLORS=di=01;34:ln=01;36:ex=01;32:*.tar=01;31:*.gz=01;31:*.zip=01;31',
  'GREP_COLORS=ms=01;31:mc=01;31:sl=:cx=:fn=35:ln=32:bn=32:se=36',
  'PS1=\\[\\033[01;32m\\]\\u@\\h\\[\\033[00m\\]:\\[\\033[01;34m\\]\\w\\[\\033[00m\\]\\$ ',
];

export async function openDockerExec(
  server: Server, cfg: ConfigService, containerId: string, cols = 120, rows = 32, shell = 'sh',
): Promise<ExecSession> {
  const { opts, tls } = connOpts(server, cfg);
  const timeoutMs = requestTimeoutMs(cfg);
  const created = await jsonRequest(opts, tls, 'POST',
    `/containers/${encodeURIComponent(containerId)}/exec`, {
      AttachStdin: true, AttachStdout: true, AttachStderr: true, Tty: true,
      // 交互式 PTY：Tty 分配伪终端（Tab 补全/方向键/Ctrl+C 靠它），TERM+rc 给足彩色
      Cmd: terminalCmd(shell), Env: TERMINAL_ENV, // shell 由 terminal.service 白名单校验
    }, timeoutMs);
  const execId = created?.Id as string | undefined;
  if (!execId) throw apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_EXEC_FAILED', 'Docker 未返回 exec id');

  const stream = await new Promise<Socket>((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify({ Detach: false, Tty: true, ConsoleSize: [rows, cols] }));
    const req = (tls ? https.request : http.request)({
      ...opts, method: 'POST', path: `/exec/${encodeURIComponent(execId)}/start`,
      headers: {
        'Content-Type': 'application/json', 'Content-Length': payload.length,
        Connection: 'Upgrade', Upgrade: 'tcp',
      },
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('exec start timeout')));
    req.on('upgrade', (_res, socket: Socket, head: Buffer) => {
      socket.setTimeout(0);
      if (head?.length) socket.unshift(head);
      resolve(socket);
    });
    req.on('response', (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => reject(apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_EXEC_FAILED',
        `Docker exec 启动失败（HTTP ${res.statusCode}）：${Buffer.concat(chunks).toString('utf8').slice(0, 200)}`)));
    });
    req.on('error', (e) => reject(apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_EXEC_FAILED', `Docker exec 连接失败：${e.message}`)));
    req.write(payload);
    req.end();
  });

  return {
    stream,
    async resize(c: number, r: number) {
      await jsonRequest(opts, tls, 'POST',
        `/exec/${encodeURIComponent(execId)}/resize?h=${Math.max(1, r | 0)}&w=${Math.max(1, c | 0)}`,
        {}, timeoutMs).catch(() => undefined);
    },
    close() { try { stream.destroy(); } catch {} },
  };
}
