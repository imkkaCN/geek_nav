import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';
import { Server } from './content.entity';

/**
 * 第三阶段实体：user_features / user_avatars / monitor_metrics / server_status /
 * compose_stacks / audit_logs。MySQL 5.7 约束：utf8mb4、枚举用 VARCHAR、无 JSON/CHECK
 * 列（结构化附加数据存 TEXT 里的 JSON 字符串，应用层解析）、索引字符串列 ≤191。
 * 凭据类字段不在此出现：服务器凭据仍只在 servers 的 *_enc 列（AES-256-GCM）。
 */

export const FEATURE_KEYS = ['docker', 'monitor', 'prompts', 'skills', 'notes', 'todos', 'terminal'] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];
/** 默认开关：与前端 settings 默认一致；terminal 涉及远程执行，默认关。 */
export const FEATURE_DEFAULTS: Record<FeatureKey, boolean> = {
  docker: true, monitor: true, prompts: true, skills: true, notes: true, todos: true, terminal: false,
};

/** 功能开关按用户存取（菜单显隐 + ops 接口服务端校验依据）；无行 = 用默认值。 */
@Entity({ name: 'user_features', comment: '用户功能开关' })
@Index(['userId', 'featureKey'], { unique: true })
export class UserFeature {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'user_id', type: 'int', comment: '用户ID' }) userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ name: 'feature_key', type: 'varchar', length: 32, comment: '功能键(docker/monitor/prompts/skills/notes/todos/terminal)' }) featureKey: FeatureKey;
  @Column({ type: 'tinyint', width: 1, default: 1, comment: '是否启用(1启用/0停用)' }) enabled: boolean;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

/** 头像文件元数据（图片落 UPLOAD_DIR 文件存储，DB 只存 file_path 链接，2026-12-24 定版）。 */
@Entity({ name: 'user_avatars', comment: '用户头像文件元数据' })
export class UserAvatar {
  @Column({ name: 'user_id', type: 'int', primary: true, comment: '用户ID' }) userId: number;
  @OneToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ type: 'varchar', length: 32, comment: '文件MIME类型' }) mime: string;
  @Column({ type: 'int', comment: '文件大小(字节)' }) size: number;
  @Column({ type: 'int', nullable: true, comment: '图片宽度(像素)' }) width: number | null;
  @Column({ type: 'int', nullable: true, comment: '图片高度(像素)' }) height: number | null;
  @Column({ name: 'file_path', type: 'varchar', length: 512, comment: '头像文件存储相对路径' }) filePath: string;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

export type MetricSource = 'agent' | 'ssh';

/** 监控历史点（agent 上报 / SSH 采集落库）；最新值同时进 Redis，摘要进 server_status。 */
@Entity({ name: 'monitor_metrics', comment: '监控原始指标' })
@Index(['serverId', 'ts'])
export class MonitorMetric {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'server_id', type: 'int', comment: '服务器ID' }) serverId: number;
  @ManyToOne(() => Server, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'server_id' }) server: Server;
  @Column({ type: 'datetime', precision: 6, comment: '指标采集时间' }) ts: Date;
  @Column({ type: 'varchar', length: 16, default: 'agent', comment: '采集来源(agent上报/ssh采集)' }) source: MetricSource;
  @Column({ name: 'cpu_pct', type: 'double', nullable: true, comment: 'CPU使用率(%)' }) cpuPct: number | null;
  @Column({ name: 'mem_used_mb', type: 'int', nullable: true, comment: '内存已用(MB)' }) memUsedMb: number | null;
  @Column({ name: 'mem_total_mb', type: 'int', nullable: true, comment: '内存总量(MB)' }) memTotalMb: number | null;
  @Column({ name: 'disk_used_mb', type: 'int', nullable: true, comment: '磁盘已用(MB)' }) diskUsedMb: number | null;
  @Column({ name: 'disk_total_mb', type: 'int', nullable: true, comment: '磁盘总量(MB)' }) diskTotalMb: number | null;
  @Column({ type: 'double', nullable: true, comment: '1分钟负载' }) load1: number | null;
  @Column({ type: 'double', nullable: true, comment: '5分钟负载' }) load5: number | null;
  @Column({ type: 'double', nullable: true, comment: '15分钟负载' }) load15: number | null;
  @Column({ name: 'net_rx_bytes', type: 'bigint', nullable: true, comment: '累计接收字节(计数器)' }) netRxBytes: string | null;
  @Column({ name: 'net_tx_bytes', type: 'bigint', nullable: true, comment: '累计发送字节(计数器)' }) netTxBytes: string | null;
  @Column({ name: 'uptime_sec', type: 'int', nullable: true, comment: '开机时长(秒)' }) uptimeSec: number | null;
  /** 附加指标 JSON 字符串（如 hostname/cpuCores/disks[]），不用 JSON 列（5.7 兼容约定） */
  @Column({ type: 'text', nullable: true, comment: '附加指标JSON字符串' }) extra: string | null;
}

