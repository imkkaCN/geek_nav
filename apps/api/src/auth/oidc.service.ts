import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createHash, randomBytes } from 'crypto';
import { RedisService } from '../redis/redis.service';
import { apiError, notConfigured } from '../common/errors';
import { User } from '../entities';
import { AuthConfigService } from './auth-config.service';

export interface OidcProfile { sub: string; email: string; name?: string; picture?: string }
export interface OidcTokens { accessToken: string; refreshToken?: string; idToken?: string; expiresAt?: number }
export interface AccountProxyResult { status: number; body: unknown }

/** 与本地会话 TTL 一致（auth.service SESSION_TTL = 7 天）：token 不比会话活得久 */
const TOKEN_TTL_SEC = 7 * 24 * 3600;
// token 按本地会话隔离（键含会话 token 哈希）：同一账号多处登录时，
// 一处退出/refresh 轮换不能清掉或吊销另一处的账户中心 token，
// 否则首页登录态还在、点个人中心却 401 跳登录。无会话哈希时用旧键兼容。
const tokenKey = (userId: number, sessionHash?: string) =>
  sessionHash ? `oidc-tokens:${userId}:${sessionHash}` : `oidc-tokens:${userId}`;

/**
 * 通用 OIDC 单点登录（authorization code + PKCE S256），默认关闭：
 * 仅当 OIDC_ISSUER / OIDC_CLIENT_ID / OIDC_CLIENT_SECRET / OIDC_REDIRECT_URI
 * 全部配置时启用（自有部署接 Logto 等 IdP）；未配置时保持本地登录，
 * 接口明确 503 OIDC_NOT_CONFIGURED。state/nonce/code_verifier 存 Redis
 * 10 分钟一次性。回调换 token 后取 userinfo，要求已验证邮箱，
 * 由 AuthService 按邮箱映射本地用户（含 admin）。
 *
 * 原生账户中心：scope 另加 offline_access（拿 refresh token）+ identities
 * （Logto Account API 社交身份/Passkey 所需）；access/refresh token 按本地
 * userId 存 Redis（TTL 与会话一致，refresh 轮换），前端经 /auth/account/*
 * 白名单代理调用 IdP 的 /api/my-account 与 /api/verifications/*，token
 * 永不下发浏览器。无 token（旧会话/未走 OIDC 登录）返回
 * 401 OIDC_RELOGIN_REQUIRED，前端提示重新登录。
 */
@Injectable()
export class OidcService {
  fetchFn: typeof fetch = fetch;
  private refreshing = new Map<string, Promise<OidcTokens | null>>();
  private readonly logger = new Logger(OidcService.name);
  constructor(private redis: RedisService, private cfg: ConfigService,
    @InjectRepository(User) private users: Repository<User>,
    @Optional() private authConfig?: AuthConfigService) {}

  private conf(key: 'oidcIssuer' | 'oidcClientId' | 'oidcClientSecret', env: string) {
    return this.authConfig ? this.authConfig.get(key) : (this.cfg.get<string>(env) || '');
  }
  private issuer() { return this.conf('oidcIssuer', 'OIDC_ISSUER').replace(/\/$/, ''); }
  private clientId() { return this.conf('oidcClientId', 'OIDC_CLIENT_ID'); }
  private clientSecret() { return this.conf('oidcClientSecret', 'OIDC_CLIENT_SECRET'); }
  /** 回调：env 显式配了用 env，否则按当前访问域名自动拼 */
  private redirectUri(origin?: string) {
    return (this.cfg.get<string>('OIDC_REDIRECT_URI') || '').trim()
      || (origin ? `${origin}/api/auth/oidc/callback` : '');
  }
  /** IdP 站点根（Logto: issuer=https://auth.example/oidc → https://auth.example） */
  private origin() {
    try { return new URL(this.issuer()).origin; } catch { return null; }
  }
  get accountUrl() {
    if (!this.configured) return null;
    const origin = this.origin();
    return origin ? `${origin}/account` : null;
  }
  get configured() {
    return this.authConfig ? this.authConfig.oidcConfigured
      : !!(this.issuer() && this.clientId() && this.clientSecret());
  }
  private requireConfigured() {
    if (!this.configured)
      throw notConfigured('OIDC_NOT_CONFIGURED', '统一账号登录未配置或未启用（管理后台「站点设置」可配）');
  }

