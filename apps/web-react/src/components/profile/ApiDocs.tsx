'use client'
// 个人内容 API 文档 + 可复制的 AI 工具指令（完整文档+指令合一，粘贴给任何 AI 工具、
// 带上令牌就能直接调，不用再查链接）。内容与后端实现保持一致；基地址用当前站点
// origin 动态填，刚创建令牌时复制版带真实令牌。
import { useEffect, useState } from 'react'
import { BookOpen, KeyRound } from 'lucide-react'
import { apiTokensApi } from '@/api/content'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Badge } from '@/components/ui/badge'
import { CopyButton } from '@/components/common/CopyButton'
import { Button } from '@/components/ui/button'
import { translateText } from '@/lib/i18n'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { fetchDirectBaseUrl } from '@/lib/direct-base'
import { appBase } from '@/lib/base-path'

export const TOKEN_PLACEHOLDER = 'gk_你的令牌'

export const API_RESOURCE_LABELS: Record<string, string> = {
  notes: '知识库', bookmarks: '书签', prompts: '提示词', skills: 'Skill', todos: '待办',
}

interface Endpoint {
  method: string
  path: string
  title: string
  desc: string
  params?: string[]
  curl: (origin: string, token: string) => string
  response: string
}

interface ResourceDoc {
  key: string
  label: string
  intro: string
  endpoints: Endpoint[]
}

const auth = (t: string) => `-H "Authorization: Bearer ${t}"`
const json = `-H "Content-Type: application/json"`

