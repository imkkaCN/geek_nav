import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 监控告警分流（2026-12-24）：服务器监控与服务监控告警通知分别配置。
 * - notify_channels.scope：server / service / both，存量渠道默认 both（两边都收）。
 * - alert_configs.service_down_alert：服务 down 告警开关，默认开。
 * - alert_configs.ssl_expiry_days：SSL 证书提前告警天数，默认 7，0=关。
 * 幂等：information_schema 检查后 ALTER（MySQL 5.7 无 ADD COLUMN IF NOT EXISTS），
 * 兼容 DB_SYNCHRONIZE 已建列环境；down 只删本迁移三列。
 */
export class MonitorAlertScopes1735800000000 implements MigrationInterface {
  name = 'MonitorAlertScopes1735800000000';

  private static COLUMNS: Array<[string, string, string]> = [
    ['notify_channels', 'scope', `VARCHAR(16) NOT NULL DEFAULT 'both'`],
    ['alert_configs', 'service_down_alert', 'TINYINT(1) NOT NULL DEFAULT 1'],
    ['alert_configs', 'ssl_expiry_days', 'INT NOT NULL DEFAULT 7'],
  ];

  private async hasColumn(q: QueryRunner, table: string, column: string): Promise<boolean> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    return Number(rows[0]?.c ?? 0) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    for (const [table, column, def] of MonitorAlertScopes1735800000000.COLUMNS)
      if (!(await this.hasColumn(q, table, column)))
        await q.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const [table, column] of [...MonitorAlertScopes1735800000000.COLUMNS].reverse())
      if (await this.hasColumn(q, table, column))
        await q.query(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }
}
