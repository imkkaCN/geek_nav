import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { RedisService } from '../redis/redis.service';
import { apiError, notConfigured } from '../common/errors';
import { makeOAuthFetch, OAuthFetch, OAuthResponse } from './oauth-http';
import { AuthConfigService } from './auth-config.service';

export interface GoogleProfile { sub: string; email: string; name?: string; picture?: string }

/**
 * Google OAuth（authorization code）：密钥只读 env
 * GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_CALLBACK_URL，
 * 任一缺失时明确 503 GOOGLE_NOT_CONFIGURED，不假装可用。
 * state 存 Redis（10 分钟、一次性）防 CSRF；回调换 token 后取 userinfo，
 * 要求 email_verified。真实 Google 联调未做（无密钥），逻辑以单测 mock fetch 覆盖。
 */
@Injectable()
export class GoogleService {
  /** 测试可注入 fake fetch */
  fetchFn: OAuthFetch;
  constructor(private redis: RedisService, private cfg: ConfigService,
    @Optional() private authConfig?: AuthConfigService) {
    this.fetchFn = makeOAuthFetch(cfg.get<string>('OAUTH_PROXY_URL') || cfg.get<string>('HTTPS_PROXY'));
  }

  private clientId() {
    return this.authConfig ? this.authConfig.get('googleClientId') : (this.cfg.get<string>('GOOGLE_CLIENT_ID') || '');
  }
  private clientSecret() {
    return this.authConfig ? this.authConfig.get('googleClientSecret') : (this.cfg.get<string>('GOOGLE_CLIENT_SECRET') || '');
  }
  /** 回调：env 显式配了用 env，否则按当前访问域名自动拼 */
  private callbackUrl(origin?: string) {
    return (this.cfg.get<string>('GOOGLE_CALLBACK_URL') || '').trim()
      || (origin ? `${origin}/api/auth/google/callback` : '');
  }
  get configured() {
    return this.authConfig ? this.authConfig.googleConfigured
      : !!(this.clientId() && this.clientSecret());
  }
  private requireConfigured() {
    if (!this.configured)
      throw notConfigured('GOOGLE_NOT_CONFIGURED', `Google 登录未配置或未启用（管理后台「站点设置」可配）`);
  }

  async authorizeUrl(origin?: string): Promise<string> {
    this.requireConfigured();
    const state = randomBytes(24).toString('hex');
    await this.redis.set(`google-state:${state}`, '1', 600);
    const params = new URLSearchParams({
      client_id: this.clientId(),
      redirect_uri: this.callbackUrl(origin),
      response_type: 'code',
      scope: 'openid email profile',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  }

  async handleCallback(code: string | undefined, state: string | undefined, origin?: string): Promise<GoogleProfile> {
    this.requireConfigured();
    if (!code || !state) throw apiError(HttpStatus.BAD_REQUEST, 'GOOGLE_CALLBACK_INVALID', 'Google 回调参数缺失');
    const ok = await this.redis.get(`google-state:${state}`);
    // 成功后才删：CDN 对超时/502 回调会重试，提前删会让重试报 STATE_INVALID 掩盖真因
    if (!ok) throw apiError(HttpStatus.BAD_REQUEST, 'GOOGLE_STATE_INVALID', 'Google 登录状态已过期，请重试');

    let tokenRes: OAuthResponse;
    try {
      tokenRes = await this.fetchFn('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: this.clientId(),
          client_secret: this.clientSecret(),
          redirect_uri: this.callbackUrl(origin),
          grant_type: 'authorization_code',
        }),
      });
    } catch {
      throw apiError(HttpStatus.BAD_GATEWAY, 'GOOGLE_OAUTH_FAILED', 'Google 登录失败，请稍后再试');
    }
    if (!tokenRes.ok) throw apiError(HttpStatus.BAD_GATEWAY, 'GOOGLE_OAUTH_FAILED', 'Google 登录失败，请稍后再试');
    const token = (await tokenRes.json().catch(() => null)) as { access_token?: string } | null;
    if (!token?.access_token) throw apiError(HttpStatus.BAD_GATEWAY, 'GOOGLE_OAUTH_FAILED', 'Google 登录失败，请稍后再试');

    let infoRes: OAuthResponse;
    try {
      infoRes = await this.fetchFn('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${token.access_token}` },
      });
    } catch {
      throw apiError(HttpStatus.BAD_GATEWAY, 'GOOGLE_OAUTH_FAILED', 'Google 登录失败，请稍后再试');
    }
    if (!infoRes.ok) throw apiError(HttpStatus.BAD_GATEWAY, 'GOOGLE_OAUTH_FAILED', 'Google 登录失败，请稍后再试');
    const info = (await infoRes.json().catch(() => null)) as
      { sub?: string; email?: string; email_verified?: boolean; name?: string; picture?: string } | null;
    if (!info?.sub || !info.email || info.email_verified !== true)
      throw apiError(HttpStatus.BAD_REQUEST, 'GOOGLE_EMAIL_UNVERIFIED', 'Google 账号邮箱未验证，无法登录');
    await this.redis.del(`google-state:${state}`); // 一次性：成功即消费
    return { sub: info.sub, email: info.email.toLowerCase(), name: info.name, picture: info.picture };
  }
}
