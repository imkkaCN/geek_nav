import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 第三阶段：user_features / user_avatars / monitor_metrics / server_status /
 * compose_stacks / audit_logs + servers.compose_dirs / servers.ssh_host_key。
 * MySQL 5.7 兼容：utf8mb4、枚举 VARCHAR、无 JSON/CHECK 列、索引字符串列 ≤191
 * （feature_key 32、dir_hash 64、action 64；working_dir 512 不进索引，用 dir_hash 唯一键）。
 * 幂等：CREATE TABLE IF NOT EXISTS + information_schema 检查后再 ALTER，
 * 兼容 staging 曾用 DB_SYNCHRONIZE=true 按实体建表的情况。
 */
export class OpsPhase31735200000000 implements MigrationInterface {
  name = 'OpsPhase31735200000000';

  private async columnExists(q: QueryRunner, table: string, column: string): Promise<boolean> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    return Number(rows[0].c) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    if (!(await this.columnExists(q, 'servers', 'compose_dirs')))
      await q.query(`ALTER TABLE servers ADD COLUMN compose_dirs TEXT NULL`);
    if (!(await this.columnExists(q, 'servers', 'ssh_host_key')))
      await q.query(`ALTER TABLE servers ADD COLUMN ssh_host_key VARCHAR(128) NULL`);

    await q.query(`CREATE TABLE IF NOT EXISTS user_features (
      id INT NOT NULL AUTO_INCREMENT, user_id INT NOT NULL,
      feature_key VARCHAR(32) NOT NULL, enabled TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), UNIQUE KEY uq_user_feature (user_id, feature_key),
      CONSTRAINT fk_user_features_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    await q.query(`CREATE TABLE IF NOT EXISTS user_avatars (
      user_id INT NOT NULL, mime VARCHAR(32) NOT NULL, size INT NOT NULL,
      width INT NULL, height INT NULL, data MEDIUMBLOB NOT NULL,
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (user_id),
      CONSTRAINT fk_user_avatars_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    await q.query(`CREATE TABLE IF NOT EXISTS monitor_metrics (
      id INT NOT NULL AUTO_INCREMENT, server_id INT NOT NULL,
      ts DATETIME(6) NOT NULL, source VARCHAR(16) NOT NULL DEFAULT 'agent',
      cpu_pct DOUBLE NULL, mem_used_mb INT NULL, mem_total_mb INT NULL,
      disk_used_mb INT NULL, disk_total_mb INT NULL,
      load1 DOUBLE NULL, load5 DOUBLE NULL, load15 DOUBLE NULL,
      net_rx_bytes BIGINT NULL, net_tx_bytes BIGINT NULL, uptime_sec INT NULL,
      extra TEXT NULL,
      PRIMARY KEY (id), KEY idx_metrics_server_ts (server_id, ts),
      CONSTRAINT fk_monitor_metrics_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    await q.query(`CREATE TABLE IF NOT EXISTS server_status (
      server_id INT NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'unknown',
      cpu_pct DOUBLE NULL, mem_pct DOUBLE NULL, disk_pct DOUBLE NULL,
      load1 DOUBLE NULL, uptime_sec INT NULL,
      container_running INT NULL, container_total INT NULL,
      last_error VARCHAR(255) NULL, last_seen_at DATETIME(6) NULL,
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (server_id),
      CONSTRAINT fk_server_status_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    await q.query(`CREATE TABLE IF NOT EXISTS compose_stacks (
      id INT NOT NULL AUTO_INCREMENT, server_id INT NOT NULL,
      name VARCHAR(128) NOT NULL, working_dir VARCHAR(512) NOT NULL,
      dir_hash VARCHAR(64) NOT NULL, config_files TEXT NULL,
      source VARCHAR(16) NOT NULL DEFAULT 'labels', services TEXT NULL,
      discovered_at DATETIME(6) NOT NULL,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), UNIQUE KEY uq_compose_server_dir (server_id, dir_hash),
      KEY idx_compose_server (server_id),
      CONSTRAINT fk_compose_stacks_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    await q.query(`CREATE TABLE IF NOT EXISTS audit_logs (
      id INT NOT NULL AUTO_INCREMENT, user_id INT NULL,
      action VARCHAR(64) NOT NULL, target_type VARCHAR(32) NOT NULL,
      target_id VARCHAR(128) NULL, server_id INT NULL,
      result VARCHAR(16) NOT NULL, detail VARCHAR(512) NULL, ip VARCHAR(64) NULL,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), KEY idx_audit_user_time (user_id, created_at),
      KEY idx_audit_action_time (action, created_at),
      CONSTRAINT fk_audit_logs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const t of ['audit_logs', 'compose_stacks', 'server_status', 'monitor_metrics', 'user_avatars', 'user_features'])
      await q.query(`DROP TABLE IF EXISTS ${t}`);
    if (await this.columnExists(q, 'servers', 'ssh_host_key'))
      await q.query(`ALTER TABLE servers DROP COLUMN ssh_host_key`);
    if (await this.columnExists(q, 'servers', 'compose_dirs'))
      await q.query(`ALTER TABLE servers DROP COLUMN compose_dirs`);
  }
}
