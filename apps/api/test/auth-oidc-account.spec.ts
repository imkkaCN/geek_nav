/**
 * 原生账户中心代理：无 token 明确 OIDC_RELOGIN_REQUIRED；access 过期
 * refresh 轮换后重试；敏感操作被拒（permission_denied）透传不 refresh；
 * 资料修改后同步本地 nickname/avatarUrl；未配置 OIDC 保持 503。
 */
import { OidcService } from '../src/auth/oidc.service';
import { fakeCfg, fakeRedis, fakeRepo } from './fake-repo';

const env = {
  OIDC_ISSUER: 'https://auth.example/oidc',
  OIDC_CLIENT_ID: 'cid',
  OIDC_CLIENT_SECRET: 'secret',
  OIDC_REDIRECT_URI: 'https://nav.example/api/auth/oidc/callback',
};

function jsonRes(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (body === null ? '' : JSON.stringify(body)),
  } as any;
}

function setup(cfgEnv: Record<string, string> = env) {
  const users = fakeRepo([
    { id: 1, email: 'a@test.dev', nickname: '旧昵称', avatarUrl: null, role: 'admin' },
  ]);
  const redis = fakeRedis();
  const svc = new OidcService(redis as any, fakeCfg(cfgEnv), users as any);
  return { svc, users, redis, me: users.rows[0] as any };
}

