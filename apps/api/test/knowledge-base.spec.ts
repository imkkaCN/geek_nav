/**
 * 知识库 MVP：分类树（防环/深度/owner 隔离/删除提升）、笔记筛选与摘要、
 * 导入去重、API token（哈希存储/吊销/守卫 scope 越权拒绝）。
 */
import { ContentService } from '../src/content/content.service';
import { AuthGuard } from '../src/common/auth.guard';
import { sha256Hex } from '../src/common/crypto';
import { admin, fakeRedis, fakeRepo, other, user } from './fake-repo';

function setup() {
  const repos = {
    prompt: fakeRepo(), skill: fakeRepo(), todo: fakeRepo(),
    note: fakeRepo([
      { id: 1, title: '公共旧备忘', content: 'pub', visibility: 'public', ownerId: null, sort: 0, pinned: false, categoryId: null, tags: null },
    ]),
    hidden: fakeRepo(), categories: fakeRepo(), tokens: fakeRepo(),
  };
  const svc = new ContentService(
    repos.prompt as any, repos.skill as any, repos.note as any, repos.todo as any,
    repos.hidden as any, repos.categories as any, repos.tokens as any);
  return { svc, repos };
}

describe('knowledge base categories', () => {
  it('建树/计数/子分类条目汇总，owner 隔离', async () => {
    const { svc } = setup();
    const root = await svc.createCategory(user, { name: '基础设施' });
    const child = await svc.createCategory(user, { name: '家庭服务器', parentId: root.id });
    await svc.create('note', user, { title: 'PVE 拓扑', content: '# 拓扑', categoryId: child.id, tags: 'pve,硬件' });
    await svc.create('note', user, { title: '散记', content: 'x' });
    const tree = await svc.listCategories(user);
    expect(tree).toHaveLength(1);
    expect(tree[0].children[0].name).toBe('家庭服务器');
    expect(tree[0].children[0].noteCount).toBe(1);
    // 选父分类含子分类条目；未分类筛选
    expect((await svc.listNotes(user, { categoryId: String(root.id) })).map((r: any) => r.title)).toEqual(['PVE 拓扑']);
    expect((await svc.listNotes(user, { categoryId: 'none' })).map((r: any) => r.title)).toContain('散记');
    // 别人看不到、改不了我的分类
    expect(await svc.listCategories(other)).toEqual([]);
    await expect(svc.updateCategory(other, root.id, { name: 'hack' })).rejects.toMatchObject({ status: 404 });
    await expect(svc.create('note', other, { title: 'x', content: 'y', categoryId: root.id }))
      .rejects.toMatchObject({ status: 400 });
  });

  it('防环：不能挂到自己/子孙下；深度上限 10', async () => {
    const { svc } = setup();
    const a = await svc.createCategory(user, { name: 'A' });
    const b = await svc.createCategory(user, { name: 'B', parentId: a.id });
    await expect(svc.updateCategory(user, a.id, { parentId: a.id })).rejects.toMatchObject({ status: 400 });
    await expect(svc.updateCategory(user, a.id, { parentId: b.id })).rejects.toMatchObject({ status: 400 });
    let parent = b;
    for (let i = 3; i <= 10; i++) parent = await svc.createCategory(user, { name: `L${i}`, parentId: parent.id });
    await expect(svc.createCategory(user, { name: 'L11', parentId: parent.id }))
      .rejects.toMatchObject({ status: 400 });
  });

  it('删分类：子分类提升、条目变未分类，不丢数据', async () => {
    const { svc } = setup();
    const root = await svc.createCategory(user, { name: '运维' });
    const child = await svc.createCategory(user, { name: '部署', parentId: root.id });
    const note = await svc.create('note', user, { title: 't', content: 'c', categoryId: root.id });
    await svc.removeCategory(user, root.id);
    const tree = await svc.listCategories(user);
    expect(tree.map((c: any) => c.name)).toEqual(['部署']);
    expect((await svc.get('note', user, note.id)).categoryId).toBeNull();
    expect(child.id).toBe(tree[0].id);
  });
});

