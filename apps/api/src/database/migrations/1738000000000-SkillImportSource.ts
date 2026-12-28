import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Skill 开源导入来源（2026-12-28）：license_url / import_hash / import_commit 三列。
 * 幂等：查列存在再加。SQLite 不跑迁移（实体 synchronize）。
 */
export class SkillImportSource1738000000000 implements MigrationInterface {
  name = 'SkillImportSource1738000000000';

  private async hasColumn(q: QueryRunner, table: string, column: string): Promise<boolean> {
    const r = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    return Number(r[0]?.c ?? 0) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    const cols: Array<[string, string]> = [
      ['license_url', "VARCHAR(2048) NULL COMMENT '许可证链接(开源导入时记录)'"],
      ['import_hash', "VARCHAR(64) NULL COMMENT '导入时内容哈希(SHA-256)'"],
      ['import_commit', "VARCHAR(40) NULL COMMENT '导入时上游commit(GitHub)'"],
    ];
    for (const [col, def] of cols) {
      if (!(await this.hasColumn(q, 'skills', col)))
        await q.query(`ALTER TABLE skills ADD COLUMN ${col} ${def}`);
    }
  }

  async down(): Promise<void> {
    // 不删列：来源/哈希是更新检查依据，降级删列会丢导入溯源。保留空列无副作用。
  }
}
