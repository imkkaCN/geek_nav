import { MigrationInterface, QueryRunner } from 'typeorm';

/** 四种登录（2026-12-25）：users.github_id + passkey_credentials 表，幂等。 */
export class AuthProviders1737000000000 implements MigrationInterface {
  name = 'AuthProviders1737000000000';
  async up(q: QueryRunner): Promise<void> {
    const col = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'github_id'`);
    if (Number(col[0]?.c ?? 0) === 0)
      await q.query(`ALTER TABLE users ADD COLUMN github_id VARCHAR(64) NULL COMMENT 'GitHub账号唯一标识' AFTER google_sub,
                     ADD UNIQUE KEY uq_users_github_id (github_id)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS passkey_credentials (
        id INT NOT NULL AUTO_INCREMENT COMMENT '主键',
        user_id INT NOT NULL COMMENT '所属用户ID',
        credential_id VARCHAR(191) NOT NULL COMMENT 'WebAuthn凭据ID(base64url)',
        public_key TEXT NOT NULL COMMENT '凭据公钥(base64url)',
        counter BIGINT NOT NULL DEFAULT 0 COMMENT '签名计数器',
        transports VARCHAR(255) NULL COMMENT '传输方式(逗号分隔)',
        device_type VARCHAR(32) NULL COMMENT '设备类型(singleDevice/multiDevice)',
        backed_up TINYINT NOT NULL DEFAULT 0 COMMENT '是否已备份同步',
        name VARCHAR(64) NOT NULL DEFAULT '' COMMENT '凭据名称',
        last_used_at DATETIME(6) NULL COMMENT '最近使用时间',
        created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
        PRIMARY KEY (id),
        UNIQUE KEY uq_passkey_credential_id (credential_id),
        KEY idx_passkey_user_id (user_id),
        CONSTRAINT fk_passkey_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Passkey凭据'`);
  }
  async down(): Promise<void> { /* 保留列与表 */ }
}
