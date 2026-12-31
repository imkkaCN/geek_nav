import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import { Server, User } from '../entities';
import { MasterKeyError, encryptSecret, sha256Hex } from '../common/crypto';
import { notConfigured } from '../common/errors';
import { directBaseUrl, lanAgentUrl, publicAgentUrl } from '../common/agent-url';
import { CreateServerDto, ReorderServersEntry, TestServerDto, UpdateServerDto } from './dto';
import { createDockerTransport, usesDockerTcp } from '../ops/docker-transport';
import { sshCredentialsEnabled, sshExec } from '../ops/ssh';

/** 显式 select 含 select:false 的凭据列，仅为算 has* 布尔；序列化时剥离，永不回传明文/密文。 */
const SELECT = {
  id: true, ownerId: true, name: true, host: true, port: true, connType: true,
  sshUser: true, sshPort: true, authType: true, status: true, lastSeenAt: true, createdAt: true, updatedAt: true,
  secretEncrypted: true, dockerTlsCaEnc: true, dockerTlsCertEnc: true, dockerTlsKeyEnc: true, agentTokenHash: true,
  composeDirs: true, sshHostKey: true, dockerHost: true, dockerPort: true,
  enableDocker: true, enableMonitor: true, sortOrder: true, tags: true,
  agentDockerRead: true, agentDockerWrite: true, agentTerminal: true, agentVersion: true, agentHostname: true, agentOs: true,
  agentArch: true, agentDockerAvailable: true, agentConnectedAt: true,
} as const;

export function publicServer(s: Server) {
  return {
    id: s.id, name: s.name, host: s.host, port: s.port, connType: s.connType,
    sshUser: s.sshUser, sshPort: s.sshPort ?? 22, authType: s.authType, status: s.status, lastSeenAt: s.lastSeenAt,
    hasSecret: !!s.secretEncrypted,
    hasDockerTls: !!(s.dockerTlsCaEnc && s.dockerTlsCertEnc && s.dockerTlsKeyEnc),
    hasTls: !!(s.dockerTlsCaEnc && s.dockerTlsCertEnc && s.dockerTlsKeyEnc),
    hasAgentToken: !!s.agentTokenHash, composeDirs: s.composeDirs ?? null, sshHostKey: s.sshHostKey ?? null,
    dockerHost: s.dockerHost ?? null, dockerPort: s.dockerPort ?? 2376,
    // 混合型：ssh + dockerHost 同时存在（Docker TCP+TLS / 监控终端 SSH）
    hybrid: s.connType === 'ssh' && !!s.dockerHost,
    enableDocker: s.enableDocker == null ? true : !!s.enableDocker,
    enableMonitor: s.enableMonitor == null ? true : !!s.enableMonitor,
    // Agent 能力分级 + hello 自述（在线状态由 monitor/docker meta 的 agentOnline 补）
    agentDockerRead: !!(s as any).agentDockerRead,
    agentDockerWrite: !!(s as any).agentDockerWrite,
    agentTerminal: !!(s as any).agentTerminal,
    agentVersion: (s as any).agentVersion ?? null,
    agentHostname: (s as any).agentHostname ?? null,
    agentOs: (s as any).agentOs ?? null,
    agentArch: (s as any).agentArch ?? null,
    agentDockerAvailable: !!(s as any).agentDockerAvailable,
    agentConnectedAt: (s as any).agentConnectedAt ?? null,
    sortOrder: s.sortOrder ?? 0, tags: s.tags ?? null,
    createdAt: s.createdAt, updatedAt: s.updatedAt,
  };
}

/**
 * 服务器是私有资产：仅 owner 本人可见可改，管理员无特权；
 * 他人服务器与不存在统一 404。凭据 AES-256-GCM 加密存储，
 * MASTER_KEY 未配置时带凭据的写请求明确 503，绝不明文落库。
 */
@Injectable()
export class ServersService {
  /** Agent Hub 注册的吊销回调（token 轮换/删服务器即断开在线 agent，避免模块循环依赖）。 */
  onAgentTokenRotated?: (serverId: number) => void;
  onServerRemoved?: (serverId: number) => void;

  constructor(@InjectRepository(Server) private servers: Repository<Server>, private cfg: ConfigService) {}

