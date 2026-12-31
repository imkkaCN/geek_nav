import { MigrationInterface, QueryRunner } from 'typeorm';

/** 功能引导已看标记同步账号（2026-12-31）：user_prefs 一列，幂等加列，默认未看。
 *  SQLite 走实体 synchronize 补列，本迁移仅 MySQL。 */
export class TourSeen1738900000000 implements MigrationInterface {
  name = 'TourSeen1738900000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_prefs' AND COLUMN_NAME = 'tour_seen'`);
    if (Number(rows[0]?.c ?? 0) === 0)
      await q.query(`ALTER TABLE user_prefs ADD COLUMN tour_seen TINYINT(1) NOT NULL DEFAULT 0 COMMENT '功能引导已看(1是/0否)'`);
  }
  async down(): Promise<void> { /* 保留列 */ }
}
