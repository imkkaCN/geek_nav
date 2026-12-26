import { MigrationInterface, QueryRunner } from 'typeorm';

/** 服务监控公开开关（2026-12-26）：service_monitors.is_public，默认私有，幂等加列。 */
export class ServicePublic1737200000000 implements MigrationInterface {
  name = 'ServicePublic1737200000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_monitors' AND COLUMN_NAME = 'is_public'`);
    if (Number(rows[0]?.c ?? 0) === 0)
      await q.query(`ALTER TABLE service_monitors ADD COLUMN is_public TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否公开到状态页(1公开/0私有,默认私有)' AFTER enabled`);
  }
  async down(): Promise<void> { /* 保留列 */ }
}
