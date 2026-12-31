import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client, ConnectConfig } from 'ssh2';
import { Server } from '../entities';
import { MasterKeyError, decryptSecret } from '../common/crypto';
import { apiError, notConfigured } from '../common/errors';

/**
 * SSH 连接层（Docker over SSH 转发 / 只读采集 / Compose 扫描 / 部署 / 终端共用）。
 * - 凭据只在内存解密使用，永不进日志/响应/审计 detail。
 * - 主机指纹：server.sshHostKey 填了才校验（SHA256，接受 base64 或 hex，带不带
 *   `SHA256:` 前缀均可）；未填则接受任意主机密钥（TOFU 尚未实现，见 README-ops 剩余项）。
 * - 连接/执行都有超时；错误映射为稳定 code + 友好文案，不透传原始报错细节。
 */

export const connectTimeoutMs = (cfg: ConfigService) =>
  Math.min(Math.max(parseInt(cfg.get<string>('OPS_CONNECT_TIMEOUT_MS', '8000'), 10) || 8000, 1000), 60000);
/** SSH 凭据保存开关：默认开（Docker 版不变）；飞牛原生包置 false。
 * 关闭时：不保存密码、不支持私钥登录、不自动登录——每次连接须手工输入短期密码，
 * 已存凭据一律忽略（不解密、不使用）。 */
export const sshCredentialsEnabled = (cfg: ConfigService) => {
  const v = (cfg.get<string>('SSH_CREDENTIALS_ENABLED') || '').trim().toLowerCase();
  return v !== 'false' && v !== '0' && v !== 'no';
};

export const requestTimeoutMs = (cfg: ConfigService) =>
  Math.min(Math.max(parseInt(cfg.get<string>('OPS_REQUEST_TIMEOUT_MS', '15000'), 10) || 15000, 1000), 120000);

/** 把用户填的指纹统一成小写 hex（ssh2 hostHash=sha256 时回调给 hex）。 */
export function normalizeFingerprint(raw: string): string | null {
  const v = raw.trim().replace(/^SHA256:/i, '').replace(/=+$/, '');
  if (/^[0-9a-fA-F]{64}$/.test(v)) return v.toLowerCase();
  try {
    const buf = Buffer.from(v, 'base64');
    if (buf.length === 32) return buf.toString('hex');
  } catch {}
  return null;
}

export function decryptOr503(enc: string | null, cfg: ConfigService): string | null {
  if (!enc) return null;
  try {
    return decryptSecret(enc, cfg.get<string>('MASTER_KEY'));
  } catch (e) {
    if (e instanceof MasterKeyError) throw notConfigured(e.code, e.message);
    throw notConfigured('CREDENTIAL_DECRYPT_FAILED', '已存凭据无法解密（MASTER_KEY 可能已更换），请重新保存凭据');
  }
}

export function sshConnectConfig(server: Server, cfg: ConfigService, transientPassword?: string): ConnectConfig {
  if (!server.sshUser) throw notConfigured('DOCKER_NOT_CONFIGURED', '该服务器未配置 SSH 用户');
  if (!sshCredentialsEnabled(cfg)) {
    // 飞牛模式：已存凭据不解密不使用；私钥登录禁用；无手工短期密码不自动连接
    if (server.authType === 'key')
      throw notConfigured('SSH_KEY_LOGIN_DISABLED', '当前部署不支持 SSH 私钥登录，请改用密码并每次手工输入');
    if (!transientPassword && server.authType !== 'none')
      throw notConfigured('SSH_MANUAL_CREDENTIAL_REQUIRED', 'SSH 需每次手工输入密码（不保存凭据、不自动登录）；长期监控/Docker 请改用 Agent 反连');
  }
  const secret = sshCredentialsEnabled(cfg) ? decryptOr503(server.secretEncrypted, cfg) : (transientPassword ?? null);
  if (!secret && server.authType !== 'none')
    throw notConfigured('DOCKER_NOT_CONFIGURED', '该服务器未配置 SSH 凭据');
  const conf: ConnectConfig = {
    host: server.host,
    port: server.connType === 'ssh' ? (server.port || 22) : (server.sshPort || 22),
    username: server.sshUser,
    readyTimeout: connectTimeoutMs(cfg),
    keepaliveInterval: 10000,
  };
  if (secret && server.authType === 'key' && sshCredentialsEnabled(cfg)) conf.privateKey = secret;
  else if (secret) {
    conf.password = secret;
    // 部分 sshd（PAM/Go 实现的沙盒等）只走 keyboard-interactive，不走 password
    conf.tryKeyboard = true;
  }
  // 只试服务端声明的方法、每种一次：Altare 只给 password,publickey 时
  // 不再陪跑 keyboard-interactive，避免无效失败尝试加速触发限流
  const tried = new Set<string>();
  conf.authHandler = (methodsLeft: string[] | null, _partial: boolean, cb: (m: any) => void) => {
    const allowed = methodsLeft ?? ['none', 'password', 'publickey', 'keyboard-interactive'];
    const order = conf.privateKey ? ['none', 'publickey'] : conf.password ? ['none', 'password', 'keyboard-interactive'] : ['none'];
    const next = order.find((m) => allowed.includes(m) && !tried.has(m));
    if (!next) return cb(false);
    tried.add(next);
    cb(next);
  };
  const expected = server.sshHostKey ? normalizeFingerprint(server.sshHostKey) : null;
  if (server.sshHostKey && !expected)
    throw notConfigured('SSH_HOST_KEY_INVALID', 'SSH 主机指纹格式不正确（应为 SHA256 指纹）');
  if (expected) {
    conf.hostHash = 'sha256';
    conf.hostVerifier = (hashed: string) => hashed.toLowerCase() === expected;
  }
  return conf;
}

