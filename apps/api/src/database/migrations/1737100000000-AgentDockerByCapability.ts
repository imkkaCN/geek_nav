import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 存量修复（2026-12-25）：Agent 型 enable_docker 与能力开关对齐（双向）。
 * 只勾监控（Docker 能力全关）却 enable_docker=1 的（表单底部「管理 Docker」
 * 默认勾选所致，如仅监控的服务器）关掉，Docker 页不再显示；能力已开的保持开。
 * 幂等数据修复，不动 enable_monitor（尊重用户勾选）。
 */
export const AGENT_DOCKER_BY_CAPABILITY_SQL = [
  `UPDATE servers SET enable_docker = 0 WHERE conn_type = 'agent'
     AND agent_docker_read = 0 AND agent_docker_write = 0 AND agent_terminal = 0
     AND enable_docker = 1`,
  `UPDATE servers SET enable_docker = 1 WHERE conn_type = 'agent'
     AND (agent_docker_read = 1 OR agent_docker_write = 1 OR agent_terminal = 1)
     AND enable_docker = 0`,
];

export class AgentDockerByCapability1737100000000 implements MigrationInterface {
  name = 'AgentDockerByCapability1737100000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COLUMN_NAME AS col FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'servers'`);
    const cols = new Set(rows.map((r: any) => r.col));
    if (!['enable_docker', 'agent_docker_read', 'agent_docker_write', 'agent_terminal'].every((c) => cols.has(c))) return;
    for (const sql of AGENT_DOCKER_BY_CAPABILITY_SQL) await q.query(sql);
  }
  async down(): Promise<void> { /* 数据修复不回滚 */ }
}
