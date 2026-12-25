/**
 * 单项告警绑定 + 邮件通道单测（2026-12-24）：
 * - email 渠道校验、未配置 Resend 明确不可用、配置后经 Resend 真实发送（fake fetch）；
 * - 绑定 CRUD 用户隔离（目标/渠道归属校验、docker key 格式）；
 * - 有绑定只发绑定渠道（忽略 scope）+ 规则覆盖全局；无绑定保持全局+scope；
 * - Docker 容器停止/不健康/缺失告警、列表失败不误报、去重；
 * - alert_bindings 迁移 SQL（中文注释/索引/FK）。
 */
import { createServer, Server as HttpServer } from 'http';
import { randomBytes } from 'crypto';
import { NezhaService, containerAlertKind, parseChannelIds } from '../src/nezha/nezha.service';
import { AlertBindings1736400000000, ALERT_BINDINGS_SQL } from '../src/database/migrations/1736400000000-AlertBindings';
import { fakeCfg, fakeRepo, other, user } from './fake-repo';

const KEY = randomBytes(32).toString('base64');

function setup(env: Record<string, string> = { MASTER_KEY: KEY }) {
  const serversRepo = fakeRepo([
    { id: 10, ownerId: user.id, name: 'mine', host: '127.0.0.1', connType: 'ssh', sshUser: 'root', authType: 'none', lastSeenAt: new Date() },
    { id: 11, ownerId: other.id, name: 'theirs', host: '127.0.0.1', connType: 'ssh', sshUser: 'root', authType: 'none' },
  ]);
  const repos = {
    services: fakeRepo(), channels: fakeRepo(), alertConfigs: fakeRepo(),
    status: fakeRepo(), bindings: fakeRepo(),
  };
  const svc = new NezhaService(
    repos.services as any, repos.channels as any, repos.alertConfigs as any,
    serversRepo as any, repos.status as any, fakeCfg(env), repos.bindings as any,
  );
  return { svc, repos, serversRepo };
}
const seedDownService = (repos: any, id = 1) => repos.services.rows.push({
  id, userId: user.id, name: 'svc-down', type: 'tcp', target: '127.0.0.1', port: 1234,
  enabled: true, intervalSec: 3600, lastStatus: 'down', lastMessage: 'TCP 连接失败',
  lastCheckedAt: new Date(), sslExpiresAt: null,
});

describe('alert binding util', () => {
  it('parseChannelIds 去重/过滤脏数据', () => {
    expect(parseChannelIds('1,2,2, x,0,-3,')).toEqual([1, 2]);
    expect(parseChannelIds('')).toEqual([]);
    expect(parseChannelIds(null)).toEqual([]);
  });
  it('containerAlertKind：running/up 正常，unhealthy 优先，其余停止', () => {
    expect(containerAlertKind('running', 'Up 2 hours (healthy)')).toBeNull();
    expect(containerAlertKind('running', 'Up 2 hours (unhealthy)')).toBe('unhealthy');
    expect(containerAlertKind('exited', 'Exited (1) 3 minutes ago')).toBe('stopped');
    expect(containerAlertKind('restarting', 'Restarting (1) 5 seconds ago')).toBe('stopped');
    expect(containerAlertKind('created', 'Created')).toBe('stopped');
  });
});

describe('邮件通道（Resend）', () => {
  it('校验收件邮箱；未配置时 list 标注不可用、test 明确失败不假装', async () => {
    const { svc } = setup();
    await expect(svc.createChannel(user, { name: 'm', type: 'email', url: 'not-an-email' } as any))
      .rejects.toThrow(/收件邮箱/);
    const ch = await svc.createChannel(user, { name: '我的邮箱', type: 'email', url: 'me@example.com' } as any);
    const list = await svc.listChannels(user);
    expect(list.emailConfigured).toBe(false);
    const r = await svc.testChannel(user, ch.id);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('未配置 Resend');
  });

  it('配置后经 Resend 真实发送（收件/主题正确）；Resend 报错回失败', async () => {
    const { svc } = setup({ MASTER_KEY: KEY, RESEND_API_KEY: 're_test', MAIL_FROM: 'nav@example.com' });
    const ch = await svc.createChannel(user, { name: '我的邮箱', type: 'email', url: 'me@example.com' } as any);
    expect((await svc.listChannels(user)).emailConfigured).toBe(true);
    let sent: any = null;
    svc.fetchFn = (async (url: string, init: any) => {
      sent = { url, body: JSON.parse(init.body), auth: init.headers.Authorization };
      return { ok: true, status: 200, body: { cancel: async () => {} } };
    }) as any;
    const r = await svc.testChannel(user, ch.id);
    expect(r.ok).toBe(true);
    expect(sent.url).toBe('https://api.resend.com/emails');
    expect(sent.body.to).toEqual(['me@example.com']);
    expect(sent.body.from).toBe('nav@example.com');
    expect(sent.body.subject).toContain('测试通知');
    expect(sent.auth).toBe('Bearer re_test');
    svc.fetchFn = (async () => ({ ok: false, status: 422, body: { cancel: async () => {} } })) as any;
    const r2 = await svc.testChannel(user, ch.id);
    expect(r2.ok).toBe(false);
    expect(r2.message).toContain('422');
  });
});

