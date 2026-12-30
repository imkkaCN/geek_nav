import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';
import { Server } from './content.entity';

/**
 * 监控实体：service_monitors / notify_channels / alert_configs
 * （cron_tasks / ddns_records 实体与表保留、数据不删，但功能已移除、不再注入执行）。
 * MySQL 5.7 约束同 ops.entity：utf8mb4、枚举用
 * VARCHAR、无 JSON/CHECK 列、索引只建在 user_id/server_id 等短列上。
 * 全部按用户隔离（user_id FK CASCADE），管理员无特权。
 * notify_channels.secret_enc 为 AES-256-GCM 密文（common/crypto encryptSecret），
 * select:false 且序列化只回 hasSecret，永不回传明文/密文。
 */

export type ServiceMonitorType = 'http' | 'tcp' | 'ping' | 'ssl';
export type ServiceStatus = 'up' | 'down' | 'unknown';
export type NotifyChannelType = 'webhook' | 'bark' | 'telegram' | 'email';
/** 单项告警绑定目标：server=服务器，service=服务监控，docker=容器（target_key=服务器ID:容器名）。 */
export type AlertTargetType = 'server' | 'service' | 'docker';
/** 渠道接收哪类告警：server=服务器，service=服务，both=都收（存量默认）。 */
export type NotifyChannelScope = 'server' | 'service' | 'both';
export type CronTaskStatus = 'ok' | 'error' | 'unknown';
export type DdnsStatus = 'ok' | 'error' | 'unknown';

/** 服务可用性监控：http 状态码 / tcp 连接 / ping / ssl 证书到期。 */
@Entity({ name: 'service_monitors', comment: '服务可用性监控' })
@Index('idx_service_monitors_enabled_checked', ['enabled', 'lastCheckedAt'])
@Index(['userId'])
export class ServiceMonitor {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'user_id', type: 'int', comment: '用户ID' }) userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ type: 'varchar', length: 128, comment: '监控名称' }) name: string;
  @Column({ name: 'icon_url', type: 'varchar', length: 1024, nullable: true, comment: '图标URL(空=自动favicon)' }) iconUrl: string | null;
  @Column({ type: 'varchar', length: 16, default: 'http', comment: '监控类型(http/tcp/ping/ssl)' }) type: ServiceMonitorType;
  /** http 为 URL；tcp/ping/ssl 为主机名/IP（可带端口，port 列优先） */
  @Column({ type: 'varchar', length: 1024, comment: '监控目标(URL或主机)' }) target: string;
  @Column({ type: 'int', nullable: true, comment: '监控端口' }) port: number | null;
  @Column({ name: 'interval_sec', type: 'int', default: 60, comment: '检查间隔(秒)' }) intervalSec: number;
  @Column({ type: 'tinyint', width: 1, default: 1, comment: '是否启用(1启用/0停用)' }) enabled: boolean;
  /** 公开状态页开关：默认关；开了才出现在免登录 /status 与页脚徽章（不暴露 target） */
  @Column({ name: 'is_public', type: 'tinyint', width: 1, default: 0, comment: '是否公开到状态页(1公开/0私有,默认私有)' }) isPublic: boolean;
  @Column({ name: 'group_name', type: 'varchar', length: 64, nullable: true, comment: '状态页分组名(空=未分组)' }) groupName: string | null;
  @Column({ name: 'sort_order', type: 'int', default: 0, comment: '排序权重(小在前)' }) sortOrder: number;
  @Column({ name: 'last_status', type: 'varchar', length: 16, default: 'unknown', comment: '最近状态(up正常/down不可用/unknown未知)' }) lastStatus: ServiceStatus;
  @Column({ name: 'last_latency_ms', type: 'int', nullable: true, comment: '最近延迟(毫秒)' }) lastLatencyMs: number | null;
  @Column({ name: 'last_message', type: 'varchar', length: 512, nullable: true, comment: '最近检查信息' }) lastMessage: string | null;
  @Column({ name: 'last_checked_at', type: 'datetime', precision: 6, nullable: true, comment: '最近检查时间' }) lastCheckedAt: Date | null;
  /** ssl 型：证书到期时间（检查时落库，前端算剩余天数） */
  @Column({ name: 'recent_checks', type: 'text', nullable: true, comment: '最近30次检查JSON([{ts,status,latencyMs}],信号灯圆点)' }) recentChecks: string | null;
  @Column({ name: 'ssl_expires_at', type: 'datetime', precision: 6, nullable: true, comment: 'SSL证书到期时间' }) sslExpiresAt: Date | null;
  /** 证书到期日缓存：同一服务 24 小时内不重复读证书（可用性检查不受影响） */
  @Column({ name: 'ssl_checked_at', type: 'datetime', precision: 6, nullable: true, comment: 'SSL证书最近检查时间(24小时内不重复读)' }) sslCheckedAt: Date | null;
  @Column({ name: 'ssl_checked_target', type: 'varchar', length: 512, nullable: true, comment: 'SSL证书检查目标(host:port)' }) sslCheckedTarget: string | null;
  /** 每小时聚合（状态页信号条）：[{hour,up,down,latencySum,latencyCount}]，保留最近 72 小时 */
  @Column({ name: 'hourly_checks', type: 'text', nullable: true, comment: '每小时检查聚合JSON([{hour,up,down,latencySum,latencyCount}],状态页信号条)' }) hourlyChecks: string | null;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

