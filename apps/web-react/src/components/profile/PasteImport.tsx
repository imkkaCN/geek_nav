'use client'
// 粘贴导入：聊天 AI（豆包等装不了 Skill、调不了 API）走免费路——
// 复制话术给它，它整理成固定 JSON，用户复制回来粘贴，预览确认后走五类批量导入接口写入。
// 写入带幂等键 + 后端写前快照 + 强制私有，与令牌/Skill 路径同一套保护。
import { useEffect, useMemo, useRef, useState } from 'react'
import { translateText } from '@/lib/i18n'
import { ClipboardPaste, FolderTree, TriangleAlert } from 'lucide-react'
import { apiFetch, jsonBody } from '@/api/client'
import { fetchGroupsRaw } from '@/api/nav'
import { notesApi, promptsApi, skillsApi, todosApi } from '@/api/content'
import type { NavGroupDto } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { CopyButton } from '@/components/common/CopyButton'
import { toast } from '@/components/common/toast'
import {
  parsePasteImport, annotateDuplicates, pasteDedupKey, noteSourcePath, firstLevelAsGroup, hasLegacyFolderPath,
  PASTE_PROMPT_TEMPLATE, PASTE_KINDS, PASTE_KIND_LABEL,
  type PasteKind, type PasteData,
} from '@/lib/paste-import'

type ExistingKeys = Partial<Record<PasteKind, Set<string>>>
interface KindResult { kind: PasteKind; created: number; updated: number; skipped: number; failed: number; error?: string }

const FORMAT_LABEL = { json: 'JSON', markdown: 'Markdown 列表', links: '纯链接' } as const

function entryTitle(kind: PasteKind, e: PasteData[PasteKind][number]): string {
  return (e as { title: string }).title
}
function entrySub(kind: PasteKind, e: PasteData[PasteKind][number]): string {
  switch (kind) {
    case 'bookmarks': { const b = e as PasteData['bookmarks'][number]; return [[b.group, b.folderPath].filter(Boolean).join(' > '), b.url].filter(Boolean).join(' · ') }
    case 'todos': { const t = e as PasteData['todos'][number]; return t.dueAt ? `截止 ${new Date(t.dueAt).toLocaleString()}` : '' }
    case 'notes': { const n = e as PasteData['notes'][number]; return n.categoryPath ?? '' }
    case 'prompts': { const p = e as PasteData['prompts'][number]; return p.category ?? '' }
    case 'skills': { const s = e as PasteData['skills'][number]; return s.name ?? '' }
  }
}

/** 已有内容去重键（预览标记「已有」用）；查不到不阻断导入，后端仍会去重/更新 */
async function loadExistingKeys(): Promise<ExistingKeys> {
  const keys: ExistingKeys = {}
  const collectUrls = (groups: NavGroupDto[]) => {
    const urls = new Set<string>()
    const walkFolder = (f: NavGroupDto['folders'][number]) => {
      f.items.forEach((i) => urls.add(pasteDedupKey('bookmarks', { title: i.title, url: i.url })))
      ;(f.folders ?? []).forEach(walkFolder)
    }
    groups.forEach((g) => {
      g.items.forEach((i) => urls.add(pasteDedupKey('bookmarks', { title: i.title, url: i.url })))
      g.folders.forEach(walkFolder)
    })
    return urls
  }
  const jobs: Array<Promise<void>> = [
    fetchGroupsRaw().then((g) => { keys.bookmarks = collectUrls(g) }).catch(() => {}),
    todosApi.list().then((rows) => {
      keys.todos = new Set(rows.map((r) => pasteDedupKey('todos', { title: r.title })))
    }).catch(() => {}),
    notesApi.list().then((rows) => {
      keys.notes = new Set(rows.flatMap((r) => [
        ...(r.sourcePath ? [r.sourcePath.trim().toLowerCase()] : []),
        noteSourcePath(undefined, r.title).toLowerCase(),
      ]))
    }).catch(() => {}),
    promptsApi.list().then((rows) => {
      keys.prompts = new Set(rows.map((r) => pasteDedupKey('prompts', { title: r.title, content: '' })))
    }).catch(() => {}),
    skillsApi.list().then((rows) => {
      keys.skills = new Set(rows.map((r) => pasteDedupKey('skills', { name: r.name ?? undefined, title: r.title, content: '' })))
    }).catch(() => {}),
  ]
  await Promise.all(jobs)
  return keys
}

