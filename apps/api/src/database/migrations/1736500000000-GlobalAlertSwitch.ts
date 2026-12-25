import { MigrationInterface, QueryRunner } from 'typeorm';

/** 全局告警开关（2026-12-25）：服务器/服务全局告警可分别关闭，单项绑定不受影响。幂等加列。 */
export class GlobalAlertSwitch1736500000000 implements MigrationInterface {
  name = 'GlobalAlertSwitch1736500000000';
  async up(q: QueryRunner): Promise<void> {
    for (const [col, comment] of [
      ['server_global_enabled', '服务器全局告警开关(1开/0关,关不影响单项绑定)'],
      ['service_global_enabled', '服务全局告警开关(1开/0关,关不影响单项绑定)'],
    ] as const) {
      const rows = await q.query(
        `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'alert_configs' AND COLUMN_NAME = ?`, [col]);
      if (Number(rows[0]?.c ?? 0) === 0)
        await q.query(`ALTER TABLE alert_configs ADD COLUMN ${col} TINYINT(1) NOT NULL DEFAULT 1 COMMENT '${comment}'`);
    }
  }
  async down(): Promise<void> { /* 保留列，避免回滚丢配置 */ }
}
