import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

/**
 * 服务器凭据加密：AES-256-GCM，格式 v1:<iv b64>:<tag b64>:<ciphertext b64>。
 * 主密钥只从环境变量 MASTER_KEY 读取（32 字节，base64 或 64 位 hex），不进库/不进仓/不回传。
 * 未配置或格式不对时抛带 code 的错误，由 service 转 503，绝不降级明文存储。
 */
export class MasterKeyError extends Error {
  code = 'MASTER_KEY_NOT_CONFIGURED';
}

export function parseMasterKey(raw: string | undefined | null): Buffer {
  if (!raw) throw new MasterKeyError('MASTER_KEY 未配置，无法加密存储凭据');
  const v = raw.trim();
  const buf = /^[0-9a-fA-F]{64}$/.test(v) ? Buffer.from(v, 'hex') : Buffer.from(v, 'base64');
  if (buf.length !== 32) throw new MasterKeyError('MASTER_KEY 必须是 32 字节（base64 或 64 位 hex）');
  return buf;
}

export function encryptSecret(plain: string, masterKeyRaw: string | undefined | null): string {
  const key = parseMasterKey(masterKeyRaw);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

/** 仅供后端内部使用（Docker/SSH 连接时），永不经接口回传。 */
export function decryptSecret(stored: string, masterKeyRaw: string | undefined | null): string {
  const key = parseMasterKey(masterKeyRaw);
  const [ver, ivB64, tagB64, ctB64] = stored.split(':');
  if (ver !== 'v1' || !ivB64 || !tagB64 || !ctB64) throw new Error('凭据密文格式不支持');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
}

export const sha256Hex = (s: string) => createHash('sha256').update(s).digest('hex');
