import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * API token scope 扩五类（2026-12-28）：notes/bookmarks/prompts/skills/todos × read/write，
 * scopes 串最长约 115 字符，列从 VARCHAR(64) 放宽到 VARCHAR(255)。
 * 存量令牌 scope 不变（notes-only 不自动扩权）。幂等：查列宽再改。
 * SQLite 不跑迁移（实体 synchronize）。
 */
export class ApiTokenScopes1737800000000 implements MigrationInterface {
  name = 'ApiTokenScopes1737800000000';

  async up(q: QueryRunner): Promise<void> {
    const r = await q.query(
      `SELECT CHARACTER_MAXIMUM_LENGTH AS len FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'api_tokens' AND COLUMN_NAME = 'scopes'`);
    if (r.length && Number(r[0].len) < 255) {
      await q.query(
        `ALTER TABLE api_tokens MODIFY scopes VARCHAR(255) NOT NULL
         DEFAULT 'notes:read,notes:write' COMMENT '权限范围(逗号分隔)'`);
    }
    await q.query(`ALTER TABLE api_tokens COMMENT = 'API令牌(个人内容读写)'`).catch(() => undefined);
  }

  async down(): Promise<void> {
    // 不缩回 64：已有令牌的 scopes 可能超过 64，缩列会截断权限串。保留宽列无副作用。
  }
}
