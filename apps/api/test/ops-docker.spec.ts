/**
 * Docker 只读连接器（mock 传输层验证，staging 假数据明确标记）：
 * 列表/详情/日志/版本、inspect 剥 Env、labels 脱敏、Compose labels+扫描合并落库；
 * 纯函数：日志帧解包、compose 文件头解析、指纹归一、shell 转义。
 * 真实 SSH/TCP+TLS/socket 连接代码已实现但未真连生产验证（本轮禁止）。
 */
import { setupOps } from './ops-setup';
import { user } from './fake-repo';
import { demuxLogs, sanitizeLabels } from '../src/ops/docker-client';
import { mergeStacks, parseComposeFileHead, parseScanOutput, stacksFromContainers, stacksFromScan } from '../src/ops/compose';
import { normalizeFingerprint, shellQuote } from '../src/ops/ssh';

async function mockServer(env: Record<string, string> = { OPS_DOCKER_MOCK: 'true' }) {
  const ctx = setupOps(env);
  const s: any = await ctx.servers.create(user, { name: 'staging', host: 'h', sshUser: 'u', secret: 'pw' });
  return { ...ctx, serverId: s.id };
}

describe('docker 只读（mock）', () => {
  it('容器/镜像/卷/网络列表归一化 + mock 标记 + compose 信息', async () => {
    const { ops, serverId } = await mockServer();
    const c: any = await ops.dockerList(user, 'containers', serverId);
    expect(c.mock).toBe(true);
    expect(c.configured).toBe(true);
    expect(c.containers).toHaveLength(3);
    const web = c.containers.find((x: any) => x.name === 'mock-demo-web');
    expect(web.compose).toMatchObject({ project: 'demo', service: 'web', workingDir: '/opt/stacks/demo' });
    expect(web.ports[0]).toMatchObject({ privatePort: 80, publicPort: 18080 });
    const imgs: any = await ops.dockerList(user, 'images', serverId);
    expect(imgs.images.find((i: any) => i.dangling)).toBeTruthy();
    const vols: any = await ops.dockerList(user, 'volumes', serverId);
    expect(vols.volumes[0].name).toBe('demo_data');
    const nets: any = await ops.dockerList(user, 'networks', serverId);
    expect(nets.networks.find((n: any) => n.name === 'demo_default').containerCount).toBe(2);
    const v: any = await ops.dockerVersion(user, serverId);
    expect(v.version.version).toBe('mock');
    expect(v.info.containersRunning).toBeGreaterThanOrEqual(0);
  });

  it('容器详情 Env 脱敏（键名可见、秘密值 ***）、日志只读、不存在容器 404', async () => {
    const { ops, serverId } = await mockServer();
    const d: any = await ops.containerDetail(user, 'mockc001demo', serverId);
    expect(d.container.name).toBe('mock-demo-web');
    expect(d.container.state.health).toBe('healthy');
    expect(JSON.stringify(d)).not.toContain('should-never-leak');
    expect(d.container.config.env).toEqual([{ key: 'MOCK_SECRET', value: '***', masked: true }]);
    const logs: any = await ops.containerLogs(user, 'mockc001demo', serverId, 50);
    expect(logs.lines.join('\n')).toContain('mock log line 1');
    await expect(ops.containerDetail(user, 'nope123', serverId))
      .rejects.toMatchObject({ status: 404, response: { code: 'DOCKER_NOT_FOUND' } });
  });

  it('Compose 发现：labels+扫描合并（both/scan）、落库带 id、重复发现不重复建行', async () => {
    const { ops, serverId, stacksRepo } = await mockServer();
    const r: any = await ops.composeStacks(user, serverId);
    expect(r.mock).toBe(true);
    const demo = r.composeStacks.find((s: any) => s.name === 'demo');
    expect(demo.source).toBe('both');
    expect(demo.workingDir).toBe('/opt/stacks/demo');
    expect(demo.services).toEqual(expect.arrayContaining(['web', 'db']));
    expect(demo.containers).toHaveLength(2);
    expect(demo.id).toBeGreaterThan(0);
    expect(demo.deployable).toBe(true);
    const onlyScan = r.composeStacks.find((s: any) => s.workingDir === '/opt/stacks/only-scan');
    expect(onlyScan.source).toBe('scan');
    expect(onlyScan.containers).toHaveLength(0);
    const rowsBefore = stacksRepo.rows.length;
    await ops.composeStacks(user, serverId);
    expect(stacksRepo.rows.length).toBe(rowsBefore); // upsert，不重复
  });
});

