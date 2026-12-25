/**
 * Agent 反连阶段一（监控 + Docker 只读，阶段二写/终端见 agent-reverse2.spec.ts）：
 * - token 认证（哈希绑定单服务器）、hello/metrics 落 monitor 存储（source=agent）
 * - 一服务器一连接（新踢旧）、token 轮换/删服务器吊销、指标最小间隔、命令并发上限
 * - 能力分级：默认只监控，docker_read 关时拒绝；写方法/非白名单路径拒绝
 * - 多用户隔离：B 不能用 A 的 token、不能对 A 的服务器下发命令（hub + ops 两层）
 * - 迁移 SQL 与实体注释对账；agent 脚本存在且只读边界写死
 */
import { EventEmitter } from 'events';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { spawnSync } from 'child_process';
import { setupOps } from './ops-setup';
import { user, other } from './fake-repo';
import { sha256Hex } from '../src/common/crypto';
import {
  AGENT_REVERSE_COLUMNS, AgentReverse1736100000000, CONN_TYPE_COMMENT,
} from '../src/database/migrations/1736100000000-AgentReverse';

/** 假 agent WS：记录 send/close，可自动回复 docker.request 结果。 */
class FakeWs extends EventEmitter {
  readyState = 1;
  sent: any[] = [];
  closedWith: any[] = [];
  autoReply: ((cmd: any) => any) | null = null;
  send(data: string) {
    const msg = JSON.parse(data);
    this.sent.push(msg);
    if (msg.type === 'cmd' && this.autoReply) {
      const data2 = this.autoReply(msg);
      setImmediate(() => this.emit('message', Buffer.from(JSON.stringify({
        type: 'result', id: msg.id, ok: true, data: data2, error: null,
      }))));
    }
  }
  close(code?: number, reason?: string) {
    this.closedWith.push([code, reason]);
    this.readyState = 3;
  }
  emitMsg(obj: any) { this.emit('message', Buffer.from(JSON.stringify(obj))); }
}

const tick = () => new Promise((r) => setImmediate(r));
async function flush(n = 5) { for (let i = 0; i < n; i++) await tick(); }

async function setupAgent(env: Record<string, string> = {}, dockerRead = true) {
  const s = setupOps({ AGENT_PUBLIC_URL: 'wss://agent.example.com', ...env });
  const created: any = await s.servers.create(user, {
    name: 'agent-box', connType: 'agent', agentDockerRead: dockerRead,
  } as any);
  const { agentToken } = await s.servers.rotateAgentToken(user, created.id);
  const server = await s.servers.getOwned(user, created.id);
  return { ...s, created, agentToken, server };
}

describe('agent 服务器创建与能力默认', () => {
  it('agent 型：host 可空、port 0、docker_read 默认关；API 默认仍 ssh（兼容存量）', async () => {
    const s = setupOps();
    const created: any = await s.servers.create(user, { name: 'a1', connType: 'agent' } as any);
    expect(created.connType).toBe('agent');
    expect(created.host).toBe('');
    expect(created.port).toBe(0);
    expect(created.agentDockerRead).toBe(false);
    expect(created.agentDockerWrite).toBe(false);
    expect(created.agentTerminal).toBe(false);
    expect(created.enableMonitor).toBe(true);
    const legacy: any = await s.servers.create(user, { name: 'legacy', host: '192.0.2.1' } as any);
    expect(legacy.connType).toBe('ssh');
  });
  it('能力开自动同步 enableDocker（create/update，存量不一致自愈）', async () => {
    const s = setupOps();
    const c: any = await s.servers.create(user, { name: 'sync1', connType: 'agent', enableDocker: false, agentDockerRead: true } as any);
    expect(c.enableDocker).toBe(true);
    const c2: any = await s.servers.create(user, { name: 'sync2', connType: 'agent', enableDocker: false } as any);
    expect(c2.enableDocker).toBe(false);
    const u: any = await s.servers.update(user, c2.id, { agentTerminal: true, enableDocker: false } as any);
    expect(u.enableDocker).toBe(true);
    expect(u.agentTerminal).toBe(true);
  });
  it('ssh 型无 host 拒绝；agent 型 testConnection 给安装指引', async () => {
    const s = setupOps({ AGENT_PUBLIC_URL: 'wss://agent.example.com' });
    await expect(s.servers.create(user, { name: 'x', connType: 'ssh' } as any))
      .rejects.toThrow(/主机地址不能为空/);
    const r: any = await s.servers.testConnection(user, { connType: 'agent' } as any);
    expect(r.ok).toBe(true);
    expect(r.results[0].message).toContain('wss://agent.example.com');
  });
  it('rotate 回直连地址；未配置时为 null（不用面板域名冒充）', async () => {
    const s = setupOps();
    const created: any = await s.servers.create(user, { name: 'a2', connType: 'agent' } as any);
    const r: any = await s.servers.rotateAgentToken(user, created.id);
    expect(r.agentPublicUrl).toBeNull();
    expect(r.agentInstallBaseUrl).toBeNull();
    const s2 = await setupAgent();
    const r2: any = await s2.servers.rotateAgentToken(user, s2.created.id);
    expect(r2.agentPublicUrl).toBe('wss://agent.example.com');
    expect(r2.agentInstallBaseUrl).toBe('https://agent.example.com');
  });
});

