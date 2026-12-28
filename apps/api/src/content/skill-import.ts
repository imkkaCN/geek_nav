import { createHash } from 'crypto';
import { lookup } from 'dns/promises';
import { request as httpRequest } from 'http';
import { Agent as HttpsAgent, request as httpsRequest } from 'https';
import { isIP, type Socket } from 'net';
import { connect as tlsConnect } from 'tls';
import { inflateRawSync } from 'zlib';

/**
 * Skill 导入/更新检查的纯逻辑 + 安全拉取（SSRF 防护）。
 * - parseSkillMd：YAML frontmatter（name/description/version）+ 正文原样保留（含署名不删）。
 * - fetchSafeText：只 https、DNS 解析后禁内网/环回/保留地址、连接钉住已校验 IP（防 DNS 重绑定）、
 *   重定向逐跳复检、10s 超时、1MB 上限、只收文本。
 * - extractSkillFromZip：条目名防穿越、条目 ≤200、解压总大小 ≤5MB、多层目录找 SKILL.md。
 */

export interface ParsedSkill {
  name: string | null;
  title: string;
  description: string | null;
  version: string | null;
  /** 正文原样（frontmatter 一并保留，导出/再导入不丢信息） */
  content: string;
}

export const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
export const sha256Buf = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/* ---------------- 整包文件 ---------------- */

/** Skill 整包里的一个文件：文本存内容，二进制只记录路径/大小/哈希（content=null） */
export interface SkillPackageFile {
  path: string;
  content: string | null;
  size: number;
  hash: string;
  binary: boolean;
}
export interface SkippedFile { path: string; reason: string }

export const PKG_MAX_FILES = 200;
export const PKG_MAX_FILE_BYTES = 512 * 1024;
export const PKG_MAX_TOTAL_BYTES = 5 * 1024 * 1024;

const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|bmp|tiff?|pdf|zip|gz|tgz|bz2|xz|7z|rar|tar|exe|dll|so|dylib|bin|dat|woff2?|ttf|otf|eot|mp3|mp4|mov|avi|wav|ogg|webm|pyc|class|jar|wasm|db|sqlite3?)$/i;
export const isBinaryPath = (p: string) => BINARY_EXT.test(p);

/** 相对路径合法性：禁绝对路径/盘符/反斜杠/.. 段/空段，长度 ≤512 */
export function isSafeRelPath(p: string): boolean {
  return !!p && p.length <= 512 && !p.startsWith('/') && !p.includes('\\')
    && !/^[a-zA-Z]:/.test(p)
    && p.split('/').every((s) => s !== '' && s !== '.' && s !== '..');
}

/** 整包哈希：全部文件 path:hash 排序后取 SHA-256（SKILL.md 也在内） */
export function packageHash(files: Array<{ path: string; hash: string }>): string {
  const lines = files.map((f) => `${f.path}:${f.hash}`).sort();
  return sha256(lines.join('\n'));
}

/**
 * 整包限额裁剪：SKILL.md 优先、其余按路径排序；单文件 ≤512KB、文本总 ≤5MB、≤200 个。
 * 超限文件进 skipped 并说明原因（不静默丢）。二进制不占文本总量。
 */
export function applyPackageLimits(files: SkillPackageFile[]): { files: SkillPackageFile[]; skipped: SkippedFile[] } {
  const sorted = [...files].sort((a, b) => {
    const rank = (f: SkillPackageFile) => (/^skill\.md$/i.test(f.path) ? 0 : 1);
    return rank(a) - rank(b) || a.path.localeCompare(b.path);
  });
  const kept: SkillPackageFile[] = []; const skipped: SkippedFile[] = [];
  let total = 0;
  for (const f of sorted) {
    if (!isSafeRelPath(f.path)) { skipped.push({ path: f.path.slice(0, 80), reason: '路径不合法' }); continue; }
    if (kept.length >= PKG_MAX_FILES) { skipped.push({ path: f.path, reason: `超过 ${PKG_MAX_FILES} 个文件上限` }); continue; }
    if (!f.binary && f.size > PKG_MAX_FILE_BYTES) {
      skipped.push({ path: f.path, reason: `单文件 ${Math.round(f.size / 1024)}KB 超过 512KB 上限` }); continue;
    }
    if (!f.binary && total + f.size > PKG_MAX_TOTAL_BYTES) {
      skipped.push({ path: f.path, reason: '整包文本超过 5MB 上限' }); continue;
    }
    if (!f.binary) total += f.size;
    kept.push(f);
  }
  return { files: kept, skipped };
}

/** 文件哈希集合差异（整包更新预览）：新增/修改/删除路径列表 */
export function diffPackage(
  current: Array<{ path: string; hash: string }>,
  upstream: Array<{ path: string; hash: string }>,
): { added: string[]; modified: string[]; removed: string[] } {
  const cur = new Map(current.map((f) => [f.path, f.hash]));
  const up = new Map(upstream.map((f) => [f.path, f.hash]));
  const added: string[] = []; const modified: string[] = []; const removed: string[] = [];
  for (const [p, h] of up) {
    if (!cur.has(p)) added.push(p);
    else if (cur.get(p) !== h) modified.push(p);
  }
  for (const p of cur.keys()) if (!up.has(p)) removed.push(p);
  return { added: added.sort(), modified: modified.sort(), removed: removed.sort() };
}

/** 极简 YAML frontmatter：只取顶层标量（name/description/version/license），支持引号与 > / | 折叠块 */
function parseFrontmatter(text: string): Record<string, string> {
  const m = text.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/);
  if (!m) return {};
  const out: Record<string, string> = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z][\w-]*)\s*:\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    let val = kv[2].trim();
    if (val === '>' || val === '|' || val === '>-' || val === '|-') {
      const block: string[] = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) block.push(lines[++i].trim());
      val = block.join(val.startsWith('>') ? ' ' : '\n');
    } else if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (val) out[key] = val;
  }
  return out;
}

