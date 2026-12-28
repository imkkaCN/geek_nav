/**
 * 书签/备份批量导入回归（2026-12-28 用户反馈）：
 * 1) 逐条 POST items/folders 太慢 -> POST /nav/import 一片一事务批量落库
 * 2) http://localhost:8080/... 导入不进去：@IsUrl 默认 require_tld 拒绝无后缀主机名，
 *    放宽后 localhost/内网 IP 照样存；只验格式、绝不探活
 */
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { NavService } from '../src/nav/nav.service';
import { CreateItemDto, ImportNavDto, UpdateItemDto } from '../src/nav/dto';
import { Folder, FolderItem, NavGroup, NavItem } from '../src/entities';
import { admin, fakeRepo, user } from './fake-repo';

function setup() {
  const groups = fakeRepo(); const items = fakeRepo();
  const folders = fakeRepo(); const folderItems = fakeRepo();
  const byEntity = new Map<any, any>([
    [NavGroup, groups], [NavItem, items], [Folder, folders], [FolderItem, folderItems],
  ]);
  const manager = {
    getRepository: (e: any) => byEntity.get(e),
    find: (e: any, o: any) => byEntity.get(e).find(o),
    findOne: (e: any, o: any) => byEntity.get(e).findOne(o),
    create: (e: any, x: any) => byEntity.get(e).create(x),
    save: (e: any, x: any) => byEntity.get(e).save(x),
    update: (e: any, id: any, x: any) => byEntity.get(e).update(typeof id === 'number' ? { id } : id, x),
    delete: (e: any, w: any) => byEntity.get(e).delete(w),
    maximum: (e: any, col: string, w: any) => byEntity.get(e).maximum(col, w),
  };
  const ds = { transaction: async (cb: any) => cb(manager) };
  const svc = new NavService(groups as any, items as any, folders as any, folderItems as any, fakeRepo() as any, ds as any);
  return { svc, groups, items, folders, folderItems };
}

const LOCAL = 'http://localhost:8080/bop/paymentOrder?workflowCode=OP044&instanceCode=X1&businessId=123';

describe('URL 校验放宽（不探活）', () => {
  it('localhost / 内网 IP / 无后缀主机名可保存，javascript: 仍拒绝', async () => {
    for (const url of [LOCAL, 'http://192.168.1.12:3002/', 'http://nas:5001/', 'https://example.com/a']) {
      const dto = plainToInstance(CreateItemDto, { groupId: 1, title: 't', url });
      expect((await validate(dto)).filter((e) => e.property === 'url')).toEqual([]);
    }
    const bad = plainToInstance(UpdateItemDto, { url: 'javascript:alert(1)' });
    expect((await validate(bad)).some((e) => e.property === 'url')).toBe(true);
  });
  it('批量 DTO 嵌套校验通过（含 localhost）', async () => {
    const dto = plainToInstance(ImportNavDto, {
      groups: [{ name: '书签栏', items: [{ title: '本地', url: LOCAL }], folders: [{ name: '工作', itemUrls: [LOCAL] }] }],
    });
    expect(await validate(dto)).toEqual([]);
  });
});