/** 每台服务器一行状态摘要：列表页不用扫历史表；last_error 只存友好错误码/简述，不存凭据。 */
@Entity({ name: 'server_status', comment: '服务器状态摘要' })
export class ServerStatusSummary {
  @Column({ name: 'server_id', type: 'int', primary: true, comment: '服务器ID' }) serverId: number;
  @OneToOne(() => Server, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'server_id' }) server: Server;
  @Column({ type: 'varchar', length: 16, default: 'unknown', comment: '状态(online在线/offline离线/unknown未知)' }) status: 'online' | 'offline' | 'unknown';
  @Column({ name: 'cpu_pct', type: 'double', nullable: true, comment: 'CPU使用率(%)' }) cpuPct: number | null;
  @Column({ name: 'mem_pct', type: 'double', nullable: true, comment: '内存使用率(%)' }) memPct: number | null;
  @Column({ name: 'disk_pct', type: 'double', nullable: true, comment: '磁盘使用率(%)' }) diskPct: number | null;
  @Column({ type: 'double', nullable: true, comment: '1分钟负载' }) load1: number | null;
  @Column({ name: 'uptime_sec', type: 'int', nullable: true, comment: '开机时长(秒)' }) uptimeSec: number | null;
  @Column({ name: 'container_running', type: 'int', nullable: true, comment: '运行中容器数' }) containerRunning: number | null;
  @Column({ name: 'container_total', type: 'int', nullable: true, comment: '容器总数' }) containerTotal: number | null;
  @Column({ name: 'last_error', type: 'varchar', length: 255, nullable: true, comment: '最近错误简述(脱敏)' }) lastError: string | null;
  @Column({ name: 'last_seen_at', type: 'datetime', precision: 6, nullable: true, comment: '最近上报/在线时间' }) lastSeenAt: Date | null;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

export type ComposeSource = 'labels' | 'scan' | 'both';

/**
 * Compose 发现结果缓存：容器 labels 与目录扫描合并后落库。
 * 写操作（部署）只接受本表 id，working_dir/config_files 以发现结果为准，
 * 不接受请求里任意路径，避免把部署接口变成任意命令执行。
 * dir_hash = sha256(working_dir)，唯一键避开 varchar(512) 索引超长。
 */
@Entity({ name: 'compose_stacks', comment: 'Compose项目发现缓存' })
@Index(['serverId', 'dirHash'], { unique: true })
export class ComposeStack {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'server_id', type: 'int', comment: '服务器ID' }) serverId: number;
  @ManyToOne(() => Server, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'server_id' }) server: Server;
  @Column({ type: 'varchar', length: 128, comment: 'Compose项目名' }) name: string;
  @Column({ name: 'working_dir', type: 'varchar', length: 512, comment: 'Compose项目工作目录' }) workingDir: string;
  @Column({ name: 'dir_hash', type: 'varchar', length: 64, comment: '工作目录SHA-256哈希(唯一键用)' }) dirHash: string;
  /** 逗号分隔的 compose 文件绝对路径（labels 原样或扫描发现） */
  @Column({ name: 'config_files', type: 'text', nullable: true, comment: 'Compose文件路径(逗号分隔)' }) configFiles: string | null;
  @Column({ type: 'varchar', length: 16, default: 'labels', comment: '发现来源(labels/scan/both)' }) source: ComposeSource;
  /** 服务名 JSON 数组字符串 */
  @Column({ type: 'text', nullable: true, comment: '服务名JSON数组字符串' }) services: string | null;
  @Column({ name: 'discovered_at', type: 'datetime', precision: 6, comment: '最近发现时间' }) discoveredAt: Date;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

export type AuditResult = 'ok' | 'denied' | 'error' | 'disabled';

/** 写操作/终端/部署审计：谁、何时、对哪台服务器的什么目标、结果。detail 必须脱敏（不写凭据/命令原文中的秘密）。 */
@Entity({ name: 'audit_logs', comment: '写操作审计日志' })
@Index('idx_audit_user_id', ['userId', 'id'])
@Index(['userId', 'createdAt'])
@Index(['action', 'createdAt'])
export class AuditLog {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'user_id', type: 'int', nullable: true, comment: '用户ID' }) userId: number | null;
  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true }) @JoinColumn({ name: 'user_id' }) user: User | null;
  @Column({ type: 'varchar', length: 64, comment: '操作动作' }) action: string;
  @Column({ name: 'target_type', type: 'varchar', length: 32, comment: '操作目标类型' }) targetType: string;
  @Column({ name: 'target_id', type: 'varchar', length: 128, nullable: true, comment: '操作目标ID' }) targetId: string | null;
  @Column({ name: 'server_id', type: 'int', nullable: true, comment: '服务器ID' }) serverId: number | null;
  @Column({ type: 'varchar', length: 16, comment: '操作结果(ok/denied/error/disabled)' }) result: AuditResult;
  @Column({ type: 'varchar', length: 512, nullable: true, comment: '详情(脱敏)' }) detail: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true, comment: '操作来源IP' }) ip: string | null;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
}

