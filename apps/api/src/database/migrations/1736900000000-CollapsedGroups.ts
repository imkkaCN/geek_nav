import { MigrationInterface, QueryRunner } from 'typeorm';

/** 导航分组折叠（2026-12-25）：user_prefs.collapsed_group_ids，幂等加列。 */
export class CollapsedGroups1736900000000 implements MigrationInterface {
  name = 'CollapsedGroups1736900000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_prefs' AND COLUMN_NAME = 'collapsed_group_ids'`);
    if (Number(rows[0]?.c ?? 0) === 0)
      await q.query(`ALTER TABLE user_prefs ADD COLUMN collapsed_group_ids TEXT NULL COMMENT '折叠的导航分组ID(逗号分隔)' AFTER search_engine`);
  }
  async down(): Promise<void> { /* 保留列 */ }
}
