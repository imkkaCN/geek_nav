/**
 * prompts/skills/notes/todos 权限矩阵：
 * 普通用户默认私有、建公共 403；管理员可建公共（owner 置空）；
 * 访客只看公共、登录看公共+自己、他人私有统一 404；
 * 公共个人隐藏只影响自己；reorder 逐项校验、越权整批拒绝。
 */
import { ContentService, ContentKind } from '../src/content/content.service';
import { admin, fakeRepo, other, user } from './fake-repo';

function setup() {
  const repos = {
    prompt: fakeRepo([
      { id: 10, title: '公共提示词', content: 'pub', visibility: 'public', ownerId: null, sort: 0 },
      { id: 11, title: '我的提示词', content: 'mine', visibility: 'private', ownerId: 2, sort: 0 },
      { id: 12, title: '别人的', content: 'theirs', visibility: 'private', ownerId: 3, sort: 0 },
    ]),
    skill: fakeRepo(), note: fakeRepo(), todo: fakeRepo(),
  };
  const hidden = fakeRepo();
  const svc = new ContentService(repos.prompt as any, repos.skill as any, repos.note as any, repos.todo as any, hidden as any, fakeRepo() as any, fakeRepo() as any);
  return { svc, repos, hidden };
}

const kinds: ContentKind[] = ['prompt', 'skill', 'note', 'todo'];
const dtoFor = (kind: ContentKind, extra: any = {}) =>
  kind === 'todo' ? { title: 't', ...extra } : { title: 't', content: 'c', ...extra };

describe('content permissions', () => {
  it.each(kinds)('%s：普通用户建公共 403、默认私有；管理员建公共 owner 置空', async (kind) => {
    const { svc } = setup();
    await expect(svc.create(kind, user, dtoFor(kind, { visibility: 'public' }))).rejects.toMatchObject({ status: 403 });
    const mine = await svc.create(kind, user, dtoFor(kind));
    expect(mine.visibility).toBe('private');
    expect(mine.ownerId).toBe(2);
    if (kind === 'note') {
      // 知识库条目一律私有，管理员也不能建公共
      await expect(svc.create(kind, admin, dtoFor(kind, { visibility: 'public' })))
        .rejects.toMatchObject({ status: 403 });
    } else {
      const pub = await svc.create(kind, admin, dtoFor(kind, { visibility: 'public' }));
      expect(pub.visibility).toBe('public');
      expect(pub.ownerId).toBeNull();
    }
  });

  it('访客只看公共，登录看公共+自己私有，看不到别人私有', async () => {
    const { svc } = setup();
    expect((await svc.list('prompt', null)).map((r: any) => r.id)).toEqual([10]);
    expect((await svc.list('prompt', user)).map((r: any) => r.id)).toEqual([10, 11]);
    expect((await svc.list('prompt', other)).map((r: any) => r.id)).toEqual([10, 12]);
  });

  it('他人私有 get/update/delete 统一 404（与不存在同码）；普通用户改公共 403', async () => {
    const { svc } = setup();
    await expect(svc.get('prompt', other, 11)).rejects.toMatchObject({ status: 404 });
    await expect(svc.get('prompt', other, 999)).rejects.toMatchObject({ status: 404 });
    await expect(svc.update('prompt', other, 11, { title: 'hack' })).rejects.toMatchObject({ status: 404 });
    await expect(svc.remove('prompt', other, 11)).rejects.toMatchObject({ status: 404 });
    await expect(svc.update('prompt', user, 10, { title: 'hack' })).rejects.toMatchObject({ status: 403 });
    await expect(svc.remove('prompt', user, 10)).rejects.toMatchObject({ status: 403 });
    // 管理员改公共可以；管理员也不能改别人私有（404）
    expect((await svc.update('prompt', admin, 10, { title: '改名' })).title).toBe('改名');
    await expect(svc.update('prompt', admin, 11, { title: 'hack' })).rejects.toMatchObject({ status: 404 });
  });

  it.each(kinds)('%s 详情 get：访客读公共、本人读私有；访客/他人读私有统一 404', async (kind) => {
    const { svc } = setup();
    // note 一律私有（管理员也不能建公共），公共条目直接造行验证读规则
    const pub = kind === 'note'
      ? await svc.create(kind, admin, dtoFor(kind)).then(async (r: any) => {
          r.visibility = 'public'; r.ownerId = null; return r;
        })
      : await svc.create(kind, admin, dtoFor(kind, { visibility: 'public' }));
    const mine = await svc.create(kind, user, dtoFor(kind));
    expect((await svc.get(kind, null, pub.id)).id).toBe(pub.id);
    expect((await svc.get(kind, user, mine.id)).id).toBe(mine.id);
    await expect(svc.get(kind, null, mine.id)).rejects.toMatchObject({ status: 404 });
    await expect(svc.get(kind, other, mine.id)).rejects.toMatchObject({ status: 404 });
    await expect(svc.get(kind, other, 99999)).rejects.toMatchObject({ status: 404 });
  });

  it('可见性转换：普通用户私有转公共 403；管理员转公共 owner 置空、转回私有归本人', async () => {
    const { svc } = setup();
    await expect(svc.update('prompt', user, 11, { visibility: 'public' })).rejects.toMatchObject({ status: 403 });
    const own = await svc.create('prompt', admin, dtoFor('prompt'));
    const pub = await svc.update('prompt', admin, own.id, { visibility: 'public' });
    expect(pub.ownerId).toBeNull();
    const back = await svc.update('prompt', admin, own.id, { visibility: 'private' });
    expect(back.ownerId).toBe(1);
  });

  it('隐藏公共只影响自己，可取消；隐藏私有拒绝', async () => {
    const { svc } = setup();
    await svc.setHidden('prompt', user, 10, true);
    expect((await svc.list('prompt', user)).map((r: any) => r.id)).toEqual([11]);
    expect((await svc.list('prompt', other)).map((r: any) => r.id)).toEqual([10, 12]);
    expect((await svc.list('prompt', null)).map((r: any) => r.id)).toEqual([10]);
    await svc.setHidden('prompt', user, 10, false);
    expect((await svc.list('prompt', user)).map((r: any) => r.id)).toEqual([10, 11]);
    await expect(svc.setHidden('prompt', user, 11, true)).rejects.toMatchObject({ status: 400 });
  });

  it('reorder 含越权项整批拒绝且不落库；合法 reorder 生效', async () => {
    const { svc, repos } = setup();
    await expect(svc.reorder('prompt', user, [{ id: 11, sort: 5 }, { id: 12, sort: 6 }]))
      .rejects.toMatchObject({ status: 404 });
    expect(repos.prompt.rows.find((r: any) => r.id === 11).sort).toBe(0);
    await svc.reorder('prompt', user, [{ id: 11, sort: 5 }]);
    expect(repos.prompt.rows.find((r: any) => r.id === 11).sort).toBe(5);
  });

  it('搜索 q 过滤标题/内容；todos 未完成排前、notes 置顶排前', async () => {
    const { svc } = setup();
    expect((await svc.list('prompt', user, 'mine')).map((r: any) => r.id)).toEqual([11]);
    await svc.create('todo', user, { title: '已完成', done: true });
    await svc.create('todo', user, { title: '未完成' });
    expect((await svc.list('todo', user)).map((r: any) => r.title)).toEqual(['未完成', '已完成']);
    await svc.create('note', user, { title: '普通', content: 'c' });
    await svc.create('note', user, { title: '置顶', content: 'c', pinned: true });
    expect((await svc.list('note', user)).map((r: any) => r.title)).toEqual(['置顶', '普通']);
  });
});
