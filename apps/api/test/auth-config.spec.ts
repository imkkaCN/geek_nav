/**
 * 登录/发信配置搬后台（2026-12-30）：secret 加密落库只回掩码、留空不改、
 * env 锁定优先、公开注入无密钥、注册开关后端拒绝、OIDC discovery 测试。
 */
import { randomBytes } from 'crypto';
import { AuthConfigService } from '../src/auth/auth-config.service';
import { AuthService } from '../src/auth/auth.service';
import { fakeCfg, fakeRedis, fakeRepo } from './fake-repo';

const MASTER_KEY = randomBytes(32).toString('base64');

function setup(env: Record<string, string> = {}) {
  const configRepo = fakeRepo();
  const secretRepo = fakeRepo();
  const svc = new AuthConfigService(
    fakeCfg({ MASTER_KEY, ...env }) as any, configRepo as any, secretRepo as any);
  return { svc, configRepo, secretRepo };
}

describe('AuthConfigService', () => {
  it('保存 OIDC 后 configured，secret 加密落库、后台只回掩码、公开注入无密钥', async () => {
    const { svc, secretRepo } = setup();
    await svc.save({
      oidcEnabled: true, oidcIssuer: 'https://auth.example.com/oidc',
      oidcClientId: 'cid', oidcClientSecret: 'super-secret-value', oidcDisplayName: 'GeekAuth',
    });
    expect(svc.oidcConfigured).toBe(true);
    expect(svc.oidcDisplayName).toBe('GeekAuth');
    const stored = secretRepo.rows.find((r: any) => r.key === 'oidcClientSecret');
    expect(stored.valueEnc).toMatch(/^v1:/);
    expect(stored.valueEnc).not.toContain('super-secret-value');
    const view = await svc.adminView('https://nav.example.com');
    expect(view.fields.oidcClientSecret.value).toBe('••••alue');
    expect(view.fields.oidcIssuer.value).toBe('https://auth.example.com/oidc');
    expect(view.callbacks.oidc).toBe('https://nav.example.com/api/auth/oidc/callback');
    const pub = svc.publicConfig();
    expect(pub.authOidcConfigured).toBe('1');
    expect(pub.authOidcName).toBe('GeekAuth');
    expect(JSON.stringify(pub)).not.toContain('super-secret');
    expect(JSON.stringify(pub)).not.toContain('auth.example.com');
  });

  it('secret 留空保存不改，传 null 清除', async () => {
    const { svc } = setup();
    await svc.save({ googleClientId: 'gid', googleClientSecret: 'gsecret1' });
    await svc.save({ googleClientId: 'gid2', googleClientSecret: '' });
    expect(svc.get('googleClientSecret')).toBe('gsecret1');
    expect(svc.get('googleClientId')).toBe('gid2');
    await svc.save({ googleClientSecret: null });
    expect(svc.get('googleClientSecret')).toBe('');
    expect(svc.googleConfigured).toBe(false);
  });

  it('env 配了的项锁定：优先 env 且后台拒绝修改', async () => {
    const { svc } = setup({ OIDC_ISSUER: 'https://env.example.com/oidc' });
    await svc.ensureLoaded();
    expect(svc.get('oidcIssuer')).toBe('https://env.example.com/oidc');
    expect(svc.locked('oidcIssuer')).toBe(true);
    await expect(svc.save({ oidcIssuer: 'https://other.example.com/oidc' }))
      .rejects.toThrow('环境变量锁定');
    const view = await svc.adminView('https://nav.example.com');
    expect(view.fields.oidcIssuer.locked).toBe(true);
  });

  it('未配 MASTER_KEY 保存 secret 明确 503，不明文落库', async () => {
    const configRepo = fakeRepo(); const secretRepo = fakeRepo();
    const svc = new AuthConfigService(fakeCfg({}) as any, configRepo as any, secretRepo as any);
    await expect(svc.save({ smtpPassword: 'pw' })).rejects.toMatchObject({ status: 503 });
    expect(secretRepo.rows).toHaveLength(0);
  });

  it('启用开关关时即使配齐也不 configured；注册开关默认开', async () => {
    const { svc } = setup();
    expect(svc.registerEnabled).toBe(true);
    await svc.save({
      oidcIssuer: 'https://auth.example.com/oidc', oidcClientId: 'cid',
      oidcClientSecret: 's', oidcEnabled: false, registerEnabled: false,
    });
    expect(svc.oidcConfigured).toBe(false);
    expect(svc.registerEnabled).toBe(false);
    expect(svc.publicConfig().registerEnabled).toBe('0');
  });

  it('OIDC discovery 测试：端点齐全 ok，拉不到明确报错', async () => {
    const { svc } = setup();
    svc.fetchFn = (async () => ({
      ok: true,
      json: async () => ({
        issuer: 'https://auth.example.com/oidc',
        authorization_endpoint: 'https://auth.example.com/oidc/auth',
        token_endpoint: 'https://auth.example.com/oidc/token',
        userinfo_endpoint: 'https://auth.example.com/oidc/me',
      }),
    })) as any;
    const r = await svc.testOidc('https://auth.example.com/oidc');
    expect(r.ok).toBe(true);
    expect(r.pathConvention).toBe(true);
    svc.fetchFn = (async () => { throw new Error('ECONNREFUSED'); }) as any;
    await expect(svc.testOidc('https://auth.example.com/oidc'))
      .rejects.toThrow('OIDC discovery');
  });
});

describe('开放注册开关', () => {
  it('关时后端拒绝注册（已有用户后），开时可注册', async () => {
    const { svc } = setup();
    const users = fakeRepo([{ id: 1, email: 'a@test.dev', role: 'admin' }]);
    const auth = new AuthService(users as any, fakeRedis() as any, fakeCfg(),
      undefined, undefined, undefined, undefined, svc);
    await svc.save({ registerEnabled: false });
    await expect(auth.register(
      { email: 'b@test.dev', password: 'password1', confirmPassword: 'password1' }, null, '1.1.1.1'))
      .rejects.toMatchObject({ status: 403 });
    await svc.save({ registerEnabled: true });
    const r = await auth.register(
      { email: 'b@test.dev', password: 'password1', confirmPassword: 'password1' }, null, '1.1.1.1');
    expect(r.user.email).toBe('b@test.dev');
  });

  it('运维写/终端开关默认关，env 仅初始值，后台保存后 DB 优先', async () => {
    const a = setup(); await a.svc.ensureLoaded();
    expect(a.svc.opsWriteEnabled).toBe(false);
    expect(a.svc.opsTerminalEnabled).toBe(false);
    await a.svc.save({ opsWriteEnabled: true, opsTerminalEnabled: true });
    expect(a.svc.opsWriteEnabled).toBe(true);
    expect((await a.svc.adminView('https://nav.example.com')).enabled.opsTerminalEnabled).toBe(true);
    const b = setup({ OPS_WRITE_ENABLED: 'true' }); await b.svc.ensureLoaded();
    expect(b.svc.opsWriteEnabled).toBe(true);
    await b.svc.save({ opsWriteEnabled: false });
    expect(b.svc.opsWriteEnabled).toBe(false);
  });
});