describe('oidc account proxy', () => {
  it('未配置 OIDC：503 OIDC_NOT_CONFIGURED（开源默认不变）', async () => {
    const { svc, me } = setup({});
    await expect(svc.accountProxy(me, 'GET', 'my-account'))
      .rejects.toMatchObject({ response: { code: 'OIDC_NOT_CONFIGURED' } });
  });

  it('无 token：401 OIDC_RELOGIN_REQUIRED', async () => {
    const { svc, me } = setup();
    await expect(svc.accountProxy(me, 'GET', 'my-account'))
      .rejects.toMatchObject({ response: { code: 'OIDC_RELOGIN_REQUIRED' } });
  });

  it('scope 含 offline_access + identities，且带 prompt=consent 拿 refresh token', async () => {
    const { svc } = setup();
    const url = await svc.authorizeUrl('/profile#account');
    expect(new URL(url).searchParams.get('scope'))
      .toBe('openid email profile offline_access identities');
    // 只给 offline_access scope 不给 prompt=consent 时 Logto 不发
    // refresh token，access 过期后账户中心必 401（实测根因）
    expect(new URL(url).searchParams.get('prompt')).toBe('consent');
  });

  it('token 按会话隔离：一处退出清 token 不影响另一会话', async () => {
    const { svc, me } = setup();
    await svc.saveTokens(1, { accessToken: 'at-a', refreshToken: 'rt-a' }, 'sess-a');
    await svc.saveTokens(1, { accessToken: 'at-b', refreshToken: 'rt-b' }, 'sess-b');
    await svc.clearTokens(1, 'sess-a');
    svc.fetchFn = (async () => jsonRes(200, { id: 'u1' })) as any;
    await expect(svc.accountProxy(me, 'GET', 'my-account', undefined, 'sess-a'))
      .rejects.toMatchObject({ response: { code: 'OIDC_RELOGIN_REQUIRED' } });
    const r = await svc.accountProxy(me, 'GET', 'my-account', undefined, 'sess-b');
    expect(r.status).toBe(200);
  });

  it('并发 accountProxy 共用同一次 refresh，不重复用 refresh token', async () => {
    const { svc, me } = setup();
    await svc.saveTokens(1, { accessToken: 'old-at', refreshToken: 'old-rt', expiresAt: Date.now() - 1000 }, 'sess-a');
    let tokenCalls = 0;
    svc.fetchFn = (async (url: string, init: any) => {
      if (url.endsWith('/oidc/token')) {
        tokenCalls++;
        await new Promise((r) => setTimeout(r, 20));
        return jsonRes(200, { access_token: 'new-at', refresh_token: 'new-rt', expires_in: 3600 });
      }
      return init.headers.Authorization === 'Bearer new-at'
        ? jsonRes(200, { id: 'u1' }) : jsonRes(401, { code: 'auth.unauthorized' });
    }) as any;
    const [a, b] = await Promise.all([
      svc.accountProxy(me, 'GET', 'my-account', undefined, 'sess-a'),
      svc.accountProxy(me, 'GET', 'my-account/mfa-verifications', undefined, 'sess-a'),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(tokenCalls).toBe(1);
  });

  it('401 后 refresh 轮换并重试成功，新 refresh 落 Redis', async () => {
    const { svc, me, redis } = setup();
    await svc.saveTokens(1, { accessToken: 'old-at', refreshToken: 'old-rt' });
    const calls: string[] = [];
    svc.fetchFn = (async (url: string, init: any) => {
      calls.push(`${init?.method ?? 'GET'} ${url} ${init?.headers?.Authorization ?? ''}`);
      if (url.endsWith('/oidc/token')) {
        expect(String(init.body)).toContain('grant_type=refresh_token');
        return jsonRes(200, { access_token: 'new-at', refresh_token: 'new-rt', expires_in: 3600 });
      }
      if (init.headers.Authorization === 'Bearer old-at')
        return jsonRes(401, { code: 'auth.unauthorized', message: 'expired' });
      return jsonRes(200, { id: 'u1', name: '新昵称' });
    }) as any;
    const r = await svc.accountProxy(me, 'GET', 'my-account');
    expect(r.status).toBe(200);
    expect(calls).toHaveLength(3);
    const stored = JSON.parse((await redis.get('oidc-tokens:1'))!);
    expect(stored).toMatchObject({ accessToken: 'new-at', refreshToken: 'new-rt' });
  });

  it('敏感操作被拒透传 permission_denied，不 refresh', async () => {
    const { svc, me } = setup();
    await svc.saveTokens(1, { accessToken: 'at', refreshToken: 'rt' });
    let tokenCalls = 0;
    svc.fetchFn = (async (url: string) => {
      if (url.endsWith('/oidc/token')) tokenCalls++;
      return jsonRes(401, { code: 'verification_record.permission_denied', message: 'denied' });
    }) as any;
    const r = await svc.accountProxy(me, 'POST', 'my-account/password', { password: 'x'.repeat(9) });
    expect(r.status).toBe(401);
    expect((r.body as any).code).toBe('verification_record.permission_denied');
    expect(tokenCalls).toBe(0);
  });

  it('refresh 失败：清 token 并 401 OIDC_RELOGIN_REQUIRED', async () => {
    const { svc, me, redis } = setup();
    await svc.saveTokens(1, { accessToken: 'old-at', refreshToken: 'bad-rt' });
    svc.fetchFn = (async (url: string) => url.endsWith('/oidc/token')
      ? jsonRes(400, { error: 'invalid_grant' })
      : jsonRes(401, { code: 'auth.unauthorized', message: 'expired' })) as any;
    await expect(svc.accountProxy(me, 'GET', 'my-account'))
      .rejects.toMatchObject({ response: { code: 'OIDC_RELOGIN_REQUIRED' } });
    expect(await redis.get('oidc-tokens:1')).toBeNull();
  });

  it('PATCH 资料成功后同步本地 nickname/avatarUrl', async () => {
    const { svc, me, users } = setup();
    await svc.saveTokens(1, { accessToken: 'at', refreshToken: 'rt' });
    svc.fetchFn = (async () => jsonRes(200, { id: 'u1' })) as any;
    await svc.accountProxy(me, 'PATCH', 'my-account', { name: '新名字', avatar: 'https://x/a.png' });
    expect(users.rows[0].nickname).toBe('新名字');
    expect(users.rows[0].avatarUrl).toBe('https://x/a.png');
  });

  it('IdP 资料为空时回填本地昵称/头像到 IdP', async () => {
    const { svc, me } = setup();
    me.nickname = 'IMKKA';
    me.avatarUrl = 'https://avatars.example/u/1.png';
    await svc.saveTokens(1, { accessToken: 'at', refreshToken: 'rt' });
    const calls: any[] = [];
    svc.fetchFn = (async (url: string, init: any) => {
      calls.push({ url, method: init?.method, body: init?.body });
      return jsonRes(200, { id: 'u1' });
    }) as any;
    await svc.backfillProfile(me, { sub: 's1', email: 'a@test.dev' });
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('PATCH');
    expect(JSON.parse(calls[0].body)).toEqual({
      name: 'IMKKA', avatar: 'https://avatars.example/u/1.png',
    });
  });

  it('IdP 已有资料或本地无可回填值时不回填', async () => {
    const { svc, me } = setup();
    me.nickname = 'a'; // 邮箱前缀，不回填
    me.avatarUrl = '/uploads/avatars/old.png'; // 本地路径，不回填
    await svc.saveTokens(1, { accessToken: 'at', refreshToken: 'rt' });
    let called = 0;
    svc.fetchFn = (async () => { called++; return jsonRes(200, {}); }) as any;
    await svc.backfillProfile(me, { sub: 's1', email: 'a@test.dev' });
    expect(called).toBe(0);
    me.nickname = 'IMKKA';
    me.avatarUrl = 'https://avatars.example/u/1.png';
    await svc.backfillProfile(me, {
      sub: 's1', email: 'a@test.dev', name: '已有', picture: 'https://x/p.png',
    });
    expect(called).toBe(0);
  });

  it('换绑邮箱成功后同步本地 email', async () => {
    const { svc, me, users } = setup();
    await svc.saveTokens(1, { accessToken: 'at', refreshToken: 'rt' });
    svc.fetchFn = (async () => jsonRes(204, null)) as any;
    await svc.accountProxy(me, 'POST', 'my-account/primary-email',
      { email: 'New@Test.dev', newIdentifierVerificationRecordId: 'v1' });
    expect(users.rows[0].email).toBe('new@test.dev');
  });
});
