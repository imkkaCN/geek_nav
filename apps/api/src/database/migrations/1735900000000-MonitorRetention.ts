import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 监控数据保留策略（2026-12-24）：原始点不再无限存。
 * - monitor_metrics_5m：5 分钟聚合（默认留 30 天），唯一键 (server_id, bucket_ts) 幂等重跑（唯一键同时作查询索引，不再建冗余索引）。
 * - monitor_metrics_1h：1 小时聚合（默认留 365 天），由 5m 再聚合。
 * - monitor_retention_configs：每用户一份保留期（天），无行 = 默认 7/30/365。
 * 表/字段中文注释从建表就带。幂等：CREATE TABLE IF NOT EXISTS，兼容 synchronize 环境；
 * MySQL 5.7 兼容（无 JSON/CHECK/窗口函数）。down 删本迁移三表。
 */
const AGG_COLUMNS = `
  id INT NOT NULL AUTO_INCREMENT COMMENT '主键',
  server_id INT NOT NULL COMMENT '服务器ID',
  bucket_ts DATETIME(6) NOT NULL COMMENT '聚合桶起始时间',
  samples INT NOT NULL DEFAULT 0 COMMENT '桶内样本数',
  cpu_pct_avg DOUBLE NULL COMMENT 'CPU使用率平均值(%)',
  mem_used_mb_avg DOUBLE NULL COMMENT '内存已用平均值(MB)',
  mem_total_mb_avg DOUBLE NULL COMMENT '内存总量平均值(MB)',
  disk_used_mb_avg DOUBLE NULL COMMENT '磁盘已用平均值(MB)',
  disk_total_mb_avg DOUBLE NULL COMMENT '磁盘总量平均值(MB)',
  load1_avg DOUBLE NULL COMMENT '1分钟负载平均值',
  load5_avg DOUBLE NULL COMMENT '5分钟负载平均值',
  load15_avg DOUBLE NULL COMMENT '15分钟负载平均值',
  net_rx_bytes_max BIGINT NULL COMMENT '累计接收字节最大值(计数器)',
  net_tx_bytes_max BIGINT NULL COMMENT '累计发送字节最大值(计数器)',
  net_rx_bps_avg DOUBLE NULL COMMENT '接收速率平均值(B/s)',
  net_tx_bps_avg DOUBLE NULL COMMENT '发送速率平均值(B/s)',
  PRIMARY KEY (id)`;

export class MonitorRetention1735900000000 implements MigrationInterface {
  name = 'MonitorRetention1735900000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS monitor_metrics_5m (${AGG_COLUMNS},
      UNIQUE KEY uq_metrics_5m_server_bucket (server_id, bucket_ts),
      CONSTRAINT fk_metrics_5m_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='监控5分钟聚合指标'`);
    await q.query(`CREATE TABLE IF NOT EXISTS monitor_metrics_1h (${AGG_COLUMNS},
      UNIQUE KEY uq_metrics_1h_server_bucket (server_id, bucket_ts),
      CONSTRAINT fk_metrics_1h_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='监控1小时聚合指标'`);
    await q.query(`CREATE TABLE IF NOT EXISTS monitor_retention_configs (
      user_id INT NOT NULL COMMENT '用户ID',
      raw_days INT NOT NULL DEFAULT 7 COMMENT '原始指标保留天数',
      m5_days INT NOT NULL DEFAULT 30 COMMENT '5分钟聚合保留天数',
      h1_days INT NOT NULL DEFAULT 365 COMMENT '1小时聚合保留天数',
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间',
      PRIMARY KEY (user_id),
      CONSTRAINT fk_retention_config_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='监控数据保留期配置(每用户一份)'`);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const t of ['monitor_retention_configs', 'monitor_metrics_1h', 'monitor_metrics_5m'])
      await q.query(`DROP TABLE IF EXISTS ${t}`);
  }
}