export function parseSkillMd(text: string, fallbackName?: string | null): ParsedSkill {
  const content = String(text ?? '');
  const fm = parseFrontmatter(content);
  const body = content.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/, '');
  const heading = body.match(/^#\s+(.+)$/m)?.[1]?.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
  const name = (fm.name || '').trim().slice(0, 100) || null;
  const fallback = (fallbackName || '').replace(/\.md$/i, '').trim();
  const title = (name || heading || (fallback && fallback.toLowerCase() !== 'skill' ? fallback : '') || '未命名 Skill').slice(0, 255);
  return {
    name,
    title,
    description: fm.description ? fm.description.trim().slice(0, 1000) : null,
    version: fm.version ? fm.version.trim().slice(0, 32) : null,
    content,
  };
}

/** 是否像 SKILL.md（粘贴导入识别用）：frontmatter 含 name+description，或正文含 Skill 特征标题 */
export function looksLikeSkillMd(text: string): boolean {
  const fm = parseFrontmatter(String(text ?? ''));
  return !!(fm.name && fm.description);
}

/** 导出 SKILL.md：已有 frontmatter 原样；没有则补 name/description 头（不编造正文） */
export function buildSkillMd(s: { name?: string | null; title: string; description?: string | null; content: string }): string {
  if (/^﻿?---\r?\n/.test(s.content)) return s.content.endsWith('\n') ? s.content : s.content + '\n';
  const esc = (v: string) => v.replace(/\r?\n/g, ' ').trim();
  const head = ['---', `name: ${esc(s.name || s.title)}`];
  if (s.description) head.push(`description: ${esc(s.description)}`);
  head.push('---', '');
  return head.join('\n') + s.content.replace(/^\n+/, '') + (s.content.endsWith('\n') ? '' : '\n');
}

export const skillSlug = (s: { name?: string | null; title: string }) =>
  (s.name || s.title).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'skill';

/** 行级 diff 摘要（LCS，行数过大时退化为集合差，避免 O(n²) 爆炸） */
export function diffSummary(before: string, after: string): { addedLines: number; removedLines: number } {
  const a = before.split('\n'); const b = after.split('\n');
  if (a.length * b.length > 4_000_000) {
    const setA = new Map<string, number>(); a.forEach((l) => setA.set(l, (setA.get(l) ?? 0) + 1));
    let added = 0;
    for (const l of b) { const n = setA.get(l) ?? 0; if (n > 0) setA.set(l, n - 1); else added++; }
    let removed = 0; setA.forEach((n) => { removed += n; });
    return { addedLines: added, removedLines: removed };
  }
  const dp = new Uint32Array((a.length + 1) * (b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      dp[i * (b.length + 1) + j] = a[i] === b[j]
        ? dp[(i + 1) * (b.length + 1) + j + 1] + 1
        : Math.max(dp[(i + 1) * (b.length + 1) + j], dp[i * (b.length + 1) + j + 1]);
  const common = dp[0];
  return { addedLines: b.length - common, removedLines: a.length - common };
}

/* ---------------- SSRF 安全拉取 ---------------- */

export class SkillFetchError extends Error {}

const V4_PRIVATE: Array<[number, number]> = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8],
  [0xa9fe0000, 16], [0xac100000, 12], [0xc0000000, 24], [0xc0000200, 24],
  [0xc0a80000, 16], [0xc6336400, 24], [0xcb007100, 24],
  // 注：198.18.0.0/15 基准测试段不拦——Clash 等 fake-ip DNS 用它映射公网域名，拦了正常用户导不了
  [0xe0000000, 4], [0xf0000000, 4],
];
export function isPrivateIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const n = ip.split('.').reduce((acc, p) => ((acc << 8) | Number(p)) >>> 0, 0);
    return V4_PRIVATE.some(([base, bits]) => (n >>> (32 - bits)) === (base >>> (32 - bits)));
  }
  if (kind === 6) {
    const s = ip.toLowerCase().replace(/^\[|\]$/g, '');
    if (s === '::' || s === '::1') return true;
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    const head = parseInt(s.split(':')[0] || '0', 16);
    if ((head & 0xfe00) === 0xfc00) return true; // fc00::/7 唯一本地
    if ((head & 0xffc0) === 0xfe80) return true; // fe80::/10 链路本地
    if ((head & 0xff00) === 0xff00) return true; // ff00::/8 组播
    if (s.startsWith('2001:db8:') || s === '2001:db8::') return true; // 文档保留
    return false;
  }
  return true; // 解析不出的一律按不安全处理
}

export interface SafeFetchDeps {
  lookupFn?: (host: string) => Promise<Array<{ address: string; family: number }>>;
  /** 测试注入：跳过真实连接，仍走 URL/IP 校验与重定向逻辑 */
  requestFn?: (url: URL, pinnedIp: string) => Promise<{ status: number; headers: Record<string, string>; body: Buffer }>;
  /** 出站代理（http://user:pass@host:port）；null=禁用。未传读 HTTPS_PROXY/HTTP_PROXY/OAUTH_PROXY_URL。只对 GitHub 域名生效 */
  proxyUrl?: string | null;
  /** GitHub API token（可选，提高限流额度）；未传读 GITHUB_TOKEN。只发给 api.github.com */
  githubToken?: string;
  maxBytes?: number;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

const MAX_BYTES = 1024 * 1024;
const TIMEOUT_MS = 10_000;
/** 代理只放行 GitHub 域名：代理在家里能摸到内网，放行任意域名等于给 SSRF 开后门 */
const GITHUB_HOSTS = new Set(['github.com', 'www.github.com', 'api.github.com', 'raw.githubusercontent.com', 'codeload.github.com']);

function envProxy(deps: SafeFetchDeps): string | null {
  if (deps.proxyUrl !== undefined) return deps.proxyUrl;
  return process.env.HTTPS_PROXY || process.env.https_proxy
    || process.env.HTTP_PROXY || process.env.http_proxy
    || process.env.OAUTH_PROXY_URL || null;
}

async function resolvePublic(hostname: string, deps: SafeFetchDeps): Promise<string[]> {
  const host = hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal'))
    throw new SkillFetchError('不允许访问内网/本地地址');
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new SkillFetchError('不允许访问内网/保留地址');
    return [host];
  }
  const addrs = deps.lookupFn
    ? await deps.lookupFn(host)
    : await lookup(host, { all: true, verbatim: true }).catch(() => { throw new SkillFetchError(`域名解析失败：${host}（检查网络/DNS，或给部署配 HTTPS_PROXY 代理）`); });
  if (!addrs.length) throw new SkillFetchError(`域名解析失败：${host}（检查网络/DNS，或给部署配 HTTPS_PROXY 代理）`);
  for (const a of addrs)
    if (isPrivateIp(a.address)) throw new SkillFetchError('该域名解析到内网/保留地址，已拒绝');
  return [...new Set(addrs.map((a) => a.address))];
}

