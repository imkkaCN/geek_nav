import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';

/**
 * 内置 AI 助手的用户级模型配置：一人一份。
 * Key 只存 MASTER_KEY 加密的密文（select:false，接口永不回传明文/密文），
 * key_last4 仅用于掩码展示（sk-…后4位），不含其余字符。
 */
@Entity({ name: 'ai_model_configs', comment: 'AI助手模型配置(用户级)' })
@Index('UQ_ai_model_configs_owner', ['ownerId'], { unique: true })
export class AiModelConfig {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'owner_id', type: 'int', comment: '所有者用户ID' }) ownerId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'owner_id' }) owner: User;
  /** 预设标识：doubao/deepseek/siliconflow/gemini/openrouter/custom */
  @Column({ type: 'varchar', length: 32, comment: '服务商预设标识' }) provider: string;
  @Column({ name: 'base_url', type: 'varchar', length: 512, comment: 'OpenAI兼容接口地址' }) baseUrl: string;
  @Column({ type: 'varchar', length: 255, comment: '模型名' }) model: string;
  /** AES-256-GCM 密文（v1:iv:tag:ct），MASTER_KEY 加密 */
  @Column({ name: 'api_key_enc', type: 'text', select: false, comment: '模型Key密文(AES-256-GCM)' }) apiKeyEnc: string;
  @Column({ name: 'key_last4', type: 'varchar', length: 8, comment: 'Key后4位(掩码展示用)' }) keyLast4: string;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

/**
 * AI 助手待确认写动作：模型提出的写操作先落这里（pending），
 * 用户在前端确认卡点确认后才执行；确认前不写任何业务数据。
 * payload 为已清洗的工具调用 JSON（只含五类资源写操作）。
 */
@Entity({ name: 'ai_pending_actions', comment: 'AI助手待确认写动作' })
@Index(['ownerId', 'createdAt'])
export class AiPendingAction {
  @PrimaryColumn({ type: 'varchar', length: 36, comment: '动作ID(UUID)' }) id: string;
  @Column({ name: 'owner_id', type: 'int', comment: '所有者用户ID' }) ownerId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'owner_id' }) owner: User;
  /** pending 待确认 / done 已执行 / cancelled 已取消 */
  @Column({ type: 'varchar', length: 16, default: 'pending', comment: '状态(pending/done/cancelled)' }) status: string;
  @Column({ type: 'varchar', length: 255, comment: '动作摘要' }) summary: string;
  // MySQL 迁移建 MEDIUMTEXT；实体 text 兼容 SQLite
  @Column({ type: 'text', comment: '工具调用JSON' }) payload: string;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}
