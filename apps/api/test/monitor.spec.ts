/**
 * 监控：agent token 哈希鉴权（错/短/轮换后旧 token 401）、上报入 Redis+历史+摘要、
 * 查询 latest+history+在线判定、SSH 采集解析（fixture）+ mock 采集、越权 404。
 */
import { setupOps } from './ops-setup';
import { other, user } from './fake-repo';
import { COLLECT_SCRIPT, parseCollectOutput } from '../src/ops/metrics';

const SAMPLE = {
  cpuPct: 25.5, memUsedMb: 4096, memTotalMb: 16384, diskUsedMb: 51200, diskTotalMb: 204800,
  load1: 1.2, load5: 0.9, load15: 0.7, netRxBytes: 1000000, netTxBytes: 2000000,
  uptimeSec: 123456, hostname: 'home', cpuCores: 4, containerRunning: 5, containerTotal: 7,
};

describe('agent 上报', () => {
  it('正确 token 上报：Redis 最新 + 历史落库 + 摘要 + 服务器 online', async () => {
    const { servers, monitor, metricsRepo, statusRepo, serversRepo, redis } = setupOps();
    const s: any = await servers.create(user, { name: 'a', host: 'h' });
    const { agentToken } = await servers.rotateAgentToken(user, s.id);
    const r = await monitor.agentReport(agentToken, { ...SAMPLE });
    expect(r).toMatchObject({ ok: true, serverId: s.id });
    expect(await redis.get(`metrics:latest:${s.id}`)).toContain('"cpuPct":25.5');
    expect(metricsRepo.rows).toHaveLength(1);
    expect(metricsRepo.rows[0]).toMatchObject({ serverId: s.id, source: 'agent', cpuPct: 25.5 });
    expect(statusRepo.rows[0]).toMatchObject({ status: 'online', cpuPct: 25.5, memPct: 25, diskPct: 25, containerRunning: 5 });
    expect(serversRepo.rows[0].status).toBe('online');
    expect(serversRepo.rows[0].lastSeenAt).toBeTruthy();
    // 查询：latest + history + online
    const q: any = await monitor.monitorMetrics(user, s.id, '24h');
    expect(q.online).toBe(true);
    expect(q.metrics.cpuPct).toBe(25.5);
    expect(q.history).toHaveLength(1);
    expect(q.history[0].netRxBytes).toBe(1000000);
    const list: any = await monitor.monitorServers(user);
    expect(list.servers[0].online).toBe(true);
    expect(list.servers[0].metrics.summary.memPct).toBe(25);
  });

  it('错 token / 短 token / 无 token / 轮换后旧 token 统一 401，不落库', async () => {
    const { servers, monitor, metricsRepo } = setupOps();
    const s: any = await servers.create(user, { name: 'a', host: 'h' });
    const { agentToken: old } = await servers.rotateAgentToken(user, s.id);
    await expect(monitor.agentReport('f'.repeat(64), { ...SAMPLE })).rejects.toMatchObject({ status: 401 });
    await expect(monitor.agentReport('short', { ...SAMPLE })).rejects.toMatchObject({ status: 401 });
    await expect(monitor.agentReport(undefined, { ...SAMPLE })).rejects.toMatchObject({ status: 401 });
    await servers.rotateAgentToken(user, s.id);
    await expect(monitor.agentReport(old, { ...SAMPLE })).rejects.toMatchObject({ status: 401 });
    expect(metricsRepo.rows).toHaveLength(0);
  });

  it('他人查我的监控 404；历史按 range 过滤', async () => {
    const { servers, monitor, metricsRepo } = setupOps();
    const s: any = await servers.create(user, { name: 'a', host: 'h' });
    const { agentToken } = await servers.rotateAgentToken(user, s.id);
    await monitor.agentReport(agentToken, { ...SAMPLE });
    metricsRepo.rows.push({
      id: 999, serverId: s.id, ts: new Date(Date.now() - 3 * 24 * 3600 * 1000), source: 'agent', cpuPct: 1,
    });
    await expect(monitor.monitorMetrics(other, s.id)).rejects.toMatchObject({ status: 404 });
    const q24: any = await monitor.monitorMetrics(user, s.id, '24h');
    expect(q24.history).toHaveLength(1);
    const q7d: any = await monitor.monitorMetrics(user, s.id, '7d');
    expect(q7d.history).toHaveLength(2);
  });
});

describe('SSH 采集', () => {
  it('COLLECT_SCRIPT 为固定只读脚本（无写命令）', () => {
    expect(COLLECT_SCRIPT).toContain('/proc/stat');
    expect(COLLECT_SCRIPT).not.toMatch(/\brm\b|\bkill\b|docker (stop|rm|restart|start)/);
  });

  it('parseCollectOutput 解析 /proc fixture', () => {
    const out = [
      '===STAT1', 'cpu  100 0 100 800 0 0 0 0 0 0',
      '===STAT2', 'cpu  150 0 150 900 0 0 0 0 0 0',
      '===MEM', 'MemTotal:       16384000 kB', 'MemAvailable:    8192000 kB',
      '===LOAD', '1.20 0.90 0.70 2/345 6789',
      '===UPTIME', '123456.78 987654.32',
      '===NET',
      'Inter-|   Receive                                                |  Transmit',
      ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed',
      '    lo: 999999 100 0 0 0 0 0 0 999999 100 0 0 0 0 0 0',
      '  eth0: 1000000 1000 0 0 0 0 0 0 2000000 2000 0 0 0 0 0 0',
      '===DF', '/dev/sda1 204800000 51200000 153600000 25% /',
      '===NPROC', '4',
      '===HOST', 'home-server',
      '===DOCKER', '5', '7',
    ].join('\n');
    const m = parseCollectOutput(out);
    expect(m.cpuPct).toBe(50); // busy 100 / total 200
    expect(m.memTotalMb).toBe(16000);
    expect(m.memUsedMb).toBe(8000);
    expect(m.load1).toBe(1.2);
    expect(m.uptimeSec).toBe(123456);
    expect(m.netRxBytes).toBe(1000000); // lo 不计
    expect(m.netTxBytes).toBe(2000000);
    expect(m.diskTotalMb).toBe(200000);
    expect(m.cpuCores).toBe(4);
    expect(m.hostname).toBe('home-server');
    expect(m.containerRunning).toBe(5);
    expect(m.containerTotal).toBe(7);
    expect(parseCollectOutput('garbage')).toEqual({});
  });

  it('mock 采集走 ingest（明确 mock 标记）；非 ssh 类型 503 不支持', async () => {
    const mock = setupOps({ OPS_DOCKER_MOCK: 'true' });
    const s: any = await mock.servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    const r: any = await mock.monitor.collect(user, s.id);
    expect(r).toMatchObject({ ok: true, mock: true, source: 'ssh' });
    expect(mock.metricsRepo.rows).toHaveLength(1);

    const real = setupOps();
    // 存量纯 TLS 记录（新建已被拒绝）：直接落库模拟旧数据，非 ssh 采集仍 503
    const tls: any = await real.serversRepo.save(real.serversRepo.create({
      ownerId: user.id, name: 'd', host: 'h', port: 2376, connType: 'docker_tcp_tls',
      enableDocker: true, enableMonitor: true,
    }));
    await expect(real.monitor.collect(user, tls.id))
      .rejects.toMatchObject({ status: 503, response: { code: 'MONITOR_COLLECT_UNSUPPORTED' } });
  });
});
