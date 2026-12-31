import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as http from 'http';
import * as https from 'https';
import { Client } from 'ssh2';
import { Server, User } from '../entities';
import { apiError, notConfigured } from '../common/errors';
import { decryptOr503, mapConnectError, requestTimeoutMs, sshConnect, sshCredentialsEnabled } from './ssh';

/**
 * Docker Engine API 传输层。四种来源，同一套 HTTP 语义：
 * - ssh：SSH 转发到远端 /var/run/docker.sock（openssh_forwardOutStreamLocal），
 *   不需要在远端开 TCP 端口；凭据 AES-GCM 解密后仅内存使用。
 * - docker_tcp_tls：https + 客户端证书三件套（解密后内存使用，永不回显）。
 * - docker_socket：本机 socket，仅 staging 可选，必须 OPS_ALLOW_LOCAL_SOCKET=true
 *   显式开启（默认关，防止把宿主机 Docker 暴露给所有登录用户）。
 * - mock：OPS_DOCKER_MOCK=true 时的内存假数据/假执行器（staging 验证用，
 *   响应带 mock:true 标记，绝不冒充真实容器）。默认关。
 */

export interface DockerResponse { status: number; body: Buffer }
export interface DockerTransport {
  kind: 'ssh' | 'tcp_tls' | 'socket' | 'mock' | 'agent';
  request(method: string, path: string, body?: unknown): Promise<DockerResponse>;
  close(): Promise<void>;
}

/**
 * Agent 反连通道（结构接口，避免与 agent-hub 循环 import）：
 * hub 逐命令校验 owner + docker_read 能力 + 只读白名单后下发 docker.request。
 */
export interface AgentDockerChannel {
  dockerRequest(user: User, server: Server, method: string, path: string): Promise<DockerResponse>;
}

class AgentTransport implements DockerTransport {
  kind = 'agent' as const;
  constructor(private user: User, private server: Server, private channel: AgentDockerChannel) {}
  async request(method: string, path: string) {
    return this.channel.dockerRequest(this.user, this.server, method, path);
  }
  async close() {}
}

function httpRequest(
  opts: http.RequestOptions & { ca?: string; cert?: string; key?: string },
  useTls: boolean, method: string, path: string, body: unknown, timeoutMs: number,
): Promise<DockerResponse> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    let req: http.ClientRequest;
    try {
      req = (useTls ? https.request : http.request)({
      ...opts, method, path,
      headers: {
        Accept: 'application/json',
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
      },
      }, (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (c: Buffer) => { total += c.length; if (total <= 8 * 1024 * 1024) chunks.push(c); });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
        res.on('error', (e) => reject(mapConnectError(e, 'Docker')));
      });
    } catch (e) {
      // 证书 PEM 不合法时 https.request 同步抛错，映射为友好错误而非 500
      return reject(mapConnectError(e, 'Docker'));
    }
    // 手动超时：SSH 转发的 ssh2 stream 不是 net.Socket，没有 setTimeout，
    // 用 req.setTimeout 会在 tickOnSocket 里抛 TypeError 直接崩进程（2026-12-24 实测）
    const timer = setTimeout(() => req.destroy(new Error('request timeout')), timeoutMs);
    req.on('response', () => clearTimeout(timer));
    req.on('error', (e) => { clearTimeout(timer); reject(mapConnectError(e, 'Docker')); });
    if (payload) req.write(payload);
    req.end();
  });
}

/**
 * Docker TCP 端点解析（混合连接）：docker_host 非空优先（允许 tcp://host:port
 * 旧写法，现网 dockerTcpTarget 同口径），否则回落 host/port（纯 tcp 型）。
 */
export function dockerTcpEndpoint(server: Server): { host: string; port: number } {
  let host = server.host, port = server.dockerPort || 2376;
  if (server.dockerHost) {
    host = server.dockerHost;
    try {
      const u = new URL(server.dockerHost.replace(/^tcp:/, 'https:'));
      if (u.hostname) { host = u.hostname; if (u.port) port = parseInt(u.port, 10); }
    } catch { /* 裸 host 名/IP，原样用 */ }
  } else if (server.connType === 'docker_tcp_tls') {
    port = server.port || 2376;
  }
  return { host, port };
}
/** 是否走 Docker TCP+TLS：纯 tcp 型，或 ssh 混合型（带 docker_host）。 */
export const usesDockerTcp = (server: Server) =>
  server.connType === 'docker_tcp_tls' || (server.connType === 'ssh' && !!server.dockerHost);
