import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 写前快照 + 批量幂等（2026-12-28）：api_snapshots / idempotency_records 两表。
 * 幂等：查表存在再建。SQLite 不跑迁移（实体 synchronize）。
 */
export class SnapshotsIdempotency1737900000000 implements MigrationInterface {
  name = 'SnapshotsIdempotency1737900000000';

  private async hasTable(q: QueryRunner, table: string): Promise<boolean> {
    const r = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`, [table]);
    return Number(r[0]?.c ?? 0) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    if (!(await this.hasTable(q, 'api_snapshots'))) {
      await q.query(
        `CREATE TABLE api_snapshots (
           id INT NOT NULL AUTO_INCREMENT COMMENT '主键',
           owner_id INT NOT NULL COMMENT '所有者用户ID',
           resource VARCHAR(32) NOT NULL COMMENT '资源类型',
           label VARCHAR(255) NOT NULL COMMENT '操作摘要',
           token_name VARCHAR(128) NULL COMMENT '来源令牌名(空为会话操作)',
           data MEDIUMTEXT NOT NULL COMMENT '快照JSON',
           created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
           PRIMARY KEY (id),
           INDEX IDX_api_snapshots_owner_created (owner_id, created_at),
           CONSTRAINT FK_api_snapshots_owner FOREIGN KEY (owner_id)
             REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='写前快照(恢复兜底)'`);
    }
    if (!(await this.hasTable(q, 'idempotency_records'))) {
      await q.query(
        `CREATE TABLE idempotency_records (
           id INT NOT NULL AUTO_INCREMENT COMMENT '主键',
           owner_id INT NOT NULL COMMENT '所有者用户ID',
           idem_key VARCHAR(191) NOT NULL COMMENT '幂等键',
           path VARCHAR(128) NOT NULL COMMENT '接口路径',
           response MEDIUMTEXT NOT NULL COMMENT '第一次响应JSON',
           created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
           PRIMARY KEY (id),
           UNIQUE INDEX UQ_idempotency_owner_key (owner_id, idem_key),
           INDEX IDX_idempotency_owner_created (owner_id, created_at),
           CONSTRAINT FK_idempotency_owner FOREIGN KEY (owner_id)
             REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='批量导入幂等记录'`);
    }
  }

  async down(): Promise<void> {
    // 不删表：快照是恢复兜底，降级删表会丢恢复能力。保留空表无副作用。
  }
}
