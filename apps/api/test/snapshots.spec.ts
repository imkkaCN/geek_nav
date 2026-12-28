import { SnapshotsService } from '../src/snapshots/snapshots.service';
import {
  ApiSnapshot, Folder, FolderItem, IdempotencyRecord, NavGroup, NavItem,
  Note, NoteCategory, Prompt, Skill, Todo,
} from '../src/entities';
import { resourceForPath } from '../src/common/api-scopes';

/** 内存版 Repository：够快照捕获/恢复/幂等单测用 */
function memRepo(rows: any[] = []) {
  let seq = rows.reduce((m, r) => Math.max(m, r.id ?? 0), 0);
  const match = (r: any, where: any) =>
    Object.entries(where ?? {}).every(([k, v]: any) =>
      v && typeof v === 'object' && v._type === 'in' ? v._value.includes(r[k]) : r[k] === v);
  return {
    rows,
    create: (x: any) => ({ ...x }),
    save: async (x: any) => {
      if (!x.id) x.id = ++seq;
      const i = rows.findIndex((r) => r.id === x.id);
      if (i >= 0) rows[i] = x; else rows.push(x);
      return x;
    },
    find: async (opts: any = {}) => {
      let out = rows.filter((r) => match(r, opts.where));
      if (opts.order?.id === 'DESC') out = [...out].sort((a, b) => b.id - a.id);
      if (opts.take) out = out.slice(0, opts.take);
      return out;
    },
    findOne: async (opts: any) => rows.find((r) => match(r, opts.where)) ?? null,
    remove: async (x: any) => {
      const i = rows.findIndex((r) => r.id === x.id);
      if (i >= 0) rows.splice(i, 1);
      // 模拟分组级联删条目/文件夹（真实库靠 FK CASCADE）
      return x;
    },
  };
}

function makeService(seed: Map<any, any[]>) {
  const repos = new Map<any, any>();
  const get = (e: any) => {
    if (!repos.has(e)) repos.set(e, memRepo(seed.get(e) ?? []));
    return repos.get(e);
  };
  const ds: any = {
    getRepository: get,
    transaction: async (fn: any) => fn({ getRepository: get }),
  };
  return { svc: new SnapshotsService(ds), repos, get };
}
const me: any = { id: 1, role: 'admin' };

describe('快照兜底（五类资源）', () => {
  it('书签：捕获后改乱，恢复回到捕获时（分组/文件夹/归属/排序）', async () => {
    const seed = new Map<any, any[]>([
      [NavGroup, [{ id: 1, name: '常用', visibility: 'private', ownerId: 1, sort: 0 }]],
      [NavItem, [{ id: 11, groupId: 1, title: 'A', url: 'https://a.example.com', visibility: 'private', ownerId: 1, sort: 0 }]],
      [Folder, [{ id: 21, groupId: 1, parentId: null, name: '开发', visibility: 'private', ownerId: 1, sort: 0 }]],
      [FolderItem, [{ id: 31, folderId: 21, itemId: 11, sort: 0 }]],
      [ApiSnapshot, []], [IdempotencyRecord, []],
    ]);
    const { svc, get } = makeService(seed);
    const snap = await svc.capture(me, 'bookmarks', '批量导入书签 5 条', 'AI 令牌');
    // 模拟整理错：删条目、改分组名
    get(NavItem).rows.length = 0;
    get(NavGroup).rows[0].name = '乱了';
    await svc.restore(me, snap.id);
    expect(get(NavGroup).rows.map((g: any) => g.name)).toContain('常用');
    expect(get(NavItem).rows.map((i: any) => i.title)).toContain('A');
    expect(get(Folder).rows.map((f: any) => f.name)).toContain('开发');
    expect(get(FolderItem).rows.length).toBeGreaterThan(0);
    // 恢复前自动存了当前状态
    const list = await svc.list(me);
    expect(list.some((s: any) => s.label.includes('恢复快照'))).toBe(true);
    expect(list[0].data).toBeUndefined();
  });

  it.each([
    ['notes', Note, { id: 1, title: '笔记1', content: '正文', visibility: 'private', ownerId: 1, sort: 0, categoryId: null, sourcePath: 'a/b' }],
    ['prompts', Prompt, { id: 1, title: '提示词1', content: 'x', visibility: 'private', ownerId: 1, sort: 0 }],
    ['skills', Skill, { id: 1, name: 's1', title: 'Skill1', content: 'x', visibility: 'private', ownerId: 1, sort: 0 }],
    ['todos', Todo, { id: 1, title: '待办1', visibility: 'private', ownerId: 1, sort: 0, done: false }],
  ] as const)('%s：捕获后删除，恢复回来', async (resource, entity, row) => {
    const seed = new Map<any, any[]>([
      [entity, [{ ...row }]], [NoteCategory, []], [ApiSnapshot, []], [IdempotencyRecord, []],
    ]);
    const { svc, get } = makeService(seed);
    const snap = await svc.capture(me, resource as any, '批量导入', 'AI 令牌');
    get(entity).rows.length = 0;
    await svc.restore(me, snap.id);
    expect(get(entity).rows.length).toBe(1);
    expect(get(entity).rows[0].title).toBe((row as any).title);
  });

  it('保留最近 N 份（SNAPSHOT_KEEP）', async () => {
    process.env.SNAPSHOT_KEEP = '3';
    const seed = new Map<any, any[]>([[Todo, []], [ApiSnapshot, []], [IdempotencyRecord, []]]);
    const { svc } = makeService(seed);
    for (let i = 0; i < 5; i++) await svc.capture(me, 'todos', `快照${i}`, null);
    expect((await svc.list(me)).length).toBe(3);
    delete process.env.SNAPSHOT_KEEP;
  });

  it('别人的快照恢复/删除 404', async () => {
    const seed = new Map<any, any[]>([[Todo, []], [ApiSnapshot, []], [IdempotencyRecord, []]]);
    const { svc } = makeService(seed);
    const snap = await svc.capture(me, 'todos', 'x', null);
    const other: any = { id: 2, role: 'user' };
    await expect(svc.restore(other, snap.id)).rejects.toThrow('快照不存在');
    await expect(svc.remove(other, snap.id)).rejects.toThrow('快照不存在');
  });
});

describe('批量幂等', () => {
  it('同一幂等键重复提交只执行一次，返回第一次结果', async () => {
    const seed = new Map<any, any[]>([[IdempotencyRecord, []]]);
    const { svc } = makeService(seed);
    let calls = 0;
    const fn = async () => ({ created: ++calls });
    const a = await svc.runIdempotent(me, 'key-1', '/bookmarks/import', fn);
    const b = await svc.runIdempotent(me, 'key-1', '/bookmarks/import', fn);
    expect(a).toEqual({ created: 1 });
    expect(b).toEqual({ created: 1 });
    expect(calls).toBe(1);
    // 不同键正常执行；无键不记录
    await svc.runIdempotent(me, 'key-2', '/todos/import', fn);
    await svc.runIdempotent(me, undefined, '/todos/import', fn);
    expect(calls).toBe(3);
  });

  it('token 访问 /snapshots 无资源映射（守卫 403）', () => {
    expect(resourceForPath('/snapshots')).toBeNull();
    expect(resourceForPath('/snapshots/1/restore')).toBeNull();
  });
});
