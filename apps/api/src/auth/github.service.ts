import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { RedisService } from '../redis/redis.service';
import { apiError, notConfigured } from '../common/errors';
import { makeOAuthFetch, OAuthFetch, OAuthResponse } from './oauth-http';

export interface GithubProfile { id: string; login: string; email: string | null; name?: string; avatar?: string }

/**
 * GitHub OAuth（authorization code）：密钥只读 env
 * GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET / GITHUB_CALLBACK_URL，
 * 任一缺失时明确 503 GITHUB_NOT_CONFIGURED，不假装可用。
 * state 存 Redis（10 分钟、一次性）防 CSRF；回调换 token 后取 /user 与
 * /user/emails（只认 primary+verified 邮箱关联已有账号，无邮箱也可建号）。
 */
@Injectable()
export class GithubService {
  fetchFn: OAuthFetch;
  constructor(private redis: RedisService, private cfg: ConfigService) {
    this.fetchFn = makeOAuthFetch(cfg.get<string>('OAUTH_PROXY_URL') || cfg.get<string>('HTTPS_PROXY'));
  }

  get configured() {
    return !!(
      this.cfg.get<string>('GITHUB_CLIENT_ID') &&
      this.cfg.get<string>('GITHUB_CLIENT_SECRET') &&
      this.cfg.get<string>('GITHUB_CALLBACK_URL')
    );
  }
  private requireConfigured() {
    if (!this.configured) {
      const missing = ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GITHUB_CALLBACK_URL']
        .filter((k) => !this.cfg.get<string>(k));
      throw notConfigured('GITHUB_NOT_CONFIGURED', `GitHub 登录未配置（缺 ${missing.join('/')}）`);
    }
  }

  async authorizeUrl(): Promise<string> {
    this.requireConfigured();
    const state = randomBytes(24).toString('hex');
    await this.redis.set(`github-state:${state}`, '1', 600);
    const params = new URLSearchParams({
      client_id: this.cfg.get<string>('GITHUB_CLIENT_ID')!,
      redirect_uri: this.cfg.get<string>('GITHUB_CALLBACK_URL')!,
      scope: 'read:user user:email',
      state,
    });
    return `https://github.com/login/oauth/authorize?${params}`;
  }

  async handleCallback(code: string | undefined, state: string | undefined): Promise<GithubProfile> {
    this.requireConfigured();
    if (!code || !state) throw apiError(HttpStatus.BAD_REQUEST, 'GITHUB_CALLBACK_INVALID', 'GitHub 回调参数缺失');
    const ok = await this.redis.get(`github-state:${state}`);
    // 成功后才删：CDN 对超时/502 回调会重试，提前删会让重试报 STATE_INVALID 掩盖真因
    if (!ok) throw apiError(HttpStatus.BAD_REQUEST, 'GITHUB_STATE_INVALID', 'GitHub 登录状态已过期，请重试');

    let tokenRes: OAuthResponse;
    try {
      tokenRes = await this.fetchFn('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          code,
          client_id: this.cfg.get<string>('GITHUB_CLIENT_ID')!,
          client_secret: this.cfg.get<string>('GITHUB_CLIENT_SECRET')!,
          redirect_uri: this.cfg.get<string>('GITHUB_CALLBACK_URL')!,
        }),
      });
    } catch {
      throw apiError(HttpStatus.BAD_GATEWAY, 'GITHUB_OAUTH_FAILED', 'GitHub 登录失败，请稍后再试');
    }
    if (!tokenRes.ok) throw apiError(HttpStatus.BAD_GATEWAY, 'GITHUB_OAUTH_FAILED', 'GitHub 登录失败，请稍后再试');
    const token = (await tokenRes.json().catch(() => null)) as { access_token?: string } | null;
    if (!token?.access_token) throw apiError(HttpStatus.BAD_GATEWAY, 'GITHUB_OAUTH_FAILED', 'GitHub 登录失败，请稍后再试');
    const headers = { Authorization: `Bearer ${token.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'GeekNav' };

    let userRes: OAuthResponse;
    try {
      userRes = await this.fetchFn('https://api.github.com/user', { headers });
    } catch {
      throw apiError(HttpStatus.BAD_GATEWAY, 'GITHUB_OAUTH_FAILED', 'GitHub 登录失败，请稍后再试');
    }
    if (!userRes.ok) throw apiError(HttpStatus.BAD_GATEWAY, 'GITHUB_OAUTH_FAILED', 'GitHub 登录失败，请稍后再试');
    const info = (await userRes.json().catch(() => null)) as
      { id?: number; login?: string; name?: string; avatar_url?: string; email?: string | null } | null;
    if (!info?.id || !info.login)
      throw apiError(HttpStatus.BAD_GATEWAY, 'GITHUB_OAUTH_FAILED', 'GitHub 登录失败，请稍后再试');
    await this.redis.del(`github-state:${state}`); // 一次性：成功即消费

    // 邮箱只认 primary + verified，避免拿未验证邮箱关联他人账号
    let email: string | null = null;
    try {
      const emailsRes = await this.fetchFn('https://api.github.com/user/emails', { headers });
      if (emailsRes.ok) {
        const emails = (await emailsRes.json().catch(() => [])) as
          Array<{ email?: string; primary?: boolean; verified?: boolean }>;
        const hit = emails.find((e) => e.primary && e.verified && e.email)
          ?? emails.find((e) => e.verified && e.email);
        if (hit?.email) email = hit.email.toLowerCase();
      }
    } catch { /* 无邮箱也可无感建号 */ }

    return { id: String(info.id), login: info.login, email, name: info.name ?? undefined, avatar: info.avatar_url };
  }
}