/** 连接类错误 → 友好 HttpException（502 连接失败 / 504 超时 / 502 认证失败），不带凭据与原始堆栈。 */
export function mapConnectError(e: any, what = '服务器'): Error {
  if (e && typeof e.getStatus === 'function') return e; // 已是 HttpException
  const msg = String(e?.message ?? e ?? '');
  const code = String(e?.code ?? '');
  if (/timed out|timeout|ETIMEDOUT/i.test(msg) || code === 'ETIMEDOUT')
    return apiError(HttpStatus.GATEWAY_TIMEOUT, 'CONNECT_TIMEOUT', `连接${what}超时，请检查地址/端口与网络`);
  if (/authentication|auth fail|permission denied/i.test(msg))
    return apiError(HttpStatus.BAD_GATEWAY, 'SSH_AUTH_FAILED', 'SSH 认证失败：服务器拒绝了该用户/凭据。请确认该机已开启密码登录（沙盒类机器可能只开密钥登录）、密码无误；短时间多次失败可能被临时限流，稍等几分钟再试');
  if (/host key|fingerprint/i.test(msg))
    return apiError(HttpStatus.BAD_GATEWAY, 'SSH_HOST_KEY_MISMATCH', 'SSH 主机指纹不匹配，已拒绝连接');
  if (/certificate|tls|ssl|self.signed|unable to verify|pem routines|asn1|key values mismatch|no start line/i.test(msg))
    return apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_TLS_FAILED', 'Docker TLS 校验失败，请检查 CA/证书');
  if (/ECONNREFUSED/.test(code + msg))
    return apiError(HttpStatus.BAD_GATEWAY, 'CONNECT_REFUSED', `连接${what}被拒绝（端口未开放或服务未启动）`);
  if (/ENOTFOUND|EAI_AGAIN/.test(code + msg))
    return apiError(HttpStatus.BAD_GATEWAY, 'CONNECT_DNS_FAILED', `无法解析${what}地址`);
  if (/ENOENT/.test(code + msg))
    return apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_SOCKET_NOT_FOUND', 'Docker socket 不存在（本机未运行 Docker 或路径不对）');
  return apiError(HttpStatus.BAD_GATEWAY, 'CONNECT_FAILED', `连接${what}失败`);
}

export function sshConnect(server: Server, cfg: ConfigService, transientPassword?: string): Promise<Client> {
  const conf = sshConnectConfig(server, cfg, transientPassword);
  return new Promise((resolve, reject) => {
    const client = new Client();
    const timer = setTimeout(() => {
      client.end();
      reject(mapConnectError(new Error('connect timeout')));
    }, connectTimeoutMs(cfg) + 2000);
    // 脱敏诊断日志：只记目标/用户/认证方式/密码长度，永不记密码内容
    const diag = `ssh ${conf.username}@${conf.host}:${conf.port} auth=${conf.privateKey ? 'key' : conf.password ? `password(len=${conf.password.length})+keyboard` : 'none'}`;
    client.on('keyboard-interactive', (_n, _i, _l, prompts, finish) => {
      console.log(`[ssh] ${diag} keyboard-interactive prompts=${prompts.length}`);
      finish(prompts.map(() => conf.password ?? ''));
    });
    client.on('ready', () => { console.log(`[ssh] ${diag} ready`); clearTimeout(timer); resolve(client); });
    client.on('error', (e) => { console.log(`[ssh] ${diag} error=${(e as any)?.level ?? ''} ${String((e as any)?.message ?? e).slice(0, 160)}`); clearTimeout(timer); reject(mapConnectError(e, 'SSH 服务器')); });
    client.connect(conf);
  });
}

export interface SshExecResult { stdout: string; stderr: string; code: number | null }

/**
 * 在已连接 client 上执行一条命令。调用方必须保证命令是固定模板、
 * 插值部分已做白名单校验 + shellQuote，禁止把用户原始输入拼进命令。
 */
export function sshExecOn(client: Client, command: string, timeoutMs: number, maxBytes = 1024 * 1024): Promise<SshExecResult> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(apiError(HttpStatus.GATEWAY_TIMEOUT, 'SSH_EXEC_TIMEOUT', '远程命令执行超时')), timeoutMs);
    client.exec(command, (err, stream) => {
      if (err) { clearTimeout(timer); return reject(mapConnectError(err, 'SSH 服务器')); }
      let stdout = '', stderr = '';
      stream.on('data', (d: Buffer) => { if (stdout.length < maxBytes) stdout += d.toString('utf8'); });
      stream.stderr.on('data', (d: Buffer) => { if (stderr.length < 65536) stderr += d.toString('utf8'); });
      stream.on('close', (code: number | null) => { clearTimeout(timer); resolve({ stdout, stderr, code }); });
      stream.on('error', (e: Error) => { clearTimeout(timer); reject(mapConnectError(e, 'SSH 服务器')); });
    });
  });
}

/** 一次性 SSH 执行（连接→执行→断开）。 */
export async function sshExec(server: Server, cfg: ConfigService, command: string, timeoutMs?: number, transientPassword?: string): Promise<SshExecResult> {
  const client = await sshConnect(server, cfg, transientPassword);
  try {
    return await sshExecOn(client, command, timeoutMs ?? requestTimeoutMs(cfg));
  } finally {
    client.end();
  }
}

/** POSIX shell 单引号转义（已白名单校验的路径再套一层，纵深防御）。 */
export const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