describe('绑定 CRUD 与隔离', () => {
  it('upsert/list/remove：目标与渠道归属校验、docker key 格式、他人不可见', async () => {
    const { svc } = setup();
    const ch = await svc.createChannel(user, { name: 'bark', type: 'bark', url: 'https://api.day.app/k' } as any);
    const otherCh = await svc.createChannel(other, { name: 'x', type: 'bark', url: 'https://api.day.app/k2' } as any);

    const b = await svc.upsertBinding(user, {
      targetType: 'server', targetKey: '10', targetName: 'mine', channelIds: [ch.id], cpuThreshold: 80,
    } as any);
    expect(b).toMatchObject({ targetType: 'server', targetKey: '10', channelIds: [ch.id], cpuThreshold: 80, memThreshold: null });
    // upsert 同目标更新而非新增
    const b2 = await svc.upsertBinding(user, {
      targetType: 'server', targetKey: '10', channelIds: [ch.id], cpuThreshold: 70, offlineAlert: false,
    } as any);
    expect(b2.id).toBe(b.id);
    expect(b2.cpuThreshold).toBe(70);
    expect((await svc.listBindings(user)).bindings).toHaveLength(1);
    expect((await svc.listBindings(other)).bindings).toHaveLength(0);

    await expect(svc.upsertBinding(user, { targetType: 'server', targetKey: '11', channelIds: [ch.id] } as any))
      .rejects.toThrow(/服务器不存在/);
    await expect(svc.upsertBinding(user, { targetType: 'server', targetKey: '10', channelIds: [otherCh.id] } as any))
      .rejects.toThrow(/渠道不存在/);
    await expect(svc.upsertBinding(user, { targetType: 'docker', targetKey: '10:bad name!', channelIds: [ch.id] } as any))
      .rejects.toThrow(/服务器ID:容器名/);
    const d = await svc.upsertBinding(user, { targetType: 'docker', targetKey: '10:nginx', channelIds: [ch.id] } as any);
    expect(d.serverId).toBe(10);
    await expect(svc.removeBinding(other, b.id)).rejects.toThrow(/不存在/);
    await svc.removeBinding(user, b.id);
    expect((await svc.listBindings(user)).bindings.map((x) => x.id)).toEqual([d.id]);
  });
});

