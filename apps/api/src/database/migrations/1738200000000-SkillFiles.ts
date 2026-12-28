import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Skill 整包源码（2026-12-28）：skill_files 表（scripts/references/assets 等文本源码，
 * 二进制只记录不存内容）+ skills.import_package_hash 整包哈希列。
 * 幂等：查表/列存在再建。SQLite 不跑迁移（实体 synchronize）。MySQL 5.7 兼容。
 */
export class SkillFiles1738200000000 implements MigrationInterface {
  name = 'SkillFiles1738200000000';

  private async hasTable(q: QueryRunner, table: string): Promise<boolean> {
    const r = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`, [table]);
    return Number(r[0]?.c ?? 0) > 0;
  }
  private async hasColumn(q: QueryRunner, table: string, column: string): Promise<boolean> {
    const r = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    return Number(r[0]?.c ?? 0) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    if (!(await this.hasColumn(q, 'skills', 'import_package_hash')))
      await q.query(`ALTER TABLE skills ADD COLUMN import_package_hash VARCHAR(64) NULL COMMENT '导入时整包哈希(SHA-256)'`);
    if (!(await this.hasTable(q, 'skill_files'))) {
      await q.query(
        `CREATE TABLE skill_files (
           id INT NOT NULL AUTO_INCREMENT COMMENT '主键',
           skill_id INT NOT NULL COMMENT '所属Skill ID',
           path VARCHAR(512) NOT NULL COMMENT '相对路径(如scripts/run.py)',
           path_hash VARCHAR(64) NOT NULL COMMENT '路径SHA-256(唯一索引用)',
           content MEDIUMTEXT NULL COMMENT '文本内容(二进制为空)',
           size INT NOT NULL DEFAULT 0 COMMENT '文件大小(字节)',
           hash VARCHAR(80) NOT NULL COMMENT '内容哈希(SHA-256,大二进制为git:前缀)',
           is_binary TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否二进制(1是/0否)',
           created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
           updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间',
           PRIMARY KEY (id),
           INDEX IDX_skill_files_skill (skill_id),
           UNIQUE INDEX UQ_skill_files_skill_path (skill_id, path_hash),
           CONSTRAINT FK_skill_files_skill FOREIGN KEY (skill_id)
             REFERENCES skills (id) ON DELETE CASCADE ON UPDATE CASCADE
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Skill整包文件'`);
    }
  }

  async down(): Promise<void> {
    // 不删表：整包源码是用户收藏数据，降级删表会丢。保留空表无副作用。
  }
}