export default function PasteImport() {
  const [text, setText] = useState('')
  const [existing, setExisting] = useState<ExistingKeys>({})
  const [importing, setImporting] = useState(false)
  const [results, setResults] = useState<KindResult[] | null>(null)
  const [firstAsGroup, setFirstAsGroup] = useState(true)
  const batchRef = useRef<{ text: string; id: string } | null>(null)

  const parsed = useMemo(() => (text.trim() ? parsePasteImport(text) : null), [text])
  const legacy = parsed?.ok ? hasLegacyFolderPath(parsed.data.bookmarks) : false
  const effectiveData = useMemo<PasteData | null>(() => {
    if (!parsed?.ok) return null
    if (!firstAsGroup) return parsed.data
    return { ...parsed.data, bookmarks: firstLevelAsGroup(parsed.data.bookmarks) }
  }, [parsed, firstAsGroup])
  const annotated = useMemo(
    () => (effectiveData ? annotateDuplicates(effectiveData, existing) : null),
    [effectiveData, existing],
  )
  const internalDups = annotated
    ? PASTE_KINDS.reduce((n, k) => n + annotated[k].filter((x) => x.dup === 'internal').length, 0)
    : 0

  // 首次解析出内容时拉已有去重键做重复标记
  const loadedRef = useRef(false)
  useEffect(() => {
    if (!parsed?.ok || loadedRef.current) return
    loadedRef.current = true
    loadExistingKeys().then(setExisting).catch(() => {})
  }, [parsed])

  const folderTree = useMemo(() => {
    if (!effectiveData) return []
    const byGroup = new Map<string, Map<string, number>>()
    for (const b of effectiveData.bookmarks) {
      const g = b.group || '默认分组'
      const f = b.folderPath || '（分组根层）'
      if (!byGroup.has(g)) byGroup.set(g, new Map())
      const m = byGroup.get(g)!
      m.set(f, (m.get(f) ?? 0) + 1)
    }
    return [...byGroup.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([g, m]) => [g, [...m.entries()].sort(([a], [b]) => a.localeCompare(b))] as const)
  }, [effectiveData])

  async function confirmImport() {
    if (!parsed?.ok || !annotated || importing) return
    // 同一份粘贴内容重试用同一幂等键（断网重发不重复写）；内容变了换新键
    if (batchRef.current?.text !== text) {
      batchRef.current = { text, id: `paste-${crypto.randomUUID()}` }
    }
    const batchId = batchRef.current.id
    setImporting(true)
    setResults(null)
    const out: KindResult[] = []
    for (const kind of PASTE_KINDS) {
      const entries = annotated[kind].filter((x) => x.dup !== 'internal').map((x) => x.entry)
      const skippedInternal = annotated[kind].length - entries.length
      if (entries.length === 0) {
        if (annotated[kind].length > 0) out.push({ kind, created: 0, updated: 0, skipped: skippedInternal, failed: 0 })
        continue
      }
      try {
        const res = await apiFetch<{ created?: number; updated?: number; skipped?: number; failed?: number }>(
          `/${kind}/import`,
          { method: 'POST', headers: { 'Idempotency-Key': `${batchId}-${kind}` }, ...jsonBody({ entries }) },
        )
        out.push({
          kind,
          created: res.created ?? 0,
          updated: res.updated ?? 0,
          skipped: (res.skipped ?? 0) + skippedInternal,
          failed: res.failed ?? 0,
        })
      } catch (e) {
        out.push({
          kind, created: 0, updated: 0, skipped: skippedInternal, failed: entries.length,
          error: e instanceof Error ? e.message : '导入失败',
        })
      }
      setResults([...out])
    }
    setImporting(false)
    const failed = out.reduce((n, r) => n + r.failed, 0)
    if (failed === 0) {
      toast('导入完成，写前快照已自动保存')
      loadedRef.current = false // 下次粘贴重新拉已有键，刚导入的也能标重复
    } else {
      toast('部分导入失败，看下方逐类结果，可直接重试（不会重复写）', 'error')
    }
  }

  const done = results !== null && results.every((r) => r.failed === 0)

  return (
    <div className="flex min-w-0 flex-col gap-5 text-[13.5px]">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 leading-relaxed text-muted-foreground">
          豆包等聊天 AI 装不了 Skill、调不了 API，用这条免费路：复制话术给它，
          把它整理好的内容复制回来粘贴，预览确认后再写入。
        </p>
        <CopyButton getText={() => translateText(PASTE_PROMPT_TEMPLATE)} label="复制话术给聊天 AI"
          okMsg="话术已复制，粘贴给聊天 AI 并附上你的内容"
          fallbackTitle="复制话术给聊天 AI" />
      </div>

      <Textarea
        value={text}
        onChange={(e) => { setText(e.target.value); setResults(null) }}
        rows={9}
        aria-label="粘贴要导入的内容"
        placeholder={'把聊天 AI 回你的内容粘贴到这里（JSON 代码块 / Markdown 链接列表 / 纯链接一行一个都可以）'}
        className="max-h-64 min-h-40 overflow-y-auto font-mono text-[12.5px]"
      />

      {parsed && !parsed.ok && (
        <div role="alert" className="rounded-lg border border-border bg-surface px-4 py-3.5">
          <p className="flex items-center gap-2 font-medium">
            <TriangleAlert className="size-4 shrink-0" /> 还没解析出可导入的内容
          </p>
          <p className="mt-1.5 leading-relaxed whitespace-pre-wrap text-muted-foreground">{parsed.error}</p>
        </div>
      )}

      {parsed?.ok && annotated && (
        <section aria-label="导入预览" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">预览</span>
            <Badge variant="secondary">{FORMAT_LABEL[parsed.format!]}</Badge>
            {PASTE_KINDS.filter((k) => parsed.data[k].length > 0).map((k) => (
              <Badge key={k} variant="outline">{PASTE_KIND_LABEL[k]} {parsed.data[k].length} 条</Badge>
            ))}
            {internalDups > 0 && <Badge variant="outline">内部重复 {internalDups} 条（不导入）</Badge>}
          </div>

          {parsed.warnings.length > 0 && (
            <ul className="flex flex-col gap-1 rounded-lg border border-border bg-surface px-4 py-3 text-[12.5px] text-muted-foreground">
              {parsed.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          )}

          {folderTree.length > 0 && (
            <div className="rounded-lg border border-border bg-surface px-4 py-3.5">
              <div className="mb-2 flex flex-wrap items-center gap-3">
                <p className="flex items-center gap-2 font-medium">
                  <FolderTree className="size-4" /> 分组 &gt; 文件夹
                </p>
                {legacy && (
                  <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                    <Switch checked={firstAsGroup} onCheckedChange={setFirstAsGroup} aria-label="把第一层当分组" />
                    把第一层当分组（旧格式 folderPath 如「游戏/开放世界」）
                  </label>
                )}
              </div>
              <ul className="flex flex-col gap-1.5 text-[12.5px]">
                {folderTree.map(([group, folders]) => (
                  <li key={group} className="min-w-0">
                    <span data-no-i18n className="font-medium">{group}</span>
                    <span className="text-muted-foreground">（分组）</span>
                    <ul className="mt-0.5 flex flex-col gap-0.5 pl-4 text-muted-foreground">
                      {folders.map(([path, n]) => (
                        <li key={path} className="flex min-w-0 justify-between gap-3">
                          <span data-no-i18n className="min-w-0 truncate">{path}</span>
                          <span className="shrink-0">{n} 条</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {PASTE_KINDS.filter((k) => annotated[k].length > 0).map((kind) => (
            <div key={kind} className="rounded-lg border border-border bg-surface px-4 py-3.5">
              <p className="mb-2 font-medium">{PASTE_KIND_LABEL[kind]}（{annotated[kind].length}）</p>
              <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto overscroll-contain pr-1">
                {annotated[kind].map((x, i) => (
                  <li key={i} className="flex min-w-0 items-center gap-2 text-[12.5px]">
                    <span className="min-w-0 flex-1 truncate">
                      {entryTitle(kind, x.entry)}
                      {entrySub(kind, x.entry) && (
                        <span className="text-muted-foreground"> · {entrySub(kind, x.entry)}</span>
                      )}
                    </span>
                    {x.dup === 'internal' && <Badge variant="outline" className="shrink-0">重复 · 跳过</Badge>}
                    {x.dup === 'existing' && (
                      <Badge variant="secondary" className="shrink-0">
                        已有 · {kind === 'bookmarks' ? '跳过' : '更新'}
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={confirmImport} disabled={importing || done}>
              <ClipboardPaste className="size-4" />
              {importing ? '导入中…' : done ? '已导入' : `确认导入 ${parsed.total - internalDups} 条`}
            </Button>
            <p className="text-[12.5px] text-muted-foreground">
              写入前自动存快照，导错了可恢复；内容只有你自己能看。
            </p>
          </div>
        </section>
      )}

      {results && (
        <section aria-label="导入结果" className="rounded-lg border border-border bg-surface px-4 py-3.5">
          <p className="mb-2 font-medium">导入结果</p>
          <ul className="flex flex-col gap-1.5 text-[12.5px] text-muted-foreground">
            {results.map((r) => (
              <li key={r.kind}>
                <span className="text-foreground">{PASTE_KIND_LABEL[r.kind]}</span>
                ：新增 {r.created}{r.kind === 'bookmarks' && '（含新建分组/文件夹）'}
                {r.updated > 0 && `，更新 ${r.updated}`}
                ，跳过 {r.skipped}
                {r.failed > 0 && `，失败 ${r.failed}`}
                {r.error && <span className="text-destructive">（{r.error}）</span>}
              </li>
            ))}
          </ul>
          {done && (
            <p className="mt-2 text-[12.5px] text-muted-foreground">
              快照已生成，在「快照与恢复」页可查看或恢复。
            </p>
          )}
        </section>
      )}
    </div>
  )
}
