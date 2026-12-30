import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { RedisService } from '../redis/redis.service';
import { MailerService } from './mailer.service';
import { apiError, notConfigured } from '../common/errors';

export const EMAIL_CODE_TTL_SEC = 600; // 10 分钟
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
export const EMAIL_CODE_COOLDOWN_SEC = 60;

/**
 * 邮箱验证码：6 位数字，Redis 只存 HMAC-SHA256(EMAIL_CODE_SECRET, email:code) 哈希，
 * TTL 10 分钟、尝试 ≤5 次、发码冷却 60s、同邮箱/同 IP 双限流。
 * EMAIL_CODE_SECRET 或发信配置缺失时明确 503（EMAIL_NOT_CONFIGURED），不假装可用。
 */
@Injectable()
export class EmailCodeService {
  constructor(private redis: RedisService, private cfg: ConfigService, private mailer: MailerService) {}

  get configured() {
    return this.mailer.configured && !!this.cfg.get<string>('EMAIL_CODE_SECRET');
  }
  private secret(): string {
    const s = this.cfg.get<string>('EMAIL_CODE_SECRET');
    if (!s) throw notConfigured('EMAIL_NOT_CONFIGURED', '邮箱验证码未配置（缺 EMAIL_CODE_SECRET）');
    return s;
  }
  private hash(email: string, code: string): string {
    return createHmac('sha256', this.secret()).update(`${email}:${code}`).digest('hex');
  }
  private key(email: string) { return `email-code:${email}`; }

  async send(emailRaw: string, ip: string): Promise<{ ok: true; expiresInSec: number }> {
    const email = emailRaw.toLowerCase().trim();
    if (!this.configured) {
      const missing = [...this.mailer.missing(), ...(this.cfg.get<string>('EMAIL_CODE_SECRET') ? [] : ['EMAIL_CODE_SECRET'])];
      throw notConfigured('EMAIL_NOT_CONFIGURED', `邮箱验证码未配置（缺 ${missing.join('/')}）`);
    }
    if (await this.redis.get(`email-code:cooldown:${email}`)) {
      const wait = Math.max(1, await this.redis.ttlSec(`email-code:cooldown:${email}`));
      throw apiError(HttpStatus.TOO_MANY_REQUESTS, 'EMAIL_CODE_COOLDOWN',
        `发送太频繁，请 ${wait} 秒后再试`, { remainingAttempts: 0, retryAfterSec: wait });
    }
    const perEmail = await this.redis.incrWindowTtl(`rl:email-code:${email}`, 3600);
    const perIp = await this.redis.incrWindowTtl(`rl:email-code-ip:${ip}`, 3600);
    if (perEmail.count > 5 || perIp.count > 20) {
      const wait = Math.max(perEmail.count > 5 ? perEmail.ttlSec : 0, perIp.count > 20 ? perIp.ttlSec : 0);
      throw apiError(HttpStatus.TOO_MANY_REQUESTS, 'EMAIL_CODE_RATE_LIMITED',
        `验证码发送次数超限，请 ${Math.max(1, Math.ceil(wait / 60))} 分钟后再试`,
        { remainingAttempts: 0, retryAfterSec: wait });
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const record = JSON.stringify({ hash: this.hash(email, code), attempts: 0, expiresAt: Date.now() + EMAIL_CODE_TTL_SEC * 1000 });
    await this.redis.set(this.key(email), record, EMAIL_CODE_TTL_SEC);
    await this.redis.set(`email-code:cooldown:${email}`, '1', EMAIL_CODE_COOLDOWN_SEC);
    try {
      await this.mailer.sendCode(email, code);
    } catch (e) {
      await this.redis.del(this.key(email)); // 发信失败不留可用验证码
      await this.redis.del(`email-code:cooldown:${email}`);
      throw e;
    }
    return { ok: true, expiresInSec: EMAIL_CODE_TTL_SEC };
  }

  /** 校验成功即消费（删除）；失败计尝试次数，超限作废。 */
  async verify(emailRaw: string, code: string): Promise<void> {
    const email = emailRaw.toLowerCase().trim();
    const raw = await this.redis.get(this.key(email));
    if (!raw) throw apiError(HttpStatus.BAD_REQUEST, 'EMAIL_CODE_INVALID', '验证码不正确或已过期');
    let rec: { hash: string; attempts: number; expiresAt: number };
    try { rec = JSON.parse(raw); } catch {
      await this.redis.del(this.key(email));
      throw apiError(HttpStatus.BAD_REQUEST, 'EMAIL_CODE_INVALID', '验证码不正确或已过期');
    }
    if (rec.expiresAt < Date.now()) {
      await this.redis.del(this.key(email));
      throw apiError(HttpStatus.BAD_REQUEST, 'EMAIL_CODE_EXPIRED', '验证码已过期，请重新发送');
    }
    if (rec.attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
      await this.redis.del(this.key(email));
      throw apiError(HttpStatus.TOO_MANY_REQUESTS, 'EMAIL_CODE_TOO_MANY_ATTEMPTS',
        '尝试次数已用完，请重新发送验证码', { remainingAttempts: 0 });
    }
    const expected = Buffer.from(rec.hash, 'hex');
    const actual = Buffer.from(this.hash(email, code), 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      rec.attempts += 1;
      const left = EMAIL_CODE_MAX_ATTEMPTS - rec.attempts;
      const remain = Math.max(1, Math.ceil((rec.expiresAt - Date.now()) / 1000));
      await this.redis.set(this.key(email), JSON.stringify(rec), remain);
      if (left <= 0)
        throw apiError(HttpStatus.BAD_REQUEST, 'EMAIL_CODE_INVALID',
          '验证码不正确，尝试次数已用完，请重新发送验证码', { remainingAttempts: 0 });
      throw apiError(HttpStatus.BAD_REQUEST, 'EMAIL_CODE_INVALID',
        `验证码不正确，还可尝试 ${left} 次`, { remainingAttempts: left });
    }
    await this.redis.del(this.key(email));
  }
}
