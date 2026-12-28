/**
 * Skill 整包源码：GitHub 目录整包拉取、zip 整包、限额裁剪、整包 diff、
 * API 批量导入带 files（同步已装 Skill）、快照含文件恢复、旧 Skill 兼容。
 */
import {
  applyPackageLimits, diffPackage, extractSkillFromZip, fetchSkillFromUrl,
  packageHash, sha256,
} from '../src/content/skill-import';
import { ContentService } from '../src/content/content.service';
import { SnapshotsService } from '../src/snapshots/snapshots.service';
import { ApiSnapshot, IdempotencyRecord, Skill, SkillFile } from '../src/entities';
import { makeZip } from '../src/common/zip';
import { fakeRepo, other, user } from './fake-repo';

const SKILL = `---\nname: demo-skill\ndescription: 演示技能\n---\n\n# Demo\n正文。\n`;

describe('整包限额与 diff', () => {
  it('单文件/总量/数量超限逐条跳过并说明，SKILL.md 优先保留', () => {
    const big = { path: 'scripts/big.py', content: 'x'.repeat(600 * 1024), size: 600 * 1024, hash: 'h', binary: false };
    const md = { path: 'SKILL.md', content: SKILL, size: 10, hash: sha256(SKILL), binary: false };
    const bin = { path: 'assets/logo.png', content: null, size: 999999, hash: 'b', binary: true };
    const { files, skipped } = applyPackageLimits([big, md, bin] as any);
    expect(files.map((f) => f.path)).toEqual(['SKILL.md', 'assets/logo.png']);
    expect(skipped[0].path).toBe('scripts/big.py');
    expect(skipped[0].reason).toContain('512KB');
    const many = Array.from({ length: 205 }, (_, i) => ({
      path: `f${i}.txt`, content: 'x', size: 1, hash: 'h', binary: false,
    }));
    const r = applyPackageLimits(many as any);
    expect(r.files).toHaveLength(200);
    expect(r.skipped).toHaveLength(5);
  });
  it('整包 diff 列新增/修改/删除，packageHash 随文件变化', () => {
    const cur = [{ path: 'SKILL.md', hash: 'a' }, { path: 'scripts/run.py', hash: 'b' }, { path: 'old.txt', hash: 'c' }];
    const up = [{ path: 'SKILL.md', hash: 'a' }, { path: 'scripts/run.py', hash: 'b2' }, { path: 'new.txt', hash: 'd' }];
    expect(diffPackage(cur, up)).toEqual({ added: ['new.txt'], modified: ['scripts/run.py'], removed: ['old.txt'] });
    expect(packageHash(cur)).not.toBe(packageHash(up));
    expect(packageHash(cur)).toBe(packageHash([...cur].reverse()));
  });
});

describe('GitHub 整包拉取（注入假上游）', () => {
  const deps = (routes: Record<string, { status?: number; body: string | Buffer; ct?: string }>) => ({
    lookupFn: async () => [{ address: '140.82.112.4', family: 4 }],
    requestFn: async (url: URL) => {
      const key = url.hostname + url.pathname + url.search;
      const hit = Object.entries(routes).find(([k]) => key.startsWith(k));
      if (!hit) return { status: 404, headers: { 'content-type': 'text/plain' }, body: Buffer.from('not found') };
      return {
        status: hit[1].status ?? 200,
        headers: { 'content-type': hit[1].ct ?? 'text/plain' },
        body: Buffer.isBuffer(hit[1].body) ? hit[1].body : Buffer.from(hit[1].body),
      };
    },
  });
  it('blob 链接拉整包：scripts/references 文本、二进制只记录、超限跳过', async () => {
    const tree = {
      tree: [
        { type: 'blob', path: 'skills/demo/SKILL.md', size: SKILL.length, sha: '1'.repeat(40) },
        { type: 'blob', path: 'skills/demo/scripts/run.py', size: 9, sha: '2'.repeat(40) },
        { type: 'blob', path: 'skills/demo/references/guide.md', size: 5, sha: '3'.repeat(40) },
        { type: 'blob', path: 'skills/demo/assets/logo.png', size: 4, sha: '4'.repeat(40) },
        { type: 'blob', path: 'skills/demo/scripts/big.py', size: 600 * 1024, sha: '5'.repeat(40) },
        { type: 'blob', path: 'skills/other/SKILL.md', size: 3, sha: '6'.repeat(40) },
      ],
    };
    const f = await fetchSkillFromUrl('https://github.com/o/r/blob/main/skills/demo/SKILL.md', deps({
      'raw.githubusercontent.com/o/r/main/skills/demo/SKILL.md': { body: SKILL },
      'raw.githubusercontent.com/o/r/main/skills/demo/scripts/run.py': { body: 'print(1)\n' },
      'raw.githubusercontent.com/o/r/main/skills/demo/references/guide.md': { body: 'guide' },
      'raw.githubusercontent.com/o/r/main/skills/demo/assets/logo.png': { body: Buffer.from([137, 80, 0, 1]), ct: 'image/png' },
      'api.github.com/repos/o/r/git/trees': { body: JSON.stringify(tree), ct: 'application/json' },
      'api.github.com/repos/o/r/contents': { body: '[]', ct: 'application/json' },
      'api.github.com/repos/o/r/commits': { body: '[]', ct: 'application/json' },
    }));
    expect(f.files.map((x) => x.path)).toEqual([
      'SKILL.md', 'assets/logo.png', 'references/guide.md', 'scripts/run.py',
    ]);
    const py = f.files.find((x) => x.path === 'scripts/run.py');
    expect(py?.content).toContain('print(1)');
    const png = f.files.find((x) => x.path === 'assets/logo.png');
    expect(png?.binary).toBe(true);
    expect(png?.content).toBeNull();
    expect(f.skipped.map((s) => s.path)).toContain('scripts/big.py');
  });
  it('zip 整包保留全部文件（相对 SKILL.md 目录）', () => {
    const zip = makeZip([
      { name: 'pkg/SKILL.md', data: Buffer.from(SKILL) },
      { name: 'pkg/scripts/run.py', data: Buffer.from('print(1)') },
      { name: 'pkg/assets/logo.png', data: Buffer.from([137, 80, 0, 1]) },
      { name: 'outside.txt', data: Buffer.from('x') },
    ]);
    const z = extractSkillFromZip(zip);
    expect(z.files.map((f) => f.path)).toEqual(['SKILL.md', 'assets/logo.png', 'scripts/run.py']);
    expect(z.files.find((f) => f.path === 'assets/logo.png')?.content).toBeNull();
  });
});

