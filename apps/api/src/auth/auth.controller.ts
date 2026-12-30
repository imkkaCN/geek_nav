import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { EmailCodeService } from './email-code.service';
import { GoogleService } from './google.service';
import { GithubService } from './github.service';
import { PasskeyService } from './passkey.service';
import { OidcService } from './oidc.service';
import { EmailLoginDto, LoginDto, RegisterDto, ResetPasswordDto, SendCodeDto } from './dto';
import { CurrentUser, RequireAuth, Roles, SESSION_COOKIE, SessionHash, publicUser } from '../common/auth.guard';
import { AuthConfigService, MailValues } from './auth-config.service';
import { MailerService } from './mailer.service';
import { publicOrigin } from '../common/request-origin';
import { sha256Hex } from '../common/crypto';
import { User } from '../entities';

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService, private emailCode: EmailCodeService,
    private googleSvc: GoogleService, private githubSvc: GithubService,
    private passkeySvc: PasskeyService, private oidcSvc: OidcService, private cfg: ConfigService,
    private authConfig: AuthConfigService, private mailer: MailerService) {}

  /** 登录方式可用性（前端禁用未配置项）；只回布尔与显示名称，不回任何密钥信息 */
  @Get('providers')
  async providers() {
    await this.authConfig.ensureLoaded();
    return this.auth.providers();
  }

  // ---- 登录/发信配置（管理后台站点设置；secret 只回掩码）----
  @Get('admin/config') @Roles('admin')
  adminConfig(@Req() req: Request) { return this.authConfig.adminView(publicOrigin(req)); }
  @Put('admin/config') @Roles('admin') @HttpCode(200)
  async saveAdminConfig(@Body() body: Record<string, string | boolean | null>, @Req() req: Request) {
    await this.authConfig.save(body ?? {});
    return this.authConfig.adminView(publicOrigin(req));
  }
  @Post('admin/config/test-oidc') @Roles('admin') @HttpCode(200)
  testOidc(@Body() body: { issuer?: string }) { return this.authConfig.testOidc(body?.issuer); }
  @Post('admin/config/test-mail') @Roles('admin') @HttpCode(200)
  async testMail(@CurrentUser() me: User, @Body() body: { to?: string; values?: Partial<MailValues> }) {
    const to = (body?.to || me.email || '').trim();
    if (!/^\S+@\S+\.\S+$/.test(to)) throw new BadRequestException('请填写测试收件邮箱');
    const { via } = await this.mailer.sendTest(to, body?.values ?? {});
    return { ok: true, via, to };
  }

  @Post('logout') @HttpCode(200)
  async logout(@CurrentUser() me: User | null, @SessionHash() sessionHash: string | undefined, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    // 先算 IdP 注销地址（要用存的 id_token），再清本地会话与 token
    const redirectUrl = me ? await this.oidcSvc.endSessionUrl(me.id, sessionHash, publicOrigin(req)).catch(() => null) : null;
    await this.auth.destroySession(req.cookies?.[SESSION_COOKIE]);
    if (me) await this.oidcSvc.clearTokens(me.id, sessionHash); // 只清本会话的 token，不影响同账号其他登录
    res.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax',
      secure: this.cfg.get<string>('COOKIE_SECURE') === 'true' });
    return { ok: true, redirectUrl };
  }
  @Get('me') @RequireAuth()
  me(@CurrentUser() me: User) { return { user: publicUser(me) }; }

  // ---- 邮箱+密码注册（无 SMTP/OAuth 时也能建号；成功即建会话自动登录）----
  @Post('register') @HttpCode(200)
  async register(@Body() dto: RegisterDto, @CurrentUser() me: User | null,
    @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { user, token } = await this.auth.register(dto, me, req.ip ?? 'unknown');
    res.cookie(SESSION_COOKIE, token, this.auth.cookieOpts());
    return { user };
  }

  // ---- 邮箱+密码（管理员首启账号 / 已设密码用户；无 SMTP/OAuth 也能登）----
  @Post('password/login') @HttpCode(200)
  async passwordLogin(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { user, token } = await this.auth.login(dto, req.ip ?? 'unknown');
    res.cookie(SESSION_COOKIE, token, this.auth.cookieOpts());
    return { user };
  }

  // ---- 邮箱验证码：未配置（RESEND_API_KEY/MAIL_FROM/EMAIL_CODE_SECRET）明确 503 + EMAIL_NOT_CONFIGURED ----
  @Post('email/send-code') @HttpCode(200)
  sendCode(@Body() dto: SendCodeDto, @Req() req: Request) {
    return this.emailCode.send(dto.email, req.ip ?? 'unknown');
  }
  @Post('email/login') @HttpCode(200)
  async emailLogin(@Body() dto: EmailLoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { user, token } = await this.auth.loginByEmailCode(dto.email, dto.code, req.ip ?? 'unknown');
    res.cookie(SESSION_COOKIE, token, this.auth.cookieOpts());
    return { user };
  }
  /** 本地账号绑定/换绑邮箱：先发验证码到新邮箱，再带码确认（无邮箱账号也能绑） */
  @Post('email/bind') @RequireAuth() @HttpCode(200)
  bindEmail(@CurrentUser() me: User, @Body() dto: EmailLoginDto, @Req() req: Request) {
    return this.auth.bindEmail(me, dto.email, dto.code, req.ip ?? 'unknown');
  }
  /** 忘记密码（本地登录）：邮箱验证码重置；OIDC 时前端跳 IdP 重置页，不走这里 */
  @Post('password/reset') @HttpCode(200)
  resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request) {
    return this.auth.resetPasswordByEmailCode(
      dto.email, dto.code, dto.password, dto.confirmPassword, req.ip ?? 'unknown');
  }

  // ---- Google OAuth：未配置明确 503 + GOOGLE_NOT_CONFIGURED（JSON，不假装跳转） ----
  @Get('google')
  async google(@Req() req: Request, @Res() res: Response) {
    res.redirect(302, await this.googleSvc.authorizeUrl(publicOrigin(req)));
  }
  @Get('google/callback')
  async googleCallback(@Query('code') code: string | undefined, @Query('state') state: string | undefined, @Req() req: Request, @Res() res: Response) {
    const profile = await this.googleSvc.handleCallback(code, state, publicOrigin(req));
    const { token } = await this.auth.loginByGoogle(profile);
    res.cookie(SESSION_COOKIE, token, this.auth.cookieOpts());
    res.redirect(302, this.cfg.get<string>('GOOGLE_SUCCESS_REDIRECT') || '/');
  }

  // ---- GitHub OAuth（无感建号）：未配置明确 503 + GITHUB_NOT_CONFIGURED ----
  @Get('github')
  async github(@Req() req: Request, @Res() res: Response) {
    res.redirect(302, await this.githubSvc.authorizeUrl(publicOrigin(req)));
  }
  @Get('github/callback')
  async githubCallback(@Query('code') code: string | undefined, @Query('state') state: string | undefined, @Req() req: Request, @Res() res: Response) {
    const profile = await this.githubSvc.handleCallback(code, state, publicOrigin(req));
    const { token } = await this.auth.loginByGithub(profile);
    res.cookie(SESSION_COOKIE, token, this.auth.cookieOpts());
    res.redirect(302, this.cfg.get<string>('GITHUB_SUCCESS_REDIRECT') || '/');
  }

  // ---- OIDC 单点登录（开关：配齐 OIDC_* 才启用，默认本地登录；未配置 503）----
  @Get('oidc')
  async oidc(@Query('redirect') redirect: string | undefined,
    @Query('stepup') stepup: string | undefined,
    @Query('forgot') forgot: string | undefined, @Req() req: Request, @Res() res: Response) {
    res.redirect(302, await this.oidcSvc.authorizeUrl(redirect, stepup === '1', forgot === '1', publicOrigin(req)));
  }
  @Get('oidc/callback')
  async oidcCallback(@Query('code') code: string | undefined, @Query('state') state: string | undefined, @Req() req: Request, @Res() res: Response) {
    const { profile, redirect, tokens } = await this.oidcSvc.handleCallback(code, state, publicOrigin(req));
    const { user, token } = await this.auth.loginByOidc(profile);
    // 账户中心代理用：access/refresh token 只存服务端 Redis，不下发浏览器
    await this.oidcSvc.saveTokens(user.id, tokens, sha256Hex(token));
    // IdP 资料为空而本地有昵称/头像（新注册匹配老账号）时回填 IdP，
    // 免得 nav 有头像、auth 没有；失败不挡登录
    await this.oidcSvc.backfillProfile(user, profile, sha256Hex(token));
    res.cookie(SESSION_COOKIE, token, this.auth.cookieOpts());
    res.redirect(302, redirect || this.cfg.get<string>('OIDC_SUCCESS_REDIRECT') || '/');
  }

  // ---- 原生账户中心：白名单代理 IdP Account API（token 在 Redis，见 OidcService）----
  // 只放行下面列出的资料/密码/邮箱/社交身份/Passkey 与验证码/社交/WebAuthn
  // 验证端点；敏感操作 IdP 要求近期登录，被拒时透传
  // verification_record.permission_denied，前端提示重新登录。
  private async account(me: User, res: Response, method: string, path: string, body?: unknown, sessionHash?: string) {
    const { status, body: data } = await this.oidcSvc.accountProxy(me, method, path, body, sessionHash);
    res.status(status);
    return data ?? { ok: true };
  }
  @Get('account') @RequireAuth()
  accountProfile(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'GET', 'my-account', undefined, sessionHash);
  }
  @Patch('account') @RequireAuth()
  accountUpdateProfile(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Body() body: Record<string, unknown>,
    @Res({ passthrough: true }) res: Response) {
    // 只允许昵称/头像/用户名/简介（customData.bio，全站统一），其余不透传
    const patch: Record<string, unknown> = {};
    for (const k of ['name', 'avatar', 'username']) if (k in (body ?? {})) patch[k] = body[k];
    const bio = (body?.customData as { bio?: unknown } | undefined)?.bio;
    if (typeof bio === 'string' || bio === null) patch.customData = { bio: typeof bio === 'string' ? bio.slice(0, 255) : null };
    return this.account(me, res, 'PATCH', 'my-account', patch, sessionHash);
  }
  @Post('account/password') @RequireAuth()
  accountPassword(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Body() body: { password?: string },
    @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'POST', 'my-account/password', { password: body?.password }, sessionHash);
  }
  @Post('account/primary-email') @RequireAuth()
  accountPrimaryEmail(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined,
    @Body() body: { email?: string; newIdentifierVerificationRecordId?: string },
    @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'POST', 'my-account/primary-email', {
      email: body?.email, newIdentifierVerificationRecordId: body?.newIdentifierVerificationRecordId,
    }, sessionHash);
  }
  @Post('account/identities') @RequireAuth()
  accountLinkIdentity(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Body() body: { newIdentifierVerificationRecordId?: string },
    @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'POST', 'my-account/identities',
      { newIdentifierVerificationRecordId: body?.newIdentifierVerificationRecordId }, sessionHash);
  }
  @Put('account/identities') @RequireAuth()
  accountReplaceIdentity(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Body() body: { newIdentifierVerificationRecordId?: string },
    @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'PUT', 'my-account/identities',
      { newIdentifierVerificationRecordId: body?.newIdentifierVerificationRecordId }, sessionHash);
  }
  @Delete('account/identities/:target') @RequireAuth()
  accountUnlinkIdentity(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Param('target') target: string,
    @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'DELETE', `my-account/identities/${encodeURIComponent(target)}`, undefined, sessionHash);
  }
  @Get('account/mfa-verifications') @RequireAuth()
  accountMfaList(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'GET', 'my-account/mfa-verifications', undefined, sessionHash);
  }
  @Post('account/mfa-verifications') @RequireAuth()
  accountMfaAdd(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined,
    @Body() body: { type?: string; newIdentifierVerificationRecordId?: string; name?: string },
    @Res({ passthrough: true }) res: Response) {
    // 只放行 Passkey（WebAuthn），TOTP/备份码等不在原生账户中心范围内
    return this.account(me, res, 'POST', 'my-account/mfa-verifications', {
      type: 'WebAuthn',
      newIdentifierVerificationRecordId: body?.newIdentifierVerificationRecordId,
      ...(body?.name ? { name: body.name } : {}),
    }, sessionHash);
  }
  @Patch('account/mfa-verifications/:id/name') @RequireAuth()
  accountMfaRename(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Param('id') id: string, @Body() body: { name?: string },
    @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'PATCH',
      `my-account/mfa-verifications/${encodeURIComponent(id)}/name`, { name: body?.name }, sessionHash);
  }
  @Delete('account/mfa-verifications/:id') @RequireAuth()
  accountMfaRemove(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Param('id') id: string,
    @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'DELETE', `my-account/mfa-verifications/${encodeURIComponent(id)}`, undefined, sessionHash);
  }
  @Post('account/verifications/verification-code') @RequireAuth()
  accountSendCode(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'POST', 'verifications/verification-code', body, sessionHash);
  }
  @Post('account/verifications/verification-code/verify') @RequireAuth()
  accountVerifyCode(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'POST', 'verifications/verification-code/verify', body, sessionHash);
  }
  @Post('account/verifications/social') @RequireAuth()
  accountSocialStart(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'POST', 'verifications/social', body, sessionHash);
  }
  @Post('account/verifications/social/verify') @RequireAuth()
  accountSocialVerify(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'POST', 'verifications/social/verify', body, sessionHash);
  }
  @Post('account/verifications/web-authn/registration') @RequireAuth()
  accountWebAuthnRegistration(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'POST', 'verifications/web-authn/registration', {}, sessionHash);
  }
  @Post('account/verifications/web-authn/registration/verify') @RequireAuth()
  accountWebAuthnVerify(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.account(me, res, 'POST', 'verifications/web-authn/registration/verify', body, sessionHash);
  }
  @Get('account/freshness') @RequireAuth()
  accountFreshness(@CurrentUser() me: User, @SessionHash() sessionHash: string | undefined) {
    return this.oidcSvc.authFreshness(me.id, sessionHash);
  }
  @Get('account/sign-in-exp') @RequireAuth()
  async accountSignInExp(@Res({ passthrough: true }) res: Response) {
    const { status, body } = await this.oidcSvc.signInExperience();
    res.status(status);
    return body ?? { ok: true };
  }

  // ---- Passkey（WebAuthn，无感建号）：访客创建即建号登录，已登录绑定设备 ----
  private hostOf(req: Request) {
    // Passkey RP 必须与浏览器域名一致：优先 Origin（CDN 回源 Host 是源站域名，不能用）
    const origin = req.headers.origin;
    if (origin) { try { return new URL(origin).host; } catch { /* fallthrough */ } }
    const fwd = req.headers['x-forwarded-host'];
    return (Array.isArray(fwd) ? fwd[0] : fwd) || req.headers.host || 'localhost';
  }
  @Post('passkey/register/options') @HttpCode(200)
  passkeyRegisterOptions(@CurrentUser() me: User | null, @Req() req: Request) {
    return this.passkeySvc.registerOptions(me, this.hostOf(req));
  }
  @Post('passkey/register/verify') @HttpCode(200)
  async passkeyRegisterVerify(@Body() body: { response: never }, @CurrentUser() me: User | null,
    @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = await this.passkeySvc.registerVerify(me, this.hostOf(req), body.response,
      () => this.auth.createPasskeyUser());
    const { user: pub, token } = await this.auth.loginByPasskey(user);
    res.cookie(SESSION_COOKIE, token, this.auth.cookieOpts());
    return { user: pub };
  }
  @Post('passkey/login/options') @HttpCode(200)
  passkeyLoginOptions(@Req() req: Request) {
    return this.passkeySvc.loginOptions(this.hostOf(req));
  }
  @Post('passkey/login/verify') @HttpCode(200)
  async passkeyLoginVerify(@Body() body: { response: never }, @Req() req: Request,
    @Res({ passthrough: true }) res: Response) {
    const user = await this.passkeySvc.loginVerify(this.hostOf(req), body.response);
    const { user: pub, token } = await this.auth.loginByPasskey(user);
    res.cookie(SESSION_COOKIE, token, this.auth.cookieOpts());
    return { user: pub };
  }
  @Get('passkey/list') @RequireAuth()
  passkeyList(@CurrentUser() me: User) { return this.passkeySvc.list(me.id); }
  @Delete('passkey/:id') @RequireAuth()
  passkeyRemove(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) {
    return this.passkeySvc.remove(me.id, id);
  }
}
