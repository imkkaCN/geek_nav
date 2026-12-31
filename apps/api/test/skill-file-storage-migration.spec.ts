/**
 * SkillFileStorage 迁移：存量 skill_files.content 与 api_snapshots 全量 JSON
 * 外部化落盘，幂等可重跑（假 QueryRunner，不依赖 MySQL）。
 */
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { SkillFileStorage1739000000000 } from '../src/database/migrations/1739000000000-SkillFileStorage';
import { getBlob } from '../src/common/skill-file-storage';

beforeAll(() => {
  process.env.SKILL_FILE_DIR = mkdtempSync(join(tmpdir(), 'geeknav-skillfs-mig-'));
});
afterAll(() => { delete process.env.SKILL_FILE_DIR; });

function fakeRunner() {
  const columns = new Set<string>();
  const indexes = new Set<string>();
  const skillFiles = [
    { id: 1, content: 'print(1)' },
    { id: 2, content: 'y'.repeat(100000) },
    { id: 3, content: null },
  ] as any[];
  const snapshots = [{
    id: 7,
    data: JSON.stringify({
      rows: [{ id: 1, title: 'demo', content: 'z'.repeat(50000) }],
      files: [{ id: 1, skillId: 1, path: 'scripts/run.py', content: 'print(1)' }],
    }),
  }] as any[];
  const alters: string[] = [];
  const q: any = {
    query: async (sql: string, params: any[] = []) => {
      if (sql.includes('information_schema.TABLES')) return [{ c: 1 }];
      if (sql.includes('information_schema.COLUMNS'))
        return [{ c: columns.has(params[1]) ? 1 : 0 }];
      if (sql.includes('information_schema.STATISTICS'))
        return [{ c: indexes.has(params[1]) ? 1 : 0 }];
      if (sql.startsWith('ALTER TABLE skill_files ADD COLUMN')) {
        columns.add('storage_key'); alters.push(sql); return [];
      }
      if (sql.startsWith('ALTER TABLE skill_files ADD INDEX')) {
        indexes.add('IDX_skill_files_storage'); alters.push(sql); return [];
      }
      if (sql.startsWith('SELECT id, content FROM skill_files'))
        return skillFiles.filter((r) => r.content != null).slice(0, 50)
          .map((r) => ({ id: r.id, content: r.content }));
      if (sql.startsWith('UPDATE skill_files')) {
        const row = skillFiles.find((r) => r.id === params[1]);
        row.storage_key = params[0]; row.content = null; return [];
      }
      if (sql.startsWith('SELECT id, OCTET_LENGTH'))
        return snapshots.map((s) => ({ id: s.id, bytes: Buffer.byteLength(s.data) }));
      if (sql.startsWith('SELECT data FROM api_snapshots'))
        return [{ data: snapshots.find((s) => s.id === params[0])?.data }];
      if (sql.startsWith('UPDATE api_snapshots')) {
        snapshots.find((s) => s.id === params[1]).data = params[0]; return [];
      }
      throw new Error(`unexpected sql: ${sql}`);
    },
  };
  return { q, skillFiles, snapshots, alters };
}

describe('SkillFileStorage 迁移', () => {
  it('存量文件落盘清 content，快照外部化，重复跑幂等', async () => {
    const { q, skillFiles, snapshots, alters } = fakeRunner();
    const mig = new SkillFileStorage1739000000000();
    await mig.up(q);
    expect(alters).toHaveLength(2);
    expect(skillFiles[0].content).toBeNull();
    expect(await getBlob(skillFiles[0].storage_key)).toBe('print(1)');
    expect(await getBlob(skillFiles[1].storage_key)).toBe('y'.repeat(100000));
    expect(snapshots[0].data.length).toBeLessThan(2000);
    const parsed = JSON.parse(snapshots[0].data);
    expect(parsed.files[0].content).toBeUndefined();
    expect(await getBlob(parsed.files[0].storageKey)).toBe('print(1)');
    expect(parsed.rows[0].content.__blob).toBeTruthy();
    // 重跑：不重复 ALTER、不改数据
    const before = snapshots[0].data;
    await mig.up(q);
    expect(alters).toHaveLength(2);
    expect(snapshots[0].data).toBe(before);
  });
});
