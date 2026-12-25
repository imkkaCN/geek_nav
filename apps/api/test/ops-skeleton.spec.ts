/**
 * Docker/监控/终端（第三阶段更新）：无服务器明确空+NO_SERVER、未配置 503+错误码、
 * 他人服务器统一 404（管理员无特权）、无监控数据明确 null 不编造、
 * 终端默认禁用（会话信息 enabled:false + 原因码，不再是 503 未实现）。
 * 真实连接路径由 ops-docker.spec 的 mock 传输层覆盖；本文件测门控与空状态。
 */
import { setupOps } from './ops-setup';
import { admin, other, user } from './fake-repo';

describe('ops 空状态与门控', () => {
  it('无服务器：docker 列表明确空 + NO_SERVER，监控 configured=false', async () => {
    const { ops, monitor } = setupOps();
    expect(await ops.dockerList(user, 'containers')).toMatchObject({
      containers: [], configured: false, code: 'NO_SERVER',
    });
    expect(await ops.composeStacks(user)).toMatchObject({ composeStacks: [], code: 'NO_SERVER' });
    expect(await monitor.monitorServers(user)).toMatchObject({ configured: false, code: 'NO_SERVER', servers: [] });
  });

  it('SSH 服务器无用户/无凭据：503 DOCKER_NOT_CONFIGURED（不返回假容器）', async () => {
    const { servers, ops } = setupOps();
    const s: any = await servers.create(user, { name: 'a', host: 'h' });
    await expect(ops.dockerList(user, 'containers', s.id))
      .rejects.toMatchObject({ status: 503, response: { code: 'DOCKER_NOT_CONFIGURED' } });
    await servers.update(user, s.id, { sshUser: 'alice' });
    await expect(ops.dockerList(user, 'containers', s.id))
      .rejects.toMatchObject({ status: 503, response: { code: 'DOCKER_NOT_CONFIGURED' } });
  });

  it('存量 docker_tcp_tls 无证书：503；存量 docker_socket 未开启：503 DOCKER_SOCKET_DISABLED', async () => {
    const { ops, serversRepo } = setupOps();
    // 存量纯 TLS 记录（新建已被拒绝，见 navfix.spec）：直接落库模拟旧数据
    const tls: any = await serversRepo.save(serversRepo.create({
      ownerId: user.id, name: 'd', host: 'h', port: 2376, connType: 'docker_tcp_tls',
      enableDocker: true, enableMonitor: true,
    }));
    await expect(ops.dockerList(user, 'volumes', tls.id))
      .rejects.toMatchObject({ response: { code: 'DOCKER_NOT_CONFIGURED' } });
    // 存量本机 socket 记录（新建已被拒绝，见 navfix.spec）：直接落库模拟旧数据
    const sock: any = await serversRepo.save(serversRepo.create({
      ownerId: user.id, name: 'local', host: 'localhost', port: 0, connType: 'docker_socket',
      enableDocker: true, enableMonitor: true,
    }));
    await expect(ops.dockerList(user, 'containers', sock.id))
      .rejects.toMatchObject({ status: 503, response: { code: 'DOCKER_SOCKET_DISABLED' } });
  });

  it('他人/管理员访问我的服务器 docker/监控/终端/采集统一 404', async () => {
    const { servers, ops, monitor } = setupOps({ OPS_DOCKER_MOCK: 'true' });
    const s: any = await servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    for (const actor of [other, admin]) {
      await expect(ops.dockerList(actor, 'containers', s.id)).rejects.toMatchObject({ status: 404 });
      await expect(ops.containerDetail(actor, 'mockc001demo', s.id)).rejects.toMatchObject({ status: 404 });
      await expect(ops.composeStacks(actor, s.id)).rejects.toMatchObject({ status: 404 });
      await expect(monitor.monitorMetrics(actor, s.id)).rejects.toMatchObject({ status: 404 });
      await expect(monitor.collect(actor, s.id)).rejects.toMatchObject({ status: 404 });
      await expect(ops.terminalSession(actor, s.id)).rejects.toMatchObject({ status: 404 });
    }
  });

  it('无监控数据：metrics null + METRICS_NOT_AVAILABLE；终端默认禁用带原因码', async () => {
    const { servers, ops, monitor } = setupOps();
    const s: any = await servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    const m: any = await monitor.monitorMetrics(user, s.id);
    expect(m.metrics).toBeNull();
    expect(m.code).toBe('METRICS_NOT_AVAILABLE');
    expect(m.history).toEqual([]);
    expect(JSON.stringify(m)).not.toContain('pw');
    const t: any = await ops.terminalSession(user, s.id);
    expect(t.enabled).toBe(false);
    expect(t.code).toBe('FEATURE_DISABLED'); // terminal 功能开关默认关
    expect(t.wsPath).toBe('/api/terminal/ws');
    const list: any = await monitor.monitorServers(user);
    expect(list.servers[0].metrics).toBeNull();
    expect(list.servers[0].online).toBe(false);
  });

  it('功能开关关闭 docker/monitor 后接口 403 FEATURE_DISABLED', async () => {
    const { servers, ops, monitor, features } = setupOps({ OPS_DOCKER_MOCK: 'true' });
    const s: any = await servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    await features.updateForUser(user.id, { docker: false, monitor: false });
    await expect(ops.dockerList(user, 'containers', s.id))
      .rejects.toMatchObject({ status: 403, response: { code: 'FEATURE_DISABLED' } });
    await expect(monitor.monitorServers(user))
      .rejects.toMatchObject({ status: 403, response: { code: 'FEATURE_DISABLED' } });
    // 他人不受影响
    const s2: any = await servers.create(other, { name: 'b', host: 'h', sshUser: 'u', secret: 'pw' });
    expect((await ops.dockerList(other, 'containers', s2.id) as any).containers.length).toBeGreaterThan(0);
  });
});
