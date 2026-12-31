import { BadRequestException, HttpStatus, Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthConfig, SiteSecret } from '../entities';
import { decryptSecret, encryptSecret, MasterKeyError } from '../common/crypto';
import { apiError } from '../common/errors';

/**
 * 登录/发信配置中心（2026-12-30 搬后台）：OIDC/Google/GitHub/SMTP/
 * Resend/开放注册改在管理后台「站点设置」配置，部署零环境变量。
 * - 非 secret 存 auth_config，secret 存 site_secrets（MASTER_KEY 加密，
 *   接口只回掩码，留空保存 = 不改，传 null = 清除）；
 * - 环境变量配了的项优先，后台只读锁定（老部署兼容）；
 * - 快照内存缓存：启动加载、保存后刷新并通知订阅者失效缓存
 *   （mailer 连接池、OIDC discovery）；公开注入只含开关+显示名称。
 */
export const AUTH_CONFIG_FIELDS = [
  { key: 'oidcEnabled', bool: true },
  { key: 'oidcIssuer', env: 'OIDC_ISSUER' },
  { key: 'oidcClientId', env: 'OIDC_CLIENT_ID' },
  { key: 'oidcClientSecret', env: 'OIDC_CLIENT_SECRET', secret: true },
  { key: 'oidcDisplayName' },
  { key: 'googleEnabled', bool: true },
  { key: 'googleClientId', env: 'GOOGLE_CLIENT_ID' },
  { key: 'googleClientSecret', env: 'GOOGLE_CLIENT_SECRET', secret: true },
  { key: 'githubEnabled', bool: true },
  { key: 'githubClientId', env: 'GITHUB_CLIENT_ID' },
  { key: 'githubClientSecret', env: 'GITHUB_CLIENT_SECRET', secret: true },
  { key: 'smtpHost', env: 'SMTP_HOST' },
  { key: 'smtpPort', env: 'SMTP_PORT' },
  { key: 'smtpUser', env: 'SMTP_USER' },
  { key: 'smtpPassword', env: 'SMTP_PASSWORD', secret: true },
  { key: 'mailFrom', env: 'MAIL_FROM' },
  { key: 'resendApiKey', env: 'RESEND_API_KEY', secret: true },
  { key: 'registerEnabled', bool: true },
  { key: 'opsWriteEnabled', bool: true },
  { key: 'opsTerminalEnabled', bool: true },
] as const;
export type AuthConfigKey = (typeof AUTH_CONFIG_FIELDS)[number]['key'];
const FIELD_MAP = new Map<string, (typeof AUTH_CONFIG_FIELDS)[number]>(
  AUTH_CONFIG_FIELDS.map((f) => [f.key, f]));

export interface MailValues {
  smtpHost: string; smtpPort: string; smtpUser: string; smtpPassword: string;
  mailFrom: string; resendApiKey: string;
}

const mask = (v: string) => (v ? `••••${v.slice(-4)}` : '');

@Injectable()
export class AuthConfigService implements OnModuleInit {
  private readonly logger = new Logger(AuthConfigService.name);
  /** DB 快照（secret 已解密，仅内存）；env 覆盖在 get() 时叠加 */
  private snapshot = new Map<string, string>();
  private loaded = false;
  private loading: Promise<void> | null = null;
  private listeners: Array<() => void> = [];
  /** 测试可注入 fake fetch（OIDC discovery 测试） */
  fetchFn: typeof fetch = fetch;

  constructor(
    private cfg: ConfigService,
    @Optional() @InjectRepository(AuthConfig) private configRepo?: Repository<AuthConfig>,
    @Optional() @InjectRepository(SiteSecret) private secretRepo?: Repository<SiteSecret>,
  ) {}

  async onModuleInit() { await this.ensureLoaded().catch(() => undefined); }

