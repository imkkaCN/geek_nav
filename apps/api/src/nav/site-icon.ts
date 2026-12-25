/** 站点图标代理：按可见链接校验后抓 favicon（旧版 faviconFor 移植简化） */
const cache = new Map<string, { at: number; buf: Buffer | null; type: string | null }>();

function imageType(buf: Buffer, ct: string | null): string | null {
  if (buf.length < 8) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  if (buf.toString('ascii', 0, 4) === 'RIFF') return 'image/webp';
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'image/x-icon';
  const head = buf.toString('utf8', 0, Math.min(256, buf.length)).trimStart();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  if (ct?.startsWith('image/')) return ct.split(';')[0];
  return null;
}

async function fetchBuf(url: string, ms: number): Promise<{ buf: Buffer; type: string } | null> {
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(ms), redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 geeknav favicon' },
    });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 512 * 1024) return null;
    const type = imageType(buf, r.headers.get('content-type'));
    return type ? { buf, type } : null;
  } catch { return null; }
}

export interface SiteIconItemLike { url?: string | null; lanUrl?: string | null; iconUrl?: string | null }

/**
 * 按目标地址找对应链接。优先级：url/lanUrl 精确 → iconUrl 精确 → url/lanUrl 同 origin。
 * 绝不能按 iconUrl 的 origin 匹配：公共图标大量经 favicon 代理站下发（icon origin 相同），
 * 按 icon origin 找会撞上排在前面的别的站点（如图标提取→微博、图标库→百度）。
 */
export function matchSiteIconItem<T extends SiteIconItemLike>(items: T[], target: string): T | undefined {
  let tu: URL;
  try { tu = new URL(target); } catch { return undefined; }
  const href = (v?: string | null) => { try { return v ? new URL(v).href : null; } catch { return null; } };
  const origin = (v?: string | null) => { try { return v ? new URL(v).origin : null; } catch { return null; } };
  return items.find((i) => href(i.url) === tu.href || href(i.lanUrl) === tu.href)
    ?? items.find((i) => href(i.iconUrl) === tu.href)
    ?? items.find((i) => origin(i.url) === tu.origin || origin(i.lanUrl) === tu.origin);
}

/** candidates: 已存 icon + 各 origin 的 favicon/apple-touch；HTML link rel=icon 解析 */
export async function fetchSiteIcon(icon: string, bases: string[]): Promise<{ buf: Buffer; type: string } | null> {
  const origins: string[] = [];
  for (const v of bases) { try { if (/^https?:\/\//.test(v)) origins.push(new URL(v).origin); } catch { /* ignore */ } }
  const key = [...new Set(origins)].join('|') + '|' + icon;
  const hit = cache.get(key);
  if (hit?.buf && Date.now() - hit.at < 86400e3) return { buf: hit.buf, type: hit.type! };
  if (hit && !hit.buf && Date.now() - hit.at < 60e3) return null;

  const candidates: string[] = [];
  if (/^https?:\/\//.test(icon)) candidates.push(icon);
  for (const o of [...new Set(origins)]) {
    // 解析首页 link rel=icon（很多站 favicon 不在根目录）
    try {
      const r = await fetch(o + '/', { signal: AbortSignal.timeout(3500), redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 geeknav favicon' } });
      if (r.ok && (r.headers.get('content-type') || '').includes('html')) {
        const html = (await r.text()).slice(0, 200000);
        for (const m of html.matchAll(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*>/gi)) {
          const href = m[0].match(/href=["']([^"']+)["']/i)?.[1];
          // 跳过 JS 模板拼接残留（如 href="'+proxyUrl(href)+'")，不是真图标地址
          if (href && !/['+${}\s]/.test(href)) { try { candidates.push(new URL(href, r.url).toString()); } catch { /* ignore */ } }
        }
      }
    } catch { /* ignore */ }
    candidates.push(o + '/favicon.ico', o + '/apple-touch-icon.png', o + '/apple-touch-icon-precomposed.png');
  }
  let found: { buf: Buffer; type: string } | null = null;
  for (const c of [...new Set(candidates)]) {
    found = await fetchBuf(c, c === icon ? 8000 : 3000);
    if (found) break;
  }
  if (cache.size > 500) cache.clear();
  if (found || !(hit?.buf)) cache.set(key, { at: Date.now(), buf: found?.buf ?? null, type: found?.type ?? null });
  return found || (hit?.buf ? { buf: hit.buf, type: hit.type! } : null);
}