/**
 * 钉住已校验 IP 的 lookup 回调。Node 新版 net.connect 默认 autoSelectFamily，
 * 会以 { all: true } 调用 lookup 并期望回调数组；旧写法回调单个地址会报
 * 「Invalid IP address: undefined」（2026-12-28 nav-test 导入 GitHub 仓库失败根因）。
 */
export function pinnedLookup(ips: string[]) {
  return ((_h: string, opts: { all?: boolean } | undefined,
    cb: (e: Error | null, a: unknown, f?: number) => void) => {
    if (opts?.all) cb(null, ips.map((address) => ({ address, family: isIP(address) })));
    else cb(null, ips[0], isIP(ips[0]));
  }) as never;
}

type RawRes = { status: number; headers: Record<string, string>; body: Buffer };

function collectBody(req: { destroy: () => void }, res: NodeJS.ReadableStream & { statusCode?: number; headers: Record<string, string | string[] | undefined> },
  maxBytes: number, resolve: (r: RawRes) => void, reject: (e: Error) => void) {
  const chunks: Buffer[] = []; let size = 0;
  res.on('data', (c: Buffer) => {
    size += c.length;
    if (size > maxBytes) {
      req.destroy();
      reject(new SkillFetchError(`文件超过 ${Math.round(maxBytes / 1024 / 1024)}MB 上限，已拒绝`));
      return;
    }
    chunks.push(c);
  });
  res.on('end', () => resolve({
    status: res.statusCode ?? 0,
    headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v.join(',') : v ?? ''])),
    body: Buffer.concat(chunks),
  }));
  res.on('error', (e: Error) => reject(new SkillFetchError(`拉取失败：${e.message}`)));
}

function baseHeaders(url: URL, deps: SafeFetchDeps): Record<string, string> {
  const h: Record<string, string> = {
    'User-Agent': 'GeekNav-SkillImport',
    Accept: 'text/plain, text/markdown, application/json, */*;q=0.1',
    ...(deps.headers ?? {}),
  };
  const token = deps.githubToken ?? process.env.GITHUB_TOKEN;
  if (token && url.hostname === 'api.github.com') h.Authorization = `Bearer ${token}`;
  return h;
}

function rawHttpsGet(url: URL, ips: string[], deps: SafeFetchDeps): Promise<RawRes> {
  const maxBytes = deps.maxBytes ?? MAX_BYTES;
  const timeout = deps.timeoutMs ?? TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    const req = httpsRequest({
      protocol: 'https:', hostname: url.hostname, port: url.port || 443,
      path: url.pathname + url.search, method: 'GET', servername: url.hostname,
      headers: baseHeaders(url, deps),
      // 连接钉住已校验 IP（全部候选，Node 自动逐个尝试），防 DNS 重绑定；SNI/证书仍按域名校验
      lookup: pinnedLookup(ips),
      timeout,
    }, (res) => collectBody(req, res as never, maxBytes, resolve, reject));
    req.on('timeout', () => { req.destroy(); reject(new SkillFetchError(`拉取超时（${Math.round(timeout / 1000)} 秒）：网络不通或太慢，可给部署配 HTTPS_PROXY 代理后重试`)); });
    req.on('error', (e) => reject(new SkillFetchError(`网络拉取失败：${e.message}（检查网络，或给部署配 HTTPS_PROXY 代理）`)));
    req.end();
  });
}

/** 经 HTTP CONNECT 代理拉取（仅 GitHub 域名调用方保证）；TLS 证书仍按目标域名校验 */
function proxyHttpsGet(url: URL, proxyUrl: string, deps: SafeFetchDeps): Promise<RawRes> {
  const maxBytes = deps.maxBytes ?? MAX_BYTES;
  const timeout = deps.timeoutMs ?? TIMEOUT_MS;
  let proxy: URL;
  try { proxy = new URL(proxyUrl); } catch { throw new SkillFetchError('代理地址配置不对（HTTPS_PROXY 应为 http://user:pass@host:port）'); }
  const targetPort = url.port ? parseInt(url.port, 10) : 443;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new SkillFetchError(`经代理拉取超时（${Math.round(timeout / 1000)} 秒），检查代理是否可用`)), timeout);
    const fail = (e: Error) => { clearTimeout(timer); reject(e instanceof SkillFetchError ? e : new SkillFetchError(`经代理拉取失败：${e.message}（检查 HTTPS_PROXY 代理）`)); };
    const connectReq = httpRequest({
      host: proxy.hostname, port: proxy.port ? parseInt(proxy.port, 10) : 80,
      method: 'CONNECT', path: `${url.hostname}:${targetPort}`,
      headers: proxy.username
        ? { 'Proxy-Authorization': 'Basic ' + Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64') }
        : {},
      timeout,
    });
    connectReq.on('connect', (res, socket: Socket) => {
      if ((res.statusCode ?? 0) !== 200) { socket.destroy(); fail(new SkillFetchError(`代理 CONNECT 被拒（${res.statusCode}），检查 HTTPS_PROXY 账号/权限`)); return; }
      const agent = new HttpsAgent({ keepAlive: false });
      (agent as unknown as { createConnection: unknown }).createConnection =
        (_opts: unknown, cb: (err: Error | null, s?: Socket) => void) => {
          const tlsSocket = tlsConnect({ socket, servername: url.hostname }, () => cb(null, tlsSocket));
          tlsSocket.on('error', (e) => cb(e));
        };
      const req = httpsRequest({
        host: url.hostname, port: targetPort, path: url.pathname + url.search,
        method: 'GET', headers: baseHeaders(url, deps), agent, timeout,
      }, (r) => collectBody(req, r as never, maxBytes,
        (v) => { clearTimeout(timer); resolve(v); }, fail));
      req.on('timeout', () => req.destroy(new Error('proxy request timeout')));
      req.on('error', fail);
      req.end();
    });
    connectReq.on('timeout', () => connectReq.destroy(new Error('proxy connect timeout')));
    connectReq.on('error', fail);
    connectReq.end();
  });
}

