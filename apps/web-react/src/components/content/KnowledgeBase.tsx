'use client'
// 知识库（原备忘升级）：左侧分类树 + 右侧条目列表，详情页 Markdown 全文阅读。
// 条目一律私有（后端强制），编辑器不提供公共切换；存量公共条目可转私有。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { openLogin } from '@/stores/login'
import {
  ArrowLeft, ChevronRight, Eye, Folder, FolderOpen, Menu, Pencil, Pin, Plus, Search, Trash2,
} from 'lucide-react'
import { useAuthStore, useIsLoggedIn } from '@/stores/auth'
import { isTourGuestDemo, useTourDemo, useTourStore } from '@/stores/tour'
import { demoNoteCats, demoNotes } from '@/api/demo'
import { knowledgeApi, notesApi } from '@/api/content'
import { uploadNavIcon } from '@/api/nav'
import type { NoteCategoryDto, NoteDto } from '@/api/types'
import { canManage, errMsg } from '@/utils/permissions'
import { fmtDateTimeShort } from '@/utils/datetime'
import { toast } from '@/components/common/toast'
import { CopyButton } from '@/components/common/CopyButton'
import { AppSelect, CheckRow, Chip, Field, FieldRow, SegControl, textareaClass } from '@/components/common/form'
import { TagsInput } from '@/components/common/CategoryTagsInput'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { ConfirmDialog, OpsDialog, StateBox, ViewToggle } from '@/components/ops/shared'
import type { PageView } from '@/stores/settings'
import Markdown from './Markdown'
import { cn } from '@/lib/utils'

type CatSel = number | 'none' | 'all'

const splitTags = (tags?: string | null) =>
  (tags || '').split(/[,，、\s]+/).map((t) => t.trim()).filter(Boolean)

function flattenCats(cats: NoteCategoryDto[], depth = 0): Array<{ cat: NoteCategoryDto; depth: number }> {
  return cats.flatMap((cat) => [{ cat, depth }, ...flattenCats(cat.children, depth + 1)])
}
function catPath(cats: NoteCategoryDto[], id: number | null): string {
  if (id == null) return '未分类'
  const flat = flattenCats(cats)
  const byId = new Map(flat.map(({ cat }) => [cat.id, cat]))
  const parts: string[] = []
  let cur = byId.get(id)
  const seen = new Set<number>()
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    parts.unshift(cur.name)
    cur = cur.parentId != null ? byId.get(cur.parentId) : undefined
  }
  return parts.join(' / ') || '未分类'
}

