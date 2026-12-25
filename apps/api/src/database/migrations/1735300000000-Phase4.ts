import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 第四阶段：items.lan_url（内网地址，卡片内外网选址 + 状态点探测目标）。
 * 幂等：information_schema 检查后再 ALTER，兼容 DB_SYNCHRONIZE 建表环境。
 * MySQL 5.7 兼容：VARCHAR(2048) 可空，不进索引。
 */
export class Phase41735300000000 implements MigrationInterface {
  name = 'Phase41735300000000';

  private async columnExists(q: QueryRunner, table: string, column: string): Promise<boolean> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    return Number(rows[0].c) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    if (!(await this.columnExists(q, 'items', 'lan_url')))
      await q.query(`ALTER TABLE items ADD COLUMN lan_url VARCHAR(2048) NULL AFTER url`);
  }

  async down(q: QueryRunner): Promise<void> {
    if (await this.columnExists(q, 'items', 'lan_url'))
      await q.query(`ALTER TABLE items DROP COLUMN lan_url`);
  }
}
