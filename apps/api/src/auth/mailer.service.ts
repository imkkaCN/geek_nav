import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createTransport } from 'nodemailer';
import { SiteMeta } from '../entities';
import { apiError, notConfigured } from '../common/errors';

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
  ) {}

  /** env_file 可能保留引号，MAIL_FROM 去掉首尾引号 */
  private get mailFrom() {
    return (this.cfg.get<string>('MAIL_FROM') || '').replace(/^["']|["']$/g, '');
  }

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
  private fromWithSiteName(siteName: string): string {
    const m = /<([^>]+)>/.exec(this.mailFrom);
    const addr = m ? m[1].trim() : this.mailFrom.trim();
    return addr.includes('@') ? `${siteName} <${addr}>` : this.mailFrom;
  }

  private get smtpConfigured() {
    return !!(
      this.cfg.get<string>('SMTP_HOST') &&
      this.cfg.get<string>('SMTP_USER') &&
      this.cfg.get<string>('SMTP_PASSWORD') &&
      this.cfg.get<string>('MAIL_FROM')
    );
  }
  private get resendConfigured() {
    return !!(this.cfg.get<string>('RESEND_API_KEY') && this.cfg.get<string>('MAIL_FROM'));
  }
  get configured() {
    return this.smtpConfigured || this.resendConfigured;
  }
  missing(): string[] {
    if (this.configured) return [];
    if (this.cfg.get<string>('SMTP_HOST'))
      return ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'MAIL_FROM'].filter(
        (k) => !this.cfg.get<string>(k),
      );
    return ['SMTP_HOST/SMTP_USER/SMTP_PASSWORD 或 RESEND_API_KEY', 'MAIL_FROM'].filter(
      (k) => k === 'MAIL_FROM' ? !this.cfg.get<string>(k) : true,
    );
  }

  async sendMail(to: string, subject: string, text: string, html?: string, from?: string): Promise<void> {
    if (!this.configured)
      throw notConfigured('EMAIL_NOT_CONFIGURED', `邮箱发信未配置（缺 ${this.missing().join('/')}）`);
    if (this.smtpConfigured) return this.sendViaSmtp(to, subject, text, html, from);
    return this.sendViaResend(to, subject, text, html, from);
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

  private transport() {
    if (this.smtpTransport) return this.smtpTransport;
    if (!this.pooled) {
      const port = Number(this.cfg.get<string>('SMTP_PORT') || 587);
      this.pooled = createTransport({
        pool: true,
        maxConnections: 2,
        maxMessages: 100,
        host: this.cfg.get<string>('SMTP_HOST'),
        port,
        secure: this.cfg.get<string>('SMTP_SECURE') === 'true' || port === 465,
        auth: {
          user: this.cfg.get<string>('SMTP_USER'),
          pass: this.cfg.get<string>('SMTP_PASSWORD'),
        },
        tls: {
          rejectUnauthorized:
            this.cfg.get<string>('SMTP_TLS_REJECT_UNAUTHORIZED') !== 'false',
        },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
    }
    return this.pooled;
  }

  private async sendViaSmtp(to: string, subject: string, text: string, html?: string, from?: string): Promise<void> {
    try {
      await this.transport().sendMail({ from: from || this.mailFrom, to, subject, text, html });
    } catch {
      // 连接池里的连接可能已失效，清掉下次重建
      try { this.pooled?.close?.(); } catch { /* ignore */ }
      this.pooled = null;
      throw apiError(HttpStatus.BAD_GATEWAY, 'EMAIL_SEND_FAILED', '验证码发送失败，请稍后再试');
    }
  }

  private async sendViaResend(to: string, subject: string, text: string, html?: string, from?: string): Promise<void> {
    let res: Response;
    try {
      res = await this.fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.cfg.get<string>('RESEND_API_KEY')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: from || this.mailFrom, to: [to], subject, text, html }),
      });
    } catch {
      throw apiError(HttpStatus.BAD_GATEWAY, 'EMAIL_SEND_FAILED', '验证码发送失败，请稍后再试');
    }
    if (!res.ok) throw apiError(HttpStatus.BAD_GATEWAY, 'EMAIL_SEND_FAILED', '验证码发送失败，请稍后再试');
  }
}