  /** Agent 公网直连地址（安装命令用）：AGENT_PUBLIC_URL，绝不用面板 CDN 域名，绝不填内网 IP。 */
  agentPublicUrl(): string | null {
    return publicAgentUrl(this.cfg.get<string>('AGENT_PUBLIC_URL'));
  }
  /** Agent 内网直连地址：AGENT_LAN_URL / GEEKNAV_DIRECT_BASE_URL，仅管理员可见。 */
  agentLanUrl(user: User): string | null {
    if (user.role !== 'admin') return null;
    return lanAgentUrl(this.cfg.get<string>('AGENT_LAN_URL'), this.cfg.get<string>('GEEKNAV_DIRECT_BASE_URL'));
  }
  /** 已登录用户生成 AI/Skill 命令用的直连基址。仅部署方显式配置
   *  GEEKNAV_DIRECT_BASE_URL（如飞牛包自动注入 NAS_IP:向导端口）时下发；
   *  未配置返回 null，前端继续用当前域名，绝不猜内网地址。 */
  directBaseUrl(): string | null {
    return directBaseUrl(this.cfg.get<string>('GEEKNAV_DIRECT_BASE_URL'));
  }
  agentInstallBaseUrl(user?: User): string | null {
    const lan = user ? this.agentLanUrl(user) : null;
    if (lan) return lan.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:');
    const u = this.agentPublicUrl();
    return u ? u.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:') : null;
  }

  private encrypt(plain: string): string {
    try {
      return encryptSecret(plain, this.cfg.get<string>('MASTER_KEY'));
    } catch (e) {
      if (e instanceof MasterKeyError) throw notConfigured(e.code, e.message);
      throw e;
    }
  }
  /** composeDirs 只允许绝对路径字符集（字母数字 / . _ -），杜绝 shell 元字符进扫描命令。 */
  private cleanComposeDirs(raw?: string | null): string | null {
    if (raw == null || raw.trim() === '') return null;
    const dirs = raw.split(/[,\n]/).map((d) => d.trim()).filter(Boolean);
    if (dirs.length > 10) throw new BadRequestException('composeDirs 最多 10 个目录');
    for (const d of dirs)
      if (!/^\/[A-Za-z0-9._\/-]+$/.test(d) || d.includes('..'))
        throw new BadRequestException(`composeDirs 含非法路径：${d.slice(0, 64)}`);
    return dirs.join(',');
  }
  /**
   * Agent 型 enableDocker 由能力开关派生（双向）：任一 Docker 能力开才进 Docker 页，
   * 只勾监控（能力全关）=> enableDocker=0，不出现在 Docker 中。
   * 旧逻辑只强制开不关，且表单底部「管理 Docker」默认勾选，导致只监控也进 Docker 页。
   */
  private syncAgentFlags(row: Partial<Server>) {
    if (row.connType === 'agent')
      row.enableDocker = !!((row as any).agentDockerRead || (row as any).agentDockerWrite || (row as any).agentTerminal);
    if (row.connType === 'agent' && row.enableMonitor == null) row.enableMonitor = true;
  }
  /** 飞牛模式（SSH_CREDENTIALS_ENABLED=false）：拒绝保存 SSH 密码/私钥，API 层拦截。 */
  private assertSshCredentialAllowed(dto: { secret?: string; authType?: string; dockerTlsCa?: string; dockerTlsCert?: string; dockerTlsKey?: string }) {
    if (sshCredentialsEnabled(this.cfg)) return;
    if (dto.secret || dto.authType === 'key' || dto.dockerTlsCa || dto.dockerTlsCert || dto.dockerTlsKey)
      throw new BadRequestException('当前部署不保存 SSH 密码/私钥与 Docker TLS 私钥、不支持私钥登录：SSH 密码请在测试连接时每次手工输入（不落库），长期连接请用 Agent 反连');
  }
  private pub(s: Server) {
    const v = publicServer(s);
    if (!sshCredentialsEnabled(this.cfg)) { v.hasSecret = false; v.hasDockerTls = false; v.hasTls = false; } // 已存凭据在该模式下不可用
    return v;
  }
  private applySecrets(row: Partial<Server>, dto: CreateServerDto | UpdateServerDto) {
    // 密码粘贴常带尾随空格/换行（Altare 案例）：密码型去首尾空白，私钥原样
    if (dto.secret) row.secretEncrypted = this.encrypt(dto.authType === 'key' ? dto.secret : dto.secret.trim());
    if (dto.dockerTlsCa) row.dockerTlsCaEnc = this.encrypt(dto.dockerTlsCa);
    if (dto.dockerTlsCert) row.dockerTlsCertEnc = this.encrypt(dto.dockerTlsCert);
    if (dto.dockerTlsKey) row.dockerTlsKeyEnc = this.encrypt(dto.dockerTlsKey);
  }

