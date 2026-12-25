import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 存量修复（2026-12-24）：agent 能力已开但 enable_docker=0 的记录 Docker 页报
 * DOCKER_DISABLED。能力开 => 功能开；已连接过的 agent => 监控开。幂等数据修复。
 */
export const AGENT_ENABLE_SYNC_SQL = [
  `UPDATE servers SET enable_docker = 1 WHERE conn_type = 'agent'
     AND (agent_docker_read = 1 OR agent_docker_write = 1 OR agent_terminal = 1) AND enable_docker = 0`,
  `UPDATE servers SET enable_monitor = 1 WHERE conn_type = 'agent'
     AND agent_connected_at IS NOT NULL AND enable_monitor = 0`,
];

export class AgentEnableSync1736300000000 implements MigrationInterface {
  name = 'AgentEnableSync1736300000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COLUMN_NAME AS col FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'servers'`);
    const cols = new Set(rows.map((r: any) => r.col));
    if (!['enable_docker','enable_monitor','agent_docker_read','agent_docker_write','agent_terminal','agent_connected_at'].every((c) => cols.has(c))) return;
    for (const sql of AGENT_ENABLE_SYNC_SQL) await q.query(sql);
  }
  async down(): Promise<void> { /* 数据修复不回滚 */ }
}
