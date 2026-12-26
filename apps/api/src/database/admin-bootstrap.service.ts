import { Injectable, Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../entities';
import { hashPasswordBcrypt } from '../auth/password';
import { randomBytes } from 'crypto';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 管理员首启创建（一键安装）：ADMIN_EMAIL + ADMIN_PASSWORD 配置后，
 * 首次启动创建管理员账号（邮箱+密码登录，无需 SMTP/OAuth）。
 * - 已有该邮箱用户：只确保 role=admin；已有密码哈希绝不覆盖
 *   （重启/升级改 .env 里的 ADMIN_PASSWORD 不会静默改掉现密码，
 *   忘密码需在个人中心改或手动重置数据库）。
 * - 无密码哈希的同邮箱用户（验证码/OAuth 建号）：补上配置的密码。
 * - 未配置（无 .env 直接 docker run/compose）：空库首启自动生成管理员
 *   admin@example.com + 随机密码并打印到日志，绝不因没配管理员起不来；
 *   已有用户时不生成，避免给现网多开一个默认管理员。
 * - 只配了一半/格式不对/密码太短：缺的自动生成并打印，不阻塞启动。
 */
@Injectable()
export class AdminBootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminBootstrapService.name);
  constructor(@InjectRepository(User) private users: Repository<User>,
    @Optional() private cfg?: ConfigService) {}
  private get(k: string) { return this.cfg?.get<string>(k) ?? process.env[k]; }
  async onApplicationBootstrap() {
    let email = (this.get('ADMIN_EMAIL') || '').trim().toLowerCase();
    let password = this.get('ADMIN_PASSWORD') || '';
    const generated: string[] = [];
    if (!email || !EMAIL_RE.test(email)) {
      if (email) this.logger.warn(`ADMIN_EMAIL 格式不合法（${email}），改用默认管理员邮箱`);
      email = 'admin@example.com';
      generated.push(`email=${email}`);
    }
    if (password.length < 8) {
      if (password) this.logger.warn('ADMIN_PASSWORD 少于 8 位，改用随机生成密码');
      password = randomBytes(18).toString('base64url');
      generated.push(`password=${password}`);
    }
    if (generated.length && (await this.users.count()) > 0 && !(await this.users.findOne({ where: { email } }))) {
      // 已有用户且没明确配置管理员：不凭空多开默认管理员（现网升级安全），
      // 但也不阻塞启动；明确配了邮箱时 generated 只含随机密码，照常建号。
      if (generated.some((g) => g.startsWith('email='))) return;
    }
    const exist = await this.users.findOne({ where: { email } });
    if (exist) {
      let changed = false;
      if (exist.role !== 'admin') { exist.role = 'admin'; changed = true; }
      if (!exist.passwordHash) {
        exist.passwordHash = await hashPasswordBcrypt(password);
        exist.passwordAlgo = 'bcrypt';
        changed = true;
        this.logger.log(`admin ${email} password set from ADMIN_PASSWORD (was passwordless)`);
      }
      if (changed) await this.users.save(exist);
      return;
    }
    const prefix = email.split('@')[0].replace(/[^\w.-]/g, '') || 'admin';
    let username: string | null = prefix;
    for (let i = 2; await this.users.findOne({ where: { username } }); i++)
      username = `${prefix}${i}`;
    const count = await this.users.count();
    await this.users.save(this.users.create({
      email, username, nickname: prefix, role: 'admin',
      passwordHash: await hashPasswordBcrypt(password), passwordAlgo: 'bcrypt',
      sortOrder: count,
    }));
    this.logger.log(`admin created: ${email} (login with email + ADMIN_PASSWORD)`);
    if (generated.length)
      this.logger.warn(`默认管理员已生成，请立即登录后修改：${generated.join(' ')}（只打印这一次）`);
  }
}
