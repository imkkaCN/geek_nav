/**
 * 第六阶段单测：prefs/pins/recent/clicks/meta/wallpaper 隔离、
 * username 登录 + scrypt 双验自动升级、servers 混合型/enable 门控、
 * SEED_MODE 策略、Phase6 迁移 SQL（MySQL 5.7 兼容 + 幂等）。
 */
import { scryptSync } from 'crypto';
import { AuthService } from '../src/auth/auth.service';
import { packScrypt, verifyPassword } from '../src/auth/password';
import { PersonalService } from '../src/personal/personal.service';
import { createDockerTransport, dockerTcpEndpoint, usesDockerTcp } from '../src/ops/docker-transport';
import { resolveSeedMode, SeedService } from '../src/database/seed.service';
import { Phase61735400000000 } from '../src/database/migrations/1735400000000-Phase6';
import { fakeCfg, fakeRedis, fakeRepo } from './fake-repo';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
process.env.UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'hn-uploads-'));

const admin = { id: 1, role: 'admin' } as any;
const user = { id: 2, role: 'user' } as any;
const other = { id: 3, role: 'user' } as any;
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');

function personal() {
  const items = fakeRepo([
    { id: 10, title: '公共', visibility: 'public', ownerId: null },
    { id: 11, title: '我的', visibility: 'private', ownerId: 2 },
    { id: 12, title: '别人的', visibility: 'private', ownerId: 3 },
  ]);
  const svc = new PersonalService(
    fakeRepo() as any, fakeRepo() as any, fakeRepo() as any, fakeRepo() as any,
    fakeRepo() as any, fakeRepo() as any, items as any);
  return svc;
}

