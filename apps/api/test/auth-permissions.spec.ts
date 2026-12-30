/**
 * auth + 权限核心单测（mock Repository，不依赖 MySQL/Redis）。
 * 覆盖：首用户管理员、已登录禁注册、重复邮箱、登录成败、
 * 普通用户建公共 403、访客只看公共、私有越权 404、隐藏只影响自己。
 */
import { AuthService } from '../src/auth/auth.service';
import { NavService } from '../src/nav/nav.service';

function fakeRepo(rows: any[] = []) {
  let seq = rows.reduce((m, r) => Math.max(m, r.id ?? 0), 0);
  return {
    rows,
    create: (x: any) => ({ ...x }),
    save: async (x: any) => { if (Array.isArray(x)) return Promise.all(x.map((i) => fakeSave(i))); return fakeSave(x); },
    findOne: async ({ where }: any) => rows.find((r) => Object.entries(where).every(([k, v]) => r[k] === v)) ?? null,
    find: async (opts: any = {}) => {
      let out = rows;
      const where = opts.where;
      if (where) {
        const conds = Array.isArray(where) ? where : [where];
        out = rows.filter((r) => conds.some((c: any) => Object.entries(c).every(([k, v]: any) =>
          v && typeof v === 'object' && v._type === 'in' ? v._value.includes(r[k]) : r[k] === v)));
      }
      return [...out].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.id - b.id);
    },
    count: async () => rows.length,
    maximum: async (_col: string, where: any) => {
      const m = rows.filter((r) => Object.entries(where).every(([k, v]) => r[k] === v));
      return m.length ? Math.max(...m.map((r) => r.sort ?? 0)) : null;
    },
    delete: async (where: any) => {
      for (let i = rows.length - 1; i >= 0; i--)
        if (Object.entries(where).every(([k, v]: any) => v && typeof v === 'object' && v._type === 'in' ? v._value.includes(rows[i][k]) : rows[i][k] === v)) rows.splice(i, 1);
    },
    remove: async (x: any) => { const i = rows.indexOf(x); if (i >= 0) rows.splice(i, 1); },
  };
  function fakeSave(x: any) { if (!x.id) x.id = ++seq; if (!rows.includes(x)) rows.push(x); return x; }
}
const fakeRedis = () => {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); },
    del: async (k: string) => { m.delete(k); }, incrWindow: async () => 1, incrWindowTtl: async (_k: string, w: number) => ({ count: 1, ttlSec: w }), ttlSec: async () => 0, ping: async () => 'ok' };
};
const cfg = { get: () => undefined } as any;

describe('auth', () => {
  it('首用户自动管理员，第二个是普通用户；已登录禁注册；重复邮箱冲突', async () => {
    const users = fakeRepo();
    const auth = new AuthService(users as any, fakeRedis() as any, cfg);
    const a = await auth.register({ email: 'a@test.dev', password: 'password1', confirmPassword: 'password1' }, null, '1.1.1.1');
    expect(a.user.role).toBe('admin');
    const b = await auth.register({ email: 'b@test.dev', password: 'password1', confirmPassword: 'password1' }, null, '1.1.1.1');
    expect(b.user.role).toBe('user');
    await expect(auth.register({ email: 'c@test.dev', password: 'password1', confirmPassword: 'password1' }, users.rows[0], '1.1.1.1')).rejects.toThrow('已登录');
    await expect(auth.register({ email: 'a@test.dev', password: 'password1', confirmPassword: 'password1' }, null, '1.1.1.1')).rejects.toThrow('已注册');
  });
  it('登录成功发会话，错密码拒绝', async () => {
    const users = fakeRepo();
    const auth = new AuthService(users as any, fakeRedis() as any, cfg);
    await auth.register({ email: 'a@test.dev', password: 'password1', confirmPassword: 'password1' }, null, '1.1.1.1');
    const ok = await auth.login({ email: 'a@test.dev', password: 'password1' }, '1.1.1.1');
    expect(ok.token).toHaveLength(64);
    await expect(auth.login({ email: 'a@test.dev', password: 'wrong-pass' }, '1.1.1.1')).rejects.toThrow('账号或密码错误');
  });
});

