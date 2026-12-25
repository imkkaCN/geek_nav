import { MigrationInterface, QueryRunner } from 'typeorm';

/** 服务监控信号灯（2026-12-25）：最近 30 次检查记录，幂等加列。 */
export class ServiceRecentChecks1736600000000 implements MigrationInterface {
  name = 'ServiceRecentChecks1736600000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_monitors' AND COLUMN_NAME = 'recent_checks'`);
    if (Number(rows[0]?.c ?? 0) === 0)
      await q.query(`ALTER TABLE service_monitors ADD COLUMN recent_checks TEXT NULL COMMENT '最近30次检查JSON([{ts,status,latencyMs}],信号灯圆点)'`);
  }
  async down(): Promise<void> { /* 保留列 */ }
}