describe('phase6 personal prefs/pins/recent/clicks', () => {
  it('prefs 默认值、部分更新、layout 别名、非法字段拒绝、按人隔离', async () => {
    const svc = personal();
    expect((await svc.getPrefs(user)).prefs.wallpaper).toBe('aurora');
    const { prefs } = await svc.updatePrefs(user, { layout: 'comfortable', wallpaper: 'ocean', theme: 'light' });
    expect(prefs.layout).toBe('cozy'); // 前端 comfortable 落库现网口径 cozy
    expect(prefs.wallpaper).toBe('ocean');
    expect((await svc.getPrefs(other)).prefs.wallpaper).toBe('aurora'); // 隔离
    await expect(svc.updatePrefs(user, { wallpaper: 'nope' })).rejects.toThrow('不合法');
    await expect(svc.updatePrefs(user, { hack: 1 })).rejects.toThrow('未知 prefs 字段');
    await expect(svc.updatePrefs(user, { weatherLat: 999 })).rejects.toThrow('不合法');
    // 分组折叠偏好：去重保存、按人隔离、非法拒绝
    expect((await svc.updatePrefs(user, { collapsedGroupIds: [3, 3, 7] })).prefs.collapsedGroupIds).toEqual([3, 7]);
    expect((await svc.getPrefs(user)).prefs.collapsedGroupIds).toEqual([3, 7]);
    expect((await svc.getPrefs(other)).prefs.collapsedGroupIds).toEqual([]);
    await expect(svc.updatePrefs(user, { collapsedGroupIds: [0] })).rejects.toThrow('不合法');
    await expect(svc.updatePrefs(user, { collapsedGroupIds: '3' })).rejects.toThrow('不合法');
  });

  it('pins 置顶/排序/取消，别人私有 item 404', async () => {
    const svc = personal();
    await svc.addPin(user, 10);
    await svc.addPin(user, 11);
    expect((await svc.listPins(user)).pins.map((p) => p.itemId)).toEqual([10, 11]);
    await svc.replacePins(user, [11, 10]);
    expect((await svc.listPins(user)).pins.map((p) => p.itemId)).toEqual([11, 10]);
    await expect(svc.addPin(user, 12)).rejects.toThrow('不存在'); // 别人私有
    await expect(svc.replacePins(user, [10, 999])).rejects.toThrow('不存在');
    expect((await svc.listPins(other)).pins).toEqual([]); // 隔离
    await svc.removePin(user, 11);
    expect((await svc.listPins(user)).pins.map((p) => p.itemId)).toEqual([10]);
  });

  it('clicks 计数并同步 recent，recent 可删可清', async () => {
    const svc = personal();
    await svc.recordClick(user, 10);
    const r = await svc.recordClick(user, 10);
    expect(r.clicks).toBe(2);
    expect((await svc.listClicks(user)).clicks).toEqual([{ itemId: 10, clicks: 2 }]);
    expect((await svc.listRecent(user)).recent.map((x) => x.itemId)).toEqual([10]);
    await svc.touchRecent(user, 11);
    expect((await svc.listRecent(user)).recent[0].itemId).toBe(11);
    await svc.removeRecent(user, 11);
    expect((await svc.listRecent(user)).recent.map((x) => x.itemId)).toEqual([10]);
    await svc.clearRecent(user);
    expect((await svc.listRecent(user)).recent).toEqual([]);
    await expect(svc.recordClick(user, 12)).rejects.toThrow('不存在');
  });

  it('site_meta 读/写/删与 key 校验', async () => {
    const svc = personal();
    await svc.setMeta('title', '极客导航');
    expect((await svc.getMeta()).meta.title).toBe('极客导航');
    await svc.setMeta('title', '新标题');
    expect((await svc.getMetaKey('title')).value).toBe('新标题');
    await expect(svc.setMeta('bad key!', 'x')).rejects.toThrow('不合法');
    await svc.deleteMeta('title');
    await expect(svc.getMetaKey('title')).rejects.toThrow('不存在');
  });

  it('wallpaper 上传切 prefs custom、取回、删除恢复 aurora；坏格式拒绝', async () => {
    const svc = personal();
    const up = await svc.uploadWallpaper(user, { buffer: PNG_1PX, mimetype: 'image/png' });
    expect(up.wallpaperUrl).toMatch(/^\/uploads\/wallpapers\/2-\d+-[0-9a-f]+\.png$/);
    expect((await svc.getPrefs(user)).prefs.wallpaper).toBe('custom');
    const got = await svc.getWallpaper(user.id);
    expect(got.mime).toBe('image/png');
    expect(got.data.equals(PNG_1PX)).toBe(true);
    await expect(svc.uploadWallpaper(user, { buffer: Buffer.from('not-an-image!!') }))
      .rejects.toThrow('只支持');
    await svc.removeWallpaper(user);
    expect((await svc.getPrefs(user)).prefs.wallpaper).toBe('aurora');
    await expect(svc.getWallpaper(user.id)).rejects.toThrow('未上传壁纸');
  });
});

