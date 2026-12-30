import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createTransport } from 'nodemailer';
import { SiteMeta } from '../entities';
import { apiError, notConfigured } from '../common/errors';
import { AuthConfigService, MailValues } from './auth-config.service';

/**
 * 发信：优先自建 SMTP（SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASSWORD + MAIL_FROM，
 * 如自建邮件服务器），未配 SMTP 时回退 Resend（RESEND_API_KEY + MAIL_FROM）。
 * 密钥只读 env，未配置明确 503，不假装已发送。
 * SMTP_SECURE=true 为隐式 TLS（465）；默认 587 STARTTLS。
 * 内网自签证书可设 SMTP_TLS_REJECT_UNAUTHORIZED=false（仍加密，只是不验链）。
 * 站名从站点配置 site_meta.title 拿（管理员站点设置，缓存 60s），未配兜底 GeekNav。
 * SMTP 用连接池复用，避免每封都重走握手/STARTTLS/认证（实测省 ~0.5s）。
 */
@Injectable()
export class MailerService {
  /** 测试可注入 fake fetch（Resend 路径） */
  fetchFn: typeof fetch = fetch;
  /** 测试可注入 fake SMTP transport */
  smtpTransport: { sendMail: (opts: any) => Promise<any> } | null = null;
  private pooled: any = null;
  private siteNameCache: { name: string; at: number } | null = null;
  constructor(
    private cfg: ConfigService,
    @Optional() @InjectRepository(SiteMeta) private meta?: Repository<SiteMeta>,
    @Optional() private authConfig?: AuthConfigService,
  ) {
    // 后台改发信配置后失效连接池，下封信按新配置重建
    this.authConfig?.onChange(() => {
      try { this.pooled?.close?.(); } catch { /* ignore */ }
      this.pooled = null;
    });
  }

