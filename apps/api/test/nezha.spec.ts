/**
 * 监控后端单测：ping host 校验（防注入）、SSL 天数、告警去重、SSRF 拦截、
 * 用户隔离、渠道 secret 加密不回传 + scope、http/tcp 本地实测检查、
 * checker 到期检查 + down 告警去重、告警 scope 分流、serviceDownAlert 开关、
 * SSL 到期告警、迁移 SQL 幂等。
 */
import { createServer, Server as HttpServer } from 'http';
import { EventEmitter } from 'events';
import { randomBytes } from 'crypto';
import { NezhaService } from '../src/nezha/nezha.service';
import {
  AlertDeduper, barkPushUrl, isAllowedHttpUrl, isBlockedHost, isValidPingHost,
  parseHostTarget, sslDaysLeft,
} from '../src/nezha/nezha.util';
import { NezhaPhase1735700000000 } from '../src/database/migrations/1735700000000-NezhaPhase';
import { MonitorAlertScopes1735800000000 } from '../src/database/migrations/1735800000000-MonitorAlertScopes';
import { SslCheckDaily1738800000000 } from '../src/database/migrations/1738800000000-SslCheckDaily';
import { fakeCfg, fakeRepo, other, user } from './fake-repo';

const KEY = randomBytes(32).toString('base64');

function setup(env: Record<string, string> = { MASTER_KEY: KEY }) {
  const cfg = fakeCfg(env);
  const serversRepo = fakeRepo([
    { id: 10, ownerId: user.id, name: 'mine', host: '127.0.0.1', port: 22, connType: 'ssh', sshUser: 'root', authType: 'none', tags: '家里,主力' },
    { id: 11, ownerId: other.id, name: 'theirs', host: '127.0.0.1', port: 22, connType: 'ssh', sshUser: 'root', authType: 'none' },
  ]);
  const repos = {
    services: fakeRepo(), channels: fakeRepo(), alertConfigs: fakeRepo(), status: fakeRepo(),
  };
  const svc = new NezhaService(
    repos.services as any, repos.channels as any, repos.alertConfigs as any,
    serversRepo as any, repos.status as any, cfg,
  );
  return { svc, repos, serversRepo };
}

describe('nezha util', () => {
  it('ping host 校验：合法主机/IP 放行，注入字符拒绝', () => {
    for (const h of ['example.com', '192.168.1.10', 'localhost', 'my-host_1.lan', '::1', 'fe80::1', '2001:db8::1'])
      expect(isValidPingHost(h)).toBe(true);
    for (const h of [
      'a.com; rm -rf /', '$(reboot)', '`id`', 'a.com|cat /etc/passwd', 'a.com && id',
      '-c', '--help', 'a b.com', 'a.com/path', 'a..com', '.a.com', 'a.com.', '-a.com',
      'a.com\nid', "a'.com", '', 'a'.repeat(254),
    ]) expect(isValidPingHost(h)).toBe(false);
  });

  it('parseHostTarget 拆 host/内嵌端口', () => {
    expect(parseHostTarget('192.168.1.1')).toEqual({ host: '192.168.1.1', port: null });
    expect(parseHostTarget('example.com:8443')).toEqual({ host: 'example.com', port: 8443 });
    expect(parseHostTarget('https://example.com:8443/path')).toEqual({ host: 'example.com', port: 8443 });
    expect(parseHostTarget('[::1]:22')).toEqual({ host: '::1', port: 22 });
    expect(parseHostTarget('::1')).toEqual({ host: '::1', port: null });
  });

  it('SSL 剩余天数：向下取整、过期为负', () => {
    const now = new Date('2026-12-24T00:00:00Z');
    expect(sslDaysLeft(new Date('2027-01-23T12:00:00Z'), now)).toBe(30);
    expect(sslDaysLeft(new Date('2026-12-24T12:00:00Z'), now)).toBe(0);
    expect(sslDaysLeft(new Date('2026-12-20T00:00:00Z'), now)).toBe(-4);
  });

  it('Bark 推送 URL 拼标题/内容且 URL 编码', () => {
    expect(barkPushUrl('https://api.day.app/key/', '标题', '内容 x'))
      .toBe(`https://api.day.app/key/${encodeURIComponent('标题')}/${encodeURIComponent('内容 x')}`);
  });

  it('SSRF：只拦元数据主机，LAN 允许', () => {
    expect(isBlockedHost('169.254.169.254')).toBe(true);
    expect(isBlockedHost('metadata.google.internal')).toBe(true);
    expect(isAllowedHttpUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isAllowedHttpUrl('http://metadata.google.internal/')).toBe(false);
    expect(isAllowedHttpUrl('http://192.168.1.10:5001/')).toBe(true);
    expect(isAllowedHttpUrl('ftp://example.com')).toBe(false);
    expect(isAllowedHttpUrl('not a url')).toBe(false);
  });

  it('告警去重：窗口内只放行一次，过期再放行；canAlert 不记录', () => {
    const d = new AlertDeduper(30 * 60 * 1000);
    const t0 = 1_000_000;
    expect(d.canAlert('k', t0)).toBe(true);
    expect(d.canAlert('k', t0)).toBe(true); // 只查不记
    expect(d.shouldAlert('k', t0)).toBe(true);
    expect(d.shouldAlert('k', t0 + 60_000)).toBe(false);
    expect(d.shouldAlert('other', t0 + 60_000)).toBe(true); // 不同 key 互不影响
    expect(d.shouldAlert('k', t0 + 30 * 60 * 1000)).toBe(true); // 窗口到期
  });
});

