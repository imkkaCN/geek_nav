import type { Request } from 'express';

/**
 * 当前访问域名 origin（回调地址自动拼用）：经 CDN/反代时优先
 * X-Forwarded-Proto/Host（回源 Host 是源站域名，不能用），
 * 其次 Host。只接受合法 host 字符，防请求头注入拼出怪地址。
 */
export function publicOrigin(req: Request): string {
  const first = (v: string | string[] | undefined) =>
    (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim() || '';
  const host = first(req.headers['x-forwarded-host']) || first(req.headers.host);
  const protoRaw = first(req.headers['x-forwarded-proto']) || req.protocol || 'http';
  const proto = protoRaw === 'https' ? 'https' : 'http';
  if (!/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(host)) return `${proto}://localhost`;
  return `${proto}://${host}`;
}
