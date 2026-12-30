/**
 * 注册入口 + 登录联动 bug 回归（2026-12-24）：
 * 用户名登录只校验用户名+密码，邮箱登录只校验邮箱+密码，互不联动；
 * 注册支持用户名密码 / 邮箱密码，首用户管理员。
 */
import { AuthService } from '../src/auth/auth.service';
import { fakeCfg, fakeRedis, fakeRepo } from './fake-repo';

describe('注册与登录隔离', () => {
  it('用户名注册后可用用户名登录（无需邮箱）；邮箱字段不参与', async () => {
    const users = fakeRepo();
    const auth = new AuthService(users as any, fakeRedis() as any, fakeCfg());
    const r = await auth.register({ username: 'alice', password: 'password1', confirmPassword: 'password1' }, null, '1.1.1.1');
    expect(r.user.role).toBe('admin'); // 首用户管理员
    expect(r.user.email).toBeNull();
    const ok = await auth.login({ account: 'alice', password: 'password1' }, '1.1.1.1');
    expect(ok.user.username).toBe('alice');
    // 用不存在的邮箱登录同一密码应失败（邮箱通道不回退到用户名）
    await expect(auth.login({ account: 'alice@example.com', password: 'password1' }, '1.1.1.1'))
      .rejects.toThrow('账号或密码错误');
  });

  it('邮箱注册后可用邮箱登录；用户名通道不回退到邮箱前缀', async () => {
    const users = fakeRepo();
    const auth = new AuthService(users as any, fakeRedis() as any, fakeCfg());
    await auth.register({ username: 'admin1', password: 'password1', confirmPassword: 'password1' }, null, '1.1.1.1');
    const r = await auth.register({ email: 'Bob@Example.com', password: 'password2', confirmPassword: 'password2' }, null, '1.1.1.1');
    expect(r.user.role).toBe('user'); // 非首用户
    expect(r.user.email).toBe('bob@example.com');
    const ok = await auth.login({ account: 'bob@example.com', password: 'password2' }, '1.1.1.1');
    expect(ok.user.email).toBe('bob@example.com');
    await expect(auth.login({ account: 'bob', password: 'password2' }, '1.1.1.1'))
      .rejects.toThrow('账号或密码错误');
    await expect(auth.login({ account: 'bob@example.com', password: 'wrong-pass' }, '1.1.1.1'))
      .rejects.toThrow('账号或密码错误');
  });

  it('同账号同时有用户名+邮箱：两通道各自独立可用', async () => {
    const users = fakeRepo();
    const auth = new AuthService(users as any, fakeRedis() as any, fakeCfg());
    await auth.register({ username: 'carol', email: 'carol@example.com', password: 'password3', confirmPassword: 'password3' }, null, '1.1.1.1');
    expect((await auth.login({ account: 'carol', password: 'password3' }, '1.1.1.1')).user.username).toBe('carol');
    expect((await auth.login({ account: 'carol@example.com', password: 'password3' }, '1.1.1.1')).user.email)
      .toBe('carol@example.com');
  });
  it('密码错误提示剩余次数，超限提示等待分钟', async () => {
    const users = fakeRepo();
    const auth = new AuthService(users as any, fakeRedis() as any, fakeCfg());
    // 不存在账号与密码错误同文案同计数（免 bcrypt 慢哈希拖超时）
    // 第 1 次错：还可尝试 9 次，错误体带 remainingAttempts
    const first = await auth.login({ account: 'dave@example.com', password: 'wrong-pass' }, '2.2.2.2')
      .catch((e) => e);
    expect(first.getResponse().message).toBe('账号或密码错误，还可尝试 9 次');
    expect(first.getResponse().remainingAttempts).toBe(9);
    // 再错 9 次用完（第 10 次提示已用完），第 11 次 429 带等待分钟
    let last: any;
    for (let i = 0; i < 9; i++)
      last = await auth.login({ account: 'dave@example.com', password: 'wrong-pass' }, '2.2.2.2').catch((e) => e);
    expect(last.getResponse().message).toContain('尝试次数已用完');
    const limited = await auth.login({ account: 'dave@example.com', password: 'password4' }, '2.2.2.2')
      .catch((e) => e);
    expect(limited.getStatus()).toBe(429);
    expect(limited.getResponse().message).toBe('操作过于频繁，请 10 分钟后再试');
    expect(limited.getResponse().remainingAttempts).toBe(0);
    expect(limited.getResponse().retryAfterSec).toBe(600);
  });
  it('无邮箱账号验证码绑定邮箱；已被占用拒绝', async () => {
    const users = fakeRepo();
    const emailCode = { configured: true, verify: async (_e: string, code: string) => {
      if (code !== '123456') throw new Error('验证码不正确');
    } };
    const auth = new AuthService(users as any, fakeRedis() as any, fakeCfg(), emailCode as any);
    await auth.register({ email: 'taken@example.com', password: 'password1', confirmPassword: 'password1' }, null, '1.1.1.1');
    const pk = await auth.createPasskeyUser();
    expect(pk.email).toBeNull();
    await expect(auth.bindEmail(pk, 'taken@example.com', '123456', '1.1.1.1')).rejects.toThrow('邮箱已注册');
    const bound = await auth.bindEmail(pk, 'New@Example.com', '123456', '1.1.1.1');
    expect(bound.user.email).toBe('new@example.com');
  });
});
