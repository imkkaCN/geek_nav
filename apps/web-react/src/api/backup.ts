import { fetchGroupsRaw, importNavBatch, type ImportNavGroup } from './nav'
import { knowledgeApi, promptsApi, skillsApi, notesApi, todosApi } from './content'
import { serversApi } from './servers'
import type { AuthUser, NavFolderDto } from './types'

/**
 * 导入导出（个人中心）：JSON 备份文件，导航走批量接口分片导入，无后端新表。
 * - 导出：只导自己的私有导航（分组/链接/文件夹）+ 四件套中自己的 + 服务器配置元数据。
 *   服务器凭据（SSH 密码/私钥、TLS 证书、agent token）永不导出，导入后需重新填写。
 *   公共内容不导出（管理员维护，导入方站点自有）。
 * - 导入：一律建为私有；同名分组复用、同组同 URL 链接跳过、同名服务器跳过；
 *   逐条容错，汇总成功/跳过/失败，不因一条坏数据中断。
 */
/** 备份文件夹节点：多层嵌套，folders 为子文件夹；空文件夹（无链接无子级）也保留 */
export interface BackupFolder {
  name: string; icon?: string | null; description?: string | null
  itemUrls: string[]; folders?: BackupFolder[]
}
export interface BackupFile {
  app: 'geeknav'; version: 1; exportedAt: string
  groups: Array<{
    name: string; icon?: string | null
    items: Array<{ title: string; url: string; lanUrl?: string | null; description?: string | null; iconUrl?: string | null }>
    folders: BackupFolder[]
  }>
  prompts: Array<Record<string, unknown>>
  skills: Array<Record<string, unknown>>
  notes: Array<Record<string, unknown>>
  todos: Array<Record<string, unknown>>
  servers: Array<Record<string, unknown>>
}

const strip = (rows: Array<Record<string, any>>, fields: string[]) =>
  rows.map((r) => Object.fromEntries(fields.filter((f) => r[f] != null).map((f) => [f, r[f]])))

export async function buildBackup(me: AuthUser): Promise<BackupFile> {
  const [groups, prompts, skills, notes, todos, servers] = await Promise.all([
    fetchGroupsRaw(), promptsApi.list(), skillsApi.list(), knowledgeApi.listNotes({ full: true }), todosApi.list(),
    serversApi.list().catch(() => []),
  ])
  const mine = <T extends { ownerId: number | null }>(rows: T[]) => rows.filter((r) => r.ownerId === me.id)
  return {
    app: 'geeknav', version: 1, exportedAt: new Date().toISOString(),
    groups: mine(groups).map((g) => ({
      name: g.name, icon: g.icon,
      items: mine(g.items).map((i) => ({
        title: i.title, url: i.url, lanUrl: i.lanUrl, description: i.description, iconUrl: i.iconUrl,
      })),
      folders: (() => {
        const dump = (f: NavFolderDto): BackupFolder => ({
          name: f.name, icon: f.icon, description: f.description,
          itemUrls: f.items.filter((i) => i.ownerId === me.id).map((i) => i.url),
          folders: (f.folders ?? []).filter((s) => s.ownerId === me.id).map(dump),
        })
        return mine(g.folders).map(dump)
      })(),
    })),
    prompts: strip(mine(prompts) as any, ['title', 'content', 'category', 'tags']),
    skills: strip(mine(skills) as any, ['title', 'content', 'description', 'sourceUrl', 'version', 'tags']),
    notes: strip(mine(notes) as any, ['title', 'content', 'pinned', 'remindAt', 'tags', 'lastVerifiedAt', 'sourcePath']),
    todos: strip(mine(todos) as any, ['title', 'description', 'done', 'dueAt', 'remindBeforeMin', 'priority']),
    // 服务器只导配置元数据，凭据字段（secret/TLS/token）不在响应里、也不会被导出
    servers: servers.map((s) => ({
      name: s.name, host: s.host, port: s.port, connType: s.connType,
      sshUser: s.sshUser, authType: s.authType, composeDirs: s.composeDirs, sshHostKey: s.sshHostKey,
      agentDockerRead: s.agentDockerRead, agentDockerWrite: s.agentDockerWrite, agentTerminal: s.agentTerminal,
    })),
  }
}

