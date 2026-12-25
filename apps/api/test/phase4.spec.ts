/**
 * 第四阶段：lanUrl 清洗/清除、文件夹自身排序权限、状态点探测
 * （只探带 lanUrl、元数据拦截、在线/离线判定）、hasTls 别名、exec 终端门控。
 */
import * as http from 'http';
import { NavService } from '../src/nav/nav.service';
import { isBlockedProbeUrl, probeUrl } from '../src/nav/status-probe';
import { publicServer } from '../src/servers/servers.service';
import { openDockerExec } from '../src/ops/docker-exec';
import { fakeCfg, fakeRepo } from './fake-repo';

const admin = { id: 1, role: 'admin' } as any;
const user = { id: 2, role: 'user' } as any;
const other = { id: 3, role: 'user' } as any;

function setup() {
  const groups = fakeRepo([{ id: 11, name: '我的', visibility: 'private', ownerId: 2, sort: 0 }]);
  const items = fakeRepo([
    { id: 21, groupId: 11, title: 'mine', url: 'https://y.dev/', lanUrl: null, visibility: 'private', ownerId: 2, sort: 0 },
  ]);
  const folders = fakeRepo([
    { id: 31, groupId: 11, name: 'f1', visibility: 'private', ownerId: 2, sort: 0 },
    { id: 32, groupId: 11, name: 'f2', visibility: 'private', ownerId: 2, sort: 1 },
  ]);
  const fis = fakeRepo(); const hidden = fakeRepo();
  const byEntity: Record<string, any> = { NavGroup: groups, NavItem: items, Folder: folders, FolderItem: fis };
  const ds = {
    transaction: async (fn: any) => fn({
      findOne: async (entity: any, { where }: any) =>
        byEntity[entity.name].rows.find((r: any) => Object.entries(where).every(([k, v]) => r[k] === v)) ?? null,
      update: async (entity: any, id: number, partial: any) => {
        const row = byEntity[entity.name].rows.find((r: any) => r.id === id);
        if (row) Object.assign(row, partial);
      },
    }),
  };
  const nav = new NavService(groups as any, items as any, folders as any, fis as any, hidden as any, ds as any);
  return { nav, items, folders };
}

describe('lanUrl', () => {
  it('创建/更新保存 lanUrl，空串清除，非法协议/格式 400', async () => {
    const { nav, items } = setup();
    const created: any = await nav.createItem(user, {
      groupId: 11, title: 'NAS', url: 'https://nas.example.com/', lanUrl: 'http://192.168.1.11:5666',
    } as any);
    expect(created.lanUrl).toBe('http://192.168.1.11:5666/');
    const cleared: any = await nav.updateItem(user, 21, { lanUrl: 'http://192.168.1.12:3014' } as any);
    expect(cleared.lanUrl).toBe('http://192.168.1.12:3014/');
    const gone: any = await nav.updateItem(user, 21, { lanUrl: '' } as any);
    expect(gone.lanUrl).toBeNull();
    await expect(nav.updateItem(user, 21, { lanUrl: 'ftp://x' } as any)).rejects.toMatchObject({ status: 400 });
    await expect(nav.createItem(user, { groupId: 11, title: 'x', url: 'https://x.dev/', lanUrl: '不是地址' } as any))
      .rejects.toMatchObject({ status: 400 });
    expect(items.rows.find((r: any) => r.id === 21).lanUrl).toBeNull();
  });
});

describe('文件夹自身排序', () => {
  it('owner 可 reorderFolders 改 sort；别人私有 404', async () => {
    const { nav, folders } = setup();
    await nav.reorderFolders(user, [{ id: 32, sort: -1 }, { id: 31, sort: 5 }]);
    expect(folders.rows.find((r: any) => r.id === 32).sort).toBe(-1);
    expect(folders.rows.find((r: any) => r.id === 31).sort).toBe(5);
    await expect(nav.reorderFolders(other, [{ id: 31, sort: 0 }])).rejects.toMatchObject({ status: 404 });
    void admin;
  });
});

