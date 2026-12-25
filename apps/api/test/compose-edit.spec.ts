import { setupOps } from './ops-setup';
import {
  composeTemplate, stackFilePaths, validateComposeBasic, validateEnvBasic,
  validateParentDir, validateStackName,
} from '../src/ops/compose-edit';
import { sanitizeEnv } from '../src/ops/docker-client';

/** Compose 编辑/新建：纯函数校验 + mock 保存/新建/部署 + TCP 无 SSH 拒绝 + env 脱敏。 */
describe('compose-edit 纯函数', () => {
  it('栈名/父目录校验', () => {
    expect(validateStackName('my-stack_1')).toBeNull();
    expect(validateStackName('My Stack')).toMatch(/小写/);
    expect(validateStackName('../etc')).toMatch(/小写/);
    expect(validateParentDir('/opt/stacks')).toBeNull();
    expect(validateParentDir('/etc')).toMatch(/系统目录/);
    expect(validateParentDir('opt/stacks')).toMatch(/绝对路径/);
    expect(validateParentDir('/opt/../etc')).toMatch(/绝对路径/);
  });

  it('栈内文件路径只允许 workingDir 内 compose/.env', () => {
    expect(stackFilePaths('/opt/stacks/demo', ['/opt/stacks/demo/docker-compose.yml']))
      .toEqual({ composePath: '/opt/stacks/demo/docker-compose.yml', envPath: '/opt/stacks/demo/.env' });
    // configFiles 指向目录外时回退到目录内 compose.yml，绝不写外部路径
    expect(stackFilePaths('/opt/stacks/demo', ['/etc/passwd', '/opt/other/compose.yml'])?.composePath)
      .toBe('/opt/stacks/demo/compose.yml');
    expect(stackFilePaths('', [])).toBeNull();
    expect(stackFilePaths('/', [])).toBeNull();
  });

  it('基础 YAML/.env 校验给出中文错误', () => {
    expect(validateComposeBasic('services:\n  web:\n    image: nginx:alpine\n')).toEqual([]);
    expect(validateComposeBasic('')).toEqual([expect.stringMatching(/为空/)]);
    expect(validateComposeBasic('web:\n  image: nginx\n')).toEqual([expect.stringMatching(/services/)]);
    expect(validateComposeBasic('services:\n\tweb:\n')).toEqual([expect.stringMatching(/Tab/)]);
    expect(validateComposeBasic('services:\n  web:\n    restart: always\n'))
      .toEqual([expect.stringMatching(/缺少 image/)]);
    expect(validateEnvBasic('TZ=Asia/Shanghai\n# c\n\nA=1\n')).toEqual([]);
    expect(validateEnvBasic('NOT_A_PAIR\n')).toEqual([expect.stringMatching(/KEY=VALUE/)]);
  });

  it('模板可通过基础校验（blank 除外需填镜像）', () => {
    for (const t of ['nginx', 'redis', 'alpine'] as const) {
      const tpl = composeTemplate(t, 'demo');
      expect(validateComposeBasic(tpl.compose)).toEqual([]);
      expect(validateEnvBasic(tpl.env)).toEqual([]);
      expect(tpl.compose).toContain('name: demo');
    }
  });

  it('env 脱敏：敏感键与带口令 URL 打码', () => {
    const out = sanitizeEnv(['TZ=Asia/Shanghai', 'MYSQL_ROOT_PASSWORD=hunter2', 'DATABASE_URL=mysql://u:p@db:3306/x', 'API_TOKEN=abc']);
    expect(out).toEqual([
      { key: 'TZ', value: 'Asia/Shanghai', masked: false },
      { key: 'MYSQL_ROOT_PASSWORD', value: '***', masked: true },
      { key: 'DATABASE_URL', value: '***', masked: true },
      { key: 'API_TOKEN', value: '***', masked: true },
    ]);
  });
});

