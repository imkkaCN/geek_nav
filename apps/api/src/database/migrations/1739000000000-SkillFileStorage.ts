import { MigrationInterface, QueryRunner } from 'typeorm';
import { externalizeLongStrings, putBlob } from '../../common/skill-file-storage';

/**
 * Skill 文件与快照改文件存储（2026-12-31）：大文件不存数据库。
 * - skill_files 加 storage_key 列；存量 content 逐文件落盘（内容寻址去重）后清空 content。
 * - api_snapshots 存量全量 JSON 外部化：整包文件 content 改 storageKey 引用，
 *   其余长文本改 { __blob } 引用，单份快照从 MB 级降到 KB 级。
 * 幂等可重跑：只处理 content 非空行 / 含长文本的快照；落盘成功才改 DB，失败不丢数据。
 * MySQL 5.7 兼容；SQLite 不跑迁移（实体 synchronize 补列，存量由运行时捕获/读取时外部化）。
 */
export class SkillFileStorage1739000000000 implements MigrationInterface {
  name = 'SkillFileStorage1739000000000';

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

  async up(q: QueryRunner): Promise<void> {
    if (await this.hasTable(q, 'skill_files')) {
      if (!(await this.hasColumn(q, 'skill_files', 'storage_key')))
        await q.query(`ALTER TABLE skill_files ADD COLUMN storage_key VARCHAR(80) NULL COMMENT '文件存储引用(SHA-256)'`);
      if (!(await this.hasIndex(q, 'skill_files', 'IDX_skill_files_storage')))
        await q.query(`ALTER TABLE skill_files ADD INDEX IDX_skill_files_storage (storage_key)`);
      await this.migrateSkillFiles(q);
    }
    if (await this.hasTable(q, 'api_snapshots')) await this.migrateSnapshots(q);
  }

  /** 存量整包文件落盘：分批读（单文件 ≤512KB，不撞 max_allowed_packet），落盘后清 content */
  private async migrateSkillFiles(q: QueryRunner): Promise<void> {
    for (;;) {
      const rows = await q.query(
        'SELECT id, content FROM skill_files WHERE content IS NOT NULL ORDER BY id LIMIT 50');
      if (!rows.length) return;
      for (const row of rows) {
        const key = await putBlob(String(row.content ?? ''));
        await q.query(
          'UPDATE skill_files SET storage_key = ?, content = NULL WHERE id = ?', [key, row.id]);
      }
    }
  }

  /** 存量快照外部化：文件 content 改引用 + 长文本改 __blob；超大行读不出则跳过保留原样 */
  private async migrateSnapshots(q: QueryRunner): Promise<void> {
    const metas = await q.query(
      'SELECT id, OCTET_LENGTH(data) AS bytes FROM api_snapshots ORDER BY id');
    for (const meta of metas) {
      if (Number(meta.bytes) > 3_500_000) continue; // 超 packet 读不出，保留原样不冒险
      const rows = await q.query('SELECT data FROM api_snapshots WHERE id = ?', [meta.id]);
      const raw = rows[0]?.data;
      if (typeof raw !== 'string') continue;
      let data: any;
      try { data = JSON.parse(raw); } catch { continue; }
      const transformed = await externalizeLongStrings(await this.externalizeSkillFiles(data));
      const next = JSON.stringify(transformed);
      if (next !== raw)
        await q.query('UPDATE api_snapshots SET data = ? WHERE id = ?', [next, meta.id]);
    }
  }

  /** 快照里 skills.files[].content（及 all.skills）改 storageKey 引用 */
  private async externalizeSkillFiles(data: any): Promise<any> {
    const sections = [data, data?.skills, data?.all?.skills].filter(Boolean);
    for (const section of sections) {
      for (const f of section.files ?? []) {
        if (f && typeof f.content === 'string') {
          f.storageKey = await putBlob(f.content);
          delete f.content;
        }
      }
    }
    return data;
  }

  async down(): Promise<void> {
    // 不回滚数据：文件已落盘、DB 只剩引用，回滚删列会丢引用。保留列与文件无副作用。
  }
}