describe('WS hub 认证与连接管理', () => {
  it('token 哈希绑定单服务器：对的通过，错的/短的统一 null', async () => {
    const s = await setupAgent();
    expect((await s.agentHub.authenticate(s.agentToken))?.id).toBe(s.created.id);
    expect(await s.agentHub.authenticate('f'.repeat(64))).toBeNull();
    expect(await s.agentHub.authenticate('short')).toBeNull();
    expect(await s.agentHub.authenticate(undefined)).toBeNull();
    // 库里只有哈希
    const row = s.serversRepo.rows.find((r: any) => r.id === s.created.id);
    expect(row.agentTokenHash).toBe(sha256Hex(s.agentToken));
  });

  it('hello 落库 + hello-ack 带能力；metrics 入 monitor 存储 source=agent；过密丢弃', async () => {
    const s = await setupAgent();
    const ws = new FakeWs();
    await s.agentHub.accept(ws as any, s.server, '10.0.0.9');
    ws.emitMsg({ type: 'hello', version: '1.0.0', hostname: 'server-dev', os: 'Linux 6.8', arch: 'x86_64', dockerAvailable: true });
    await flush();
    const ack = ws.sent.find((m) => m.type === 'hello-ack');
    expect(ack).toMatchObject({ serverId: s.created.id, dockerRead: true });
    const row = s.serversRepo.rows.find((r: any) => r.id === s.created.id);
    expect(row.agentVersion).toBe('1.0.0');
    expect(row.agentHostname).toBe('server-dev');
    expect(row.agentDockerAvailable).toBe(true);
    expect(row.agentConnectedAt).toBeTruthy();

    const ingestSpy = jest.spyOn(s.monitor, 'ingest');
    ws.emitMsg({ type: 'metrics', data: { cpuPct: 12.5, memUsedMb: 100, memTotalMb: 200, hostname: 'server-dev', containerRunning: 3, containerTotal: 5 } });
    ws.emitMsg({ type: 'metrics', data: { cpuPct: 99 } }); // 最小间隔内丢弃
    await flush();
    expect(ingestSpy).toHaveBeenCalledTimes(1);
    expect(s.metricsRepo.rows).toHaveLength(1);
    expect(s.metricsRepo.rows[0]).toMatchObject({ serverId: s.created.id, source: 'agent', cpuPct: 12.5 });
    expect(s.auditRepo.rows.some((r: any) => r.action === 'agent.connect' && r.result === 'ok')).toBe(true);
  });

  it('hello 立即到达不丢失：accept 未完成时发的 hello 也收到 ack（.13 实测回归）', async () => {
    const s = await setupAgent();
    const ws = new FakeWs();
    const accepting = s.agentHub.accept(ws as any, s.server, null); // 不 await
    ws.emitMsg({ type: 'hello', version: '1.0.0', hostname: 'server-dev', dockerAvailable: true });
    await accepting;
    await flush();
    expect(ws.sent.find((m) => m.type === 'hello-ack')).toBeTruthy();
    const row = s.serversRepo.rows.find((r: any) => r.id === s.created.id);
    expect(row.agentVersion).toBe('1.0.0');
  });

  it('一服务器一连接：新连接踢旧（4001）', async () => {
    const s = await setupAgent();
    const ws1 = new FakeWs(); const ws2 = new FakeWs();
    await s.agentHub.accept(ws1 as any, s.server, null);
    await s.agentHub.accept(ws2 as any, s.server, null);
    expect(ws1.closedWith[0][0]).toBe(4001);
    expect(s.agentHub.isOnline(s.created.id)).toBe(true);
  });

  it('token 轮换吊销在线连接，旧 token 失效；删服务器同样吊销', async () => {
    const s = await setupAgent();
    const ws = new FakeWs();
    await s.agentHub.accept(ws as any, s.server, null);
    const { agentToken: newToken } = await s.servers.rotateAgentToken(user, s.created.id);
    expect(ws.closedWith[0][0]).toBe(4003);
    expect(s.agentHub.isOnline(s.created.id)).toBe(false);
    expect(await s.agentHub.authenticate(s.agentToken)).toBeNull();
    expect((await s.agentHub.authenticate(newToken))?.id).toBe(s.created.id);
    const ws2 = new FakeWs();
    await s.agentHub.accept(ws2 as any, await s.servers.getOwned(user, s.created.id), null);
    await s.servers.remove(user, s.created.id);
    expect(ws2.closedWith[0][0]).toBe(4003);
    expect(s.auditRepo.rows.some((r: any) => r.action === 'agent.disconnect' && /revoked/.test(r.detail ?? ''))).toBe(true);
  });
});

