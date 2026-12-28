import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 知识库（2026-12-28）：备忘升级为知识库。
 * - notes 加 category_id/tags/last_verified_at/source_path（存量全 NULL，行为不变）
 * - 新建 note_categories（分类树，parent_id 自引用）与 api_tokens（只存哈希）
 * 幂等：表/列/索引/外键逐项查 information_schema 后再加，兼容 synchronize 环境。
 * SQLite 不跑迁移（实体 synchronize 建表补列）。
 */
export class KnowledgeBase1737700000000 implements MigrationInterface {
  name = 'KnowledgeBase1737700000000';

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
  private async hasIndex(q: QueryRunner, table: string, index: string): Promise<boolean> {
    const r = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`, [table, index]);
    return Number(r[0]?.c ?? 0) > 0;
  }
  private async hasFk(q: QueryRunner, table: string, constraint: string): Promise<boolean> {
    const r = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
         AND CONSTRAINT_NAME = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'`, [table, constraint]);
    return Number(r[0]?.c ?? 0) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    // 1) note_categories 分类树
    if (!(await this.hasTable(q, 'note_categories'))) {
      await q.query(
        `CREATE TABLE note_categories (
           id INT NOT NULL AUTO_INCREMENT COMMENT '主键',
           owner_id INT NOT NULL COMMENT '所有者用户ID',
           parent_id INT NULL COMMENT '父分类ID(空为根层)',
           name VARCHAR(128) NOT NULL COMMENT '分类名称',
           sort INT NOT NULL DEFAULT 0 COMMENT '排序值(升序)',
           created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
           updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间',
           PRIMARY KEY (id),
           INDEX IDX_note_categories_owner_parent (owner_id, parent_id, sort)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='知识库分类'`);
    }
    if (!(await this.hasFk(q, 'note_categories', 'FK_note_categories_owner')))
      await q.query(
        `ALTER TABLE note_categories ADD CONSTRAINT FK_note_categories_owner
         FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE`);
    if (!(await this.hasFk(q, 'note_categories', 'FK_note_categories_parent')))
      await q.query(
        `ALTER TABLE note_categories ADD CONSTRAINT FK_note_categories_parent
         FOREIGN KEY (parent_id) REFERENCES note_categories (id) ON DELETE SET NULL ON UPDATE CASCADE`);

    // 2) api_tokens
    if (!(await this.hasTable(q, 'api_tokens'))) {
      await q.query(
        `CREATE TABLE api_tokens (
           id INT NOT NULL AUTO_INCREMENT COMMENT '主键',
           owner_id INT NOT NULL COMMENT '所有者用户ID',
           name VARCHAR(128) NOT NULL COMMENT '令牌名称',
           token_hash VARCHAR(64) NOT NULL COMMENT '令牌SHA-256哈希',
           scopes VARCHAR(255) NOT NULL DEFAULT 'notes:read,notes:write' COMMENT '权限范围(逗号分隔)',
           expires_at DATETIME(6) NULL COMMENT '过期时间(空为不过期)',
           last_used_at DATETIME(6) NULL COMMENT '最后使用时间',
           revoked_at DATETIME(6) NULL COMMENT '吊销时间(非空即失效)',
           created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
           PRIMARY KEY (id),
           UNIQUE INDEX UQ_api_tokens_hash (token_hash),
           INDEX IDX_api_tokens_owner (owner_id)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='API令牌(个人内容读写)'`);
    }
    if (!(await this.hasFk(q, 'api_tokens', 'FK_api_tokens_owner')))
      await q.query(
        `ALTER TABLE api_tokens ADD CONSTRAINT FK_api_tokens_owner
         FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE`);

    // 3) notes 加列
    const cols: Array<[string, string]> = [
      ['category_id', `ALTER TABLE notes ADD COLUMN category_id INT NULL COMMENT '知识库分类ID(空为未分类)'`],
      ['tags', `ALTER TABLE notes ADD COLUMN tags VARCHAR(255) NULL COMMENT '标签(逗号分隔)'`],
      ['last_verified_at', `ALTER TABLE notes ADD COLUMN last_verified_at DATETIME(6) NULL COMMENT '最后验证时间'`],
      ['source_path', `ALTER TABLE notes ADD COLUMN source_path VARCHAR(191) NULL COMMENT '导入来源路径(owner内唯一)'`],
    ];
    for (const [col, sql] of cols)
      if (!(await this.hasColumn(q, 'notes', col))) await q.query(sql);

    if (!(await this.hasIndex(q, 'notes', 'IDX_notes_owner_category')))
      await q.query(`CREATE INDEX IDX_notes_owner_category ON notes (owner_id, category_id)`);
    if (!(await this.hasIndex(q, 'notes', 'UQ_notes_owner_source')))
      await q.query(`CREATE UNIQUE INDEX UQ_notes_owner_source ON notes (owner_id, source_path)`);
    if (!(await this.hasFk(q, 'notes', 'FK_notes_category')))
      await q.query(
        `ALTER TABLE notes ADD CONSTRAINT FK_notes_category
         FOREIGN KEY (category_id) REFERENCES note_categories (id) ON DELETE SET NULL ON UPDATE CASCADE`);
  }
  async down(): Promise<void> { /* 保留表与列，避免回滚丢知识库数据 */ }
}