/** 安全拉取字节：https only、逐跳校验重定向、限大小。整包文件拉取用（含二进制判定）。 */
export async function fetchSafeBytes(rawUrl: string, deps: SafeFetchDeps = {}): Promise<{ url: string; body: Buffer; status: number; contentType: string; headers: Record<string, string> }> {
  let url: URL;
  try { url = new URL(rawUrl); } catch { throw new SkillFetchError('链接格式不对，请粘贴完整的 https:// 链接'); }
  const maxBytes = deps.maxBytes ?? MAX_BYTES;
  for (let hop = 0; hop <= 5; hop++) {
    if (url.protocol !== 'https:') throw new SkillFetchError('只支持 https:// 链接');
    if (url.username || url.password) throw new SkillFetchError('链接不能带账号密码');
    const proxy = envProxy(deps);
    let res: RawRes;
    if (deps.requestFn) {
      const ips = await resolvePublic(url.hostname, deps);
      res = await deps.requestFn(url, ips[0]);
    } else if (proxy && GITHUB_HOSTS.has(url.hostname)) {
      // GitHub 域名走部署方配置的代理（家里直连 GitHub 不稳）；域名白名单防 SSRF，证书仍校验
      res = await proxyHttpsGet(url, proxy, deps);
    } else {
      const ips = await resolvePublic(url.hostname, deps);
      res = await rawHttpsGet(url, ips, deps);
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.location;
      if (!loc) throw new SkillFetchError('上游重定向缺少地址');
      url = new URL(loc, url);
      continue;
    }
    if (res.body.length > maxBytes) throw new SkillFetchError(`文件超过 ${Math.round(maxBytes / 1024 / 1024)}MB 上限，已拒绝`);
    return { url: url.toString(), body: res.body, status: res.status, contentType: (res.headers['content-type'] || '').toLowerCase(), headers: res.headers };
  }
  throw new SkillFetchError('重定向次数过多');
}

/** 安全拉取文本：在字节版之上再限类型与纯文本。返回最终 URL 与文本。 */
export async function fetchSafeText(rawUrl: string, deps: SafeFetchDeps = {}): Promise<{ url: string; text: string; status: number; headers: Record<string, string> }> {
  const r = await fetchSafeBytes(rawUrl, deps);
  if (r.status >= 200 && r.status < 300 && r.contentType && !/^(text\/|application\/(json|octet-stream|x-markdown))/.test(r.contentType))
    throw new SkillFetchError(`上游返回的不是文本（${r.contentType.split(';')[0]}），已拒绝`);
  const text = r.body.toString('utf8');
  if (text.includes('\0')) throw new SkillFetchError('上游内容不是纯文本，已拒绝');
  return { url: r.url, text, status: r.status, headers: r.headers };
}

/* ---------------- GitHub 链接解析 ---------------- */

export interface GithubRef { owner: string; repo: string; branch?: string; path?: string }
export function parseGithubUrl(raw: string): GithubRef | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.hostname === 'raw.githubusercontent.com') {
    const p = u.pathname.split('/').filter(Boolean);
    if (p.length >= 4) return { owner: p[0], repo: p[1], branch: p[2], path: p.slice(3).join('/') };
    return null;
  }
  if (u.hostname !== 'github.com' && u.hostname !== 'www.github.com') return null;
  const p = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (p.length < 2) return null;
  const [owner, repoRaw] = p;
  const repo = repoRaw.replace(/\.git$/, '');
  if (p[2] === 'blob' && p.length >= 5) return { owner, repo, branch: p[3], path: p.slice(4).join('/') };
  if (p[2] === 'tree' && p.length >= 4) return { owner, repo, branch: p[3], path: p.slice(4).join('/') || undefined };
  if (p.length === 2) return { owner, repo };
  return { owner, repo };
}

const encPath = (p: string) => p.split('/').map(encodeURIComponent).join('/');
export const githubRawUrl = (g: Required<GithubRef>) =>
  `https://raw.githubusercontent.com/${g.owner}/${g.repo}/${g.branch}/${encPath(g.path)}`;
export const githubBlobUrl = (g: Required<GithubRef>) =>
  `https://github.com/${g.owner}/${g.repo}/blob/${g.branch}/${encPath(g.path)}`;

export interface SkillCandidate { name: string; path: string; url: string }
export interface FetchedSkill {
  parsed: ParsedSkill;
  sourceUrl: string;
  licenseUrl: string | null;
  commit: string | null;
  hash: string;
  /** 整包文件（含 SKILL.md）；粘贴/非 GitHub 链接只有 SKILL.md 一份 */
  files: SkillPackageFile[];
  skipped: SkippedFile[];
  candidates?: SkillCandidate[];
  warnings: string[];
}

export type GithubErrorKind = 'notfound' | 'ratelimit' | 'network' | 'http';
export interface GithubJsonResult { data: any | null; status: number; error?: GithubErrorKind; message?: string }