describe('批量导入 importNav', () => {
  it('整片落库：localhost/内网照存，重复跳过，坏链接只计失败，文件夹归属正确', async () => {
    const { svc, items, folders, folderItems } = setup();
    const r = await svc.importNav(user, {
      groups: [{
        name: '书签栏',
        items: [
          { title: '本地审批', url: LOCAL },
          { title: '内网导航', url: 'http://192.168.1.12:3002/' },
          { title: '重复', url: LOCAL },
          { title: '坏链接', url: 'javascript:alert(1)' },
          { title: '普通站', url: 'https://example.com/' },
        ],
        folders: [{ name: '工作', itemUrls: [LOCAL, 'https://example.com/'] }],
      }],
    } as any);
    expect(r).toMatchObject({ created: 1 + 3 + 1, skipped: 1, failed: 1 });
    expect(items.rows.map((i: any) => i.url)).toContain(LOCAL);
    expect(items.rows.every((i: any) => i.visibility === 'private' && i.ownerId === user.id)).toBe(true);
    expect(folders.rows).toHaveLength(1);
    expect(folderItems.rows).toHaveLength(2);
  });

  it('分片续导不重复计数分组；整包重导全部跳过且不产生重复数据', async () => {
    const { svc, groups, items, folders, folderItems } = setup();
    const slice = (n: number, countGroup: boolean, withFolder: boolean) => ({
      groups: [{
        name: '书签栏', countGroup,
        items: [{ title: `t${n}`, url: `http://localhost:8080/${n}` }],
        folders: withFolder ? [{ name: '工作', itemUrls: ['http://localhost:8080/1', 'http://localhost:8080/2'] }] : [],
      }],
    }) as any;
    const r1 = await svc.importNav(user, slice(1, true, false));
    const r2 = await svc.importNav(user, slice(2, false, true));
    expect(r1).toMatchObject({ created: 2, skipped: 0, failed: 0 }); // 分组+1条
    expect(r2).toMatchObject({ created: 2, skipped: 0, failed: 0 }); // 1条+文件夹，分组不计数
    expect(folderItems.rows).toHaveLength(2); // 文件夹在最后一片，仍能关联前一片的条目

    const again = await svc.importNav(user, slice(1, true, true));
    expect(again).toMatchObject({ created: 0, skipped: 3, failed: 0 }); // 分组+条目+文件夹
    expect(groups.rows).toHaveLength(1);
    expect(items.rows).toHaveLength(2);
    expect(folders.rows).toHaveLength(1);
    expect(folderItems.rows).toHaveLength(2);
  });

  it('541 条量级一片 100 条共 6 片全部落库（模拟书签栏导入）', async () => {
    const { svc, items, folders } = setup();
    let created = 0;
    for (let i = 0; i < 541; i += 100) {
      const last = i + 100 >= 541;
      const r = await svc.importNav(user, {
        groups: [{
          name: '书签栏', countGroup: i === 0,
          items: Array.from({ length: Math.min(100, 541 - i) }, (_, k) => ({
            title: `链接${i + k}`, url: `https://example.com/${i + k}`,
          })),
          folders: last ? Array.from({ length: 168 }, (_, k) => ({ name: `文件夹${k}`, itemUrls: [] })) : [],
        }],
      } as any);
      expect(r.failed).toBe(0);
      created += r.created;
    }
    expect(created).toBe(1 + 541 + 168);
    expect(items.rows).toHaveLength(541);
    expect(folders.rows).toHaveLength(168);
  });

  it('嵌套文件夹按真实层级导入，空文件夹保留，同名不同父级不串', async () => {
    const { svc, folders, folderItems } = setup();
    const r = await svc.importNav(user, {
      groups: [{
        name: '书签栏',
        items: [{ title: '深层', url: 'https://example.com/deep' }],
        folders: [{
          name: '工作', itemUrls: [],
          folders: [
            { name: '项目A', itemUrls: ['https://example.com/deep'], folders: [{ name: '空文件夹', itemUrls: [] }] },
            { name: '项目B', itemUrls: [], folders: [{ name: '空文件夹', itemUrls: [] }] },
          ],
        }],
      }],
    } as any);
    expect(r).toMatchObject({ created: 1 + 1 + 5, skipped: 0, failed: 0 });
    const byName = (n: string) => folders.rows.filter((f: any) => f.name === n);
    const work = byName('工作')[0]; const a = byName('项目A')[0]; const b = byName('项目B')[0];
    expect(work.parentId).toBeNull();
    expect(a.parentId).toBe(work.id);
    expect(byName('空文件夹')).toHaveLength(2);
    expect(byName('空文件夹').map((f: any) => f.parentId).sort()).toEqual([a.id, b.id].sort());
    expect(folderItems.rows).toHaveLength(1);
    expect(folderItems.rows[0].folderId).toBe(a.id);
  });
});

