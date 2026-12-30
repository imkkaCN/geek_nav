import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { PasskeyCredential, User } from '../entities';
import { RedisService } from '../redis/redis.service';
import { apiError } from '../common/errors';

/**
 * Passkey（WebAuthn）：无感登录——访客直接创建 Passkey 即自动建号登录，
 * 已登录用户在个人中心绑定新设备；登录走 discoverable credential（免输账号）。
 * RP ID / Origin 默认从请求 Host 推导（https），可用 PASSKEY_RP_ID /
 * PASSKEY_ORIGIN（逗号分隔多个）覆盖。challenge 存 Redis 5 分钟一次性。
 */
@Injectable()
export class PasskeyService {
  private readonly logger = new Logger(PasskeyService.name);
  constructor(
    @InjectRepository(PasskeyCredential) private creds: Repository<PasskeyCredential>,
    @InjectRepository(User) private users: Repository<User>,
    private redis: RedisService, private cfg: ConfigService,
  ) {}

  private rp(host: string) {
    const rpID = this.cfg.get<string>('PASSKEY_RP_ID') || host.split(':')[0];
    const origins = (this.cfg.get<string>('PASSKEY_ORIGIN') || `https://${host}`)
      .split(',').map((s) => s.trim()).filter(Boolean);
    return { rpID, origins, rpName: this.cfg.get<string>('PASSKEY_RP_NAME') || 'GeekNav' };
  }

  /**
   * verify 时的 RP/Origin：未显式配置时以 clientDataJSON 里的 origin 为准。
   * CDN 回源 Host 是源站域名、Origin 头也可能被代理剥掉，只靠请求头推导会
   * 把 expectedOrigin/RPID 算成源站域名导致验证失败；clientData 的 origin
   * 由浏览器生成且被签名覆盖，伪造不了，凭据仍按 credential_id 查库校验。
   */
  private rpForVerify(host: string, response: { response?: { clientDataJSON?: string } }) {
    if (this.cfg.get<string>('PASSKEY_RP_ID') || this.cfg.get<string>('PASSKEY_ORIGIN'))
      return this.rp(host);
    try {
      const cd = JSON.parse(Buffer.from(response.response?.clientDataJSON ?? '', 'base64url').toString('utf8'));
      const url = new URL(cd.origin);
      if (url.protocol === 'https:' || url.hostname === 'localhost')
        return { rpID: url.hostname, origins: [url.origin], rpName: 'GeekNav' };
    } catch { /* fallthrough */ }
    return this.rp(host);
  }

  /** 注册选项：已登录绑当前账号；访客先占位 handle，验证通过才建号（无感）。 */
  async registerOptions(me: User | null, host: string) {
    const { rpID, rpName } = this.rp(host);
    const handle = me ? `user:${me.id}` : `guest:${randomBytes(16).toString('hex')}`;
    const existing = me ? await this.creds.find({ where: { userId: me.id } }) : [];
    const options = await generateRegistrationOptions({
      rpName, rpID,
      userName: me?.email || me?.username || 'geeknav-user',
      userDisplayName: me?.nickname || 'GeekNav 用户',
      userID: new TextEncoder().encode(handle),
      attestationType: 'none',
      excludeCredentials: existing.map((c) => ({
        id: c.credentialId,
        transports: (c.transports?.split(',').filter(Boolean) ?? []) as never,
      })),
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
    });
    await this.redis.set(`passkey-reg:${options.challenge}`, handle, 300);
    return options;
  }

