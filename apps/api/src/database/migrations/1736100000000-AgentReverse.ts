import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Agent 反连阶段一（2026-12-24，设计见 AGENT-REVERSE-DESIGN.md）：
 * servers 新增能力分级与 hello 自述列，conn_type 取值新增 'agent'（VARCHAR 无需改型，
 * 只更新列注释）。能力默认只监控：agent_docker_read 默认 0，单独授权才开；
 * 写操作/终端为阶段二。幂等：列已存在跳过（5.7 无 ADD COLUMN IF NOT EXISTS），
 * 注释与实体 comment 逐字一致（test/agent-reverse.spec.ts 对账）。
 */
export const AGENT_REVERSE_COLUMNS: Array<[string, string, string]> = [
  ['agent_docker_read', 'TINYINT(1) NOT NULL DEFAULT 0', 'Agent只读Docker能力(1开/0关,默认关)'],
  ['agent_version', 'VARCHAR(32) NULL', 'Agent版本(hello上报)'],
  ['agent_hostname', 'VARCHAR(128) NULL', 'Agent主机名(hello上报)'],
  ['agent_os', 'VARCHAR(64) NULL', 'Agent操作系统(hello上报)'],
  ['agent_arch', 'VARCHAR(32) NULL', 'Agent架构(hello上报)'],
  ['agent_docker_available', 'TINYINT(1) NOT NULL DEFAULT 0', 'Agent侧Docker是否可用(1是/0否)'],
  ['agent_connected_at', 'DATETIME(6) NULL', 'Agent最近连接时间'],
];
export const CONN_TYPE_COMMENT = '连接类型(agent反连/ssh/docker_tcp_tls/docker_socket)';
const CONN_TYPE_COMMENT_OLD = '连接类型(ssh/docker_tcp_tls/docker_socket)';

export class AgentReverse1736100000000 implements MigrationInterface {
  name = 'AgentReverse1736100000000';

  private async existingColumns(q: QueryRunner): Promise<Set<string>> {
    const rows = await q.query(
      `SELECT COLUMN_NAME AS col FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'servers'`);
    return new Set(rows.map((r: any) => r.col));
  }

  async up(q: QueryRunner): Promise<void> {
    const existing = await this.existingColumns(q);
    for (const [col, def, comment] of AGENT_REVERSE_COLUMNS)
      if (!existing.has(col))
        await q.query(`ALTER TABLE servers ADD COLUMN \`${col}\` ${def} COMMENT '${comment}'`);
    await q.query(
      `ALTER TABLE servers MODIFY COLUMN \`conn_type\` VARCHAR(32) NOT NULL DEFAULT 'ssh' COMMENT '${CONN_TYPE_COMMENT}'`);
  }

  async down(q: QueryRunner): Promise<void> {
    const existing = await this.existingColumns(q);
    for (const [col] of [...AGENT_REVERSE_COLUMNS].reverse())
      if (existing.has(col))
        await q.query(`ALTER TABLE servers DROP COLUMN \`${col}\``);
    await q.query(
      `ALTER TABLE servers MODIFY COLUMN \`conn_type\` VARCHAR(32) NOT NULL DEFAULT 'ssh' COMMENT '${CONN_TYPE_COMMENT_OLD}'`);
  }
}