describe('nezha service CRUD 与隔离', () => {
  it('服务监控：创建校验 + 他人不可见/不可改', async () => {
    const { svc } = setup();
    const created = await svc.createService(user, { name: '博客', type: 'http', target: 'blog.example.com' } as any);
    expect(created.lastStatus).toBe('unknown');
    expect(created.intervalSec).toBe(60);
    expect((await svc.listServices(other)).services).toHaveLength(0);
    await expect(svc.updateService(other, created.id, { name: 'x' } as any)).rejects.toMatchObject({ status: 404 });
    await expect(svc.checkService(other, created.id)).rejects.toMatchObject({ status: 404 });
    await expect(svc.createService(user, { name: '元数据', type: 'http', target: 'http://169.254.169.254/' } as any))
      .rejects.toMatchObject({ status: 400 });
    await expect(svc.createService(user, { name: '注入', type: 'ping', target: 'a.com;id' } as any))
      .rejects.toMatchObject({ status: 400 });
    await expect(svc.createService(user, { name: '无端口', type: 'tcp', target: 'example.com' } as any))
      .rejects.toMatchObject({ status: 400 });
  });

  it('通知渠道：secret 加密落库、响应不回 secret、telegram 校验 chat_id', async () => {
    const { svc, repos } = setup();
    const created: any = await svc.createChannel(user, {
      name: 'TG', type: 'telegram', url: '-100123456', secret: 'bot-token-plain',
    } as any);
    expect(created.hasSecret).toBe(true);
    expect(created.scope).toBe('both'); // 缺省 scope=both（存量渠道两边都收）
    expect(JSON.stringify(created)).not.toContain('bot-token-plain');
    expect(repos.channels.rows[0].secretEnc).not.toContain('bot-token-plain');
    expect(repos.channels.rows[0].secretEnc.startsWith('v1:')).toBe(true);
    const listed: any = await svc.listChannels(user);
    expect(JSON.stringify(listed)).not.toContain('bot-token-plain');
    await expect(svc.createChannel(user, { name: 'x', type: 'telegram', url: 'https://evil.example' } as any))
      .rejects.toMatchObject({ status: 400 });
    // 清除 secret
    const cleared: any = await svc.updateChannel(user, created.id, { secret: '' } as any);
    expect(cleared.hasSecret).toBe(false);
    // scope 可创建时指定、可更新，list 回 scope
    const scoped: any = await svc.createChannel(user, {
      name: '仅服务', type: 'webhook', url: 'https://hook.example/x', scope: 'service',
    } as any);
    expect(scoped.scope).toBe('service');
    const rescoped: any = await svc.updateChannel(user, scoped.id, { scope: 'server' } as any);
    expect(rescoped.scope).toBe('server');
    const listed2: any = await svc.listChannels(user);
    expect(listed2.channels.map((c: any) => c.scope)).toEqual(['both', 'server']);
  });

  it('告警配置：无行回默认（含 serviceDownAlert/sslExpiryDays），PUT 部分更新后落库', async () => {
    const { svc } = setup();
    expect(await svc.getAlertConfig(user)).toMatchObject({
      cpuThreshold: 90, offlineAlert: true, serviceDownAlert: true, sslExpiryDays: 7, updatedAt: null,
    });
    const saved = await svc.putAlertConfig(user, { cpuThreshold: 80, serviceDownAlert: false, sslExpiryDays: 0 } as any);
    expect(saved).toMatchObject({ cpuThreshold: 80, memThreshold: 90, serviceDownAlert: false, sslExpiryDays: 0 });
    const again = await svc.putAlertConfig(user, { sslExpiryDays: 30 } as any);
    expect(again).toMatchObject({ cpuThreshold: 80, serviceDownAlert: false, sslExpiryDays: 30 }); // 部分更新保留其余
    expect((await svc.getAlertConfig(user)).cpuThreshold).toBe(80);
    expect((await svc.getAlertConfig(other))).toMatchObject({ cpuThreshold: 90, serviceDownAlert: true, sslExpiryDays: 7 }); // 隔离
  });

});

