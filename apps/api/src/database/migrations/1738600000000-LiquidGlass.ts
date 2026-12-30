import { MigrationInterface, QueryRunner } from 'typeorm';

/** 液态玻璃开关（2026-12-30）：user_prefs 一列，幂等加列，默认开。 */
export class LiquidGlass1738600000000 implements MigrationInterface {
  name = 'LiquidGlass1738600000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_prefs' AND COLUMN_NAME = 'liquid_glass'`);
    if (Number(rows[0]?.c ?? 0) === 0)
      await q.query(`ALTER TABLE user_prefs ADD COLUMN liquid_glass TINYINT(1) NOT NULL DEFAULT 1 COMMENT '液态玻璃效果(1开/0关)'`);
  }
  async down(): Promise<void> { /* 保留列 */ }
}