describe('docker 只读命令与能力分级', () => {
  it('docker_read 开：列表命令下发并回结果，审计 ok', async () => {
    const s = await setupAgent();
    const ws = new FakeWs();
    ws.autoReply = () => ({ status: 200, bodyB64: Buffer.from('[]').toString('base64') });
    await s.agentHub.accept(ws as any, s.server, null);
    const res = await s.agentHub.dockerRequest(user, s.server, 'GET', '/containers/json?all=1');
    expect(res.status).toBe(200);
    expect(ws.sent.find((m) => m.type === 'cmd')).toMatchObject({
      cmdType: 'docker.request', params: { method: 'GET', path: '/containers/json?all=1' },
    });
    expect(s.auditRepo.rows.some((r: any) => r.action === 'agent.cmd' && r.result === 'ok')).toBe(true);
  });

  it('docker_read 关（默认只监控）：拒绝 + 审计 disabled', async () => {
    const s = await setupAgent({}, false);
    const ws = new FakeWs();
    await s.agentHub.accept(ws as any, s.server, null);
    // 只监控（能力全关）=> enableDocker 同步为 false，Docker 页不显示，
    // 命令在 enable_docker 门控即拒绝（早于能力开关检查）
    await expect(s.agentHub.dockerRequest(user, s.server, 'GET', '/containers/json?all=1'))
      .rejects.toMatchObject({ response: { code: 'DOCKER_DISABLED' } });
    expect(ws.sent.filter((m) => m.type === 'cmd')).toHaveLength(0);
    expect(s.auditRepo.rows.some((r: any) =>
      r.action === 'agent.cmd' && r.result === 'disabled' && /DOCKER_DISABLED/.test(r.detail))).toBe(true);
  });

  it('写方法需 docker_write 能力；非白名单路径拒绝（均不下发）', async () => {
    const s = await setupAgent({ OPS_WRITE_ENABLED: 'true' });
    const ws = new FakeWs();
    await s.agentHub.accept(ws as any, s.server, null);
    // docker_write 默认关：start 被拒不下发
    await expect(s.agentHub.dockerRequest(user, s.server, 'POST', '/containers/abc/start'))
      .rejects.toMatchObject({ response: { code: 'AGENT_DOCKER_WRITE_DISABLED' } });
    for (const [method, path] of [
      ['DELETE', '/containers/abc'],
      ['GET', '/containers/abc/exec'],
      ['GET', '/images/create?fromImage=nginx'],
      ['GET', '/../etc/passwd'],
      ['POST', '/containers/abc/kill'],
    ] as const) {
      await expect(s.agentHub.dockerRequest(user, s.server, method, path))
        .rejects.toMatchObject({ response: { code: 'AGENT_READ_ONLY' } });
    }
    expect(ws.sent.filter((m) => m.type === 'cmd')).toHaveLength(0);
  });

  it('agent 离线：owner 得到 AGENT_OFFLINE 友好错误', async () => {
    const s = await setupAgent();
    await expect(s.agentHub.dockerRequest(user, s.server, 'GET', '/containers/json?all=1'))
      .rejects.toMatchObject({ response: { code: 'AGENT_OFFLINE' } });
  });

  it('命令并发上限 4：第 5 条 AGENT_BUSY', async () => {
    const s = await setupAgent();
    const ws = new FakeWs(); // 不自动回复，占满并发
    await s.agentHub.accept(ws as any, s.server, null);
    const pending = [1, 2, 3, 4].map(() =>
      s.agentHub.dockerRequest(user, s.server, 'GET', '/containers/json?all=1').catch((e) => e));
    await flush();
    await expect(s.agentHub.dockerRequest(user, s.server, 'GET', '/containers/json?all=1'))
      .rejects.toMatchObject({ response: { code: 'AGENT_BUSY' } });
    s.agentHub.disconnect(s.created.id, 'test-cleanup');
    const settled = await Promise.all(pending);
    expect(settled.every((e: any) => e?.response?.code === 'AGENT_DISCONNECTED')).toBe(true);
  });
});

