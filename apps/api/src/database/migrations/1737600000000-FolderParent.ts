import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 文件夹多层嵌套（2026-12-28）：folders.parent_id 自引用，空=分组根层。
 * 存量文件夹 parent_id 全为 NULL，行为与旧版一致；空文件夹本就是合法行，无需回填。
 * 幂等：列/索引/外键逐项查 information_schema 后再加，兼容 synchronize 环境。
 * 外键 ON DELETE SET NULL 只是兜底：解散文件夹时 service 先把子文件夹提升到上一层。
 */
export class FolderParent1737600000000 implements MigrationInterface {
  name = 'FolderParent1737600000000';
  async up(q: QueryRunner): Promise<void> {
    const col = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'folders' AND COLUMN_NAME = 'parent_id'`);
    if (Number(col[0]?.c ?? 0) === 0)
      await q.query(
        `ALTER TABLE folders ADD COLUMN parent_id INT NULL COMMENT '父文件夹ID(空为分组根层)' AFTER group_id`);
    const idx = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'folders' AND INDEX_NAME = 'IDX_folders_parent_sort'`);
    if (Number(idx[0]?.c ?? 0) === 0)
      await q.query(`CREATE INDEX IDX_folders_parent_sort ON folders (parent_id, sort)`);
    const fk = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'folders'
         AND CONSTRAINT_NAME = 'FK_folders_parent' AND CONSTRAINT_TYPE = 'FOREIGN KEY'`);
    if (Number(fk[0]?.c ?? 0) === 0)
      await q.query(
        `ALTER TABLE folders ADD CONSTRAINT FK_folders_parent
         FOREIGN KEY (parent_id) REFERENCES folders (id) ON DELETE SET NULL ON UPDATE CASCADE`);
  }
  async down(): Promise<void> { /* 保留列，避免回滚丢嵌套关系 */ }
}
