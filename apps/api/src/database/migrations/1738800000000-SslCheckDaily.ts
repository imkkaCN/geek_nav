import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * SSL 证书到期日一天读一次（2026-12-30）：service_monitors 加最近读证书时间 +
 * 读证书目标两列，幂等加列。可用性检查频率不变，只节流证书读取。
 */
export class SslCheckDaily1738800000000 implements MigrationInterface {
  name = 'SslCheckDaily1738800000000';
  async up(q: QueryRunner): Promise<void> {
    const cols: Array<[string, string]> = [
      ['ssl_checked_at', `ALTER TABLE service_monitors ADD COLUMN ssl_checked_at DATETIME(6) NULL COMMENT 'SSL证书最近检查时间(24小时内不重复读)'`],
      ['ssl_checked_target', `ALTER TABLE service_monitors ADD COLUMN ssl_checked_target VARCHAR(512) NULL COMMENT 'SSL证书检查目标(host:port)'`],
    ];
    for (const [col, ddl] of cols) {
      const rows = await q.query(
        `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_monitors' AND COLUMN_NAME = ?`, [col]);
      if (Number(rows[0]?.c ?? 0) === 0) await q.query(ddl);
    }
  }
  async down(): Promise<void> { /* 保留列 */ }
}
