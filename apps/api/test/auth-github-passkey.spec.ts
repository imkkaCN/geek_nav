/**
 * GitHub OAuth + Passkey 无感登录单测（mock fetch/Repository）。
 * 覆盖：未配置 503、回调建号、已验证邮箱关联、无邮箱建号、
 * Passkey 注册/登录 options challenge 入 Redis、未绑定凭据明确报错。
 */
import { AuthService } from '../src/auth/auth.service';
import { GithubService } from '../src/auth/github.service';
import { PasskeyService } from '../src/auth/passkey.service';

function fakeRepo(rows: any[] = []) {
  let seq = rows.reduce((m, r) => Math.max(m, r.id ?? 0), 0);
  return {
    rows,
    create: (x: any) => ({ ...x }),
    save: async (x: any) => { if (!x.id) x.id = ++seq; if (!rows.includes(x)) rows.push(x); return x; },
    findOne: async ({ where }: any) => rows.find((r) => Object.entries(where).every(([k, v]) => r[k] === v)) ?? null,
    find: async (opts: any = {}) => rows.filter((r) =>
      !opts.where || Object.entries(opts.where).every(([k, v]) => r[k] === v)),
    count: async () => rows.length,
    remove: async (x: any) => { const i = rows.indexOf(x); if (i >= 0) rows.splice(i, 1); },
  };
}
const fakeRedis = () => {
  const m = new Map<string, string>();
  return { m, get: async (k: string) => m.get(k) ?? null,
    set: async (k: string, v: string) => { m.set(k, v); },
    del: async (k: string) => { m.delete(k); }, incrWindow: async () => 1, incrWindowTtl: async (_k: string, w: number) => ({ count: 1, ttlSec: w }), ttlSec: async () => 0 };
};
const cfgOf = (env: Record<string, string>) => ({ get: (k: string) => env[k] }) as any;
const GH_ENV = { GITHUB_CLIENT_ID: 'cid', GITHUB_CLIENT_SECRET: 'sec', GITHUB_CALLBACK_URL: 'https://nav.example.com/api/auth/github/callback' };

describe('github oauth', () => {
  it('未配置明确 503', async () => {
    const svc = new GithubService(fakeRedis() as any, cfgOf({}));
    expect(svc.configured).toBe(false);
    await expect(svc.authorizeUrl()).rejects.toThrow('未配置');
  });
  it('回调取 profile，只认 verified 邮箱', async () => {
    const redis = fakeRedis();
    const svc = new GithubService(redis as any, cfgOf(GH_ENV));
    const url = await svc.authorizeUrl();
    const state = new URL(url).searchParams.get('state')!;
    expect(url).toContain('github.com/login/oauth/authorize');
    svc.fetchFn = (async (u: string) => {
      if (u.includes('access_token')) return { ok: true, json: async () => ({ access_token: 'tok' }) };
      if (u.endsWith('/user/emails')) return { ok: true, json: async () => [
        { email: 'unverified@test.dev', primary: true, verified: false },
        { email: 'real@test.dev', primary: false, verified: true }] };
      return { ok: true, json: async () => ({ id: 42, login: 'octo', name: 'Octo', avatar_url: 'https://a/b.png' }) };
    }) as any;
    const profile = await svc.handleCallback('code1', state);
    expect(profile).toEqual({ id: '42', login: 'octo', email: 'real@test.dev', name: 'Octo', avatar: 'https://a/b.png' });
    await expect(svc.handleCallback('code1', state)).rejects.toThrow('状态已过期'); // state 一次性
  });
  it('无感建号 + 邮箱关联 + 重复登录不建新号', async () => {
    const users = fakeRepo([{ id: 1, email: 'real@test.dev', nickname: 'old', role: 'admin', githubId: null, avatarUrl: null }]);
    const auth = new AuthService(users as any, fakeRedis() as any, cfgOf({}));
    const r1 = await auth.loginByGithub({ id: '42', login: 'octo', email: 'real@test.dev' });
    expect(r1.user.id).toBe(1); // 关联已有
    expect(users.rows[0].githubId).toBe('42');
    const r2 = await auth.loginByGithub({ id: '99', login: 'newbie', email: null });
    expect(r2.user.nickname).toBe('newbie'); // 无邮箱自动建号
    const r3 = await auth.loginByGithub({ id: '99', login: 'newbie', email: null });
    expect(r3.user.id).toBe(r2.user.id);
    expect(users.rows.length).toBe(2);
  });
});