/* ---------------- 分类树 ---------------- */
function CategoryTree({ cats, selected, onSelect, onEdit, onDelete, onAddChild, manageable }: {
  cats: NoteCategoryDto[]
  selected: CatSel
  onSelect: (v: CatSel) => void
  onEdit: (c: NoteCategoryDto) => void
  onDelete: (c: NoteCategoryDto) => void
  onAddChild: (c: NoteCategoryDto) => void
  manageable: boolean
}) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  useEffect(() => {
    // 默认展开全部（分类量级小），用户可收起
    setExpanded(new Set(flattenCats(cats).map(({ cat }) => cat.id)))
  }, [cats])
  const toggle = (id: number) => setExpanded((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })
  const rowCls = (active: boolean) => cn(
    'group flex min-h-9 w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[13.5px] transition-colors',
    active ? 'bg-primary font-semibold text-primary-foreground' : 'hover:bg-surface-2',
  )
  const renderNode = (cat: NoteCategoryDto, depth: number): React.ReactNode => {
    const open = expanded.has(cat.id)
    const active = selected === cat.id
    return (
      <div key={cat.id}>
        <div className={rowCls(active)} style={{ paddingLeft: 8 + depth * 16 }}>
          <button type="button" aria-label={open ? '收起' : '展开'}
            className={cn('grid size-6 shrink-0 place-items-center rounded-md', !cat.children.length && 'invisible')}
            onClick={() => toggle(cat.id)}>
            <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
          </button>
          <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            onClick={() => onSelect(cat.id)}>
            {open && cat.children.length
              ? <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
              : <Folder className="size-4 shrink-0 text-muted-foreground" />}
            <span className="min-w-0 flex-1 truncate">{cat.name}</span>
            <span className={cn('text-[12px] tabular-nums', active ? 'text-primary-foreground/70' : 'text-faint')}>
              {cat.noteCount}
            </span>
          </button>
          {manageable && (
            <span className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 max-md:opacity-100">
              <button type="button" aria-label={`在「${cat.name}」下新建子分类`} title="新建子分类"
                className="grid size-6 place-items-center rounded-md hover:bg-surface-2"
                onClick={() => onAddChild(cat)}><Plus className="size-3.5" /></button>
              <button type="button" aria-label={`编辑分类「${cat.name}」`} title="编辑分类"
                className="grid size-6 place-items-center rounded-md hover:bg-surface-2"
                onClick={() => onEdit(cat)}><Pencil className="size-3.5" /></button>
              <button type="button" aria-label={`删除分类「${cat.name}」`} title="删除分类"
                className="grid size-6 place-items-center rounded-md hover:bg-surface-2"
                onClick={() => onDelete(cat)}><Trash2 className="size-3.5" /></button>
            </span>
          )}
        </div>
        {open && cat.children.map((c) => renderNode(c, depth + 1))}
      </div>
    )
  }
  return (
    <nav aria-label="知识库分类" className="flex flex-col gap-0.5">
      <button type="button" className={rowCls(selected === 'all')} onClick={() => onSelect('all')}>
        <span className="size-6 shrink-0" />
        <Folder className="size-4 shrink-0 text-muted-foreground" />
        <span className="flex-1">全部条目</span>
      </button>
      {cats.map((c) => renderNode(c, 0))}
      <button type="button" className={rowCls(selected === 'none')} onClick={() => onSelect('none')}>
        <span className="size-6 shrink-0" />
        <Folder className="size-4 shrink-0 text-muted-foreground" />
        <span className="flex-1">未分类</span>
      </button>
    </nav>
  )
}

/* ---------------- 条目编辑 ---------------- */
interface NoteForm {
  title: string; content: string; tags: string; categoryId: string
  pinned: boolean; remindAt: string
}
const emptyForm = (categoryId: CatSel): NoteForm => ({
  title: '', content: '', tags: '',
  categoryId: typeof categoryId === 'number' ? String(categoryId) : '',
  pinned: false, remindAt: '',
})

/** 上传接口上限 2MB：超限的静态图先在前端等比压缩（最长边 1920，WebP/JPEG），GIF 不压。 */
async function fitUploadLimit(file: File): Promise<File> {
  const LIMIT = 2 * 1024 * 1024
  if (file.size <= LIMIT || file.type === 'image/gif') return file
  const bmp = await createImageBitmap(file)
  try {
    for (const [maxSide, quality] of [[1920, 0.85], [1600, 0.75], [1280, 0.65]] as const) {
      const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bmp.width * scale))
      canvas.height = Math.max(1, Math.round(bmp.height * scale))
      canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', quality))
      if (blob && blob.size <= LIMIT)
        return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp' })
    }
  } finally { bmp.close() }
  return file
}