describe('多用户隔离越权', () => {
  it('B 不能用 A 的 token 冒充、B 的 token 只绑 B 的服务器', async () => {
    const s = await setupAgent();
    const bServer: any = await s.servers.create(other, { name: 'b-box', connType: 'agent', agentDockerRead: true } as any);
    const { agentToken: bToken } = await s.servers.rotateAgentToken(other, bServer.id);
    expect((await s.agentHub.authenticate(bToken))?.ownerId).toBe(other.id);
    expect((await s.agentHub.authenticate(s.agentToken))?.ownerId).toBe(user.id);
  });

  it('B 对 A 的服务器下发命令：hub 层 404 + 审计；ops 层同样 404', async () => {
    const s = await setupAgent();
    const ws = new FakeWs();
    ws.autoReply = () => ({ status: 200, bodyB64: Buffer.from('[]').toString('base64') });
    await s.agentHub.accept(ws as any, s.server, null);
    await expect(s.agentHub.dockerRequest(other, s.server, 'GET', '/containers/json?all=1'))
      .rejects.toMatchObject({ response: { code: 'SERVER_NOT_FOUND' } });
    expect(ws.sent.filter((m) => m.type === 'cmd')).toHaveLength(0);
    expect(s.auditRepo.rows.some((r: any) =>
      r.action === 'agent.cmd' && r.userId === other.id && r.result === 'denied')).toBe(true);
    await expect(s.ops.dockerList(other, 'containers', s.created.id)).rejects.toThrow();
    await expect(s.ops.containerLogs(other, 'abc', s.created.id, 10)).rejects.toThrow();
  });

  it('A 的 agent 在线时 B 自己的 agent 服务器互不串扰', async () => {
    const s = await setupAgent();
    const bServer: any = await s.servers.create(other, { name: 'b-box', connType: 'agent', agentDockerRead: true } as any);
    await s.servers.rotateAgentToken(other, bServer.id);
    const wsA = new FakeWs();
    wsA.autoReply = () => ({ status: 200, bodyB64: Buffer.from('[{"Id":"a1","Names":["/a"],"Image":"x","State":"running","Status":"Up","Created":1,"Ports":[],"Labels":{},"Mounts":[]}]').toString('base64') });
    await s.agentHub.accept(wsA as any, s.server, null);
    // B 的服务器 agent 未上线：只能得到离线错误，拿不到 A 的数据
    await expect(s.ops.dockerList(other, 'containers', bServer.id))
      .rejects.toMatchObject({ response: { code: 'AGENT_OFFLINE' } });
    const mine: any = await s.ops.dockerList(user, 'containers', s.created.id);
    expect(mine.containers).toHaveLength(1);
    expect(mine.readOnly).toBe(true);
    expect(mine.agentOnline).toBe(true);
    expect(mine.writeEnabled).toBe(false);
  });
});