describe('nezha 检查与 checker（本地 HTTP 服务）', () => {
  let server: HttpServer;
  let port: number;
  let webhookHits: any[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url?.startsWith('/hook')) {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => { webhookHits.push({ url: req.url, ...JSON.parse(body) }); res.writeHead(200); res.end('ok'); });
        return;
      }
      res.writeHead(req.url === '/fail' ? 500 : 200);
      res.end('ok');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as any).port;
  });
  afterAll(() => server.close());

  it('http 检查：200=up 落库延迟，500=down；tcp 检查连通=up', async () => {
    const { svc } = setup();
    const httpSvc = await svc.createService(user, { name: 'ok', type: 'http', target: `http://127.0.0.1:${port}/` } as any);
    const checked = await svc.checkService(user, httpSvc.id);
    expect(checked.lastStatus).toBe('up');
    expect(checked.lastMessage).toBe('HTTP 200');
    expect(checked.lastLatencyMs).not.toBeNull();
    expect(checked.lastCheckedAt).not.toBeNull();

    const failSvc = await svc.createService(user, { name: 'bad', type: 'http', target: `http://127.0.0.1:${port}/fail` } as any);
    expect((await svc.checkService(user, failSvc.id)).lastStatus).toBe('down');

    const tcpSvc = await svc.createService(user, { name: 'tcp', type: 'tcp', target: '127.0.0.1', port } as any);
    expect((await svc.checkService(user, tcpSvc.id)).lastStatus).toBe('up');
  });

  it('http 跳 https：读最终站点证书到期日落库并回 sslDaysLeft，到期告警同样生效', async () => {
    webhookHits = [];
    const { svc, repos } = setup();
    await svc.createChannel(user, { name: 'hook', type: 'webhook', url: `http://127.0.0.1:${port}/hook` } as any);
    const expiry = new Date(Date.now() + 3.5 * 86400000);
    const certHosts: string[] = [];
    (svc as any).certExpiry = async (host: string, p: number) => { certHosts.push(`${host}:${p}`); return expiry; };
    const realFetch = global.fetch;
    global.fetch = jest.fn(async (url: string) => (String(url).startsWith('http://example.com')
      ? new Response(null, { status: 301, headers: { location: 'https://example.com/' } })
      : new Response('ok', { status: 200 }))) as any;
    try {
      // 裸域名默认 http，301 跳 https 后应读 example.com:443 的证书
      const created = await svc.createService(user, { name: 'site', type: 'http', target: 'example.com', intervalSec: 3600 } as any);
      const checked: any = await svc.checkService(user, created.id);
      expect(checked.lastStatus).toBe('up');
      expect(certHosts).toEqual(['example.com:443']);
      expect(new Date(checked.sslExpiresAt).getTime()).toBe(expiry.getTime());
      expect(checked.sslDaysLeft).toBe(3);
      // 24 小时内可用性照常查（仍 up），但不重复读证书、到期日用缓存
      const again: any = await svc.checkService(user, created.id);
      expect(again.lastStatus).toBe('up');
      expect(certHosts).toEqual(['example.com:443']);
      expect(new Date(again.sslExpiresAt).getTime()).toBe(expiry.getTime());
      // 超过 24 小时才重读
      repos.services.rows[0].sslCheckedAt = new Date(Date.now() - 25 * 3600_000);
      await svc.checkService(user, created.id);
      expect(certHosts).toEqual(['example.com:443', 'example.com:443']);
    } finally { global.fetch = realFetch; }
    await svc.tick(); // http 型剩余 3 天 <= 默认提前 7 天，发 SSL 到期告警
    expect(webhookHits).toHaveLength(1);
    expect(webhookHits[0].title).toContain('SSL 证书即将到期：site');
  });

  it('ssl 型：TLS 连通每次都查，证书到期日 24 小时内用缓存不重读', async () => {
    const { svc, repos } = setup();
    const cachedExpiry = new Date(Date.now() + 3.5 * 86400000);
    const row: any = {
      id: 77, userId: user.id, name: 'cert', iconUrl: null, type: 'ssl', target: 'example.com', port: 443,
      intervalSec: 60, enabled: true, isPublic: false, groupName: null, sortOrder: 0,
      lastStatus: 'unknown', lastLatencyMs: null, lastMessage: null, lastCheckedAt: null,
      recentChecks: null, hourlyChecks: null, sslExpiresAt: cachedExpiry,
      sslCheckedAt: new Date(), sslCheckedTarget: 'example.com:443',
    };
    repos.services.rows.push(row);
    const freshExpiry = new Date(Date.now() + 30.5 * 86400000);
    let connects = 0;
    let lastSocket: any;
    (svc as any).tlsSocket = () => {
      connects++;
      const socket: any = new EventEmitter();
      socket.destroy = jest.fn();
      socket.getPeerCertificate = jest.fn(() => ({ valid_to: freshExpiry.toUTCString() }));
      lastSocket = socket;
      queueMicrotask(() => socket.emit('secureConnect'));
      return socket;
    };

    const cached: any = await svc.checkService(user, 77);
    expect(connects).toBe(1); // 可用性（TLS 连通）照常查
    expect(lastSocket.getPeerCertificate).not.toHaveBeenCalled(); // 证书不重读
    expect(cached.lastStatus).toBe('up');
    expect(cached.lastMessage).toContain('证书剩余 3 天');
    expect(new Date(cached.sslExpiresAt).getTime()).toBe(cachedExpiry.getTime());

    row.sslCheckedAt = new Date(Date.now() - 25 * 3600_000);
    const refreshed: any = await svc.checkService(user, 77);
    expect(connects).toBe(2);
    expect(lastSocket.getPeerCertificate).toHaveBeenCalledTimes(1);
    expect(refreshed.lastMessage).toContain('证书剩余 30 天');
    expect(new Date(refreshed.sslExpiresAt).getTime()).toBe(Math.floor(freshExpiry.getTime() / 1000) * 1000); // valid_to 秒级精度
    expect(Date.now() - new Date(row.sslCheckedAt).getTime()).toBeLessThan(60_000);
  });

  it('SslCheckDaily migration：幂等加 ssl_checked_at/ssl_checked_target 两列', async () => {
    for (const existing of [false, true]) {
      const sql: string[] = [];
      const runner = {
        query: async (q: string) => {
          if (q.includes('information_schema')) return [{ c: existing ? 1 : 0 }];
          sql.push(q); return [];
        },
      };
      await new SslCheckDaily1738800000000().up(runner as any);
      expect(sql).toHaveLength(existing ? 0 : 2);
      if (!existing) {
        expect(sql.join('\n')).toContain('ssl_checked_at DATETIME(6) NULL');
        expect(sql.join('\n')).toContain('ssl_checked_target VARCHAR(512) NULL');
      }
    }
  });

  it('checker：到期检查 + down 告警去重（两轮只发一次 webhook）', async () => {
    webhookHits = [];
    const { svc } = setup();
    await svc.createChannel(user, { name: 'hook', type: 'webhook', url: `http://127.0.0.1:${port}/hook` } as any);
    // 关闭的端口 -> tcp down（先拿一个空闲端口再关掉）
    const dead = createServer();
    await new Promise<void>((r) => dead.listen(0, '127.0.0.1', r));
    const deadPort = (dead.address() as any).port;
    await new Promise<void>((r) => dead.close(() => r()));
    const s = await svc.createService(user, { name: 'dead', type: 'tcp', target: '127.0.0.1', port: deadPort, intervalSec: 10 } as any);

    const r1 = await svc.tick();
    expect(r1).toMatchObject({ skipped: false, services: 1 });
    expect((await svc.listServices(user)).services[0].lastStatus).toBe('down');
    expect(webhookHits).toHaveLength(1);
    expect(webhookHits[0].title).toContain('dead');

    // 第二轮：未到检查间隔不重查，告警被去重窗口挡住
    await svc.tick();
    expect(webhookHits).toHaveLength(1);
    void s;
  });

  const seedService = (repos: any, row: any) => repos.services.rows.push({
    userId: user.id, type: 'tcp', target: '127.0.0.1', port: 1234, enabled: true,
    intervalSec: 3600, lastStatus: 'up', lastMessage: null, lastCheckedAt: new Date(),
    sslExpiresAt: null, ...row,
  });

  it('告警 scope 分流：server 告警不发 service-only 渠道、反之、both 都发', async () => {
    webhookHits = [];
    const { svc, repos } = setup();
    for (const scope of ['server', 'service', 'both'])
      await svc.createChannel(user, { name: scope, type: 'webhook', url: `http://127.0.0.1:${port}/hook-${scope}`, scope } as any);
    // 服务器告警：mine(id=10) CPU 99% 超阈值（指标新鲜，不触发离线）
    repos.status.rows.push({ serverId: 10, lastSeenAt: new Date(Date.now() - 60_000), cpuPct: 99, memPct: null, diskPct: null });
    // 服务告警：down 服务（未到检查间隔，只走告警）
    seedService(repos, { id: 99, name: 'deadsvc', lastStatus: 'down', lastMessage: 'TCP 连接失败' });

    await svc.tick();
    const titlesFor = (scope: string) => webhookHits.filter((h) => h.url === `/hook-${scope}`).map((h) => h.title);
    expect(titlesFor('server')).toEqual(['CPU告警：mine']);
    expect(titlesFor('service')).toEqual(['服务不可用：deadsvc']);
    expect(titlesFor('both').sort()).toEqual(['CPU告警：mine', '服务不可用：deadsvc'].sort());
  });

  it('serviceDownAlert 关闭不发 down 告警，打开后下一轮补发', async () => {
    webhookHits = [];
    const { svc, repos } = setup();
    await svc.createChannel(user, { name: 'hook', type: 'webhook', url: `http://127.0.0.1:${port}/hook` } as any);
    seedService(repos, { id: 99, name: 'deadsvc', lastStatus: 'down', lastMessage: 'TCP 连接失败' });
    await svc.putAlertConfig(user, { serviceDownAlert: false } as any);
    await svc.tick();
    expect(webhookHits).toHaveLength(0);
    await svc.putAlertConfig(user, { serviceDownAlert: true } as any);
    await svc.tick();
    expect(webhookHits).toHaveLength(1);
    expect(webhookHits[0].title).toContain('deadsvc');
  });

  it('SSL 到期告警：剩余天数 <= sslExpiryDays 发 service 告警且去重', async () => {
    webhookHits = [];
    const { svc, repos } = setup();
    await svc.createChannel(user, { name: 'svc-only', type: 'webhook', url: `http://127.0.0.1:${port}/hook-service`, scope: 'service' } as any);
    await svc.createChannel(user, { name: 'srv-only', type: 'webhook', url: `http://127.0.0.1:${port}/hook-server`, scope: 'server' } as any);
    seedService(repos, {
      id: 98, name: 'cert', type: 'ssl', target: 'example.com', port: 443,
      sslExpiresAt: new Date(Date.now() + 3.5 * 86400000),
    });
    await svc.tick(); // 默认提前 7 天，剩 3 天 -> 告警
    expect(webhookHits).toHaveLength(1);
    expect(webhookHits[0].url).toBe('/hook-service');
    expect(webhookHits[0].title).toContain('SSL 证书即将到期：cert');
    expect(webhookHits[0].content).toContain('证书剩余 3 天');
    await svc.tick(); // 30 分钟去重
    expect(webhookHits).toHaveLength(1);
  });

  it('SSL 到期告警：sslExpiryDays=0 关闭、未到提前天数不发、已过期也发', async () => {
    webhookHits = [];
    { // 0 = 关
      const { svc, repos } = setup();
      await svc.createChannel(user, { name: 'hook', type: 'webhook', url: `http://127.0.0.1:${port}/hook` } as any);
      seedService(repos, { id: 98, name: 'cert', type: 'ssl', target: 'example.com', port: 443, sslExpiresAt: new Date(Date.now() + 1.5 * 86400000) });
      await svc.putAlertConfig(user, { sslExpiryDays: 0 } as any);
      await svc.tick();
      expect(webhookHits).toHaveLength(0);
    }
    { // 剩余 30 天 > 默认 7 天，不发
      const { svc, repos } = setup();
      await svc.createChannel(user, { name: 'hook', type: 'webhook', url: `http://127.0.0.1:${port}/hook` } as any);
      seedService(repos, { id: 98, name: 'cert', type: 'ssl', target: 'example.com', port: 443, sslExpiresAt: new Date(Date.now() + 30.5 * 86400000) });
      await svc.tick();
      expect(webhookHits).toHaveLength(0);
    }
    { // 已过期：发 SSL 过期告警（关 down 开关隔离，只看 SSL 一条）
      const { svc, repos } = setup();
      await svc.createChannel(user, { name: 'hook', type: 'webhook', url: `http://127.0.0.1:${port}/hook` } as any);
      seedService(repos, { id: 98, name: 'cert', type: 'ssl', target: 'example.com', port: 443, lastStatus: 'down', sslExpiresAt: new Date(Date.now() - 1.5 * 86400000) });
      await svc.putAlertConfig(user, { serviceDownAlert: false } as any);
      await svc.tick();
      expect(webhookHits).toHaveLength(1);
      expect(webhookHits[0].title).toContain('SSL 证书已过期：cert');
    }
  });

  it('渠道 test：webhook 收到 JSON，响应不含 secret', async () => {
    webhookHits = [];
    const { svc } = setup();
    const ch: any = await svc.createChannel(user, {
      name: 'hook', type: 'webhook', url: `http://127.0.0.1:${port}/hook`, secret: 'shh-secret',
    } as any);
    const r = await svc.testChannel(user, ch.id);
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r)).not.toContain('shh-secret');
    expect(webhookHits).toHaveLength(1);
    expect(webhookHits[0].source).toBe('geeknav');
  });
});

