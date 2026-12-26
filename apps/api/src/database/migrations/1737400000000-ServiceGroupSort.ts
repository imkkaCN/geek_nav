import { MigrationInterface, QueryRunner } from 'typeorm';

/** 服务监控分组+排序（2026-12-26）：group_name / sort_order，幂等加列。 */
export class ServiceGroupSort1737400000000 implements MigrationInterface {
  name = 'ServiceGroupSort1737400000000';
  async up(q: QueryRunner): Promise<void> {
    const cols: Array<[string, string]> = [
      ['group_name', `ALTER TABLE service_monitors ADD COLUMN group_name VARCHAR(64) NULL COMMENT '状态页分组名(空=未分组)' AFTER is_public`],
      ['sort_order', `ALTER TABLE service_monitors ADD COLUMN sort_order INT NOT NULL DEFAULT 0 COMMENT '排序权重(小在前)' AFTER group_name`],
    ];
    for (const [col, sql] of cols) {
      const rows = await q.query(
        `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_monitors' AND COLUMN_NAME = ?`, [col]);
      if (Number(rows[0]?.c ?? 0) === 0) await q.query(sql);
    }
  }
  async down(): Promise<void> { /* 保留列 */ }
}
