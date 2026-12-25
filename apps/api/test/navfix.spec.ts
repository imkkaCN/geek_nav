/**
 * 2026-12-24 用户问题清单回归：
 * 1) 时区：DATETIME 墙钟按 +08:00 解析，注册 08:19 显示 08:19 不再 16:19
 * 2) 确认密码：注册/改密 DTO 必填 + 不一致拒绝
 * 5) 本机 socket：新建/切入拒绝，存量原样保存兼容
 * 6) 测试连接：逐项结果（mock 传输层）
 */
import { validate } from 'class-validator';
import { randomBytes } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { AuthService } from '../src/auth/auth.service';
import { RegisterDto } from '../src/auth/dto';
import { DB_TIMEZONE, APP_TIMEZONE } from '../src/database/timezone';
import { CreateServerDto } from '../src/servers/dto';
import { ServersService } from '../src/servers/servers.service';
import { UsersController } from '../src/users/users.controller';
import { hashPasswordBcrypt } from '../src/auth/password';
import { fakeCfg, fakeRedis, fakeRepo, user } from './fake-repo';
import { DEFAULT_SCAN_DIRS, mergeStacks, resolveScanDirs, stacksFromContainers, stacksFromScan } from '../src/ops/compose';

const KEY = randomBytes(32).toString('base64');

describe('时区', () => {
  it('驱动时区固定 +08:00；墙钟 08:19 按北京时间格式化仍是 08:19', () => {
    expect(DB_TIMEZONE).toBe('+08:00');
    expect(APP_TIMEZONE).toBe('Asia/Shanghai');
    // DB 存的墙钟 '2026-12-24 08:19:08' 经 +08:00 解析 = 00:19Z，
    // 前端 zh-CN/Asia/Shanghai 显示回 08:19（修复前误解析为 08:19Z 显示 16:19）
    const instant = new Date(`2026-12-24T08:19:08.623${DB_TIMEZONE}`);
    expect(instant.toISOString()).toBe('2026-12-24T00:19:08.623Z');
    const shown = instant.toLocaleString('zh-CN', { timeZone: APP_TIMEZONE, hour12: false });
    expect(shown).toContain('08:19:08');
    expect(shown).not.toContain('16:19');
  });
});

describe('确认密码', () => {
  function auth() {
    return new AuthService(fakeRepo() as any, fakeRedis() as any, fakeCfg());
  }
  it('注册两次密码不一致拒绝', async () => {
    await expect(auth().register(
      { username: 'alice', password: 'password1', confirmPassword: 'password2' }, null, '1.1.1.1',
    )).rejects.toThrow('两次输入的密码不一致');
  });
  it('注册 DTO 缺 confirmPassword 校验失败', async () => {
    const dto = plainToInstance(RegisterDto, { username: 'alice', password: 'password1' });
    const errs = await validate(dto);
    expect(errs.some((e) => e.property === 'confirmPassword')).toBe(true);
  });
  it('改密两次新密码不一致拒绝（不验旧密码先挡）', async () => {
    const me: any = { id: 2, passwordHash: await hashPasswordBcrypt('old-pass-1'), passwordAlgo: 'bcrypt' };
    const ctl = new UsersController(fakeRepo([me]) as any, {} as any, {} as any);
    await expect(ctl.changePassword(me, {
      currentPassword: 'old-pass-1', newPassword: 'new-pass-1', confirmPassword: 'new-pass-2',
    })).rejects.toThrow('两次输入的新密码不一致');
    const ok = await ctl.changePassword(me, {
      currentPassword: 'old-pass-1', newPassword: 'new-pass-1', confirmPassword: 'new-pass-1',
    });
    expect(ok).toEqual({ ok: true });
  });
});

