/** 一键安装：默认 SQLite / MySQL 缺项报错 / 老配置兼容 / 管理员首启 / SQLite 真建表。 */
import { DataSource } from 'typeorm';
import { databaseOptions, resolveDbType } from '../src/database/database.config';
import { AdminBootstrapService } from '../src/database/admin-bootstrap.service';
import { ENTITIES } from '../src/entities';
import { fakeCfg, fakeRepo } from './fake-repo';

const env = (m: Record<string, string>) => (k: string) => m[k];

describe('database config', () => {
  it('零配置默认 SQLite', () => {
    expect(resolveDbType(env({}))).toBe('sqlite');
    const o = databaseOptions(env({ DB_PATH: '/tmp/geeknav-test.db' }), []) as any;
    expect(o.type).toBe('better-sqlite3');
    expect(o.database).toBe('/tmp/geeknav-test.db');
    expect(o.synchronize).toBe(true);
  });
  it('老部署只配 DB_HOST 不写 DB_TYPE 仍按 MySQL（生产兼容）', () => {
    expect(resolveDbType(env({ DB_HOST: '10.0.0.1' }))).toBe('mysql');
    const o = databaseOptions(env({
      DB_HOST: '10.0.0.1', DB_USER: 'u', DB_PASSWORD: 'p', DB_NAME: 'geeknav',
    }), []) as any;
    expect(o.type).toBe('mysql');
    expect(o.port).toBe(3306);
    expect(o.migrationsRun).toBe(false);
  });
  it('DB_TYPE=mysql 缺项明确报错列明缺失', () => {
    expect(() => databaseOptions(env({ DB_TYPE: 'mysql', DB_HOST: 'h' }), []))
      .toThrow(/DB_USER, DB_PASSWORD, DB_NAME/);
  });
  it('DB_TYPE 非法值报错', () => {
    expect(() => resolveDbType(env({ DB_TYPE: 'postgres' }))).toThrow(/只支持 sqlite \/ mysql/);
  });
  it('SQLite 实体真建表（全部实体类型兼容）', async () => {
    const ds = new DataSource({
      type: 'better-sqlite3', database: ':memory:', entities: ENTITIES, synchronize: true,
    } as never);
    await ds.initialize();
    const tables = await ds.query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
    expect(tables.length).toBeGreaterThanOrEqual(30);
    await ds.destroy();
  });
});

describe('admin bootstrap', () => {
  const cfg = (m: Record<string, string>) => fakeCfg(m) as any;
  it('首启创建管理员，重启不覆盖密码', async () => {
    const users = fakeRepo();
    const svc = new AdminBootstrapService(users as any,
      cfg({ ADMIN_EMAIL: 'Admin@Example.com', ADMIN_PASSWORD: 'first-pass-1' }));
    await svc.onApplicationBootstrap();
    expect(users.rows).toHaveLength(1);
    expect(users.rows[0]).toMatchObject({ email: 'admin@example.com', role: 'admin' });
    const hash = users.rows[0].passwordHash;
    expect(hash).toBeTruthy();
    const svc2 = new AdminBootstrapService(users as any,
      cfg({ ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'changed-pass-2' }));
    await svc2.onApplicationBootstrap();
    expect(users.rows).toHaveLength(1);
    expect(users.rows[0].passwordHash).toBe(hash); // 不静默覆盖
  });
  it('未配置自动生成默认管理员；邮箱格式不对 / 密码太短不阻塞启动', async () => {
    // 无 .env 直接 docker run/compose：空库首启生成 admin@example.com + 随机密码
    const users = fakeRepo();
    await new AdminBootstrapService(users as any, cfg({})).onApplicationBootstrap();
    expect(users.rows).toHaveLength(1);
    expect(users.rows[0]).toMatchObject({ email: 'admin@example.com', role: 'admin' });
    expect(users.rows[0].passwordHash).toBeTruthy();
    const hash = users.rows[0].passwordHash;
    // 重启仍未配置：不重复生成、不覆盖已生成的随机密码
    await new AdminBootstrapService(users as any, cfg({})).onApplicationBootstrap();
    expect(users.rows).toHaveLength(1);
    expect(users.rows[0].passwordHash).toBe(hash);
    // 邮箱格式不对：改用默认管理员邮箱，照常启动
    const badEmail = fakeRepo();
    await new AdminBootstrapService(badEmail as any,
      cfg({ ADMIN_EMAIL: 'not-an-email', ADMIN_PASSWORD: 'long-enough' })).onApplicationBootstrap();
    expect(badEmail.rows).toHaveLength(1);
    expect(badEmail.rows[0]).toMatchObject({ email: 'admin@example.com', role: 'admin' });
    // 密码太短：改用随机生成密码，照常建号
    const shortPass = fakeRepo();
    await new AdminBootstrapService(shortPass as any,
      cfg({ ADMIN_EMAIL: 'a@b.com', ADMIN_PASSWORD: 'short' })).onApplicationBootstrap();
    expect(shortPass.rows).toHaveLength(1);
    expect(shortPass.rows[0]).toMatchObject({ email: 'a@b.com', role: 'admin' });
    expect(shortPass.rows[0].passwordHash).toBeTruthy();
  });
});
