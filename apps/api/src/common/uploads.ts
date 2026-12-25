import { randomBytes } from 'crypto';
import { mkdir, readFile, rm, writeFile } from 'fs/promises';
import { extname, join, resolve, sep } from 'path';

/**
 * 上传图片文件存储（2026-12-24 定版：图片不存数据库，DB 只存链接/路径）。
 * 文件落 UPLOAD_DIR（容器内 /app/uploads，compose bind 挂载部署机本地目录持久化），
 * 对外 URL /uploads/<kind>/<file> 由单容器静态服务；文件名含随机段不可猜、内容变更即新名，
 * 可长缓存 immutable。删除记录时同步删文件（removeUpload）。
 */
export type UploadKind = 'avatars' | 'wallpapers' | 'site' | 'nav-icons';

const MIME_EXT: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif',
  'image/x-icon': '.ico', 'image/vnd.microsoft.icon': '.ico',
};

export function uploadDir(): string {
  return process.env.UPLOAD_DIR || join(__dirname, '..', '..', 'uploads');
}

/** 写文件，返回相对路径（存 DB file_path）与对外 URL（存 avatar_url/wallpaper_url）。 */
export async function saveUpload(kind: UploadKind, userId: number, buf: Buffer, mime: string) {
  const ext = MIME_EXT[mime] ?? '.bin';
  const name = `${userId}-${Date.now()}-${randomBytes(8).toString('hex')}${ext}`;
  const rel = `${kind}/${name}`;
  await mkdir(join(uploadDir(), kind), { recursive: true });
  await writeFile(join(uploadDir(), rel), buf, { mode: 0o644 });
  return { filePath: rel, url: `/uploads/${rel}` };
}

/** 相对路径 -> 磁盘绝对路径；拒绝目录穿越（DB 里被篡改的路径也不能逃出 UPLOAD_DIR）。 */
export function uploadAbsPath(rel: string): string {
  const base = resolve(uploadDir());
  const abs = resolve(base, rel);
  if (abs !== base && !abs.startsWith(base + sep)) throw new Error('invalid upload path');
  return abs;
}

export async function readUpload(rel: string): Promise<Buffer> {
  return readFile(uploadAbsPath(rel));
}

/** 删文件（不存在视为已删，不抛错阻断删记录）。 */
export async function removeUpload(rel: string | null | undefined): Promise<void> {
  if (!rel) return;
  try { await rm(uploadAbsPath(rel), { force: true }); } catch { /* 路径非法/已删：忽略 */ }
}

export function extOf(filePath: string): string { return extname(filePath); }
