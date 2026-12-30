import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 登录/发信配置搬后台（2026-12-30）：auth_config（非密键值）+
 * site_secrets（MASTER_KEY 加密密文）两表。幂等建表；
 * SQLite 不跑迁移（实体 synchronize）。MySQL 5.7 兼容。
 */
export class AuthConfig1738300000000 implements MigrationInterface {
  name = 'AuthConfig1738300000000';

  private async hasTable(q: QueryRunner, table: string): Promise<boolean> {
    const r = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`, [table]);
    return Number(r[0]?.c ?? 0) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    if (!(await this.hasTable(q, 'auth_config'))) {
      await q.query(
        `CREATE TABLE auth_config (
           k VARCHAR(64) NOT NULL COMMENT '配置键',
           v VARCHAR(1000) NOT NULL DEFAULT '' COMMENT '配置值',
           updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间',
           PRIMARY KEY (k)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='登录/发信非密配置(键值)'`);
    }
    if (!(await this.hasTable(q, 'site_secrets'))) {
      await q.query(
        `CREATE TABLE site_secrets (
           k VARCHAR(64) NOT NULL COMMENT '密钥键',
           v_enc TEXT NOT NULL COMMENT '密文(v1:iv:tag:ct)',
           updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间',
           PRIMARY KEY (k)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='站点密钥(MASTER_KEY加密密文)'`);
    }
  }

  async down(): Promise<void> {
    // 不删表：含管理员配置的登录/发信密钥，降级删表会丢配置。保留空表无副作用。
  }
}
