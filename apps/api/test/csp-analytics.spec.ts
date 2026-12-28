import { readFileSync } from 'fs';
import { join } from 'path';
import { analyticsConfig, buildCsp, injectAnalytics } from '../src/common/csp';

describe('CSP 与可选统计', () => {
  it('未配置统计：script-src 严格同源、无 inline hash、HTML 不注入', () => {
    const csp = buildCsp({});
    expect(csp).toContain("script-src 'self';");
    expect(csp).not.toContain('sha256-');
    expect(csp).toContain("connect-src 'self' ws: wss:;");
    expect(injectAnalytics('<head></head>', {})).toBe('<head></head>');
    expect(analyticsConfig({ ANALYTICS_SCRIPT_URL: 'https://analytics.example.com/script.js' })).toBeNull();
    expect(analyticsConfig({ ANALYTICS_SCRIPT_URL: 'javascript:alert(1)', ANALYTICS_WEBSITE_ID: 'x' })).toBeNull();
  });

  it('配置统计：注入脚本且 CSP 放行该 origin 的 script/connect', () => {
    const env = {
      ANALYTICS_SCRIPT_URL: 'https://analytics.example.com/script.js',
      ANALYTICS_WEBSITE_ID: 'test-id',
    };
    const csp = buildCsp(env);
    expect(csp).toContain("script-src 'self' https://analytics.example.com;");
    expect(csp).toContain("connect-src 'self' ws: wss: https://analytics.example.com;");
    const html = injectAnalytics('<head><title>x</title></head>', env);
    expect(html).toContain('<script defer src="https://analytics.example.com/script.js" data-website-id="test-id"></script>');
  });

  it('index.html 无内联脚本、无硬编码第三方统计，首帧脚本为外部文件', () => {
    const html = readFileSync(join(__dirname, '../../web-react/index.html'), 'utf8');
    expect(html).toContain('<script src="/theme-init.js"></script>');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toContain('data-website-id');
    expect(html).not.toMatch(/https?:\/\/[^"']+\/script\.js/);
  });
});
