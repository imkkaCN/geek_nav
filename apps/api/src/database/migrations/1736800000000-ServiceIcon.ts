import { MigrationInterface, QueryRunner } from 'typeorm';

/** 服务监控图标（2026-12-25）：service_monitors.icon_url，幂等加列。 */
export class ServiceIcon1736800000000 implements MigrationInterface {
  name = 'ServiceIcon1736800000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_monitors' AND COLUMN_NAME = 'icon_url'`);
    if (Number(rows[0]?.c ?? 0) === 0)
      await q.query(`ALTER TABLE service_monitors ADD COLUMN icon_url VARCHAR(1024) NULL COMMENT '图标URL(空=自动favicon)' AFTER name`);
  }
  async down(): Promise<void> { /* 保留列 */ }
}
