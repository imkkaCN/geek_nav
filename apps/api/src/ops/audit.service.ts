import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog, AuditResult } from '../entities';

/** 写操作审计落库。detail 调用方保证脱敏（不含凭据/Token/命令中的秘密）；审计失败不阻断主流程但打日志。 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  constructor(@InjectRepository(AuditLog) private logs: Repository<AuditLog>) {}

  async record(e: {
    userId: number | null; action: string; targetType: string; targetId?: string | null;
    serverId?: number | null; result: AuditResult; detail?: string | null; ip?: string | null;
  }) {
    try {
      await this.logs.save(this.logs.create({
        userId: e.userId, action: e.action.slice(0, 64), targetType: e.targetType.slice(0, 32),
        targetId: e.targetId?.slice(0, 128) ?? null, serverId: e.serverId ?? null,
        result: e.result, detail: e.detail?.slice(0, 512) ?? null, ip: e.ip?.slice(0, 64) ?? null,
      }));
    } catch (err: any) {
      this.logger.warn(`audit write failed action=${e.action}: ${err?.message}`);
    }
  }

  async listForUser(userId: number, limit = 100) {
    const rows = await this.logs.find({ where: { userId }, order: { id: 'DESC' }, take: Math.min(limit, 200) });
    return rows.map((r) => ({
      id: r.id, action: r.action, targetType: r.targetType, targetId: r.targetId,
      serverId: r.serverId, result: r.result, detail: r.detail, createdAt: r.createdAt,
    }));
  }
}