describe('passkey', () => {
  it('注册/登录 options 带 challenge 并入 Redis', async () => {
    const redis = fakeRedis();
    const svc = new PasskeyService(fakeRepo() as any, fakeRepo() as any, redis as any, cfgOf({}));
    const reg = await svc.registerOptions(null, 'nav.example.com');
    expect(reg.rp.id).toBe('nav.example.com');
    expect(reg.challenge).toBeTruthy();
    expect([...redis.m.keys()].some((k) => k.startsWith('passkey-reg:'))).toBe(true);
    const login = await svc.loginOptions('nav.example.com');
    expect(login.rpId).toBe('nav.example.com');
    expect([...redis.m.keys()].some((k) => k.startsWith('passkey-login:'))).toBe(true);
  });
  it('未绑定凭据登录明确报错（前端据此自动创建建号）', async () => {
    const svc = new PasskeyService(fakeRepo() as any, fakeRepo() as any, fakeRedis() as any, cfgOf({}));
    await expect(svc.loginVerify('nav.example.com', { id: 'unknown-cred' } as any))
      .rejects.toThrow('还没绑定');
  });
  it('删除唯一登录方式的 Passkey 被拒绝，有替代方式才可删', async () => {
    const soleUser: any = { id: 1, email: null, username: null, passwordHash: null, googleSub: null, githubId: null };
    const creds = fakeRepo([{ id: 10, userId: 1, credentialId: 'c1' }]);
    const svc = new PasskeyService(creds as any, fakeRepo([soleUser]) as any, fakeRedis() as any, cfgOf({}));
    await expect(svc.remove(1, 10)).rejects.toThrow('唯一的登录方式');
    expect(creds.rows).toHaveLength(1); // 未删
    // 绑定邮箱后可删
    soleUser.email = 'a@test.dev';
    await expect(svc.remove(1, 10)).resolves.toEqual({ ok: true });
    expect(creds.rows).toHaveLength(0);
    // 多个 Passkey 时删一个可（即使无其他方式）
    const creds2 = fakeRepo([{ id: 20, userId: 2, credentialId: 'c2' }, { id: 21, userId: 2, credentialId: 'c3' }]);
    const svc2 = new PasskeyService(creds2 as any,
      fakeRepo([{ id: 2, email: null, username: null, passwordHash: null, googleSub: null, githubId: null }]) as any,
      fakeRedis() as any, cfgOf({}));
    await expect(svc2.remove(2, 20)).resolves.toEqual({ ok: true });
    // 只有密码无邮箱/用户名不算替代方式；绑 Google 算
    const creds3 = fakeRepo([{ id: 30, userId: 3, credentialId: 'c4' }]);
    const u3: any = { id: 3, email: null, username: null, passwordHash: 'h', googleSub: null, githubId: null };
    const svc3 = new PasskeyService(creds3 as any, fakeRepo([u3]) as any, fakeRedis() as any, cfgOf({}));
    await expect(svc3.remove(3, 30)).rejects.toThrow('唯一的登录方式');
    u3.googleSub = 'g1';
    await expect(svc3.remove(3, 30)).resolves.toEqual({ ok: true });
  });
  it('providers 含四种方式', () => {
    const auth = new AuthService(fakeRepo() as any, fakeRedis() as any, cfgOf({}),
      { configured: false } as any, { configured: false } as any, { configured: true } as any);
    expect(auth.providers()).toMatchObject({
      emailCode: { configured: false }, google: { configured: false },
      github: { configured: true }, passkey: { configured: true },
    });
  });
});
