import { fetchGroupsRaw, createGroup, createItem, createFolder, addItemToFolder } from './nav'
import { promptsApi, skillsApi, notesApi, todosApi } from './content'
import { serversApi } from './servers'
import type { AuthUser } from './types'

/**
 * 导入导出（个人中心）：JSON 备份文件，前端走现有接口，无后端新表。
 * - 导出：只导自己的私有导航（分组/链接/文件夹）+ 四件套中自己的 + 服务器配置元数据。
 *   服务器凭据（SSH 密码/私钥、TLS 证书、agent token）永不导出，导入后需重新填写。
 *   公共内容不导出（管理员维护，导入方站点自有）。
 * - 导入：一律建为私有；同名分组复用、同组同 URL 链接跳过、同名服务器跳过；
 *   逐条容错，汇总成功/跳过/失败，不因一条坏数据中断。
 */
export interface BackupFile {
  app: 'geeknav'; version: 1; exportedAt: string
  groups: Array<{
    name: string; icon?: string | null
    items: Array<{ title: string; url: string; lanUrl?: string | null; description?: string | null; iconUrl?: string | null }>
    folders: Array<{ name: string; icon?: string | null; itemUrls: string[] }>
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
    fetchGroupsRaw(), promptsApi.list(), skillsApi.list(), notesApi.list(), todosApi.list(),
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
      folders: mine(g.folders).map((f) => ({
        name: f.name, icon: f.icon, itemUrls: f.items.map((i) => i.url),
      })),
    })),
    prompts: strip(mine(prompts) as any, ['title', 'content', 'category', 'tags']),
    skills: strip(mine(skills) as any, ['title', 'content', 'description', 'sourceUrl', 'version', 'tags']),
    notes: strip(mine(notes) as any, ['title', 'content', 'pinned', 'remindAt']),
    todos: strip(mine(todos) as any, ['title', 'description', 'done', 'dueAt', 'priority']),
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
    folders: b.groups.reduce((n, g) => n + g.folders.length, 0),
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

export async function importBackup(b: BackupFile, me: AuthUser, onProgress?: (msg: string) => void): Promise<ImportResult> {
  const res: ImportResult = { created: 0, skipped: 0, failed: 0, errors: [] }
  const attempt = async (label: string, fn: () => Promise<'created' | 'skipped'>) => {
    try { res[await fn()]++ } catch (e) {
      res.failed++
      if (res.errors.length < 8) res.errors.push(`${label}：${e instanceof Error ? e.message : '失败'}`)
    }
  }
  const existing = await fetchGroupsRaw()
  const myGroups = new Map(existing.filter((g) => g.ownerId === me.id).map((g) => [g.name, g]))

  for (const g of b.groups) {
    onProgress?.(`导入分组「${g.name}」…`)
    let group = myGroups.get(g.name)
    if (!group) {
      try {
        const created = await createGroup({ name: g.name, icon: g.icon ?? undefined, visibility: 'private' })
        group = { ...created, items: [], folders: [] }
        myGroups.set(g.name, group); res.created++
      } catch (e) {
        res.failed++; res.errors.push(`分组「${g.name}」：${e instanceof Error ? e.message : '失败'}`)
        continue
      }
    } else res.skipped++
    const knownUrls = new Map(group.items.map((i) => [i.url, i.id]))
    for (const item of g.items) {
      if (knownUrls.has(item.url)) { res.skipped++; continue }
      await attempt(`链接「${item.title}」`, async () => {
        const created = await createItem({
          groupId: group!.id, title: item.title, url: item.url,
          lanUrl: item.lanUrl ?? undefined, description: item.description ?? undefined,
          iconUrl: item.iconUrl ?? undefined, visibility: 'private',
        })
        knownUrls.set(item.url, created.id)
        return 'created'
      })
    }
    const knownFolders = new Set(group.folders.map((f) => f.name))
    for (const folder of g.folders) {
      if (knownFolders.has(folder.name)) { res.skipped++; continue }
      await attempt(`文件夹「${folder.name}」`, async () => {
        const created = await createFolder({
          groupId: group!.id, name: folder.name, icon: folder.icon ?? undefined, visibility: 'private',
        })
        for (const url of folder.itemUrls) {
          const itemId = knownUrls.get(url)
          if (itemId) await addItemToFolder(created.id, itemId).catch(() => undefined)
        }
        return 'created'
      })
    }
  }

  const contentJobs: Array<[string, Array<Record<string, unknown>>, { list: () => Promise<any[]>; create: (i: any) => Promise<unknown> }]> = [
    ['提示词', b.prompts, promptsApi], ['Skill', b.skills, skillsApi],
    ['备忘', b.notes, notesApi], ['待办', b.todos, todosApi],
  ]
  for (const [label, rows, api] of contentJobs) {
    if (!rows.length) continue
    onProgress?.(`导入${label}…`)
    const titles = new Set((await api.list().catch(() => [])).filter((r: any) => r.ownerId === me.id).map((r: any) => r.title))
    for (const row of rows) {
      if (titles.has(String(row.title))) { res.skipped++; continue }
      await attempt(`${label}「${String(row.title)}」`, async () => {
        await api.create({ ...row, visibility: 'private' })
        return 'created'
      })
    }
  }

  if (b.servers.length) {
    onProgress?.('导入服务器配置（不含凭据，需重新填写）…')
    const existingServers = await serversApi.list().catch(() => [])
    const keys = new Set(existingServers.map((s) => `${s.name}|${s.host}`))
    for (const s of b.servers) {
      if (keys.has(`${s.name}|${s.host}`)) { res.skipped++; continue }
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
  return res
}

/**
 * 浏览器书签 HTML 导入（Chrome/Edge/Firefox/Safari 导出的 Netscape Bookmark 格式）。
 * 映射：顶层文件夹（如「书签栏」）→ 分组，子文件夹 → 文件夹（更深层级以「A / B」扁平），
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
  const ensureFolder = (g: BackupFile['groups'][number], name: string) => {
    const key = name.slice(0, 128)
    let f = g.folders.find((x) => x.name === key)
    if (!f) { f = { name: key, itemUrls: [] }; g.folders.push(f) }
    return f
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
        else if (path.length >= 2) ensureFolder(ensureGroup(path[0]), path.slice(1).join(' / '))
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
          const folder = ensureFolder(group, path.slice(1).join(' / '))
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
