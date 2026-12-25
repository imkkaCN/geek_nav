/**
 * 新迁移 MySQL 5.7 兼容守卫：捕获生成的 SQL 断言
 * 无窗口函数/CTE/JSON_TABLE、索引字符串列 ≤191、五张新表齐全、down 可回滚；
 * ops 控制器无写操作路由（启停/删除/终端执行本轮不注册）。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { CoreModules1735100000000 } from '../src/database/migrations/1735100000000-CoreModules';
import { OpsPhase31735200000000 } from '../src/database/migrations/1735200000000-OpsPhase3';

function fakeRunner(existing = false) {
  const sql: string[] = [];
  return {
    sql,
    query: async (q: string) => {
      if (q.includes('information_schema')) return [{ c: existing ? 1 : 0 }];
      sql.push(q);
      return [];
    },
  };
}

describe('CoreModules migration', () => {
  it('up 建五表 + bio + google_sub 唯一索引，SQL 无 8.0 专有语法', async () => {
    const runner = fakeRunner();
    await new CoreModules1735100000000().up(runner as any);
    const all = runner.sql.join('\n');
    for (const t of ['prompts', 'skills', 'notes', 'todos', 'servers'])
      expect(all).toContain(`CREATE TABLE IF NOT EXISTS ${t}`);
    expect(all).toContain('ADD COLUMN bio VARCHAR(255)');
    expect(all).toContain('uq_users_google_sub (google_sub)');
    expect(all).not.toMatch(/JSON_TABLE|OVER\s*\(|WITH\s+RECURSIVE|ROW_NUMBER/i);
    // 索引只建在短列上（visibility/owner_id/sort）；唯一索引 google_sub 为 VARCHAR(128) ≤ 191
    expect(all).toContain('KEY idx_vis_sort (visibility, sort)');
    expect(all).not.toMatch(/KEY \w+ \((title|content|host|name)\)/);
    expect(all.match(/ENGINE=InnoDB DEFAULT CHARSET=utf8mb4/g)).toHaveLength(5);
  });

  it('已同步建表（synchronize）时 up 幂等：跳过 ALTER、CREATE IF NOT EXISTS', async () => {
    const runner = fakeRunner(true);
    await new CoreModules1735100000000().up(runner as any);
    const all = runner.sql.join('\n');
    expect(all).not.toContain('ALTER TABLE users ADD');
    expect(all).toContain('CREATE TABLE IF NOT EXISTS prompts');
  });

  it('down 删五表并回滚 users 变更', async () => {
    const runner = fakeRunner(true);
    await new CoreModules1735100000000().down(runner as any);
    const all = runner.sql.join('\n');
    for (const t of ['servers', 'todos', 'notes', 'skills', 'prompts'])
      expect(all).toContain(`DROP TABLE IF EXISTS ${t}`);
    expect(all).toContain('DROP INDEX uq_users_google_sub');
    expect(all).toContain('DROP COLUMN bio');
  });

  it('ops 控制器：只读 GET + 写操作 POST/PUT compose 文件（默认禁用门控在 service，见 ops-write.spec）', () => {
    const src = readFileSync(join(__dirname, '../src/ops/ops.controller.ts'), 'utf8');
    expect(src.match(/@Get\(/g)!.length).toBeGreaterThanOrEqual(10);
    for (const route of ['docker/containers/:id/start', 'docker/containers/:id/stop',
      'docker/containers/:id/restart', 'docker/compose-stacks/:id/deploy',
      'monitor/agent/report', 'monitor/servers/:id/collect',
      'docker/compose-stacks/:id/files', 'docker/compose-validate'])
      expect(src).toContain(route);
    expect(src).not.toMatch(/@(Patch|Delete)\(/);
    // PUT 两处：compose 文件保存 + 监控保留期配置
    expect(src.match(/@Put\(/g)!.length).toBe(2);
    expect(src).toContain('monitor/retention');
  });
});


describe('OpsPhase3 migration', () => {
  it('up 建六表 + servers 两列，MySQL 5.7 兼容（无 JSON/CHECK、索引列短）', async () => {
    const runner = fakeRunner();
    await new OpsPhase31735200000000().up(runner as any);
    const all = runner.sql.join('\n');
    for (const t of ['user_features', 'user_avatars', 'monitor_metrics', 'server_status', 'compose_stacks', 'audit_logs'])
      expect(all).toContain(`CREATE TABLE IF NOT EXISTS ${t}`);
    expect(all).toContain('ADD COLUMN compose_dirs TEXT');
    expect(all).toContain('ADD COLUMN ssh_host_key VARCHAR(128)');
    expect(all).not.toMatch(/JSON_TABLE|\bJSON\b|CHECK\s*\(|OVER\s*\(|ROW_NUMBER/i);
    expect(all).toContain('UNIQUE KEY uq_user_feature (user_id, feature_key)');
    expect(all).toContain('UNIQUE KEY uq_compose_server_dir (server_id, dir_hash)');
    expect(all).toContain('KEY idx_metrics_server_ts (server_id, ts)');
    expect(all).not.toMatch(/KEY \w+ \(working_dir\)/); // 512 列不进索引
    expect(all.match(/ENGINE=InnoDB DEFAULT CHARSET=utf8mb4/g)).toHaveLength(6);
    expect(all).toContain('MEDIUMBLOB');
  });

  it('幂等：列已存在时跳过 ALTER；down 删六表并回滚列', async () => {
    const runner = fakeRunner(true);
    await new OpsPhase31735200000000().up(runner as any);
    expect(runner.sql.join('\n')).not.toContain('ALTER TABLE servers ADD');
    const down = fakeRunner(true);
    await new OpsPhase31735200000000().down(down as any);
    const all = down.sql.join('\n');
    for (const t of ['audit_logs', 'compose_stacks', 'server_status', 'monitor_metrics', 'user_avatars', 'user_features'])
      expect(all).toContain(`DROP TABLE IF EXISTS ${t}`);
    expect(all).toContain('DROP COLUMN compose_dirs');
    expect(all).toContain('DROP COLUMN ssh_host_key');
  });
});

describe('迁移注册守卫（2026-12-25 老账号登录500）', () => {
  it('migrations 目录每个文件都注册进 app.module 与 data-source', () => {
    const { readdirSync } = require('fs');
    const files = readdirSync(join(__dirname, '../src/database/migrations')).filter((f: string) => f.endsWith('.ts'));
    const app = readFileSync(join(__dirname, '../src/app.module.ts'), 'utf8');
    const ds = readFileSync(join(__dirname, '../src/database/data-source.ts'), 'utf8');
    for (const f of files) {
      const base = f.replace(/\.ts$/, '');
      expect(app).toContain(base);
      expect(ds).toContain(base);
    }
  });
});