describe('knowledge base notes', () => {
  it('列表默认摘要无全文，full=1 有全文；tag/q 筛选', async () => {
    const { svc } = setup();
    await svc.create('note', user, {
      title: 'Watchtower 坑', content: '# 标题\n\n```bash\ndocker pull ghcr.io/x\n```\n正文内容',
      tags: 'watchtower,代理',
    });
    const summary = await svc.listNotes(user, { tag: 'watchtower' });
    expect(summary).toHaveLength(1);
    expect(summary[0].content).toBeUndefined();
    expect(summary[0].excerpt).toContain('正文内容');
    const full = await svc.listNotes(user, { q: 'ghcr', full: true });
    expect(full[0].content).toContain('docker pull');
    expect(await svc.listNotes(user, { tag: '不存在' })).toEqual([]);
    // 他人私有不可见
    expect((await svc.listNotes(other, {})).map((r: any) => r.title)).toEqual(['公共旧备忘']);
  });

  it('条目一律私有：管理员建/转公共都 403', async () => {
    const { svc } = setup();
    await expect(svc.create('note', admin, { title: 'x', content: 'y', visibility: 'public' }))
      .rejects.toMatchObject({ status: 403 });
    const mine = await svc.create('note', admin, { title: 'x', content: 'y' });
    await expect(svc.update('note', admin, mine.id, { visibility: 'public' }))
      .rejects.toMatchObject({ status: 403 });
  });

  it('导入去重：同 sourcePath 重复导入更新不新建，分类路径自动建', async () => {
    const { svc } = setup();
    const entry = {
      sourcePath: 'infra/home-server.md', title: '家庭服务器', content: 'v1',
      categoryPath: '基础设施/家庭服务器', tags: 'pve',
    };
    const first = await svc.importNotes(user, [entry]);
    expect(first).toMatchObject({ created: 1, updated: 0 });
    const second = await svc.importNotes(user, [{ ...entry, content: 'v2' }]);
    expect(second).toMatchObject({ created: 0, updated: 1 });
    expect(second.ids).toEqual(first.ids);
    const note = await svc.get('note', user, first.ids[0]);
    expect(note.content).toBe('v2');
    expect(note.visibility).toBe('private');
    expect(note.lastVerifiedAt).toBeTruthy();
    const tree = await svc.listCategories(user);
    expect(tree[0].name).toBe('基础设施');
    expect(tree[0].children[0].name).toBe('家庭服务器');
    // 别人的同 sourcePath 互不影响
    const theirs = await svc.importNotes(other, [entry]);
    expect(theirs.created).toBe(1);
  });
});

describe('api tokens', () => {
  it('创建只回一次明文，库里只有哈希；列表不回哈希；吊销后标记', async () => {
    const { svc, repos } = setup();
    const created = await svc.createApiToken(user, { name: 'Muse' });
    expect(created.token).toMatch(/^gk_/);
    expect(repos.tokens.rows[0].tokenHash).toBe(sha256Hex(created.token));
    expect(repos.tokens.rows[0].tokenHash).not.toContain(created.token);
    const list = await svc.listApiTokens(user);
    expect(list[0].tokenHash).toBeUndefined();
    expect(list[0].scopes).toBe('notes:read,notes:write');
    await expect(svc.revokeApiToken(other, created.id)).rejects.toMatchObject({ status: 404 });
    await svc.revokeApiToken(user, created.id);
    expect(repos.tokens.rows[0].revokedAt).toBeTruthy();
  });

  it('守卫：token 只能访问 notes，越权/吊销/过期拒绝', async () => {
    const { svc, repos } = setup();
    const created = await svc.createApiToken(user, { name: 'Muse' });
    const users = fakeRepo([{ id: 2, role: 'user' }]);
    const guard = new AuthGuard(
      { getAllAndOverride: () => undefined } as any,
      fakeRedis() as any, users as any, repos.tokens as any);
    const ctx = (path: string, method = 'GET', auth?: string) => {
      const req: any = { cookies: {}, headers: auth ? { authorization: auth } : {}, path, url: path, method };
      return { ctx: { switchToHttp: () => ({ getRequest: () => req }), getHandler: () => null, getClass: () => null } as any, req };
    };
    const bearer = `Bearer ${created.token}`;
    // notes 读写放行并注入 owner
    const ok = ctx('/api/notes', 'GET', bearer);
    await expect(guard.canActivate(ok.ctx)).resolves.toBe(true);
    expect(ok.req.user.id).toBe(2);
    const okWrite = ctx('/api/notes/import', 'POST', bearer);
    await expect(guard.canActivate(okWrite.ctx)).resolves.toBe(true);
    expect(repos.tokens.rows[0].lastUsedAt).toBeTruthy();
    // 其他接口一律 403（含 token 管理、服务器、个人中心）
    for (const p of ['/api/servers', '/api/api-tokens', '/api/users/me', '/api/prompts', '/api/notesx']) {
      const c = ctx(p, 'GET', bearer);
      await expect(guard.canActivate(c.ctx)).rejects.toMatchObject({ status: 403 });
    }
    // 无效 token 401 不降级
    const bad = ctx('/api/notes', 'GET', 'Bearer gk_wrong');
    await expect(guard.canActivate(bad.ctx)).rejects.toMatchObject({ status: 401 });
    // 吊销后 401
    await svc.revokeApiToken(user, created.id);
    const revoked = ctx('/api/notes', 'GET', bearer);
    await expect(guard.canActivate(revoked.ctx)).rejects.toMatchObject({ status: 401 });
    // 过期 401
    const exp = await svc.createApiToken(user, { name: 'exp', expiresAt: new Date(Date.now() - 1000).toISOString() });
    const expired = ctx('/api/notes', 'GET', `Bearer ${exp.token}`);
    await expect(guard.canActivate(expired.ctx)).rejects.toMatchObject({ status: 401 });
  });
});
