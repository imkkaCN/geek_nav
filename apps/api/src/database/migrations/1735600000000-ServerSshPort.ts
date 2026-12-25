import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TCP+TLS 型服务器可选 SSH（2026-12-24）：Docker TCP 只能操作容器，
 * 扫描未部署 Compose 栈与部署需 SSH。ssh_port 存 SSH 端口（ssh 型用 port）。
 * 幂等：列已存在跳过（5.7 无 ADD COLUMN IF NOT EXISTS）。
 */
export class ServerSshPort1735600000000 implements MigrationInterface {
  name = 'ServerSshPort1735600000000';

  private async hasColumn(q: QueryRunner): Promise<boolean> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'servers' AND COLUMN_NAME = 'ssh_port'`);
    return Number(rows[0]?.c ?? 0) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    if (!(await this.hasColumn(q)))
      await q.query(`ALTER TABLE servers ADD COLUMN ssh_port INT NOT NULL DEFAULT 22`);
  }

  async down(q: QueryRunner): Promise<void> {
    if (await this.hasColumn(q))
      await q.query(`ALTER TABLE servers DROP COLUMN ssh_port`);
  }
}
