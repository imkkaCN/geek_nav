import { MigrationInterface, QueryRunner } from 'typeorm';

/** 初始建表（MySQL 5.7/8 通用：utf8mb4、varchar 枚举、无 JSON/CHECK 依赖）。主键自增 int。 */
export class Init1735000000000 implements MigrationInterface {
  name = 'Init1735000000000';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS users (
      id INT NOT NULL AUTO_INCREMENT, email VARCHAR(191) NOT NULL,
      password_hash VARCHAR(255) NULL, nickname VARCHAR(64) NOT NULL DEFAULT '',
      avatar_url VARCHAR(512) NULL, role VARCHAR(16) NOT NULL DEFAULT 'user',
      google_sub VARCHAR(128) NULL,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), UNIQUE KEY uq_users_email (email)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q.query(`CREATE TABLE IF NOT EXISTS \`groups\` (
      id INT NOT NULL AUTO_INCREMENT, name VARCHAR(128) NOT NULL, icon VARCHAR(512) NULL,
      visibility VARCHAR(16) NOT NULL DEFAULT 'private', owner_id INT NULL,
      sort INT NOT NULL DEFAULT 0,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), KEY idx_groups_vis_sort (visibility, sort), KEY idx_groups_owner_sort (owner_id, sort),
      CONSTRAINT fk_groups_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q.query(`CREATE TABLE IF NOT EXISTS items (
      id INT NOT NULL AUTO_INCREMENT, group_id INT NOT NULL, title VARCHAR(255) NOT NULL,
      url VARCHAR(2048) NOT NULL, description VARCHAR(512) NULL, icon_url VARCHAR(512) NULL,
      visibility VARCHAR(16) NOT NULL DEFAULT 'private', owner_id INT NULL, sort INT NOT NULL DEFAULT 0,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), KEY idx_items_group_sort (group_id, sort), KEY idx_items_owner (owner_id), KEY idx_items_vis (visibility),
      CONSTRAINT fk_items_group FOREIGN KEY (group_id) REFERENCES \`groups\`(id) ON DELETE CASCADE,
      CONSTRAINT fk_items_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q.query(`CREATE TABLE IF NOT EXISTS folders (
      id INT NOT NULL AUTO_INCREMENT, group_id INT NOT NULL, name VARCHAR(128) NOT NULL, icon VARCHAR(512) NULL,
      visibility VARCHAR(16) NOT NULL DEFAULT 'private', owner_id INT NULL, sort INT NOT NULL DEFAULT 0,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), KEY idx_folders_group_sort (group_id, sort), KEY idx_folders_owner (owner_id),
      CONSTRAINT fk_folders_group FOREIGN KEY (group_id) REFERENCES \`groups\`(id) ON DELETE CASCADE,
      CONSTRAINT fk_folders_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q.query(`CREATE TABLE IF NOT EXISTS folder_items (
      id INT NOT NULL AUTO_INCREMENT, folder_id INT NOT NULL, item_id INT NOT NULL, sort INT NOT NULL DEFAULT 0,
      PRIMARY KEY (id), UNIQUE KEY uq_folder_item (folder_id, item_id), KEY idx_fi_folder_sort (folder_id, sort),
      CONSTRAINT fk_fi_folder FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE CASCADE,
      CONSTRAINT fk_fi_item FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q.query(`CREATE TABLE IF NOT EXISTS user_hidden_public (
      id INT NOT NULL AUTO_INCREMENT, user_id INT NOT NULL,
      target_type VARCHAR(16) NOT NULL, target_id INT NOT NULL,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      PRIMARY KEY (id), UNIQUE KEY uq_hidden (user_id, target_type, target_id), KEY idx_hidden_user (user_id),
      CONSTRAINT fk_hidden_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  }
  async down(q: QueryRunner): Promise<void> {
    for (const t of ['user_hidden_public', 'folder_items', 'folders', 'items', '`groups`', 'users'])
      await q.query(`DROP TABLE IF EXISTS ${t}`);
  }
}
