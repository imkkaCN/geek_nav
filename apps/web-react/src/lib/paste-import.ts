// 粘贴导入解析器：聊天 AI（豆包等装不了 Skill、调不了 API）整理出的内容，
// 用户复制回来粘贴，这里解析成五类批量导入接口的 entries，预览确认后才写入。
// 纯函数、无浏览器依赖，可单测（apps/web-react/test/paste-import.test.ts）。
// 字段与后端 DTO 对齐：
//   bookmarks POST /api/bookmarks/import {title,url,description?,group?,folderPath?}
//   todos     POST /api/todos/import     {title,description?,dueAt?,priority?}
//   notes     POST /api/notes/import     {sourcePath,title,content,tags?,categoryPath?,pinned?}
//   prompts   POST /api/prompts/import   {title,content,category?,tags?}
//   skills    POST /api/skills/import    {name?,title,content,description?,sourceUrl?,version?,tags?}

import { looksLikeSkillMd, parseSkillMd } from './skill-md.ts'

export type PasteKind = 'bookmarks' | 'todos' | 'notes' | 'prompts' | 'skills'

export interface BookmarkEntry { title: string; url: string; description?: string; group?: string; folderPath?: string }
export interface TodoEntry { title: string; description?: string; dueAt?: string; priority?: 'low' | 'normal' | 'high' }
export interface NoteEntry { sourcePath: string; title: string; content: string; tags?: string; categoryPath?: string; pinned?: boolean }
export interface PromptEntry { title: string; content: string; category?: string; tags?: string }
export interface SkillEntry { name?: string; title: string; content: string; description?: string; sourceUrl?: string; licenseUrl?: string; version?: string; tags?: string }

export interface PasteData {
  bookmarks: BookmarkEntry[]
  todos: TodoEntry[]
  notes: NoteEntry[]
  prompts: PromptEntry[]
  skills: SkillEntry[]
}

export interface PasteParseResult {
  ok: boolean
  format: 'json' | 'markdown' | 'links' | null
  data: PasteData
  total: number
  /** 阻断性问题（解析不出任何条目时说明原因） */
  error: string | null
  /** 非阻断提醒：跳过的坏条目、超上限截断等 */
  warnings: string[]
}

export const PASTE_KINDS: PasteKind[] = ['bookmarks', 'todos', 'notes', 'prompts', 'skills']
export const PASTE_KIND_LABEL: Record<PasteKind, string> = {
  bookmarks: '书签', todos: '待办', notes: '知识库', prompts: '提示词', skills: 'Skill',
}
/** 与后端 DTO 的 ArrayMaxSize 一致 */
const LIMITS: Record<PasteKind, number> = { bookmarks: 500, todos: 200, notes: 200, prompts: 200, skills: 200 }

const emptyData = (): PasteData => ({ bookmarks: [], todos: [], notes: [], prompts: [], skills: [] })

