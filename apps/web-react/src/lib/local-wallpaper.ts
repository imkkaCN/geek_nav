/** 访客自定义壁纸：压缩后存本浏览器 IndexedDB，不入库、不同步。
 *  IndexedDB 不可用（隐私模式等）时退回 localStorage dataURL。 */

const DB_NAME = 'geeknav-local'
const STORE = 'kv'
const KEY = 'wallpaper'
const LS_KEY = 'geeknav-local-wallpaper'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idb<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally { db.close() }
}

export async function loadLocalWallpaper(): Promise<string | null> {
  try {
    const v = await idb<string | undefined>('readonly', (s) => s.get(KEY))
    if (typeof v === 'string' && v) return v
  } catch { /* 退回 localStorage */ }
  try { return localStorage.getItem(LS_KEY) } catch { return null }
}

export async function saveLocalWallpaper(dataUrl: string): Promise<void> {
  try {
    await idb('readwrite', (s) => s.put(dataUrl, KEY))
    try { localStorage.removeItem(LS_KEY) } catch { /* ignore */ }
    return
  } catch { /* 退回 localStorage */ }
  localStorage.setItem(LS_KEY, dataUrl) // 容量不足会抛，调用方提示
}

export async function deleteLocalWallpaper(): Promise<void> {
  try { await idb('readwrite', (s) => s.delete(KEY)) } catch { /* ignore */ }
  try { localStorage.removeItem(LS_KEY) } catch { /* ignore */ }
}

/** 压到最长边 1920 的 JPEG（0.85），控制本地占用；GIF 取首帧 */
export async function compressWallpaper(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法处理图片')
    ctx.drawImage(bitmap, 0, 0, w, h)
    return canvas.toDataURL('image/jpeg', 0.85)
  } finally { bitmap.close() }
}