  async authorizeUrl(redirect?: string, stepUp = false, forgotPassword = false, origin?: string): Promise<string> {
    this.requireConfigured();
    const state = randomBytes(24).toString('hex');
    const nonce = randomBytes(24).toString('hex');
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    // 只允许站内路径回跳，防开放重定向
    const safeRedirect = redirect && /^\/(?![/\\])/.test(redirect) ? redirect : undefined;
    await this.redis.set(`oidc-state:${state}`, JSON.stringify({ nonce, verifier, redirect: safeRedirect }), 600);
    const params = new URLSearchParams({
      client_id: this.clientId(),
      redirect_uri: this.redirectUri(origin),
      response_type: 'code',
      scope: 'openid email profile offline_access identities',
      state, nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      // 敏感操作（绑定社交账号等）IdP 要求 10 分钟内认证过；普通 SSO
      // 无感回跳不刷新 auth_time，点「重新登录」也过不了。stepUp 用
      // max_age=0 强制 IdP 重新认证，拿到新鲜 auth_time。
      ...(stepUp ? { max_age: '0' } : {}),
      // offline_access 必须带 prompt=consent 才发 refresh token
      // （OIDC Core / Logto 实测：只给 scope 时 refresh_token 为空，
      // access token 1 小时过期后账户中心必 401 要求重新登录）
      prompt: 'consent',
      // 忘记密码入口直达 IdP 重置页（Logto first_screen，非 Logto IdP 忽略未知参数）；
      // 重置完 IdP 回到登录流程，成功后仍走本回调回本站。
      ...(forgotPassword ? { first_screen: 'reset_password' } : {}),
    });
    return `${this.issuer()}/auth?${params}`;
  }