/**
 * 监控数据保留策略（2026-12-24）：原始点不无限存——
 * monitor_metrics 原始（默认 7 天）→ monitor_metrics_5m 5 分钟聚合（默认 30 天）
 * → monitor_metrics_1h 1 小时聚合（默认 365 天），定时任务先聚合后分批清理
 * （src/ops/retention.service.ts）。保留期每用户一份 monitor_retention_configs，
 * 无行 = 默认值；清理按服务器 owner 的配置执行。
 * 聚合口径：各指标取 bucket 内平均，net_rx/tx 是累计计数器取最大值，
 * 速率由 bucket 内首末样本差分（计数器回绕/重启则为 null，不编造）。
 */
abstract class MonitorMetricAggBase {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'server_id', type: 'int', comment: '服务器ID' }) serverId: number;
  @Column({ name: 'bucket_ts', type: 'datetime', precision: 6, comment: '聚合桶起始时间' }) bucketTs: Date;
  @Column({ type: 'int', default: 0, comment: '桶内样本数' }) samples: number;
  @Column({ name: 'cpu_pct_avg', type: 'double', nullable: true, comment: 'CPU使用率平均值(%)' }) cpuPctAvg: number | null;
  @Column({ name: 'mem_used_mb_avg', type: 'double', nullable: true, comment: '内存已用平均值(MB)' }) memUsedMbAvg: number | null;
  @Column({ name: 'mem_total_mb_avg', type: 'double', nullable: true, comment: '内存总量平均值(MB)' }) memTotalMbAvg: number | null;
  @Column({ name: 'disk_used_mb_avg', type: 'double', nullable: true, comment: '磁盘已用平均值(MB)' }) diskUsedMbAvg: number | null;
  @Column({ name: 'disk_total_mb_avg', type: 'double', nullable: true, comment: '磁盘总量平均值(MB)' }) diskTotalMbAvg: number | null;
  @Column({ name: 'load1_avg', type: 'double', nullable: true, comment: '1分钟负载平均值' }) load1Avg: number | null;
  @Column({ name: 'load5_avg', type: 'double', nullable: true, comment: '5分钟负载平均值' }) load5Avg: number | null;
  @Column({ name: 'load15_avg', type: 'double', nullable: true, comment: '15分钟负载平均值' }) load15Avg: number | null;
  @Column({ name: 'net_rx_bytes_max', type: 'bigint', nullable: true, comment: '累计接收字节最大值(计数器)' }) netRxBytesMax: string | null;
  @Column({ name: 'net_tx_bytes_max', type: 'bigint', nullable: true, comment: '累计发送字节最大值(计数器)' }) netTxBytesMax: string | null;
  @Column({ name: 'net_rx_bps_avg', type: 'double', nullable: true, comment: '接收速率平均值(B/s)' }) netRxBpsAvg: number | null;
  @Column({ name: 'net_tx_bps_avg', type: 'double', nullable: true, comment: '发送速率平均值(B/s)' }) netTxBpsAvg: number | null;
}

/** 5 分钟聚合点：由原始点聚合，唯一键 (server_id, bucket_ts) 保证重跑幂等。 */
@Entity({ name: 'monitor_metrics_5m', comment: '监控5分钟聚合指标' })
@Index(['serverId', 'bucketTs'], { unique: true })
export class MonitorMetric5m extends MonitorMetricAggBase {
  @ManyToOne(() => Server, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'server_id' }) server: Server;
}

/** 1 小时聚合点：由 5 分钟聚合再聚合（按样本数加权），唯一键保证重跑幂等。 */
@Entity({ name: 'monitor_metrics_1h', comment: '监控1小时聚合指标' })
@Index(['serverId', 'bucketTs'], { unique: true })
export class MonitorMetric1h extends MonitorMetricAggBase {
  @ManyToOne(() => Server, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'server_id' }) server: Server;
}

/** 每用户一份监控保留期配置（天）；无行 = 默认 原始7 / 5分钟30 / 1小时365。 */
@Entity({ name: 'monitor_retention_configs', comment: '监控数据保留期配置(每用户一份)' })
export class MonitorRetentionConfig {
  @Column({ name: 'user_id', type: 'int', primary: true, comment: '用户ID' }) userId: number;
  @OneToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ name: 'raw_days', type: 'int', default: 7, comment: '原始指标保留天数' }) rawDays: number;
  @Column({ name: 'm5_days', type: 'int', default: 30, comment: '5分钟聚合保留天数' }) m5Days: number;
  @Column({ name: 'h1_days', type: 'int', default: 365, comment: '1小时聚合保留天数' }) h1Days: number;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}
