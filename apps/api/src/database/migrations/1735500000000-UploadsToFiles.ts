import { MigrationInterface, QueryRunner } from 'typeorm';
import { saveUpload } from '../../common/uploads';

/**
 * 图片不存数据库（2026-12-24 定版）：user_avatars / user_wallpapers 的
 * MEDIUMBLOB data 列 -> 文件存储（UPLOAD_DIR/avatars|wallpapers），
 * DB 只留 file_path，users.avatar_url / user_prefs.wallpaper_url 改指
 * /uploads/... 链接。顺序保证安全：先加 file_path -> 逐行写文件并回填
 * -> 校验无遗漏 -> 最后删 data 列；写文件失败抛错，data 列保留可重试。
 * 幂等：列已删/已加时跳过对应步骤（INFORMATION_SCHEMA 探测，5.7 无 IF EXISTS）。
 */
export class UploadsToFiles1735500000000 implements MigrationInterface {
  name = 'UploadsToFiles1735500000000';

  private async hasColumn(q: QueryRunner, table: string, col: string): Promise<boolean> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, col]);
    return Number(rows[0]?.c ?? 0) > 0;
  }

  private async migrateTable(q: QueryRunner, table: string, kind: 'avatars' | 'wallpapers',
    linkSql: (url: string, userId: number) => Promise<void>) {
    if (!(await this.hasColumn(q, table, 'file_path')))
      await q.query(`ALTER TABLE ${table} ADD COLUMN file_path VARCHAR(512) NULL`);
    if (await this.hasColumn(q, table, 'data')) {
      const rows = await q.query(
        `SELECT user_id, mime, data FROM ${table} WHERE file_path IS NULL OR file_path = ''`);
      for (const r of rows) {
        const buf = Buffer.isBuffer(r.data) ? r.data : Buffer.from(r.data);
        const saved = await saveUpload(kind, Number(r.user_id), buf, r.mime);
        await q.query(`UPDATE ${table} SET file_path = ? WHERE user_id = ?`, [saved.filePath, r.user_id]);
        await linkSql(saved.url, Number(r.user_id));
      }
      const left = await q.query(
        `SELECT COUNT(*) AS c FROM ${table} WHERE file_path IS NULL OR file_path = ''`);
      if (Number(left[0]?.c ?? 0) > 0)
        throw new Error(`${table} 仍有 ${left[0].c} 行未迁移到文件，保留 data 列`);
      await q.query(`ALTER TABLE ${table} DROP COLUMN data`);
    }
    await q.query(`ALTER TABLE ${table} MODIFY file_path VARCHAR(512) NOT NULL`);
  }

  async up(q: QueryRunner): Promise<void> {
    await this.migrateTable(q, 'user_avatars', 'avatars', async (url, userId) => {
      await q.query(`UPDATE users SET avatar_url = ? WHERE id = ? AND avatar_url LIKE '/api/users/%/avatar%'`, [url, userId]);
    });
    await this.migrateTable(q, 'user_wallpapers', 'wallpapers', async (url, userId) => {
      await q.query(`UPDATE user_prefs SET wallpaper_url = ? WHERE user_id = ? AND wallpaper_url LIKE '/api/users/%/wallpaper%'`, [url, userId]);
    });
  }

  async down(q: QueryRunner): Promise<void> {
    // 回滚：重加 data 列并从文件读回（文件缺失的行 data 留空占位，人工处理）
    const { readUpload } = await import('../../common/uploads');
    for (const table of ['user_avatars', 'user_wallpapers']) {
      if (!(await this.hasColumn(q, table, 'data')))
        await q.query(`ALTER TABLE ${table} ADD COLUMN data MEDIUMBLOB NULL`);
      const rows = await q.query(`SELECT user_id, file_path FROM ${table}`);
      for (const r of rows) {
        try {
          const buf = await readUpload(r.file_path);
          await q.query(`UPDATE ${table} SET data = ? WHERE user_id = ?`, [buf, r.user_id]);
        } catch { /* 文件缺失：保留 NULL */ }
      }
      await q.query(`ALTER TABLE ${table} MODIFY data MEDIUMBLOB NOT NULL`);
      if (await this.hasColumn(q, table, 'file_path'))
        await q.query(`ALTER TABLE ${table} DROP COLUMN file_path`);
    }
  }
}
