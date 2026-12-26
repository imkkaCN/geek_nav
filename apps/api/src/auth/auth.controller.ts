import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { EmailCodeService } from './email-code.service';
import { GoogleService } from './google.service';
import { GithubService } from './github.service';
import { PasskeyService } from './passkey.service';
import { EmailLoginDto, LoginDto, SendCodeDto } from './dto';
import { CurrentUser, RequireAuth, SESSION_COOKIE, publicUser } from '../common/auth.guard';
import { User } from '../entities';

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService, private emailCode: EmailCodeService,
    private googleSvc: GoogleService, private githubSvc: GithubService,
    private passkeySvc: PasskeyService, private cfg: ConfigService) {}

  /** 登录方式可用性（前端禁用未配置项）；只回布尔，不回任何密钥信息 */
  @Get('providers')
  providers() { return this.auth.providers(); }

  @Post('logout') @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.destroySession(req.cookies?.[SESSION_COOKIE]);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  }
  @Get('me') @RequireAuth()
  me(@CurrentUser() me: User) { return { user: publicUser(me) }; }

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

  // ---- Google OAuth：未配置明确 503 + GOOGLE_NOT_CONFIGURED（JSON，不假装跳转） ----
  @Get('google')
  async google(@Res() res: Response) {
    res.redirect(302, await this.googleSvc.authorizeUrl());
  }
  @Get('google/callback')
  async googleCallback(@Query('code') code: string | undefined, @Query('state') state: string | undefined, @Res() res: Response) {
    const profile = await this.googleSvc.handleCallback(code, state);
    const { token } = await this.auth.loginByGoogle(profile);
    res.cookie(SESSION_COOKIE, token, this.auth.cookieOpts());
    res.redirect(302, this.cfg.get<string>('GOOGLE_SUCCESS_REDIRECT') || '/');
  }

  // ---- GitHub OAuth（无感建号）：未配置明确 503 + GITHUB_NOT_CONFIGURED ----
  @Get('github')
  async github(@Res() res: Response) {
    res.redirect(302, await this.githubSvc.authorizeUrl());
  }
  @Get('github/callback')
  async githubCallback(@Query('code') code: string | undefined, @Query('state') state: string | undefined, @Res() res: Response) {
    const profile = await this.githubSvc.handleCallback(code, state);
    const { token } = await this.auth.loginByGithub(profile);
    res.cookie(SESSION_COOKIE, token, this.auth.cookieOpts());
    res.redirect(302, this.cfg.get<string>('GITHUB_SUCCESS_REDIRECT') || '/');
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
