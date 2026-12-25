/**
 * 写操作骨架门控：默认禁用 403 OPS_WRITE_DISABLED、无 confirm 400、
 * mock 假执行器启停重启/部署真改状态、越权 404、全部审计落库；
 * 终端 authorize 三重门控。未真连生产验证（禁止对生产容器写操作）。
 */
import { setupOps } from './ops-setup';
import { admin, other, user } from './fake-repo';
import { TerminalService } from '../src/ops/terminal.service';
import { fakeCfg, fakeRedis, fakeRepo } from './fake-repo';

describe('容器写操作门控', () => {
  it('默认禁用：confirm 齐全也 403 OPS_WRITE_DISABLED + 审计 disabled', async () => {
    const { servers, ops, auditRepo } = setupOps(); // 无 mock、无 OPS_WRITE_ENABLED
    const s: any = await servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    await expect(ops.containerAction(user, 'c1', 'restart', { serverId: s.id, confirm: true }))
      .rejects.toMatchObject({ status: 403, response: { code: 'OPS_WRITE_DISABLED' } });
    expect(auditRepo.rows.at(-1)).toMatchObject({ action: 'container.restart', result: 'disabled', userId: user.id });
  });

  it('无 confirm：400 CONFIRM_REQUIRED + 审计 denied（mock 模式也一样）', async () => {
    const { servers, ops, auditRepo } = setupOps({ OPS_DOCKER_MOCK: 'true' });
    const s: any = await servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    await expect(ops.containerAction(user, 'mockc001demo', 'stop', { serverId: s.id }))
      .rejects.toMatchObject({ status: 400, response: { code: 'CONFIRM_REQUIRED' } });
    expect(auditRepo.rows.at(-1)).toMatchObject({ action: 'container.stop', result: 'denied' });
  });

  it('mock 假执行器：stop→start→restart 真改状态 + 审计 ok；不存在容器 404 + 审计 error', async () => {
    const { servers, ops, auditRepo } = setupOps({ OPS_DOCKER_MOCK: 'true' });
    const s: any = await servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    const stop: any = await ops.containerAction(user, 'mock-solo', 'start', { serverId: s.id, confirm: true });
    expect(stop).toMatchObject({ ok: true, mock: true, action: 'start' });
    let list: any = await ops.dockerList(user, 'containers', s.id);
    expect(list.containers.find((c: any) => c.name === 'mock-solo').state).toBe('running');
    await ops.containerAction(user, 'mock-solo', 'stop', { serverId: s.id, confirm: true, timeoutSec: 5 });
    list = await ops.dockerList(user, 'containers', s.id);
    expect(list.containers.find((c: any) => c.name === 'mock-solo').state).toBe('exited');
    await ops.containerAction(user, 'mock-solo', 'restart', { serverId: s.id, confirm: true });
    expect(auditRepo.rows.filter((r: any) => r.result === 'ok')).toHaveLength(3);
    await expect(ops.containerAction(user, 'ghost', 'start', { serverId: s.id, confirm: true }))
      .rejects.toMatchObject({ status: 404 });
    expect(auditRepo.rows.at(-1)).toMatchObject({ result: 'error' });
    // 审计列表只看自己的
    const mine: any = await ops.auditList(user);
    expect(mine.logs.length).toBeGreaterThanOrEqual(4);
    const theirs: any = await ops.auditList(other);
    expect(theirs.logs).toEqual([]);
  });

  it('越权写操作：他人/管理员 404 + 审计 denied，不泄露存在性', async () => {
    const { servers, ops, auditRepo } = setupOps({ OPS_DOCKER_MOCK: 'true' });
    const s: any = await servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    for (const actor of [other, admin]) {
      await expect(ops.containerAction(actor, 'mockc001demo', 'stop', { serverId: s.id, confirm: true }))
        .rejects.toMatchObject({ status: 404 });
    }
    expect(auditRepo.rows.filter((r: any) => r.result === 'denied')).toHaveLength(2);
  });
});

describe('Compose 部署骨架', () => {
  it('mock 部署已发现 stack 成功 + 审计；未发现 stack 404；默认禁用 403', async () => {
    const mock = setupOps({ OPS_DOCKER_MOCK: 'true' });
    const s: any = await mock.servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    const stacks: any = await mock.ops.composeStacks(user, s.id);
    const demo = stacks.composeStacks.find((x: any) => x.name === 'demo');
    const r: any = await mock.ops.composeDeploy(user, demo.id, { serverId: s.id, confirm: true, pull: true });
    expect(r).toMatchObject({ ok: true, mock: true, name: 'demo' });
    expect(r.output).toContain('[mock]');
    expect(mock.auditRepo.rows.at(-1)).toMatchObject({ action: 'compose.deploy', result: 'ok' });
    await expect(mock.ops.composeDeploy(user, 9999, { serverId: s.id, confirm: true }))
      .rejects.toMatchObject({ status: 404, response: { code: 'COMPOSE_STACK_NOT_FOUND' } });
    await expect(mock.ops.composeDeploy(other, demo.id, { serverId: s.id, confirm: true }))
      .rejects.toMatchObject({ status: 404 });

    const real = setupOps(); // 写禁用
    const s2: any = await real.servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    real.stacksRepo.rows.push({
      id: 1, serverId: s2.id, name: 'demo', workingDir: '/opt/stacks/demo',
      configFiles: '/opt/stacks/demo/compose.yml', source: 'both', services: '[]',
    });
    await expect(real.ops.composeDeploy(user, 1, { serverId: s2.id, confirm: true }))
      .rejects.toMatchObject({ status: 403, response: { code: 'OPS_WRITE_DISABLED' } });
  });
});

describe('终端 authorize 三重门控', () => {
  function terminal(env: Record<string, string>) {
    const ctx = setupOps(env);
    const svc = new TerminalService(
      fakeCfg(env) as any, fakeRedis() as any, fakeRepo() as any,
      ctx.servers, ctx.features, ctx.audit, undefined);
    return { ...ctx, svc };
  }

  it('未登录 401、坏 containerId 400、他人服务器 404、功能关 403、env 关 403、全开通过', async () => {
    const env = { OPS_DOCKER_MOCK: 'true', OPS_TERMINAL_ENABLED: 'true' };
    const { servers, features, svc } = terminal(env);
    const s: any = await servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    await expect(svc.authorize(null, s.id, 'c1')).rejects.toMatchObject({ status: 401 });
    await expect(svc.authorize(user, s.id, '../etc')).rejects.toMatchObject({ status: 400 });
    await expect(svc.authorize(other, s.id, 'c1')).rejects.toMatchObject({ status: 404 });
    await expect(svc.authorize(user, s.id, 'c1')).rejects.toMatchObject({ status: 403, code: 'FEATURE_DISABLED' });
    await features.updateForUser(user.id, { terminal: true });
    await expect(svc.authorize(user, s.id, 'mockc001demo')).resolves.toMatchObject({ id: s.id });

    const noEnv = terminal({ OPS_DOCKER_MOCK: 'true' });
    const s2: any = await noEnv.servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    await noEnv.features.updateForUser(user.id, { terminal: true });
    await expect(noEnv.svc.authorize(user, s2.id, 'c1')).rejects.toMatchObject({ status: 403, code: 'TERMINAL_DISABLED' });
  });
});
