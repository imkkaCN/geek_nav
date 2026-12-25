import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 第六阶段：迁移 dry-run 阻塞清零（数据模型补齐）。
 * - users：username 唯一可空（无邮箱可登录）、email 改可空、password_algo
 *   （bcrypt 现行 / scrypt 旧哈希双验+登录升级）、last_login_at、sort_order。
 * - 新表 user_prefs/user_pins/user_recent/user_clicks/site_meta/user_wallpapers
 *   承接现网 hn_user_prefs/pins/recent/clicks/hn_meta/wallpaper_data。
 * - servers：docker_host/docker_port（ssh+Docker TCP 混合连接）、
 *   enable_docker/enable_monitor、sort_order。
 * - skills.name 列 + description 放宽 512->1000；items.icon_url 放宽 512->2000。
 * 幂等：information_schema 检查后 ALTER，CREATE TABLE IF NOT EXISTS，
 * 兼容 DB_SYNCHRONIZE 建表环境。MySQL 5.7：utf8mb4、VARCHAR 枚举、无 JSON/CHECK、
 * 索引字符串列 ≤191（username 64、site_meta.k 64）。
 */
export class Phase61735400000000 implements MigrationInterface {
  name = 'Phase61735400000000';

  private async column(q: QueryRunner, table: string, column: string): Promise<any | null> {
    const rows = await q.query(
      `SELECT IS_NULLABLE AS nullable, CHARACTER_MAXIMUM_LENGTH AS len FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    return rows[0] ?? null;
  }
  private async addColumn(q: QueryRunner, table: string, column: string, ddl: string) {
    if (!(await this.column(q, table, column)))
      await q.query(`ALTER TABLE \`${table}\` ADD COLUMN ${ddl}`);
  }
  private async dropColumn(q: QueryRunner, table: string, column: string) {
    if (await this.column(q, table, column))
      await q.query(`ALTER TABLE \`${table}\` DROP COLUMN \`${column}\``);
  }
  private async indexExists(q: QueryRunner, table: string, index: string): Promise<boolean> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`, [table, index]);
    return Number(rows[0].c) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    // ---- users ----
    await this.addColumn(q, 'users', 'username', `username VARCHAR(64) NULL AFTER id`);
    if (!(await this.indexExists(q, 'users', 'uq_users_username')))
      await q.query(`ALTER TABLE users ADD UNIQUE KEY uq_users_username (username)`);
    const email = await this.column(q, 'users', 'email');
    if (email && email.nullable === 'NO')
      await q.query(`ALTER TABLE users MODIFY COLUMN email VARCHAR(191) NULL`);
    await this.addColumn(q, 'users', 'password_algo', `password_algo VARCHAR(16) NOT NULL DEFAULT 'bcrypt' AFTER password_hash`);
    await this.addColumn(q, 'users', 'last_login_at', `last_login_at DATETIME(6) NULL`);
    await this.addColumn(q, 'users', 'sort_order', `sort_order INT NOT NULL DEFAULT 0`);

    // ---- servers 混合连接 + enable 开关 ----
    await this.addColumn(q, 'servers', 'docker_host', `docker_host VARCHAR(255) NULL`);
    await this.addColumn(q, 'servers', 'docker_port', `docker_port INT NOT NULL DEFAULT 2376`);
    await this.addColumn(q, 'servers', 'enable_docker', `enable_docker TINYINT(1) NOT NULL DEFAULT 1`);
    await this.addColumn(q, 'servers', 'enable_monitor', `enable_monitor TINYINT(1) NOT NULL DEFAULT 1`);
    await this.addColumn(q, 'servers', 'sort_order', `sort_order INT NOT NULL DEFAULT 0`);

    // ---- skills.name / 长度放宽（只放宽不收紧）----
    await this.addColumn(q, 'skills', 'name', `name VARCHAR(100) NULL`);
    const desc = await this.column(q, 'skills', 'description');
    if (desc && Number(desc.len) < 1000)
      await q.query(`ALTER TABLE skills MODIFY COLUMN description VARCHAR(1000) NULL`);
    const icon = await this.column(q, 'items', 'icon_url');
    if (icon && Number(icon.len) < 2000)
      await q.query(`ALTER TABLE items MODIFY COLUMN icon_url VARCHAR(2000) NULL`);

    // ---- 新表 ----
    await q.query(`CREATE TABLE IF NOT EXISTS user_prefs (
      user_id INT NOT NULL, wallpaper VARCHAR(20) NOT NULL DEFAULT 'aurora',
      wallpaper_url VARCHAR(2048) NULL, layout VARCHAR(20) NOT NULL DEFAULT 'cozy',
      docker_view VARCHAR(10) NOT NULL DEFAULT 'card', monitor_view VARCHAR(10) NOT NULL DEFAULT 'card',
      show_clock_weather TINYINT(1) NOT NULL DEFAULT 1, weather_city VARCHAR(60) NOT NULL DEFAULT '',
      weather_mode VARCHAR(10) NOT NULL DEFAULT 'city', weather_lat DOUBLE NULL, weather_lon DOUBLE NULL,
      weather_place VARCHAR(60) NOT NULL DEFAULT '', theme VARCHAR(16) NOT NULL DEFAULT 'dark',
      link_mode VARCHAR(8) NOT NULL DEFAULT 'lan', search_engine VARCHAR(32) NOT NULL DEFAULT 'google',
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (user_id),
      CONSTRAINT fk_prefs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    const trace = (table: string, extra: string, key: string) => `CREATE TABLE IF NOT EXISTS ${table} (
      id INT NOT NULL AUTO_INCREMENT, user_id INT NOT NULL, item_id INT NOT NULL, ${extra}
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), UNIQUE KEY uq_${table}_user_item (user_id, item_id), KEY ${key},
      CONSTRAINT fk_${table}_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_${table}_item FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
    await q.query(trace('user_pins', 'sort INT NOT NULL DEFAULT 0,', 'idx_pins_user_sort (user_id, sort)'));
    await q.query(trace('user_recent', 'at_ms BIGINT NOT NULL DEFAULT 0, sort INT NOT NULL DEFAULT 0,', 'idx_recent_user_at (user_id, at_ms)'));
    await q.query(trace('user_clicks', 'clicks INT NOT NULL DEFAULT 0,', 'idx_clicks_user_clicks (user_id, clicks)'));
    await q.query(`CREATE TABLE IF NOT EXISTS site_meta (
      k VARCHAR(64) NOT NULL, v VARCHAR(500) NOT NULL DEFAULT '',
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (k)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q.query(`CREATE TABLE IF NOT EXISTS user_wallpapers (
      user_id INT NOT NULL, mime VARCHAR(32) NOT NULL, size INT NOT NULL,
      width INT NULL, height INT NULL, data MEDIUMBLOB NOT NULL,
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (user_id),
      CONSTRAINT fk_wallpapers_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const t of ['user_wallpapers', 'site_meta', 'user_clicks', 'user_recent', 'user_pins', 'user_prefs'])
      await q.query(`DROP TABLE IF EXISTS ${t}`);
    await this.dropColumn(q, 'skills', 'name');
    for (const c of ['sort_order', 'enable_monitor', 'enable_docker', 'docker_port', 'docker_host'])
      await this.dropColumn(q, 'servers', c);
    for (const c of ['sort_order', 'last_login_at', 'password_algo'])
      await this.dropColumn(q, 'users', c);
    if (await this.indexExists(q, 'users', 'uq_users_username'))
      await q.query(`ALTER TABLE users DROP INDEX uq_users_username`);
    await this.dropColumn(q, 'users', 'username');
    // email 恢复 NOT NULL 仅当无 NULL 行（有无邮箱用户时保留可空，避免回滚丢数据/报错）
    const rows = await q.query(`SELECT COUNT(*) AS c FROM users WHERE email IS NULL`).catch(() => [{ c: 1 }]);
    if (Number(rows[0]?.c ?? 1) === 0)
      await q.query(`ALTER TABLE users MODIFY COLUMN email VARCHAR(191) NOT NULL`);
    // description/icon_url 放宽不回滚（收紧会截断数据）
  }
}
