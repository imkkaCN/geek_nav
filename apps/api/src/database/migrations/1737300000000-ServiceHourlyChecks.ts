import { MigrationInterface, QueryRunner } from 'typeorm';

/** 服务监控每小时聚合（2026-12-26）：service_monitors.hourly_checks，幂等加列。 */
export class ServiceHourlyChecks1737300000000 implements MigrationInterface {
  name = 'ServiceHourlyChecks1737300000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_monitors' AND COLUMN_NAME = 'hourly_checks'`);
    if (Number(rows[0]?.c ?? 0) === 0)
      await q.query(`ALTER TABLE service_monitors ADD COLUMN hourly_checks TEXT NULL COMMENT '每小时检查聚合JSON([{hour,up,down,latencySum,latencyCount}],状态页信号条)' AFTER ssl_expires_at`);
  }
  async down(): Promise<void> { /* 保留列 */ }
}
