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
