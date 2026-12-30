/** Agent 公网直连地址校验：AGENT_PUBLIC_URL 必须可配置的公网域名/地址，内网 IP 误配时视为未配置，绝不下发。 */
export function publicAgentUrl(raw?: string | null): string | null {
  const v = raw?.trim().replace(/\/+$/, '');
  if (!v) return null;
  let host = '';
  try { host = new URL(v).hostname.toLowerCase(); } catch { return null; }
  if (!host || host === 'localhost' || host.endsWith('.local')) return null;
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)) return null;
  }
  if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return null;
  return v;
}

/** 直连 HTTP 基址（飞牛网关入口生成 Agent/Skill 命令用）：显式配置优先，
 * 否则由 AGENT_LAN_URL 推导。只接受 http/https，绝不把网关域名冒充直连。 */
export function directBaseUrl(directRaw?: string | null, lanRaw?: string | null): string | null {
  const direct = directRaw?.trim().replace(/\/+$/, '');
  if (direct) {
    try {
      const u = new URL(direct);
      if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname) return direct;
    } catch { /* fall through */ }
  }
  const lan = lanRaw?.trim().replace(/\/+$/, '');
  if (!lan) return null;
  try {
    const u = new URL(lan);
    if ((u.protocol === 'ws:' || u.protocol === 'wss:') && u.hostname)
      return lan.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:');
    if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname) return lan;
  } catch { return null; }
  return null;
}

/** 内网 Agent WS 地址：AGENT_LAN_URL 优先，否则由直连 HTTP 基址推导。 */
export function lanAgentUrl(lanRaw?: string | null, directRaw?: string | null): string | null {
  const lan = lanRaw?.trim().replace(/\/+$/, '');
  if (lan) {
    try {
      const u = new URL(lan);
      if (u.hostname && ['ws:', 'wss:', 'http:', 'https:'].includes(u.protocol))
        return lan.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
    } catch { /* fall through */ }
  }
  const direct = directBaseUrl(directRaw);
  return direct ? direct.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:') : null;
}