export function backupCounts(b: BackupFile) {
  return {
    groups: b.groups.length,
    items: b.groups.reduce((n, g) => n + g.items.length, 0),
    folders: b.groups.reduce((n, g) => {
      const count = (fs: BackupFolder[]): number =>
        fs.reduce((m, f) => m + 1 + count(f.folders ?? []), 0)
      return n + count(g.folders)
    }, 0),
    prompts: b.prompts.length, skills: b.skills.length,
    notes: b.notes.length, todos: b.todos.length, servers: b.servers.length,
  }
}

export function parseBackup(text: string): BackupFile {
  const data = JSON.parse(text) as Partial<BackupFile>
  if ((data.app !== 'geeknav' && data.app !== 'home-nav') || !Array.isArray(data.groups))
    throw new Error('不是 GeekNav 备份文件（缺少 app/groups 字段）')
  return {
    app: 'geeknav', version: 1, exportedAt: data.exportedAt ?? '',
    groups: data.groups, prompts: data.prompts ?? [], skills: data.skills ?? [],
    notes: data.notes ?? [], todos: data.todos ?? [], servers: data.servers ?? [],
  }
}

export interface ImportResult { created: number; skipped: number; failed: number; errors: string[] }
export interface ImportProgress { done: number; total: number; label: string }

/** 每片约 100 条链接：541 条书签约 6 个请求（旧版逐条 700+ 请求），进度按片推进 */
const IMPORT_CHUNK_ITEMS = 100

interface NavChunk { groups: ImportNavGroup[]; units: number; label: string }
const countFolders = (fs: BackupFolder[]): number =>
  fs.reduce((n, f) => n + 1 + countFolders(f.folders ?? []), 0)

/**
 * 把分组切成导入片：大分组按 100 条切片（文件夹放最后一片，归属按 URL 在后端解析），
 * 小分组整组打包进同一片。units = 本片计入进度的分组+链接+文件夹数。
 */
function chunkNavGroups(groups: BackupFile['groups']): NavChunk[] {
  const chunks: NavChunk[] = []
  let pack: ImportNavGroup[] = []
  let packItems = 0
  let packUnits = 0
  const flush = () => {
    if (!pack.length) return
    chunks.push({ groups: pack, units: packUnits, label: `导入分组「${pack[0].name}」${pack.length > 1 ? ` 等 ${pack.length} 组` : ''}…` })
    pack = []; packItems = 0; packUnits = 0
  }
  for (const g of groups) {
    if (g.items.length > IMPORT_CHUNK_ITEMS) {
      flush()
      for (let i = 0; i < g.items.length; i += IMPORT_CHUNK_ITEMS) {
        const last = i + IMPORT_CHUNK_ITEMS >= g.items.length
        const items = g.items.slice(i, i + IMPORT_CHUNK_ITEMS)
        const folders = last ? g.folders : []
        chunks.push({
          groups: [{ name: g.name, icon: g.icon, countGroup: i === 0, items, folders }],
          units: (i === 0 ? 1 : 0) + items.length + countFolders(folders),
          label: `导入分组「${g.name}」${Math.floor(i / IMPORT_CHUNK_ITEMS) + 1}/${Math.ceil(g.items.length / IMPORT_CHUNK_ITEMS)}…`,
        })
      }
    } else {
      if (pack.length && packItems + g.items.length > IMPORT_CHUNK_ITEMS) flush()
      pack.push({ name: g.name, icon: g.icon, items: g.items, folders: g.folders })
      packItems += g.items.length
      packUnits += 1 + g.items.length + countFolders(g.folders)
    }
  }
  flush()
  return chunks
}