describe('状态点探测', () => {
  let server: http.Server; let base = '';
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/redir') { res.writeHead(302, { Location: '/ok' }); return res.end(); }
      if (req.url === '/nohead' && req.method === 'HEAD') { res.writeHead(405); return res.end(); }
      res.writeHead(req.url === '/auth' ? 401 : 200); res.end('ok');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(() => server.close());

  it('在线（含 401/重定向/HEAD 405 降级 GET）、离线、元数据拦截', async () => {
    expect((await probeUrl(`${base}/ok`)).status).toBe('online');
    expect((await probeUrl(`${base}/auth`)).status).toBe('online');
    expect((await probeUrl(`${base}/redir`)).status).toBe('online');
    expect((await probeUrl(`${base}/nohead`)).status).toBe('online');
    expect((await probeUrl('http://127.0.0.1:9/', 800)).status).toBe('offline');
    expect(isBlockedProbeUrl('http://169.254.169.254/latest/meta-data/')).toBe(true);
    expect(isBlockedProbeUrl('http://metadata.google.internal/')).toBe(true);
    expect(isBlockedProbeUrl('ftp://192.168.1.12/')).toBe(true);
    expect((await probeUrl('http://169.254.169.254/')).status).toBe('unknown');
  });

  it('itemStatus 只探带 lanUrl 的可见条目，其余 unknown 不泄露', async () => {
    const { nav, items } = setup();
    items.rows[0].lanUrl = `${base}/ok`;
    items.rows.push({ id: 22, groupId: 11, title: 'nol', url: `${base}/ok`, lanUrl: null, visibility: 'private', ownerId: 2, sort: 1 });
    const r = await nav.itemStatus(user, { ids: [21, 22, 999], mode: 'lan' } as any);
    expect(r.results).toEqual([
      expect.objectContaining({ id: 21, status: 'online' }),
      { id: 22, status: 'unknown', ms: null },
      { id: 999, status: 'unknown', ms: null },
    ]);
    // 别人看私有条目：unknown（不探、不泄露）
    const r2 = await nav.itemStatus(other, { ids: [21], mode: 'lan' } as any);
    expect(r2.results[0].status).toBe('unknown');
  });
});

describe('hasTls 与 exec 门控', () => {
  it('publicServer 同时回 hasTls/hasDockerTls 且不回密文', () => {
    const s: any = {
      id: 1, name: 'x', host: 'h', port: 2376, connType: 'docker_tcp_tls', sshUser: null,
      authType: 'none', status: 'unknown', lastSeenAt: null, createdAt: null, updatedAt: null,
      secretEncrypted: null, dockerTlsCaEnc: 'ENC_CA', dockerTlsCertEnc: 'ENC_CERT', dockerTlsKeyEnc: 'ENC_KEY',
      agentTokenHash: null, composeDirs: null, sshHostKey: null,
    };
    const pub = publicServer(s);
    expect(pub.hasTls).toBe(true);
    expect(pub.hasDockerTls).toBe(true);
    expect(JSON.stringify(pub)).not.toContain('ENC_');
    s.dockerTlsKeyEnc = null;
    expect(publicServer(s).hasTls).toBe(false);
  });

  it('docker_socket exec 未开 OPS_ALLOW_LOCAL_SOCKET 时 503 拒绝', async () => {
    const server: any = { connType: 'docker_socket' };
    await expect(openDockerExec(server, fakeCfg({}), 'abc123'))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'DOCKER_SOCKET_DISABLED' }) });
    const tlsServer: any = { connType: 'docker_tcp_tls', dockerTlsCaEnc: null, dockerTlsCertEnc: null, dockerTlsKeyEnc: null };
    await expect(openDockerExec(tlsServer, fakeCfg({}), 'abc123'))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'DOCKER_NOT_CONFIGURED' }) });
  });
});
