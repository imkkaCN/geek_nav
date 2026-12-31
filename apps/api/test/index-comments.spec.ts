/**
 * 索引优化 + 中文注释迁移（1736000000000）守卫：
 * - up：31 表各一条 ALTER、323 个 MODIFY COLUMN、7 个 ADD INDEX、表/列注释齐全；
 * - 幂等：STATISTICS 已有同名/等价索引时不重复 ADD，同名列序漂移抛错；
 * - down：删 7 索引 + 清注释（保留策略三表注释不清）；
 * - 与实体元数据逐列对账：表注释/列注释/类型/长度/可空/默认/自增/时间戳默认
 *   全部一致，防 MODIFY 写错定义把列改坏（本地无 MySQL 时的静态验证）。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../src/entities';
import {
  COLUMN_DEFS, IndexAndComments1736000000000, NEW_INDEXES, TABLE_COMMENTS,
} from '../src/database/migrations/1736000000000-IndexAndComments';

const RETENTION = ['monitor_metrics_5m', 'monitor_metrics_1h', 'monitor_retention_configs'];

function fakeRunner(indexRows: (table: string) => Array<{ name: string; col: string }>) {
  const sql: string[] = [];
  return {
    sql,
    query: async (q: string, params?: any[]) => {
      if (q.includes('information_schema.STATISTICS')) return indexRows(params![0]);
      sql.push(q);
      return [];
    },
  };
}
const newIndexRows = (table: string) =>
  NEW_INDEXES.filter(([t]) => t === table)
    .flatMap(([, name, cols]) => cols.map((col) => ({ name, col })));

describe('IndexAndComments migration', () => {
  it('覆盖面：31 表 / 323 字段 / 7 新索引，注释全中文', () => {
    expect(Object.keys(TABLE_COMMENTS)).toHaveLength(31);
    const cols = Object.values(COLUMN_DEFS).flat();
    expect(cols).toHaveLength(323);
    expect(NEW_INDEXES).toHaveLength(7);
    expect(new Set(NEW_INDEXES.map(([, n]) => n)).size).toBe(7);
    for (const c of Object.values(TABLE_COMMENTS)) expect(c).toMatch(/[\u4e00-\u9fff]/);
    for (const [, , comment] of cols) expect(comment).toMatch(/[\u4e00-\u9fff]/);
    // 索引列必须真实存在；字符串索引列 ≤191（utf8mb4 / 5.7 安全线）
    for (const [table, , indexCols] of NEW_INDEXES)
      for (const col of indexCols) {
        const def = COLUMN_DEFS[table].find(([c]) => c === col);
        expect(def).toBeDefined();
        const len = def![1].match(/^VARCHAR\((\d+)\)/);
        if (len) expect(Number(len[1])).toBeLessThanOrEqual(191);
      }
  });

  it('up：每表一条 ALTER 合并 ADD INDEX + 全部 MODIFY COLUMN + 表注释', async () => {
    const runner = fakeRunner(() => []);
    await new IndexAndComments1736000000000().up(runner as any);
    expect(runner.sql).toHaveLength(31);
    const all = runner.sql.join('\n');
    expect(all.match(/MODIFY COLUMN/g)).toHaveLength(323);
    expect(all.match(/ADD INDEX/g)).toHaveLength(7);
    for (const [table, name, cols] of NEW_INDEXES)
      expect(all).toContain(
        `ADD INDEX \`${name}\` (${cols.map((c) => `\`${c}\``).join(', ')})`);
    for (const [table, comment] of Object.entries(TABLE_COMMENTS)) {
      const stmt = runner.sql.find((s) => s.startsWith(`ALTER TABLE \`${table}\``))!;
      expect(stmt).toBeDefined();
      expect(stmt).toContain(`COMMENT='${comment}'`);
      expect(stmt.match(/MODIFY COLUMN/g)).toHaveLength(COLUMN_DEFS[table].length);
    }
    // 关键列定义原样保留（类型/可空/默认/自增/时间戳）
    expect(all).toContain("MODIFY COLUMN `id` INT NOT NULL AUTO_INCREMENT COMMENT '主键'");
    expect(all).toContain("MODIFY COLUMN `email` VARCHAR(191) NULL COMMENT '邮箱(唯一,可空)'");
    expect(all).toContain("MODIFY COLUMN `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间'");
    expect(all).toContain("MODIFY COLUMN `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间'");
    expect(all).toContain("MODIFY COLUMN `agent_token_hash` VARCHAR(64) NULL");
    expect(all).not.toMatch(/JSON_TABLE|OVER\s*\(|WITH\s+RECURSIVE|ROW_NUMBER|CHECK\s*\(/i);
  });

  it('幂等：已有同名/等价索引（STATISTICS）时不重复 ADD，注释仍补', async () => {
    const runner = fakeRunner(newIndexRows);
    await new IndexAndComments1736000000000().up(runner as any);
    const all = runner.sql.join('\n');
    expect(all).not.toContain('ADD INDEX');
    expect(all.match(/MODIFY COLUMN/g)).toHaveLength(323);
  });

  it('同名索引列序漂移时抛错停止，不静默跳过', async () => {
    const runner = fakeRunner((table) =>
      table === 'servers' ? [{ name: 'idx_servers_owner_sort', col: 'owner_id' }] : []);
    await expect(new IndexAndComments1736000000000().up(runner as any))
      .rejects.toThrow(/idx_servers_owner_sort.*不一致/);
  });

  it('down：删 7 索引 + 清注释，保留策略三表注释保留', async () => {
    const runner = fakeRunner(newIndexRows);
    await new IndexAndComments1736000000000().down(runner as any);
    const all = runner.sql.join('\n');
    expect(all.match(/DROP INDEX/g)).toHaveLength(7);
    for (const [, name] of NEW_INDEXES) expect(all).toContain(`DROP INDEX \`${name}\``);
    const retentionCols = RETENTION.reduce((n, t) => n + COLUMN_DEFS[t].length, 0);
    expect(all.match(/MODIFY COLUMN/g)).toHaveLength(323 - retentionCols);
    expect(all.match(/COMMENT ''/g)).toHaveLength(323 - retentionCols); // 列注释清空
    expect(all.match(/COMMENT=''/g)).toHaveLength(28); // 表注释清空
    for (const t of RETENTION)
      expect(runner.sql.some((s) => s.startsWith(`ALTER TABLE \`${t}\``))).toBe(false);
  });

  it('注册顺序：app.module 与 data-source 均接在 MonitorRetention 之后', () => {
    for (const f of ['../src/app.module.ts', '../src/database/data-source.ts']) {
      const src = readFileSync(join(__dirname, f), 'utf8');
      expect(src).toContain('1736000000000-IndexAndComments');
      expect(src.indexOf('MonitorRetention1735900000000]')).toBe(-1);
      // 后续迁移接在本迁移之后，顺序不变（…AlertBindings → AgentDockerByCapability）
      expect(src.indexOf('MonitorRetention1735900000000, IndexAndComments1736000000000, AgentReverse1736100000000, AgentReverse21736200000000, AgentEnableSync1736300000000, AlertBindings1736400000000, GlobalAlertSwitch1736500000000, ServiceRecentChecks1736600000000, FolderDescription1736700000000, ServiceIcon1736800000000, CollapsedGroups1736900000000, AuthProviders1737000000000, AgentDockerByCapability1737100000000, ServicePublic1737200000000, ServiceHourlyChecks1737300000000, ServiceGroupSort1737400000000, UserStatusSlug1737500000000, FolderParent1737600000000, KnowledgeBase1737700000000, ApiTokenScopes1737800000000, SnapshotsIdempotency1737900000000, SkillImportSource1738000000000, AiAssistant1738100000000, SkillFiles1738200000000, AuthConfig1738300000000, HideSearchMenu1738400000000, ShowAiAccess1738500000000, LiquidGlass1738600000000, TodoReminder1738700000000, SslCheckDaily1738800000000, TourSeen1738900000000, SkillFileStorage1739000000000]'))
        .toBeGreaterThan(-1);
    }
  });
});

describe('迁移定义与实体元数据逐列对账', () => {
  it('31 表注释、323 列注释/类型/可空/默认与实体一致，新索引已同步到实体', async () => {
    const ds = new DataSource({
      type: 'mysql', host: '127.0.0.1', database: 'x', username: 'x', password: 'x',
      entities: ENTITIES,
    } as any);
    await (ds as any).buildMetadatas();
    expect(ds.entityMetadatas).toHaveLength(42); // +auth_config/site_secrets（1738300000000） // +skill_files（1738200000000） // +alert_bindings+passkey_credentials+note_categories/api_tokens（1737700000000）+api_snapshots/idempotency_records（1737900000000）+ai_model_configs/ai_pending_actions（1738000000000）
    // 本迁移之后的列不在 COLUMN_DEFS 里（表.列限定，避免 description/icon_url 等同名列误跳）：
    // AgentReverse 1736100000000 加 7 列 + AgentReverse2 1736200000000 加 2 列（agent-reverse.spec 对账），
    // GlobalAlertSwitch/ServiceRecentChecks/FolderDescription/ServiceIcon/CollapsedGroups/AuthProviders 各加列；
    // conn_type 注释亦被 AgentReverse 改写（含 agent 反连取值）。
    const LATER_COLUMNS = new Set([
      'servers.agent_docker_read', 'servers.agent_version', 'servers.agent_hostname', 'servers.agent_os',
      'servers.agent_arch', 'servers.agent_docker_available', 'servers.agent_connected_at',
      'servers.agent_docker_write', 'servers.agent_terminal',
      'alert_configs.server_global_enabled', 'alert_configs.service_global_enabled',
      'service_monitors.recent_checks', 'service_monitors.icon_url', 'service_monitors.is_public', 'service_monitors.hourly_checks', 'service_monitors.group_name', 'service_monitors.sort_order',
      'folders.description', 'folders.parent_id', 'user_prefs.collapsed_group_ids', 'user_prefs.show_search', 'user_prefs.auto_hide_header', 'user_prefs.show_ai_access', 'user_prefs.liquid_glass', 'users.github_id', 'users.status_slug',
      'notes.category_id', 'notes.tags', 'notes.last_verified_at', 'notes.source_path',
      'skills.license_url', 'skills.import_hash', 'skills.import_commit', 'skills.import_package_hash', // SkillImportSource/SkillFiles
      'todos.remind_before_min', 'todos.reminded_at', // TodoReminder 1738700000000
      'service_monitors.ssl_checked_at', 'service_monitors.ssl_checked_target', // SslCheckDaily 1738800000000
      'user_prefs.tour_seen', // TourSeen 1738900000000
    ]);
    const COMMENT_OVERRIDES: Record<string, string> = {
      'servers.conn_type': '连接类型(agent反连/ssh/docker_tcp_tls/docker_socket)',
      // AlertBindings 迁移加 email 类型后改写注释
      'notify_channels.type': '渠道类型(webhook/bark/telegram/email)',
      'notify_channels.url': '渠道地址(webhook/bark基址/telegram chat_id/email收件邮箱)',
      // KnowledgeBase 改名：备忘 -> 知识库条目
      'notes.title': '条目标题',
      'notes.content': '条目正文(Markdown)',
      'user_prefs.wallpaper': '壁纸类型(none/aurora/grid/sunset/ocean/custom/rays/waves/peaks/retro-<color>/solid-<rrggbb>)',
    };
    const LATER_TABLES = new Set(['alert_bindings', 'passkey_credentials', 'note_categories', 'api_tokens', 'api_snapshots', 'idempotency_records', 'ai_model_configs', 'ai_pending_actions', 'skill_files', 'auth_config', 'site_secrets']);
    let colCount = 0;
    for (const m of ds.entityMetadatas) {
      if (LATER_TABLES.has(m.tableName)) continue;
      expect(TABLE_COMMENTS[m.tableName]).toBe((m as any).comment);
      const defs = new Map(COLUMN_DEFS[m.tableName].map(([c, def, comment]) => [c, { def, comment }]));
      const later = m.columns.filter((c) => LATER_COLUMNS.has(`${m.tableName}.${c.databaseName}`));
      expect(defs.size).toBe(m.columns.length - later.length);
      for (const c of m.columns) {
        if (LATER_COLUMNS.has(`${m.tableName}.${c.databaseName}`)) continue;
        colCount++;
        const entry = defs.get(c.databaseName);
        expect(entry).toBeDefined();
        const { def, comment } = entry!;
        expect(c.comment).toBe(COMMENT_OVERRIDES[`${m.tableName}.${c.databaseName}`] ?? comment);
        // 类型/长度
        const type = typeof c.type === 'function' ? 'INT'
          : c.type === 'varchar' ? `VARCHAR(${c.length})`
          : c.type === 'tinyint' ? `TINYINT(${c.width || 1})`
          : c.type === 'datetime' ? `DATETIME(${c.precision || 6})`
          : String(c.type).toUpperCase();
        // 实体 text 兼容 SQLite；MySQL 迁移列为 MEDIUMTEXT（长正文），等价放行
        const defType = type === 'TEXT' && def.startsWith('MEDIUMTEXT ') ? 'MEDIUMTEXT' : type;
        expect(def.startsWith(`${defType} `)).toBe(true);
        // 可空
        expect(/\bNOT NULL\b/.test(def)).toBe(!c.isNullable);
        // 自增
        expect(def.includes('AUTO_INCREMENT')).toBe(c.generationStrategy === 'increment');
        // 默认
        if (c.isCreateDate) {
          expect(def).toContain('DEFAULT CURRENT_TIMESTAMP(6)');
          expect(def).not.toContain('ON UPDATE');
        } else if (c.isUpdateDate) {
          expect(def).toContain('DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)');
        } else if (c.default === undefined) {
          expect(def).not.toContain('DEFAULT');
        } else {
          const expected = typeof c.default === 'string' && !/^-?\d+(\.\d+)?$/.test(c.default)
            ? `DEFAULT '${c.default}'` : `DEFAULT ${c.default}`;
          expect(def).toContain(expected);
        }
      }
      // 新索引在实体侧同名同列序
      for (const [table, name, cols] of NEW_INDEXES.filter(([t]) => t === m.tableName)) {
        const idx = m.indices.find((i) => i.name === name);
        expect(idx).toBeDefined();
        expect(idx!.columns.map((c) => c.databaseName)).toEqual(cols);
      }
    }
    expect(colCount).toBe(323);
  });
});