  async list(user: User) {
    const rows = await this.servers.find({ where: { ownerId: user.id }, order: { sortOrder: 'ASC', id: 'ASC' }, select: SELECT });
    return { servers: rows.map((r) => this.pub(r)) };
  }

  /** 内部用：取本人服务器（含密文字段），ops 模块判断配置状态；对外响应必须经 publicServer。 */
  async getOwned(user: User, id: number): Promise<Server> {
    const row = await this.servers.findOne({ where: { id, ownerId: user.id }, select: SELECT });
    if (!row) throw new NotFoundException('服务器不存在');
    return row;
  }
  async get(user: User, id: number) { return this.pub(await this.getOwned(user, id)); }

  /** 个人中心拖拽排序：仅本人服务器，整批校验后逐个写 sort_order。 */
  async reorder(user: User, entries: ReorderServersEntry[]) {
    const ids = entries.map((e) => e.id);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('排序条目重复');
    for (const e of entries) await this.getOwned(user, e.id);
    for (const e of entries) await this.servers.update({ id: e.id, ownerId: user.id }, { sortOrder: e.sort });
    return { ok: true };
  }

  async create(user: User, dto: CreateServerDto) {
    this.assertSshCredentialAllowed(dto);
    if ((dto.connType as string) === 'docker_socket' || (dto.connType as string) === 'docker_tcp_tls')
      throw new BadRequestException('新建服务器只支持 Agent 反连或 SSH');
    // API 默认保持 ssh（兼容存量调用方）；添加服务器 UI 默认选 agent 并显式传 connType
    const connType = dto.connType ?? 'ssh';
    const host = dto.host?.trim() ?? '';
    if (connType !== 'agent' && !host)
      throw new BadRequestException('主机地址不能为空（Agent 反连型可空）');
    const appendSort = dto.sortOrder ?? ((await this.servers.maximum('sortOrder', { ownerId: user.id })) ?? -10) + 10;
    const row: Partial<Server> = {
      ownerId: user.id, name: dto.name.trim(), host,
      port: dto.port ?? (connType === 'docker_tcp_tls' ? 2376 : connType === 'agent' ? 0 : 22),
      connType, sshUser: dto.sshUser ?? null, sshPort: dto.sshPort ?? 22,
      authType: dto.authType ?? 'password', status: 'unknown',
      composeDirs: this.cleanComposeDirs(dto.composeDirs), sshHostKey: dto.sshHostKey?.trim() || null,
      dockerHost: dto.dockerHost?.trim() || null, dockerPort: dto.dockerPort ?? 2376,
      enableDocker: dto.enableDocker ?? (connType === 'agent' ? false : true), enableMonitor: dto.enableMonitor ?? true,
      // 能力分级：默认只监控，只读/写/终端三个独立开关默认关
      agentDockerRead: dto.agentDockerRead ?? false,
      agentDockerWrite: (dto as any).agentDockerWrite ?? false,
      agentTerminal: (dto as any).agentTerminal ?? false,
      sortOrder: appendSort, tags: dto.tags?.trim() || null,
    } as Partial<Server>;
    this.syncAgentFlags(row);
    this.applySecrets(row, dto);
    return this.pub(await this.servers.save(this.servers.create(row)));
  }