describe('compose/日志/指纹纯函数', () => {
  it('labels 提取 + 扫描解析 + 合并去重', () => {
    const fromLabels = stacksFromContainers([{
      Id: 'x1', Names: ['/a-web'], State: 'running',
      Labels: {
        'com.docker.compose.project': 'a', 'com.docker.compose.service': 'web',
        'com.docker.compose.project.working_dir': '/opt/stacks/a/',
        'com.docker.compose.project.config_files': '/opt/stacks/a/compose.yml',
      },
    }, { Id: 'x2', Names: ['/solo'], State: 'running', Labels: {} }]);
    expect(fromLabels).toHaveLength(1);
    expect(fromLabels[0].workingDir).toBe('/opt/stacks/a');
    const fromScan = stacksFromScan([
      { path: '/opt/stacks/a/compose.yml', head: 'services:\n  web:\n    image: x\n  db:\n    image: y\n' },
      { path: '/opt/stacks/b/docker-compose.yaml', head: 'name: bee\nservices:\n  app:\n    image: z\n' },
      { path: '/opt/stacks/b/not-compose.txt', head: '' },
      { path: '/opt/stacks/$(evil)/compose.yml', head: '' },
    ]);
    expect(fromScan.map((s) => s.name).sort()).toEqual(['a', 'bee']);
    const merged = mergeStacks(fromLabels, fromScan);
    expect(merged.find((s) => s.name === 'a')!.source).toBe('both');
    expect(merged.find((s) => s.name === 'a')!.services).toEqual(expect.arrayContaining(['web', 'db']));
  });

  it('compose 文件头解析与扫描输出分段', () => {
    expect(parseComposeFileHead('name: demo\nservices:\n  web:\n    image: x\nvolumes:\n  data:\n'))
      .toEqual({ name: 'demo', services: ['web'] });
    const files = parseScanOutput('===FILE /opt/stacks/a/compose.yml\nservices:\n  web:\n===FILE /opt/stacks/b/compose.yml\nservices:\n  app:\n');
    expect(files).toHaveLength(2);
    expect(files[0].path).toBe('/opt/stacks/a/compose.yml');
  });

  it('日志帧解包、labels 脱敏、指纹归一、shell 转义', () => {
    const payload = Buffer.from('hello\n');
    const frame = Buffer.alloc(8 + payload.length);
    frame[0] = 1; frame.writeUInt32BE(payload.length, 4); payload.copy(frame, 8);
    expect(demuxLogs(frame)).toBe('hello\n');
    expect(demuxLogs(Buffer.from('plain text\n'))).toBe('plain text\n');
    expect(sanitizeLabels({ 'app.token': 'abc', 'app.name': 'x' })).toEqual({ 'app.token': '***', 'app.name': 'x' });
    const hex = 'ab'.repeat(32);
    expect(normalizeFingerprint(hex.toUpperCase())).toBe(hex);
    expect(normalizeFingerprint(`SHA256:${Buffer.from(hex, 'hex').toString('base64')}`)).toBe(hex);
    expect(normalizeFingerprint('not-a-fingerprint')).toBeNull();
    expect(shellQuote("/opt/stacks/a'b")).toBe(`'/opt/stacks/a'\\''b'`);
  });
});
