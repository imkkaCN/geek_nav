/**
 * 监控纯函数：SSRF 拦截、ping 主机校验、SSL 剩余天数、
 * 告警去重。独立成文件便于单测（见 test/nezha.spec.ts）。
 *
 * SSRF 边界（家庭用途，与 nav/status-probe 一致）：LAN 地址允许探测/通知，
 * 只拦截云元数据主机 169.254.169.254 与 metadata.google.internal。
 */
export const BLOCKED_HOSTS = new Set(['169.254.169.254', 'metadata.google.internal']);

export function isBlockedHost(hostname: string): boolean {
  return BLOCKED_HOSTS.has(hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, ''));
}

/** http(s) URL 是否可请求：协议合法且主机不在元数据拦截名单。 */
export function isAllowedHttpUrl(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  return !isBlockedHost(u.hostname);
}

/**
 * ping/tcp/ssl 目标主机校验（防命令注入的第一道，执行时另用 execFile 无 shell）：
 * - 主机名/IPv4：字母数字、点、连字符、下划线；不以 -/. 开头（防 ping 选项注入），
 *   无连续点、无空标签、总长 ≤253、单标签 ≤63。
 * - IPv6：十六进制与冒号（可带 ::），不以 - 开头。
 * 其余字符（; $ ` | & 空格 / 等 shell 元字符）一律拒绝。
 */
export function isValidPingHost(host: string): boolean {
  if (!host || host.length > 253) return false;
  const h = host.trim();
  if (h !== host || h.startsWith('-') || h.startsWith('.')) return false;
  if (h.includes(':')) {
    // IPv6（含 :: 压缩与 fe80::1 形式；zone id %eth0 不接受）
    return /^[0-9a-fA-F:]+$/.test(h) && h.includes(':') && !h.includes(':::');
  }
  if (!/^[A-Za-z0-9._-]+$/.test(h)) return false;
  if (h.includes('..') || h.endsWith('.')) return false;
  return h.split('.').every((label) => label.length >= 1 && label.length <= 63 && !label.startsWith('-') && !label.endsWith('-'));
}

/**
 * 从 tcp/ping/ssl 的 target 里拆主机与内嵌端口：
 * 接受 host、host:port、scheme://host[:port][/path]、[ipv6]:port。
 * port 列优先于内嵌端口（调用方处理），这里只解析 target 本身。
 */
export function parseHostTarget(target: string): { host: string; port: number | null } {
  let t = target.trim();
  t = t.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '');
  t = t.split('/')[0];
  const v6 = t.match(/^\[([^\]]+)\](?::(\d{1,5}))?$/);
  if (v6) return { host: v6[1], port: v6[2] ? Number(v6[2]) : null };
  const m = t.match(/^([^:]+):(\d{1,5})$/);
  if (m) return { host: m[1], port: Number(m[2]) };
  return { host: t, port: null };
}

/** SSL 证书剩余天数：向下取整，已过期为负数。 */
export function sslDaysLeft(expiresAt: Date | string, now: Date = new Date()): number {
  return Math.floor((new Date(expiresAt).getTime() - now.getTime()) / 86400000);
}

/** Bark 推送 URL：基址（https://api.day.app/<key>）拼 /标题/内容。 */
export function barkPushUrl(base: string, title: string, body: string): string {
  return `${base.trim().replace(/\/+$/, '')}/${encodeURIComponent(title)}/${encodeURIComponent(body)}`;
}

export const truncate = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…[截断]` : s);

/**
 * 告警去重（内存）：同 key 在窗口内（默认 30 分钟）只放行一次。
 * canAlert 只查不记，mark 记录发送时刻——发送失败/无渠道时不 mark，
 * 避免把没发出去的告警也吞掉 30 分钟。shouldAlert = 查+记（单测/简单场景）。
 */
export class AlertDeduper {
  private last = new Map<string, number>();
  constructor(private windowMs = 30 * 60 * 1000) {}

  canAlert(key: string, now = Date.now()): boolean {
    const t = this.last.get(key);
    return t === undefined || now - t >= this.windowMs;
  }
  mark(key: string, now = Date.now()): void {
    this.last.set(key, now);
    if (this.last.size > 1000) // 防无界增长：顺手清过期项
      for (const [k, t] of this.last) if (now - t >= this.windowMs) this.last.delete(k);
  }
  shouldAlert(key: string, now = Date.now()): boolean {
    if (!this.canAlert(key, now)) return false;
    this.mark(key, now);
    return true;
  }
}