export const dockerEnabled = (server: Server) => server.enableDocker == null || !!server.enableDocker;
export const monitorEnabled = (server: Server) => server.enableMonitor == null || !!server.enableMonitor;

class TcpTlsTransport implements DockerTransport {
  kind = 'tcp_tls' as const;
  constructor(private server: Server, private cfg: ConfigService) {}
  async request(method: string, path: string, body?: unknown) {
    const ca = decryptOr503(this.server.dockerTlsCaEnc, this.cfg);
    const cert = decryptOr503(this.server.dockerTlsCertEnc, this.cfg);
    const key = decryptOr503(this.server.dockerTlsKeyEnc, this.cfg);
    if (!ca || !cert || !key) throw notConfigured('DOCKER_NOT_CONFIGURED', '该服务器未配置 Docker TLS 证书');
    const { host, port } = dockerTcpEndpoint(this.server);
    return httpRequest(
      { host, port, ca, cert, key, rejectUnauthorized: true, servername: host } as any,
      true, method, path, body, requestTimeoutMs(this.cfg));
  }
  async close() {}
}

class SocketTransport implements DockerTransport {
  kind = 'socket' as const;
  constructor(private socketPath: string, private cfg: ConfigService) {}
  async request(method: string, path: string, body?: unknown) {
    return httpRequest({ socketPath: this.socketPath }, false, method, path, body, requestTimeoutMs(this.cfg));
  }
  async close() {}
}

class SshTransport implements DockerTransport {
  kind = 'ssh' as const;
  private clientPromise: Promise<Client> | null = null;
  constructor(private server: Server, private cfg: ConfigService) {}
  private client(): Promise<Client> {
    if (!this.clientPromise) this.clientPromise = sshConnect(this.server, this.cfg);
    return this.clientPromise;
  }
  async request(method: string, path: string, body?: unknown) {
    const client = await this.client();
    const stream: any = await new Promise((resolve, reject) => {
      client.openssh_forwardOutStreamLocal('/var/run/docker.sock', (err, s) => {
        if (err) reject(apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_SOCKET_FORWARD_FAILED',
          '无法经 SSH 转发远端 Docker socket（远端 sshd 需 AllowStreamLocalForwarding，当前用户需有 docker.sock 权限）'));
        else resolve(s);
      });
    });
    // ssh2 stream 补齐 Node http 可能调用的 socket 方法（缺了会崩进程）
    for (const m of ['setTimeout', 'setNoDelay', 'setKeepAlive', 'ref', 'unref'])
      if (typeof stream[m] !== 'function') stream[m] = () => stream;
    return httpRequest({ createConnection: () => stream } as any, false, method, path, body, requestTimeoutMs(this.cfg));
  }
  async close() {
    if (this.clientPromise) { try { (await this.clientPromise).end(); } catch {} this.clientPromise = null; }
  }
}

