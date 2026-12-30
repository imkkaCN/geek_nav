import { MigrationInterface, QueryRunner } from 'typeorm';

/** 搜索可隐藏 + 菜单栏自动隐藏（2026-12-30）：user_prefs 两列，幂等加列。 */
export class HideSearchMenu1738400000000 implements MigrationInterface {
  name = 'HideSearchMenu1738400000000';
  async up(q: QueryRunner): Promise<void> {
    for (const [col, ddl] of [
      ['show_search', `ALTER TABLE user_prefs ADD COLUMN show_search TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否显示首页搜索(1是/0否)'`],
      ['auto_hide_header', `ALTER TABLE user_prefs ADD COLUMN auto_hide_header TINYINT(1) NOT NULL DEFAULT 0 COMMENT '菜单栏自动隐藏(1是/0否)'`],
    ] as const) {
      const rows = await q.query(
        `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_prefs' AND COLUMN_NAME = ?`, [col]);
      if (Number(rows[0]?.c ?? 0) === 0) await q.query(ddl);
    }
  }
  async down(): Promise<void> { /* 保留列 */ }
}
