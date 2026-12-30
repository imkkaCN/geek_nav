import { MigrationInterface, QueryRunner } from 'typeorm';

/** 待办到期提醒（2026-12-30）：todos 加提醒提前量 + 已发送标记两列，幂等加列。 */
export class TodoReminder1738700000000 implements MigrationInterface {
  name = 'TodoReminder1738700000000';
  async up(q: QueryRunner): Promise<void> {
    const cols: Array<[string, string]> = [
      ['remind_before_min', `ALTER TABLE todos ADD COLUMN remind_before_min INT NULL COMMENT '到期提醒提前分钟数(空不提醒/0到期时)'`],
      ['reminded_at', `ALTER TABLE todos ADD COLUMN reminded_at DATETIME(6) NULL COMMENT '到期提醒已发送时间'`],
    ];
    for (const [col, ddl] of cols) {
      const rows = await q.query(
        `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'todos' AND COLUMN_NAME = ?`, [col]);
      if (Number(rows[0]?.c ?? 0) === 0) await q.query(ddl);
    }
  }
  async down(): Promise<void> { /* 保留列 */ }
}