/** staging 假执行器：内存状态，启停重启真的改状态（仅本进程），数据全部带 mock- 前缀。 */
export class MockDockerState {
  containers = [
    {
      Id: 'mockc001demo', Names: ['/mock-demo-web'], Image: 'nginx:alpine', ImageID: 'sha256:mockimg1',
      State: 'running', Status: 'Up 2 hours', Created: 1735000000,
      Ports: [{ PrivatePort: 80, PublicPort: 18080, Type: 'tcp', IP: '0.0.0.0' }],
      Labels: {
        'com.docker.compose.project': 'demo', 'com.docker.compose.service': 'web',
        'com.docker.compose.project.working_dir': '/opt/stacks/demo',
        'com.docker.compose.project.config_files': '/opt/stacks/demo/compose.yml',
      },
      Mounts: [{ Type: 'volume', Name: 'demo_data', Destination: '/data' }],
    },
    {
      Id: 'mockc002db', Names: ['/mock-demo-db'], Image: 'mysql:5.7', ImageID: 'sha256:mockimg2',
      State: 'running', Status: 'Up 2 hours', Created: 1735000100, Ports: [],
      Labels: {
        'com.docker.compose.project': 'demo', 'com.docker.compose.service': 'db',
        'com.docker.compose.project.working_dir': '/opt/stacks/demo',
        'com.docker.compose.project.config_files': '/opt/stacks/demo/compose.yml',
      },
      Mounts: [],
    },
    {
      Id: 'mockc003solo', Names: ['/mock-solo'], Image: 'redis:7-alpine', ImageID: 'sha256:mockimg3',
      State: 'exited', Status: 'Exited (0) 3 days ago', Created: 1734900000, Ports: [], Labels: {}, Mounts: [],
    },
  ];
  images = [
    { Id: 'sha256:mockimg1', RepoTags: ['nginx:alpine'], Size: 42000000, Created: 1734800000, Labels: {} },
    { Id: 'sha256:mockimg2', RepoTags: ['mysql:5.7'], Size: 450000000, Created: 1734700000, Labels: {} },
    { Id: 'sha256:mockdangling', RepoTags: null, Size: 12000000, Created: 1734600000, Labels: {} },
  ];
  volumes = [{ Name: 'demo_data', Driver: 'local', Mountpoint: '/var/lib/docker/volumes/demo_data/_data', Scope: 'local', CreatedAt: '2026-12-20T00:00:00Z', Labels: {} }];
  networks = [
    { Id: 'mocknet1', Name: 'bridge', Driver: 'bridge', Scope: 'local', Internal: false, Attachable: false, IPAM: { Config: [{ Subnet: '172.17.0.0/16', Gateway: '172.17.0.1' }] }, Containers: {} },
    { Id: 'mocknet2', Name: 'demo_default', Driver: 'bridge', Scope: 'local', Internal: false, Attachable: true, IPAM: { Config: [{ Subnet: '172.20.0.0/16', Gateway: '172.20.0.1' }] }, Containers: { mockc001demo: {}, mockc002db: {} } },
  ];
}
export const mockDockerState = new MockDockerState();

class MockTransport implements DockerTransport {
  kind = 'mock' as const;
  constructor(private state: MockDockerState = mockDockerState) {}
  async close() {}
  async request(method: string, path: string): Promise<DockerResponse> {
    const json = (status: number, v: unknown): DockerResponse => ({ status, body: Buffer.from(JSON.stringify(v)) });
    const [pathname] = path.split('?');
    if (method === 'GET' && pathname === '/containers/json') return json(200, this.state.containers);
    if (method === 'GET' && pathname === '/images/json') return json(200, this.state.images);
    if (method === 'GET' && pathname === '/volumes') return json(200, { Volumes: this.state.volumes });
    if (method === 'GET' && pathname === '/networks') return json(200, this.state.networks);
    if (method === 'GET' && pathname === '/version') return json(200, { Version: 'mock', ApiVersion: '1.45', Os: 'linux', Arch: 'amd64' });
    if (method === 'GET' && pathname === '/info')
      return json(200, { Containers: this.state.containers.length, ContainersRunning: this.state.containers.filter((c) => c.State === 'running').length, Images: this.state.images.length, NCPU: 4, MemTotal: 8 * 1024 ** 3, Name: 'mock-host' });
    const m = pathname.match(/^\/containers\/([^/]+)\/(json|logs|start|stop|restart)$/);
    if (m) {
      const c = this.state.containers.find((x) => x.Id === m[1] || x.Names[0] === `/${m[1]}`);
      if (!c) return json(404, { message: 'No such container' });
      if (m[2] === 'json') return json(200, {
        Id: c.Id, Name: c.Names[0], Image: c.ImageID, Created: new Date(c.Created * 1000).toISOString(),
        RestartCount: 0, Platform: 'linux',
        State: { Status: c.State, Running: c.State === 'running', StartedAt: '2026-12-24T00:00:00Z', FinishedAt: '0001-01-01T00:00:00Z', ExitCode: 0, Health: { Status: 'healthy' } },
        Config: { Hostname: 'mock', User: '', WorkingDir: '/', Cmd: ['nginx'], Entrypoint: null, Labels: c.Labels, Env: ['MOCK_SECRET=should-never-leak'] },
        HostConfig: { RestartPolicy: { Name: 'unless-stopped' }, NetworkMode: 'bridge', Privileged: false, ReadonlyRootfs: false },
        Mounts: c.Mounts, NetworkSettings: { Networks: { bridge: { IPAddress: '172.17.0.2' } }, Ports: {} },
      });
      if (m[2] === 'logs') return { status: 200, body: Buffer.from('2026-12-24T00:00:00.000000000Z mock log line 1\n2026-12-24T00:00:01.000000000Z mock log line 2\n') };
      if (method === 'POST' && m[2] === 'start') { c.State = 'running'; c.Status = 'Up just now (mock)'; return { status: 204, body: Buffer.alloc(0) }; }
      if (method === 'POST' && m[2] === 'stop') { c.State = 'exited'; c.Status = 'Exited (0) just now (mock)'; return { status: 204, body: Buffer.alloc(0) }; }
      if (method === 'POST' && m[2] === 'restart') { c.State = 'running'; c.Status = 'Up just now (mock restart)'; return { status: 204, body: Buffer.alloc(0) }; }
    }
    return json(404, { message: 'mock: not found' });
  }
}

