/**
 * 待办到期提醒：到触发时刻经告警通道发送、只发一次、完成后不发、
 * 无可用通道不记已发（补好后补发）、改截止/提前量重置已发标记。
 */
import { TodoReminderService, todoRemindAt } from '../src/content/todo-reminder.service';
import { ContentService } from '../src/content/content.service';
import { fakeRepo, user } from './fake-repo';

const NOW = new Date('2026-12-30T12:00:00.000Z');
const row = (extra: any = {}) => ({
  id: 1, title: '交报告', description: '季度汇总', visibility: 'private', ownerId: 2,
  done: false, dueAt: new Date('2026-12-30T13:00:00.000Z'),
  remindBeforeMin: 60, remindedAt: null, priority: 'normal', sort: 0, ...extra,
});

function setup(rows: any[], attempted = 1) {
  const todos = fakeRepo(rows);
  const calls: any[] = [];
  const nezha = {
    notifyUser: async (userId: number, title: string, body: string) => {
      calls.push({ userId, title, body });
      return { attempted, okCount: attempted, results: [] };
    },
  };
  const svc = new TodoReminderService(todos as any, nezha as any);
  return { svc, todos, calls };
}

describe('todo reminder', () => {
  it('todoRemindAt：截止减提前量；无截止/未设提醒为 null', () => {
    expect(todoRemindAt(row())?.toISOString()).toBe('2026-12-30T12:00:00.000Z');
    expect(todoRemindAt(row({ remindBeforeMin: 0 }))?.toISOString()).toBe('2026-12-30T13:00:00.000Z');
    expect(todoRemindAt(row({ remindBeforeMin: null }))).toBeNull();
    expect(todoRemindAt(row({ dueAt: null }))).toBeNull();
  });

  it('到触发时刻发送并记已发；下一轮不重复发', async () => {
    const { svc, todos, calls } = setup([row()]);
    expect((await svc.tick(NOW)).sent).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].userId).toBe(2);
    expect(calls[0].title).toContain('交报告');
    expect(todos.rows[0].remindedAt).toEqual(NOW);
    expect((await svc.tick(new Date(NOW.getTime() + 60_000))).sent).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it('未到触发时刻不发；已完成不发；公共/未设提醒不发', async () => {
    const { svc, calls } = setup([
      row({ id: 1, remindBeforeMin: 10 }), // 12:50 才触发
      row({ id: 2, done: true }),
      row({ id: 3, visibility: 'public', ownerId: null }),
      row({ id: 4, remindBeforeMin: null }),
      row({ id: 5, dueAt: null }),
    ]);
    expect((await svc.tick(NOW)).sent).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('到期时提醒（提前量 0）与逾期补发标题', async () => {
    const { svc, calls } = setup([
      row({ id: 1, dueAt: NOW, remindBeforeMin: 0 }),
    ]);
    expect((await svc.tick(NOW)).sent).toBe(1);
    expect(calls[0].title).toContain('待办到期');
  });

  it('无可用通道不记已发，通道补好后下一轮补发', async () => {
    const rows = [row()];
    const first = setup(rows, 0);
    expect((await first.svc.tick(NOW)).sent).toBe(0);
    expect(rows[0].remindedAt).toBeNull();
    const second = setup(rows, 1);
    expect((await second.svc.tick(NOW)).sent).toBe(1);
    expect(rows[0].remindedAt).toEqual(NOW);
  });

  it('改截止时间/提前量重置已发标记，只改标题不重置', async () => {
    const todos = fakeRepo([row({ remindedAt: NOW })]);
    const svc = new ContentService(
      fakeRepo() as any, fakeRepo() as any, fakeRepo() as any, todos as any,
      fakeRepo() as any, fakeRepo() as any, fakeRepo() as any,
    );
    await svc.update('todo', user, 1, { title: '交年报' });
    expect(todos.rows[0].remindedAt).toEqual(NOW);
    await svc.update('todo', user, 1, { dueAt: '2026-12-31T13:00:00.000Z' });
    expect(todos.rows[0].remindedAt).toBeNull();
    todos.rows[0].remindedAt = NOW;
    await svc.update('todo', user, 1, { remindBeforeMin: 10 });
    expect(todos.rows[0].remindedAt).toBeNull();
    expect(todos.rows[0].remindBeforeMin).toBe(10);
    // 清空提醒
    await svc.update('todo', user, 1, { remindBeforeMin: null, dueAt: null });
    expect(todos.rows[0].remindBeforeMin).toBeNull();
    expect(todos.rows[0].dueAt).toBeNull();
  });
});
