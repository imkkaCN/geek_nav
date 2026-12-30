/**
 * 邮箱验证码：未配置 503+错误码、哈希存储（Redis 无明文码）、TTL/冷却/限流/尝试上限、
 * 校验成功消费、验证码登录自动建号。
 * Google：未配置 503、state 一次性、mock fetch 全流程、邮箱未验证拒绝、按 sub/邮箱关联。
 */
import { EmailCodeService } from '../src/auth/email-code.service';
import { MailerService } from '../src/auth/mailer.service';
import { GoogleService } from '../src/auth/google.service';
import { AuthService } from '../src/auth/auth.service';
import { fakeCfg, fakeRedis, fakeRepo } from './fake-repo';

const EMAIL_ENV = { RESEND_API_KEY: 'test-key', MAIL_FROM: 'noreply@test.dev', EMAIL_CODE_SECRET: 'test-secret' };

function setupEmail(env: Record<string, string> = EMAIL_ENV) {
  const redis = fakeRedis();
  const mailer = new MailerService(fakeCfg(env));
  const sent: Array<{ email: string; code: string }> = [];
  mailer.fetchFn = (async (_url: any, init: any) => {
    const body = JSON.parse(init.body);
    sent.push({ email: body.to[0], code: /(\d{6})/.exec(body.text)![1] });
    return { ok: true, json: async () => ({}) };
  }) as any;
  const svc = new EmailCodeService(redis as any, fakeCfg(env), mailer);
  return { redis, mailer, sent, svc };
}

describe('email code', () => {
  it('未配置明确 503 EMAIL_NOT_CONFIGURED，不假装已发送', async () => {
    const { svc } = setupEmail({});
    await expect(svc.send('a@test.dev', '1.1.1.1'))
      .rejects.toMatchObject({ status: 503, response: { code: 'EMAIL_NOT_CONFIGURED' } });
    expect(svc.configured).toBe(false);
  });

  it('发送后 Redis 只存哈希无明文；正确码校验通过且被消费', async () => {
    const { redis, sent, svc } = setupEmail();
    await svc.send('A@Test.dev', '1.1.1.1');
    expect(sent).toHaveLength(1);
    const stored = [...redis.store.values()].map((e) => e.v).join(' ');
    expect(stored).not.toContain(sent[0].code);
    await svc.verify('a@test.dev', sent[0].code);
    await expect(svc.verify('a@test.dev', sent[0].code))
      .rejects.toMatchObject({ response: { code: 'EMAIL_CODE_INVALID' } });
  });

  it('冷却 60s 内重发 429；错码计尝试，5 次后作废', async () => {
    const { sent, svc } = setupEmail();
    await svc.send('a@test.dev', '1.1.1.1');
    await expect(svc.send('a@test.dev', '1.1.1.1'))
      .rejects.toMatchObject({ status: 429, response: { code: 'EMAIL_CODE_COOLDOWN' } });
    const wrong = sent[0].code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++)
      await expect(svc.verify('a@test.dev', wrong)).rejects.toMatchObject({ status: 400 });
    await expect(svc.verify('a@test.dev', sent[0].code))
      .rejects.toMatchObject({ status: 429, response: { code: 'EMAIL_CODE_TOO_MANY_ATTEMPTS' } });
  });

  it('过期验证码拒绝（EMAIL_CODE_EXPIRED）', async () => {
    const { redis, sent, svc } = setupEmail();
    await svc.send('a@test.dev', '1.1.1.1');
    const entry = redis.store.get('email-code:a@test.dev')!;
    const rec = JSON.parse(entry.v);
    rec.expiresAt = Date.now() - 1000;
    entry.v = JSON.stringify(rec);
    await expect(svc.verify('a@test.dev', sent[0].code))
      .rejects.toMatchObject({ response: { code: 'EMAIL_CODE_EXPIRED' } });
  });

  it('发信失败 502 且不留可用验证码', async () => {
    const { mailer, redis, svc } = setupEmail();
    mailer.fetchFn = (async () => ({ ok: false, json: async () => ({}) })) as any;
    await expect(svc.send('a@test.dev', '1.1.1.1'))
      .rejects.toMatchObject({ status: 502, response: { code: 'EMAIL_SEND_FAILED' } });
    expect(await redis.get('email-code:a@test.dev')).toBeNull();
  });

  it('SMTP 配置时走 SMTP 发信（自建邮件服务器），configured=true', async () => {
    const env = {
      SMTP_HOST: '192.0.2.10', SMTP_PORT: '587', SMTP_USER: 'noreply@example.com',
      SMTP_PASSWORD: 'x', MAIL_FROM: 'GeekNav <noreply@example.com>', EMAIL_CODE_SECRET: 's',
    };
    const mailer = new MailerService(fakeCfg(env));
    const sent: any[] = [];
    mailer.smtpTransport = { sendMail: async (o: any) => { sent.push(o); return {}; } };
    const svc = new EmailCodeService(fakeRedis() as any, fakeCfg(env), mailer);
    expect(svc.configured).toBe(true);
    await svc.send('a@test.dev', '1.1.1.1');
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('a@test.dev');
    expect(sent[0].from).toContain('noreply@example.com');
    expect(sent[0].text).toMatch(/\d{6}/);
  });

  it('验证码登录自动建号（首用户管理员），再次登录同账号', async () => {
    const { sent, svc } = setupEmail();
    const users = fakeRepo();
    const auth = new AuthService(users as any, fakeRedis() as any, fakeCfg(EMAIL_ENV), svc);
    await svc.send('new@test.dev', '1.1.1.1');
    const first = await auth.loginByEmailCode('new@test.dev', sent[0].code, '1.1.1.1');
    expect(first.user.role).toBe('admin');
    expect(first.token).toHaveLength(64);
    // 冷却键在 svc 的 redis 里；换一个邮箱验证普通用户
    await svc.send('two@test.dev', '1.1.1.1');
    const second = await auth.loginByEmailCode('two@test.dev', sent[1].code, '1.1.1.1');
    expect(second.user.role).toBe('user');
    expect(auth.providers()).toEqual({
      password: { configured: true }, username: false, emailCode: { configured: true }, google: { configured: false },
      github: { configured: false }, oidc: { configured: false, accountUrl: null, displayName: '统一账号' }, passkey: { configured: true }, registerEnabled: true,
    });
  });
});