describe('phase6 username 登录 + scrypt 双验升级', () => {
  it('无邮箱 username 注册并登录；邮箱/用户名至少一个；用户名冲突', async () => {
    const users = fakeRepo();
    const auth = new AuthService(users as any, fakeRedis() as any, fakeCfg());
    const r = await auth.register({ username: 'alice', password: 'password1', confirmPassword: 'password1' }, null, '1.1.1.1');
    expect(r.user.username).toBe('alice');
    expect(r.user.email).toBeNull();
    expect(r.user.role).toBe('admin'); // 首用户
    const ok = await auth.login({ account: 'alice', password: 'password1' }, '1.1.1.1');
    expect(ok.token).toHaveLength(64);
    expect(users.rows[0].lastLoginAt).toBeInstanceOf(Date);
    await expect(auth.register({ password: 'password1', confirmPassword: 'password1' } as any, null, '1.1.1.1'))
      .rejects.toThrow('至少填一个');
    await expect(auth.register({ username: 'alice', password: 'password1', confirmPassword: 'password1' }, null, '1.1.1.1'))
      .rejects.toThrow('已被占用');
  });

  it('scrypt 旧哈希登录成功自动升级 bcrypt，错密码不升级', async () => {
    const salt = '00112233445566778899aabbccddeeff';
    const hash = scryptSync('legacy-pass-1', salt, 64).toString('hex');
    const row = { id: 7, username: 'legacy', email: null, nickname: 'legacy', role: 'user',
      passwordHash: packScrypt(salt, hash), passwordAlgo: 'scrypt' };
    const users = fakeRepo([row]);
    const auth = new AuthService(users as any, fakeRedis() as any, fakeCfg());
    await expect(auth.login({ account: 'legacy', password: 'wrong-pass' }, '1.1.1.1'))
      .rejects.toThrow('账号或密码错误');
    expect(row.passwordAlgo).toBe('scrypt'); // 失败不改
    const ok = await auth.login({ account: 'legacy', password: 'legacy-pass-1' }, '1.1.1.1');
    expect(ok.user.username).toBe('legacy');
    expect(row.passwordAlgo).toBe('bcrypt'); // 自动升级
    expect(row.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(await verifyPassword('legacy-pass-1', row as any)).toBe(true);
    // 升级后再次登录走 bcrypt
    await auth.login({ account: 'legacy', password: 'legacy-pass-1' }, '1.1.1.1');
  });
});

describe('phase6 servers 混合型 + enable 门控', () => {
  const hybrid = { id: 1, connType: 'ssh', host: '192.0.2.40', port: 2222, sshUser: 'u',
    dockerHost: '192.0.2.40', dockerPort: 2376,
    dockerTlsCaEnc: 'v1:x', dockerTlsCertEnc: 'v1:x', dockerTlsKeyEnc: 'v1:x' } as any;
  it('混合型走 Docker TCP，端点解析兼容 tcp:// 旧写法', () => {
    expect(usesDockerTcp(hybrid)).toBe(true);
    expect(dockerTcpEndpoint(hybrid)).toEqual({ host: '192.0.2.40', port: 2376 });
    expect(dockerTcpEndpoint({ ...hybrid, dockerHost: 'tcp://10.0.0.9:2377' }))
      .toEqual({ host: '10.0.0.9', port: 2377 });
    expect(usesDockerTcp({ ...hybrid, dockerHost: null })).toBe(false); // 纯 ssh 走 socket 转发
    expect(dockerTcpEndpoint({ connType: 'docker_tcp_tls', host: 'h', port: 2376 } as any))
      .toEqual({ host: 'h', port: 2376 });
  });
  it('enable_docker=0 服务端拒绝（mock 也不例外）；开启时 mock 传输可用', () => {
    const cfg = fakeCfg({ OPS_DOCKER_MOCK: 'true' });
    expect(() => createDockerTransport({ ...hybrid, enableDocker: false }, cfg))
      .toThrow('已关闭 Docker');
    expect(() => createDockerTransport({ ...hybrid, enableDocker: 0 }, cfg)).toThrow('已关闭 Docker');
    expect(createDockerTransport({ ...hybrid, enableDocker: true }, cfg).kind).toBe('mock');
    expect(createDockerTransport(hybrid, cfg).kind).toBe('mock'); // 未设置默认开
  });
});

describe('phase6 SEED_MODE 种子策略', () => {
  it('off/staging/prod 解析与 DB_NAME 推断', () => {
    expect(resolveSeedMode(fakeCfg({ SEED_MODE: 'off' }))).toBe('off');
    expect(resolveSeedMode(fakeCfg({ DB_NAME: 'geeknav_staging' }))).toBe('staging');
    expect(resolveSeedMode(fakeCfg({ DB_NAME: 'geeknav' }))).toBe('prod');
  });
  it('SEED_MODE=off 不种；seededCommonSites=1 不重种；空库种一次并标记', async () => {
    const groups = fakeRepo(); const items = fakeRepo(); const meta = fakeRepo();
    const folders = fakeRepo(); const folderItems = fakeRepo();
    const off = new SeedService(groups as any, items as any, meta as any, fakeCfg({ SEED_MODE: 'off' }));
    await off.onApplicationBootstrap();
    expect(groups.rows.length).toBe(0);
    const on = new SeedService(groups as any, items as any, meta as any, fakeCfg({ SEED_MODE: 'staging' }), folders as any, folderItems as any);
    await on.onApplicationBootstrap();
    expect(groups.rows.length).toBe(1);
    expect(groups.rows[0].icon).toBeFalsy(); // 默认分组图标不外链，前端显示 lucide
    expect(folders.rows.length).toBe(16); // 常用网站 16 文件夹
    expect(items.rows.length).toBe(225); // 225 站，图标本地 /nav-icons/
    expect(items.rows.every((i: any) => i.iconUrl?.startsWith('/nav-icons/'))).toBe(true);
    expect(folderItems.rows.length).toBe(225);
    expect(meta.rows.find((m: any) => m.key === 'seededCommonSites')?.value).toBe('1');
    await on.onApplicationBootstrap();
    expect(groups.rows.length).toBe(1); // 不重种
    // 迁移库：分组被删但标记在 -> 永不复活
    groups.rows.length = 0; items.rows.length = 0; folders.rows.length = 0; folderItems.rows.length = 0;
    await on.onApplicationBootstrap();
    expect(groups.rows.length).toBe(0);
  });
});

describe('phase6 migration', () => {
  function fakeRunner(existing = false) {
    const sql: string[] = [];
    return { sql, query: async (q: string) => {
      if (q.includes('information_schema.COLUMNS'))
        return existing ? [{ nullable: 'YES', len: 2000 }] : [];
      if (q.includes('information_schema.STATISTICS')) return [{ c: existing ? 1 : 0 }];
      sql.push(q); return [{ c: 0 }];
    } };
  }
  it('up 建六表 + users/servers/skills 补列，5.7 兼容', async () => {
    const r = fakeRunner();
    await new Phase61735400000000().up(r as any);
    const all = r.sql.join('\n');
    for (const t of ['user_prefs', 'user_pins', 'user_recent', 'user_clicks', 'site_meta', 'user_wallpapers'])
      expect(all).toContain(`CREATE TABLE IF NOT EXISTS ${t}`);
    expect(all).toContain('ADD COLUMN username VARCHAR(64)');
    expect(all).toContain('uq_users_username (username)');
    expect(all).toContain('password_algo VARCHAR(16)');
    expect(all).toContain('docker_host VARCHAR(255)');
    expect(all).toContain('enable_docker TINYINT(1)');
    expect(all).toContain('enable_monitor TINYINT(1)');
    expect(all).toContain('ADD COLUMN name VARCHAR(100)');
    expect(all).not.toMatch(/JSON_TABLE|\bJSON\b|CHECK\s*\(|OVER\s*\(|ROW_NUMBER/i);
    expect(all.match(/ENGINE=InnoDB DEFAULT CHARSET=utf8mb4/g)).toHaveLength(6);
    expect(all).toContain('MEDIUMBLOB');
  });
  it('幂等：列/索引已存在且 email 已可空时跳过 ALTER；down 删六表', async () => {
    const r = fakeRunner(true);
    await new Phase61735400000000().up(r as any);
    expect(r.sql.join('\n')).not.toContain('ALTER TABLE');
    const down = fakeRunner(true);
    await new Phase61735400000000().down(down as any);
    const all = down.sql.join('\n');
    for (const t of ['user_wallpapers', 'site_meta', 'user_clicks', 'user_recent', 'user_pins', 'user_prefs'])
      expect(all).toContain(`DROP TABLE IF EXISTS ${t}`);
  });
});
