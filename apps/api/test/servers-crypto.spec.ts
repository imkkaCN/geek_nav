/**
 * servers：仅本人（管理员无特权、他人统一 404）、凭据 AES-256-GCM 加密存储、
 * 响应永不含明文/密文（只 has* 布尔）、MASTER_KEY 未配置带凭据写请求 503、
 * agent token 只存哈希、明文只回一次。
 */
import { randomBytes } from 'crypto';
import { ServersService } from '../src/servers/servers.service';
import { decryptSecret, encryptSecret } from '../src/common/crypto';
import { admin, fakeCfg, fakeRepo, other, user } from './fake-repo';

const KEY = randomBytes(32).toString('base64');

describe('crypto', () => {
  it('AES-256-GCM 往返；密文不含明文；错密钥解不开', () => {
    const enc = encryptSecret('s3cret-password', KEY);
    expect(enc.startsWith('v1:')).toBe(true);
    expect(enc).not.toContain('s3cret');
    expect(decryptSecret(enc, KEY)).toBe('s3cret-password');
    expect(() => decryptSecret(enc, randomBytes(32).toString('base64'))).toThrow();
    expect(() => encryptSecret('x', undefined)).toThrow(/MASTER_KEY/);
    expect(() => encryptSecret('x', 'too-short')).toThrow(/32/);
  });
});

describe('servers', () => {
  function setup(env: Record<string, string> = { MASTER_KEY: KEY }) {
    const repo = fakeRepo();
    return { repo, svc: new ServersService(repo as any, fakeCfg(env)) };
  }

  it('创建带凭据：库里是密文，响应只有 hasSecret、无明文/密文', async () => {
    const { repo, svc } = setup();
    const created: any = await svc.create(user, { name: '家里', host: '192.168.1.12', sshUser: 'alice', secret: 'plain-pass' });
    expect(created.hasSecret).toBe(true);
    expect(JSON.stringify(created)).not.toContain('plain-pass');
    expect(created.secretEncrypted).toBeUndefined();
    const stored = repo.rows[0];
    expect(stored.secretEncrypted).not.toContain('plain-pass');
    expect(decryptSecret(stored.secretEncrypted, KEY)).toBe('plain-pass');
    const listed: any = await svc.list(user);
    expect(JSON.stringify(listed)).not.toContain(stored.secretEncrypted);
  });

  it('仅本人：他人与管理员都看不到/改不了/删不了，统一 404；列表互不可见', async () => {
    const { svc } = setup();
    const mine: any = await svc.create(user, { name: 'a', host: 'h1' });
    await svc.create(other, { name: 'b', host: 'h2' });
    expect((await svc.list(user)).servers.map((s: any) => s.name)).toEqual(['a']);
    expect((await svc.list(admin)).servers).toEqual([]);
    for (const actor of [other, admin]) {
      await expect(svc.get(actor, mine.id)).rejects.toMatchObject({ status: 404 });
      await expect(svc.update(actor, mine.id, { name: 'hack' })).rejects.toMatchObject({ status: 404 });
      await expect(svc.remove(actor, mine.id)).rejects.toMatchObject({ status: 404 });
      await expect(svc.rotateAgentToken(actor, mine.id)).rejects.toMatchObject({ status: 404 });
    }
    await expect(svc.get(user, 999)).rejects.toMatchObject({ status: 404 });
  });

  it('MASTER_KEY 未配置：带凭据 503 MASTER_KEY_NOT_CONFIGURED，不带凭据可建', async () => {
    const { repo, svc } = setup({});
    await expect(svc.create(user, { name: 'a', host: 'h', secret: 'x' }))
      .rejects.toMatchObject({ status: 503, response: { code: 'MASTER_KEY_NOT_CONFIGURED' } });
    expect(repo.rows).toHaveLength(0); // 不明文落库
    const ok: any = await svc.create(user, { name: 'a', host: 'h' });
    expect(ok.hasSecret).toBe(false);
    await expect(svc.update(user, ok.id, { secret: 'x' })).rejects.toMatchObject({ status: 503 });
  });

  it('更新凭据重加密、clearSecret 清除；Docker TLS 三件套齐才 hasDockerTls', async () => {
    const { repo, svc } = setup();
    // 现行入口：ssh 型 + dockerHost 混合连接（纯 docker_tcp_tls 新建已下线，见 navfix.spec）
    const s: any = await svc.create(user, {
      name: 'd', host: 'h', connType: 'ssh', dockerHost: 'h', secret: 'old-pass',
      dockerTlsCa: 'CA', dockerTlsCert: 'CERT', dockerTlsKey: 'KEY',
    });
    expect(s.hasDockerTls).toBe(true);
    expect(JSON.stringify(s)).not.toContain('CERT');
    await svc.update(user, s.id, { secret: 'new-pass' });
    expect(decryptSecret(repo.rows[0].secretEncrypted, KEY)).toBe('new-pass');
    const cleared: any = await svc.update(user, s.id, { clearSecret: true });
    expect(cleared.hasDockerTls).toBe(false);
    expect(repo.rows[0].dockerTlsKeyEnc).toBeNull();
  });

  it('agent token：明文只回一次，库里只存哈希，轮换后旧哈希失效', async () => {
    const { repo, svc } = setup();
    const s: any = await svc.create(user, { name: 'a', host: 'h' });
    const { agentToken } = await svc.rotateAgentToken(user, s.id);
    expect(agentToken).toHaveLength(64);
    expect(repo.rows[0].agentTokenHash).not.toBe(agentToken);
    expect(repo.rows[0].agentTokenHash).toHaveLength(64);
    const firstHash = repo.rows[0].agentTokenHash;
    await svc.rotateAgentToken(user, s.id);
    expect(repo.rows[0].agentTokenHash).not.toBe(firstHash);
    const got: any = await svc.get(user, s.id);
    expect(got.hasAgentToken).toBe(true);
    expect(JSON.stringify(got)).not.toContain(agentToken);
  });
});
