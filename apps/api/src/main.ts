import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { AppModule } from './app.module';
import { uploadDir } from './common/uploads';
import { buildCsp, injectAnalytics } from './common/csp';
import { PersonalService } from './personal/personal.service';
import { AuthConfigService } from './auth/auth-config.service';
import { ApiErrorFilter } from './common/api-error.filter';

/**
 * 单容器定版（2026-12-24）：一个进程同端口 serve 前端静态（public/）+
 * 上传图片（/uploads，UPLOAD_DIR volume）+ Nest API（/api，同源无 CORS 问题）。
 * 终端 WebSocket /api/terminal/ws 同进程 upgrade 透传，无需 nginx 反代。
 * PUBLIC_DIR 不存在时（本地只跑 API 开发）跳过静态，行为与旧版一致。
 */
// CSP：script-src 同源（首帧脚本为外部文件）；统计 env / 后台 OIDC origin 动态放行，
// 每请求重建，管理员后台改配置后下个请求即生效（见下方中间件）。

// 首帧预置：管理员配置的站名/icon/页脚等随 HTML 一起下发，前端 store 同步读取，
// 不等 /api/site-meta 返回，避免先闪默认「GeekNav」再跳配置站名。
const SITE_META_KEYS = [
  'title', 'iconUrl', 'faviconUrl', 'footerName', 'footerIntro', 'footerLinks',
  'footerCopyright', 'hitokotoEnabled', 'hitokotoApi', 'icpBeian', 'policeBeian',
  'heroSubtitle', 'contactEmail', 'contactUrl',
  // 登录方式公开开关（AuthConfigService.publicConfig 合并注入，首帧零请求；
  // 只有布尔与显示名称，secret 永不注入）
  'authOidcConfigured', 'authOidcName', 'authGoogleConfigured',
  'authGithubConfigured', 'authEmailConfigured', 'registerEnabled', 'sshCredentialsEnabled',
];
const PAGE_LABELS: Record<string, string> = {
  '/login': '登录', '/docker': 'Docker', '/monitor': '监控', '/prompts': '提示词',
  '/skills': 'Skill', '/notes': '知识库', '/todos': '待办', '/admin': '管理员面板',
  '/profile': '个人中心', '/privacy': '隐私政策', '/terms': '用户协议', '/disclaimer': '免责声明',
};
function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function renderIndex(template: string, path: string, meta: Record<string, string>): string {
  const picked: Record<string, string> = {};
  for (const key of SITE_META_KEYS) if (typeof meta[key] === 'string') picked[key] = meta[key];
  const brand = (picked.title || '').trim();
  const label = PAGE_LABELS[path]
    ?? (path.startsWith('/notes/') ? '知识库'
      : path.startsWith('/skills/') ? 'Skill'
      : path.startsWith('/prompts/') ? '提示词' : undefined);
  const title = label ? `${label} · ${brand || 'GeekNav'}` : brand || 'GeekNav';
  const preset = escapeHtml(JSON.stringify({ savedAt: Date.now(), meta: picked }));
  let html = template
    .replace(/<title>.*?<\/title>/, `<title>${escapeHtml(title)}</title>`)
    .replace('<meta name="color-scheme" content="dark light" />',
      `<meta name="color-scheme" content="dark light" />\n    <meta name="geeknav-site-meta" content="${preset}" />`);
  if (picked.faviconUrl) {
    html = html.replace(/<link rel="icon"[^>]*>/,
      `<link rel="icon" href="${escapeHtml(picked.faviconUrl)}" />`);
  }
  return injectAnalytics(html);
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const authConfig = app.get(AuthConfigService);
  await authConfig.ensureLoaded().catch(() => undefined);
  app.setGlobalPrefix('api');
  // 经 CDN/反向代理回源部署时 TRUST_PROXY=1，否则限流按回源 IP 算（全站一个桶）
  if (process.env.TRUST_PROXY) app.getHttpAdapter().getInstance().set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
  app.getHttpAdapter().getInstance().disable('x-powered-by'); // 安全头复查：不暴露框架指纹
  // 安全头（原 nginx 方案平移；HSTS 仅 https 下生效，staging http 忽略）
  app.use((req: any, res: any, next: any) => {
    // API 响应随登录态变化（访客只有公共分组、登录含私有），必须禁缓存：
    // 无 Cache-Control 时浏览器启发式缓存访客版 /api/groups，登录后命中旧缓存，
    // 表现为「登录成功要手动刷新才出现收藏标签」。图标/头像等长缓存接口在
    // handler 里自行 setHeader 覆盖此默认值。
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', buildCsp(process.env, authConfig.cspOrigins()));
    res.setHeader('X-Frame-Options', process.env.FRAME_ANCESTORS === 'self' ? 'SAMEORIGIN' : 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=(), geolocation=(self)');
    res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    next();
  });
  app.use(cookieParser());
  // SFTP 上传走 base64 JSON（上限 10MB 文件 ≈ 13.4MB base64），默认 100kb 会直接 413
  app.useBodyParser('json', { limit: '15mb' });
  app.useGlobalFilters(new ApiErrorFilter());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:3011,http://127.0.0.1:3011').split(',');
  app.enableCors({ origin: origins, credentials: true });

  // 上传图片静态服务：文件名含随机段、变更即新名 -> immutable 长缓存
  app.useStaticAssets(uploadDir(), {
    prefix: '/uploads/', index: false,
    setHeaders: (res: any) => res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'),
  });
  // 前端静态 + SPA 回退（/api、/uploads 不回退，未知 API 保持 404 JSON）
  const publicDir = process.env.PUBLIC_DIR || join(__dirname, '..', 'public');
  if (existsSync(join(publicDir, 'index.html'))) {
    const indexTemplate = readFileSync(join(publicDir, 'index.html'), 'utf8');
    const express = app.getHttpAdapter().getInstance();
    const sendIndex = async (req: any, res: any) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      try {
        const { meta } = await app.get(PersonalService).getMeta();
        await authConfig.ensureLoaded();
        res.send(renderIndex(indexTemplate, req.path, { ...meta, ...authConfig.publicConfig() }));
      } catch {
        res.send(indexTemplate); // DB 异常不阻塞页面，前端还有本地缓存兜底
      }
    };
    // /index.html 也走预置注入（静态中间件会直接发原文件，须先拦截）
    express.get('/index.html', sendIndex);
    app.useStaticAssets(publicDir, {
      index: false,
      setHeaders: (res: any, filePath: string) => {
        if (filePath.includes(`${join('assets')}`) || /\/assets\//.test(filePath))
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // 带 hash
        else if (/\.(svg|png|ico|webp|woff2)$/.test(filePath))
          res.setHeader('Cache-Control', 'public, max-age=604800');
        else res.setHeader('Cache-Control', 'no-cache');
      },
    });
    express.use((req: any, res: any, next: any) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
      void sendIndex(req, res);
    });
  }
  const port = parseInt(process.env.PORT ?? '2027', 10);
  await app.listen(port, '0.0.0.0');
  console.log(`GeekNav single-container listening on :${port} (web + /uploads + /api)`);
}
bootstrap();