describe('compose 编辑/新建服务层（mock）', () => {
  it('读取→校验失败→保存→保存并部署→新建栈全流程', async () => {
    const m = setupOps({ OPS_DOCKER_MOCK: 'true' });
    const user: any = { id: 1 };
    const s: any = await m.servers.create(user, {
      name: 'dev', host: '192.168.1.13', connType: 'ssh', sshUser: 'root', authType: 'none',
    } as any);
    const stacks: any = await m.ops.composeStacks(user, s.id);
    expect(stacks.capabilities).toMatchObject({ deploy: true, edit: true, create: true });
    const demo = stacks.composeStacks.find((x: any) => x.name === 'demo');
    expect(demo.editable).toBe(true);

    const files: any = await m.ops.composeFiles(user, demo.id, s.id);
    expect(files.composeContent).toContain('services:');
    expect(files.envExists).toBe(true);

    const bad: any = await m.ops.composeValidate(user, { serverId: s.id, composeContent: 'services:\n  web:\n    restart: always\n' });
    expect(bad.ok).toBe(false);
    await expect(m.ops.composeSave(user, demo.id, {
      serverId: s.id, confirm: true, composeContent: 'nope: true\n',
    })).rejects.toMatchObject({ response: { code: 'COMPOSE_VALIDATE_FAILED' } });

    const saved: any = await m.ops.composeSave(user, demo.id, {
      serverId: s.id, confirm: true, composeContent: files.composeContent, envContent: 'TZ=Asia/Shanghai\n', deploy: true,
    });
    expect(saved).toMatchObject({ saved: true, deployOk: true, mock: true });
    expect(m.auditRepo.rows.map((r: any) => r.action)).toEqual(
      expect.arrayContaining(['compose.save', 'compose.deploy']));

    const created: any = await m.ops.composeCreate(user, {
      serverId: s.id, confirm: true, parentDir: '/opt/stacks', name: 'hn-new', template: 'nginx', deploy: true,
    });
    expect(created).toMatchObject({ created: true, deployOk: true, workingDir: '/opt/stacks/hn-new' });
    expect(created.stackId).toBeGreaterThan(0);

    await expect(m.ops.composeCreate(user, {
      serverId: s.id, confirm: true, parentDir: '/etc', name: 'evil', template: 'nginx',
    })).rejects.toMatchObject({ response: { code: 'COMPOSE_PARENT_INVALID' } });
    await expect(m.ops.composeCreate(user, {
      serverId: s.id, confirm: false, parentDir: '/opt/stacks', name: 'no-confirm', template: 'nginx',
    })).rejects.toMatchObject({ response: { code: 'CONFIRM_REQUIRED' } });
  });

  it('TCP 无 SSH：capabilities edit/create/deploy=false，编辑/新建明确拒绝需补 SSH', async () => {
    const m = setupOps({ OPS_WRITE_ENABLED: 'true' });
    const user: any = { id: 1 };
    // 存量纯 TLS 记录（新建已被拒绝）：直接落库模拟旧数据，无 SSH 时 compose 编辑仍拒绝
    const s: any = await m.serversRepo.save(m.serversRepo.create({
      ownerId: user.id, name: 'tcp-only', host: 'docker.example.com', port: 2376,
      connType: 'docker_tcp_tls', enableDocker: true, enableMonitor: true,
    }));
    const stack = await m.stacksRepo.save(m.stacksRepo.create({
      serverId: s.id, name: 'demo', workingDir: '/opt/stacks/demo', dirHash: 'x'.repeat(64),
      configFiles: '/opt/stacks/demo/compose.yml', source: 'labels', services: '[]', discoveredAt: new Date(),
    }));
    await expect(m.ops.composeFiles(user, stack.id, s.id))
      .rejects.toMatchObject({ response: { code: 'COMPOSE_SSH_REQUIRED', message: expect.stringContaining('需补 SSH') } });
    await expect(m.ops.composeCreate(user, {
      serverId: s.id, confirm: true, parentDir: '/opt/stacks', name: 'hn-new', template: 'nginx',
    })).rejects.toMatchObject({ response: { code: 'COMPOSE_SSH_REQUIRED' } });
    await expect(m.ops.composeSave(user, stack.id, {
      serverId: s.id, confirm: true, composeContent: 'services:\n  web:\n    image: nginx:alpine\n',
    })).rejects.toMatchObject({ response: { code: 'COMPOSE_SSH_REQUIRED' } });
  });
});