/**
 * 通知渠道（个人中心统一维护）：webhook（POST JSON，secret 作 Bearer 头）/
 * bark（url 为 https://api.day.app/<key> 基址，拼 /标题/内容）/
 * telegram（url 作 chat_id，secret 作 bot token）/
 * email（url 作收件邮箱，经 Resend 发信，env RESEND_API_KEY/MAIL_FROM）。
 * url 可能含 bark key，按用户自有配置原样回传供编辑；secret 只进不出。
 */
@Entity({ name: 'notify_channels', comment: '告警通知渠道' })
@Index('idx_notify_channels_user_enabled_scope', ['userId', 'enabled', 'scope'])
@Index(['userId'])
export class NotifyChannel {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'user_id', type: 'int', comment: '用户ID' }) userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ type: 'varchar', length: 128, comment: '渠道名称' }) name: string;
  @Column({ type: 'varchar', length: 16, default: 'webhook', comment: '渠道类型(webhook/bark/telegram/email)' }) type: NotifyChannelType;
  @Column({ type: 'text', comment: '渠道地址(webhook/bark基址/telegram chat_id/email收件邮箱)' }) url: string;
  @Column({ name: 'secret_enc', type: 'text', nullable: true, select: false, comment: '渠道密钥密文(AES-256-GCM)' }) secretEnc: string | null;
  @Column({ type: 'varchar', length: 16, default: 'both', comment: '告警范围(server/service/both)' }) scope: NotifyChannelScope;
  @Column({ type: 'tinyint', width: 1, default: 1, comment: '是否启用(1启用/0停用)' }) enabled: boolean;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

/** 告警配置（每用户一行，无行 = 默认 90/90/90 + 离线/服务 down 开 + SSL 提前 7 天）。 */
@Entity({ name: 'alert_configs', comment: '告警阈值配置' })
export class AlertConfig {
  @Column({ name: 'user_id', type: 'int', primary: true, comment: '用户ID' }) userId: number;
  @OneToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ name: 'cpu_threshold', type: 'int', default: 90, comment: 'CPU告警阈值(%)' }) cpuThreshold: number;
  @Column({ name: 'mem_threshold', type: 'int', default: 90, comment: '内存告警阈值(%)' }) memThreshold: number;
  @Column({ name: 'disk_threshold', type: 'int', default: 90, comment: '磁盘告警阈值(%)' }) diskThreshold: number;
  @Column({ name: 'offline_alert', type: 'tinyint', width: 1, default: 1, comment: '是否开启离线告警(1是/0否)' }) offlineAlert: boolean;
  @Column({ name: 'service_down_alert', type: 'tinyint', width: 1, default: 1, comment: '是否开启服务不可用告警(1是/0否)' }) serviceDownAlert: boolean;
  /** SSL 证书提前告警天数（0=关 SSL 到期告警） */
  @Column({ name: 'server_global_enabled', type: 'tinyint', width: 1, default: 1, comment: '服务器全局告警开关(1开/0关,关不影响单项绑定)' }) serverGlobalEnabled: boolean;
  @Column({ name: 'service_global_enabled', type: 'tinyint', width: 1, default: 1, comment: '服务全局告警开关(1开/0关,关不影响单项绑定)' }) serviceGlobalEnabled: boolean;
  @Column({ name: 'ssl_expiry_days', type: 'int', default: 7, comment: 'SSL证书提前告警天数(0关闭)' }) sslExpiryDays: number;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

