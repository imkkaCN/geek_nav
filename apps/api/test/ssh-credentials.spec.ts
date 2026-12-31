/**
 * SSH_CREDENTIALS_ENABLED 开关（飞牛审核整改）：
 * 关 = 不保存密码、不支持私钥、不自动登录，已存凭据忽略，手工短期密码可用；
 * 开 = 原行为（加密保存、自动连接）。
 */
import { randomBytes } from 'crypto';
import { ServersService } from '../src/servers/servers.service';
import { sshConnectConfig, sshCredentialsEnabled } from '../src/ops/ssh';
import { encryptSecret } from '../src/common/crypto';
import { fakeCfg, fakeRepo, user } from './fake-repo';

const KEY = randomBytes(32).toString('base64');
const row = (over: any = {}) => ({
  host: 'example.invalid', port: 22, connType: 'ssh', sshUser: 'alice', sshPort: 22,
  authType: 'password', secretEncrypted: encryptSecret('saved-pass', KEY), sshHostKey: null, ...over,
}) as any;

describe('ssh credentials switch', () => {
  it('默认开，false/0/no 关', () => {
    expect(sshCredentialsEnabled(fakeCfg({}))).toBe(true);
    for (const v of ['false', '0', 'no']) expect(sshCredentialsEnabled(fakeCfg({ SSH_CREDENTIALS_ENABLED: v }))).toBe(false);
  });

  it('关：无手工密码不自动登录（已存凭据忽略），手工密码可用，私钥禁用', () => {
    const cfg = fakeCfg({ MASTER_KEY: KEY, SSH_CREDENTIALS_ENABLED: 'false' });
    expect(() => sshConnectConfig(row(), cfg)).toThrow(/每次手工输入/);
    const conf = sshConnectConfig(row(), cfg, 'manual-pass');
    expect(conf.password).toBe('manual-pass');
    expect(conf.privateKey).toBeUndefined();
    expect(() => sshConnectConfig(row({ authType: 'key' }), cfg, 'x')).toThrow(/私钥/);
  });

  it('开：已存凭据自动连接（原行为）', () => {
    const cfg = fakeCfg({ MASTER_KEY: KEY });
    expect(sshConnectConfig(row(), cfg).password).toBe('saved-pass');
    expect(sshConnectConfig(row({ authType: 'key' }), cfg).privateKey).toBe('saved-pass');
  });

  it('关：API 拒绝保存密码/私钥；无凭据可建且 hasSecret=false', async () => {
    const svc = new ServersService(fakeRepo() as any, fakeCfg({ MASTER_KEY: KEY, SSH_CREDENTIALS_ENABLED: 'false' }));
    await expect(svc.create(user, { name: 'a', host: 'h', sshUser: 'alice', secret: 'p' } as any)).rejects.toThrow(/不保存 SSH 密码/);
    await expect(svc.create(user, { name: 'a', host: 'h', sshUser: 'alice', authType: 'key' } as any)).rejects.toThrow(/不保存 SSH 密码/);
    const created: any = await svc.create(user, { name: 'a', host: 'h', sshUser: 'alice' } as any);
    expect(created.hasSecret).toBe(false);
    await expect(svc.update(user, created.id, { secret: 'p' } as any)).rejects.toThrow(/不保存 SSH 密码/);
  });
});
