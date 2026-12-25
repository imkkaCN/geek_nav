import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 核心模块补齐：prompts/skills/notes/todos/servers + users.bio + google_sub 唯一索引。
 * MySQL 5.7 兼容：utf8mb4、索引字符串列 ≤191（google_sub 128*4=512<767）、
 * 无窗口函数/CTE/JSON_TABLE/CHECK 依赖、枚举用 VARCHAR。
 * 幂等：CREATE TABLE IF NOT EXISTS + information_schema 检查后再 ALTER，
 * 兼容 staging 曾用 DB_SYNCHRONIZE=true 按实体建表的情况。
 */
export class CoreModules1735100000000 implements MigrationInterface {
  name = 'CoreModules1735100000000';

  private async columnExists(q: QueryRunner, table: string, column: string): Promise<boolean> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    return Number(rows[0].c) > 0;
  }
  private async indexExists(q: QueryRunner, table: string, index: string): Promise<boolean> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`, [table, index]);
    return Number(rows[0].c) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    if (!(await this.columnExists(q, 'users', 'bio')))
      await q.query(`ALTER TABLE users ADD COLUMN bio VARCHAR(255) NULL AFTER avatar_url`);
    if (!(await this.indexExists(q, 'users', 'uq_users_google_sub')))
      await q.query(`ALTER TABLE users ADD UNIQUE KEY uq_users_google_sub (google_sub)`);

    const owned = (extra: string) => `
      id INT NOT NULL AUTO_INCREMENT,
      visibility VARCHAR(16) NOT NULL DEFAULT 'private', owner_id INT NULL,
      sort INT NOT NULL DEFAULT 0, ${extra}
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), KEY idx_vis_sort (visibility, sort), KEY idx_owner_sort (owner_id, sort),
      CONSTRAINT fk_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
    // 外键名在 MySQL 内须全库唯一，逐表改名
    const table = async (name: string, extra: string) => {
      await q.query(`CREATE TABLE IF NOT EXISTS ${name} (${owned(extra).replace('fk_owner', `fk_${name}_owner`)}`);
    };

    await table('prompts', `
      title VARCHAR(255) NOT NULL, content MEDIUMTEXT NOT NULL,
      category VARCHAR(64) NULL, tags VARCHAR(255) NULL,`);
    await table('skills', `
      title VARCHAR(255) NOT NULL, content MEDIUMTEXT NOT NULL,
      description VARCHAR(512) NULL, source_url VARCHAR(2048) NULL,
      version VARCHAR(32) NULL, tags VARCHAR(255) NULL,`);
    await table('notes', `
      title VARCHAR(255) NOT NULL, content MEDIUMTEXT NOT NULL,
      pinned TINYINT(1) NOT NULL DEFAULT 0, remind_at DATETIME(6) NULL,`);
    await table('todos', `
      title VARCHAR(255) NOT NULL, description TEXT NULL,
      done TINYINT(1) NOT NULL DEFAULT 0, due_at DATETIME(6) NULL,
      priority VARCHAR(16) NOT NULL DEFAULT 'normal',`);

    await q.query(`CREATE TABLE IF NOT EXISTS servers (
      id INT NOT NULL AUTO_INCREMENT, owner_id INT NOT NULL,
      name VARCHAR(128) NOT NULL, host VARCHAR(255) NOT NULL, port INT NOT NULL DEFAULT 22,
      conn_type VARCHAR(32) NOT NULL DEFAULT 'ssh', ssh_user VARCHAR(128) NULL,
      auth_type VARCHAR(16) NOT NULL DEFAULT 'password',
      secret_encrypted TEXT NULL, docker_tls_ca_enc TEXT NULL,
      docker_tls_cert_enc TEXT NULL, docker_tls_key_enc TEXT NULL,
      agent_token_hash VARCHAR(64) NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'unknown', last_seen_at DATETIME(6) NULL,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), KEY idx_servers_owner (owner_id),
      CONSTRAINT fk_servers_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const t of ['servers', 'todos', 'notes', 'skills', 'prompts'])
      await q.query(`DROP TABLE IF EXISTS ${t}`);
    if (await this.indexExists(q, 'users', 'uq_users_google_sub'))
      await q.query(`ALTER TABLE users DROP INDEX uq_users_google_sub`);
    if (await this.columnExists(q, 'users', 'bio'))
      await q.query(`ALTER TABLE users DROP COLUMN bio`);
  }
}