function NoteEditor({ initial, cats, busy, onClose, onSave, tagSuggestions = [] }: {
  initial: NoteForm
  cats: NoteCategoryDto[]
  tagSuggestions?: string[]
  busy: boolean
  onClose: () => void
  onSave: (f: NoteForm) => Promise<void>
}) {
  const [form, setForm] = useState(initial)
  const [mode, setMode] = useState<'edit' | 'preview'>('edit')
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(0)
  const [dragOver, setDragOver] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const patch = (p: Partial<NoteForm>) => setForm((f) => ({ ...f, ...p }))
  const [historyTags, setHistoryTags] = useState<string[]>([])
  useEffect(() => {
    let alive = true
    knowledgeApi.listNotes({})
      .then((list) => { if (alive) setHistoryTags(list.map((n) => n.tags || '')) })
      .catch(() => { /* 演示/未登录时无历史标签，不阻塞编辑 */ })
    return () => { alive = false }
  }, [])

  /** 在光标处插入文本（无光标位置时追加到末尾），插入后光标落到文本之后。 */
  function insertAtCursor(text: string) {
    const ta = taRef.current
    setForm((f) => {
      const start = ta?.selectionStart ?? f.content.length
      const end = ta?.selectionEnd ?? f.content.length
      const before = f.content.slice(0, start)
      const after = f.content.slice(end)
      const sep = before && !before.endsWith('\n') ? '\n' : ''
      const next = `${before}${sep}${text}\n${after}`
      const pos = before.length + sep.length + text.length + 1
      requestAnimationFrame(() => { ta?.focus(); ta?.setSelectionRange(pos, pos) })
      return { ...f, content: next }
    })
  }

  /** 粘贴/拖拽的图片：先插占位、走现有上传接口、成功换成 Markdown 图片，失败撤占位并提示。 */
  async function handleImageFiles(files: File[]) {
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (!images.length) return
    for (const file of images) {
      const token = `uploading-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const placeholder = `![图片上传中…](${token})`
      insertAtCursor(placeholder)
      setUploading((n) => n + 1)
      try {
        const { url } = await uploadNavIcon(await fitUploadLimit(file))
        const alt = (file.name.replace(/\.[^.]+$/, '') || '图片').replace(/[[\]()]/g, '')
        setForm((f) => ({ ...f, content: f.content.replace(placeholder, `![${alt}](${url})`) }))
      } catch (e) {
        setForm((f) => ({ ...f, content: f.content.replace(`${placeholder}\n`, '').replace(placeholder, '') }))
        toast(errMsg(e, '图片上传失败'), 'error')
      } finally {
        setUploading((n) => n - 1)
      }
    }
  }
  const catOptions = [
    { value: '', label: '未分类' },
    ...flattenCats(cats).map(({ cat, depth }) => ({
      value: String(cat.id), label: `${'　'.repeat(depth)}${cat.name}`,
    })),
  ]
  async function save() {
    if (!form.title.trim()) { setError('标题不能为空'); return }
    if (!form.content.trim()) { setError('内容不能为空'); return }
    setError('')
    await onSave(form)
  }
  return (
    <OpsDialog title={initial.title ? '编辑条目' : '新建条目'} onClose={onClose}
      footer={(
        <>
          <span className="flex-1" />
          <Button variant="outline" disabled={busy} onClick={onClose}>取消</Button>
          <Button disabled={busy || uploading > 0} onClick={save}>
            {busy ? '保存中…' : uploading > 0 ? '图片上传中…' : '保存'}
          </Button>
        </>
      )}>
      <form noValidate className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label="标题 *">
          <Input value={form.title} maxLength={255} autoFocus placeholder="条目标题"
            onChange={(e) => patch({ title: e.target.value })} />
        </Field>
        <FieldRow>
          <Field label="分类">
            <AppSelect value={form.categoryId} ariaLabel="分类" options={catOptions}
              onChange={(v) => patch({ categoryId: v })} />
          </Field>
          <Field label="标签">
            <TagsInput value={form.tags} placeholder="输入后回车添加"
              suggestions={[...tagSuggestions, ...historyTags]}
              onChange={(v) => patch({ tags: v })} />
          </Field>
        </FieldRow>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13.5px] text-muted-foreground">内容（Markdown）*</span>
            <SegControl value={mode} ariaLabel="编辑或预览" onChange={setMode}
              options={[{ value: 'edit', label: '编辑' }, { value: 'preview', label: '预览' }]} />
          </div>
          {mode === 'edit' ? (
            <>
              <Textarea ref={taRef} rows={14} value={form.content}
                placeholder={'# 标题\n\n支持 Markdown：代码块、表格、任务列表…\n图片可直接粘贴或拖进来，自动上传插入'}
                className={cn(textareaClass, 'font-mono', dragOver && 'border-ring ring-[3px] ring-ring/50')}
                onChange={(e) => patch({ content: e.target.value })}
                onPaste={(e) => {
                  const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
                  if (files.length) { e.preventDefault(); void handleImageFiles(files) }
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true) }
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))
                  setDragOver(false)
                  if (files.length) { e.preventDefault(); void handleImageFiles(files) }
                }} />
              <p className="text-[12.5px] text-faint">
                {uploading > 0 ? `正在上传 ${uploading} 张图片…` : '粘贴或拖拽图片到编辑框，自动上传并插入 Markdown 图片'}
              </p>
            </>
          ) : (
            <div className="min-h-[300px] rounded-[12px] border border-border bg-surface px-4 py-3">
              {form.content.trim()
                ? <Markdown content={form.content} />
                : <p className="text-muted-foreground">暂无内容</p>}
            </div>
          )}
        </div>
        <FieldRow>
          <CheckRow checked={form.pinned} onChange={(v) => patch({ pinned: v })}>置顶</CheckRow>
          <Field label="提醒时间">
            <DateTimePicker value={form.remindAt} ariaLabel="提醒时间" placeholder="选择提醒时间"
              onChange={(v) => patch({ remindAt: v })} />
          </Field>
        </FieldRow>
        <p className="text-[13px] text-faint">知识库条目一律私有，仅自己可见。</p>
        {error && <p role="alert" className="text-[13.5px] text-destructive">{error}</p>}
      </form>
    </OpsDialog>
  )
}

/* ---------------- 详情页 ---------------- */
function NoteDetail({ id }: { id: number }) {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const isLoggedIn = useIsLoggedIn()
  const [note, setNote] = useState<NoteDto | null>(null)
  const [cats, setCats] = useState<NoteCategoryDto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const articleRef = useRef<HTMLElement>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      setNote(await notesApi.get(id))
      if (isLoggedIn) setCats(await knowledgeApi.listCategories().catch(() => []))
    } catch (e) { setError(errMsg(e, '加载失败')) }
    finally { setLoading(false) }
  }, [id, isLoggedIn])
  useEffect(() => { void load() }, [load, user?.id])

  const headings = useMemo(() => {
    if (!note?.content) return []
    const out: Array<{ level: number; text: string }> = []
    let inFence = false
    for (const line of note.content.split('\n')) {
      if (/^```/.test(line)) { inFence = !inFence; continue }
      if (inFence) continue
      const m = /^(#{1,4})\s+(.+)$/.exec(line)
      if (m) out.push({ level: m[1].length, text: m[2].replace(/[*_`]/g, '').trim() })
    }
    return out
  }, [note?.content])

  const scrollToHeading = (idx: number) => {
    const els = articleRef.current?.querySelectorAll('h1,h2,h3,h4')
    els?.[idx]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const manageable = note ? canManage(note, user) : false

  async function saveEdit(f: NoteForm) {
    if (!note) return
    setBusy(true)
    try {
      const updated = await notesApi.update(note.id, {
        title: f.title.trim(), content: f.content, tags: f.tags.trim(),
        categoryId: f.categoryId ? Number(f.categoryId) : null,
        pinned: f.pinned,
        remindAt: f.remindAt ? new Date(f.remindAt).toISOString() : undefined,
      })
      setNote(updated)
      setEditing(false)
      toast('已保存')
    } catch (e) { toast(errMsg(e), 'error') }
    finally { setBusy(false) }
  }

  return (
    <main className="page">
      <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate('/notes')}>
        <ArrowLeft />返回知识库
      </Button>
      {loading ? (
        <div className="mt-4 flex flex-col gap-2.5" aria-busy="true">
          <Skeleton className="h-8 w-2/3 bg-surface" />
          <Skeleton className="min-h-[320px] bg-surface" />
        </div>
      ) : error || !note ? (
        <div className="mt-4">
          <StateBox title="条目不存在或无权查看">
            <p className="text-[13.5px] text-muted-foreground">{error || '该条目可能已被删除。'}</p>
            <Button className="mt-1.5" onClick={() => navigate('/notes')}>回到知识库</Button>
          </StateBox>
        </div>
      ) : (
        <div className="mt-3 flex items-start gap-4">
          <article ref={articleRef} className="nav-card-surface min-w-0 flex-1 p-5 max-sm:p-4">
            <h1 className="text-[20px] font-bold [overflow-wrap:anywhere]">{note.title}</h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted-foreground">
              <Badge variant="outline">{catPath(cats, note.categoryId)}</Badge>
              {splitTags(note.tags).map((t) => <Badge key={t} variant="outline">#{t}</Badge>)}
              {note.pinned && <Badge variant="outline">置顶</Badge>}
              {note.visibility === 'public' && <Badge variant="outline">公共（旧备忘）</Badge>}
              <span>更新 {fmtDateTimeShort(note.updatedAt)}</span>
              {note.lastVerifiedAt && <span>· 最后验证 {fmtDateTimeShort(note.lastVerifiedAt)}</span>}
              {note.sourcePath && <span className="font-mono">· {note.sourcePath}</span>}
            </div>
            <div className="mt-4 border-t border-border pt-4">
              <Markdown content={note.content || ''} />
            </div>
            <div className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
              <CopyButton variant="outline" size="sm" label="复制全文"
                text={note.content || ''} okMsg="已复制全文"
                fallbackTitle={`复制条目「${note.title}」`} />
              {manageable && (
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <Pencil />编辑
                </Button>
              )}
              {manageable && note.visibility === 'public' && (
                <Button variant="outline" size="sm" disabled={busy} onClick={async () => {
                  setBusy(true)
                  try {
                    setNote(await notesApi.update(note.id, { visibility: 'private' }))
                    toast('已转为私有')
                  } catch (e) { toast(errMsg(e), 'error') }
                  finally { setBusy(false) }
                }}>转为私有</Button>
              )}
              <span className="flex-1" />
              {manageable && (
                <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
                  <Trash2 />删除
                </Button>
              )}
            </div>
          </article>
          {headings.length > 1 && (
            <aside className="nav-card-surface sticky top-[72px] hidden w-[220px] shrink-0 p-3.5 lg:block">
              <p className="mb-2 text-[13px] font-semibold">目录</p>
              <nav className="flex flex-col gap-0.5" aria-label="条目目录">
                {headings.map((h, i) => (
                  <button key={i} type="button" onClick={() => scrollToHeading(i)}
                    className="rounded-md px-2 py-1 text-left text-[13px] text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                    style={{ paddingLeft: 8 + (h.level - 1) * 12 }}>
                    <span className="line-clamp-2">{h.text}</span>
                  </button>
                ))}
              </nav>
            </aside>
          )}
        </div>
      )}
      {editing && note && (
        <NoteEditor
          initial={{
            title: note.title, content: note.content || '', tags: note.tags || '',
            categoryId: note.categoryId != null ? String(note.categoryId) : '',
            pinned: !!note.pinned, remindAt: note.remindAt ? note.remindAt.slice(0, 16) : '',
          }}
          cats={cats} busy={busy}
          onClose={() => setEditing(false)} onSave={saveEdit} />
      )}
      <ConfirmDialog open={confirmDelete} title="删除条目？"
        body={`「${note?.title ?? ''}」将被删除，此操作不可恢复。`} label={busy ? '处理中…' : '删除'}
        danger busy={busy} onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!note) return
          setBusy(true)
          try { await notesApi.remove(note.id); toast('已删除'); navigate('/notes') }
          catch (e) { toast(errMsg(e), 'error') }
          finally { setBusy(false) }
        }} />
    </main>
  )
}

/* ---------------- 列表页 ---------------- */
export default function KnowledgeBase() {
  const params = useParams()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const isLoggedIn = useIsLoggedIn()
  const tourDemo = useTourDemo()
  // 引导访客演示：首帧同步预置；后台静默拉真实数据，有则替换
  const [guestDemo] = useState(isTourGuestDemo)
  const [notes, setNotes] = useState<NoteDto[]>(() => (guestDemo ? demoNotes : []))
  const [cats, setCats] = useState<NoteCategoryDto[]>(() => (guestDemo ? demoNoteCats : []))
  const [loading, setLoading] = useState(!guestDemo)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [selected, setSelected] = useState<CatSel>('all')
  const [tag, setTag] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [view, setView] = useState<PageView>(() => {
    try { return localStorage.getItem('content-view-notes') === 'list' ? 'list' : 'card' } catch { return 'card' }
  })
  const changeView = (v: PageView) => {
    setView(v)
    try { localStorage.setItem('content-view-notes', v) } catch { /* 忽略 */ }
  }
  const [busy, setBusy] = useState(false)
  const [editor, setEditor] = useState<{ note: NoteDto | null; form: NoteForm } | null>(null)
  const [catEditor, setCatEditor] = useState<{ cat: NoteCategoryDto | null; name: string; parentId: string } | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; body: string; run: () => Promise<void> } | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(query.trim()), 300)
    return () => clearTimeout(t)
  }, [query])

  const demoSeeded = useRef(guestDemo)
  const loadCats = useCallback(async () => {
    if (demoSeeded.current) return
    if (!isLoggedIn) { setCats([]); return }
    setCats(await knowledgeApi.listCategories().catch(() => []))
  }, [isLoggedIn])
  const load = useCallback(async () => {
    const seeded = demoSeeded.current
    if (!seeded) { setLoading(true); setError('') }
    try {
      const list = await knowledgeApi.listNotes({
        q: debouncedQ || undefined,
        categoryId: selected === 'all' ? undefined : selected,
        tag: tag || undefined,
      })
      if (seeded && !list.length && !debouncedQ && !tag && selected === 'all') return
      if (seeded) { demoSeeded.current = false; useTourStore.getState().setDemoActive(false) }
      setNotes(list)
    } catch (e) { if (!seeded) setError(errMsg(e, '加载失败，请稍后重试')) }
    finally { if (!seeded) setLoading(false) }
  }, [debouncedQ, selected, tag])
  useEffect(() => { void loadCats() }, [loadCats, user?.id])
  useEffect(() => { void load() }, [load, user?.id])
  // 引导演示：无真实条目时注入演示分类与条目，结束恢复
  useEffect(() => {
    if (!tourDemo) {
      if (demoSeeded.current) {
        demoSeeded.current = false
        useTourStore.getState().setDemoActive(false)
        setNotes([]); setCats([]); void load(); void loadCats()
      }
      return
    }
    // 访客不等 loading 立即预置；已登录仍等真实列表确认为空才注入
    if ((!user ? true : !loading) && !notes.length && !query && !tag && selected === 'all' && !demoSeeded.current) {
      demoSeeded.current = true
      setNotes(demoNotes); setCats(demoNoteCats); setError('')
      setLoading(false)
      useTourStore.getState().setDemoActive(true)
    }
    if (demoSeeded.current) useTourStore.getState().setDemoActive(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourDemo, loading, notes.length])

  const allTags = useMemo(() => {
    const set = new Set<string>()
    notes.forEach((n) => splitTags(n.tags).forEach((t) => set.add(t)))
    if (tag) set.add(tag)
    return [...set].sort()
  }, [notes, tag])

  const guard = useCallback(async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true)
    try { await fn(); if (ok) toast(ok) }
    catch (e) { toast(errMsg(e), 'error') }
    finally { setBusy(false) }
  }, [])

  if (params.id) {
    const id = Number(params.id)
    return Number.isInteger(id) && id > 0 ? <NoteDetail id={id} /> : <NoteDetail id={-1} />
  }

  const tree = (
    <CategoryTree cats={cats} selected={selected} manageable={isLoggedIn}
      onSelect={(v) => { setSelected(v); setDrawerOpen(false) }}
      onAddChild={(c) => setCatEditor({ cat: null, name: '', parentId: String(c.id) })}
      onEdit={(c) => setCatEditor({ cat: c, name: c.name, parentId: c.parentId != null ? String(c.parentId) : '' })}
      onDelete={(c) => setConfirm({
        title: '删除分类？',
        body: `「${c.name}」将被删除，子分类提升到上一层，条目变未分类，不会丢数据。`,
        run: async () => {
          await knowledgeApi.removeCategory(c.id)
          if (selected === c.id) setSelected('all')
          await loadCats(); await load()
        },
      })} />
  )

  return (
    <main className="page">
      <div data-tour="notes" className="flex flex-wrap items-start justify-between gap-3.5">
        <div>
          <h1 className="text-[26px] leading-tight font-bold tracking-[-0.01em]">知识库</h1>
          <p className="mt-1.5 max-w-[640px] text-[13.5px] text-muted-foreground">
            分类、标签与 Markdown 条目，沉淀基础设施、部署运维与故障手册。条目一律私有。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <ViewToggle value={view} onChange={changeView} />
          <Button variant="outline" className="md:hidden" onClick={() => setDrawerOpen(true)}>
            <Menu />分类
          </Button>
          {isLoggedIn ? (
            <>
              <Button variant="outline" onClick={() => setCatEditor({ cat: null, name: '', parentId: '' })}>
                <Plus />新建分类
              </Button>
              <Button onClick={() => setEditor({ note: null, form: emptyForm(selected) })}>
                <Plus />新建条目
              </Button>
            </>
          ) : (
            <Button onClick={() => openLogin('/notes')}>登录后新建</Button>
          )}
        </div>
      </div>

      <div className="mt-3.5 flex items-start gap-4">
        <aside className="nav-card-surface sticky top-[72px] hidden max-h-[calc(100dvh-96px)] w-[240px] shrink-0 overflow-y-auto p-2.5 md:block">
          {tree}
        </aside>
        <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
          <SheetContent side="left" aria-label="知识库分类" className="w-[280px] p-3">
            <SheetTitle className="mb-2 px-1 text-[15px]">分类</SheetTitle>
            {tree}
          </SheetContent>
        </Sheet>

        <section className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative max-w-[420px] flex-[1_1_220px] max-sm:max-w-none">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-[17px] -translate-y-1/2 text-faint" />
              <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索知识库…" aria-label="搜索知识库" className="h-11 rounded-md pl-10" />
            </label>
            <span className="text-[13px] text-muted-foreground">{notes.length} 条</span>
          </div>
          {allTags.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="标签筛选">
              <Chip active={!tag} onClick={() => setTag('')}>全部标签</Chip>
              {allTags.map((t) => (
                <Chip key={t} active={tag === t} onClick={() => setTag(tag === t ? '' : t)}>#{t}</Chip>
              ))}
            </div>
          )}

          {loading ? (
            <div className="mt-4 grid gap-3.5 md:grid-cols-2" aria-busy="true">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="min-h-[140px] rounded-[var(--radius)] bg-surface" />
              ))}
            </div>
          ) : error ? (
            <div className="mt-3.5">
              <StateBox title="加载失败">
                <p className="text-[13.5px] text-muted-foreground">{error}</p>
                <Button className="mt-1.5" onClick={load}>重试</Button>
              </StateBox>
            </div>
          ) : !notes.length ? (
            <div className="mt-3.5">
              <StateBox title="还没有条目">
                <p className="text-[13.5px] text-muted-foreground">
                  {query || tag || selected !== 'all'
                    ? '换个关键词或清除筛选试试。'
                    : isLoggedIn ? '新建第一个知识库条目吧。' : '登录后创建自己的知识库。'}
                </p>
                {(query || tag || selected !== 'all') ? (
                  <Button variant="outline" className="mt-1.5"
                    onClick={() => { setQuery(''); setTag(''); setSelected('all') }}>清除筛选</Button>
                ) : isLoggedIn && (
                  <Button className="mt-1.5" onClick={() => setEditor({ note: null, form: emptyForm(selected) })}>
                    <Plus />新建条目
                  </Button>
                )}
              </StateBox>
            </div>
          ) : (
            <div className={view === 'list'
              ? 'mt-4 flex flex-col gap-2.5'
              : 'mt-4 grid gap-3.5 md:grid-cols-2 xl:grid-cols-3'}>
              {notes.map((n) => (
                <article key={n.id} title="点击查看条目详情"
                  onClick={() => navigate(`/notes/${n.id}`)}
                  className={cn('nav-card-surface group flex min-w-0 cursor-pointer flex-col gap-2 p-4 transition-colors hover:border-border-strong',
                    view === 'card' && 'min-h-[168px]')}>
                  <div className="flex items-start gap-2">
                    <button type="button" onClick={() => navigate(`/notes/${n.id}`)}
                      className="min-w-0 flex-1 text-left">
                      <h2 className="text-[15px] font-semibold [overflow-wrap:anywhere] hover:underline hover:underline-offset-4">
                        {n.title}
                      </h2>
                    </button>
                    {n.pinned && <Pin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="置顶" />}
                  </div>
                  {n.excerpt && (
                    <p className="line-clamp-2 text-[13.5px] text-muted-foreground [overflow-wrap:anywhere]">{n.excerpt}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline">{catPath(cats, n.categoryId)}</Badge>
                    {splitTags(n.tags).map((t) => (
                      <button key={t} type="button"
                        onClick={(e) => { e.stopPropagation(); setTag(t) }}>
                        <Badge variant="outline">#{t}</Badge>
                      </button>
                    ))}
                    {n.visibility === 'public' && <Badge variant="outline">公共（旧备忘）</Badge>}
                    {n.remindAt && <Badge variant="outline">提醒 {fmtDateTimeShort(n.remindAt)}</Badge>}
                  </div>
                  <div onClick={(e) => e.stopPropagation()}
                    className="mt-auto flex flex-wrap items-center gap-2 pt-1 text-[12.5px] text-faint">
                    <Button variant="outline" size="sm" onClick={() => navigate(`/notes/${n.id}`)}>
                      <Eye />打开
                    </Button>
                    <span>更新 {fmtDateTimeShort(n.updatedAt)}</span>
                    {n.lastVerifiedAt && <span>验证 {fmtDateTimeShort(n.lastVerifiedAt)}</span>}
                    <span className="flex-1" />
                    {canManage(n, user) && (
                      <>
                        <Button variant="outline" size="sm" disabled={busy}
                          onClick={() => guard(async () => {
                            await notesApi.update(n.id, { pinned: !n.pinned }); await load()
                          })}>{n.pinned ? '取消置顶' : '置顶'}</Button>
                        <Button variant="outline" size="sm" onClick={async () => {
                          const full = await notesApi.get(n.id).catch(() => null)
                          if (!full) { toast('加载条目失败', 'error'); return }
                          setEditor({
                            note: full,
                            form: {
                              title: full.title, content: full.content || '', tags: full.tags || '',
                              categoryId: full.categoryId != null ? String(full.categoryId) : '',
                              pinned: !!full.pinned,
                              remindAt: full.remindAt ? full.remindAt.slice(0, 16) : '',
                            },
                          })
                        }}>编辑</Button>
                        <Button variant="destructive" size="sm" onClick={() => setConfirm({
                          title: '删除条目？',
                          body: `「${n.title}」将被删除，此操作不可恢复。`,
                          run: async () => { await notesApi.remove(n.id); await load(); await loadCats() },
                        })}>删除</Button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {editor && (
        <NoteEditor initial={editor.form} cats={cats} busy={busy} tagSuggestions={allTags}
          onClose={() => setEditor(null)}
          onSave={async (f) => {
            await guard(async () => {
              const payload = {
                title: f.title.trim(), content: f.content, tags: f.tags.trim(),
                categoryId: f.categoryId ? Number(f.categoryId) : null,
                pinned: f.pinned,
                remindAt: f.remindAt ? new Date(f.remindAt).toISOString() : undefined,
              }
              if (editor.note) await notesApi.update(editor.note.id, payload)
              else await notesApi.create(payload)
              setEditor(null)
              await load(); await loadCats()
            }, '已保存')
          }} />
      )}

      {catEditor && (
        <OpsDialog title={catEditor.cat ? '编辑分类' : '新建分类'} wide={false}
          onClose={() => setCatEditor(null)}
          footer={(
            <>
              <span className="flex-1" />
              <Button variant="outline" disabled={busy} onClick={() => setCatEditor(null)}>取消</Button>
              <Button disabled={busy} onClick={() => guard(async () => {
                if (!catEditor.name.trim()) throw new Error('分类名称不能为空')
                const parentId = catEditor.parentId ? Number(catEditor.parentId) : null
                if (catEditor.cat)
                  await knowledgeApi.updateCategory(catEditor.cat.id, { name: catEditor.name.trim(), parentId })
                else
                  await knowledgeApi.createCategory({ name: catEditor.name.trim(), parentId })
                setCatEditor(null)
                await loadCats()
              }, '分类已保存')}>{busy ? '保存中…' : '保存'}</Button>
            </>
          )}>
          <div className="flex flex-col gap-3.5">
            <Field label="分类名称 *">
              <Input value={catEditor.name} maxLength={128} autoFocus placeholder="如：基础设施"
                onChange={(e) => setCatEditor({ ...catEditor, name: e.target.value })} />
            </Field>
            <Field label="上级分类">
              <AppSelect value={catEditor.parentId} ariaLabel="上级分类"
                options={[
                  { value: '', label: '根层' },
                  ...flattenCats(cats)
                    .filter(({ cat }) => cat.id !== catEditor.cat?.id)
                    .map(({ cat, depth }) => ({ value: String(cat.id), label: `${'　'.repeat(depth)}${cat.name}` })),
                ]}
                onChange={(v) => setCatEditor({ ...catEditor, parentId: v })} />
            </Field>
          </div>
        </OpsDialog>
      )}

      <ConfirmDialog open={!!confirm} title={confirm?.title || ''} body={confirm?.body || ''}
        label={busy ? '处理中…' : '删除'} danger busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={() => guard(async () => { await confirm?.run(); setConfirm(null) }, '已完成')} />
    </main>
  )
}
