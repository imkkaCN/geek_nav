/**
 * Skill 文件存储（2026-12-31）：整包文件与快照大文本落盘内容寻址，
 * 数据库只存元数据+引用；大包在 MySQL max_allowed_packet=4MB 下也不撞限。
 */
import { mkdtempSync, readdirSync, utimesSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ContentService } from '../src/content/content.service';
import { SnapshotsService } from '../src/snapshots/snapshots.service';
import { ApiSnapshot, IdempotencyRecord, Skill, SkillFile } from '../src/entities';
import {
  collectBlobRefs, expandBlobRefs, externalizeLongStrings, gcSkillFileBlobs,
  getBlob, hasBlob, putBlob,
} from '../src/common/skill-file-storage';
import { fakeRepo, user } from './fake-repo';

const SKILL = `---\nname: big-skill\ndescription: 大包演示\n---\n\n# Big\n正文。\n`;

beforeAll(() => {
  process.env.SKILL_FILE_DIR = mkdtempSync(join(tmpdir(), 'geeknav-skill-files-'));
});
afterAll(() => { delete process.env.SKILL_FILE_DIR; });

function blobCount(): number {
  const root = process.env.SKILL_FILE_DIR!;
  return readdirSync(root).reduce((n, d) => n + readdirSync(join(root, d)).length, 0);
}

describe('内容寻址存储', () => {
  it('put/get 去重，长文本外部化/还原往返一致', async () => {
    const h1 = await putBlob('hello');
    const h2 = await putBlob('hello');
    expect(h1).toBe(h2);
    expect(await getBlob(h1)).toBe('hello');
    const long = 'x'.repeat(50000);
    const packed = await externalizeLongStrings({ rows: [{ content: long, title: 't' }] });
    expect(JSON.stringify(packed).length).toBeLessThan(500);
    expect(collectBlobRefs(packed).size).toBe(1);
    const expanded = await expandBlobRefs(packed);
    expect(expanded.rows[0].content).toBe(long);
    await expect(expandBlobRefs({ __blob: 'a'.repeat(64) })).rejects.toThrow('缺失');
  });
});