/** 复制给聊天 AI 的话术：让它把用户内容整理成固定 JSON，只输出代码块。 */
export const PASTE_PROMPT_TEMPLATE = `请把我下面给你的内容整理成固定格式的 JSON，我要导入我的 GeekNav（书签/待办/知识库/提示词/Skill 管理工具）。

要求：
1. 只输出一个 JSON 代码块，不要任何解释、不要前后缀文字。
2. 按内容归类到 bookmarks（书签）/ todos（待办）/ notes（知识库）/ prompts（提示词）/ skills（Skill）五个数组，没有的类省略或留空数组。
3. 链接归 bookmarks：title 用站点或文章名，url 必须是完整网址。分类分两层：第一层大分类放 group（分组名，如 "游戏"、"开发"），分组内的细分放 folderPath（文件夹路径，如 "开放世界"、"文档/教程"）。不要把第一层塞进 folderPath（写成 "游戏/开放世界" 是错的，要写 group:"游戏", folderPath:"开放世界"）。没有把握分类就都省略。description 一句话说明用途。
4. 要做的事归 todos：title 写清做什么，dueAt 是截止时间（ISO 格式如 2027-01-15T18:00:00+08:00，没提到就省略，不要编），priority 只能是 low/normal/high。
5. 值得长期保存的资料归 notes：content 用 Markdown 写清正文，categoryPath 是分类路径（如 "生活/旅行"），tags 是逗号分隔的关键词，sourcePath 用英文小写加连字符的唯一标识（如 travel-japan-2027）。
6. 可复用的 AI 提示词归 prompts：content 是提示词全文，需要每次替换的部分用 [占位符] 标出，category 是用途分类，tags 逗号分隔。
7. 固定流程/操作手册归 skills：name 是英文小写标识，title 中文说明用途，content 用 Markdown 写清什么时候用、步骤、注意事项。注意粘贴导入只能带 Skill 的 MD 正文，带 scripts 等代码文件的 Skill 请提醒我用 GeekNav 的导入 zip/GitHub 或 AI 工具同步，不要假装代码能粘贴过来。
8. 不要编造我没给的网址、日期和内容；同一条不要重复输出。

格式示例（只是示例，换成我的真实内容）：
\`\`\`json
{
  "bookmarks": [
    { "title": "示例站点", "url": "https://example.com/", "group": "开发", "folderPath": "文档", "description": "一句话说明用途" }
  ],
  "todos": [
    { "title": "续费域名", "dueAt": "2027-01-15T18:00:00+08:00", "priority": "high" }
  ],
  "notes": [
    { "sourcePath": "travel-japan-2027", "title": "日本旅行清单", "content": "## 证件\\n- 护照", "categoryPath": "生活/旅行", "tags": "旅行,日本" }
  ],
  "prompts": [
    { "title": "中英翻译", "content": "把下面文本翻译成英文：[文本]", "category": "翻译", "tags": "翻译" }
  ],
  "skills": [
    { "name": "weekly-report", "title": "写周报流程", "content": "## 步骤\\n1. 汇总本周事项", "tags": "办公" }
  ]
}
\`\`\`

我的内容如下（链接、聊天记录、文档、想法都可以，整段粘贴在这里）：
【把你的内容粘贴在这里】`

export const PASTE_FORMAT_EXAMPLE = `- [示例站点](https://example.com/) — 一句话说明
https://example.org/
或粘贴聊天 AI 输出的 JSON 代码块`

// ---------- 字段清洗 ----------

function str(v: unknown, max: number): string | undefined {
  if (typeof v === 'number' || typeof v === 'boolean') v = String(v)
  if (typeof v !== 'string') return undefined
  const s = v.trim().slice(0, max)
  return s || undefined
}

function tags(v: unknown): string | undefined {
  if (Array.isArray(v)) return str(v.filter((x) => typeof x === 'string').join(','), 255)
  return str(v, 255)
}