/** GitHub API 调用，错误分类返回（旧版一律吞成 null，限流/断网被误报成仓库不存在） */
async function githubJson(path: string, deps: SafeFetchDeps): Promise<GithubJsonResult> {
  try {
    const r = await fetchSafeText(`https://api.github.com${path}`, {
      ...deps, headers: { Accept: 'application/vnd.github+json', ...(deps.headers ?? {}) },
    });
    if (r.status === 200) {
      try { return { data: JSON.parse(r.text), status: 200 }; }
      catch { return { data: null, status: 200, error: 'http', message: 'GitHub 接口返回了无法解析的内容' }; }
    }
    if (r.status === 404) return { data: null, status: 404, error: 'notfound' };
    const remaining = r.headers['x-ratelimit-remaining'];
    if (r.status === 429 || (r.status === 403 && (remaining === '0' || /rate limit/i.test(r.text))))
      return { data: null, status: r.status, error: 'ratelimit', message: 'GitHub 接口限流（未配 token 时每小时 60 次）' };
    return { data: null, status: r.status, error: 'http', message: `GitHub 接口返回 ${r.status}` };
  } catch (e) {
    return { data: null, status: 0, error: 'network', message: e instanceof Error ? e.message : '网络拉取失败' };
  }
}

/** 仓库根目录找 LICENSE*，返回 blob 链接（找不到返回 null，不编造） */
async function findLicense(g: Required<GithubRef>, deps: SafeFetchDeps): Promise<string | null> {
  // 先查 SKILL.md 所在目录（如 anthropics/skills 每技能一份 LICENSE.txt），再查仓库根
  const dir = g.path.includes('/') ? g.path.split('/').slice(0, -1).join('/') : '';
  for (const base of [dir, '']) {
    if (base === '' && dir === '') { /* 只查一次根 */ }
    const list = (await githubJson(
      `/repos/${g.owner}/${g.repo}/contents/${encPath(base)}?ref=${encodeURIComponent(g.branch)}`, deps)).data;
    if (Array.isArray(list)) {
      const lic = list.find((e: any) => e?.type === 'file' && /^licen[cs]e(\..*)?$/i.test(e.name ?? ''));
      if (lic) return githubBlobUrl({ ...g, path: base ? `${base}/${lic.name}` : lic.name });
    }
    if (!dir) break;
  }
  return null;
}

async function latestCommit(g: Required<GithubRef>, deps: SafeFetchDeps): Promise<string | null> {
  if (/^[0-9a-f]{40}$/i.test(g.branch)) return g.branch.toLowerCase();
  const list = (await githubJson(
    `/repos/${g.owner}/${g.repo}/commits?path=${encPath(g.path)}&sha=${encodeURIComponent(g.branch)}&per_page=1`, deps)).data;
  const sha = Array.isArray(list) ? list[0]?.sha : null;
  return typeof sha === 'string' && /^[0-9a-f]{40}$/i.test(sha) ? sha : null;
}

/**
 * 拉整包：git trees 递归列出 Skill 目录全部文件，文本逐个 raw 拉取，
 * 二进制只记录（小文件拉字节算哈希、大文件用 git blob sha 记 git: 前缀）。
 * trees 接口失败（限流等）时退化为只拉 SKILL.md 并警告，不阻断导入。
 */
async function fetchGithubPackage(
  g: Required<GithubRef>, skillMdText: string, deps: SafeFetchDeps,
): Promise<{ files: SkillPackageFile[]; skipped: SkippedFile[]; warnings: string[] }> {
  const dir = g.path.includes('/') ? g.path.split('/').slice(0, -1).join('/') : '';
  const mdFile: SkillPackageFile = {
    path: 'SKILL.md', content: skillMdText,
    size: Buffer.byteLength(skillMdText, 'utf8'), hash: sha256(skillMdText), binary: false,
  };
  const tree = (await githubJson(
    `/repos/${g.owner}/${g.repo}/git/trees/${encodeURIComponent(g.branch)}?recursive=1`, deps)).data;
  const blobs: any[] = Array.isArray(tree?.tree)
    ? tree.tree.filter((e: any) => e?.type === 'blob' && typeof e.path === 'string'
      && (dir ? e.path.startsWith(`${dir}/`) : !e.path.includes('/')))
    : [];
  // 根目录 Skill 只取根层文件，避免把整个仓库塞进来；子目录 Skill 取目录内全部
  if (!blobs.length)
    return { files: [mdFile], skipped: [], warnings: ['没能列出整包文件（GitHub 接口限流或目录为空），本次只导入 SKILL.md，可稍后点检查更新补齐'] };
  const warnings: string[] = [];
  if (tree?.truncated) warnings.push('仓库文件太多，GitHub 目录列表被截断，整包可能不完整');
  const rel = (p: string) => (dir ? p.slice(dir.length + 1) : p);
  const files: SkillPackageFile[] = [];
  const skipped: SkippedFile[] = [];
  // 先按大小预筛，超限的不浪费拉取
  const queue = blobs
    .map((b) => ({ relPath: rel(b.path), fullPath: b.path, size: Number(b.size ?? 0), gitSha: String(b.sha ?? '') }))
    .sort((a, b) => (/^skill\.md$/i.test(a.relPath) ? -1 : /^skill\.md$/i.test(b.relPath) ? 1 : a.relPath.localeCompare(b.relPath)));
  let textTotal = 0;
  for (const item of queue) {
    if (/^skill\.md$/i.test(item.relPath)) { files.push(mdFile); textTotal += mdFile.size; continue; }
    if (files.length >= PKG_MAX_FILES) { skipped.push({ path: item.relPath, reason: `超过 ${PKG_MAX_FILES} 个文件上限` }); continue; }
    const binary = isBinaryPath(item.relPath);
    if (!binary && item.size > PKG_MAX_FILE_BYTES) {
      skipped.push({ path: item.relPath, reason: `单文件 ${Math.round(item.size / 1024)}KB 超过 512KB 上限` }); continue;
    }
    if (!binary && textTotal + item.size > PKG_MAX_TOTAL_BYTES) {
      skipped.push({ path: item.relPath, reason: '整包文本超过 5MB 上限' }); continue;
    }
    if (binary && item.size > PKG_MAX_FILE_BYTES) {
      files.push({ path: item.relPath, content: null, size: item.size, hash: `git:${item.gitSha}`, binary: true });
      continue;
    }
    try {
      const r = await fetchSafeBytes(githubRawUrl({ ...g, path: item.fullPath }), deps);
      if (r.status !== 200) { skipped.push({ path: item.relPath, reason: `拉取失败（上游 ${r.status}）` }); continue; }
      const buf = r.body;
      if (binary || buf.includes(0)) {
        files.push({ path: item.relPath, content: null, size: buf.length, hash: sha256Buf(buf), binary: true });
      } else {
        const text = buf.toString('utf8');
        files.push({ path: item.relPath, content: text, size: buf.length, hash: sha256(text), binary: false });
        textTotal += buf.length;
      }
    } catch (e) {
      skipped.push({ path: item.relPath, reason: e instanceof Error ? e.message : '拉取失败' });
    }
  }
  if (!files.some((f) => /^skill\.md$/i.test(f.path))) files.unshift(mdFile);
  const limited = applyPackageLimits(files);
  return { files: limited.files, skipped: [...skipped, ...limited.skipped], warnings };
}

