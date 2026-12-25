import * as bcrypt from 'bcryptjs';
import { scrypt, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import { PasswordAlgo, User } from '../entities';

/**
 * 密码双验（迁移阻塞：现网 scrypt vs v2 bcrypt）。
 * - 现行 bcryptjs cost 12（纯 JS 免原生编译；argon2 需原生模块，收益不抵
 *   staging 镜像构建风险，故不选——后续若要迁，password_algo 已预留区分位）。
 * - 旧 scrypt：现网 `scryptSync(password, saltHexString, 64)` hex 哈希 + 独立
 *   salt 列。迁移时打包为 `scrypt$<salt>$<hashHex>` 存 password_hash、
 *   password_algo='scrypt'。注意 salt 是 hex 字符串本身作 salt 入参（现网原样），
 *   不能先 hex 解码，否则校验必失败。
 * - 登录/改密校验通过后若 algo=scrypt，立即 rehash 成 bcrypt 落库（自动升级，
 *   旧格式随之消失）；校验失败不改任何字段。
 */
const scryptAsync = promisify(scrypt) as (password: string, salt: string, keylen: number) => Promise<Buffer>;

export const packScrypt = (salt: string, hashHex: string) => `scrypt$${salt}$${hashHex}`;

export async function hashPasswordBcrypt(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, user: Pick<User, 'passwordHash' | 'passwordAlgo'>): Promise<boolean> {
  if (!user.passwordHash) return false;
  if (user.passwordAlgo === 'scrypt') {
    const m = /^scrypt\$([^$]+)\$([0-9a-fA-F]+)$/.exec(user.passwordHash);
    if (!m) return false;
    const derived = await scryptAsync(password, m[1], 64);
    const stored = Buffer.from(m[2], 'hex');
    return derived.length === stored.length && timingSafeEqual(derived, stored);
  }
  // bcrypt（algo 缺失/未知时按 bcrypt 试，兼容旧行；格式不对 bcryptjs 返回 false）
  try { return await bcrypt.compare(password, user.passwordHash); } catch { return false; }
}

/**
 * 校验 + 自动升级：通过且为 scrypt 时把 user 改成 bcrypt（调用方负责 save）。
 * 返回是否通过；upgraded 供日志/测试断言（不含任何哈希值）。
 */
export async function verifyAndUpgrade(
  password: string, user: User,
): Promise<{ ok: boolean; upgraded: boolean }> {
  const ok = await verifyPassword(password, user);
  if (!ok) return { ok: false, upgraded: false };
  if (user.passwordAlgo === 'scrypt') {
    user.passwordHash = await hashPasswordBcrypt(password);
    user.passwordAlgo = 'bcrypt' as PasswordAlgo;
    return { ok: true, upgraded: true };
  }
  return { ok: true, upgraded: false };
}