  private async tokenRequest(form: Record<string, string>): Promise<OidcTokens | null> {
    try {
      const res = await this.fetchFn(`${this.issuer()}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: this.clientId(),
          client_secret: this.clientSecret(),
          ...form,
        }),
      });
      if (!res.ok) return null;
      const token = await res.json() as {
        access_token?: string; refresh_token?: string; id_token?: string; expires_in?: number;
      };
      if (!token.access_token) return null;
      return {
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        idToken: token.id_token,
        expiresAt: token.expires_in ? Date.now() + token.expires_in * 1000 : undefined,
      };
    } catch { return null; }
  }

  async handleCallback(code: string | undefined, state: string | undefined, origin?: string):
    Promise<{ profile: OidcProfile; redirect?: string; tokens: OidcTokens }> {
    this.requireConfigured();
    if (!code || !state) throw apiError(HttpStatus.BAD_REQUEST, 'OIDC_CALLBACK_INVALID', '单点登录回调参数缺失');
    const raw = await this.redis.get(`oidc-state:${state}`);
    if (!raw) throw apiError(HttpStatus.BAD_REQUEST, 'OIDC_STATE_INVALID', '单点登录状态已过期，请重试');
    const { verifier, redirect } = JSON.parse(raw) as { nonce: string; verifier: string; redirect?: string };
    const tokens = await this.tokenRequest({
      code,
      redirect_uri: this.redirectUri(origin),
      grant_type: 'authorization_code',
      code_verifier: verifier,
    });
    if (!tokens) throw apiError(HttpStatus.BAD_GATEWAY, 'OIDC_FAILED', '单点登录失败，请稍后再试');
    let info: { sub?: string; email?: string; email_verified?: boolean; name?: string; picture?: string } | null;
    try {
      const res = await this.fetchFn(`${this.issuer()}/me`, {
        headers: { Authorization: `Bearer ${tokens.accessToken}` },
      });
      if (!res.ok) throw new Error(`userinfo ${res.status}`);
      info = await res.json();
    } catch {
      throw apiError(HttpStatus.BAD_GATEWAY, 'OIDC_FAILED', '单点登录失败，请稍后再试');
    }
    if (!info?.sub || !info.email || info.email_verified !== true)
      throw apiError(HttpStatus.BAD_REQUEST, 'OIDC_EMAIL_UNVERIFIED', '单点登录账号邮箱未验证，无法登录');
    await this.redis.del(`oidc-state:${state}`);
    return {
      profile: { sub: info.sub, email: info.email.toLowerCase(), name: info.name, picture: info.picture },
      redirect: redirect && /^\/(?![/\\])/.test(redirect) ? redirect : undefined,
      tokens,
    };
  }

  // ---- 账户中心 token 存取 / 代理 ----

  async saveTokens(userId: number, tokens: OidcTokens, sessionHash?: string) {
    await this.redis.set(tokenKey(userId, sessionHash), JSON.stringify(tokens), TOKEN_TTL_SEC);
  }
  async clearTokens(userId: number, sessionHash?: string) { await this.redis.del(tokenKey(userId, sessionHash)); }
  /**
   * RP 发起登出：只清本地会话不够，IdP 会话还在时跳登录页会无感登回
   * （用户反馈「退出不了」）。返回 IdP end_session 地址，前端整页跳转，
   * IdP 注销后回跳本站首页（须在 IdP 应用里登记 postLogoutRedirectUris）。
   * 未配置 OIDC 返回 null，前端回首页即可。旧会话没存 id_token 时先
   * refresh 一次补拿，拿不到也照样跳（IdP 可能多一步确认）。
   */
  async endSessionUrl(userId: number, sessionHash?: string, origin?: string): Promise<string | null> {
    if (!this.configured) return null;
    let tokens = await this.loadTokens(userId, sessionHash);
    if (tokens && !tokens.idToken && tokens.refreshToken)
      tokens = (await this.refreshTokens(userId, tokens, sessionHash)) ?? tokens;
    let postLogout = '/';
    try { postLogout = `${new URL(this.redirectUri(origin)).origin}/`; } catch { /* 配置异常回首页 */ }
    const params = new URLSearchParams({
      client_id: this.clientId(),
      post_logout_redirect_uri: postLogout,
    });
    if (tokens?.idToken) params.set('id_token_hint', tokens.idToken);
    return `${this.issuer()}/session/end?${params}`;
  }
  private async loadTokens(userId: number, sessionHash?: string): Promise<OidcTokens | null> {
    // 会话键没有时回退旧的用户键（升级前已登录的会话免重新登录）
    const raw = await this.redis.get(tokenKey(userId, sessionHash))
      ?? (sessionHash ? await this.redis.get(tokenKey(userId)) : null);
    if (!raw) return null;
    try {
      const t = JSON.parse(raw) as OidcTokens;
      return t.accessToken ? t : null;
    } catch { return null; }
  }
  private reloginRequired(message = '账户中心需要重新登录后使用') {
    return apiError(HttpStatus.UNAUTHORIZED, 'OIDC_RELOGIN_REQUIRED', message);
  }

  /** refresh 轮换：并发请求（个人中心同时拉资料+Passkey）共用同一次，
   *  避免同一 refresh token 被用两次、失败的一方把新 token 清掉。
   *  失败时若 Redis 里已有更新的 token（另一请求刚轮换/刚重新登录），
   *  用新的，不清。 */
  private async refreshTokens(userId: number, tokens: OidcTokens, sessionHash?: string): Promise<OidcTokens | null> {
    if (!tokens.refreshToken) return null;
    const key = `${tokenKey(userId, sessionHash)}:${tokens.refreshToken}`;
    const inflight = this.refreshing.get(key);
    if (inflight) return inflight;
    const run = (async (): Promise<OidcTokens | null> => {
      const next = await this.tokenRequest({
        grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken!,
      });
      if (!next) {
        const stored = await this.loadTokens(userId, sessionHash);
        if (stored && stored.accessToken !== tokens.accessToken) return stored;
        await this.clearTokens(userId, sessionHash);
        return null;
      }
      const merged: OidcTokens = { ...next, refreshToken: next.refreshToken ?? tokens.refreshToken, idToken: next.idToken ?? tokens.idToken };
      await this.saveTokens(userId, merged, sessionHash);
      return merged;
    })().finally(() => { this.refreshing.delete(key); });
    this.refreshing.set(key, run);
    return run;
  }

  private async callAccountApi(method: string, path: string, accessToken: string, body?: unknown) {
    const res = await this.fetchFn(`${this.origin()}/api/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text().catch(() => '');
    let parsed: unknown = null;
    if (text) { try { parsed = JSON.parse(text); } catch { parsed = { message: text }; } }
    return { status: res.status, body: parsed };
  }

  /**
   * 白名单代理到 IdP Account API（path 不带 /api 前缀，如 my-account、
   * verifications/social）。access token 过期先 refresh；IdP 回 401 且非
   * 敏感操作被拒（verification_record.permission_denied 需重新登录确认
   * 身份，refresh 解决不了）时 refresh 后重试一次。IdP 的状态码与
   * { code, message } 原样透传，前端按 code 分支。
   */
  async accountProxy(user: User, method: string, path: string, body?: unknown, sessionHash?: string): Promise<AccountProxyResult> {
    this.requireConfigured();
    if (!this.origin()) throw apiError(HttpStatus.BAD_GATEWAY, 'OIDC_FAILED', '单点登录配置无效');
    let tokens = await this.loadTokens(user.id, sessionHash);
    if (!tokens) throw this.reloginRequired();
    if (tokens.expiresAt && tokens.expiresAt < Date.now() + 60_000) {
      tokens = (await this.refreshTokens(user.id, tokens, sessionHash)) ?? tokens;
    }
    let result: AccountProxyResult;
    try {
      result = await this.callAccountApi(method, path, tokens.accessToken, body);
    } catch {
      throw apiError(HttpStatus.BAD_GATEWAY, 'OIDC_FAILED', '账户服务暂时不可用，请稍后再试');
    }
    const code = (result.body as { code?: string } | null)?.code;
    if (result.status === 401 && code !== 'verification_record.permission_denied') {
      const refreshed = await this.refreshTokens(user.id, tokens, sessionHash);
      if (!refreshed) throw this.reloginRequired('登录状态已过期，请重新登录');
      try {
        result = await this.callAccountApi(method, path, refreshed.accessToken, body);
      } catch {
        throw apiError(HttpStatus.BAD_GATEWAY, 'OIDC_FAILED', '账户服务暂时不可用，请稍后再试');
      }
      if (result.status === 401
        && (result.body as { code?: string } | null)?.code !== 'verification_record.permission_denied') {
        await this.clearTokens(user.id, sessionHash);
        throw this.reloginRequired('登录状态已过期，请重新登录');
      }
    }
    if (result.status >= 200 && result.status < 300) await this.syncLocalProfile(user, method, path, body);
    return result;
  }

  /**
   * 反向回填：IdP 资料为空、本地却有昵称/头像时写回 IdP。
   * 典型场景：用户在 IdP 新注册（邮箱验证码，name/avatar 为空），
   * 邮箱匹配到本地老账号（早年社交登录留下的昵称/头像），登录同步
   * 空值保留本地 → nav 有头像、auth 后台没有，两边不一致。
   * 只回填有意义的值：昵称不是邮箱前缀/默认名，头像是 http(s) 外链
   * （本地上传的 /uploads 路径 IdP 读不到，不回填）。失败不挡登录，
   * 下次登录再试。须在 saveTokens 之后调用（走 Account API 代理）。
   */
  async backfillProfile(
    user: Pick<User, 'id' | 'nickname' | 'avatarUrl'>, profile: OidcProfile, sessionHash?: string,
  ): Promise<void> {
    const patch: { name?: string; avatar?: string } = {};
    const nickname = user.nickname?.trim();
    if (!profile.name?.trim() && nickname
      && nickname !== profile.email.split('@')[0] && nickname !== 'GeekNav 用户')
      patch.name = nickname.slice(0, 64);
    const avatar = user.avatarUrl?.trim();
    if (!profile.picture?.trim() && avatar && /^https?:\/\//.test(avatar))
      patch.avatar = avatar.slice(0, 512);
    if (!patch.name && !patch.avatar) return;
    try {
      // accountProxy 只用 user.id + 同步回本地字段，公开形状足够
      const { status } = await this.accountProxy(user as User, 'PATCH', 'my-account', patch, sessionHash);
      if (status < 200 || status >= 300)
        this.logger.warn(`backfill profile for user ${user.id} rejected: ${status}`);
    } catch (e) {
      this.logger.warn(`backfill profile for user ${user.id} failed: ${(e as Error).message}`);
    }
  }

  /** 资料/邮箱在 IdP 改完后同步本地 nickname/avatarUrl/email（本地展示与登录映射靠它） */
  private async syncLocalProfile(user: User, method: string, path: string, body: unknown) {
    const b = (body ?? {}) as Record<string, unknown>;
    try {
      if (method === 'PATCH' && path === 'my-account') {
        let changed = false;
        if (typeof b.name === 'string' && b.name.trim()) {
          user.nickname = b.name.trim().slice(0, 64); changed = true;
        }
        if (b.avatar === null || typeof b.avatar === 'string') {
          user.avatarUrl = typeof b.avatar === 'string' && b.avatar.trim()
            ? b.avatar.trim().slice(0, 512) : null;
          changed = true;
        }
        if (changed) await this.users.save(user);
      } else if (method === 'POST' && path === 'my-account/primary-email'
        && typeof b.email === 'string' && b.email.trim()) {
        const email = b.email.trim().toLowerCase();
        const taken = await this.users.findOne({ where: { email } });
        if (!taken || taken.id === user.id) {
          user.email = email;
          await this.users.save(user);
        } else {
          this.logger.warn(`user ${user.id} primary email changed at IdP but local email taken by user ${taken.id}, skip sync`);
        }
      }
    } catch (e) {
      // 同步失败不回滚 IdP 已成功的修改，下次 OIDC 登录会再同步昵称/头像
      this.logger.warn(`sync local profile for user ${user.id} failed: ${(e as Error).message}`);
    }
  }

  /**
   * 当前会话认证新鲜度：IdP 敏感操作要求 auth_time 在 10 分钟内
   * （Logto maximumAuthenticationAgeInSeconds 默认 600）。id_token 是
   * 服务端存的，只解 payload 看 auth_time，不验签（不作鉴权依据，
   * 只决定前端要不要先 step-up，免得绑到一半被拒）。
   */
  async authFreshness(userId: number, sessionHash?: string): Promise<{ fresh: boolean; authAgeSec: number | null }> {
    const tokens = await this.loadTokens(userId, sessionHash);
    if (!tokens?.idToken) return { fresh: false, authAgeSec: null };
    try {
      const payload = JSON.parse(
        Buffer.from(tokens.idToken.split('.')[1], 'base64url').toString('utf8'),
      ) as { auth_time?: number };
      if (typeof payload.auth_time !== 'number') return { fresh: false, authAgeSec: null };
      const age = Math.floor(Date.now() / 1000) - payload.auth_time;
      return { fresh: age >= 0 && age < 540, authAgeSec: age };
    } catch { return { fresh: false, authAgeSec: null }; }
  }

  /** 登录页社交连接器配置（connectorId/target/logo），公开配置经后端转发免 CORS */
  async signInExperience(): Promise<AccountProxyResult> {
    this.requireConfigured();
    if (!this.origin()) throw apiError(HttpStatus.BAD_GATEWAY, 'OIDC_FAILED', '单点登录配置无效');
    try {
      const res = await this.fetchFn(`${this.origin()}/api/.well-known/sign-in-exp`);
      const body = await res.json().catch(() => null) as
        { socialConnectors?: { id: string; target: string }[] } | null;
      // GitHub OAuth App 只有一个回调位：登录连接器的回调在 IdP 域名，
      // 账户中心绑定要回本站 /profile，必须用另一个 OAuth App + 另一个
      // IdP 连接器（不启用登录，只供绑定）。配了就把绑定用的 github
      // connectorId 换成它；Google 可加多个回调，不需要。
      const bindGithubId = this.cfg.get<string>('OIDC_ACCOUNT_GITHUB_CONNECTOR_ID');
      if (bindGithubId && body?.socialConnectors) {
        // 绑定连接器 target 为 github-account（与登录连接器区分，
        // 否则 IdP 后台报同 Target 警告）；绑定身份也存这个 target
        for (const c of body.socialConnectors) if (c.target === 'github') {
          c.id = bindGithubId;
          c.target = 'github-account';
        }
      }
      return { status: res.status, body };
    } catch {
      throw apiError(HttpStatus.BAD_GATEWAY, 'OIDC_FAILED', '账户服务暂时不可用，请稍后再试');
    }
  }
}
