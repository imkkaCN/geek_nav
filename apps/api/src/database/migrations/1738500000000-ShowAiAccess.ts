import { MigrationInterface, QueryRunner } from 'typeorm';

/** AI 接入入口可隐藏（模式预设，2026-12-30）：user_prefs 一列，幂等加列。 */
export class ShowAiAccess1738500000000 implements MigrationInterface {
  name = 'ShowAiAccess1738500000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_prefs' AND COLUMN_NAME = 'show_ai_access'`);
    if (Number(rows[0]?.c ?? 0) === 0)
      await q.query(`ALTER TABLE user_prefs ADD COLUMN show_ai_access TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否显示AI接入入口(1是/0否)'`);
  }
  async down(): Promise<void> { /* 保留列 */ }
}