  /** 验证注册：返回应登录的用户（访客自动建号）。createUser 由 AuthService 注入避免循环依赖。 */
  async registerVerify(
    me: User | null, host: string, response: RegistrationResponseJSON,
    createUser: () => Promise<User>,
  ): Promise<User> {
    const { rpID, origins } = this.rpForVerify(host, response);
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: async (challenge) => {
          const handle = await this.redis.get(`passkey-reg:${challenge}`);
          if (!handle) return false;
          await this.redis.del(`passkey-reg:${challenge}`);
          return me ? handle === `user:${me.id}` : handle.startsWith('guest:');
        },
        expectedOrigin: origins, expectedRPID: rpID,
        // options 里 userVerification=preferred，verify 不能再默认强制 UV
        requireUserVerification: false,
      });
    } catch (e) {
      this.logger.warn(`passkey register verify failed rp=${rpID} origin=${origins.join(',')}: ${(e as Error).message?.slice(0, 200)}`);
      throw apiError(HttpStatus.BAD_REQUEST, 'PASSKEY_VERIFY_FAILED', 'Passkey 验证失败，请重试');
    }
    if (!verification.verified || !verification.registrationInfo)
      throw apiError(HttpStatus.BAD_REQUEST, 'PASSKEY_VERIFY_FAILED', 'Passkey 验证失败，请重试');
    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const dup = await this.creds.findOne({ where: { credentialId: credential.id } });
    if (dup) throw apiError(HttpStatus.CONFLICT, 'PASSKEY_ALREADY_REGISTERED', '这个 Passkey 已绑定账号，请直接用它登录');
    const user = me ?? await createUser();
    await this.creds.save(this.creds.create({
      userId: user.id,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      counter: credential.counter,
      transports: credential.transports?.join(',') || null,
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp ? 1 : 0,
      name: 'Passkey',
      lastUsedAt: new Date(),
    }));
    return user;
  }

  async loginOptions(host: string) {
    const { rpID } = this.rp(host);
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred' });
    await this.redis.set(`passkey-login:${options.challenge}`, '1', 300);
    return options;
  }

  /** 验证登录：按 credential_id 找用户。未绑定明确报错，前端引导先创建。 */
  async loginVerify(host: string, response: AuthenticationResponseJSON): Promise<User> {
    const { rpID, origins } = this.rpForVerify(host, response);
    const cred = await this.creds.findOne({ where: { credentialId: response.id } });
    if (!cred) throw apiError(HttpStatus.BAD_REQUEST, 'PASSKEY_NOT_REGISTERED', '这个 Passkey 还没绑定账号，请先创建 Passkey 登录');
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: async (challenge) => {
          const ok = await this.redis.get(`passkey-login:${challenge}`);
          if (ok) await this.redis.del(`passkey-login:${challenge}`);
          return !!ok;
        },
        expectedOrigin: origins, expectedRPID: rpID,
        // options 里 userVerification=preferred，verify 不能再默认强制 UV：
        // 只做 UP（触摸/在场）没做 UV 的认证器会被误判验证失败
        requireUserVerification: false,
        credential: {
          id: cred.credentialId,
          publicKey: new Uint8Array(Buffer.from(cred.publicKey, 'base64url')),
          counter: Number(cred.counter),
          transports: (cred.transports?.split(',').filter(Boolean) ?? []) as never,
        },
      });
    } catch (e) {
      this.logger.warn(`passkey login verify failed rp=${rpID} origin=${origins.join(',')}: ${(e as Error).message?.slice(0, 200)}`);
      throw apiError(HttpStatus.BAD_REQUEST, 'PASSKEY_VERIFY_FAILED', 'Passkey 验证失败，请重试');
    }
    if (!verification.verified)
      throw apiError(HttpStatus.BAD_REQUEST, 'PASSKEY_VERIFY_FAILED', 'Passkey 验证失败，请重试');
    cred.counter = verification.authenticationInfo.newCounter;
    cred.backedUp = verification.authenticationInfo.credentialBackedUp ? 1 : 0;
    cred.lastUsedAt = new Date();
    await this.creds.save(cred);
    const user = await this.users.findOne({ where: { id: cred.userId } });
    if (!user) throw apiError(HttpStatus.BAD_REQUEST, 'PASSKEY_NOT_REGISTERED', '这个 Passkey 还没绑定账号，请先创建 Passkey 登录');
    return user;
  }

  async list(userId: number) {
    const rows = await this.creds.find({ where: { userId }, order: { id: 'ASC' } });
    return rows.map((c) => ({
      id: c.id, name: c.name, deviceType: c.deviceType, backedUp: !!c.backedUp,
      createdAt: c.createdAt, lastUsedAt: c.lastUsedAt,
    }));
  }

  async remove(userId: number, id: number) {
    const row = await this.creds.findOne({ where: { id, userId } });
    if (!row) throw apiError(HttpStatus.NOT_FOUND, 'PASSKEY_NOT_FOUND', 'Passkey 不存在');
    // 唯一登录方式保护：删掉最后一个 Passkey 后若无其他方式，账号将无法登录。
    // 邮箱（验证码/OIDC 按邮箱映射）、用户名+密码、Google/GitHub 均算替代方式；
    // 只有密码但无邮箱/用户名无法定位账号，不算。
    const [user, mine] = await Promise.all([
      this.users.findOne({ where: { id: userId } }),
      this.creds.find({ where: { userId } }),
    ]);
    const hasAlternative = mine.length > 1
      || !!user?.email
      || (!!user?.passwordHash && !!user?.username)
      || !!user?.googleSub
      || !!user?.githubId;
    if (!hasAlternative)
      throw apiError(HttpStatus.CONFLICT, 'PASSKEY_SOLE_LOGIN_METHOD',
        '这是当前账号唯一的登录方式，删除后将无法登录。请先绑定邮箱（绑定后也可设置密码），再删除 Passkey');
    await this.creds.remove(row);
    return { ok: true };
  }
}
