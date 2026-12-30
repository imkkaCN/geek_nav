import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import { User } from '../entities';
import { RedisService } from '../redis/redis.service';
import { publicUser } from '../common/auth.guard';
import { sha256Hex } from '../common/crypto';
import { EmailCodeService } from './email-code.service';
import { GoogleProfile, GoogleService } from './google.service';
import { GithubProfile, GithubService } from './github.service';
import { OidcProfile, OidcService } from './oidc.service';
import { hashPasswordBcrypt, verifyAndUpgrade } from './password';
import { LoginDto, RegisterDto } from './dto';
import { AuthConfigService } from './auth-config.service';
import { apiError } from '../common/errors';

// 密码：bcryptjs cost 12 现行 + scrypt 旧哈希双验（登录成功自动升级），见 password.ts。
const SESSION_TTL = 7 * 24 * 3600;
/** Redis 会话键只存 token 的 SHA-256 哈希，cookie 里才是明文 token */
export const sessionKey = (token: string) => `sess:${sha256Hex(token)}`;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(@InjectRepository(User) private users: Repository<User>,
    private redis: RedisService, private cfg: ConfigService,
    @Optional() private emailCode?: EmailCodeService,
    @Optional() private google?: GoogleService,
    @Optional() private github?: GithubService,
    @Optional() private oidc?: OidcService,
    @Optional() private authConfig?: AuthConfigService) {}

  /** 前端据此禁用未配置的登录方式并提示，不点进去才吃 503 */
  providers() {
    return {
      password: { configured: true }, // 邮箱+密码（管理员首启账号；已设密码用户同样可用）
      username: false,
      emailCode: { configured: !!this.emailCode?.configured },
      google: { configured: !!this.google?.configured },
      github: { configured: !!this.github?.configured },
      passkey: { configured: true }, // WebAuthn 无密钥配置，RP 从请求域名推导
      oidc: { configured: !!this.oidc?.configured, accountUrl: this.oidc?.accountUrl ?? null,
        displayName: this.authConfig?.oidcDisplayName ?? '统一账号' },
      registerEnabled: this.authConfig?.registerEnabled ?? true,
    };
  }

  /** 固定窗口限流（默认 10 分钟 10 次）：返回剩余次数与窗口剩余秒数，
   *  供失败提示「还可尝试 N 次」；超限直接 429 带等待分钟数。 */
  private async rateLimit(key: string, limit = 10, windowSec = 600) {
    const { count, ttlSec } = await this.redis.incrWindowTtl(`rl:${key}`, windowSec);
    if (count > limit)
      throw apiError(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED',
        `操作过于频繁，请 ${Math.max(1, Math.ceil(ttlSec / 60))} 分钟后再试`,
        { remainingAttempts: 0, retryAfterSec: ttlSec });
    return { remainingAttempts: limit - count, retryAfterSec: ttlSec };
  }
  /** 给限流后发生的失败补剩余次数提示（已有提示/429/503 不重复补） */
  private withRateHint<T>(rl: { remainingAttempts: number; retryAfterSec: number }, fn: () => Promise<T>): Promise<T> {
    return fn().catch((e) => {
      if (e instanceof HttpException && ![429, 503].includes(e.getStatus())) {
        const raw = e.getResponse();
        const msg = typeof raw === 'string' ? raw : (raw as { message?: string })?.message;
        if (msg && !msg.includes('还可尝试') && !msg.includes('尝试次数已用完'))
          throw apiError(e.getStatus(), 'RATE_HINT',
            rl.remainingAttempts > 0
              ? `${msg}，还可尝试 ${rl.remainingAttempts} 次`
              : `${msg}，尝试次数已用完，请 ${Math.max(1, Math.ceil(rl.retryAfterSec / 60))} 分钟后再试`,
            { remainingAttempts: rl.remainingAttempts, retryAfterSec: rl.retryAfterSec });
      }
      throw e;
    });
  }
  async createSession(userId: number): Promise<string> {
    const token = randomBytes(32).toString('hex');
    await this.redis.set(sessionKey(token), String(userId), SESSION_TTL);
    return token;
  }
  async destroySession(token?: string) { if (token) await this.redis.del(sessionKey(token)); }
  cookieOpts() {
    return { httpOnly: true, sameSite: 'lax' as const, path: '/',
      secure: this.cfg.get<string>('COOKIE_SECURE') === 'true', maxAge: SESSION_TTL * 1000 };
  }

  private async createUser(fields: Partial<User>): Promise<User> {
    const count = await this.users.count();
    return this.users.save(this.users.create({
      username: null, email: null, passwordAlgo: 'bcrypt', sortOrder: count,
      ...fields,
      role: count === 0 ? 'admin' : 'user', // 首用户自动管理员
    }));
  }

  /** 登录成功收尾：记 last_login_at（scrypt 升级已在 verifyAndUpgrade 改字段，一并落库）。 */
  private async finishLogin(user: User, upgraded = false) {
    user.lastLoginAt = new Date();
    const saved = await this.users.save(user);
    if (upgraded) this.logger.log(`user ${saved.id} password upgraded scrypt -> bcrypt`);
    return { user: publicUser(saved), token: await this.createSession(saved.id) };
  }

  /** 开放注册开关（后台站点设置，默认开）：关时本站注册拒绝；
   *  统一账号/Google/GitHub 自动建号不受影响（外部 IdP 已把关）。首用户放行防锁死。 */
  private async assertRegisterOpen() {
    if (this.authConfig && !this.authConfig.registerEnabled
      && (await this.users.count()) > 0)
      throw apiError(HttpStatus.FORBIDDEN, 'REGISTER_DISABLED', '本站已关闭注册，请使用已有账号登录');
  }

  async register(dto: RegisterDto, currentUser: User | null, ip: string) {
    if (currentUser) throw new BadRequestException('已登录，不能重复注册');
    await this.assertRegisterOpen();
    const rl = await this.rateLimit(`register:${ip}`);
    return this.withRateHint(rl, async () => {
    const email = dto.email?.toLowerCase().trim() || null;
    const username = dto.username?.trim() || null;
    if (!email && !username) throw new BadRequestException('邮箱与用户名至少填一个');
    if (dto.password !== dto.confirmPassword) throw new BadRequestException('两次输入的密码不一致');
    if (email && await this.users.findOne({ where: { email } })) throw new ConflictException('邮箱已注册');
    if (username && await this.users.findOne({ where: { username } })) throw new ConflictException('用户名已被占用');
    // 带了验证码就必须校验通过（未配置时 EmailCodeService 明确 503）；不带则走纯密码注册
    if (dto.emailCode) {
      if (!email) throw new BadRequestException('邮箱验证码注册必须填邮箱');
      await this.emailCode!.verify(email, dto.emailCode);
    }
    const user = await this.createUser({
      email, username,
      nickname: dto.nickname?.trim() || username || email!.split('@')[0],
      passwordHash: await hashPasswordBcrypt(dto.password), passwordAlgo: 'bcrypt',
    });
    return { user: publicUser(user), token: await this.createSession(user.id) };
    });
  }

  /** account/email 二选一：含 @ 按邮箱，否则按 username（无邮箱用户入口）。 */
  async login(dto: LoginDto, ip: string) {
    const account = (dto.account ?? dto.email ?? '').trim();
    if (!account) throw new BadRequestException('请输入邮箱或用户名');
    const rl = await this.rateLimit(`login:${ip}:${account.toLowerCase()}`);
    const user = account.includes('@')
      ? await this.users.findOne({ where: { email: account.toLowerCase() } })
      : await this.users.findOne({ where: { username: account } });
    // 账号不存在与密码错误同文案防枚举，只补剩余次数
    const badCredential = () => apiError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS',
      rl.remainingAttempts > 0
        ? `账号或密码错误，还可尝试 ${rl.remainingAttempts} 次`
        : `账号或密码错误，尝试次数已用完，请 ${Math.max(1, Math.ceil(rl.retryAfterSec / 60))} 分钟后再试`,
      { remainingAttempts: rl.remainingAttempts, retryAfterSec: rl.retryAfterSec });
    if (!user?.passwordHash) throw badCredential();
    const { ok, upgraded } = await verifyAndUpgrade(dto.password, user);
    if (!ok) throw badCredential();
    return this.finishLogin(user, upgraded);
  }

  /**
   * 忘记密码（本地登录）：邮箱验证码重置。验证码与登录共用 EmailCodeService
   * （一次一码、校验即消费）；账号不存在不自动建号，统一模糊报错防枚举。
   * 只改密码不建会话，前端回登录表单用新密码登录。已有会话不强制下线
   * （会话键按 token 哈希存、无 user 索引，无法批量吊销）。
   */
  async resetPasswordByEmailCode(emailRaw: string, code: string,
    password: string, confirmPassword: string, ip: string) {
    const email = emailRaw.toLowerCase().trim();
    if (password !== confirmPassword) throw new BadRequestException('两次输入的密码不一致');
    const rl = await this.rateLimit(`password-reset:${ip}:${email}`);
    return this.withRateHint(rl, async () => {
    await this.emailCode!.verify(email, code);
    const user = await this.users.findOne({ where: { email } });
    if (!user) throw new BadRequestException('验证码不正确或账号不存在');
    user.passwordHash = await hashPasswordBcrypt(password);
    user.passwordAlgo = 'bcrypt';
    await this.users.save(user);
    return { ok: true as const };
    });
  }

  /** 邮箱验证码登录：未注册自动建号（无密码，后续可在个人中心设置） */
  async loginByEmailCode(emailRaw: string, code: string, ip: string) {
    const email = emailRaw.toLowerCase().trim();
    const rl = await this.rateLimit(`email-login:${ip}:${email}`);
    return this.withRateHint(rl, async () => {
    await this.emailCode!.verify(email, code);
    let user = await this.users.findOne({ where: { email } });
    if (!user) {
      await this.assertRegisterOpen(); // 验证码自动建号也算本站注册
      user = await this.createUser({ email, nickname: email.split('@')[0], passwordHash: null });
    }
    return this.finishLogin(user);
    });
  }

  /** 本地账号绑定/换绑邮箱（Passkey 无邮箱建号等）：验证码确认后写入，
   *  邮箱已被其他账号占用则拒绝；同邮箱重复绑定视为成功。 */
  async bindEmail(user: User, emailRaw: string, code: string, ip: string) {
    const email = emailRaw.toLowerCase().trim();
    const rl = await this.rateLimit(`email-bind:${ip}:${user.id}`);
    return this.withRateHint(rl, async () => {
      await this.emailCode!.verify(email, code);
      const taken = await this.users.findOne({ where: { email } });
      if (taken && taken.id !== user.id) throw new ConflictException('邮箱已注册');
      user.email = email;
      return { user: publicUser(await this.users.save(user)) };
    });
  }

  /** Google 登录：先按 google_sub、再按已验证邮箱关联，最后自动建号 */
  async loginByGoogle(profile: GoogleProfile) {
    let user = await this.users.findOne({ where: { googleSub: profile.sub } });
    if (!user) {
      user = await this.users.findOne({ where: { email: profile.email } });
      if (user) {
        user.googleSub = profile.sub;
        if (!user.avatarUrl && profile.picture) user.avatarUrl = profile.picture;
        user = await this.users.save(user);
      }
    }
    if (!user) {
      user = await this.createUser({
        email: profile.email, googleSub: profile.sub,
        nickname: profile.name || profile.email.split('@')[0],
        avatarUrl: profile.picture ?? null, passwordHash: null,
      });
    }
    return this.finishLogin(user);
  }

  /** GitHub 登录（无感）：先按 github_id、再按已验证邮箱关联，最后自动建号 */
  async loginByGithub(profile: GithubProfile) {
    let user = await this.users.findOne({ where: { githubId: profile.id } });
    if (!user && profile.email) {
      user = await this.users.findOne({ where: { email: profile.email } });
      if (user) {
        user.githubId = profile.id;
        if (!user.avatarUrl && profile.avatar) user.avatarUrl = profile.avatar;
        user = await this.users.save(user);
      }
    }
    if (!user) {
      user = await this.createUser({
        email: profile.email, githubId: profile.id,
        nickname: profile.name || profile.login,
        avatarUrl: profile.avatar ?? null, passwordHash: null,
      });
    }
    return this.finishLogin(user);
  }

  /**
   * OIDC 单点登录：按已验证邮箱映射本地用户（含 admin），不存在自动建号。
   * 头像/昵称以 IdP（Logto 账户中心）为唯一来源：每次登录用 userinfo 的
   * name/picture 覆盖同步本地 nickname/avatarUrl（为空则保留本地值，
   * 避免 IdP 未填资料时把已有昵称/头像清掉）；个人中心改名/换头像
   * 在 OIDC 配置时跳账户中心，未配置的开源默认安装仍本地编辑。
   */
  async loginByOidc(profile: OidcProfile) {
    const nickname = profile.name?.trim().slice(0, 64) || undefined;
    const avatarUrl = profile.picture?.trim().slice(0, 512) || undefined;
    let user = await this.users.findOne({ where: { email: profile.email } });
    if (!user) {
      user = await this.createUser({
        email: profile.email,
        nickname: nickname || profile.email.split('@')[0],
        avatarUrl: avatarUrl ?? null, passwordHash: null,
      });
    } else {
      if (nickname) user.nickname = nickname;
      if (avatarUrl) user.avatarUrl = avatarUrl;
    }
    return this.finishLogin(user);
  }

  /** Passkey 无感建号：访客创建 Passkey 验证通过后自动建号 */
  async createPasskeyUser(): Promise<User> {
    await this.assertRegisterOpen(); // 访客 Passkey 建号也算本站注册
    return this.createUser({ nickname: 'GeekNav 用户', passwordHash: null });
  }

  /** Passkey 登录收尾 */
  async loginByPasskey(user: User) {
    return this.finishLogin(user);
  }
}
