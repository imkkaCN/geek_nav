import { existsSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { ENTITIES } from '../entities';
import { DB_TIMEZONE } from './timezone';

/**
 * 数据库配置（一键安装定版）：
 * - 默认零配置走 SQLite：DB_TYPE 未设且未配 DB_HOST 时用 SQLite，
 *   文件在 DB_PATH（默认 $DATA_DIR/geeknav.db，容器内 /data/geeknav.db，数据卷持久化）。
 *   SQLite 按实体 synchronize 建表/补列（迁移脚本是 MySQL 方言，不在 SQLite 跑）。
 * - DB_TYPE=mysql 时才需要 DB_HOST/DB_USER/DB_PASSWORD/DB_NAME（DB_PORT 默认 3306），
 *   缺项启动直接报错并列明缺哪几项；走 TypeORM 迁移（DB_MIGRATIONS_RUN）。
 * - 兼容现网：老 .env 只配了 DB_HOST 等 MySQL 项、没写 DB_TYPE 时仍按 MySQL，
 *   生产升级不用改配置。
 */
export type DbType = 'sqlite' | 'mysql';
export type EnvGetter = (key: string) => string | undefined;

export function resolveDbType(get: EnvGetter): DbType {
  const raw = (get('DB_TYPE') || '').trim().toLowerCase();
  if (raw === 'sqlite' || raw === 'mysql') return raw;
  if (raw) throw new Error(`DB_TYPE 只支持 sqlite / mysql，当前值：${raw}`);
  return get('DB_HOST') ? 'mysql' : 'sqlite';
}

export function sqlitePath(get: EnvGetter): string {
  const explicit = get('DB_PATH') || get('SQLITE_PATH');
  if (explicit) return explicit;
  const dataDir = get('DATA_DIR') || '/data';
  // 本地裸跑（非容器）时 /data 多半不存在且无权限：回落 ./data，避免零配置启动即崩
  if (!get('DATA_DIR') && !existsSync(dataDir)) return join(process.cwd(), 'data', 'geeknav.db');
  return join(dataDir, 'geeknav.db');
}

/** 组装 TypeORM 连接选项；migrations 由调用方传入（注册守卫测试要求两处显式列全）。 */
export function databaseOptions(get: EnvGetter, migrations: unknown[]): Record<string, unknown> {
  const type = resolveDbType(get);
  if (type === 'sqlite') {
    const database = sqlitePath(get);
    mkdirSync(dirname(database), { recursive: true });
    return {
      type: 'better-sqlite3',
      database,
      entities: ENTITIES,
      // SQLite 无迁移脚本：实体即 schema，首启建表、升级补列；不删列不丢数据
      synchronize: true,
      migrationsRun: false,
      // WAL 提升并发读写；busy_timeout 避免监控写入与页面读互相锁死
      prepareDatabase: (db: { pragma: (s: string) => unknown }) => {
        db.pragma('journal_mode = WAL');
        db.pragma('busy_timeout = 5000');
        db.pragma('foreign_keys = ON');
      },
      retryAttempts: 3, retryDelay: 1000,
    };
  }
  const required = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'] as const;
  const missing = required.filter((k) => !get(k));
  if (missing.length)
    throw new Error(`DB_TYPE=mysql 缺少必填配置：${missing.join(', ')}（DB_PORT 可选，默认 3306）。不想配 MySQL 请删掉 DB_TYPE 或设 DB_TYPE=sqlite 走默认 SQLite。`);
  return {
    type: 'mysql',
    host: get('DB_HOST'),
    port: parseInt(get('DB_PORT') || '3306', 10),
    username: get('DB_USER'),
    password: get('DB_PASSWORD'),
    database: get('DB_NAME'),
    entities: ENTITIES,
    migrations,
    // 默认走迁移；仅 staging 临时可 DB_SYNCHRONIZE=true（生产禁用，会改表）
    synchronize: get('DB_SYNCHRONIZE') === 'true',
    migrationsRun: get('DB_MIGRATIONS_RUN') === 'true',
    charset: 'utf8mb4',
    // 时区全链路一致：DB 会话 +08:00，DATETIME 存北京时间墙钟（见 timezone.ts）
    timezone: DB_TIMEZONE,
    // MySQL 8 caching_sha2_password 非 TLS 连接需取 RSA 公钥（mysql2 新版默认禁）：
    // 内置 MySQL 已用 mysql_native_password；外部 MySQL 8 无法改插件时显式开此项
    extra: { allowPublicKeyRetrieval: get('DB_ALLOW_PUBLIC_KEY_RETRIEVAL') === 'true' },
    retryAttempts: 10, retryDelay: 3000,
  };
}