describe('ops 层能力边界', () => {
  it('容器写操作 docker_write 关时拒绝（即使全局写开关开）+ 审计', async () => {
    const s = await setupAgent({ OPS_WRITE_ENABLED: 'true' });
    await expect(s.ops.containerAction(user, 'abc123', 'stop', { serverId: s.created.id, confirm: true }))
      .rejects.toMatchObject({ response: { code: 'AGENT_DOCKER_WRITE_DISABLED' } });
    expect(s.auditRepo.rows.some((r: any) => r.action === 'container.stop' && r.result === 'disabled')).toBe(true);
  });

  it('终端会话 terminal 能力关时禁用并指引开启；SSH 采集拒绝', async () => {
    const s = await setupAgent({ OPS_WRITE_ENABLED: 'true', OPS_TERMINAL_ENABLED: 'true' });
    s.featuresRepo.rows.push({ id: 1, userId: user.id, featureKey: 'terminal', enabled: true });
    const sess: any = await s.ops.terminalSession(user, s.created.id, 'abc123');
    expect(sess.enabled).toBe(false);
    expect(sess.code).toBe('AGENT_TERMINAL_DISABLED');
    await expect(s.monitor.collect(user, s.created.id))
      .rejects.toMatchObject({ response: { code: 'AGENT_COLLECT_UNSUPPORTED' } });
  });

  it('Compose 栈 agent 型 labels + 目录扫描合并（含未部署），写关时不可部署/编辑', async () => {
    const s = await setupAgent();
    const ws = new FakeWs();
    ws.autoReply = (cmd: any) => {
      if (cmd.cmdType === 'compose.scan') return {
        files: [{ path: '/opt/stacks/only-scan/compose.yml', head: 'services:\n  app:\n    image: redis:7-alpine\n' }],
      };
      return {
        status: 200,
        bodyB64: Buffer.from(JSON.stringify([{
          Id: 'c1', Names: ['/demo-web'], Image: 'nginx', State: 'running', Status: 'Up', Created: 1,
          Ports: [], Mounts: [],
          Labels: {
            'com.docker.compose.project': 'demo', 'com.docker.compose.service': 'web',
            'com.docker.compose.project.working_dir': '/opt/stacks/demo',
            'com.docker.compose.project.config_files': '/opt/stacks/demo/compose.yml',
          },
        }])).toString('base64'),
      };
    };
    await s.agentHub.accept(ws as any, s.server, null);
    const r: any = await s.ops.composeStacks(user, s.created.id);
    expect(r.composeStacks).toHaveLength(2);
    const undeployed = r.composeStacks.find((x: any) => x.name === 'only-scan');
    expect(undeployed.deployed).toBe(false);
    expect(r.composeStacks.every((x: any) => x.deployable === false && x.editable === false)).toBe(true);
    expect(r.scanNote).toBeUndefined();
    expect(ws.sent.some((m: any) => m.cmdType === 'compose.scan')).toBe(true);
  });
});

describe('迁移与 agent 脚本', () => {
  it('up 加 7 列带中文注释 + conn_type 注释；幂等跳过已存在列；down 删列', async () => {
    const sql: string[] = [];
    const runner = (existing: string[]) => ({
      query: async (q: string) => {
        if (q.includes('INFORMATION_SCHEMA.COLUMNS'))
          return existing.map((col) => ({ col }));
        sql.push(q);
        return [];
      },
    });
    await new AgentReverse1736100000000().up(runner([]) as any);
    expect(sql.filter((q) => q.includes('ADD COLUMN'))).toHaveLength(7);
    for (const [col, , comment] of AGENT_REVERSE_COLUMNS) {
      expect(sql.some((q) => q.includes(`ADD COLUMN \`${col}\``) && q.includes(`COMMENT '${comment}'`))).toBe(true);
      expect(comment).toMatch(/[\u4e00-\u9fff]/);
    }
    expect(sql.some((q) => q.includes(CONN_TYPE_COMMENT))).toBe(true);
    sql.length = 0;
    await new AgentReverse1736100000000().up(
      runner(AGENT_REVERSE_COLUMNS.map(([c]) => c)) as any);
    expect(sql.filter((q) => q.includes('ADD COLUMN'))).toHaveLength(0);
    sql.length = 0;
    await new AgentReverse1736100000000().down(
      runner(AGENT_REVERSE_COLUMNS.map(([c]) => c)) as any);
    expect(sql.filter((q) => q.includes('DROP COLUMN'))).toHaveLength(7);
  });

  it('agent 脚本存在、白名单边界写死、python 语法过', () => {
    const file = join(__dirname, '..', 'agent', 'geeknav-agent.py');
    expect(existsSync(file)).toBe(true);
    const src = readFileSync(file, 'utf8');
    expect(src).toContain('DOCKER_WRITE_PATH_RE');
    expect(src).toContain('validate_docker_request');
    expect(src).toContain('AGENT_PATH_FORBIDDEN');
    expect(src).toContain('x-agent-token');
    // subprocess 只允许固定 argv（compose/终端），禁止 shell 拼接与动态执行
    expect(src).not.toMatch(/os\.system|shell\s*=\s*True|(?<![\w])eval\(|(?<![\w])exec\(/);
    const py = spawnSync('python3', ['-m', 'py_compile', file], { encoding: 'utf8' });
    if (py.error && (py.error as any).code === 'ENOENT') return; // 无 python3 环境跳过
    expect(py.status).toBe(0);
  });
});