export const ALERT_DEFAULTS = {
  cpuThreshold: 90, memThreshold: 90, diskThreshold: 90,
  offlineAlert: true, serviceDownAlert: true, sslExpiryDays: 7,
  serverGlobalEnabled: true, serviceGlobalEnabled: true,
} as const;

/**
 * 单项告警绑定：某台服务器 / 某个服务监控 / 某个容器单独选通道+规则。
 * 无绑定（或停用）= 走全局 alert_configs + 渠道 scope（存量行为不变）；
 * 有绑定 = 只发 channel_ids 里的渠道（忽略 scope），规则列为 NULL 的字段
 * 回落全局值。channel_ids 逗号分隔（MySQL 5.7 无 JSON 列约定）。
 * target_key：server/service 为对应 id 字符串；docker 为「服务器ID:容器名」
 * （容器名比容器 id 稳定，重建不丢绑定）。用户隔离 + 服务器/服务删除级联清绑定。
 */
@Entity({ name: 'alert_bindings', comment: '单项告警绑定(通道与规则)' })
@Index('uq_alert_bindings_user_target', ['userId', 'targetType', 'targetKey'], { unique: true })
@Index('idx_alert_bindings_user_type', ['userId', 'targetType'])
export class AlertBinding {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'user_id', type: 'int', comment: '用户ID' }) userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ name: 'target_type', type: 'varchar', length: 16, comment: '目标类型(server服务器/service服务/docker容器)' }) targetType: AlertTargetType;
  @Column({ name: 'target_key', type: 'varchar', length: 191, comment: '目标键(server/service为ID,docker为服务器ID:容器名)' }) targetKey: string;
  @Column({ name: 'target_name', type: 'varchar', length: 255, nullable: true, comment: '目标显示名(保存时快照)' }) targetName: string | null;
  @Column({ name: 'server_id', type: 'int', nullable: true, comment: '所属服务器ID(server/docker目标)' }) serverId: number | null;
  @ManyToOne(() => Server, { onDelete: 'CASCADE', nullable: true }) @JoinColumn({ name: 'server_id' }) server: Server | null;
  @Column({ name: 'service_id', type: 'int', nullable: true, comment: '服务监控ID(service目标)' }) serviceId: number | null;
  @ManyToOne(() => ServiceMonitor, { onDelete: 'CASCADE', nullable: true }) @JoinColumn({ name: 'service_id' }) service: ServiceMonitor | null;
  @Column({ name: 'channel_ids', type: 'varchar', length: 512, default: '', comment: '通知渠道ID列表(逗号分隔)' }) channelIds: string;
  @Column({ type: 'tinyint', width: 1, default: 1, comment: '是否启用(1启用/0停用,停用回落全局)' }) enabled: boolean;
  // 服务器规则（NULL=回落全局 alert_configs）
  @Column({ name: 'cpu_threshold', type: 'int', nullable: true, comment: 'CPU告警阈值(%)(空=用全局)' }) cpuThreshold: number | null;
  @Column({ name: 'mem_threshold', type: 'int', nullable: true, comment: '内存告警阈值(%)(空=用全局)' }) memThreshold: number | null;
  @Column({ name: 'disk_threshold', type: 'int', nullable: true, comment: '磁盘告警阈值(%)(空=用全局)' }) diskThreshold: number | null;
  @Column({ name: 'offline_alert', type: 'tinyint', width: 1, nullable: true, comment: '是否开启离线告警(1是/0否,空=用全局)' }) offlineAlert: boolean | null;
  // 服务规则（NULL=回落全局）
  @Column({ name: 'service_down_alert', type: 'tinyint', width: 1, nullable: true, comment: '是否开启服务不可用告警(1是/0否,空=用全局)' }) serviceDownAlert: boolean | null;
  @Column({ name: 'ssl_expiry_days', type: 'int', nullable: true, comment: 'SSL证书提前告警天数(0关闭,空=用全局)' }) sslExpiryDays: number | null;
  // Docker 规则（无全局对应，NULL 按默认开处理）
  @Column({ name: 'container_stopped_alert', type: 'tinyint', width: 1, nullable: true, comment: '是否开启容器停止告警(1是/0否)' }) containerStoppedAlert: boolean | null;
  @Column({ name: 'container_unhealthy_alert', type: 'tinyint', width: 1, nullable: true, comment: '是否开启容器不健康告警(1是/0否)' }) containerUnhealthyAlert: boolean | null;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

