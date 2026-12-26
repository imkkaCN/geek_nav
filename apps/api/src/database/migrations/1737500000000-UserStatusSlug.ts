import { MigrationInterface, QueryRunner } from 'typeorm';

/** 个人状态页 slug（2026-12-26）：users.status_slug 唯一，存量按用户名回填（不合法/保留形用 u<id>）。 */
export class UserStatusSlug1737500000000 implements MigrationInterface {
  name = 'UserStatusSlug1737500000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'status_slug'`);
    if (Number(rows[0]?.c ?? 0) === 0) {
      await q.query(`ALTER TABLE users ADD COLUMN status_slug VARCHAR(64) NULL COMMENT '个人状态页slug(唯一,可空)' AFTER nickname`);
      await q.query(`CREATE UNIQUE INDEX IDX_users_status_slug ON users (status_slug)`);
    }
    await q.query(
      `UPDATE users SET status_slug = CASE
         WHEN username REGEXP '^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$'
          AND LOWER(username) NOT REGEXP '^u[0-9]+$'
          AND LOWER(username) NOT IN ('badge','api','admin','login','register','profile','status')
         THEN LOWER(username) ELSE CONCAT('u', id) END
       WHERE status_slug IS NULL`);
  }
  async down(): Promise<void> { /* 保留列 */ }
}
