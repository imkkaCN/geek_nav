/**
 * 功能引导已看标记同步账号：prefs.tourSeen 默认未看、可写、按人隔离、非法拒绝；
 * TourSeen 迁移幂等加列（已有列不重复 ALTER）。
 */
import { PersonalService } from '../src/personal/personal.service';
import { TourSeen1738900000000 } from '../src/database/migrations/1738900000000-TourSeen';
import { fakeRepo } from './fake-repo';

const user = { id: 2, role: 'user' } as any;
const other = { id: 3, role: 'user' } as any;

describe('tourSeen prefs sync', () => {
  it('默认未看，写入后读回，按人隔离，非法值拒绝', async () => {
    const svc = new PersonalService(
      fakeRepo() as any, fakeRepo() as any, fakeRepo() as any, fakeRepo() as any,
      fakeRepo() as any, fakeRepo() as any, fakeRepo() as any);
    expect((await svc.getPrefs(user)).prefs.tourSeen).toBe(false);
    expect((await svc.updatePrefs(user, { tourSeen: true })).prefs.tourSeen).toBe(true);
    expect((await svc.getPrefs(user)).prefs.tourSeen).toBe(true);
    expect((await svc.getPrefs(other)).prefs.tourSeen).toBe(false);
    await expect(svc.updatePrefs(user, { tourSeen: 'yes' })).rejects.toThrow('不合法');
  });

  it('迁移幂等：无列加列，有列跳过', async () => {
    const mk = (c: number) => {
      const sql: string[] = [];
      return { sql, query: async (s: string) => { sql.push(s); return [{ c }]; } };
    };
    const fresh = mk(0);
    await new TourSeen1738900000000().up(fresh as any);
    expect(fresh.sql.some((s) => s.includes('ADD COLUMN tour_seen'))).toBe(true);
    const again = mk(1);
    await new TourSeen1738900000000().up(again as any);
    expect(again.sql.some((s) => s.includes('ADD COLUMN'))).toBe(false);
  });
});