async function fetchGithubFile(g: Required<GithubRef>, deps: SafeFetchDeps): Promise<FetchedSkill> {
  let r: Awaited<ReturnType<typeof fetchSafeText>>;
  try {
    r = await fetchSafeText(githubRawUrl(g), deps);
  } catch (e) {
    // raw.githubusercontent.com 在部分网络直连超时（家里实测），改走整仓下载取该文件
    return fetchRepoViaCodeload(g, githubBlobUrl(g), deps,
      e instanceof Error ? e.message : 'raw 拉取失败', g.path);
  }
  if (r.status === 404) throw new SkillFetchError('这个文件在仓库里不存在（404），请确认链接指向具体的 SKILL.md 文件');
  if (r.status === 403 || r.status === 429)
    return fetchRepoViaCodeload(g, githubBlobUrl(g), deps, `raw 拉取被限流（${r.status}）`, g.path);
  if (r.status !== 200) throw new SkillFetchError(`拉取失败（上游 ${r.status}），请稍后重试`);
  const [licenseUrl, commit, pkg] = await Promise.all([
    findLicense(g, deps), latestCommit(g, deps), fetchGithubPackage(g, r.text, deps),
  ]);
  return {
    parsed: parseSkillMd(r.text, g.path.split('/').slice(-2, -1)[0] || g.repo),
    sourceUrl: githubBlobUrl(g), licenseUrl, commit, hash: sha256(r.text),
    files: pkg.files, skipped: pkg.skipped, warnings: pkg.warnings,
  };
}

/**
 * API 限流/网络失败时的回退：codeload 下载整仓 zip 解析（不走 API 额度）。
 * 只列目录找候选，选中后只读该 Skill 目录文件，整包限额照旧。
 */
async function fetchRepoViaCodeload(
  g: GithubRef, rawUrl: string, deps: SafeFetchDeps, reason: string, targetRel?: string,
): Promise<FetchedSkill> {
  const branches = g.branch ? [g.branch] : ['main', 'master'];
  let lastNetwork: string | null = null;
  for (const branch of branches) {
    let r: Awaited<ReturnType<typeof fetchSafeBytes>>;
    try {
      r = await fetchSafeBytes(
        `https://codeload.github.com/${g.owner}/${g.repo}/zip/refs/heads/${encodeURIComponent(branch)}`,
        { ...deps, maxBytes: 25 * 1024 * 1024, timeoutMs: deps.timeoutMs ?? 30_000 });
    } catch (e) {
      lastNetwork = e instanceof Error ? e.message : '网络拉取失败';
      continue;
    }
    if (r.status === 404) continue;
    if (r.status !== 200) { lastNetwork = `整仓下载失败（上游 ${r.status}）`; continue; }
    const { entries, readEntry } = parseZipEntries(r.body, { maxEntries: 20_000, maxTotal: 200 * 1024 * 1024 });
    const files = entries.filter((e) => !e.name.endsWith('/'));
    const strip = (n: string) => n.split('/').slice(1).join('/');
    const base = g.path ?? '';
    const inBase = (n: string) => !base || n === base || n.startsWith(`${base}/`);
    const skillMds = files.map((e) => ({ e, rel: strip(e.name) }))
      .filter(({ rel }) => inBase(rel) && /(^|\/)skill\.md$/i.test(rel));
    const rootSkill = skillMds.find(({ rel }) =>
      rel.toLowerCase() === (base ? `${base}/skill.md` : 'skill.md'));
    const subSkills = skillMds.filter(({ rel }) => {
      const rest = base ? rel.slice(base.length + 1) : rel;
      return /^skills\/[^/]+\/skill\.md$/i.test(rest);
    });
    const warn = `GitHub 接口不可用（${reason}），已改用整仓下载解析`;
    const buildFrom = (target: { e: ZipEntry; rel: string }): FetchedSkill => {
      const dir = target.rel.includes('/') ? target.rel.split('/').slice(0, -1).join('/') : '';
      const prefix = dir ? `${dir}/` : '';
      const text = readEntry(target.e).toString('utf8');
      if (text.includes('\0')) throw new SkillFetchError('SKILL.md 不是纯文本');
      const pkgFiles: SkillPackageFile[] = [];
      let licenseUrl: string | null = null;
      for (const f of files) {
        const rel = strip(f.name);
        if (/^licen[cs]e(\..*)?$/i.test(rel.split('/').pop() ?? '')
          && (rel.startsWith(prefix) || !rel.includes('/')))
          licenseUrl = githubBlobUrl({ ...g, branch, path: rel });
        if (prefix ? !rel.startsWith(prefix) : rel.includes('/')) continue;
        const relPath = rel.slice(prefix.length);
        if (f === target.e) {
          pkgFiles.push({ path: 'SKILL.md', content: text, size: Buffer.byteLength(text, 'utf8'), hash: sha256(text), binary: false });
          continue;
        }
        if (f.size > 5 * 1024 * 1024) continue;
        const buf = readEntry(f);
        if (isBinaryPath(relPath) || buf.includes(0))
          pkgFiles.push({ path: relPath, content: null, size: buf.length, hash: sha256Buf(buf), binary: true });
        else {
          const t = buf.toString('utf8');
          pkgFiles.push({ path: relPath, content: t, size: buf.length, hash: sha256(t), binary: false });
        }
      }
      const limited = applyPackageLimits(pkgFiles);
      return {
        parsed: parseSkillMd(text, dir.split('/').pop() || g.repo),
        sourceUrl: githubBlobUrl({ ...g, branch, path: target.rel }),
        licenseUrl, commit: null, hash: sha256(text),
        files: limited.files, skipped: limited.skipped, warnings: [warn],
      };
    };
    if (targetRel) {
      const hit = skillMds.find(({ rel }) => rel === targetRel);
      if (hit) return buildFrom(hit);
      throw new SkillFetchError('这个文件在仓库里不存在（整仓下载里没找到），请确认链接指向具体的 SKILL.md 文件');
    }
    if (rootSkill) return buildFrom(rootSkill);
    if (subSkills.length === 1) return buildFrom(subSkills[0]);
    if (subSkills.length > 1) {
      const candidates: SkillCandidate[] = subSkills.map(({ rel }) => ({
        name: rel.split('/').slice(-2, -1)[0], path: rel.split('/').slice(0, -1).join('/'),
        url: githubBlobUrl({ ...g, branch, path: rel }),
      })).sort((a, b) => a.name.localeCompare(b.name));
      return {
        parsed: parseSkillMd(''), sourceUrl: rawUrl.trim(), licenseUrl: null, commit: null, hash: '',
        candidates, files: [], skipped: [],
        warnings: [warn, `这个仓库有 ${candidates.length} 个 Skill，选一个导入`],
      };
    }
    throw new SkillFetchError('仓库根目录和 skills/ 下都没找到 SKILL.md，请填具体的 SKILL.md 文件链接（在 GitHub 打开文件后复制浏览器地址）');
  }
  if (lastNetwork)
    throw new SkillFetchError(`连不上 GitHub：${lastNetwork}。仓库本身可能没问题，是部署所在网络到 GitHub 不通——给部署配 HTTPS_PROXY 代理（家里可用旁路由代理）或稍后重试`);
  throw new SkillFetchError('没找到这个仓库（可能不存在、不是公开仓库，或默认分支不是 main/master），请填具体的 SKILL.md 文件链接');
}