describe('本机 socket 下线', () => {
  function setup(env: Record<string, string> = { MASTER_KEY: KEY }) {
    const repo = fakeRepo();
    return { repo, svc: new ServersService(repo as any, fakeCfg(env)) };
  }
  it('新建 docker_socket：DTO 校验失败 + service 拒绝', async () => {
    const dto = plainToInstance(CreateServerDto, { name: 'x', host: 'localhost', connType: 'docker_socket' });
    expect((await validate(dto)).some((e) => e.property === 'connType')).toBe(true);
    const { svc } = setup();
    await expect(svc.create(user, { name: 'x', host: 'localhost', connType: 'docker_socket' } as any))
      .rejects.toThrow('新建服务器只支持 Agent 反连或 SSH');
    await expect(svc.create(user, { name: 'y', host: 'h', connType: 'docker_tcp_tls' } as any))
      .rejects.toThrow('新建服务器只支持 Agent 反连或 SSH');
  });
  it('ssh 切入 socket 拒绝；存量 socket 原样保存/切走兼容', async () => {
    const { repo, svc } = setup();
    const s: any = await svc.create(user, { name: 'a', host: 'h', sshUser: 'u' });
    await expect(svc.update(user, s.id, { connType: 'docker_socket' })).rejects.toThrow('不能切换为该方式：只支持 Agent 反连或 SSH');
    const legacy: any = await repo.save(repo.create({
      ownerId: user.id, name: 'old', host: 'localhost', port: 0, connType: 'docker_socket',
      enableDocker: true, enableMonitor: true,
    }));
    const renamed: any = await svc.update(user, legacy.id, { name: 'old2', connType: 'docker_socket' });
    expect(renamed).toMatchObject({ name: 'old2', connType: 'docker_socket' });
    const moved: any = await svc.update(user, legacy.id, { connType: 'ssh', host: '192.168.1.12', port: 22 });
    expect(moved.connType).toBe('ssh');
  });
  it('测试连接：新建 socket 拒绝；mock 模式逐项 ok', async () => {
    const { svc } = setup({ MASTER_KEY: KEY, OPS_DOCKER_MOCK: 'true' });
    await expect(svc.testConnection(user, { host: 'localhost', connType: 'docker_socket' }))
      .rejects.toThrow('不支持本机 Socket');
    const r = await svc.testConnection(user, {
      host: '192.168.1.12', port: 2376, connType: 'docker_tcp_tls',
      dockerTlsCa: 'ca', dockerTlsCert: 'cert', dockerTlsKey: 'key',
    });
    expect(r.ok).toBe(true);
    expect(r.results).toEqual([expect.objectContaining({ key: 'docker', ok: true })]);
  });
});

describe('Compose 自动扫描', () => {
  it('默认扫 /opt/stacks、/opt、/srv、/home，自定义目录追加去重', () => {
    expect(DEFAULT_SCAN_DIRS).toEqual(['/opt/stacks', '/opt', '/srv', '/home']);
    expect(resolveScanDirs('/data/compose, /opt\n/srv/apps'))
      .toEqual(['/opt/stacks', '/opt', '/srv', '/home', '/data/compose', '/srv/apps']);
    expect(resolveScanDirs(null)).toEqual(DEFAULT_SCAN_DIRS);
  });
  it('扫描与 labels 按 working_dir 合并，运行数可算', () => {
    const labels = stacksFromContainers([{
      Id: 'c1', Names: ['/geeknav-app'], State: 'running',
      Labels: {
        'com.docker.compose.project': 'geeknav',
        'com.docker.compose.project.working_dir': '/opt/stacks/geeknav',
        'com.docker.compose.project.config_files': '/opt/stacks/geeknav/compose.yml',
        'com.docker.compose.service': 'app',
      },
    }]);
    const scan = stacksFromScan([
      { path: '/opt/stacks/geeknav/compose.yml', head: 'services:\n  app:\n' },
      { path: '/opt/stacks/example-app/docker-compose.yaml', head: 'services:\n  app:\n' },
      { path: '/home/alice/proj/node_modules/x/compose.yml', head: 'services:\n  x:\n' },
    ]);
    const merged = mergeStacks(labels, scan);
    const hn = merged.find((x) => x.name === 'geeknav')!;
    expect(hn.source).toBe('both');
    expect(hn.containers.filter((c) => c.state === 'running')).toHaveLength(1);
    expect(merged.map((x) => x.workingDir)).toContain('/opt/stacks/example-app');
  });
});