export async function importBackup(b: BackupFile, me: AuthUser, onProgress?: (p: ImportProgress) => void): Promise<ImportResult> {
  const res: ImportResult = { created: 0, skipped: 0, failed: 0, errors: [] }
  const counts = backupCounts(b)
  const total = counts.groups + counts.items + counts.folders
    + counts.prompts + counts.skills + counts.notes + counts.todos + counts.servers
  let done = 0
  const report = (label: string) => onProgress?.({ done: Math.min(done, total), total, label })
  const attempt = async (label: string, fn: () => Promise<'created' | 'skipped'>) => {
    try { res[await fn()]++ } catch (e) {
      res.failed++
      if (res.errors.length < 8) res.errors.push(`${label}：${e instanceof Error ? e.message : '失败'}`)
    } finally { done++; report(`导入${label.split('「')[0]}…`) }
  }
  report('准备导入…')

  // 导航部分：批量接口分片导入。链接只验格式不探活，localhost/内网地址照样导入。
  for (const chunk of chunkNavGroups(b.groups)) {
    report(chunk.label)
    try {
      const r = await importNavBatch(chunk.groups)
      res.created += r.created; res.skipped += r.skipped; res.failed += r.failed
      for (const err of r.errors) if (res.errors.length < 8) res.errors.push(err)
    } catch (e) {
      res.failed += chunk.units
      if (res.errors.length < 8)
        res.errors.push(`${chunk.label.replace(/…$/, '')}：${e instanceof Error ? e.message : '失败'}`)
    }
    done += chunk.units
    report(chunk.label)
  }

  const contentJobs: Array<[string, Array<Record<string, unknown>>, { list: () => Promise<any[]>; create: (i: any) => Promise<unknown> }]> = [
    ['提示词', b.prompts, promptsApi], ['Skill', b.skills, skillsApi],
    ['知识库', b.notes, notesApi], ['待办', b.todos, todosApi],
  ]
  for (const [label, rows, api] of contentJobs) {
    if (!rows.length) continue
    report(`导入${label}…`)
    const titles = new Set((await api.list().catch(() => [])).filter((r: any) => r.ownerId === me.id).map((r: any) => r.title))
    for (const row of rows) {
      if (titles.has(String(row.title))) { res.skipped++; done++; report(`导入${label}…`); continue }
      await attempt(`${label}「${String(row.title)}」`, async () => {
        await api.create({ ...row, visibility: 'private' })
        return 'created'
      })
    }
  }

  if (b.servers.length) {
    report('导入服务器配置（不含凭据，需重新填写）…')
    const existingServers = await serversApi.list().catch(() => [])
    const keys = new Set(existingServers.map((s) => `${s.name}|${s.host}`))
    for (const s of b.servers) {
      if (keys.has(`${s.name}|${s.host}`)) { res.skipped++; done++; report('导入服务器配置…'); continue }
      await attempt(`服务器「${String(s.name)}」`, async () => {
        await serversApi.create({
          name: String(s.name), host: String(s.host || 'localhost'),
          port: typeof s.port === 'number' ? s.port : undefined,
          connType: s.connType as any, sshUser: (s.sshUser as string) || undefined,
          authType: (s.authType as any) || 'none',
          composeDirs: (s.composeDirs as string) || undefined,
          sshHostKey: (s.sshHostKey as string) || undefined,
          agentDockerRead: s.agentDockerRead === true,
          // 写/终端是高权限能力，导入不自动开启（防备份文件被改后悄悄授权），需在个人中心手动打开
          agentDockerWrite: false, agentTerminal: false,
        })
        return 'created'
      })
    }
  }
  done = total
  report('导入完成')
  return res
}

