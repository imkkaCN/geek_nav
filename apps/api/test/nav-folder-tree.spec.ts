/**
 * 文件夹多层嵌套（feature/folder-tree）：
 * - parentId 建子文件夹，listGroups 返回树，空文件夹保留
 * - 防环 / 限深 10 / 同组同可见性同 owner 才可挂
 * - 解散只删本层：子文件夹提升、链接保留
 * - 隐藏公共文件夹整棵子树隐藏，链接不散显
 */
import { NavService } from '../src/nav/nav.service';
import { fakeRepo, user, admin } from './fake-repo';

function setup() {
  const groups = fakeRepo([{ id: 1, name: '我的', visibility: 'private', ownerId: user.id, sort: 0 }]);
  const items = fakeRepo();
  const folders = fakeRepo();
  const folderItems = fakeRepo();
  const hidden = fakeRepo();
  const repos: Record<string, any> = {
    NavGroup: groups, NavItem: items, Folder: folders, FolderItem: folderItems,
  };
  const ds = {
    transaction: async (fn: (m: any) => Promise<void>) => fn({
      find: (e: any, opts: any) => repos[e.name].find(opts),
      findOne: (e: any, opts: any) => repos[e.name].findOne(opts),
      update: (e: any, where: any, partial: any) =>
        repos[e.name].update(typeof where === 'number' ? { id: where } : where, partial),
      delete: (e: any, where: any) => repos[e.name].delete(where),
      maximum: (e: any, col: string, where: any) => repos[e.name].maximum(col, where),
    }),
  };
  const svc = new NavService(groups as any, items as any, folders as any, folderItems as any, hidden as any, ds as any);
  return { svc, groups, items, folders, folderItems, hidden };
}

describe('文件夹多层嵌套', () => {
  it('建三层 + 空文件夹，listGroups 返回树且空节点保留', async () => {
    const { svc } = setup();
    const root: any = await svc.createFolder(user, { groupId: 1, name: '工作' });
    const mid: any = await svc.createFolder(user, { groupId: 1, parentId: root.id, name: '项目' });
    const leaf: any = await svc.createFolder(user, { groupId: 1, parentId: mid.id, name: '空的' });
    expect(root.parentId).toBeNull();
    expect(mid.parentId).toBe(root.id);
    const item: any = await svc.createItem(user, { groupId: 1, title: '文档', url: 'https://example.com' });
    await svc.addItemToFolder(user, mid.id, item.id);

    const { groups } = await svc.listGroups(user);
    expect(groups).toHaveLength(1);
    expect(groups[0].folders).toHaveLength(1);
    const r: any = groups[0].folders[0];
    expect(r.name).toBe('工作');
    expect(r.folders[0].name).toBe('项目');
    expect(r.folders[0].items.map((i: any) => i.title)).toEqual(['文档']);
    expect(r.folders[0].folders[0]).toMatchObject({ id: leaf.id, name: '空的', items: [], folders: [] });
    // API items 为分组全量（前端按文件夹归属去重展示），夹内链接仍在其中
    expect(groups[0].items.map((i: any) => i.id)).toEqual([item.id]);
  });

  it('移动文件夹：挂到子级下 / 移回根层；防环拒绝', async () => {
    const { svc } = setup();
    const a: any = await svc.createFolder(user, { groupId: 1, name: 'A' });
    const b: any = await svc.createFolder(user, { groupId: 1, name: 'B' });
    const moved: any = await svc.updateFolder(user, b.id, { parentId: a.id });
    expect(moved.parentId).toBe(a.id);
    await expect(svc.updateFolder(user, a.id, { parentId: b.id }))
      .rejects.toThrow('不能把文件夹移到自己或子文件夹下面');
    await expect(svc.updateFolder(user, a.id, { parentId: a.id }))
      .rejects.toThrow('不能把文件夹移到自己或子文件夹下面');
    const back: any = await svc.updateFolder(user, b.id, { parentId: null });
    expect(back.parentId).toBeNull();
  });

  it('深度上限 10 层，第 11 层拒绝', async () => {
    const { svc } = setup();
    let parentId: number | null = null;
    for (let depth = 1; depth <= 10; depth++) {
      const f: any = await svc.createFolder(user, { groupId: 1, parentId, name: `L${depth}` });
      parentId = f.id;
    }
    await expect(svc.createFolder(user, { groupId: 1, parentId, name: 'L11' }))
      .rejects.toThrow('嵌套不能超过 10 层');
  });

  it('父级跨分组 / 可见性不一致拒绝', async () => {
    const { svc, groups } = setup();
    await groups.save(groups.create({ name: '另一组', visibility: 'private', ownerId: user.id, sort: 1 }));
    const other: any = await svc.createFolder(user, { groupId: 2, name: '别组文件夹' });
    await expect(svc.createFolder(user, { groupId: 1, parentId: other.id, name: 'x' }))
      .rejects.toThrow('父文件夹不在同一分组');
    await groups.save(groups.create({ name: '公共组', visibility: 'public', ownerId: null, sort: 2 }));
    const pub: any = await svc.createFolder(admin, { groupId: 3, name: '公共', visibility: 'public' });
    await expect(svc.createFolder(admin, { groupId: 3, parentId: pub.id, name: '私有子级', visibility: 'private' }))
      .rejects.toThrow('可见性不一致');
  });

  it('解散中间层：子文件夹提升到上一层，链接保留在分组', async () => {
    const { svc } = setup();
    const root: any = await svc.createFolder(user, { groupId: 1, name: '根' });
    const mid: any = await svc.createFolder(user, { groupId: 1, parentId: root.id, name: '中' });
    const leaf: any = await svc.createFolder(user, { groupId: 1, parentId: mid.id, name: '叶' });
    const item: any = await svc.createItem(user, { groupId: 1, title: '链接', url: 'https://example.com' });
    await svc.addItemToFolder(user, mid.id, item.id);

    await svc.dissolveFolder(user, mid.id);
    const { groups } = await svc.listGroups(user);
    const r: any = groups[0].folders[0];
    expect(r.name).toBe('根');
    expect(r.folders.map((f: any) => f.id)).toEqual([leaf.id]);
    expect(r.folders[0].parentId).toBe(root.id);
    expect(groups[0].items.map((i: any) => i.id)).toEqual([item.id]);
  });

  it('隐藏公共根文件夹：整棵子树隐藏，链接不散显', async () => {
    const { svc, groups } = setup();
    await groups.save(groups.create({ name: '公共组', visibility: 'public', ownerId: null, sort: 0 }));
    const root: any = await svc.createFolder(admin, { groupId: 2, name: '公共根', visibility: 'public' });
    const sub: any = await svc.createFolder(admin, { groupId: 2, parentId: root.id, name: '公共子', visibility: 'public' });
    const item: any = await svc.createItem(admin, { groupId: 2, title: '公共链接', url: 'https://example.com', visibility: 'public' });
    await svc.addItemToFolder(admin, sub.id, item.id);

    await svc.setHidden(user, 'folder', root.id, true);
    const { groups: seen } = await svc.listGroups(user);
    const pub = seen.find((g: any) => g.id === 2)!;
    expect(pub.folders).toHaveLength(0);
    expect(pub.items).toHaveLength(0);
    // 访客不受隐藏影响，仍看到整棵树
    const { groups: guest } = await svc.listGroups(null);
    const guestPub: any = guest.find((g: any) => g.id === 2);
    expect(guestPub.folders[0].folders[0].items).toHaveLength(1);
  });
});