describe('nav permissions', () => {
  const admin = { id: 1, role: 'admin' } as any;
  const user = { id: 2, role: 'user' } as any;
  const other = { id: 3, role: 'user' } as any;
  function setup() {
    const groups = fakeRepo([
      { id: 10, name: '公共', visibility: 'public', ownerId: 1, sort: 0 },
      { id: 11, name: '我的', visibility: 'private', ownerId: 2, sort: 0 },
      { id: 12, name: '别人的', visibility: 'private', ownerId: 3, sort: 0 },
    ]);
    const items = fakeRepo([
      { id: 20, groupId: 10, title: 'pub', url: 'https://x.dev', visibility: 'public', ownerId: 1, sort: 0 },
      { id: 21, groupId: 11, title: 'mine', url: 'https://y.dev', visibility: 'private', ownerId: 2, sort: 0 },
      { id: 22, groupId: 10, title: 'in-folder', url: 'https://z.dev', visibility: 'public', ownerId: 1, sort: 1 },
    ]);
    const folders = fakeRepo([
      { id: 30, groupId: 10, name: '公共文件夹', visibility: 'public', ownerId: 1, sort: 0 },
    ]);
    const fis = fakeRepo([{ id: 40, folderId: 30, itemId: 22, sort: 0 }]);
    const hidden = fakeRepo();
    const ds = { transaction: async (fn: any) => fn({ findOne: async () => null, update: async () => {} }) };
    const nav = new NavService(groups as any, items as any, folders as any, fis as any, hidden as any, ds as any);
    return { nav, groups, items, hidden };
  }
  it('普通用户建公共分组 403，建私有可以；管理员可建公共', async () => {
    const { nav } = setup();
    await expect(nav.createGroup(user, { name: 'x', visibility: 'public' })).rejects.toMatchObject({ status: 403 });
    expect((await nav.createGroup(user, { name: 'x' })).visibility).toBe('private');
    expect((await nav.createGroup(admin, { name: 'y', visibility: 'public' })).visibility).toBe('public');
  });
  it('访客只看公共，登录看公共+自己私有，看不到别人私有', async () => {
    const { nav } = setup();
    expect((await nav.listGroups(null)).groups.map((g: any) => g.id)).toEqual([10]);
    expect((await nav.listGroups(user)).groups.map((g: any) => g.id)).toEqual([10, 11]);
  });
  it('越权改别人私有 404，普通用户改公共 403', async () => {
    const { nav } = setup();
    await expect(nav.updateGroup(other, 11, { name: 'hack' })).rejects.toMatchObject({ status: 404 });
    await expect(nav.updateGroup(user, 10, { name: 'hack' })).rejects.toMatchObject({ status: 403 });
    await expect(nav.deleteItem(other, 21)).rejects.toMatchObject({ status: 404 });
  });
  it('隐藏公共只影响自己', async () => {
    const { nav } = setup();
    await nav.setHidden(user, 'group', 10, true);
    // 已隐藏列表带名称（恢复 UI 用）；普通用户删公共同样 403
    expect((await nav.listHidden(user)).hidden[0]).toMatchObject({ targetType: 'group', targetId: 10, name: '公共' });
    await expect(nav.deleteGroup(user, 10)).rejects.toMatchObject({ status: 403 });
    await expect(nav.deleteItem(user, 20)).rejects.toMatchObject({ status: 403 });
    expect((await nav.listGroups(user)).groups.map((g: any) => g.id)).toEqual([11]);
    expect((await nav.listGroups(other)).groups.map((g: any) => g.id)).toEqual([10, 12]);
    await nav.setHidden(user, 'group', 10, false);
    expect((await nav.listGroups(user)).groups.map((g: any) => g.id)).toEqual([10, 11]);
  });
  it('隐藏文件夹整体隐藏子项，不散显到分组', async () => {
    const { nav } = setup();
    await nav.setHidden(user, 'folder', 30, true);
    const g: any = (await nav.listGroups(user)).groups.find((x: any) => x.id === 10);
    expect(g.folders).toEqual([]);
    expect(g.items.map((i: any) => i.id)).toEqual([20]); // 22 在隐藏文件夹内，不得散显
    // 别人不受影响；恢复后子项回到文件夹内
    const gOther: any = (await nav.listGroups(other)).groups.find((x: any) => x.id === 10);
    expect(gOther.folders[0].items.map((i: any) => i.id)).toEqual([22]);
    await nav.setHidden(user, 'folder', 30, false);
    const g2: any = (await nav.listGroups(user)).groups.find((x: any) => x.id === 10);
    expect(g2.folders[0].items.map((i: any) => i.id)).toEqual([22]);
  });
});