/**
 * 浏览器书签 HTML 导入（Chrome/Edge/Firefox/Safari 导出的 Netscape Bookmark 格式）。
 * 映射：顶层文件夹（如「书签栏」）→ 分组，其下按真实层级建嵌套文件夹（空文件夹也保留），
 * 根目录散链 →「浏览器书签」分组。只收 http(s)，javascript:/chrome:// 等跳过计数。
 * 转成 BackupFile 后复用 importBackup：私有、同名分组复用、同组同 URL 跳过。
 */
export interface BookmarksParse { backup: BackupFile; links: number; skipped: number }

const decodeEntities = (s: string) => s
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))

export function parseBookmarksHtml(text: string): BookmarksParse {
  if (!/NETSCAPE-Bookmark/i.test(text) && !/<DL[\s>]/i.test(text))
    throw new Error('不是浏览器导出的书签 HTML 文件')
  const groups = new Map<string, BackupFile['groups'][number]>()
  const ensureGroup = (name: string) => {
    const key = name.slice(0, 128) || '浏览器书签'
    let g = groups.get(key)
    if (!g) { g = { name: key, items: [], folders: [] }; groups.set(key, g) }
    return g
  }
  const ensureFolderPath = (g: BackupFile['groups'][number], path: string[]) => {
    let level = g.folders
    let node: BackupFolder | null = null
    for (const raw of path) {
      const key = raw.slice(0, 128) || '未命名文件夹'
      node = level.find((x) => x.name === key) ?? null
      if (!node) { node = { name: key, itemUrls: [], folders: [] }; level.push(node) }
      level = node.folders!
    }
    return node!
  }
  let links = 0; let skipped = 0
  const stack: Array<string | null> = []
  let pendingFolder: string | null = null
  let capture: 'h3' | 'a' | null = null
  let captureText = ''
  let captureHref = ''
  const token = /<(\/?)(DL|DT|H3|A)\b([^>]*)>|([^<]+)/gi
  let m: RegExpExecArray | null
  while ((m = token.exec(text))) {
    const [, close, tagRaw, attrs, textNode] = m
    if (textNode !== undefined) { if (capture) captureText += textNode; continue }
    const tag = tagRaw.toUpperCase()
    if (tag === 'DL') {
      if (close) stack.pop()
      else {
        stack.push(pendingFolder); pendingFolder = null
        const path = stack.filter((x): x is string => !!x)
        if (path.length === 1) ensureGroup(path[0])
        else if (path.length >= 2) ensureFolderPath(ensureGroup(path[0]), path.slice(1))
      }
    } else if (tag === 'H3') {
      if (!close) { capture = 'h3'; captureText = '' }
      else { pendingFolder = decodeEntities(captureText).trim() || '未命名文件夹'; capture = null }
    } else if (tag === 'A') {
      if (!close) {
        capture = 'a'; captureText = ''
        captureHref = decodeEntities(/href\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? /href\s*=\s*'([^']*)'/i.exec(attrs)?.[1] ?? '')
      } else if (capture === 'a') {
        capture = null
        const url = captureHref.trim()
        if (!/^https?:\/\//i.test(url) || url.length > 2048 || links >= 10000) { skipped++; continue }
        const path = stack.filter((x): x is string => !!x)
        const group = ensureGroup(path[0] ?? '浏览器书签')
        let title = decodeEntities(captureText).trim()
        if (!title) { try { title = new URL(url).hostname } catch { title = url } }
        if (!group.items.some((i) => i.url === url))
          group.items.push({ title: title.slice(0, 255), url })
        if (path.length >= 2) {
          const folder = ensureFolderPath(group, path.slice(1))
          if (!folder.itemUrls.includes(url)) folder.itemUrls.push(url)
        }
        links++
      }
    }
  }
  const list = [...groups.values()].filter((g) => g.items.length || g.folders.length)
  if (!links) throw new Error('书签文件里没有可导入的 http(s) 链接')
  return {
    links, skipped,
    backup: { app: 'geeknav', version: 1, exportedAt: '', groups: list, prompts: [], skills: [], notes: [], todos: [], servers: [] },
  }
}
