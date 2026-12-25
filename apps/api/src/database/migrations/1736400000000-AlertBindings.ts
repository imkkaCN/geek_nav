import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 单项告警绑定（2026-12-24）：alert_bindings 表——服务器/服务/容器各自
 * 选通道+规则；无绑定走全局 alert_configs + 渠道 scope（存量不变）。
 * 邮件通道复用 notify_channels（type=email，url=收件邮箱），无需改表结构，
 * 只更新列注释。幂等：CREATE TABLE IF NOT EXISTS，兼容 synchronize 环境。
 * MySQL 5.7：utf8mb4、VARCHAR 枚举、无 JSON/CHECK、中文表/字段注释。
 */
export const ALERT_BINDINGS_SQL = `CREATE TABLE IF NOT EXISTS alert_bindings (
  id INT NOT NULL AUTO_INCREMENT COMMENT '主键',
  user_id INT NOT NULL COMMENT '用户ID',
  target_type VARCHAR(16) NOT NULL COMMENT '目标类型(server服务器/service服务/docker容器)',
  target_key VARCHAR(191) NOT NULL COMMENT '目标键(server/service为ID,docker为服务器ID:容器名)',
  target_name VARCHAR(255) NULL COMMENT '目标显示名(保存时快照)',
  server_id INT NULL COMMENT '所属服务器ID(server/docker目标)',
  service_id INT NULL COMMENT '服务监控ID(service目标)',
  channel_ids VARCHAR(512) NOT NULL DEFAULT '' COMMENT '通知渠道ID列表(逗号分隔)',
  enabled TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否启用(1启用/0停用,停用回落全局)',
  cpu_threshold INT NULL COMMENT 'CPU告警阈值(%)(空=用全局)',
  mem_threshold INT NULL COMMENT '内存告警阈值(%)(空=用全局)',
  disk_threshold INT NULL COMMENT '磁盘告警阈值(%)(空=用全局)',
  offline_alert TINYINT(1) NULL COMMENT '是否开启离线告警(1是/0否,空=用全局)',
  service_down_alert TINYINT(1) NULL COMMENT '是否开启服务不可用告警(1是/0否,空=用全局)',
  ssl_expiry_days INT NULL COMMENT 'SSL证书提前告警天数(0关闭,空=用全局)',
  container_stopped_alert TINYINT(1) NULL COMMENT '是否开启容器停止告警(1是/0否)',
  container_unhealthy_alert TINYINT(1) NULL COMMENT '是否开启容器不健康告警(1是/0否)',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间',
  PRIMARY KEY (id),
  UNIQUE KEY uq_alert_bindings_user_target (user_id, target_type, target_key),
  KEY idx_alert_bindings_user_type (user_id, target_type),
  KEY idx_alert_bindings_server (server_id),
  KEY idx_alert_bindings_service (service_id),
  CONSTRAINT fk_alert_bindings_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_alert_bindings_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE,
  CONSTRAINT fk_alert_bindings_service FOREIGN KEY (service_id) REFERENCES service_monitors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='单项告警绑定(通道与规则)'`;

export class AlertBindings1736400000000 implements MigrationInterface {
  name = 'AlertBindings1736400000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(ALERT_BINDINGS_SQL);
    // 邮件通道：type 新增 email、url 语义扩展为收件邮箱，只改注释（幂等）
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notify_channels'`);
    if (Number(rows[0]?.c ?? 0) > 0) {
      await q.query(
        `ALTER TABLE notify_channels
           MODIFY COLUMN type VARCHAR(16) NOT NULL DEFAULT 'webhook' COMMENT '渠道类型(webhook/bark/telegram/email)',
           MODIFY COLUMN url TEXT NOT NULL COMMENT '渠道地址(webhook/bark基址/telegram chat_id/email收件邮箱)'`);
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS alert_bindings`);
  }
}