describe('NezhaPhase migration', () => {
  function fakeRunner(existing = false) {
    const sql: string[] = [];
    return {
      sql,
      query: async (q: string) => {
        if (q.includes('information_schema')) return [{ c: existing ? 1 : 0 }];
        sql.push(q);
        return [];
      },
    };
  }

  it('up 建五表 + servers.tags，MySQL 5.7 兼容', async () => {
    const runner = fakeRunner();
    await new NezhaPhase1735700000000().up(runner as any);
    const all = runner.sql.join('\n');
    for (const t of ['service_monitors', 'notify_channels', 'alert_configs', 'cron_tasks', 'ddns_records'])
      expect(all).toContain(`CREATE TABLE IF NOT EXISTS ${t}`);
    expect(all).toContain('ALTER TABLE servers ADD COLUMN tags VARCHAR(255) NULL');
    expect(all).toContain('interval_sec INT NOT NULL DEFAULT 60');
    expect(all).toContain('secret_enc TEXT NULL');
    expect(all).toContain('FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE');
    expect(all.match(/ON DELETE CASCADE/g)!.length).toBeGreaterThanOrEqual(6);
    expect(all).not.toMatch(/JSON_TABLE|\bJSON\b|CHECK\s*\(|OVER\s*\(|ROW_NUMBER/i);
    expect(all.match(/ENGINE=InnoDB DEFAULT CHARSET=utf8mb4/g)).toHaveLength(5);
  });

  it('幂等：tags 已存在跳过 ALTER；down 删五表 + tags', async () => {
    const runner = fakeRunner(true);
    await new NezhaPhase1735700000000().up(runner as any);
    expect(runner.sql.join('\n')).not.toContain('ADD COLUMN tags');
    const down = fakeRunner(true);
    await new NezhaPhase1735700000000().down(down as any);
    const all = down.sql.join('\n');
    for (const t of ['ddns_records', 'cron_tasks', 'alert_configs', 'notify_channels', 'service_monitors'])
      expect(all).toContain(`DROP TABLE IF EXISTS ${t}`);
    expect(all).toContain('DROP COLUMN tags');
  });
});

describe('MonitorAlertScopes migration', () => {
  function scopeRunner(existingCols: string[] = []) {
    const sql: string[] = [];
    return {
      sql,
      query: async (q: string, params?: any[]) => {
        if (q.includes('information_schema'))
          return [{ c: existingCols.includes(`${params?.[0]}.${params?.[1]}`) ? 1 : 0 }];
        sql.push(q);
        return [];
      },
    };
  }
  const ALL = ['notify_channels.scope', 'alert_configs.service_down_alert', 'alert_configs.ssl_expiry_days'];

  it('up 加三列（scope 默认 both / service_down_alert 默认 1 / ssl_expiry_days 默认 7）', async () => {
    const runner = scopeRunner();
    await new MonitorAlertScopes1735800000000().up(runner as any);
    expect(runner.sql).toEqual([
      `ALTER TABLE notify_channels ADD COLUMN scope VARCHAR(16) NOT NULL DEFAULT 'both'`,
      'ALTER TABLE alert_configs ADD COLUMN service_down_alert TINYINT(1) NOT NULL DEFAULT 1',
      'ALTER TABLE alert_configs ADD COLUMN ssl_expiry_days INT NOT NULL DEFAULT 7',
    ]);
  });

  it('幂等：列已存在跳过（全有不执行、部分有只补缺的）', async () => {
    const all = scopeRunner(ALL);
    await new MonitorAlertScopes1735800000000().up(all as any);
    expect(all.sql).toEqual([]);
    const partial = scopeRunner(['notify_channels.scope']);
    await new MonitorAlertScopes1735800000000().up(partial as any);
    expect(partial.sql).toHaveLength(2);
    expect(partial.sql.join('\n')).not.toContain('scope');
  });

  it('down 只删存在的列', async () => {
    const runner = scopeRunner(ALL);
    await new MonitorAlertScopes1735800000000().down(runner as any);
    expect(runner.sql).toEqual([
      'ALTER TABLE alert_configs DROP COLUMN ssl_expiry_days',
      'ALTER TABLE alert_configs DROP COLUMN service_down_alert',
      'ALTER TABLE notify_channels DROP COLUMN scope',
    ]);
    const none = scopeRunner();
    await new MonitorAlertScopes1735800000000().down(none as any);
    expect(none.sql).toEqual([]);
  });
});