/**
 * 按用户填的链接拉 Skill：
 * - github blob/raw 文件链接 → 直拉；仓库链接 → 根 SKILL.md 或 skills 子目录下的 SKILL.md（多个时回候选列表）；
 * - 其他 https 链接 → 当文本直拉。
 */
export async function fetchSkillFromUrl(rawUrl: string, deps: SafeFetchDeps = {}): Promise<FetchedSkill> {
  const g = parseGithubUrl(rawUrl.trim());
  if (!g) {
    const r = await fetchSafeText(rawUrl.trim(), deps);
    if (r.status === 404) throw new SkillFetchError('链接指向的内容不存在（404）');
    if (r.status !== 200) throw new SkillFetchError(`拉取失败（上游 ${r.status}），请稍后重试`);
    const file = new URL(r.url).pathname.split('/').filter(Boolean).pop();
    return {
      parsed: parseSkillMd(r.text, file), sourceUrl: r.url,
      licenseUrl: null, commit: null, hash: sha256(r.text),
      files: [{ path: 'SKILL.md', content: r.text, size: Buffer.byteLength(r.text, 'utf8'), hash: sha256(r.text), binary: false }],
      skipped: [], warnings: [],
    };
  }
  if (g.branch && g.path && /\.md$/i.test(g.path)) return fetchGithubFile(g as Required<GithubRef>, deps);

  // 仓库链接：先拿默认分支，再看根目录；API 限流/断网回退整仓 zip，404 才报仓库不存在
  const repoRes = await githubJson(`/repos/${g.owner}/${g.repo}`, deps);
  if (repoRes.error === 'notfound')
    throw new SkillFetchError('没找到这个仓库（可能不存在或不是公开仓库），请填具体的 SKILL.md 文件链接');
  if (repoRes.error)
    return fetchRepoViaCodeload(g, rawUrl, deps, repoRes.message ?? 'GitHub 接口失败');
  const branch = g.branch || repoRes.data?.default_branch;
  if (!branch) return fetchRepoViaCodeload(g, rawUrl, deps, '没拿到默认分支');
  const base = g.path ?? '';
  const rootRes = await githubJson(
    `/repos/${g.owner}/${g.repo}/contents/${encPath(base)}?ref=${encodeURIComponent(branch)}`, deps);
  if (rootRes.error && rootRes.error !== 'notfound')
    return fetchRepoViaCodeload({ ...g, branch }, rawUrl, deps, rootRes.message ?? 'GitHub 接口失败');
  const rootList = rootRes.data;
  if (Array.isArray(rootList)) {
    const rootSkill = rootList.find((e: any) => e?.type === 'file' && /^skill\.md$/i.test(e.name ?? ''));
    if (rootSkill) return fetchGithubFile({ ...g, branch, path: base ? `${base}/${rootSkill.name}` : rootSkill.name }, deps);
    const skillsDir = rootList.find((e: any) => e?.type === 'dir' && e.name === 'skills');
    if (skillsDir) {
      const subRes = await githubJson(
        `/repos/${g.owner}/${g.repo}/contents/${encPath(base ? `${base}/skills` : 'skills')}?ref=${encodeURIComponent(branch)}`, deps);
      if (subRes.error && subRes.error !== 'notfound')
        return fetchRepoViaCodeload({ ...g, branch }, rawUrl, deps, subRes.message ?? 'GitHub 接口失败');
      const sub = subRes.data;
      const dirs = Array.isArray(sub) ? sub.filter((e: any) => e?.type === 'dir') : [];
      const candidates: SkillCandidate[] = dirs.map((d: any) => ({
        name: d.name, path: d.path,
        url: githubBlobUrl({ ...g, branch, path: `${d.path}/SKILL.md` }),
      }));
      if (candidates.length === 1) return fetchGithubFile({ ...g, branch, path: `${candidates[0].path}/SKILL.md` }, deps);
      if (candidates.length > 1) {
        return {
          parsed: parseSkillMd(''), sourceUrl: rawUrl.trim(), licenseUrl: null, commit: null, hash: '',
          candidates, files: [], skipped: [], warnings: [`这个仓库有 ${candidates.length} 个 Skill，选一个导入`],
        };
      }
    }
  }
  throw new SkillFetchError('仓库根目录和 skills/ 下都没找到 SKILL.md，请填具体的 SKILL.md 文件链接（在 GitHub 打开文件后复制浏览器地址）');
}