/** 定时任务（功能已移除：实体/表保留、数据不删，不再注入或执行）。 */
@Entity({ name: 'cron_tasks', comment: '定时任务(功能已移除,保留数据)' })
@Index(['userId'])
@Index(['serverId'])
export class CronTask {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'user_id', type: 'int', comment: '用户ID' }) userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ name: 'server_id', type: 'int', comment: '服务器ID' }) serverId: number;
  @ManyToOne(() => Server, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'server_id' }) server: Server;
  @Column({ type: 'varchar', length: 128, comment: '任务名称' }) name: string;
  @Column({ type: 'text', comment: '执行命令' }) command: string;
  @Column({ name: 'interval_minutes', type: 'int', default: 60, comment: '执行间隔(分钟)' }) intervalMinutes: number;
  @Column({ type: 'tinyint', width: 1, default: 1, comment: '是否启用(1启用/0停用)' }) enabled: boolean;
  @Column({ name: 'last_run_at', type: 'datetime', precision: 6, nullable: true, comment: '最近执行时间' }) lastRunAt: Date | null;
  @Column({ name: 'last_status', type: 'varchar', length: 16, default: 'unknown', comment: '最近执行状态(ok/error/unknown)' }) lastStatus: CronTaskStatus;
  /** stdout+stderr 合并截断（应用层限长），不存凭据 */
  @Column({ name: 'last_output', type: 'text', nullable: true, comment: '最近执行输出(截断)' }) lastOutput: string | null;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

/** DDNS（功能已移除：实体/表保留、数据不删，不再注入或执行）。 */
@Entity({ name: 'ddns_records', comment: 'DDNS记录(功能已移除,保留数据)' })
@Index(['userId'])
export class DdnsRecord {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'user_id', type: 'int', comment: '用户ID' }) userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ type: 'varchar', length: 128, comment: '记录名称' }) name: string;
  @Column({ type: 'varchar', length: 255, comment: '域名' }) domain: string;
  @Column({ name: 'url_template', type: 'text', comment: 'DDNS更新URL模板' }) urlTemplate: string;
  @Column({ type: 'tinyint', width: 1, default: 1, comment: '是否启用(1启用/0停用)' }) enabled: boolean;
  @Column({ name: 'last_ip', type: 'varchar', length: 64, nullable: true, comment: '最近解析IP' }) lastIp: string | null;
  @Column({ name: 'last_status', type: 'varchar', length: 16, default: 'unknown', comment: '最近更新状态(ok/error/unknown)' }) lastStatus: DdnsStatus;
  @Column({ name: 'last_checked_at', type: 'datetime', precision: 6, nullable: true, comment: '最近检查时间' }) lastCheckedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}