describe('大包导入落盘（DB 只存引用）', () => {
  function setup() {
    const skillRepo = fakeRepo();
    const fileRepo = fakeRepo();
    const svc = new ContentService(
      fakeRepo() as any, skillRepo as any, fakeRepo() as any, fakeRepo() as any,
      fakeRepo() as any, fakeRepo() as any, fakeRepo() as any, undefined, fileRepo as any);
    return { svc, skillRepo, fileRepo };
  }
  // 9 个 500KB 文件 ≈4.5MB：旧实现快照 JSON 必超 4MB packet
  const files = [
    { path: 'SKILL.md', content: SKILL },
    ...Array.from({ length: 9 }, (_, i) => ({
      path: `scripts/part${i}.py`,
      content: `# part ${i}\n` + String(i).repeat(500 * 1024),
    })),
  ];

  it('导入后文件行 content 为空、storageKey 有值，源码/导出从磁盘读回一致', async () => {
    const { svc, skillRepo, fileRepo } = setup();
    const r: any = await svc.importContent('skill', user,
      [{ name: 'big-skill', title: 'big-skill', content: SKILL, files }]);
    expect(r.files[0].fileCount).toBe(10);
    expect(fileRepo.rows.every((f: any) => f.content == null && f.storageKey)).toBe(true);
    const id = skillRepo.rows[0].id;
    const src = await svc.getSkillFile(user, id, 'scripts/part3.py');
    expect(src.content).toBe(files[4].content);
    const exp = await svc.exportSkill(user, id);
    expect(exp.files).toHaveLength(9);
    expect(exp.files.find((f) => f.path === 'scripts/part8.py')?.content).toBe(files[9].content);
    const list = await svc.listSkillFiles(user, id);
    expect(list.files.every((f) => f.hasContent)).toBe(true);
  });

  it('快照清单 KB 级，删光文件后恢复还原整包', async () => {
    const { svc, skillRepo, fileRepo } = setup();
    await svc.importContent('skill', user,
      [{ name: 'big-skill', title: 'big-skill', content: SKILL, files }]);
    const repos = new Map<any, any>([
      [Skill, skillRepo], [SkillFile, fileRepo],
      [ApiSnapshot, fakeRepo()], [IdempotencyRecord, fakeRepo()],
    ]);
    const get = (e: any) => repos.get(e) ?? fakeRepo();
    const ds: any = { getRepository: get, transaction: async (fn: any) => fn({ getRepository: get }) };
    const snapSvc = new SnapshotsService(ds);
    const snap = await snapSvc.capture(user, 'skills', '大包同步前快照', '令牌');
    const stored = repos.get(ApiSnapshot).rows[0];
    expect(stored.data.length).toBeLessThan(100 * 1024); // 4.5MB 整包的快照清单仍是 KB 级
    expect(stored.data).not.toContain('3333333333');
    // 模拟同步覆盖：文件全删、标题改乱
    fileRepo.rows.length = 0;
    skillRepo.rows[0].title = '改乱了';
    await snapSvc.restore(user, snap.id);
    const restored = skillRepo.rows.find((r: any) => r.title === 'big-skill');
    expect(restored).toBeTruthy();
    const restoredFiles = fileRepo.rows.filter((f: any) => f.skillId === restored.id);
    expect(restoredFiles).toHaveLength(10);
    expect(restoredFiles.every((f: any) => f.content == null && f.storageKey)).toBe(true);
    const src = await svc.getSkillFile(user, restored.id, 'scripts/part0.py');
    expect(src.content).toBe(files[1].content);
  });

  it('旧快照（content 内联）兼容恢复并落盘', async () => {
    const skillRepo = fakeRepo([{ id: 1, name: 'demo', title: 'demo', content: SKILL, visibility: 'private', ownerId: user.id, sort: 0 }]);
    const fileRepo = fakeRepo();
    const snapRepo = fakeRepo([{
      id: 5, ownerId: user.id, resource: 'skills', label: '旧快照', tokenName: null,
      data: JSON.stringify({
        rows: [{ id: 1, name: 'demo', title: 'demo', content: SKILL, visibility: 'private', ownerId: user.id, sort: 0 }],
        files: [{ id: 11, skillId: 1, path: 'scripts/run.py', pathHash: 'y', content: 'print(1)', size: 8, hash: 'b', isBinary: false }],
      }),
    }]);
    const repos = new Map<any, any>([
      [Skill, skillRepo], [SkillFile, fileRepo],
      [ApiSnapshot, snapRepo], [IdempotencyRecord, fakeRepo()],
    ]);
    const get = (e: any) => repos.get(e) ?? fakeRepo();
    const ds: any = { getRepository: get, transaction: async (fn: any) => fn({ getRepository: get }) };
    const snapSvc = new SnapshotsService(ds);
    await snapSvc.restore(user, 5);
    expect(fileRepo.rows).toHaveLength(1);
    expect(fileRepo.rows[0].content).toBeNull();
    expect(await getBlob(fileRepo.rows[0].storageKey)).toBe('print(1)');
  });

  it('GC 只删无人引用且过宽限期的 blob，快照引用不误删', async () => {
    const kept = await putBlob('被快照引用的内容');
    const orphan = await putBlob('孤儿内容');
    const fresh = await putBlob('刚写入还没被引用的内容');
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    for (const h of [kept, orphan]) {
      const abs = join(process.env.SKILL_FILE_DIR!, h.slice(0, 2), h);
      utimesSync(abs, old, old);
    }
    const ds: any = {
      query: async (sql: string) => sql.includes('skill_files')
        ? []
        : [{ data: JSON.stringify({ rows: [{ content: { __blob: kept } }] }) }],
    };
    const removed = await gcSkillFileBlobs(ds);
    expect(removed).toBe(1);
    expect(hasBlob(kept)).toBe(true);
    expect(hasBlob(orphan)).toBe(false);
    expect(hasBlob(fresh)).toBe(true); // 宽限期内不删
    expect(blobCount()).toBeGreaterThan(0);
  });
});
