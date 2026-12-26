/**
 * 忘记密码：本地邮箱验证码重置（不自动建号、模糊报错防枚举、重置后
 * 旧密码失效新密码可登）；OIDC 忘记密码直达 IdP 重置页
 * （first_screen=reset_password），普通登录不带该参数。
 */
import { AuthService } from '../src/auth/auth.service';
import { OidcService } from '../src/auth/oidc.service';
import { fakeCfg, fakeRedis, fakeRepo } from './fake-repo';

function setup() {
  const users = fakeRepo();
  const emailCode = {
    configured: true,
    verify: async (_email: string, code: string) => {
      if (code !== '123456') throw new Error('验证码不正确或已过期');
    },
  };
  const auth = new AuthService(users as any, fakeRedis() as any, fakeCfg(), emailCode as any);
  return { users, auth };
}

describe('本地忘记密码（邮箱验证码重置）', () => {
  it('重置成功：新密码可登、旧密码失效', async () => {
    const { auth } = setup();
    await auth.register(
      { email: 'a@example.com', password: 'old-pass-1', confirmPassword: 'old-pass-1' }, null, '1.1.1.1');
    await expect(auth.resetPasswordByEmailCode(
      'A@Example.com', '123456', 'new-pass-1', 'new-pass-1', '1.1.1.1')).resolves.toEqual({ ok: true });
    await expect(auth.login({ account: 'a@example.com', password: 'old-pass-1' }, '1.1.1.1'))
      .rejects.toThrow('账号或密码错误');
    expect((await auth.login({ account: 'a@example.com', password: 'new-pass-1' }, '1.1.1.1')).user.email)
      .toBe('a@example.com');
  });

  it('验证码错误 / 两次密码不一致 / 账号不存在都不改密码、不建号', async () => {
    const { auth, users } = setup();
    await auth.register(
      { email: 'b@example.com', password: 'old-pass-1', confirmPassword: 'old-pass-1' }, null, '1.1.1.1');
    await expect(auth.resetPasswordByEmailCode(
      'b@example.com', '000000', 'new-pass-1', 'new-pass-1', '1.1.1.1'))
      .rejects.toThrow('验证码不正确');
    await expect(auth.resetPasswordByEmailCode(
      'b@example.com', '123456', 'new-pass-1', 'new-pass-2', '1.1.1.1'))
      .rejects.toThrow('两次输入的密码不一致');
    await expect(auth.resetPasswordByEmailCode(
      'ghost@example.com', '123456', 'new-pass-1', 'new-pass-1', '1.1.1.1'))
      .rejects.toThrow('验证码不正确或账号不存在');
    expect(users.rows).toHaveLength(1); // 未自动建号
    expect((await auth.login({ account: 'b@example.com', password: 'old-pass-1' }, '1.1.1.1')).user.email)
      .toBe('b@example.com');
  });
});

describe('OIDC 忘记密码直达重置页', () => {
  const env = {
    OIDC_ISSUER: 'https://auth.example/oidc',
    OIDC_CLIENT_ID: 'cid',
    OIDC_CLIENT_SECRET: 'secret',
    OIDC_REDIRECT_URI: 'https://nav.example/api/auth/oidc/callback',
  };
  it('forgot 时带 first_screen=reset_password，普通登录不带', async () => {
    const svc = new OidcService(fakeRedis() as any, fakeCfg(env), fakeRepo() as any);
    const forgot = new URL(await svc.authorizeUrl('/', false, true));
    expect(forgot.searchParams.get('first_screen')).toBe('reset_password');
    const normal = new URL(await svc.authorizeUrl('/'));
    expect(normal.searchParams.get('first_screen')).toBeNull();
  });
});