export const isMockMode = (cfg: ConfigService) => cfg.get<string>('OPS_DOCKER_MOCK') === 'true';
export const isWriteEnabled = (cfg: ConfigService) => cfg.get<string>('OPS_WRITE_ENABLED') === 'true' || isMockMode(cfg);

/** 按服务器配置建传输层；配置不全明确 503，不降级、不假装。mock 模式优先（staging 验证），agent 型除外（走真实反连通道，不拿假数据冒充）。 */
export function createDockerTransport(
  server: Server, cfg: ConfigService, mockState?: MockDockerState,
  opts?: { user?: User; agentChannel?: AgentDockerChannel },
): DockerTransport {
  // enable_docker=0 的服务器（现网迁入）服务端强制关闭，mock 也不例外
  if (!dockerEnabled(server))
    throw apiError(HttpStatus.FORBIDDEN, 'DOCKER_DISABLED', '该服务器已关闭 Docker 功能（enable_docker=0）');
  if (server.connType === 'agent') {
    if (!opts?.user || !opts?.agentChannel)
      throw notConfigured('AGENT_NOT_CONFIGURED', 'Agent 型服务器经反连通道访问 Docker（需登录用户上下文）');
    return new AgentTransport(opts.user, server, opts.agentChannel);
  }
  if (isMockMode(cfg)) return new MockTransport(mockState);
  // 混合型 ssh+docker_host：Docker 走 TCP+TLS，SSH 只管监控/终端/Compose
  if (usesDockerTcp(server)) {
    if (!sshCredentialsEnabled(cfg))
      throw notConfigured('SSH_MANUAL_CREDENTIAL_REQUIRED', '当前部署不保存 Docker TLS 私钥：请改用 Agent 反连');
    if (!(server.dockerTlsCaEnc && server.dockerTlsCertEnc && server.dockerTlsKeyEnc))
      throw notConfigured('DOCKER_NOT_CONFIGURED', '该服务器未配置 Docker TLS 证书');
    return new TcpTlsTransport(server, cfg);
  }
  switch (server.connType) {
    case 'docker_socket': {
      if (cfg.get<string>('OPS_ALLOW_LOCAL_SOCKET') !== 'true')
        throw notConfigured('DOCKER_SOCKET_DISABLED', '本机 Docker socket 未开启（仅 staging 可用 OPS_ALLOW_LOCAL_SOCKET=true 开启）');
      return new SocketTransport(cfg.get<string>('OPS_DOCKER_SOCKET', '/var/run/docker.sock'), cfg);
    }
    case 'ssh':
    default:
      if (!server.sshUser) throw notConfigured('DOCKER_NOT_CONFIGURED', '该服务器未配置 SSH 用户');
      if (!sshCredentialsEnabled(cfg))
        throw notConfigured('SSH_MANUAL_CREDENTIAL_REQUIRED', '当前部署不保存 SSH 凭据、不自动登录：Docker/监控请改用 Agent 反连，SSH 仅支持每次手工输入密码测试连接');
      if (!server.secretEncrypted && server.authType !== 'none')
        throw notConfigured('DOCKER_NOT_CONFIGURED', '该服务器未配置 SSH 凭据');
      return new SshTransport(server, cfg);
  }
}
