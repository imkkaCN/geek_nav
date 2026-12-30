/**
 * CSP 与可选统计脚本。
 * 统计默认关闭：仅当部署者自己配置 ANALYTICS_SCRIPT_URL + ANALYTICS_WEBSITE_ID
 * 时才注入脚本并在 CSP 放行该 origin；仓库不内置任何统计域名/ID。
 */
export interface AnalyticsConfig {
  scriptUrl: string;
  websiteId: string;
  origin: string;
}

export function analyticsConfig(env: NodeJS.ProcessEnv = process.env): AnalyticsConfig | null {
  const scriptUrl = (env.ANALYTICS_SCRIPT_URL || '').trim();
  const websiteId = (env.ANALYTICS_WEBSITE_ID || '').trim();
  if (!scriptUrl || !websiteId) return null;
  let url: URL;
  try {
    url = new URL(scriptUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  return { scriptUrl: url.toString(), websiteId, origin: url.origin };
}

/** script-src 只放行同源（首帧主题脚本已抽外部文件 /theme-init.js，无需 inline hash）。 */
export function buildCsp(env: NodeJS.ProcessEnv = process.env, extraOrigins: string[] = []): string {
  const analytics = analyticsConfig(env);
  // 动态放行：后台改的 OIDC Issuer 等 origin 保存后即时重建（main.ts 每请求算）
  const origins = [...(analytics ? [analytics.origin] : []),
    ...extraOrigins.filter((o) => /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(o))];
  const extra = origins.length ? ` ${[...new Set(origins)].join(' ')}` : '';
  return [
    "default-src 'self'",
    `script-src 'self'${extra}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ws: wss:${extra}`,
    "media-src 'self' https: data: blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // 默认禁止嵌入；fnOS 等同源 iframe 桌面设 FRAME_ANCESTORS=self 放行
    `frame-ancestors ${env.FRAME_ANCESTORS === 'self' ? "'self'" : "'none'"}`,
  ].join('; ');
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** 配置了统计才注入脚本标签；未配置返回原 HTML。 */
export function injectAnalytics(html: string, env: NodeJS.ProcessEnv = process.env): string {
  const analytics = analyticsConfig(env);
  if (!analytics || !html.includes('</head>')) return html;
  const tag = `<script defer src="${escapeAttr(analytics.scriptUrl)}" data-website-id="${escapeAttr(analytics.websiteId)}"></script>`;
  return html.replace('</head>', `    ${tag}\n  </head>`);
}