const RESOURCES: ResourceDoc[] = [
  {
    key: 'notes', label: '知识库',
    intro: '分类树 + Markdown 条目。沉淀优先用批量导入（sourcePath 去重更新）。',
    endpoints: [
      { method: 'GET', path: '/api/notes/categories', title: '分类树',
        desc: '自己的全部分类树，每节点含 noteCount 与 children。分类一律私有。',
        curl: (o, t) => `curl ${auth(t)} "${o}/api/notes/categories"`,
        response: '{"categories":[{"id":1,"parentId":null,"name":"基础设施","noteCount":0,"children":[{"id":2,"parentId":1,"name":"家庭服务器","noteCount":3,"children":[]}]}]}' },
      { method: 'POST', path: '/api/notes/categories', title: '新建分类',
        desc: 'parentId 为空建根分类；层级上限 10 层。',
        params: ['name（必填，≤128 字）', 'parentId（可选，父分类 id 或 null）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"name":"家庭服务器","parentId":1}' "${o}/api/notes/categories"`,
        response: '{"id":2,"ownerId":1,"parentId":1,"name":"家庭服务器","sort":0}' },
      { method: 'PATCH', path: '/api/notes/categories/{id}', title: '更新分类',
        desc: '改名、移动（改 parentId，防环、深度上限 10）或排序，只传要改的字段。',
        params: ['name / parentId（null 移到根层）/ sort（都可选）'],
        curl: (o, t) => `curl -X PATCH ${auth(t)} ${json} -d '{"name":"家庭实验室"}' "${o}/api/notes/categories/2"`,
        response: '{"id":2,"parentId":1,"name":"家庭实验室","sort":0}' },
      { method: 'DELETE', path: '/api/notes/categories/{id}', title: '删除分类',
        desc: '子分类提升到上一层，条目变未分类，条目不删。',
        curl: (o, t) => `curl -X DELETE ${auth(t)} "${o}/api/notes/categories/2"`,
        response: '{"ok":true}' },
      { method: 'GET', path: '/api/notes', title: '搜索 / 列表条目',
        desc: '默认只回摘要 excerpt，加 full=1 回全文 content。',
        params: ['q（可选，标题+正文关键词）', 'categoryId（可选，数字含子分类；none=未分类）', 'tag（可选，单个标签）', 'full=1（可选）'],
        curl: (o, t) => `curl ${auth(t)} "${o}/api/notes?q=服务器&tag=运维"`,
        response: '{"notes":[{"id":10,"title":"家庭服务器","excerpt":"摘要…","categoryId":2,"tags":"服务器,运维","sourcePath":"infra/home-server","visibility":"private"}]}' },
      { method: 'GET', path: '/api/notes/{id}', title: '条目详情',
        desc: '含 Markdown 全文。他人的私有条目返回 404。',
        curl: (o, t) => `curl ${auth(t)} "${o}/api/notes/10"`,
        response: '{"id":10,"title":"家庭服务器","content":"# 家庭服务器\\n\\n正文…","categoryId":2,"tags":"服务器,运维","visibility":"private"}' },
      { method: 'POST', path: '/api/notes', title: '新建条目',
        desc: '默认私有，令牌不能建公共条目。sourcePath 已占用返回 400，改用导入更新。',
        params: ['title（必填，≤255 字）', 'content（必填，Markdown，≤100000 字）', 'categoryId / tags（逗号分隔）/ pinned / lastVerifiedAt / sourcePath（可选）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"title":"家庭服务器","content":"# 家庭服务器","categoryId":2,"tags":"服务器,运维"}' "${o}/api/notes"`,
        response: '{"id":10,"title":"家庭服务器","content":"# 家庭服务器","categoryId":2,"visibility":"private","ownerId":1}' },
      { method: 'PATCH', path: '/api/notes/{id}', title: '更新条目',
        desc: '只传要改的字段；categoryId 传 null 移到未分类。',
        curl: (o, t) => `curl -X PATCH ${auth(t)} ${json} -d '{"content":"# 家庭服务器（已更新）","lastVerifiedAt":"2026-01-01T00:00:00.000Z"}' "${o}/api/notes/10"`,
        response: '{"id":10,"title":"家庭服务器","content":"# 家庭服务器（已更新）"}' },
      { method: 'DELETE', path: '/api/notes/{id}', title: '删除条目',
        desc: '真删除，不可恢复。',
        curl: (o, t) => `curl -X DELETE ${auth(t)} "${o}/api/notes/10"`,
        response: '{"ok":true}' },
      { method: 'POST', path: '/api/notes/import', title: '批量导入 / 更新（推荐）',
        desc: '按 sourcePath 去重：不存在新建、存在更新，重复导入不重复。categoryPath 不存在的分类自动建；不传时更新保留原分类。单次最多 200 条。',
        params: ['entries[].sourcePath（必填，去重键，≤191 字）', 'entries[].title / content（必填）', 'entries[].categoryPath（可选，如 基础设施/家庭服务器）', 'entries[].tags / pinned / lastVerifiedAt（可选）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"entries":[{"sourcePath":"infra/home-server","title":"家庭服务器","content":"# 家庭服务器","categoryPath":"基础设施/家庭服务器","tags":"服务器,运维"}]}' "${o}/api/notes/import"`,
        response: '{"ok":true,"created":1,"updated":0,"ids":[10]}' },
    ],
  },
  {
    key: 'bookmarks', label: '书签',
    intro: '分组 → 文件夹（多层嵌套）→ 条目。批量写入用扁平导入：group 分组名 + folderPath 文件夹路径自动建，同组同 URL 跳过。',
    endpoints: [
      { method: 'GET', path: '/api/groups', title: '全部分组（含文件夹树与条目）',
        desc: '返回可见分组，每组含 items 与 folders 树（文件夹含 items 与子 folders）。',
        curl: (o, t) => `curl ${auth(t)} "${o}/api/groups"`,
        response: '{"groups":[{"id":1,"name":"收藏","visibility":"private","items":[],"folders":[{"id":5,"name":"开发","parentId":null,"items":[{"id":9,"title":"文档站","url":"https://example.com/docs"}],"folders":[]}]}]}' },
      { method: 'GET', path: '/api/items', title: '搜索书签',
        desc: '扁平搜索可见条目，写入前先搜防重复。',
        params: ['q（可选，标题/URL/描述关键词）'],
        curl: (o, t) => `curl ${auth(t)} "${o}/api/items?q=文档"`,
        response: '{"items":[{"id":9,"groupId":1,"title":"文档站","url":"https://example.com/docs","visibility":"private"}]}' },
      { method: 'GET', path: '/api/items/{id}', title: '书签详情',
        desc: '单条详情。他人的私有条目返回 404。',
        curl: (o, t) => `curl ${auth(t)} "${o}/api/items/9"`,
        response: '{"id":9,"groupId":1,"title":"文档站","url":"https://example.com/docs","description":null,"visibility":"private"}' },
      { method: 'POST', path: '/api/bookmarks/import', title: '批量导入书签（推荐）',
        desc: '扁平格式：group 分组名（默认「书签」）、folderPath 文件夹路径自动建（≤10 层）。去重：分组同名复用、同组同 URL 跳过、文件夹同父同名复用。全部私有，单次最多 500 条。响应 created/skipped/failed 计数（分组+条目+文件夹合计）。',
        params: ['entries[].title / url（必填，url 须 http/https/ftp）', 'entries[].group 第一层分组名（如 游戏）/ folderPath 分组内文件夹路径（如 开放世界）/ description / lanUrl / iconUrl（可选）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"entries":[{"title":"文档站","url":"https://example.com/docs","group":"收藏","folderPath":"开发/文档","description":"官方文档"}]}' "${o}/api/bookmarks/import"`,
        response: '{"created":3,"skipped":0,"failed":0,"errors":[]}' },
      { method: 'POST', path: '/api/groups', title: '新建分组',
        desc: '令牌只能建私有分组。',
        params: ['name（必填，≤128 字）', 'icon（可选）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"name":"收藏"}' "${o}/api/groups"`,
        response: '{"id":1,"name":"收藏","visibility":"private","ownerId":1,"sort":0}' },
      { method: 'PATCH', path: '/api/groups/{id}', title: '更新分组',
        desc: '改名/图标，只传要改的字段。公共分组令牌不能改。',
        curl: (o, t) => `curl -X PATCH ${auth(t)} ${json} -d '{"name":"我的收藏"}' "${o}/api/groups/1"`,
        response: '{"id":1,"name":"我的收藏","visibility":"private"}' },
      { method: 'DELETE', path: '/api/groups/{id}', title: '删除分组',
        desc: '连同组内条目与文件夹一起删，不可恢复，删前先确认。',
        curl: (o, t) => `curl -X DELETE ${auth(t)} "${o}/api/groups/1"`,
        response: '{"ok":true}' },
      { method: 'POST', path: '/api/items', title: '新建书签条目',
        desc: 'groupId 须是自己的私有分组；令牌不能往公共分组加。',
        params: ['groupId / title / url（必填）', 'description / lanUrl（内网地址）/ iconUrl（可选）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"groupId":1,"title":"文档站","url":"https://example.com/docs"}' "${o}/api/items"`,
        response: '{"id":9,"groupId":1,"title":"文档站","url":"https://example.com/docs","visibility":"private"}' },
      { method: 'PATCH', path: '/api/items/{id}', title: '更新书签条目',
        desc: '只传要改的字段；groupId 可移到自己的其他私有分组。',
        curl: (o, t) => `curl -X PATCH ${auth(t)} ${json} -d '{"title":"官方文档"}' "${o}/api/items/9"`,
        response: '{"id":9,"groupId":1,"title":"官方文档","url":"https://example.com/docs"}' },
      { method: 'DELETE', path: '/api/items/{id}', title: '删除书签条目',
        desc: '真删除，不可恢复。',
        curl: (o, t) => `curl -X DELETE ${auth(t)} "${o}/api/items/9"`,
        response: '{"ok":true}' },
      { method: 'POST', path: '/api/folders', title: '新建文件夹',
        desc: 'parentId 不传建在分组根层，传值建子文件夹（空文件夹合法，≤10 层）。',
        params: ['groupId / name（必填）', 'parentId / description / icon（可选）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"groupId":1,"name":"开发"}' "${o}/api/folders"`,
        response: '{"id":5,"groupId":1,"parentId":null,"name":"开发","visibility":"private"}' },
      { method: 'PATCH', path: '/api/folders/{id}', title: '更新 / 移动文件夹',
        desc: 'name/description/icon；parentId null 移到根层、数字挂到该文件夹下（防环）。',
        curl: (o, t) => `curl -X PATCH ${auth(t)} ${json} -d '{"name":"开发工具"}' "${o}/api/folders/5"`,
        response: '{"id":5,"groupId":1,"parentId":null,"name":"开发工具"}' },
      { method: 'DELETE', path: '/api/folders/{id}', title: '解散文件夹',
        desc: '只删本层：链接保留在分组里，子文件夹提升到上一层。',
        curl: (o, t) => `curl -X DELETE ${auth(t)} "${o}/api/folders/5"`,
        response: '{"ok":true}' },
      { method: 'POST', path: '/api/folders/{id}/items', title: '条目移入文件夹',
        desc: '条目与文件夹须同分组；条目在同组至多属一个文件夹，会先移出旧文件夹。',
        params: ['itemId（必填）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"itemId":9}' "${o}/api/folders/5/items"`,
        response: '{"ok":true}' },
      { method: 'DELETE', path: '/api/folders/{id}/items/{itemId}', title: '条目移出文件夹',
        desc: '条目回到分组直属区，不删条目。',
        curl: (o, t) => `curl -X DELETE ${auth(t)} "${o}/api/folders/5/items/9"`,
        response: '{"ok":true}' },
    ],
  },
  {
    key: 'prompts', label: '提示词',
    intro: 'title + content，带 category 分类与 tags 标签。批量导入按 title 去重更新。',
    endpoints: [
      { method: 'GET', path: '/api/prompts', title: '搜索 / 列表提示词',
        desc: 'q 匹配标题/正文/分类/标签。',
        params: ['q（可选）'],
        curl: (o, t) => `curl ${auth(t)} "${o}/api/prompts?q=翻译"`,
        response: '{"prompts":[{"id":3,"title":"翻译","content":"把下面内容译成英文…","category":"语言","tags":"en","visibility":"private"}]}' },
      { method: 'GET', path: '/api/prompts/{id}', title: '提示词详情',
        desc: '单条详情。',
        curl: (o, t) => `curl ${auth(t)} "${o}/api/prompts/3"`,
        response: '{"id":3,"title":"翻译","content":"把下面内容译成英文…","category":"语言","tags":"en"}' },
      { method: 'POST', path: '/api/prompts', title: '新建提示词',
        desc: '令牌写入强制私有。',
        params: ['title / content（必填）', 'category（≤64 字）/ tags（逗号分隔）（可选）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"title":"翻译","content":"把下面内容译成英文…","category":"语言","tags":"en"}' "${o}/api/prompts"`,
        response: '{"id":3,"title":"翻译","content":"把下面内容译成英文…","visibility":"private"}' },
      { method: 'PATCH', path: '/api/prompts/{id}', title: '更新提示词',
        desc: '只传要改的字段。',
        curl: (o, t) => `curl -X PATCH ${auth(t)} ${json} -d '{"content":"新版提示词…"}' "${o}/api/prompts/3"`,
        response: '{"id":3,"title":"翻译","content":"新版提示词…"}' },
      { method: 'DELETE', path: '/api/prompts/{id}', title: '删除提示词',
        desc: '真删除，不可恢复。',
        curl: (o, t) => `curl -X DELETE ${auth(t)} "${o}/api/prompts/3"`,
        response: '{"ok":true}' },
      { method: 'POST', path: '/api/prompts/import', title: '批量导入提示词（推荐）',
        desc: '按 title 去重（本人私有范围内）：命中更新、未命中新建。单次最多 200 条，全部私有。',
        params: ['entries[].title / content（必填）', 'entries[].category / tags（可选）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"entries":[{"title":"翻译","content":"把下面内容译成英文…","category":"语言","tags":"en"}]}' "${o}/api/prompts/import"`,
        response: '{"ok":true,"created":1,"updated":0,"ids":[3]}' },
    ],
  },
  {
    key: 'skills', label: 'Skill',
    intro: 'name 标识 + title + Markdown content + files 整包源码。同步本地已装 Skill 时必须带 files 整包（SKILL.md 连同 scripts/references/assets 等全部文本文件），只传 content 源码过不来。批量导入按 name（无 name 用 title）去重更新，同名重复同步不重复创建。',
    endpoints: [
      { method: 'GET', path: '/api/skills', title: '搜索 / 列表 Skill',
        desc: 'q 匹配标题/正文/描述/标签。',
        params: ['q（可选）'],
        curl: (o, t) => `curl ${auth(t)} "${o}/api/skills?q=部署"`,
        response: '{"skills":[{"id":4,"name":"deploy","title":"部署","content":"# 部署步骤…","tags":"ops","visibility":"private"}]}' },
      { method: 'GET', path: '/api/skills/{id}', title: 'Skill 详情',
        desc: '单条详情，含 Markdown 全文。',
        curl: (o, t) => `curl ${auth(t)} "${o}/api/skills/4"`,
        response: '{"id":4,"name":"deploy","title":"部署","content":"# 部署步骤…"}' },
      { method: 'POST', path: '/api/skills', title: '新建 Skill',
        desc: '令牌写入强制私有。',
        params: ['title / content（必填）', 'name / description / sourceUrl / version / tags（可选）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"name":"deploy","title":"部署","content":"# 部署步骤…","tags":"ops"}' "${o}/api/skills"`,
        response: '{"id":4,"name":"deploy","title":"部署","content":"# 部署步骤…","visibility":"private"}' },
      { method: 'PATCH', path: '/api/skills/{id}', title: '更新 Skill',
        desc: '只传要改的字段。',
        curl: (o, t) => `curl -X PATCH ${auth(t)} ${json} -d '{"content":"# 部署步骤 v2…"}' "${o}/api/skills/4"`,
        response: '{"id":4,"name":"deploy","title":"部署","content":"# 部署步骤 v2…"}' },
      { method: 'DELETE', path: '/api/skills/{id}', title: '删除 Skill',
        desc: '真删除，不可恢复。',
        curl: (o, t) => `curl -X DELETE ${auth(t)} "${o}/api/skills/4"`,
        response: '{"ok":true}' },
      { method: 'POST', path: '/api/skills/import', title: '批量导入 Skill（推荐）',
        desc: '按 name（无 name 用 title）去重：命中更新、未命中新建。单次最多 200 条，全部私有。同步已装 Skill 必须带 files 整包：每项 {path 相对路径, content 文本内容}，二进制 {path, content:null, binary:true, size, hash} 只记录。限制：单文件 ≤512KB、整包文本 ≤5MB、≤200 个文件，超限逐条跳过并在响应 files[].skipped 报告，不整批失败。',
        params: ['entries[].title / content（必填）', 'entries[].name / description / sourceUrl / version / tags（可选）', 'entries[].files[].path / content（整包源码，同步已装 Skill 必带）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"entries":[{"name":"deploy","title":"部署","content":"# 部署步骤…","files":[{"path":"SKILL.md","content":"# 部署步骤…"},{"path":"scripts/run.py","content":"print(1)"}]}]}' "${o}/api/skills/import"`,
        response: '{"ok":true,"created":1,"updated":0,"ids":[4],"files":[{"id":4,"title":"部署","fileCount":2,"skipped":[]}]}' },
      { method: 'GET', path: '/api/skills/{id}/files', title: 'Skill 整包文件列表',
        desc: '文件树元信息（路径/大小/是否二进制），不含内容。',
        curl: (o, t) => `curl ${auth(t)} "${o}/api/skills/4/files"`,
        response: '{"files":[{"id":1,"path":"SKILL.md","size":120,"binary":false},{"id":2,"path":"scripts/run.py","size":9,"binary":false}],"hasPackage":true}' },
      { method: 'GET', path: '/api/skills/{id}/files/content', title: 'Skill 单个文件源码',
        desc: '按相对路径读源码文本；二进制 content 为 null。',
        params: ['path（必填，如 scripts/run.py）'],
        curl: (o, t) => `curl ${auth(t)} "${o}/api/skills/4/files/content?path=scripts%2Frun.py"`,
        response: '{"path":"scripts/run.py","content":"print(1)","size":9,"binary":false}' },
    ],
  },
  {
    key: 'todos', label: '待办',
    intro: 'title + description + dueAt 截止时间 + done 状态。批量导入按 title 去重更新。',
    endpoints: [
      { method: 'GET', path: '/api/todos', title: '搜索 / 列表待办',
        desc: '未完成在前。q 匹配标题/描述。',
        params: ['q（可选）'],
        curl: (o, t) => `curl ${auth(t)} "${o}/api/todos?q=域名"`,
        response: '{"todos":[{"id":6,"title":"续费域名","description":"到期前续","done":false,"dueAt":"2026-02-01T00:00:00.000Z","visibility":"private"}]}' },
      { method: 'GET', path: '/api/todos/{id}', title: '待办详情',
        desc: '单条详情。',
        curl: (o, t) => `curl ${auth(t)} "${o}/api/todos/6"`,
        response: '{"id":6,"title":"续费域名","description":"到期前续","done":false}' },
      { method: 'POST', path: '/api/todos', title: '新建待办',
        desc: '令牌写入强制私有。',
        params: ['title（必填）', 'description / dueAt（ISO 8601）/ done（可选）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"title":"续费域名","description":"到期前续","dueAt":"2026-02-01T00:00:00.000Z"}' "${o}/api/todos"`,
        response: '{"id":6,"title":"续费域名","done":false,"visibility":"private"}' },
      { method: 'PATCH', path: '/api/todos/{id}', title: '更新待办',
        desc: '只传要改的字段；done=true 标记完成。',
        curl: (o, t) => `curl -X PATCH ${auth(t)} ${json} -d '{"done":true}' "${o}/api/todos/6"`,
        response: '{"id":6,"title":"续费域名","done":true}' },
      { method: 'DELETE', path: '/api/todos/{id}', title: '删除待办',
        desc: '真删除，不可恢复。',
        curl: (o, t) => `curl -X DELETE ${auth(t)} "${o}/api/todos/6"`,
        response: '{"ok":true}' },
      { method: 'POST', path: '/api/todos/import', title: '批量导入待办（推荐）',
        desc: '按 title 去重：命中更新、未命中新建。单次最多 200 条，全部私有。',
        params: ['entries[].title（必填）', 'entries[].description / dueAt / done（可选）'],
        curl: (o, t) => `curl -X POST ${auth(t)} ${json} -d '{"entries":[{"title":"续费域名","description":"到期前续","dueAt":"2026-02-01T00:00:00.000Z"}]}' "${o}/api/todos/import"`,
        response: '{"ok":true,"created":1,"updated":0,"ids":[6]}' },
    ],
  },
]

/**
 * 完整 API 文档 + 使用指令合一文本：复制后粘贴给任何 AI 工具，
 * 带上令牌即可直接调用，不需要再查任何链接。
 */
export function buildAiInstruction(origin: string, token: string = TOKEN_PLACEHOLDER, scopes?: string[]): string {
  const scopeLine = scopes?.length
    ? scopes.map((s) => {
        const [r, a] = s.split(':')
        return `${API_RESOURCE_LABELS[r] ?? r}${a === 'read' ? '读' : '写'}`
      }).join('、')
    : '知识库、书签、提示词、Skill、待办（以令牌实际勾选范围为准）'
  const sections = RESOURCES.map((r) => {
    const eps = r.endpoints.map((e) => [
      `### ${e.method} ${e.path} — ${e.title}`,
      e.desc,
      ...(e.params?.length ? [`参数：${e.params.join('；')}`] : []),
      '```bash', e.curl(origin, token), '```',
      `响应示例：${e.response}`,
    ].join('\n')).join('\n\n')
    return `## ${r.label}（${r.key}）\n${r.intro}\n\n${eps}`
  }).join('\n\n')

  return translateText(`你可以使用我的 GeekNav 个人内容 API 来查询和写入数据。下面是完整文档，照着调用即可，不用再查其他资料。

## 连接信息
- API 基地址：${origin}/api
- 鉴权：每个请求带请求头 Authorization: Bearer ${token}
- 令牌范围：${scopeLine}。每类分读（GET）/写（POST/PATCH/DELETE），超出勾选范围返回 403。
- 服务器、监控、告警、终端、Docker、管理员、站点设置、备份、用户管理等接口令牌永远无权限（403），不要尝试。
- 令牌无效/已吊销/已过期返回 401；参数不合法 400；不存在或不属于我的内容 404。
- 令牌写入的内容一律私有，传 visibility=public 会被拒绝（403）；公共内容令牌不能修改或删除。

## 使用规则
1. 写入前先搜索（各资源的 GET ?q=），避免重复；已有内容用批量导入的去重键更新，不要新建重复条目。
2. 批量写入优先用各资源的 import 接口：知识库按 sourcePath 去重、书签同组同 URL 跳过、提示词/待办按 title、Skill 按 name（无 name 用 title）。
3. 书签分类两层：第一层大分类放 group 分组名（如 游戏、开发），分组内细分放 folderPath 文件夹路径（如 开放世界、文档/教程），不要把第一层塞进 folderPath；路径会自动创建。知识库用 categoryPath 分类路径。
4. 正文用 Markdown（知识库/Skill）；分类、标签命名保持稳定，不要每次换一套。
5. 知识库内容核实/更新后把 lastVerifiedAt 设为当前时间（ISO 8601）。
6. 删除任何内容前先向我确认，不要擅自删除。
7. 不要泄露令牌，不要把令牌写进条目内容、日志或对外输出。
8. 整理类大改动（批量移动/重命名/删除/重新归类）前，先列整理计划给我看，我确认后再执行。
9. 安全兜底（五类资源都有）：批量导入、批量排序、删除前服务端会自动保存写前快照
   （保留最近 20 份）；整理结果不对，提醒我去 GeekNav 界面「AI 接入 → 快照与恢复」一键恢复。
   快照恢复只有我登录界面能操作，你的令牌无权恢复/删除快照，不要尝试。
10. 网络中断/超时不要怕重复：批量导入带 Idempotency-Key 请求头（任意唯一字符串，
    或 body 里 batch_id），重试用同一个键，服务端返回第一次结果、不会重复创建；
    批量导入是事务的，要么全成要么全回滚，不会整理一半。

## 典型场景（用户把杂乱内容丢给你时，主动按五类归位）
- 用户丢一堆链接/书签，说「整理放进 nav」：先 GET /api/items 搜索去重，再按主题归类，
  用 POST /api/bookmarks/import 批量导入，group 填第一层大分类分组名（如 游戏、开发、生活），folderPath 填分组内文件夹路径
  （如 开放世界、文档/教程、购物），标题取站点名、description 写一句用途。导入后汇报建了哪些分组/文件夹、跳过多少重复。
- 用户丢一段文字/会议记录/聊天记录：提取其中的待办事项（谁、做什么、截止时间），
  用 POST /api/todos/import 写入，dueAt 填截止时间；没有明确待办就不要硬凑。
- 用户丢一篇文档/笔记/资料：整理成 Markdown 知识库条目，POST /api/notes/import 写入，
  categoryPath 按主题分层（如 基础设施/家庭服务器），tags 打关键词，sourcePath 用稳定英文路径
  （如 infra/home-server）方便以后更新同一条。
- 用户分享好用的提示词：存 POST /api/prompts/import，category 分类、tags 打标；
  分享 Skill/工作流/操作手册：存 POST /api/skills/import，name 用英文标识、content 用 Markdown 写清步骤。
- 用户说「把我已装的 Skill 同步到 GeekNav」：扫描本地 Skill 目录（如 ~/.trae/skills、~/.muse/skills、项目 .trae/skills），
  每个 Skill 读 SKILL.md + 全部文本文件（scripts/references/assets 等），用 POST /api/skills/import 带 files 整包同步，
  只传 content 源码过不来。限制单文件 ≤512KB、整包 ≤5MB、≤200 文件，超限跳过并汇报。装了 GeekNav Skill 的可直接跑
  scripts/geeknav.py sync-skills [目录]。重复同步同名更新不重复创建。
- 一份材料可能同时拆到多类（如会议记录里既有待办又有值得沉淀的结论）：分别归位，不要全塞一处。
- 归位完成后简要汇报：每类写了几条、放在哪个分类/文件夹、有没有跳过的重复。

${sections}`)
}

/** 一句话让 AI 自己装 Skill：下载站点托管 zip + 配环境变量，带令牌即可直接用。 */
export function buildSkillInstallInstruction(origin: string, token: string = TOKEN_PLACEHOLDER): string {
  return translateText(`请安装 GeekNav Skill：从 ${origin}/api/downloads/geeknav-skill.zip 下载并解压到你的 skills 目录（解压后是 geeknav/ 文件夹，含 SKILL.md 和 scripts/geeknav.py），设置环境变量 GEEKNAV_BASE_URL=${origin}、GEEKNAV_TOKEN=${token}，装好后用它帮我整理书签、待办、文档、提示词和 Skill 进 GeekNav；同步我本地已装的 Skill 时用 scripts/geeknav.py sync-skills 整包同步（SKILL.md + scripts 等全部源码文件，不要只传 MD）。注意：token 只放环境变量，不要写进任何文件，也不要在回复里复述 token。`)
}

function CodeBlock({ label, code }: { label: string; code: string }) {
  return (
    <div className="w-full min-w-0 max-w-full">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-muted-foreground">{label}</span>
        <CopyButton variant="ghost" size="sm" label="复制" text={code} okMsg="已复制" fallbackTitle={`复制${label}`} />
      </div>
      <pre className="max-w-full overflow-x-auto rounded-md border border-border bg-surface-2 p-3 font-mono text-[12.5px] leading-relaxed whitespace-pre">{code}</pre>
    </div>
  )
}

/**
 * API 文档 / Skill 安装区。part=docs：一键复制完整文档 + 文档展开区；
 * part=skill：下载 Skill + 一句话让 AI 自己装；part=all：全部（兼容旧用法）。
 */
export default function ApiDocs({ part = 'all', onGoTokens }: { part?: 'docs' | 'skill' | 'all'; onGoTokens?: () => void }) {
  const gatewayOrigin = typeof window !== 'undefined' ? window.location.origin : ''
  const [directBase, setDirectBase] = useState<string | null>(null)
  // 网关入口（如飞牛桌面）两地址可选：默认直连 NAS_IP:端口，外网域名为当前网关域名。
  const [addrMode, setAddrMode] = useState<'direct' | 'public'>('direct')
  useEffect(() => { void fetchDirectBaseUrl().then(setDirectBase) }, [])
  const origin = directBase && addrMode === 'direct' ? directBase : gatewayOrigin
  const [tokenCount, setTokenCount] = useState<number | null>(null)
  useEffect(() => {
    if (part === 'docs') return
    apiTokensApi.list().then((t) => setTokenCount(t.length)).catch(() => setTokenCount(null))
  }, [part])
  const instruction = buildSkillInstallInstruction(origin)
  const [beforePh, afterPh] = instruction.split(TOKEN_PLACEHOLDER)
  return (
    <div className="flex w-full min-w-0 max-w-full flex-col gap-5">
      {directBase && (
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={addrMode} onValueChange={(v) => setAddrMode(v as 'direct' | 'public')}>
            <TabsList aria-label="连接地址" className="rounded-md">
              <TabsTrigger value="direct" className="rounded-md px-4">直连地址（默认）</TabsTrigger>
              <TabsTrigger value="public" className="rounded-md px-4">外网域名</TabsTrigger>
            </TabsList>
          </Tabs>
          <span className="text-[12.5px] text-muted-foreground">
            {addrMode === 'direct'
              ? `命令走直连 ${directBase}，适合局域网内的机器。`
              : `命令走外网域名 ${gatewayOrigin}，适合不在局域网的机器（需该域名能转发到本站）。`}
          </span>
        </div>
      )}
      {part !== 'skill' && (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-5">
          <p className="text-[14px] font-medium">复制后粘贴给 AI，再给它令牌，就能直接用。</p>
          <p className="text-[12.5px] text-muted-foreground">适合临时用、网页版 AI。刚建令牌时可复制带令牌的版本。</p>
          <CopyButton variant="outline" size="lg" className="ai-accent-btn" label="一键复制 API 文档"
            getText={() => buildAiInstruction(origin)}
            okMsg="已复制，把令牌占位符换成你的令牌后发给 AI"
            fallbackTitle="复制 API 文档" />
        </div>
      )}
      {part !== 'docs' && (
        <div className="flex flex-col gap-3">
          <div className="rounded-lg border border-border bg-surface p-5">
            <p className="text-[14px] font-medium">装 Skill 需要一枚令牌（给 AI 的钥匙），两步搞定</p>
            <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-relaxed text-muted-foreground">
              <li>
                先创建令牌：
                {tokenCount === 0 && '你还没有令牌，点右边按钮去建一枚；'}
                {tokenCount !== null && tokenCount > 0 && `你已有 ${tokenCount} 枚令牌，但明文只在创建时显示一次，忘了就新建一枚；`}
                {tokenCount === null && ''}
                创建后弹窗里可直接复制「含令牌的一句话」，粘贴给 AI 就能装。
              </li>
              <li>或下载 Skill 后自己设环境变量（见下方各系统方法），令牌填到 <code className="font-mono">GEEKNAV_TOKEN</code>。</li>
            </ol>
            {onGoTokens && (
              <Button variant="outline" size="lg" className="ai-accent-btn mt-3" onClick={onGoTokens}>
                <KeyRound className="size-4" />去创建令牌
              </Button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-5">
              <p className="text-[14px] font-medium">一句话让 AI 自己装</p>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                粘贴到 AI 对话框，它自己下载安装。适合电脑上的 AI 工具。下面这句不含令牌，
                高亮处要换成你的令牌；想省事就按上面第 1 步复制含令牌版。
              </p>
              <p className="max-h-28 w-full overflow-y-auto rounded-md border border-border bg-surface-2 p-3 text-[12px] leading-relaxed break-all text-muted-foreground">
                {beforePh}<mark className="rounded-sm bg-amber-400/30 px-0.5 font-mono text-foreground">{TOKEN_PLACEHOLDER}</mark>{afterPh}
              </p>
              <CopyButton variant="outline" size="lg" className="ai-accent-btn mt-auto" label="复制一句话（需自己填令牌）"
                getText={() => buildSkillInstallInstruction(origin)}
                okMsg="已复制，记得把高亮占位符换成你的令牌再发给 AI"
                fallbackTitle="复制一句话给 AI（需自己填令牌）" />
            </div>
            <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-5">
              <p className="text-[14px] font-medium">下载 zip 自己装</p>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                解压到 AI 工具的 skills 目录，再设两个环境变量：
              </p>
              <ul className="flex flex-col gap-1.5 text-[12.5px] leading-relaxed text-muted-foreground">
                <li>macOS / Linux（终端）：<code className="font-mono break-all">export GEEKNAV_BASE_URL={origin}</code>、<code className="font-mono break-all">export GEEKNAV_TOKEN=你的令牌</code>（写进 ~/.zshrc 或 ~/.bashrc 长期生效）</li>
                <li>Windows PowerShell：<code className="font-mono break-all">$env:GEEKNAV_BASE_URL="{origin}"</code>、<code className="font-mono break-all">$env:GEEKNAV_TOKEN="你的令牌"</code>（长期生效用系统「环境变量」设置）</li>
              </ul>
              <Button variant="outline" size="lg" className="mt-auto" asChild>
                <a href={`${appBase()}/api/downloads/geeknav-skill.zip`} download="geeknav-skill.zip">下载 Skill</a>
              </Button>
            </div>
          </div>
          <p className="text-[12.5px] text-muted-foreground">
            装好后丢一堆链接给它，说「整理放进 nav」就行。令牌只放环境变量，不要写进文件。
          </p>
        </div>
      )}

      {part !== 'skill' && (
      <Accordion type="single" collapsible className="w-full min-w-0 max-w-full rounded-md border border-border bg-surface px-3.5">
        <AccordionItem value="api-docs">
          <AccordionTrigger>
            <span className="flex items-center gap-2"><BookOpen className="size-4" />接口明细（给开发者看）</span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="flex min-w-0 flex-col gap-4 text-[13.5px]">
              <div className="flex flex-col gap-1.5">
                <p>基地址：<code className="font-mono text-[12.5px] break-all">{origin}/api</code></p>
                <p>鉴权：每个请求带 <code className="font-mono text-[12.5px]">Authorization: Bearer {TOKEN_PLACEHOLDER}</code>。
                  令牌范围五类：知识库 / 书签 / 提示词 / Skill / 待办，各分读（GET）/写（POST/PATCH/DELETE），创建时勾选。
                  服务器、监控、告警、终端、Docker、管理员等永远无权限（403）；令牌无效/吊销/过期 401；参数不合法 400；不存在或不属于你 404。
                  令牌写入一律私有，公共内容不能改删。</p>
                <p className="text-muted-foreground">示例里的 {TOKEN_PLACEHOLDER} 换成你的令牌即可直接运行。</p>
              </div>
              {RESOURCES.map((r) => (
                <section key={r.key} className="flex min-w-0 flex-col gap-3 border-t border-border pt-3">
                  <h3 className="text-[15px] font-semibold">{r.label} <span className="font-mono text-[12.5px] font-normal text-muted-foreground">{r.key}</span></h3>
                  <p className="text-muted-foreground">{r.intro}</p>
                  {r.endpoints.map((e) => (
                    <div key={`${e.method} ${e.path}`} className="flex min-w-0 flex-col gap-2">
                      <h4 className="flex flex-wrap items-center gap-2 font-semibold">
                        <Badge variant="outline" className="font-mono">{e.method}</Badge>
                        <code className="font-mono text-[13px] break-all">{e.path}</code>
                        <span>{e.title}</span>
                      </h4>
                      <p className="text-muted-foreground">{e.desc}</p>
                      {!!e.params?.length && (
                        <ul className="list-disc pl-5 text-muted-foreground">
                          {e.params.map((p) => <li key={p}>{p}</li>)}
                        </ul>
                      )}
                      <CodeBlock label="curl 示例" code={e.curl(origin, TOKEN_PLACEHOLDER)} />
                      <CodeBlock label="响应示例" code={e.response} />
                    </div>
                  ))}
                </section>
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      )}
    </div>
  )
}
