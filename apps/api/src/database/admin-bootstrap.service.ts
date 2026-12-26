import { Injectable, Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../entities';
import { hashPasswordBcrypt } from '../auth/password';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 管理员首启创建（一键安装）：ADMIN_EMAIL + ADMIN_PASSWORD 配置后，
 * 首次启动创建管理员账号（邮箱+密码登录，无需 SMTP/OAuth）。
 * - 已有该邮箱用户：只确保 role=admin；已有密码哈希绝不覆盖
 *   （重启/升级改 .env 里的 ADMIN_PASSWORD 不会静默改掉现密码，
 *   忘密码需在个人中心改或手动重置数据库）。
 * - 无密码哈希的同邮箱用户（验证码/OAuth 建号）：补上配置的密码。
 * - 未配置 ADMIN_EMAIL：跳过（首个通过其它方式登录的用户仍自动成为管理员）。
 * - 配置了但格式不对/密码太短：启动报错，明确指出问题，不带病运行。
 */
@Injectable()
export class AdminBootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminBootstrapService.name);
  constructor(@InjectRepository(User) private users: Repository<User>,
    @Optional() private cfg?: ConfigService) {}
  private get(k: string) { return this.cfg?.get<string>(k) ?? process.env[k]; }
  async onApplicationBootstrap() {
    const email = (this.get('ADMIN_EMAIL') || '').trim().toLowerCase();
    const password = this.get('ADMIN_PASSWORD') || '';
    if (!email && !password) return;
    if (!EMAIL_RE.test(email))
      throw new Error(`ADMIN_EMAIL 必须是邮箱格式，当前值不合法：${email || '(空)'}`);
    if (password.length < 8)
      throw new Error('ADMIN_PASSWORD 至少 8 位（首次启动用它创建管理员，之后重启不覆盖已有密码）');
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
  }
}
