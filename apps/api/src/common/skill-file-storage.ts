import { createHash, randomBytes } from 'crypto';
import { existsSync } from 'fs';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'fs/promises';
import { join } from 'path';

/**
 * Skill 整包文件与快照大文本的内容寻址文件存储（2026-12-31 定版：大文件不存数据库）。
 *
 * 背景：skill_files.content + api_snapshots 全量 JSON 曾把单份快照撑到 >6MB，
 * 超过 MySQL max_allowed_packet 后所有 Skill 写入 500。改后：
 * - 数据库只存元数据（path/size/hash/storage_key），文件本体按 SHA-256 落盘去重；
 * - 快照只存清单，长文本替换成 { __blob: hash } 引用，恢复时按引用还原；
 * - 存储目录在 DATA_DIR 下（私有数据卷），绝不进 UPLOAD_DIR（那是公开静态目录）。
 * 路径：$SKILL_FILE_DIR 或 $DATA_DIR/skill-files/<hash前2位>/<hash>。
 * 零配置 SQLite / FnOS 原生包都带 DATA_DIR，同样成立；裸跑无 /data 时回落 ./data。
 */
const HASH_RE = /^[a-f0-9]{64}$/;
/** 快照里超过此长度的字符串落盘引用（清单保持 KB 级） */
export const SNAPSHOT_BLOB_MIN = 8192;
/** GC 宽限：刚写入的 blob 可能还没被 DB 引用（导入事务未提交），不删新文件 */
const GC_GRACE_MS = 60 * 60 * 1000;

export function skillFileRoot(): string {
  if (process.env.SKILL_FILE_DIR) return process.env.SKILL_FILE_DIR;
  const dataDir = process.env.DATA_DIR;
  if (dataDir) return join(dataDir, 'skill-files');
  if (existsSync('/data')) return join('/data', 'skill-files');
  return join(process.cwd(), 'data', 'skill-files');
}

export function isBlobHash(v: unknown): v is string {
  return typeof v === 'string' && HASH_RE.test(v);
}

export function sha256Text(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

function blobPath(hash: string): string {
  if (!isBlobHash(hash)) throw new Error('invalid blob hash');
  return join(skillFileRoot(), hash.slice(0, 2), hash);
}

/** 内容落盘（已存在不重写，内容寻址天然去重），返回哈希即 storage_key。 */
export async function putBlob(content: string): Promise<string> {
  const hash = sha256Text(content);
  const abs = blobPath(hash);
  if (existsSync(abs)) return hash;
  await mkdir(join(skillFileRoot(), hash.slice(0, 2)), { recursive: true, mode: 0o700 });
  const tmp = `${abs}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
  await writeFile(tmp, content, { encoding: 'utf8', mode: 0o600 });
  try {
    await rename(tmp, abs);
  } catch {
    // 并发同内容：对方已落盘则视为成功
    await rm(tmp, { force: true }).catch(() => undefined);
    if (!existsSync(abs)) throw new Error('skill file blob write failed');
  }
  return hash;
}

export async function getBlob(hash: string): Promise<string | null> {
  if (!isBlobHash(hash)) return null;
  try {
    return await readFile(blobPath(hash), 'utf8');
  } catch {
    return null;
  }
}

export function hasBlob(hash: string): boolean {
  return isBlobHash(hash) && existsSync(blobPath(hash));
}

/** 递归把长字符串替换成 { __blob: hash }（快照清单化）；短文本原样保留可读性。 */
export async function externalizeLongStrings(value: any): Promise<any> {
  if (typeof value === 'string') {
    return value.length > SNAPSHOT_BLOB_MIN ? { __blob: await putBlob(value) } : value;
  }
  if (Array.isArray(value)) {
    const out = [];
    for (const v of value) out.push(await externalizeLongStrings(v));
    return out;
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) out[k] = await externalizeLongStrings(v);
    return out;
  }
  return value;
}

function isBlobRef(v: any): boolean {
  return !!v && typeof v === 'object' && !Array.isArray(v)
    && Object.keys(v).length === 1 && isBlobHash(v.__blob);
}

/** 收集数据里引用的全部 blob 哈希（__blob 引用 + storageKey 字段）。 */
export function collectBlobRefs(value: any, into = new Set<string>()): Set<string> {
  if (isBlobRef(value)) { into.add(value.__blob); return into; }
  if (Array.isArray(value)) { for (const v of value) collectBlobRefs(v, into); return into; }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if ((k === 'storageKey' || k === 'storage_key') && isBlobHash(v)) into.add(v);
      else collectBlobRefs(v, into);
    }
  }
  return into;
}

/** 还原 { __blob } 引用；blob 缺失直接报错，避免恢复出残缺数据还报成功。 */
export async function expandBlobRefs(value: any): Promise<any> {
  if (isBlobRef(value)) {
    const content = await getBlob(value.__blob);
    if (content == null) throw new Error(`快照引用的文件缺失（${value.__blob.slice(0, 12)}…），无法恢复`);
    return content;
  }
  if (Array.isArray(value)) {
    const out = [];
    for (const v of value) out.push(await expandBlobRefs(v));
    return out;
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) out[k] = await expandBlobRefs(v);
    return out;
  }
  return value;
}

/**
 * 孤儿 blob 回收：引用来源 = skill_files.storage_key + 全部快照清单引用。
 * 只删超过宽限期且无人引用的文件；任何一步失败都放弃本轮（宁可留垃圾不误删）。
 */
export async function gcSkillFileBlobs(ds: any, graceMs = GC_GRACE_MS): Promise<number> {
  try {
    if (!ds?.query) return 0;
    const referenced = new Set<string>();
    const fileRows = await ds.query(
      'SELECT storage_key AS k FROM skill_files WHERE storage_key IS NOT NULL');
    for (const r of fileRows) if (isBlobHash(r.k)) referenced.add(r.k);
    const snapRows = await ds.query('SELECT data FROM api_snapshots');
    for (const r of snapRows) {
      const text = typeof r.data === 'string' ? r.data : '';
      for (const m of text.matchAll(/"(?:__blob|storageKey|storage_key)":"([a-f0-9]{64})"/g))
        referenced.add(m[1]);
    }
    const root = skillFileRoot();
    if (!existsSync(root)) return 0;
    let removed = 0;
    const now = Date.now();
    for (const prefix of await readdir(root)) {
      if (!/^[a-f0-9]{2}$/.test(prefix)) continue;
      const dir = join(root, prefix);
      for (const name of await readdir(dir)) {
        if (!isBlobHash(name) || referenced.has(name)) continue;
        const abs = join(dir, name);
        const st = await stat(abs).catch(() => null);
        if (!st || now - st.mtimeMs < graceMs) continue;
        await rm(abs, { force: true });
        removed++;
      }
    }
    return removed;
  } catch {
    return 0;
  }
}