describe('扁平书签导入 importBookmarks（AI 工具）', () => {
  it('group/folderPath 自动建、同组同 URL 跳过、全部私有、归属正确', async () => {
    const { svc, groups, items, folders, folderItems } = setup();
    const entries = [
      { title: '文档站', url: 'https://example.com/docs', group: '收藏', folderPath: '开发/文档' },
      { title: '代码仓', url: 'https://example.com/repo', group: '收藏', folderPath: '开发' },
      { title: '散链', url: 'https://example.com/loose' },
    ];
    const r = await svc.importBookmarks(user, entries as any);
    expect(r.failed).toBe(0);
    expect(groups.rows.map((g: any) => g.name).sort()).toEqual(['书签', '收藏']);
    expect(folders.rows.map((f: any) => f.name).sort()).toEqual(['开发', '文档']);
    expect(items.rows.every((i: any) => i.visibility === 'private' && i.ownerId === user.id)).toBe(true);
    const docFolder = folders.rows.find((f: any) => f.name === '文档');
    const docItem = items.rows.find((i: any) => i.title === '文档站');
    expect(folderItems.rows.some((fi: any) => fi.folderId === docFolder.id && fi.itemId === docItem.id)).toBe(true);
    // 重复导入：条目跳过不重复
    const again = await svc.importBookmarks(user, entries as any);
    expect(items.rows).toHaveLength(3);
    expect(again.skipped).toBeGreaterThan(0);
    // 搜索
    expect((await svc.searchItems(user, '文档')).items.map((i: any) => i.title)).toEqual(['文档站']);
  });

  it('token 写入强制私有：公共分组/条目/文件夹改删 403', async () => {
    const { svc } = setup();
    await expect(svc.createGroup(admin, { name: '公共组', visibility: 'public' }, true))
      .rejects.toMatchObject({ status: 403 });
    const pub = await svc.createGroup(admin, { name: '公共组', visibility: 'public' });
    await expect(svc.createItem(admin, { groupId: pub.id, title: 'x', url: 'https://example.com/' }, true))
      .rejects.toMatchObject({ status: 403 });
    await expect(svc.updateGroup(admin, pub.id, { name: 'y' }, true)).rejects.toMatchObject({ status: 403 });
    await expect(svc.deleteGroup(admin, pub.id, true)).rejects.toMatchObject({ status: 403 });
    const mine = await svc.createGroup(user, { name: '我的组' }, true);
    expect(mine.visibility).toBe('private');
  });
});

describe('文件夹转为分组 folderToGroup', () => {
  it('游戏文件夹升分组，子文件夹与书签跟随', async () => {
    const { svc, groups, items, folders, folderItems } = setup();
    await svc.importBookmarks(user, [
      { title: '原神', url: 'https://example.com/genshin', folderPath: '游戏/开放世界' },
      { title: '散链', url: 'https://example.com/loose', group: '书签' },
    ] as any);
    const game = folders.rows.find((f: any) => f.name === '游戏');
    const r = await svc.folderToGroup(user, game.id);
    expect(r.groupName).toBe('游戏');
    const group = groups.rows.find((g: any) => g.name === '游戏');
    const open = folders.rows.find((f: any) => f.name === '开放世界');
    expect(open.groupId).toBe(group.id);
    expect(open.parentId).toBeNull();
    expect(folders.rows.some((f: any) => f.name === '游戏')).toBe(false);
    const item = items.rows.find((i: any) => i.title === '原神');
    expect(item.groupId).toBe(group.id);
    expect(folderItems.rows.some((fi: any) => fi.folderId === open.id && fi.itemId === item.id)).toBe(true);
  });
});