  async update(user: User, id: number, dto: UpdateServerDto) {
    this.assertSshCredentialAllowed(dto);
    const row = await this.getOwned(user, id);
    // 存量本机 socket 只读兼容：可原样保存/改名，也可切走；不能从其它类型切入
    if ((dto.connType === 'docker_socket' || dto.connType === 'docker_tcp_tls') && dto.connType !== row.connType)
      throw new BadRequestException('不能切换为该方式：只支持 Agent 反连或 SSH（存量记录可原样保存）');
    const nextConnType = dto.connType ?? row.connType;
    const nextHost = dto.host !== undefined ? dto.host.trim() : row.host;
    if (nextConnType !== 'agent' && nextConnType !== 'docker_socket' && !nextHost)
      throw new BadRequestException('主机地址不能为空（Agent 反连型可空）');
    if (dto.name !== undefined) row.name = dto.name.trim();
    if (dto.host !== undefined) row.host = dto.host.trim();
    if (dto.port !== undefined) row.port = dto.port;
    if (dto.connType !== undefined) row.connType = dto.connType;
    if (dto.sshUser !== undefined) row.sshUser = dto.sshUser || null;
    if (dto.sshPort !== undefined) row.sshPort = dto.sshPort;
    if (dto.authType !== undefined) row.authType = dto.authType;
    if (dto.composeDirs !== undefined) row.composeDirs = this.cleanComposeDirs(dto.composeDirs);
    if (dto.sshHostKey !== undefined) row.sshHostKey = dto.sshHostKey.trim() || null;
    if (dto.dockerHost !== undefined) row.dockerHost = dto.dockerHost.trim() || null;
    if (dto.dockerPort !== undefined) row.dockerPort = dto.dockerPort;
    if (dto.enableDocker !== undefined) row.enableDocker = dto.enableDocker;
    if (dto.enableMonitor !== undefined) row.enableMonitor = dto.enableMonitor;
    if (dto.agentDockerRead !== undefined) (row as any).agentDockerRead = dto.agentDockerRead;
    if ((dto as any).agentDockerWrite !== undefined) (row as any).agentDockerWrite = (dto as any).agentDockerWrite;
    if ((dto as any).agentTerminal !== undefined) (row as any).agentTerminal = (dto as any).agentTerminal;
    if (dto.sortOrder !== undefined) row.sortOrder = dto.sortOrder;
    if (dto.tags !== undefined) row.tags = dto.tags.trim() || null;
    if (dto.clearSecret) {
      row.secretEncrypted = null; row.dockerTlsCaEnc = null; row.dockerTlsCertEnc = null; row.dockerTlsKeyEnc = null;
    }
    this.syncAgentFlags(row);
    this.applySecrets(row, dto);
    return this.pub(await this.servers.save(row));
  }

  async remove(user: User, id: number) {
    const row = await this.getOwned(user, id);
    await this.servers.remove(row);
    this.onServerRemoved?.(id); // 吊销在线 agent 连接
    return { ok: true };
  }