  /** 保存后失效订阅者缓存（mailer 连接池等） */
  onChange(fn: () => void) { this.listeners.push(fn); }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    if (!this.loading) {
      this.loading = this.reload().finally(() => { this.loading = null; });
    }
    await this.loading;
  }

  async reload(): Promise<void> {
    const next = new Map<string, string>();
    try {
      for (const row of (await this.configRepo?.find()) ?? []) next.set(row.key, row.value);
      for (const row of (await this.secretRepo?.find()) ?? []) {
        try {
          next.set(row.key, decryptSecret(row.valueEnc, this.cfg.get<string>('MASTER_KEY')));
        } catch {
          this.logger.warn(`site secret ${row.key} 无法解密（MASTER_KEY 未配置或已更换），按未配置处理`);
        }
      }
    } catch (e) {
      // 表未迁移等异常不阻塞启动：回退纯 env（老行为）
      this.logger.warn(`auth config load failed: ${(e as Error).message}`);
    }
    this.snapshot = next;
    this.loaded = true;
  }

  private envValue(key: AuthConfigKey): string {
    const env = (FIELD_MAP.get(key) as { env?: string } | undefined)?.env;
    return env ? (this.cfg.get<string>(env) || '').trim() : '';
  }
  /** env 配了 = 锁定，后台只读 */
  locked(key: AuthConfigKey): boolean { return !!this.envValue(key); }

  get(key: AuthConfigKey): string {
    return this.envValue(key) || this.snapshot.get(key) || '';
  }
  private boolValue(key: AuthConfigKey, fallback: boolean): boolean {
    const raw = this.snapshot.get(key);
    if (raw === '1' || raw === 'true') return true;
    if (raw === '0' || raw === 'false') return false;
    return fallback;
  }

  // ---- 各登录方式可用性（启用开关 + 必填齐全；回调地址自动拼，不算必填）----
  get oidcEnabled() {
    return this.boolValue('oidcEnabled',
      !!(this.get('oidcIssuer') && this.get('oidcClientId') && this.get('oidcClientSecret')));
  }
  get oidcConfigured() {
    return this.oidcEnabled
      && !!(this.get('oidcIssuer') && this.get('oidcClientId') && this.get('oidcClientSecret'));
  }
  get oidcDisplayName() { return this.get('oidcDisplayName').trim() || '统一账号'; }
  get googleEnabled() {
    return this.boolValue('googleEnabled', !!(this.get('googleClientId') && this.get('googleClientSecret')));
  }
  get googleConfigured() {
    return this.googleEnabled && !!(this.get('googleClientId') && this.get('googleClientSecret'));
  }
  get githubEnabled() {
    return this.boolValue('githubEnabled', !!(this.get('githubClientId') && this.get('githubClientSecret')));
  }
  get githubConfigured() {
    return this.githubEnabled && !!(this.get('githubClientId') && this.get('githubClientSecret'));
  }
  get opsWriteEnabled() {
    // OPS_WRITE_ENABLED 仅作首次初始值，后台保存后 DB 优先、不锁定；默认关
    return this.boolValue('opsWriteEnabled', this.cfg.get<string>('OPS_WRITE_ENABLED') === 'true');
  }
  get opsTerminalEnabled() {
    return this.boolValue('opsTerminalEnabled', this.cfg.get<string>('OPS_TERMINAL_ENABLED') === 'true');
  }
  get registerEnabled() {
    // REGISTER_ENABLED 仅作首次初始值（如飞牛安装向导默认关），后台保存后 DB 优先、不锁定
    const env = (this.cfg.get<string>('REGISTER_ENABLED') || '').trim();
    return this.boolValue('registerEnabled', env ? env === '1' || env === 'true' : true);
  }

  mailValues(overrides: Partial<MailValues> = {}): MailValues {
    const pick = (key: AuthConfigKey, override?: string) =>
      (override !== undefined && override !== '' ? override : this.get(key));
    return {
      smtpHost: pick('smtpHost', overrides.smtpHost),
      smtpPort: pick('smtpPort', overrides.smtpPort) || '587',
      smtpUser: pick('smtpUser', overrides.smtpUser),
      smtpPassword: pick('smtpPassword', overrides.smtpPassword),
      mailFrom: pick('mailFrom', overrides.mailFrom).replace(/^["']|["']$/g, ''),
      resendApiKey: pick('resendApiKey', overrides.resendApiKey),
    };
  }
  get mailConfigured() {
    const m = this.mailValues();
    return !!((m.smtpHost && m.smtpUser && m.smtpPassword && m.mailFrom)
      || (m.resendApiKey && m.mailFrom));
  }
  get emailCodeConfigured() {
    return this.mailConfigured && !!this.cfg.get<string>('EMAIL_CODE_SECRET');
  }

  /** 公开注入（首帧同步读）：只有开关与显示名称，绝不含密钥/地址 */
  publicConfig() {
    return {
      authOidcConfigured: this.oidcConfigured ? '1' : '0',
      authOidcName: this.oidcDisplayName,
      authGoogleConfigured: this.googleConfigured ? '1' : '0',
      authGithubConfigured: this.githubConfigured ? '1' : '0',
      authEmailConfigured: this.emailCodeConfigured ? '1' : '0',
      registerEnabled: this.registerEnabled ? '1' : '0',
      sshCredentialsEnabled: ['false', '0', 'no'].includes((this.cfg.get<string>('SSH_CREDENTIALS_ENABLED') || '').trim().toLowerCase()) ? '0' : '1',
    };
  }

  /** CSP 动态放行：OIDC Issuer origin（保存后下个请求即生效） */
  cspOrigins(): string[] {
    if (!this.oidcConfigured) return [];
    try { return [new URL(this.get('oidcIssuer')).origin]; } catch { return []; }
  }

  /** 回调地址：env 显式配了用 env，否则按当前访问域名自动拼（后台只读展示复制） */
  callbackUrls(origin: string) {
    const join = (envKey: string, path: string) =>
      (this.cfg.get<string>(envKey) || '').trim() || `${origin}${path}`;
    return {
      oidc: join('OIDC_REDIRECT_URI', '/api/auth/oidc/callback'),
      google: join('GOOGLE_CALLBACK_URL', '/api/auth/google/callback'),
      github: join('GITHUB_CALLBACK_URL', '/api/auth/github/callback'),
    };
  }

  /** 管理后台表单视图：secret 只回掩码；locked 项标注 env 锁定 */
  async adminView(origin: string) {
    await this.ensureLoaded();
    const fields: Record<string, { value: string; locked: boolean; set: boolean }> = {};
    for (const f of AUTH_CONFIG_FIELDS) {
      const value = this.get(f.key);
      fields[f.key] = {
        value: 'secret' in f && f.secret ? mask(value) : value,
        locked: this.locked(f.key),
        set: !!value,
      };
    }
    return {
      fields,
      enabled: {
        oidcEnabled: this.oidcEnabled, googleEnabled: this.googleEnabled,
        githubEnabled: this.githubEnabled, registerEnabled: this.registerEnabled,
        opsWriteEnabled: this.opsWriteEnabled, opsTerminalEnabled: this.opsTerminalEnabled,
      },
      configured: {
        oidc: this.oidcConfigured, google: this.googleConfigured,
        github: this.githubConfigured, mail: this.mailConfigured,
      },
      callbacks: this.callbackUrls(origin),
    };
  }

  private validate(key: AuthConfigKey, value: string) {
    if (value.length > 1000) throw new BadRequestException(`${key} 过长`);
    if (key === 'oidcIssuer' && value) {
      let url: URL;
      try { url = new URL(value); } catch { throw new BadRequestException('OIDC Issuer 不是合法 URL'); }
      if (url.protocol !== 'https:' && url.protocol !== 'http:')
        throw new BadRequestException('OIDC Issuer 必须是 http(s) 地址');
    }
    if (key === 'smtpPort' && value) {
      const port = Number(value);
      if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw new BadRequestException('SMTP 端口不合法');
    }
    if (key === 'oidcDisplayName' && value.length > 40)
      throw new BadRequestException('统一登录显示名称最长 40 字');
    if (key === 'mailFrom' && value && !/@/.test(value))
      throw new BadRequestException('发件人需包含邮箱地址');
  }

  /**
   * 保存后台表单：patch 只含要改的键。secret 传空串/不传 = 不改，
   * 传 null = 清除；非 secret 传空串/null = 清除（回默认）。
   * env 锁定的键拒绝修改。保存后刷新快照并通知失效缓存。
   */
  async save(patch: Record<string, string | boolean | null>) {
    await this.ensureLoaded();
    if (!this.configRepo || !this.secretRepo)
      throw apiError(HttpStatus.SERVICE_UNAVAILABLE, 'AUTH_CONFIG_UNAVAILABLE', '配置存储不可用');
    for (const [key, raw] of Object.entries(patch ?? {})) {
      const field = FIELD_MAP.get(key);
      if (!field) throw new BadRequestException(`未知配置项 ${key}`);
      if (this.locked(key as AuthConfigKey))
        throw new BadRequestException(`${key} 已由环境变量锁定，不能在后台修改`);
      const isSecret = 'secret' in field && field.secret;
      const isBool = 'bool' in field && field.bool;
      if (raw === null || raw === '') {
        if (isSecret && raw === '') continue; // secret 留空 = 不改
        if (isSecret) await this.secretRepo.delete({ key });
        else await this.configRepo.delete({ key });
        continue;
      }
      const value = isBool ? (raw === true || raw === '1' || raw === 'true' ? '1' : '0')
        : String(raw).trim();
      this.validate(key as AuthConfigKey, value);
      if (isSecret) {
        let enc: string;
        try {
          enc = encryptSecret(value, this.cfg.get<string>('MASTER_KEY'));
        } catch (e) {
          if (e instanceof MasterKeyError)
            throw apiError(HttpStatus.SERVICE_UNAVAILABLE, 'MASTER_KEY_NOT_CONFIGURED',
              '服务器未配置 MASTER_KEY，无法加密保存密钥（不会明文落库）');
          throw e;
        }
        const exist = await this.secretRepo.findOne({ where: { key } });
        if (exist) { exist.valueEnc = enc; await this.secretRepo.save(exist); }
        else await this.secretRepo.save(this.secretRepo.create({ key, valueEnc: enc }));
      } else {
        const exist = await this.configRepo.findOne({ where: { key } });
        if (exist) { exist.value = value; await this.configRepo.save(exist); }
        else await this.configRepo.save(this.configRepo.create({ key, value }));
      }
    }
    await this.reload();
    for (const fn of this.listeners) { try { fn(); } catch { /* 失效失败不挡保存 */ } }
  }

  /** OIDC discovery 测试：拉 Issuer 的 .well-known，校验关键端点 */
  async testOidc(issuerOverride?: string) {
    const issuer = (issuerOverride?.trim() || this.get('oidcIssuer')).replace(/\/$/, '');
    if (!issuer) throw new BadRequestException('请先填写 OIDC Issuer');
    let url: URL;
    try { url = new URL(issuer); } catch { throw new BadRequestException('OIDC Issuer 不是合法 URL'); }
    if (url.protocol !== 'https:' && url.protocol !== 'http:')
      throw new BadRequestException('OIDC Issuer 必须是 http(s) 地址');
    let body: Record<string, unknown> | null = null;
    try {
      const res = await this.fetchFn(`${issuer}/.well-known/openid-configuration`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      body = await res.json() as Record<string, unknown>;
    } catch (e) {
      throw apiError(HttpStatus.BAD_GATEWAY, 'OIDC_DISCOVERY_FAILED',
        `无法获取 OIDC discovery（${(e as Error).message}），请检查 Issuer 地址与网络`);
    }
    const endpoints = {
      authorization: String(body?.authorization_endpoint ?? ''),
      token: String(body?.token_endpoint ?? ''),
      userinfo: String(body?.userinfo_endpoint ?? ''),
    };
    if (!endpoints.authorization || !endpoints.token)
      throw apiError(HttpStatus.BAD_GATEWAY, 'OIDC_DISCOVERY_FAILED',
        'discovery 文档缺少 authorization/token 端点，不是标准 OIDC Issuer');
    return {
      ok: true,
      issuer: String(body?.issuer ?? issuer),
      endpoints,
      // 本站按 issuer 路径约定调用（/auth /token /me，Logto 风格）；
      // 端点不一致时提醒管理员核对 IdP 类型
      pathConvention: endpoints.authorization === `${issuer}/auth`
        && endpoints.token === `${issuer}/token`,
    };
  }
}
