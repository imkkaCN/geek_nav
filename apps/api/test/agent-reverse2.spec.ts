/**
 * Agent 反连阶段二（写操作 / Compose / 终端）：
 * - 能力分级：docker_write / terminal 独立开关默认关，逐命令查库最新值；
 *   全局 OPS_WRITE_ENABLED / OPS_TERMINAL_ENABLED 另行门控，关时拒绝不下发 + 审计
 * - 越权：B 不能对 A 的服务器下发写/Compose/终端命令（hub + ops + terminal 三层）
 * - Compose：扫描/读/写/新建/校验/部署下发，部署 log 流式回传；
 *   路径穿越（扫描目录外、..、非 compose 文件）服务端拒绝不下发
 * - 终端：term.open/input/resize/close 转发、输出回传、NO_SHELL 探测语义
 * - 迁移 SQL 与注释；agent 脚本侧白名单/路径校验（python 真执行纯函数）
 */
import { EventEmitter } from 'events';
import { join } from 'path';
import { spawnSync } from 'child_process';
import { setupOps } from './ops-setup';
import { user, other } from './fake-repo';
import {
  AGENT_REVERSE2_COLUMNS, AgentReverse21736200000000,
} from '../src/database/migrations/1736200000000-AgentReverse2';

class FakeWs extends EventEmitter {
  readyState = 1;
  sent: any[] = [];
  closedWith: any[] = [];
  autoReply: ((cmd: any, ws: FakeWs) => any) | null = null;
  send(data: string) {
    const msg = JSON.parse(data);
    this.sent.push(msg);
    if (msg.type === 'cmd' && this.autoReply
      && !['term.open', 'term.input', 'term.resize', 'term.close'].includes(msg.cmdType)) {
      const data2 = this.autoReply(msg, this);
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
  cmds(cmdType?: string) {
    return this.sent.filter((m) => m.type === 'cmd' && (!cmdType || m.cmdType === cmdType));
  }
}
const tick = () => new Promise((r) => setImmediate(r));
async function flush(n = 5) { for (let i = 0; i < n; i++) await tick(); }

const GLOBAL_ON = { OPS_WRITE_ENABLED: 'true', OPS_TERMINAL_ENABLED: 'true' };

async function setupAgent2(
  env: Record<string, string> = GLOBAL_ON,
  caps: { read?: boolean; write?: boolean; terminal?: boolean } = { read: true, write: true, terminal: true },
) {
  const s = setupOps({ AGENT_PUBLIC_URL: 'ws://192.168.1.12:3014', ...env });
  const created: any = await s.servers.create(user, {
    name: 'agent-box2', connType: 'agent',
    agentDockerRead: caps.read ?? false,
    agentDockerWrite: caps.write ?? false,
    agentTerminal: caps.terminal ?? false,
  } as any);
  await s.servers.rotateAgentToken(user, created.id);
  const server = await s.servers.getOwned(user, created.id);
  return { ...s, created, server };
}

describe('能力开关默认与 meta', () => {
  it('新建 agent 服务器 write/terminal 默认关；publicServer 回显三档', async () => {
    const s = setupOps();
    const created: any = await s.servers.create(user, { name: 'a', connType: 'agent' } as any);
    expect(created.agentDockerRead).toBe(false);
    expect(created.agentDockerWrite).toBe(false);
    expect(created.agentTerminal).toBe(false);
    const updated: any = await s.servers.update(user, created.id,
      { agentDockerWrite: true, agentTerminal: true } as any);
    expect(updated.agentDockerWrite).toBe(true);
    expect(updated.agentTerminal).toBe(true);
  });

  it('meta：writeEnabled/terminalEnabled = 全局开关 + 能力开关；capabilities 含部署/扫描', async () => {
    const s = await setupAgent2();
    const ws = new FakeWs();
    ws.autoReply = () => ({ status: 200, bodyB64: Buffer.from('[]').toString('base64') });
    await s.agentHub.accept(ws as any, s.server, null);
    const r: any = await s.ops.dockerList(user, 'containers', s.created.id);
    expect(r.writeEnabled).toBe(true);
    expect(r.terminalEnabled).toBe(true);
    expect(r.readOnly).toBe(false);
    expect(r.agentDockerWrite).toBe(true);
    expect(r.agentTerminal).toBe(true);
    expect(r.agentCapabilities).toMatchObject({ dockerRead: true, dockerWrite: true, terminal: true });
    expect(r.capabilities).toMatchObject({ deploy: true, edit: true, create: true, scan: true });
  });

  it('meta：能力关时 writeEnabled/terminalEnabled 为 false（全局开也不行）', async () => {
    const s = await setupAgent2(GLOBAL_ON, { read: true, write: false, terminal: false });
    const ws = new FakeWs();
    ws.autoReply = () => ({ status: 200, bodyB64: Buffer.from('[]').toString('base64') });
    await s.agentHub.accept(ws as any, s.server, null);
    const r: any = await s.ops.dockerList(user, 'containers', s.created.id);
    expect(r.writeEnabled).toBe(false);
    expect(r.terminalEnabled).toBe(false);
    expect(r.readOnly).toBe(true);
    expect(r.capabilities.deploy).toBe(false);
    expect(r.capabilities.scan).toBe(true);
  });
});

describe('Docker 写操作门控', () => {
  it('docker_write + 全局开：start/stop/restart 下发 POST 白名单路径', async () => {
    const s = await setupAgent2();
    const ws = new FakeWs();
    ws.autoReply = () => ({ status: 204, bodyB64: '' });
    await s.agentHub.accept(ws as any, s.server, null);
    for (const action of ['start', 'stop', 'restart'] as const) {
      const r: any = await s.ops.containerAction(user, 'abc123', action,
        { serverId: s.created.id, confirm: true });
      expect(r.ok).toBe(true);
    }
    expect(ws.cmds('docker.request').map((m) => `${m.params.method} ${m.params.path}`)).toEqual([
      'POST /containers/abc123/start', 'POST /containers/abc123/stop',
      'POST /containers/abc123/restart',
    ]);
    expect(s.auditRepo.rows.some((r: any) => r.action === 'container.start' && r.result === 'ok')).toBe(true);
  });

  it('docker_write 关：start 被拒不下发 + 审计 disabled（hub 与 ops 两层）', async () => {
    const s = await setupAgent2(GLOBAL_ON, { read: true, write: false, terminal: true });
    const ws = new FakeWs();
    ws.autoReply = () => ({ status: 204, bodyB64: '' });
    await s.agentHub.accept(ws as any, s.server, null);
    await expect(s.agentHub.dockerRequest(user, s.server, 'POST', '/containers/abc123/start'))
      .rejects.toMatchObject({ response: { code: 'AGENT_DOCKER_WRITE_DISABLED' } });
    await expect(s.ops.containerAction(user, 'abc123', 'start',
      { serverId: s.created.id, confirm: true }))
      .rejects.toMatchObject({ response: { code: 'AGENT_DOCKER_WRITE_DISABLED' } });
    expect(ws.cmds()).toHaveLength(0);
    expect(s.auditRepo.rows.some((r: any) =>
      r.action === 'agent.cmd' && r.result === 'disabled'
      && /AGENT_DOCKER_WRITE_DISABLED/.test(r.detail))).toBe(true);
  });

  it('全局 OPS_WRITE_ENABLED 关：能力开也被拒不下发', async () => {
    const s = await setupAgent2({ OPS_TERMINAL_ENABLED: 'true' });
    const ws = new FakeWs();
    await s.agentHub.accept(ws as any, s.server, null);
    await expect(s.agentHub.dockerRequest(user, s.server, 'POST', '/containers/abc123/start'))
      .rejects.toMatchObject({ response: { code: 'OPS_WRITE_DISABLED' } });
    expect(ws.cmds()).toHaveLength(0);
  });

  it('关开关立即生效：连接中途关 docker_write，下一条命令即被拒（查库最新值）', async () => {
    const s = await setupAgent2();
    const ws = new FakeWs();
    ws.autoReply = () => ({ status: 204, bodyB64: '' });
    await s.agentHub.accept(ws as any, s.server, null);
    await s.agentHub.dockerRequest(user, s.server, 'POST', '/containers/abc123/start');
    await s.servers.update(user, s.created.id, { agentDockerWrite: false } as any);
    await expect(s.agentHub.dockerRequest(user, s.server, 'POST', '/containers/abc123/stop'))
      .rejects.toMatchObject({ response: { code: 'AGENT_DOCKER_WRITE_DISABLED' } });
    expect(ws.cmds()).toHaveLength(1);
  });
});

describe('Compose 下发与路径防穿越', () => {
  const scanDirs = ['/opt/stacks', '/opt', '/srv', '/home'];
  it('扫描/读/写/新建/校验/部署全链路下发，部署 log 流式回传汇总', async () => {
    const s = await setupAgent2();
    const ws = new FakeWs();
    ws.autoReply = (cmd: any, w: FakeWs) => {
      switch (cmd.cmdType) {
        case 'compose.scan': return { files: [{ path: '/opt/stacks/demo/compose.yml', head: 'name: demo\n' }] };
        case 'compose.read': return { composeContent: 'name: demo\n', envContent: null };
        case 'compose.write': return { backups: ['/opt/stacks/demo/compose.yml.bak.20261224120000'] };
        case 'compose.create': return { workingDir: '/opt/stacks/new1' };
        case 'compose.validate': return { ok: true, errors: [] };
        case 'compose.deploy':
          w.emitMsg({ type: 'log', id: cmd.id, chunk: 'Container demo-web Started\n' });
          return { exitCode: 0, output: 'Container demo-web Started\n' };
        default: return { status: 200, bodyB64: Buffer.from('[]').toString('base64') };
      }
    };
    await s.agentHub.accept(ws as any, s.server, null);
    const scan = await s.agentHub.composeScan(user, s.server, scanDirs);
    expect(scan.files).toHaveLength(1);
    const read = await s.agentHub.composeRead(user, s.server, {
      dir: '/opt/stacks/demo', composePath: '/opt/stacks/demo/compose.yml',
      envPath: '/opt/stacks/demo/.env', scanDirs,
    });
    expect(read.composeContent).toContain('demo');
    const write = await s.agentHub.composeWrite(user, s.server, {
      dir: '/opt/stacks/demo', composePath: '/opt/stacks/demo/compose.yml',
      envPath: '/opt/stacks/demo/.env', composeContent: 'name: demo\n', envContent: '', scanDirs,
    });
    expect(write.backups).toHaveLength(1);
    await s.agentHub.composeCreate(user, s.server, {
      parentDir: '/opt/stacks', name: 'new1', composeContent: 'x', envContent: '', scanDirs,
    });
    const v = await s.agentHub.composeValidate(user, s.server, { composeContent: 'x' });
    expect(v.ok).toBe(true);
    const logs: string[] = [];
    const dep = await s.agentHub.composeDeploy(user, s.server, {
      dir: '/opt/stacks/demo', configFiles: ['/opt/stacks/demo/compose.yml'],
      pull: false, scanDirs,
    }, (c) => logs.push(c), 60000);
    expect(dep.exitCode).toBe(0);
    expect(logs.join('')).toContain('Started');
    expect(ws.cmds().map((m) => m.cmdType)).toEqual([
      'compose.scan', 'compose.read', 'compose.write', 'compose.create',
      'compose.validate', 'compose.deploy',
    ]);
  });

  it('路径穿越被拒不下发：扫描目录外 / .. / 非 compose 文件 / 父目录外', async () => {
    const s = await setupAgent2();
    const ws = new FakeWs();
    ws.autoReply = () => ({});
    await s.agentHub.accept(ws as any, s.server, null);
    const cases = [
      () => s.agentHub.composeWrite(user, s.server, {
        dir: '/etc', composePath: '/etc/compose.yml', envPath: '/etc/.env',
        composeContent: 'x', scanDirs,
      }),
      () => s.agentHub.composeRead(user, s.server, {
        dir: '/opt/stacks/../etc', composePath: '/opt/stacks/../etc/compose.yml',
        envPath: '/opt/stacks/../etc/.env', scanDirs,
      }),
      () => s.agentHub.composeWrite(user, s.server, {
        dir: '/opt/stacks/demo', composePath: '/opt/stacks/demo/evil.sh',
        envPath: '/opt/stacks/demo/.env', composeContent: 'x', scanDirs,
      }),
      () => s.agentHub.composeWrite(user, s.server, {
        dir: '/opt/stacks/demo', composePath: '/opt/stacks/other/compose.yml',
        envPath: '/opt/stacks/demo/.env', composeContent: 'x', scanDirs,
      }),
      () => s.agentHub.composeCreate(user, s.server, {
        parentDir: '/data', name: 'new1', composeContent: 'x', envContent: '', scanDirs,
      }),
      () => s.agentHub.composeDeploy(user, s.server, {
        dir: '/root/secret', configFiles: [], pull: false, scanDirs,
      }, () => {}, 60000),
    ];
    for (const run of cases)
      await expect(run()).rejects.toMatchObject({ response: { code: 'AGENT_PATH_FORBIDDEN' } });
    expect(ws.cmds()).toHaveLength(0);
    expect(s.auditRepo.rows.filter((r: any) =>
      r.action === 'agent.cmd' && /AGENT_PATH_FORBIDDEN/.test(r.detail ?? '')).length)
      .toBe(cases.length);
  });

  it('ops 层 Compose 全链路：扫描发现 -> 读 -> 保存(备份) -> 部署 -> 新建', async () => {
    const s = await setupAgent2();
    const ws = new FakeWs();
    const composeYml = 'name: demo\nservices:\n  web:\n    image: nginx:alpine\n';
    ws.autoReply = (cmd: any, w: FakeWs) => {
      switch (cmd.cmdType) {
        case 'docker.request': return { status: 200, bodyB64: Buffer.from('[]').toString('base64') };
        case 'compose.scan': return { files: [{ path: '/opt/stacks/demo/compose.yml', head: composeYml }] };
        case 'compose.read': return { composeContent: composeYml, envContent: 'TZ=Asia/Shanghai\n' };
        case 'compose.validate': return { ok: true, errors: [] };
        case 'compose.write': return { backups: ['/opt/stacks/demo/compose.yml.bak.1'] };
        case 'compose.create': return { workingDir: '/opt/stacks/new1' };
        case 'compose.deploy':
          w.emitMsg({ type: 'log', id: cmd.id, chunk: 'started\n' });
          return { exitCode: 0, output: 'started\n' };
        default: return {};
      }
    };
    await s.agentHub.accept(ws as any, s.server, null);
    const stacks: any = await s.ops.composeStacks(user, s.created.id);
    expect(stacks.composeStacks).toHaveLength(1);
    expect(stacks.composeStacks[0]).toMatchObject({ name: 'demo', deployable: true, editable: true, deployed: false });
    const stackId = stacks.composeStacks[0].id;
    const files: any = await s.ops.composeFiles(user, stackId, s.created.id);
    expect(files.composeContent).toContain('nginx');
    expect(files.editable).toBe(true);
    const saved: any = await s.ops.composeSave(user, stackId, {
      serverId: s.created.id, confirm: true, composeContent: composeYml, envContent: '', deploy: true,
    });
    expect(saved).toMatchObject({ saved: true, deployOk: true });
    expect(saved.backups).toHaveLength(1);
    const dep: any = await s.ops.composeDeploy(user, stackId, { serverId: s.created.id, confirm: true });
    expect(dep.ok).toBe(true);
    expect(dep.output).toContain('started');
    const created: any = await s.ops.composeCreate(user, {
      serverId: s.created.id, confirm: true, parentDir: '/opt/stacks', name: 'new1',
      template: 'alpine', deploy: true,
    });
    expect(created).toMatchObject({ created: true, deployOk: true, workingDir: '/opt/stacks/new1' });
  });
});

describe('终端转发与门控', () => {
  it('terminal 开：open/input/resize/close 转发，输出与退出回传', async () => {
    const s = await setupAgent2();
    const ws = new FakeWs();
    await s.agentHub.accept(ws as any, s.server, null);
    const out: string[] = [];
    let exit: any = null;
    const session = await s.agentHub.openTerminal(user, s.server,
      { containerId: 'abc123', shell: 'bash', cols: 100, rows: 30 },
      (t) => out.push(t), (e) => { exit = e; });
    const open = ws.cmds('term.open')[0];
    expect(open.params).toMatchObject({ containerId: 'abc123', shell: 'bash', cols: 100, rows: 30 });
    session.input('echo hi\r');
    session.resize(90, 25);
    expect(ws.cmds('term.input')[0].params.termId).toBe(open.params.termId);
    expect(Buffer.from(ws.cmds('term.input')[0].params.dataB64, 'base64').toString()).toBe('echo hi\r');
    expect(ws.cmds('term.resize')[0].params).toMatchObject({ cols: 90, rows: 25 });
    ws.emitMsg({
      type: 'term', id: open.params.termId,
      dataB64: Buffer.from('hi\r\n').toString('base64'),
    });
    expect(out.join('')).toBe('hi\r\n');
    ws.emitMsg({ type: 'term', id: open.params.termId, exit: true, code: 0 });
    expect(exit).toMatchObject({ code: 0 });
    session.close();
    expect(ws.cmds('term.close')).toHaveLength(1);
  });

  it('terminal 关：openTerminal 与 terminalSession 与 authorize 全拒不下发', async () => {
    const s = await setupAgent2(GLOBAL_ON, { read: true, write: true, terminal: false });
    const ws = new FakeWs();
    await s.agentHub.accept(ws as any, s.server, null);
    await expect(s.agentHub.openTerminal(user, s.server,
      { containerId: 'abc123', cols: 100, rows: 30 }, () => {}, () => {}))
      .rejects.toMatchObject({ response: { code: 'AGENT_TERMINAL_DISABLED' } });
    expect(ws.cmds()).toHaveLength(0);
    // 功能开关打开后仍被 terminal 能力挡（session 层）
    s.featuresRepo.rows.push({ id: 1, userId: user.id, featureKey: 'terminal', enabled: true });
    const sess: any = await s.ops.terminalSession(user, s.created.id, 'abc123');
    expect(sess.enabled).toBe(false);
    expect(sess.code).toBe('AGENT_TERMINAL_DISABLED');
    await expect(s.terminal.authorize(user, s.created.id, 'abc123'))
      .rejects.toMatchObject({ status: 403 });
  });

  it('全局 OPS_TERMINAL_ENABLED 关：terminal 能力开也被拒', async () => {
    const s = await setupAgent2({ OPS_WRITE_ENABLED: 'true' });
    const ws = new FakeWs();
    await s.agentHub.accept(ws as any, s.server, null);
    await expect(s.agentHub.openTerminal(user, s.server,
      { containerId: 'abc123', cols: 100, rows: 30 }, () => {}, () => {}))
      .rejects.toMatchObject({ response: { code: 'TERMINAL_DISABLED' } });
    expect(ws.cmds()).toHaveLength(0);
  });

  it('NO_SHELL：探测无 shell 时 terminalSession 返回 NO_SHELL 友好提示', async () => {
    const s = await setupAgent2();
    const ws = new FakeWs();
    ws.autoReply = (cmd: any) => (cmd.cmdType === 'term.probe' ? { shell: null } : {});
    await s.agentHub.accept(ws as any, s.server, null);
    // 打开用户功能开关 terminal（features 默认关）
    const featRepo = s.featuresRepo;
    featRepo.rows.push({ id: 1, userId: user.id, featureKey: 'terminal', enabled: true });
    const sess: any = await s.ops.terminalSession(user, s.created.id, 'abc123');
    expect(sess.enabled).toBe(false);
    expect(sess.code).toBe('NO_SHELL');
    expect(sess.message).toContain('无 shell');
    expect(ws.cmds('term.probe')).toHaveLength(1);
  });
});

describe('多用户越权（写/Compose/终端）', () => {
  it('B 不能对 A 下发写命令、Compose、终端（hub 404 不下发 + 审计）', async () => {
    const s = await setupAgent2();
    const ws = new FakeWs();
    ws.autoReply = () => ({ status: 204, bodyB64: '' });
    await s.agentHub.accept(ws as any, s.server, null);
    await expect(s.agentHub.dockerRequest(other, s.server, 'POST', '/containers/abc123/start'))
      .rejects.toMatchObject({ response: { code: 'SERVER_NOT_FOUND' } });
    await expect(s.agentHub.composeWrite(other, s.server, {
      dir: '/opt/stacks/demo', composePath: '/opt/stacks/demo/compose.yml',
      envPath: '/opt/stacks/demo/.env', composeContent: 'x',
      scanDirs: ['/opt/stacks'],
    })).rejects.toMatchObject({ response: { code: 'SERVER_NOT_FOUND' } });
    await expect(s.agentHub.composeDeploy(other, s.server, {
      dir: '/opt/stacks/demo', configFiles: [], pull: false, scanDirs: ['/opt/stacks'],
    }, () => {}, 60000)).rejects.toMatchObject({ response: { code: 'SERVER_NOT_FOUND' } });
    await expect(s.agentHub.openTerminal(other, s.server,
      { containerId: 'abc123', cols: 100, rows: 30 }, () => {}, () => {}))
      .rejects.toMatchObject({ response: { code: 'SERVER_NOT_FOUND' } });
    await expect(s.agentHub.termProbe(other, s.server, 'abc123', ['bash']))
      .rejects.toMatchObject({ response: { code: 'SERVER_NOT_FOUND' } });
    expect(ws.cmds()).toHaveLength(0);
    expect(s.auditRepo.rows.filter((r: any) =>
      r.action === 'agent.cmd' && r.userId === other.id && r.result === 'denied').length)
      .toBeGreaterThanOrEqual(5);
  });

  it('B 经 ops/terminal 层同样 404：启停、部署、保存、新建、终端会话、authorize', async () => {
    const s = await setupAgent2();
    const ws = new FakeWs();
    ws.autoReply = (cmd: any) => (cmd.cmdType === 'compose.scan'
      ? { files: [{ path: '/opt/stacks/demo/compose.yml', head: 'name: demo\nservices:\n  web:\n    image: nginx\n' }] }
      : { status: 200, bodyB64: Buffer.from('[]').toString('base64') });
    await s.agentHub.accept(ws as any, s.server, null);
    const stacks: any = await s.ops.composeStacks(user, s.created.id);
    const stackId = stacks.composeStacks[0].id;
    const before = ws.cmds().length;
    await expect(s.ops.containerAction(other, 'abc123', 'start',
      { serverId: s.created.id, confirm: true })).rejects.toThrow();
    await expect(s.ops.composeDeploy(other, stackId,
      { serverId: s.created.id, confirm: true })).rejects.toThrow();
    await expect(s.ops.composeSave(other, stackId, {
      serverId: s.created.id, confirm: true, composeContent: 'x',
    })).rejects.toThrow();
    await expect(s.ops.composeCreate(other, {
      serverId: s.created.id, confirm: true, parentDir: '/opt/stacks', name: 'evil1',
    })).rejects.toThrow();
    await expect(s.ops.terminalSession(other, s.created.id, 'abc123')).rejects.toThrow();
    await expect(s.terminal.authorize(other, s.created.id, 'abc123'))
      .rejects.toMatchObject({ status: 404 });
    // B 的尝试一条命令都没下发到 A 的 agent
    expect(ws.cmds().length).toBe(before);
  });
});

describe('迁移与 agent 脚本侧校验', () => {
  it('up 加 2 列带中文注释、幂等跳过、down 删列', async () => {
    const sql: string[] = [];
    const runner = (existing: string[]) => ({
      query: async (q: string) => {
        if (q.includes('INFORMATION_SCHEMA.COLUMNS'))
          return existing.map((col) => ({ col }));
        sql.push(q);
        return [];
      },
    });
    await new AgentReverse21736200000000().up(runner([]) as any);
    expect(sql.filter((q) => q.includes('ADD COLUMN'))).toHaveLength(2);
    for (const [col, , comment] of AGENT_REVERSE2_COLUMNS) {
      expect(sql.some((q) => q.includes(`ADD COLUMN \`${col}\``)
        && q.includes(`COMMENT '${comment}'`))).toBe(true);
      expect(comment).toMatch(/[\u4e00-\u9fff]/);
    }
    sql.length = 0;
    await new AgentReverse21736200000000().up(
      runner(AGENT_REVERSE2_COLUMNS.map(([c]) => c)) as any);
    expect(sql.filter((q) => q.includes('ADD COLUMN'))).toHaveLength(0);
    sql.length = 0;
    await new AgentReverse21736200000000().down(
      runner(AGENT_REVERSE2_COLUMNS.map(([c]) => c)) as any);
    expect(sql.filter((q) => q.includes('DROP COLUMN'))).toHaveLength(2);
  });

  it('agent 侧白名单/路径校验真执行（python 纯函数）', () => {
    const file = join(__dirname, '..', 'agent', 'geeknav-agent.py');
    const script = `
import importlib.util, sys
spec = importlib.util.spec_from_file_location("hn", ${JSON.stringify(file)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
assert m.validate_docker_request("GET", "/containers/json?all=1") == "read"
assert m.validate_docker_request("POST", "/containers/abc/start") == "write"
for meth, path in [("POST","/containers/abc/delete"),("DELETE","/containers/abc"),
                   ("POST","/containers/abc/exec"),("GET","/images/create")]:
    try:
        m.validate_docker_request(meth, path); sys.exit("allow " + meth + path)
    except m.AgentError as e:
        assert e.code == "AGENT_READ_ONLY", e.code
for bad in ["/etc", "/opt/stacks/../etc", "/data/x"]:
    try:
        m.compose_read({"dir": bad, "composePath": bad + "/compose.yml",
                        "envPath": bad + "/.env", "scanDirs": ["/opt/stacks"]})
        sys.exit("path allow " + bad)
    except m.AgentError as e:
        assert e.code == "AGENT_PATH_FORBIDDEN", e.code
for sh in ("bash", "sh", "ash", "zsh"):
    cmd = m.terminal_cmd(sh)
    assert cmd[0] == sh and "printf" in cmd[-1] or sh == "zsh", cmd
print("agent-side-ok")
`;
    const py = spawnSync('python3', ['-c', script], { encoding: 'utf8' });
    if (py.error && (py.error as any).code === 'ENOENT') return;
    expect(py.stdout).toContain('agent-side-ok');
    expect(py.status).toBe(0);
  });
});
