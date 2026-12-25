/**
 * 服务器勾选过滤与排序（2026-12-25）：
 * 只勾选监控不进 Docker 默认选择；没勾选监控不进监控列表；个人中心 reorder 生效。
 */
import { setupOps } from './ops-setup';
import { other, user } from './fake-repo';

describe('服务器监控/Docker 过滤与排序', () => {
  it('monitorServers 只含 enableMonitor；docker 默认选 enableDocker', async () => {
    const { servers, ops, monitor } = setupOps({ OPS_DOCKER_MOCK: 'true' });
    const onlyMonitor: any = await servers.create(user, {
      name: 'only-monitor', host: 'h1', sshUser: 'u', secret: 'pw',
      enableMonitor: true, enableDocker: false,
    } as any);
    const onlyDocker: any = await servers.create(user, {
      name: 'only-docker', host: 'h2', sshUser: 'u', secret: 'pw',
      enableMonitor: false, enableDocker: true,
    } as any);
    const m: any = await monitor.monitorServers(user);
    expect(m.servers.map((s: any) => s.id)).toEqual([onlyMonitor.id]);
    const d: any = await ops.dockerList(user, 'containers');
    expect(d.server.id).toBe(onlyDocker.id);
    // 显式请求只监控服务器的 Docker 仍被服务端拒绝
    await expect(ops.dockerList(user, 'containers', onlyMonitor.id))
      .rejects.toMatchObject({ status: 403, response: { code: 'DOCKER_DISABLED' } });
  });

  it('Agent 只勾监控（能力全关）enableDocker 必为 false，不进 Docker 列表', async () => {
    const { servers, ops } = setupOps({ OPS_DOCKER_MOCK: 'true' });
    // 复现仅监控服务器场景：表单曾带 enableDocker=true，但 Docker 能力全关
    const onlyMonitor: any = await servers.create(user, {
      name: 'monitor-only', connType: 'agent',
      enableMonitor: true, enableDocker: true,
      agentDockerRead: false, agentDockerWrite: false, agentTerminal: false,
    } as any);
    expect(onlyMonitor.enableDocker).toBe(false);
    expect(onlyMonitor.enableMonitor).toBe(true);
    const list = (await servers.list(user)).servers;
    expect(list.filter((x: any) => x.enableDocker).map((x: any) => x.id)).toEqual([]);
    const d: any = await ops.dockerList(user, 'containers');
    expect(d.configured).toBe(false);
    // 更新时关掉全部能力也必须同步关 enableDocker（旧逻辑只开不关）
    const withCap: any = await servers.create(user, {
      name: 'with-cap', connType: 'agent', agentDockerRead: true,
    } as any);
    expect(withCap.enableDocker).toBe(true);
    const turnedOff: any = await servers.update(user, withCap.id, {
      agentDockerRead: false, enableDocker: true,
    } as any);
    expect(turnedOff.enableDocker).toBe(false);
    // 新建 Agent 默认只监控
    const fresh: any = await servers.create(user, { name: 'fresh', connType: 'agent' } as any);
    expect(fresh.enableMonitor).toBe(true);
    expect(fresh.enableDocker).toBe(false);
  });

  it('reorder 后 list 按新顺序；他人服务器不可排序', async () => {
    const { servers } = setupOps();
    const a: any = await servers.create(user, { name: 'a', host: 'h' } as any);
    const b: any = await servers.create(user, { name: 'b', host: 'h' } as any);
    const c: any = await servers.create(user, { name: 'c', host: 'h' } as any);
    expect((await servers.list(user)).servers.map((s) => s.id)).toEqual([a.id, b.id, c.id]);
    await servers.reorder(user, [
      { id: c.id, sort: 0 }, { id: a.id, sort: 10 }, { id: b.id, sort: 20 },
    ]);
    expect((await servers.list(user)).servers.map((s) => s.id)).toEqual([c.id, a.id, b.id]);
    await expect(servers.reorder(other, [{ id: a.id, sort: 0 }]))
      .rejects.toMatchObject({ status: 404 });
  });
});
