/**
 * OIDC 头像/昵称同步：每次登录以 IdP userinfo 的 name/picture 覆盖本地
 * nickname/avatarUrl；IdP 未填（空）时保留本地值不清空。
 */
import { AuthService } from '../src/auth/auth.service';
import { fakeCfg, fakeRedis, fakeRepo } from './fake-repo';

function setup(rows: any[] = []) {
  const users = fakeRepo(rows);
  const svc = new AuthService(users as any, fakeRedis() as any, fakeCfg());
  return { users, svc };
}

describe('oidc profile sync', () => {
  it('已存在用户：name/picture 覆盖本地昵称/头像', async () => {
    const { users, svc } = setup([
      { id: 1, email: 'a@test.dev', nickname: '旧昵称', avatarUrl: '/uploads/avatars/old.png', role: 'admin' },
    ]);
    const r = await svc.loginByOidc({
      sub: 's1', email: 'a@test.dev', name: '新昵称', picture: 'https://auth.example/avatar.png',
    });
    expect(r.user.nickname).toBe('新昵称');
    expect(r.user.avatarUrl).toBe('https://auth.example/avatar.png');
    expect(users.rows[0].nickname).toBe('新昵称');
  });

  it('IdP 未填 name/picture：保留本地昵称/头像', async () => {
    const { svc } = setup([
      { id: 1, email: 'a@test.dev', nickname: '本地昵称', avatarUrl: '/uploads/avatars/old.png', role: 'admin' },
    ]);
    const r = await svc.loginByOidc({ sub: 's1', email: 'a@test.dev' });
    expect(r.user.nickname).toBe('本地昵称');
    expect(r.user.avatarUrl).toBe('/uploads/avatars/old.png');
  });

  it('新用户自动建号带 IdP 昵称/头像', async () => {
    const { svc } = setup([{ id: 1, email: 'root@test.dev', nickname: 'root', role: 'admin' }]);
    const r = await svc.loginByOidc({
      sub: 's2', email: 'b@test.dev', name: 'B', picture: 'https://auth.example/b.png',
    });
    expect(r.user.nickname).toBe('B');
    expect(r.user.avatarUrl).toBe('https://auth.example/b.png');
    expect(r.user.role).toBe('user');
  });
});
