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
});
