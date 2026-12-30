import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Todo } from '../entities';
import { NezhaService } from '../nezha/nezha.service';

/** 与监控 checker 同节拍（30s）：到期提醒最多晚半分钟，足够。 */
export const TODO_REMINDER_INTERVAL_MS = 30_000;

/** 提醒触发时刻 = 截止时间 - 提前量；无截止/未设提醒返回 null。 */
export function todoRemindAt(todo: Pick<Todo, 'dueAt' | 'remindBeforeMin'>): Date | null {
  if (!todo.dueAt || todo.remindBeforeMin == null) return null;
  const due = new Date(todo.dueAt).getTime();
  if (!Number.isFinite(due)) return null;
  return new Date(due - todo.remindBeforeMin * 60_000);
}

const fmt = (d: Date) => d.toLocaleString('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
});

/**
 * 待办到期提醒：定时扫未完成、私有、设了提醒且未发送的待办，
 * 到触发时刻经本人全部启用告警通道发送（notifyUser 不分 scope，待办不属于服务器/服务）。
 * 发送尝试过（有可用通道）才记 reminded_at 防重复；无通道不记，补好通道后下一轮补发。
 * 已完成不发；公共待办无 owner 不发。
 */
@Injectable()
export class TodoReminderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TodoReminderService.name);
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(
    @InjectRepository(Todo) private todos: Repository<Todo>,
    @Optional() private nezha?: NezhaService,
    @Optional() private cfg?: ConfigService,
  ) {}

  onModuleInit() {
    if (this.cfg?.get<string>('TODO_REMINDER_DISABLED') === 'true') {
      this.logger.log('todo reminder disabled by TODO_REMINDER_DISABLED');
      return;
    }
    this.timer = setInterval(() => {
      this.tick().catch((e) =>
        this.logger.warn(`todo reminder tick failed: ${String(e?.message ?? e).slice(0, 200)}`));
    }, TODO_REMINDER_INTERVAL_MS);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** 一轮检查，返回本轮实际发送数。防重入，单条失败不拖垮整轮。 */
  async tick(now = new Date()): Promise<{ sent: number; skipped?: boolean }> {
    if (this.ticking) return { sent: 0, skipped: true };
    if (!this.nezha) return { sent: 0 };
    this.ticking = true;
    try {
      const rows = await this.todos.find({ where: { visibility: 'private' } });
      let sent = 0;
      for (const todo of rows) {
        try {
          if (todo.ownerId == null || todo.done || todo.remindedAt) continue;
          const at = todoRemindAt(todo);
          if (!at || at.getTime() > now.getTime()) continue;
          const due = new Date(todo.dueAt as Date);
          const overdue = due.getTime() <= now.getTime();
          const title = overdue ? `待办到期：${todo.title}` : `待办即将到期：${todo.title}`;
          const body = [
            `截止时间：${fmt(due)}${overdue ? '（已到期）' : ''}`,
            todo.description?.trim() ? `描述：${todo.description.trim()}` : '',
          ].filter(Boolean).join('\n');
          const res = await this.nezha.notifyUser(todo.ownerId, title, body);
          if (res.attempted > 0) {
            todo.remindedAt = now;
            await this.todos.save(todo);
            sent++;
          }
        } catch (e: any) {
          this.logger.warn(`todo reminder #${todo.id} failed: ${String(e?.message ?? e).slice(0, 200)}`);
        }
      }
      return { sent };
    } finally {
      this.ticking = false;
    }
  }
}
