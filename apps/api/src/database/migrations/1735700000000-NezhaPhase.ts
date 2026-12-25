import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 哪吒对照阶段：service_monitors / notify_channels / alert_configs /
 * cron_tasks / ddns_records 五表 + servers.tags（逗号分隔标签，varchar(255) 可空）。
 * 幂等：CREATE TABLE IF NOT EXISTS + information_schema 检查后 ALTER，
 * 兼容 DB_SYNCHRONIZE 建表环境。MySQL 5.7：utf8mb4、VARCHAR 枚举、
 * 无 JSON/CHECK、索引只建在 user_id/server_id 等短列上。
 */
export class NezhaPhase1735700000000 implements MigrationInterface {
  name = 'NezhaPhase1735700000000';

  private async hasColumn(q: QueryRunner, table: string, column: string): Promise<boolean> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    return Number(rows[0]?.c ?? 0) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    if (!(await this.hasColumn(q, 'servers', 'tags')))
      await q.query(`ALTER TABLE servers ADD COLUMN tags VARCHAR(255) NULL`);

    await q.query(`CREATE TABLE IF NOT EXISTS service_monitors (
      id INT NOT NULL AUTO_INCREMENT, user_id INT NOT NULL,
      name VARCHAR(128) NOT NULL, type VARCHAR(16) NOT NULL DEFAULT 'http',
      target VARCHAR(1024) NOT NULL, port INT NULL,
      interval_sec INT NOT NULL DEFAULT 60, enabled TINYINT(1) NOT NULL DEFAULT 1,
      last_status VARCHAR(16) NOT NULL DEFAULT 'unknown', last_latency_ms INT NULL,
      last_message VARCHAR(512) NULL, last_checked_at DATETIME(6) NULL,
      ssl_expires_at DATETIME(6) NULL,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), KEY idx_service_monitors_user (user_id),
      CONSTRAINT fk_service_monitors_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    await q.query(`CREATE TABLE IF NOT EXISTS notify_channels (
      id INT NOT NULL AUTO_INCREMENT, user_id INT NOT NULL,
      name VARCHAR(128) NOT NULL, type VARCHAR(16) NOT NULL DEFAULT 'webhook',
      url TEXT NOT NULL, secret_enc TEXT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), KEY idx_notify_channels_user (user_id),
      CONSTRAINT fk_notify_channels_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    await q.query(`CREATE TABLE IF NOT EXISTS alert_configs (
      user_id INT NOT NULL,
      cpu_threshold INT NOT NULL DEFAULT 90, mem_threshold INT NOT NULL DEFAULT 90,
      disk_threshold INT NOT NULL DEFAULT 90, offline_alert TINYINT(1) NOT NULL DEFAULT 1,
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (user_id),
      CONSTRAINT fk_alert_configs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    await q.query(`CREATE TABLE IF NOT EXISTS cron_tasks (
      id INT NOT NULL AUTO_INCREMENT, user_id INT NOT NULL, server_id INT NOT NULL,
      name VARCHAR(128) NOT NULL, command TEXT NOT NULL,
      interval_minutes INT NOT NULL DEFAULT 60, enabled TINYINT(1) NOT NULL DEFAULT 1,
      last_run_at DATETIME(6) NULL, last_status VARCHAR(16) NOT NULL DEFAULT 'unknown',
      last_output TEXT NULL,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), KEY idx_cron_tasks_user (user_id), KEY idx_cron_tasks_server (server_id),
      CONSTRAINT fk_cron_tasks_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_cron_tasks_server FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    await q.query(`CREATE TABLE IF NOT EXISTS ddns_records (
      id INT NOT NULL AUTO_INCREMENT, user_id INT NOT NULL,
      name VARCHAR(128) NOT NULL, domain VARCHAR(255) NOT NULL, url_template TEXT NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1, last_ip VARCHAR(64) NULL,
      last_status VARCHAR(16) NOT NULL DEFAULT 'unknown', last_checked_at DATETIME(6) NULL,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), KEY idx_ddns_records_user (user_id),
      CONSTRAINT fk_ddns_records_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const t of ['ddns_records', 'cron_tasks', 'alert_configs', 'notify_channels', 'service_monitors'])
      await q.query(`DROP TABLE IF EXISTS ${t}`);
    if (await this.hasColumn(q, 'servers', 'tags'))
      await q.query(`ALTER TABLE servers DROP COLUMN tags`);
  }
}
