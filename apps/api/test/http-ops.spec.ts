/**
 * HTTP 层集成（supertest + 内存仓储，不连 MySQL/Redis）：
 * 路由注册、会话守卫、DTO 校验、multipart 头像、agent token 头、
 * 写操作门控、功能开关、审计列表——真实请求走一遍。
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { randomBytes } from 'crypto';
import { OpsController } from '../src/ops/ops.controller';
import { OpsService } from '../src/ops/ops.service';
import { MonitorService } from '../src/ops/monitor.service';
import { RetentionService } from '../src/ops/retention.service';
import { AuditService } from '../src/ops/audit.service';
import { ServersController } from '../src/servers/servers.controller';
import { ServersService } from '../src/servers/servers.service';
import { UsersController } from '../src/users/users.controller';
import { FeaturesService } from '../src/users/features.service';
import { AvatarService } from '../src/users/avatar';
import { AuthGuard } from '../src/common/auth.guard';
import { RedisService } from '../src/redis/redis.service';
import { sha256Hex } from '../src/common/crypto';
import { AuditLog, ComposeStack, MonitorMetric, Server, ServerStatusSummary, User, UserAvatar, UserFeature } from '../src/entities';
import { fakeCfg, fakeRedis, fakeRepo } from './fake-repo';

function png(w: number, h: number): Buffer {
  const buf = Buffer.alloc(88);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8); buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(w, 16); buf.writeUInt32BE(h, 20);
  return buf;
}

describe('ops HTTP 集成', () => {
  let app: INestApplication;
  const env: Record<string, string> = {
    MASTER_KEY: randomBytes(32).toString('base64'),
    OPS_DOCKER_MOCK: 'true',
  };
  const cookie = 'hn_session=test-session-token';
  let serverId: number;

  beforeAll(async () => {
    const cfg = fakeCfg(env);
    const redis = fakeRedis();
    await redis.set(`sess:${sha256Hex('test-session-token')}`, '2', 3600);
    const usersRepo = fakeRepo([{ id: 2, email: 'u@test', nickname: 'u', role: 'user', avatarUrl: null, bio: null, passwordHash: null, createdAt: new Date() }]);
    const serversRepo = fakeRepo();
    const features = new FeaturesService(fakeRepo() as any);
    const servers = new ServersService(serversRepo as any, cfg);
    const audit = new AuditService(fakeRepo() as any);
    const ops = new OpsService(servers, cfg, fakeRepo() as any, audit, features);
    const metricsRepo = fakeRepo(); const m5Repo = fakeRepo(); const h1Repo = fakeRepo();
    const monitor = new MonitorService(serversRepo as any, metricsRepo as any, fakeRepo() as any, servers, redis as any, cfg, features, m5Repo as any, h1Repo as any);
    const retention = new RetentionService(serversRepo as any, metricsRepo as any, m5Repo as any, h1Repo as any, fakeRepo() as any, cfg, features);
    const moduleRef = await Test.createTestingModule({
      controllers: [OpsController, UsersController, ServersController],
      providers: [
        { provide: ConfigService, useValue: cfg },
        { provide: RedisService, useValue: redis },
        { provide: Reflector, useValue: new Reflector() },
        { provide: getRepositoryToken(User), useValue: usersRepo },
        { provide: getRepositoryToken(Server), useValue: serversRepo },
        { provide: getRepositoryToken(ComposeStack), useValue: fakeRepo() },
        { provide: getRepositoryToken(MonitorMetric), useValue: fakeRepo() },
        { provide: getRepositoryToken(ServerStatusSummary), useValue: fakeRepo() },
        { provide: getRepositoryToken(AuditLog), useValue: fakeRepo() },
        { provide: getRepositoryToken(UserFeature), useValue: fakeRepo() },
        { provide: getRepositoryToken(UserAvatar), useValue: fakeRepo() },
        { provide: ServersService, useValue: servers },
        { provide: FeaturesService, useValue: features },
        { provide: AvatarService, useValue: new AvatarService(fakeRepo() as any, usersRepo as any) },
        { provide: AuditService, useValue: audit },
        { provide: OpsService, useValue: ops },
        { provide: MonitorService, useValue: monitor },
        { provide: RetentionService, useValue: retention },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(require('cookie-parser')());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });
  afterAll(async () => { await app.close(); });

  it('未登录访问 docker 401；登录建服务器（凭据不回显）→ mock 容器列表', async () => {
    await request(app.getHttpServer()).get('/api/docker/containers').expect(401);
    const created = await request(app.getHttpServer())
      .post('/api/servers').set('Cookie', cookie)
      .send({ name: 'staging', host: 'h', sshUser: 'u', secret: 'plain-pw', composeDirs: '/opt/stacks,/srv/apps' })
      .expect(201);
    serverId = created.body.id;
    expect(created.body.hasSecret).toBe(true);
    expect(JSON.stringify(created.body)).not.toContain('plain-pw');
    expect(created.body.composeDirs).toBe('/opt/stacks,/srv/apps');
    const list = await request(app.getHttpServer())
      .get(`/api/docker/containers?serverId=${serverId}`).set('Cookie', cookie).expect(200);
    expect(list.body.mock).toBe(true);
    expect(list.body.containers.length).toBe(3);
    const stacks = await request(app.getHttpServer())
      .get(`/api/docker/compose-stacks?serverId=${serverId}`).set('Cookie', cookie).expect(200);
    expect(stacks.body.composeStacks.find((s: any) => s.name === 'demo').source).toBe('both');
  });

  it('composeDirs 注入字符被拒 400', async () => {
    await request(app.getHttpServer())
      .post('/api/servers').set('Cookie', cookie)
      .send({ name: 'x', host: 'h', composeDirs: '/opt/stacks; rm -rf /' })
      .expect(400);
  });

  it('测试连接整包带 composeDirs 不再报 should not exist（回归）', async () => {
    // 前端表单整包提交：composeDirs 空串 + clearSecret 都要被 DTO 接受；
    // 连不上是 200 + ok:false，不是 400 白名单拒绝
    const r = await request(app.getHttpServer())
      .post('/api/servers/test').set('Cookie', cookie)
      .send({
        name: 't', host: '127.0.0.1', port: 1, connType: 'docker_tcp_tls',
        composeDirs: '', sshHostKey: '', dockerHost: '', dockerPort: 2376,
        enableDocker: true, enableMonitor: false, clearSecret: false,
      })
      .expect(200);
    expect(typeof r.body.ok).toBe('boolean'); // mock Docker 下可为 true，关键是不被白名单 400
    expect(JSON.stringify(r.body)).not.toContain('should not exist');
    // 合法扫描目录同样接受；注入字符在测试链路也被拒
    await request(app.getHttpServer())
      .post('/api/servers/test').set('Cookie', cookie)
      .send({ name: 't', host: '127.0.0.1', port: 1, connType: 'docker_tcp_tls', composeDirs: '/opt/stacks,/srv/apps' })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/servers/test').set('Cookie', cookie)
      .send({ name: 't', host: '127.0.0.1', port: 1, connType: 'docker_tcp_tls', composeDirs: '/opt/stacks; rm -rf /' })
      .expect(400);
  });

  it('头像 multipart 上传→GET 图片→移除；假图片 400', async () => {
    const up = await request(app.getHttpServer())
      .post('/api/users/me/avatar').set('Cookie', cookie)
      .attach('file', png(128, 128), { filename: 'a.png', contentType: 'image/png' })
      .expect(200);
    expect(up.body.avatarUrl).toMatch(/^\/uploads\/avatars\//); // DB 只存链接，图片落文件
    const img = await request(app.getHttpServer())
      .get('/api/users/2/avatar').set('Cookie', cookie).expect(200);
    expect(img.headers['content-type']).toContain('image/png');
    await request(app.getHttpServer())
      .post('/api/users/me/avatar').set('Cookie', cookie)
      .attach('file', Buffer.from('not image.........'), { filename: 'a.png', contentType: 'image/png' })
      .expect(400);
    await request(app.getHttpServer()).delete('/api/users/me/avatar').set('Cookie', cookie).expect(200);
    await request(app.getHttpServer()).get('/api/users/2/avatar').set('Cookie', cookie).expect(404);
  });

  it('功能开关 GET/PUT + 非法键 400', async () => {
    const g = await request(app.getHttpServer()).get('/api/users/me/features').set('Cookie', cookie).expect(200);
    expect(g.body.features).toMatchObject({ docker: true, terminal: false });
    const p = await request(app.getHttpServer())
      .put('/api/users/me/features').set('Cookie', cookie)
      .send({ features: { todos: false } }).expect(200);
    expect(p.body.features.todos).toBe(false);
    await request(app.getHttpServer())
      .put('/api/users/me/features').set('Cookie', cookie)
      .send({ features: { hack: true } }).expect(400);
  });

  it('agent 上报：无 token 401、正确 token 200、指标可查；DTO 越界 400', async () => {
    const tok = await request(app.getHttpServer())
      .post(`/api/servers/${serverId}/agent-token`).set('Cookie', cookie).expect(200);
    const agentToken = tok.body.agentToken;
    await request(app.getHttpServer())
      .post('/api/monitor/agent/report').send({ cpuPct: 10 }).expect(401);
    await request(app.getHttpServer())
      .post('/api/monitor/agent/report').set('x-agent-token', agentToken)
      .send({ cpuPct: 33.3, memUsedMb: 1024, memTotalMb: 4096, uptimeSec: 999 }).expect(200);
    await request(app.getHttpServer())
      .post('/api/monitor/agent/report').set('x-agent-token', agentToken)
      .send({ cpuPct: 999 }).expect(400);
    const m = await request(app.getHttpServer())
      .get(`/api/monitor/servers/${serverId}/metrics`).set('Cookie', cookie).expect(200);
    expect(m.body.metrics.cpuPct).toBe(33.3);
    expect(m.body.online).toBe(true);
  });

  it('写操作：无 confirm 400、mock confirm 200、关 mock 后默认禁用 403；审计可查', async () => {
    await request(app.getHttpServer())
      .post('/api/docker/containers/mockc001demo/stop').set('Cookie', cookie)
      .send({ serverId }).expect(400);
    const ok = await request(app.getHttpServer())
      .post('/api/docker/containers/mockc001demo/stop').set('Cookie', cookie)
      .send({ serverId, confirm: true }).expect(200);
    expect(ok.body).toMatchObject({ ok: true, mock: true });
    await request(app.getHttpServer())
      .post('/api/docker/containers/mockc001demo/start').set('Cookie', cookie)
      .send({ serverId, confirm: true }).expect(200);
    env.OPS_DOCKER_MOCK = 'false';
    const denied = await request(app.getHttpServer())
      .post('/api/docker/containers/mockc001demo/stop').set('Cookie', cookie)
      .send({ serverId, confirm: true }).expect(403);
    expect(denied.body.code).toBe('OPS_WRITE_DISABLED');
    env.OPS_DOCKER_MOCK = 'true';
    const audit = await request(app.getHttpServer()).get('/api/ops/audit').set('Cookie', cookie).expect(200);
    const actions = audit.body.logs.map((l: any) => `${l.action}:${l.result}`);
    expect(actions).toContain('container.stop:ok');
    expect(actions).toContain('container.stop:disabled');
    expect(actions).toContain('container.stop:denied');
  });

  it('监控保留期：GET 默认 7/30/365、PUT 保存、越界 400、占用估算', async () => {
    await request(app.getHttpServer()).get('/api/monitor/retention').expect(401);
    const got = await request(app.getHttpServer())
      .get('/api/monitor/retention').set('Cookie', cookie).expect(200);
    expect(got.body).toMatchObject({ rawDays: 7, m5Days: 30, h1Days: 365 });
    const saved = await request(app.getHttpServer())
      .put('/api/monitor/retention').set('Cookie', cookie)
      .send({ rawDays: 14, m5Days: 60, h1Days: 730 }).expect(200);
    expect(saved.body).toMatchObject({ rawDays: 14, m5Days: 60, h1Days: 730 });
    await request(app.getHttpServer())
      .put('/api/monitor/retention').set('Cookie', cookie)
      .send({ rawDays: 91 }).expect(400);
    await request(app.getHttpServer())
      .put('/api/monitor/retention').set('Cookie', cookie)
      .send({ h1Days: 10 }).expect(400);
    const usage = await request(app.getHttpServer())
      .get('/api/monitor/retention/usage').set('Cookie', cookie).expect(200);
    expect(usage.body.estimated).toBe(true);
    expect(usage.body.tables.map((t: any) => t.key)).toEqual(['raw', 'm5', 'h1']);
    expect(usage.body.note).toContain('估算');
  });
});
