/**
 * 第五阶段后端小改：终端 shell 白名单（防注入）、docker 列表 meta 带
 * writeEnabled/terminalEnabled（前端禁用写按钮+友好提示，服务端仍强制门控）。
 */
import { setupOps } from './ops-setup';
import { user } from './fake-repo';
import { parseShell, TERMINAL_SHELLS } from '../src/ops/terminal.service';

describe('phase5 terminal shell 白名单', () => {
  it('合法 shell 原样返回，非法/注入/空回退 sh', () => {
    for (const sh of TERMINAL_SHELLS) expect(parseShell(sh)).toBe(sh);
    for (const bad of [null, undefined, '', 'sh; rm -rf /', '/bin/bash', 'bash -c id', 'fish', 'SH', '$(id)'])
      expect(parseShell(bad as any)).toBe('sh');
  });
});

describe('phase5 docker meta 门控状态', () => {
  it('默认 writeEnabled/terminalEnabled=false；mock 模式 writeEnabled=true', async () => {
    const off = setupOps();
    const s1: any = await off.servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    // 真实连接会失败，只验 terminalSession 的门控字段（不连 Docker）
    const t1: any = await off.ops.terminalSession(user, s1.id);
    expect(t1.writeEnabled).toBe(false);
    expect(t1.shells).toEqual(['bash', 'sh', 'ash', 'zsh']);

    const mock = setupOps({ OPS_DOCKER_MOCK: 'true', OPS_TERMINAL_ENABLED: 'true' });
    const s2: any = await mock.servers.create(user, { name: 'a', host: 'h', sshUser: 'u', secret: 'pw' });
    const list: any = await mock.ops.dockerList(user, 'containers', s2.id);
    expect(list.writeEnabled).toBe(true);
    expect(list.terminalEnabled).toBe(true);
    const stacks: any = await mock.ops.composeStacks(user, s2.id);
    expect(stacks.writeEnabled).toBe(true);
  });
});
