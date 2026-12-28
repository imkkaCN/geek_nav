import * as http from 'http';
import * as https from 'https';

/**
 * 状态点探测：对条目的 lanUrl（或 wan 模式的 url）发 HEAD，405/501 时降级 GET
 * （只读响应头、立即断开，不下载 body）。2.5s 超时，最多跟 3 次重定向。
 * 判定：拿到任何 HTTP 响应（含 401/403/404）= online（服务在应答）；
 * 连接拒绝/超时/DNS 失败 = offline；被安全规则拦截 = unknown。
 *
 * SSRF 边界：这是 GeekNav，探测内网服务正是目的，LAN 地址允许；
 * 但云元数据地址与非 http(s) 一律拦截，且调用方只探带 lanUrl 的条目。
 */
const BLOCKED_HOSTS = new Set([
  '169.254.169.254', 'metadata.google.internal', 'metadata.goog',
  '100.100.100.200', 'fd00:ec2::254',
]);

export function isBlockedProbeUrl(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return true; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return true;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return BLOCKED_HOSTS.has(host);
}

export interface ProbeResult { status: 'online' | 'offline' | 'unknown'; ms: number | null }

function requestOnce(u: URL, method: string, timeoutMs: number): Promise<{ code: number; location?: string }> {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request({
      protocol: u.protocol, hostname: u.hostname,
      port: u.port ? Number(u.port) : undefined,
      path: `${u.pathname}${u.search}`, method,
      timeout: timeoutMs,
      // 内网自签证书常见：状态探测只看服务是否应答，不校验书（不传任何凭据）
      rejectUnauthorized: false,
      headers: { 'User-Agent': 'geeknav-status/1.0', Accept: '*/*' },
    } as http.RequestOptions, (res) => {
      res.resume();
      resolve({ code: res.statusCode ?? 0, location: res.headers.location });
      req.destroy();
    });
    req.on('timeout', () => req.destroy(new Error('probe timeout')));
    req.on('error', reject);
    req.end();
  });
}

export async function probeUrl(raw: string, timeoutMs = 2500): Promise<ProbeResult> {
  if (isBlockedProbeUrl(raw)) return { status: 'unknown', ms: null };
  const started = Date.now();
  let current = new URL(raw);
  try {
    for (let hop = 0; hop <= 3; hop++) {
      let r = await requestOnce(current, 'HEAD', timeoutMs);
      if (r.code === 405 || r.code === 501) r = await requestOnce(current, 'GET', timeoutMs);
      if ([301, 302, 303, 307, 308].includes(r.code) && r.location && hop < 3) {
        const next = new URL(r.location, current);
        if (isBlockedProbeUrl(next.toString())) return { status: 'unknown', ms: null };
        current = next;
        continue;
      }
      return { status: 'online', ms: Date.now() - started };
    }
    return { status: 'online', ms: Date.now() - started };
  } catch {
    return { status: 'offline', ms: null };
  }
}