describe('API 同步整包（importContent 带 files）', () => {
  function setup() {
    const skillRepo = fakeRepo();
    const fileRepo = fakeRepo();
    const svc = new ContentService(
      fakeRepo() as any, skillRepo as any, fakeRepo() as any, fakeRepo() as any,
      fakeRepo() as any, fakeRepo() as any, fakeRepo() as any, undefined, fileRepo as any);
    return { svc, skillRepo, fileRepo };
  }
  const entry = {
    name: 'demo-skill', title: 'demo-skill', content: SKILL,
    files: [
      { path: 'SKILL.md', content: SKILL },
      { path: 'scripts/run.py', content: 'print(1)' },
      { path: 'scripts/big.py', content: 'x'.repeat(600 * 1024) },
      { path: '../evil.py', content: 'x' },
      { path: 'assets/logo.png', content: null, binary: true, size: 123, hash: 'abc' },
    ],
  };
  it('带 files 同步：文件落库、超限/非法逐条报告、重复同步更新不重复', async () => {
    const { svc, skillRepo, fileRepo } = setup();
    const r1: any = await svc.importContent('skill', user, [entry]);
    expect(r1.created).toBe(1);
    expect(r1.files[0].fileCount).toBe(3);
    expect(r1.files[0].skipped.map((s: any) => s.path)).toEqual(
      expect.arrayContaining(['scripts/big.py', '../evil.py']));
    expect(fileRepo.rows.map((f: any) => f.path).sort()).toEqual(
      ['SKILL.md', 'assets/logo.png', 'scripts/run.py']);
    const r2: any = await svc.importContent('skill', user, [entry]);
    expect(r2.updated).toBe(1);
    expect(skillRepo.rows).toHaveLength(1);
    expect(fileRepo.rows).toHaveLength(3);
    // 详情文件树 + 源码读取 + 他人私有 404
    const id = skillRepo.rows[0].id;
    const list = await svc.listSkillFiles(user, id);
    expect(list.hasPackage).toBe(true);
    expect(list.files).toHaveLength(3);
    const src = await svc.getSkillFile(user, id, 'scripts/run.py');
    expect(src.content).toBe('print(1)');
    await expect(svc.listSkillFiles(other, id)).rejects.toMatchObject({ status: 404 });
    // 导出含整包文件
    const exp = await svc.exportSkill(user, id);
    expect(exp.files.map((f) => f.path)).toEqual(['scripts/run.py']);
  });
  it('无 files 旧路径兼容；旧 Skill 详情只有 SKILL.md 不报错', async () => {
    const { svc, skillRepo } = setup();
    await svc.importContent('skill', user, [{ name: 'old', title: 'old', content: SKILL }]);
    const id = skillRepo.rows[0].id;
    const list = await svc.listSkillFiles(user, id);
    expect(list.hasPackage).toBe(false);
    expect(list.files.map((f) => f.path)).toEqual(['SKILL.md']);
  });
});

describe('快照含整包文件', () => {
  it('捕获后删文件，恢复能还原文件', async () => {
    const seed = new Map<any, any[]>([
      [Skill, [{ id: 1, name: 'demo', title: 'demo', content: SKILL, visibility: 'private', ownerId: 2, sort: 0 }]],
      [SkillFile, [
        { id: 11, skillId: 1, path: 'SKILL.md', pathHash: 'x', content: SKILL, size: 10, hash: 'a', isBinary: false },
        { id: 12, skillId: 1, path: 'scripts/run.py', pathHash: 'y', content: 'print(1)', size: 8, hash: 'b', isBinary: false },
      ]],
      [ApiSnapshot, []], [IdempotencyRecord, []],
    ]);
    const repos = new Map<any, any>();
    const get = (e: any) => {
      if (!repos.has(e)) repos.set(e, fakeRepo(seed.get(e) ?? []));
      return repos.get(e);
    };
    const ds: any = { getRepository: get, transaction: async (fn: any) => fn({ getRepository: get }) };
    const svc = new SnapshotsService(ds);
    const snap = await svc.capture(user, 'skills', '同步前快照', '令牌');
    // 模拟同步覆盖：文件全删、Skill 改名
    get(SkillFile).rows.length = 0;
    get(Skill).rows[0].title = '改乱了';
    await svc.restore(user, snap.id);
    expect(get(Skill).rows.map((r: any) => r.title)).toContain('demo');
    const restoredSkill = get(Skill).rows.find((r: any) => r.title === 'demo');
    const files = get(SkillFile).rows.filter((f: any) => f.skillId === restoredSkill.id);
    expect(files.map((f: any) => f.path).sort()).toEqual(['SKILL.md', 'scripts/run.py']);
  });
});