/** 链接只验格式不探活；缺协议的域名补 https:// */
function cleanUrl(v: unknown): string | null {
  const raw = str(v, 2048)
  if (!raw) return null
  const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`
  try {
    const u = new URL(withProto)
    if (!['http:', 'https:', 'ftp:'].includes(u.protocol) || !u.hostname.includes('.') && u.hostname !== 'localhost') return null
    return withProto
  } catch { return null }
}

function cleanDueAt(v: unknown): string | undefined {
  const s = str(v, 64)
  if (!s) return undefined
  const d = new Date(s.replace(' ', 'T'))
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}

function cleanPriority(v: unknown): TodoEntry['priority'] {
  const s = String(v ?? '').trim().toLowerCase()
  if (['high', '高', '紧急', '重要'].includes(s)) return 'high'
  if (['low', '低'].includes(s)) return 'low'
  if (['normal', '中', '普通'].includes(s)) return 'normal'
  return undefined
}

/** notes 去重键：AI 没给 sourcePath 时按标题生成，同标题再导是更新不是重复 */
export function noteSourcePath(v: unknown, title: string): string {
  const given = str(v, 191)
  if (given) return given
  const slug = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 120)
  return `paste-import/${slug || 'note'}`
}

type Raw = Record<string, unknown>
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)

function normalize(kind: PasteKind, raw: Raw, warnings: string[], idx: number): PasteData[PasteKind][number] | null {
  const bad = (why: string) => { warnings.push(`${PASTE_KIND_LABEL[kind]}第 ${idx + 1} 条跳过：${why}`); return null }
  switch (kind) {
    case 'bookmarks': {
      const url = cleanUrl(raw.url ?? raw.link ?? raw.href)
      if (!url) return bad('网址缺失或格式不对')
      const title = str(raw.title ?? raw.name, 255) || new URL(url).hostname
      return {
        title, url,
        description: str(raw.description ?? raw.desc ?? raw.note, 512),
        group: str(raw.group, 128),
        folderPath: str(raw.folderPath ?? raw.folder, 512),
      }
    }
    case 'todos': {
      const title = str(raw.title ?? raw.name ?? raw.text, 255)
      if (!title) return bad('缺标题')
      return {
        title,
        description: str(raw.description ?? raw.desc ?? raw.note, 5000),
        dueAt: cleanDueAt(raw.dueAt ?? raw.due ?? raw.deadline),
        priority: cleanPriority(raw.priority),
      }
    }
    case 'notes': {
      const title = str(raw.title ?? raw.name, 255)
      const content = str(raw.content ?? raw.body ?? raw.text, 100000)
      if (!title) return bad('缺标题')
      if (!content) return bad('缺正文')
      return {
        sourcePath: noteSourcePath(raw.sourcePath, title), title, content,
        tags: tags(raw.tags),
        categoryPath: str(raw.categoryPath ?? raw.category, 512),
        pinned: raw.pinned === true || undefined,
      }
    }
    case 'prompts': {
      const title = str(raw.title ?? raw.name, 255)
      const content = str(raw.content ?? raw.body ?? raw.text, 100000)
      if (!title) return bad('缺标题')
      if (!content) return bad('缺正文')
      return { title, content, category: str(raw.category, 64), tags: tags(raw.tags) }
    }
    case 'skills': {
      const title = str(raw.title ?? raw.name, 255)
      const content = str(raw.content ?? raw.body ?? raw.text, 100000)
      if (!title) return bad('缺标题')
      if (!content) return bad('缺正文')
      const sourceUrl = raw.sourceUrl ? cleanUrl(raw.sourceUrl) ?? undefined : undefined
      return {
        name: str(raw.name, 100), title, content,
        description: str(raw.description ?? raw.desc, 1000),
        sourceUrl, licenseUrl: raw.licenseUrl ? cleanUrl(raw.licenseUrl) ?? undefined : undefined, version: str(raw.version, 32), tags: tags(raw.tags),
      }
    }
  }
}

// ---------- JSON 解析 ----------

const KIND_ALIASES: Record<string, PasteKind> = {
  bookmarks: 'bookmarks', bookmark: 'bookmarks', links: 'bookmarks', '书签': 'bookmarks',
  todos: 'todos', todo: 'todos', tasks: 'todos', '待办': 'todos',
  notes: 'notes', note: 'notes', knowledge: 'notes', '知识库': 'notes', '笔记': 'notes',
  prompts: 'prompts', prompt: 'prompts', '提示词': 'prompts',
  skills: 'skills', skill: 'skills',
}

/** 顶层是数组/单条时按字段猜类别 */
function guessKind(raw: Raw): PasteKind | null {
  if (raw.url || raw.link || raw.href) return 'bookmarks'
  if (raw.sourcePath || raw.categoryPath) return 'notes'
  if (raw.version || raw.sourceUrl) return 'skills'
  if (raw.content || raw.body) return raw.category ? 'prompts' : 'prompts'
  if (raw.title || raw.name || raw.text) return 'todos'
  return null
}

function dataFromJson(value: unknown, warnings: string[]): PasteData | null {
  const data = emptyData()
  const push = (kind: PasteKind, list: unknown[]) => {
    list.forEach((item, i) => {
      if (!isObj(item)) { warnings.push(`${PASTE_KIND_LABEL[kind]}第 ${i + 1} 条跳过：不是对象`); return }
      const e = normalize(kind, item, warnings, i)
      if (e) (data[kind] as unknown[]).push(e)
    })
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      if (!isObj(item)) { warnings.push(`第 ${i + 1} 条跳过：不是对象`); return }
      const kind = guessKind(item)
      if (!kind) { warnings.push(`第 ${i + 1} 条跳过：看不出是哪一类`); return }
      const e = normalize(kind, item, warnings, i)
      if (e) (data[kind] as unknown[]).push(e)
    })
    return data
  }
  if (!isObj(value)) return null
  let sawKind = false
  for (const [key, v] of Object.entries(value)) {
    const kind = KIND_ALIASES[key.trim().toLowerCase()] ?? KIND_ALIASES[key.trim()]
    if (kind && Array.isArray(v)) { sawKind = true; push(kind, v) }
  }
  if (sawKind) return data
  // 单条对象
  const kind = guessKind(value)
  if (kind) { push(kind, [value]); return data }
  return null
}

/** 从粘贴文本里抠 JSON：优先代码块，其次首尾大括号/方括号之间（容忍 AI 带解释文字） */
function extractJson(text: string): unknown | undefined {
  const candidates: string[] = []
  for (const m of text.matchAll(/```(?:json)?\s*\n?([\s\S]*?)```/gi)) candidates.push(m[1])
  candidates.push(text)
  const first = Math.min(...['{', '['].map((c) => { const i = text.indexOf(c); return i < 0 ? Infinity : i }))
  const last = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'))
  if (first !== Infinity && last > first) candidates.push(text.slice(first, last + 1))
  for (const c of candidates) {
    const t = c.trim()
    if (!t.startsWith('{') && !t.startsWith('[')) continue
    try { return JSON.parse(t) } catch { /* 试下一个候选 */ }
  }
  return undefined
}

// ---------- Markdown / 纯链接解析 ----------

const MD_LINK = /\[([^\]]+)\]\((https?:\/\/[^)\s]+|ftp:\/\/[^)\s]+)\)/
const BARE_URL = /(https?:\/\/[^\s<>"'）)]+|ftp:\/\/[^\s<>"'）)]+)/

function dataFromLines(text: string, warnings: string[]): { data: PasteData; format: 'markdown' | 'links' } {
  const data = emptyData()
  let sawMd = false
  const headings: string[] = [] // 标题层级 = 文件夹路径
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const h = line.match(/^(#{1,6})\s+(.+)$/)
    if (h) {
      const level = h[1].length
      headings.length = level - 1
      headings[level - 1] = h[2].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim()
      sawMd = true
      continue
    }
    // 待办复选框：- [ ] 事项 / - [x] 已完成（已完成的不导）
    const todo = line.match(/^[-*+]\s+\[( |x|X)\]\s+(.+)$/)
    if (todo) {
      sawMd = true
      if (todo[1] === ' ') data.todos.push({ title: todo[2].trim().slice(0, 255) })
      continue
    }
    const folderPath = headings.filter(Boolean).join('/') || undefined
    const md = line.match(MD_LINK)
    if (md) {
      sawMd = true
      const url = cleanUrl(md[2])
      if (!url) { warnings.push(`跳过一条链接：网址格式不对（${md[2]}）`); continue }
      const rest = line.slice((md.index ?? 0) + md[0].length).replace(/^[\s\-—–:：|]+/, '').trim()
      data.bookmarks.push({
        title: md[1].trim().slice(0, 255) || new URL(url).hostname, url,
        description: rest ? rest.slice(0, 512) : undefined, folderPath,
      })
      continue
    }
    const bare = line.match(BARE_URL)
    if (bare) {
      const url = cleanUrl(bare[1].replace(/[.,;，。；]+$/, ''))
      if (!url) continue
      // 链接前的文字当标题（去掉列表符号和分隔符）
      const before = line.slice(0, bare.index).replace(/^[-*+\d.)\s]+/, '').replace(/[\s\-—–:：|]+$/, '').trim()
      data.bookmarks.push({ title: (before || new URL(url).hostname).slice(0, 255), url, folderPath })
    }
  }
  return { data, format: sawMd ? 'markdown' : 'links' }
}

// ---------- 主入口 ----------

export function parsePasteImport(text: string): PasteParseResult {
  const warnings: string[] = []
  const trimmed = (text ?? '').trim()
  if (!trimmed) {
    return { ok: false, format: null, data: emptyData(), total: 0, error: '还没粘贴内容。先复制话术给聊天 AI，把它回你的内容粘贴到这里。', warnings }
  }
  // SKILL.md 全文（frontmatter 含 name+description）：整段作为一个 Skill，正文原样保留
  if (looksLikeSkillMd(trimmed)) {
    const sk = parseSkillMd(trimmed)
    const data = emptyData()
    data.skills.push({
      name: sk.name ?? undefined, title: sk.title, content: sk.content.slice(0, 100000),
      description: sk.description ?? undefined, version: sk.version ?? undefined,
    })
    return { ok: true, format: 'markdown', data, total: 1, error: null, warnings }
  }
  let data: PasteData | null = null
  let format: PasteParseResult['format'] = null
  const json = extractJson(trimmed)
  if (json !== undefined) {
    data = dataFromJson(json, warnings)
    if (data) format = 'json'
  }
  if (!data || PASTE_KINDS.every((k) => data![k].length === 0)) {
    // JSON 没解析出条目时退回逐行解析（Markdown 链接列表 / 纯链接行）
    const lineWarnings: string[] = []
    const fromLines = dataFromLines(trimmed, lineWarnings)
    if (PASTE_KINDS.some((k) => fromLines.data[k].length > 0)) {
      data = fromLines.data
      format = fromLines.format
      warnings.push(...lineWarnings)
    }
  }
  if (!data) data = emptyData()
  for (const kind of PASTE_KINDS) {
    if (data[kind].length > LIMITS[kind]) {
      warnings.push(`${PASTE_KIND_LABEL[kind]}超过单次上限 ${LIMITS[kind]} 条，只导入前 ${LIMITS[kind]} 条，剩余请分批粘贴。`)
      data[kind] = data[kind].slice(0, LIMITS[kind]) as never
    }
  }
  const total = PASTE_KINDS.reduce((n, k) => n + data![k].length, 0)
  if (total === 0) {
    return {
      ok: false, format: null, data, total: 0, warnings,
      error: '没解析出可导入的内容。支持三种格式：聊天 AI 输出的 JSON 代码块、Markdown 链接列表、纯链接（一行一个）。例如：\n' + PASTE_FORMAT_EXAMPLE,
    }
  }
  return { ok: true, format, data, total, error: null, warnings }
}

// ---------- 重复标记 ----------

/** 去重键，与后端一致：书签 URL、待办/提示词标题、知识库 sourcePath、Skill name||title */
export function pasteDedupKey(kind: PasteKind, e: PasteData[PasteKind][number]): string {
  switch (kind) {
    case 'bookmarks': return (e as BookmarkEntry).url.trim().replace(/\/$/, '').toLowerCase()
    case 'notes': return (e as NoteEntry).sourcePath.trim().toLowerCase()
    case 'skills': { const s = e as SkillEntry; return (s.name?.trim() || s.title.trim()).toLowerCase() }
    default: return (e as TodoEntry).title.trim().toLowerCase()
  }
}

export type DupMark = 'internal' | 'existing' | null
export interface AnnotatedEntry<T> { entry: T; dup: DupMark }
export type AnnotatedData = { [K in PasteKind]: Array<AnnotatedEntry<PasteData[K][number]>> }

/**
 * 标记重复：internal = 与粘贴内容里前面的条目重复（确认时不发送）；
 * existing = 与已有内容重复（书签会被后端跳过，其余四类按去重键更新已有条目）。
 * existingKeys 传已有内容的去重键集合（用 pasteDedupKey 同规则生成）；查不到就不传。
 */
export function annotateDuplicates(
  data: PasteData,
  existingKeys: Partial<Record<PasteKind, Set<string>>> = {},
): AnnotatedData {
  const out = {} as AnnotatedData
  for (const kind of PASTE_KINDS) {
    const seen = new Set<string>()
    const existing = existingKeys[kind]
    out[kind] = (data[kind] as Array<PasteData[PasteKind][number]>).map((entry) => {
      const key = pasteDedupKey(kind, entry)
      let dup: DupMark = null
      if (seen.has(key)) dup = 'internal'
      else if (existing?.has(key)) dup = 'existing'
      seen.add(key)
      return { entry, dup }
    }) as never
  }
  return out
}

/**
 * 旧格式兼容：书签只有 folderPath 没有 group 时，把路径第一层当分组
 * （如 "游戏/开放世界" → group 游戏、folderPath 开放世界）。
 * 已有 group 的条目不动；单层 folderPath 变成纯分组、无文件夹。
 */
export function firstLevelAsGroup(bookmarks: BookmarkEntry[]): BookmarkEntry[] {
  return bookmarks.map((b) => {
    if (b.group || !b.folderPath) return b
    const parts = b.folderPath.split('/').map((x) => x.trim()).filter(Boolean)
    if (!parts.length) return b
    return { ...b, group: parts[0], folderPath: parts.slice(1).join('/') || undefined }
  })
}

/** 是否存在需要兼容的旧格式书签（无 group 但有 folderPath） */
export function hasLegacyFolderPath(bookmarks: BookmarkEntry[]): boolean {
  return bookmarks.some((b) => !b.group && !!b.folderPath?.trim())
}
