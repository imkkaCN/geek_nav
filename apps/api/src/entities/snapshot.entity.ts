import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { User } from './user.entity';

/**
 * 写前快照：token 批量写入/整理/删除前自动存受影响资源的 JSON 全量，
 * 整理错了可在界面一键恢复。保留最近 N 份（SNAPSHOT_KEEP，默认 20/用户）。
 * 恢复/删除快照只允许登录会话，API token 无权（防 AI 把兜底也删了）。
 */
@Entity({ name: 'api_snapshots', comment: '写前快照(恢复兜底)' })
@Index(['ownerId', 'createdAt'])
export class ApiSnapshot {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'owner_id', type: 'int', comment: '所有者用户ID' }) ownerId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'owner_id' }) owner: User;
  /** bookmarks/notes/prompts/skills/todos/all */
  @Column({ type: 'varchar', length: 32, comment: '资源类型' }) resource: string;
  @Column({ type: 'varchar', length: 255, comment: '操作摘要' }) label: string;
  @Column({ name: 'token_name', type: 'varchar', length: 128, nullable: true, comment: '来源令牌名(空为会话操作)' }) tokenName: string | null;
  // MySQL 迁移建 MEDIUMTEXT；实体 text 兼容 SQLite
  @Column({ type: 'text', comment: '快照JSON' }) data: string;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
}

/** 批量导入幂等记录：同用户同 Idempotency-Key 重复提交返回第一次结果，不重复创建。 */
@Entity({ name: 'idempotency_records', comment: '批量导入幂等记录' })
@Unique(['ownerId', 'key'])
@Index(['ownerId', 'createdAt'])
export class IdempotencyRecord {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'owner_id', type: 'int', comment: '所有者用户ID' }) ownerId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'owner_id' }) owner: User;
  @Column({ name: 'idem_key', type: 'varchar', length: 191, comment: '幂等键' }) key: string;
  @Column({ type: 'varchar', length: 128, comment: '接口路径' }) path: string;
  @Column({ type: 'text', comment: '第一次响应JSON' }) response: string;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
}