  /**
   * 保存前测试连接（向导第 4 步）：逐项返回结果，连接失败也 200 + ok:false，
   * 前端在弹框里逐项显示。带 id 时以已存记录为底、表单字段覆盖（凭据留空用已存）。
   * 只做只读探测：SSH echo / Docker GET /version，绝不写远端。
   */
  async testConnection(user: User, dto: TestServerDto) {
    const base: Partial<Server> = dto.id ? { ...(await this.getOwned(user, dto.id)) } : {};
    if (!dto.id && dto.connType === 'docker_socket')
      throw new BadRequestException('新建服务器只支持 Agent 反连、SSH 或 Docker TCP + TLS，不支持本机 Socket');
    // Agent 反连无入站连接可测：保存后生成安装命令，agent 上线即通
    if ((dto.connType ?? base.connType) === 'agent')
      return {
        ok: true,
        results: [{
          key: 'agent', label: 'Agent 反连', ok: true,
          message: this.agentPublicUrl()
            ? `无需入站连接：保存后点「Agent 一键安装」，把命令粘到被管机器执行，agent 会主动连回 ${this.agentPublicUrl()}`
            : '无需入站连接：保存后生成安装命令到被管机器执行（服务端尚未配置 AGENT_PUBLIC_URL 直连地址，安装前需先配置）',
        }],
      };
    const row = {
      ...base,
      ownerId: user.id, name: dto.name?.trim() || base.name || '测试',
      host: dto.host?.trim() ?? base.host ?? '', port: dto.port ?? base.port ?? (dto.connType === 'docker_tcp_tls' ? 2376 : 22),
      connType: dto.connType ?? base.connType ?? 'ssh',
      sshUser: dto.sshUser ?? base.sshUser ?? null, sshPort: dto.sshPort ?? base.sshPort ?? 22,
      authType: dto.authType ?? base.authType ?? 'password',
      composeDirs: dto.composeDirs !== undefined ? this.cleanComposeDirs(dto.composeDirs) : (base.composeDirs ?? null),
      sshHostKey: dto.sshHostKey?.trim() || base.sshHostKey || null,
      dockerHost: dto.dockerHost?.trim() || null,
      dockerPort: dto.dockerPort ?? base.dockerPort ?? 2376,
      enableDocker: dto.enableDocker ?? base.enableDocker ?? true, enableMonitor: dto.enableMonitor ?? base.enableMonitor ?? true,
      // 飞牛模式：已存凭据不复用，secret 只作本次手工短期密码（不落库）
      secretEncrypted: sshCredentialsEnabled(this.cfg) ? (base.secretEncrypted ?? null) : null,
      dockerTlsCaEnc: base.dockerTlsCaEnc ?? null,
      dockerTlsCertEnc: base.dockerTlsCertEnc ?? null,
      dockerTlsKeyEnc: base.dockerTlsKeyEnc ?? null,
    } as Server;
    if (!sshCredentialsEnabled(this.cfg) && dto.authType === 'key')
      throw new BadRequestException('当前部署不支持 SSH 私钥登录，请改用密码手工输入');
    if (sshCredentialsEnabled(this.cfg)) this.applySecrets(row, dto as CreateServerDto);
    // 关：SSH 密码只作手工短期凭据，TLS 私钥也不保存/不复用
    else { row.dockerTlsCaEnc = null; row.dockerTlsCertEnc = null; row.dockerTlsKeyEnc = null; }
    const results: Array<{ key: string; label: string; ok: boolean; message: string }> = [];
    const run = async (key: string, label: string, fn: () => Promise<string>) => {
      try { results.push({ key, label, ok: true, message: await fn() }); }
      catch (e: any) { results.push({ key, label, ok: false, message: e?.message || '连接失败' }); }
    };
    if (row.connType === 'ssh') {
      await run('ssh', 'SSH 登录', async () => {
        const r = await sshExec(row, this.cfg, 'echo geeknav-ok', undefined, sshCredentialsEnabled(this.cfg) ? undefined : dto.secret?.trim());
        if (!r.stdout.includes('geeknav-ok')) throw new Error('SSH 已连通但命令无输出');
        return `已登录 ${row.sshUser}@${row.host}:${row.port}`;
      });
    }
    if (row.enableDocker) {
      await run('docker', usesDockerTcp(row) ? 'Docker TCP + TLS' : 'Docker', async () => {
        const t = createDockerTransport(row, this.cfg);
        try {
          const res = await t.request('GET', '/version');
          if (res.status !== 200) throw new Error(`Docker 返回 HTTP ${res.status}`);
          const v = JSON.parse(res.body.toString('utf8'));
          return `Docker ${v.Version || ''} 可达（API ${v.ApiVersion || '?'}）`.trim();
        } finally { await t.close(); }
      });
    }
    // SSH 型：SSH 登录成功即可添加；Docker 未安装/不可达只单独提示，不判整体失败
    const sshOk = results.find((r) => r.key === 'ssh')?.ok;
    if (row.connType === 'ssh' && sshOk) {
      const d = results.find((r) => r.key === 'docker');
      if (d && !d.ok) d.message = `Docker 未安装或不可达（${d.message}）。不影响添加：SSH 与监控可用，Docker 功能不可用`;
      return { ok: true, results };
    }
    return { ok: results.every((r) => r.ok), results };
  }

  /**
   * 生成 agent token：明文只回这一次，库里只存 SHA-256 哈希。
   * 轮换即吊销旧连接（旧 HTTP 上报与旧 WS 连接同时失效）。
   * 同时回直连地址（AGENT_PUBLIC_URL）供安装命令使用——绝不用面板 CDN 域名；
   * 未配置时为 null，前端明确提示先配置，不拿当前域名冒充。
   */
  async rotateAgentToken(user: User, id: number) {
    const row = await this.getOwned(user, id);
    const agentToken = randomBytes(32).toString('hex');
    row.agentTokenHash = sha256Hex(agentToken);
    // 不强制开监控：用户取消勾选监控后重新生成命令也不能被覆盖（新建默认已开）
    this.syncAgentFlags(row);
    await this.servers.save(row);
    this.onAgentTokenRotated?.(id);
    return {
      agentToken,
      agentPublicUrl: this.agentPublicUrl(),
      agentLanUrl: this.agentLanUrl(user),
      agentInstallBaseUrl: this.agentInstallBaseUrl(user),
    };
  }
}