/* ---------------- zip 解析 ---------------- */

export interface ZipSkillResult {
  parsed: ParsedSkill; filePath: string; extraFiles: string[]; hasLicense: boolean; hash: string;
  /** 整包文件（相对 SKILL.md 所在目录）；二进制只记录不存内容 */
  files: SkillPackageFile[]; skipped: SkippedFile[];
}

export interface ZipEntry { name: string; method: number; compSize: number; size: number; localOff: number }

/** 解析 zip 中央目录；strict=用户上传（200 条/5MB），整仓 zip 只列目录后按需读选中 Skill 目录 */
export function parseZipEntries(buf: Buffer, opts: { maxEntries: number; maxTotal: number }):
  { entries: ZipEntry[]; readEntry: (e: ZipEntry) => Buffer } {
  // 找 End Of Central Directory
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65536); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new SkillFetchError('这不是有效的 zip 文件');
  const count = buf.readUInt16LE(eocd + 10);
  if (count > opts.maxEntries) throw new SkillFetchError(`zip 里文件太多（${count} 个，上限 ${opts.maxEntries}）`);
  let off = buf.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50)
      throw new SkillFetchError('zip 文件损坏（目录结构不对）');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const size = buf.readUInt32LE(off + 24);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.subarray(off + 46, off + 46 + nameLen).toString('utf8');
    // 路径穿越校验：绝对路径、盘符、.. 段、反斜杠一律拒
    if (!name || name.startsWith('/') || name.startsWith('\\') || /^[a-zA-Z]:/.test(name)
      || name.includes('\\') || name.split('/').some((s) => s === '..'))
      throw new SkillFetchError(`zip 里有不安全的文件路径：${name.slice(0, 80)}`);
    total += size;
    if (total > opts.maxTotal) throw new SkillFetchError(`zip 解压后超过 ${Math.round(opts.maxTotal / 1024 / 1024)}MB 上限，已拒绝`);
    entries.push({ name, method, compSize, size, localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  const readEntry = (e: ZipEntry): Buffer => {
    const lo = e.localOff;
    if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50) throw new SkillFetchError('zip 文件损坏');
    const nLen = buf.readUInt16LE(lo + 26); const xLen = buf.readUInt16LE(lo + 28);
    const data = buf.subarray(lo + 30 + nLen + xLen, lo + 30 + nLen + xLen + e.compSize);
    let out: Buffer;
    if (e.method === 0) out = Buffer.from(data);
    else if (e.method === 8) { try { out = inflateRawSync(data, { maxOutputLength: 5 * 1024 * 1024 }); } catch { throw new SkillFetchError('zip 解压失败（文件可能损坏或过大）'); } }
    else throw new SkillFetchError('zip 压缩方式不支持，请用普通 zip 重新打包');
    if (out.length !== e.size || out.length > 5 * 1024 * 1024) throw new SkillFetchError('zip 条目大小异常，已拒绝');
    return out;
  };
  return { entries, readEntry };
}

export function extractSkillFromZip(buf: Buffer): ZipSkillResult {
  const { entries, readEntry } = parseZipEntries(buf, { maxEntries: 200, maxTotal: 5 * 1024 * 1024 });
  const files = entries.filter((e) => !e.name.endsWith('/'));
  const skillEntries = files
    .filter((e) => /(^|\/)skill\.md$/i.test(e.name))
    .sort((a, b) => a.name.split('/').length - b.name.split('/').length || a.name.localeCompare(b.name));
  if (!skillEntries.length) throw new SkillFetchError('zip 里没找到 SKILL.md，请确认压缩包里包含它');
  const target = skillEntries[0];
  const text = readEntry(target).toString('utf8');
  if (text.includes('\0')) throw new SkillFetchError('SKILL.md 不是纯文本');
  const dir = target.name.includes('/') ? target.name.split('/').slice(-2, -1)[0] : null;
  const prefix = target.name.includes('/') ? target.name.split('/').slice(0, -1).join('/') + '/' : '';
  const pkgFiles: SkillPackageFile[] = [];
  for (const e of files) {
    if (prefix && !e.name.startsWith(prefix)) continue; // Skill 目录外的文件不收
    const relPath = e.name.slice(prefix.length);
    if (e === target) {
      pkgFiles.push({ path: 'SKILL.md', content: text, size: Buffer.byteLength(text, 'utf8'), hash: sha256(text), binary: false });
      continue;
    }
    const buf = readEntry(e);
    if (isBinaryPath(relPath) || buf.includes(0))
      pkgFiles.push({ path: relPath, content: null, size: buf.length, hash: sha256Buf(buf), binary: true });
    else {
      const t = buf.toString('utf8');
      pkgFiles.push({ path: relPath, content: t, size: buf.length, hash: sha256(t), binary: false });
    }
  }
  const limited = applyPackageLimits(pkgFiles);
  return {
    parsed: parseSkillMd(text, dir),
    filePath: target.name,
    extraFiles: files.filter((e) => e !== target).map((e) => e.name),
    hasLicense: files.some((e) => /(^|\/)licen[cs]e(\..*)?$/i.test(e.name)),
    hash: sha256(text),
    files: limited.files, skipped: limited.skipped,
  };
}
