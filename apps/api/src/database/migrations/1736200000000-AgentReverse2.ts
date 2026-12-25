import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Agent 反连阶段二（2026-12-24，设计见 AGENT-REVERSE-DESIGN.md）：
 * servers 新增 docker_write / terminal 两个独立能力开关，默认关（默认只监控，
 * 只读为阶段一 agent_docker_read）。写操作另受全局 OPS_WRITE_ENABLED、
 * 终端另受 OPS_TERMINAL_ENABLED 门控，服务端逐命令校验查库最新值。
 * 幂等：列已存在跳过（MySQL 5.7 无 ADD COLUMN IF NOT EXISTS），
 * 注释与实体 comment 逐字一致（test/agent-reverse2.spec.ts 对账）。
 */
export const AGENT_REVERSE2_COLUMNS: Array<[string, string, string]> = [
  ['agent_docker_write', 'TINYINT(1) NOT NULL DEFAULT 0', 'Agent写Docker能力(启停/Compose编辑部署,1开/0关,默认关)'],
  ['agent_terminal', 'TINYINT(1) NOT NULL DEFAULT 0', 'Agent终端能力(容器/宿主shell,1开/0关,默认关)'],
];

export class AgentReverse21736200000000 implements MigrationInterface {
  name = 'AgentReverse21736200000000';

  private async existingColumns(q: QueryRunner): Promise<Set<string>> {
    const rows = await q.query(
      `SELECT COLUMN_NAME AS col FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'servers'`);
    return new Set(rows.map((r: any) => r.col));
  }

  async up(q: QueryRunner): Promise<void> {
    const existing = await this.existingColumns(q);
    for (const [col, def, comment] of AGENT_REVERSE2_COLUMNS)
      if (!existing.has(col))
        await q.query(`ALTER TABLE servers ADD COLUMN \`${col}\` ${def} COMMENT '${comment}'`);
  }

  async down(q: QueryRunner): Promise<void> {
    const existing = await this.existingColumns(q);
    for (const [col] of [...AGENT_REVERSE2_COLUMNS].reverse())
      if (existing.has(col))
        await q.query(`ALTER TABLE servers DROP COLUMN \`${col}\``);
  }
}
