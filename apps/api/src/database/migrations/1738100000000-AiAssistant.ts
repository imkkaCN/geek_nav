import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 内置 AI 助手（2026-12-28）：ai_model_configs（用户级模型配置，Key 密文）
 * + ai_pending_actions（待确认写动作）。幂等：查表存在再建。
 * SQLite 不跑迁移（实体 synchronize）。MySQL 5.7 兼容：无 JSON/CHECK，
 * 唯一索引列 owner_id 为 INT，字符串主键 36 ≤191。
 */
export class AiAssistant1738100000000 implements MigrationInterface {
  name = 'AiAssistant1738100000000';

  private async hasTable(q: QueryRunner, table: string): Promise<boolean> {
    const r = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`, [table]);
    return Number(r[0]?.c ?? 0) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    if (!(await this.hasTable(q, 'ai_model_configs'))) {
      await q.query(
        `CREATE TABLE ai_model_configs (
           id INT NOT NULL AUTO_INCREMENT COMMENT '主键',
           owner_id INT NOT NULL COMMENT '所有者用户ID',
           provider VARCHAR(32) NOT NULL COMMENT '服务商预设标识',
           base_url VARCHAR(512) NOT NULL COMMENT 'OpenAI兼容接口地址',
           model VARCHAR(255) NOT NULL COMMENT '模型名',
           api_key_enc MEDIUMTEXT NOT NULL COMMENT '模型Key密文(AES-256-GCM)',
           key_last4 VARCHAR(8) NOT NULL COMMENT 'Key后4位(掩码展示用)',
           created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
           updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间',
           PRIMARY KEY (id),
           UNIQUE INDEX UQ_ai_model_configs_owner (owner_id),
           CONSTRAINT FK_ai_model_configs_owner FOREIGN KEY (owner_id)
             REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI助手模型配置(用户级)'`);
    }
    if (!(await this.hasTable(q, 'ai_pending_actions'))) {
      await q.query(
        `CREATE TABLE ai_pending_actions (
           id VARCHAR(36) NOT NULL COMMENT '动作ID(UUID)',
           owner_id INT NOT NULL COMMENT '所有者用户ID',
           status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT '状态(pending/done/cancelled)',
           summary VARCHAR(255) NOT NULL COMMENT '动作摘要',
           payload MEDIUMTEXT NOT NULL COMMENT '工具调用JSON',
           created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
           updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间',
           PRIMARY KEY (id),
           INDEX IDX_ai_pending_actions_owner_created (owner_id, created_at),
           CONSTRAINT FK_ai_pending_actions_owner FOREIGN KEY (owner_id)
             REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI助手待确认写动作'`);
    }
  }

  async down(): Promise<void> {
    // 不删表：配置含用户加密的 Key，降级删表会丢用户配置。保留空表无副作用。
  }
}