const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csecret',
  GOOGLE_CALLBACK_URL: 'https://home.example.com/api/auth/google/callback',
};
function setupGoogle(env: Record<string, string> = GOOGLE_ENV, userinfo: any = {}) {
  const redis = fakeRedis();
  const svc = new GoogleService(redis as any, fakeCfg(env));
  svc.fetchFn = (async (url: any) => {
    if (String(url).includes('oauth2.googleapis.com/token'))
      return { ok: true, json: async () => ({ access_token: 'at' }) };
    return {
      ok: true,
      json: async () => ({ sub: 'g-1', email: 'g@test.dev', email_verified: true, name: 'G User', ...userinfo }),
    };
  }) as any;
  return { redis, svc };
}

describe('google oauth', () => {
  it('未配置明确 503 GOOGLE_NOT_CONFIGURED', async () => {
    const { svc } = setupGoogle({});
    await expect(svc.authorizeUrl())
      .rejects.toMatchObject({ status: 503, response: { code: 'GOOGLE_NOT_CONFIGURED' } });
    await expect(svc.handleCallback('c', 's')).rejects.toMatchObject({ status: 503 });
  });

  it('authorizeUrl 带 state；回调全流程取 profile；state 一次性', async () => {
    const { svc } = setupGoogle();
    const url = await svc.authorizeUrl();
    const state = new URL(url).searchParams.get('state')!;
    expect(state).toBeTruthy();
    expect(url).toContain('accounts.google.com');
    const profile = await svc.handleCallback('code-1', state);
    expect(profile).toMatchObject({ sub: 'g-1', email: 'g@test.dev' });
    await expect(svc.handleCallback('code-1', state))
      .rejects.toMatchObject({ response: { code: 'GOOGLE_STATE_INVALID' } });
    await expect(svc.handleCallback('code-1', 'bogus'))
      .rejects.toMatchObject({ response: { code: 'GOOGLE_STATE_INVALID' } });
  });

  it('Google 邮箱未验证拒绝', async () => {
    const { svc } = setupGoogle(GOOGLE_ENV, { email_verified: false });
    const state = new URL(await svc.authorizeUrl()).searchParams.get('state')!;
    await expect(svc.handleCallback('c', state))
      .rejects.toMatchObject({ response: { code: 'GOOGLE_EMAIL_UNVERIFIED' } });
  });

  it('loginByGoogle：自动建号、按邮箱关联已有账号并绑 sub', async () => {
    const users = fakeRepo([{ id: 5, email: 'g@test.dev', nickname: 'old', role: 'user', googleSub: null }]);
    const auth = new AuthService(users as any, fakeRedis() as any, fakeCfg(GOOGLE_ENV));
    const linked = await auth.loginByGoogle({ sub: 'g-1', email: 'g@test.dev', name: 'G' });
    expect(linked.user.id).toBe(5);
    expect(users.rows[0].googleSub).toBe('g-1');
    const again = await auth.loginByGoogle({ sub: 'g-1', email: 'g@test.dev' });
    expect(again.user.id).toBe(5);
    const fresh = await auth.loginByGoogle({ sub: 'g-2', email: 'h@test.dev' });
    expect(fresh.user.role).toBe('user'); // 已有用户，不再首用户管理员
  });
});