describe('绑定触发（本地 webhook）', () => {
  let server: HttpServer; let port: number; let hits: any[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => { hits.push({ url: req.url, ...JSON.parse(body || '{}') }); res.writeHead(200); res.end('ok'); });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as any).port;
  });
  afterAll(() => server.close());

  it('服务 down：有绑定只发绑定渠道（忽略 scope），全局 both 渠道不发', async () => {
    hits = [];
    const { svc, repos } = setup();
    // 绑定渠道 scope=server（按全局分流本不该收服务告警），绑定即明确选择
    const bound = await svc.createChannel(user, { name: 'bound', type: 'webhook', url: `http://127.0.0.1:${port}/bound`, scope: 'server' } as any);
    await svc.createChannel(user, { name: 'global', type: 'webhook', url: `http://127.0.0.1:${port}/global`, scope: 'both' } as any);
    seedDownService(repos);
    await svc.upsertBinding(user, { targetType: 'service', targetKey: '1', channelIds: [bound.id] } as any);
    await svc.tick();
    expect(hits.map((h) => h.url)).toEqual(['/bound']);
    expect(hits[0].title).toContain('svc-down');
  });

  it('服务 down：无绑定保持全局+scope（存量行为）', async () => {
    hits = [];
    const { svc, repos } = setup();
    await svc.createChannel(user, { name: 'global', type: 'webhook', url: `http://127.0.0.1:${port}/global`, scope: 'both' } as any);
    await svc.createChannel(user, { name: 'srvonly', type: 'webhook', url: `http://127.0.0.1:${port}/srv`, scope: 'server' } as any);
    seedDownService(repos);
    await svc.tick();
    expect(hits.map((h) => h.url)).toEqual(['/global']);
  });

  it('绑定规则覆盖：serviceDownAlert=false 不发；服务器 CPU 绑定阈值低于全局时触发', async () => {
    hits = [];
    const { svc, repos } = setup();
    const ch = await svc.createChannel(user, { name: 'h', type: 'webhook', url: `http://127.0.0.1:${port}/h` } as any);
    seedDownService(repos);
    await svc.upsertBinding(user, {
      targetType: 'service', targetKey: '1', channelIds: [ch.id], serviceDownAlert: false,
    } as any);
    // 服务器 CPU 50%：全局阈值 90 不触发，绑定阈值 40 触发
    repos.status.rows.push({
      serverId: 10, cpuPct: 50, memPct: 10, diskPct: 10, lastSeenAt: new Date(),
    });
    await svc.upsertBinding(user, {
      targetType: 'server', targetKey: '10', channelIds: [ch.id], cpuThreshold: 40,
    } as any);
    await svc.tick();
    expect(hits).toHaveLength(1);
    expect(hits[0].title).toContain('CPU');
  });

  it('Docker：停止/不健康/缺失按绑定告警，列表失败不误报，去重保留', async () => {
    hits = [];
    const { svc } = setup();
    const ch = await svc.createChannel(user, { name: 'h', type: 'webhook', url: `http://127.0.0.1:${port}/h` } as any);
    await svc.upsertBinding(user, { targetType: 'docker', targetKey: '10:web', channelIds: [ch.id] } as any);
    await svc.upsertBinding(user, { targetType: 'docker', targetKey: '10:db', channelIds: [ch.id] } as any);
    await svc.upsertBinding(user, { targetType: 'docker', targetKey: '10:gone', channelIds: [ch.id] } as any);
    svc.dockerListFn = async () => [
      { name: 'web', state: 'exited', status: 'Exited (1) 2 minutes ago' },
      { name: 'db', state: 'running', status: 'Up 1 hour (unhealthy)' },
    ];
    await svc.tick();
    expect(hits.map((h) => h.title)).toEqual([
      expect.stringContaining('容器已停止：web'),
      expect.stringContaining('容器不健康：db'),
      expect.stringContaining('容器已停止：gone'),
    ]);
    // 61 秒后（过轮询节流）仍在去重窗口内，不重复发
    await svc.tick(new Date(Date.now() + 61_000));
    expect(hits).toHaveLength(3);

    // 列表拉取失败：整台跳过，不误报
    const s2 = setup();
    const ch2 = await s2.svc.createChannel(user, { name: 'h', type: 'webhook', url: `http://127.0.0.1:${port}/h2` } as any);
    await s2.svc.upsertBinding(user, { targetType: 'docker', targetKey: '10:web', channelIds: [ch2.id] } as any);
    s2.svc.dockerListFn = async () => { throw new Error('agent offline'); };
    hits = [];
    await s2.svc.tick();
    expect(hits).toHaveLength(0);

    // 停止开关关：不发
    const s3 = setup();
    const ch3 = await s3.svc.createChannel(user, { name: 'h', type: 'webhook', url: `http://127.0.0.1:${port}/h3` } as any);
    await s3.svc.upsertBinding(user, {
      targetType: 'docker', targetKey: '10:web', channelIds: [ch3.id], containerStoppedAlert: false,
    } as any);
    s3.svc.dockerListFn = async () => [{ name: 'web', state: 'exited', status: 'Exited (0)' }];
    hits = [];
    await s3.svc.tick();
    expect(hits).toHaveLength(0);
  });
});

describe('AlertBindings migration', () => {
  it('建表 SQL：中文注释/唯一键/索引/FK 级联，MySQL 5.7 兼容', async () => {
    expect(ALERT_BINDINGS_SQL).toContain("COMMENT='单项告警绑定(通道与规则)'");
    expect(ALERT_BINDINGS_SQL).toContain('UNIQUE KEY uq_alert_bindings_user_target (user_id, target_type, target_key)');
    expect(ALERT_BINDINGS_SQL).toContain('REFERENCES users(id) ON DELETE CASCADE');
    expect(ALERT_BINDINGS_SQL).toContain('REFERENCES servers(id) ON DELETE CASCADE');
    expect(ALERT_BINDINGS_SQL).toContain('REFERENCES service_monitors(id) ON DELETE CASCADE');
    expect(ALERT_BINDINGS_SQL).not.toMatch(/\bJSON\b|CHECK\s*\(/);
    const sqls: string[] = [];
    const q = { query: async (sql: string) => { sqls.push(sql); return [{ c: 1 }]; } } as any;
    await new AlertBindings1736400000000().up(q);
    expect(sqls[0]).toContain('CREATE TABLE IF NOT EXISTS alert_bindings');
    expect(sqls[2]).toContain('ALTER TABLE notify_channels');
    expect(sqls[2]).toContain('email');
  });
});