  /** 当前发信配置：后台配置优先叠加 env 锁定项；无配置中心时纯 env（单测） */
  private values(overrides: Partial<MailValues> = {}): MailValues {
    if (this.authConfig) return this.authConfig.mailValues(overrides);
    const env = (k: string) => (this.cfg.get<string>(k) || '').trim();
    const pick = (v: string, override?: string) => (override !== undefined && override !== '' ? override : v);
    return {
      smtpHost: pick(env('SMTP_HOST'), overrides.smtpHost),
      smtpPort: pick(env('SMTP_PORT'), overrides.smtpPort) || '587',
      smtpUser: pick(env('SMTP_USER'), overrides.smtpUser),
      smtpPassword: pick(env('SMTP_PASSWORD'), overrides.smtpPassword),
      mailFrom: pick(env('MAIL_FROM'), overrides.mailFrom).replace(/^["']|["']$/g, ''),
      resendApiKey: pick(env('RESEND_API_KEY'), overrides.resendApiKey),
    };
  }

  private get mailFrom() { return this.values().mailFrom; }

  /** 站名：站点配置 title 优先，60s 缓存；查不到/出错兜底 GeekNav，不阻塞发信 */
  async siteName(): Promise<string> {
    if (this.siteNameCache && Date.now() - this.siteNameCache.at < 60_000)
      return this.siteNameCache.name;
    let name = 'GeekNav';
    try {
      const row = await this.meta?.findOne({ where: { key: 'title' } });
      if (row?.value?.trim()) name = row.value.trim();
    } catch { /* 配置读失败用兜底名 */ }
    this.siteNameCache = { name, at: Date.now() };
    return name;
  }

  /** 发件人显示名换成站名，地址保留 MAIL_FROM 的 */
  private fromWithSiteName(siteName: string, values?: MailValues): string {
    const mailFrom = values?.mailFrom ?? this.mailFrom;
    const m = /<([^>]+)>/.exec(mailFrom);
    const addr = m ? m[1].trim() : mailFrom.trim();
    return addr.includes('@') ? `${siteName} <${addr}>` : mailFrom;
  }

  private smtpReady(m: MailValues) {
    return !!(m.smtpHost && m.smtpUser && m.smtpPassword && m.mailFrom);
  }
  private resendReady(m: MailValues) { return !!(m.resendApiKey && m.mailFrom); }
  get configured() {
    const m = this.values();
    return this.smtpReady(m) || this.resendReady(m);
  }
  missing(): string[] {
    if (this.configured) return [];
    const m = this.values();
    const miss: string[] = [];
    if (m.smtpHost) {
      if (!m.smtpUser) miss.push('SMTP 用户名');
      if (!m.smtpPassword) miss.push('SMTP 密码');
    } else miss.push('SMTP 或 Resend Key');
    if (!m.mailFrom) miss.push('发件人');
    return miss;
  }

  async sendMail(to: string, subject: string, text: string, html?: string, from?: string): Promise<void> {
    const m = this.values();
    if (!this.smtpReady(m) && !this.resendReady(m))
      throw notConfigured('EMAIL_NOT_CONFIGURED',
        `邮箱发信未配置（缺 ${this.missing().join('/')}，管理后台「站点设置」可配）`);
    if (this.smtpReady(m)) return this.sendViaSmtp(m, to, subject, text, html, from);
    return this.sendViaResend(m, to, subject, text, html, from);
  }

  /** 后台「发送测试邮件」：用表单值（secret 留空回退已存）实发一封，不走连接池 */
  async sendTest(to: string, overrides: Partial<MailValues> = {}): Promise<{ via: 'smtp' | 'resend' }> {
    const m = this.values(overrides);
    const site = await this.siteName();
    const subject = `${site} 测试邮件`;
    const text = `这是一封来自 ${site} 的测试邮件，发信配置可用。`;
    if (this.smtpReady(m)) {
      await this.sendViaSmtp(m, to, subject, text, undefined, this.fromWithSiteName(site, m), true);
      return { via: 'smtp' };
    }
    if (this.resendReady(m)) {
      await this.sendViaResend(m, to, subject, text, undefined, this.fromWithSiteName(site, m));
      return { via: 'resend' };
    }
    throw notConfigured('EMAIL_NOT_CONFIGURED', '发信未配置完整：填 SMTP（主机/用户名/密码/发件人）或 Resend Key + 发件人');
  }

  async sendCode(email: string, code: string): Promise<void> {
    const site = await this.siteName();
    const esc = site.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const text = `你正在登录 ${site}，验证码是 ${code}，10 分钟内有效。如非本人操作请忽略。`;
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border:1px solid #e4e4e7;border-radius:16px;overflow:hidden;">
<tr><td style="background:#09090b;padding:22px 32px;">
<div style="color:#ffffff;font-size:20px;font-weight:700;letter-spacing:.5px;">${esc}</div>
<div style="color:#a1a1aa;font-size:13px;margin-top:4px;">登录验证码</div>
</td></tr>
<tr><td style="padding:28px 32px 8px;color:#3f3f46;font-size:15px;line-height:1.7;">
你正在登录 <strong style="color:#09090b;">${esc}</strong>，请在登录页输入下面的验证码：
</td></tr>
<tr><td align="center" style="padding:16px 32px;">
<div style="display:inline-block;background:#fafafa;border:1px solid #e4e4e7;border-radius:12px;padding:16px 36px;font-size:34px;font-weight:700;letter-spacing:10px;color:#09090b;font-family:'SF Mono',Consolas,Menlo,monospace;">${code}</div>
</td></tr>
<tr><td style="padding:8px 32px 28px;color:#71717a;font-size:13px;line-height:1.7;">
验证码 <strong style="color:#3f3f46;">10 分钟</strong>内有效，请勿转发给任何人。<br>如非本人操作，请忽略这封邮件，你的账号不会受到影响。
</td></tr>
<tr><td style="border-top:1px solid #f4f4f5;padding:16px 32px;color:#a1a1aa;font-size:12px;">
本邮件由 ${esc} 自动发送，请勿直接回复。
</td></tr>
</table>
</td></tr></table>
</body></html>`;
    await this.sendMail(email, `${site} 登录验证码`, text, html, this.fromWithSiteName(site));
  }

  private transport(m: MailValues, fresh = false) {
    if (this.smtpTransport) return this.smtpTransport;
    const port = Number(m.smtpPort || 587);
    const make = (pool: boolean) => createTransport({
        pool,
        maxConnections: 2,
        maxMessages: 100,
        host: m.smtpHost,
        port,
        secure: this.cfg.get<string>('SMTP_SECURE') === 'true' || port === 465,
        auth: { user: m.smtpUser, pass: m.smtpPassword },
        tls: {
          rejectUnauthorized:
            this.cfg.get<string>('SMTP_TLS_REJECT_UNAUTHORIZED') !== 'false',
        },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
    if (fresh) return make(false);
    if (!this.pooled) this.pooled = make(true);
    return this.pooled;
  }

  private async sendViaSmtp(m: MailValues, to: string, subject: string, text: string, html?: string, from?: string, fresh = false): Promise<void> {
    try {
      await this.transport(m, fresh).sendMail({ from: from || m.mailFrom, to, subject, text, html });
    } catch (e) {
      // 连接池里的连接可能已失效，清掉下次重建
      try { this.pooled?.close?.(); } catch { /* ignore */ }
      this.pooled = null;
      throw apiError(HttpStatus.BAD_GATEWAY, 'EMAIL_SEND_FAILED',
        fresh ? `测试邮件发送失败：${(e as Error).message}` : '验证码发送失败，请稍后再试');
    }
  }

  private async sendViaResend(m: MailValues, to: string, subject: string, text: string, html?: string, from?: string): Promise<void> {
    let res: Response;
    try {
      res = await this.fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${m.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: from || m.mailFrom, to: [to], subject, text, html }),
      });
    } catch {
      throw apiError(HttpStatus.BAD_GATEWAY, 'EMAIL_SEND_FAILED', '验证码发送失败，请稍后再试');
    }
    if (!res.ok) throw apiError(HttpStatus.BAD_GATEWAY, 'EMAIL_SEND_FAILED', '验证码发送失败，请稍后再试');
  }
}
