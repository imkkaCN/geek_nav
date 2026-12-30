'use client'
// base: shadcn/ui + animate-ui motion（Button/Input/Textarea/Checkbox/Badge/Skeleton/Dialog 原语）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { openLogin } from '@/stores/login'
import { ChevronDown, Download, Eye, Import, Plus, RefreshCw, Search } from 'lucide-react'
import { useAuthStore, useIsAdmin, useIsLoggedIn } from '@/stores/auth'
import { isTourGuestDemo, useTourDemo, useTourStore } from '@/stores/tour'
import { demoContent } from '@/api/demo'
import { notesApi, promptsApi, skillImportApi, skillsApi, todosApi } from '@/api/content'
import { API_BASE } from '@/api/client'
import { SkillImportDialog, SkillUpdateDialog } from './SkillImport'
import SkillFileManager, { type EditableSkillFile } from './SkillFileManager'
import * as navApi from '@/api/nav'
import type { Visibility } from '@/api/types'
import { canManage, errMsg, isMine as isMineRow } from '@/utils/permissions'
import { fmtDateTime, fmtDateTimeShort } from '@/utils/datetime'
import { toast } from '@/components/common/toast'
import { CopyButton } from '@/components/common/CopyButton'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { AppSelect, CheckRow, Chip, Field, FieldRow, SegControl, textareaClass } from '@/components/common/form'
import { CategoryCombobox, TagsInput } from '@/components/common/CategoryTagsInput'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Hint } from '@/components/common/hint'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog, OpsDialog, StateBox, ViewToggle } from '@/components/ops/shared'
import type { PageView } from '@/stores/settings'
import { cn } from '@/lib/utils'

export type ContentKind = 'prompts' | 'skills' | 'notes' | 'todos'

interface Row {
  id: number; title: string; visibility: Visibility; ownerId: number | null; sort: number
  content?: string; description?: string | null; category?: string | null; tags?: string | null
  name?: string | null; sourceUrl?: string | null; licenseUrl?: string | null
  importCommit?: string | null; version?: string | null
  pinned?: boolean; remindAt?: string | null
  done?: boolean; dueAt?: string | null; remindBeforeMin?: number | null
  priority?: 'low' | 'normal' | 'high'
  updatedAt?: string
}
const META: Record<ContentKind, { title: string; desc: string; noun: string; hiddenType: string }> = {
  prompts: { title: '提示词', desc: '常用 AI 提示词收藏、分类与一键复制。', noun: '提示词', hiddenType: 'prompt' },
  skills: { title: 'Skill', desc: '技能清单、说明与来源。', noun: 'Skill', hiddenType: 'skill' },
  notes: { title: '知识库', desc: '分类、标签与 Markdown 条目。', noun: '条目', hiddenType: 'note' },
  todos: { title: '待办', desc: '待办事项、优先级与截止时间。', noun: '待办', hiddenType: 'todo' },
}
const APIS = { prompts: promptsApi, skills: skillsApi, notes: notesApi, todos: todosApi }
/** 提示词/Skill 分类折叠：默认只显示计数前 N 个（已按计数降序），其余点「展开」 */
const CAT_COLLAPSE_N = 8
const priorityLabel = (p?: string) =>
  ({ high: '高优先级', normal: '普通', low: '低优先级' } as Record<string, string>)[p || 'normal']
/** 待办到期提醒选项：值即提前分钟数，'none' 不提醒（走告警通道发送） */
const REMIND_OPTIONS = [
  { value: 'none', label: '不提醒' },
  { value: '0', label: '到期时提醒' },
  { value: '10', label: '提前 10 分钟' },
  { value: '60', label: '提前 1 小时' },
  { value: '1440', label: '提前 1 天' },
]
const remindLabel = (min?: number | null) =>
  REMIND_OPTIONS.find((o) => o.value === String(min))?.label

interface FormState {
  title: string; content: string; description: string; category: string; tags: string
  sourceUrl: string; version: string; pinned: boolean; remindAt: string
  done: boolean; dueAt: string; remindBeforeMin: string
  priority: 'low' | 'normal' | 'high'; visibility: Visibility
}
const emptyForm = (): FormState => ({
  title: '', content: '', description: '', category: '', tags: '', sourceUrl: '', version: '',
  pinned: false, remindAt: '', done: false, dueAt: '', remindBeforeMin: 'none',
  priority: 'normal', visibility: 'private',
})
const toLocalInput = (iso?: string | null) => (iso ? iso.slice(0, 16) : '')

/**
 * 提示词/Skill/备忘/待办同构页（对齐 Vue ContentPage）：
 * 范围/分类/搜索联动计数、卡片复制/置顶/勾选、编辑弹窗、隐藏公共与恢复。
 * 非管理员不传 visibility（后端默认私有且强制），UI 也不渲染选择器。
 */
export default function ContentPage({ kind }: { kind: ContentKind }) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const user = useAuthStore((s) => s.user)
  const isLoggedIn = useIsLoggedIn()
  const tourDemo = useTourDemo()
  const isAdmin = useIsAdmin()
  const api = APIS[kind]
  const meta = META[kind]

  // 引导访客演示：首帧同步预置演示行；后台静默拉真实公共数据，
  // 有真实数据就替换（演示只是垫底，不盖真实内容）
  const [guestDemo] = useState(() => isTourGuestDemo() && kind !== 'notes')
  const [rows, setRows] = useState<Row[]>(() =>
    guestDemo ? (demoContent[kind as keyof typeof demoContent] as Row[]) : [])
  const [loading, setLoading] = useState(!guestDemo)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<'all' | 'mine' | 'public'>('all')
  const [category, setCategory] = useState('全部')
  const [catExpanded, setCatExpanded] = useState(false)
  useEffect(() => { setCatExpanded(false) }, [kind])
  /** 待办轻量展开查看（不做详情页）：点卡片展开备注/截止/状态，再点收起 */
  const [expandedTodoId, setExpandedTodoId] = useState<number | null>(null)
  /** 从详情页跳来编辑（?edit=id&return=/skills/id）：保存/取消后回到详情 */
  const [returnTo, setReturnTo] = useState('')
  const handledEditRef = useRef('')
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<PageView>(() => {
    try { return localStorage.getItem(`content-view-${kind}`) === 'list' ? 'list' : 'card' } catch { return 'card' }
  })
  const changeView = (v: PageView) => {
    setView(v)
    try { localStorage.setItem(`content-view-${kind}`, v) } catch { /* 忽略 */ }
  }

  const demoSeeded = useRef(guestDemo)
  const load = useCallback(async () => {
    const seeded = demoSeeded.current
    if (!seeded) { setLoading(true); setError('') }
    try {
      const list = (await api.list()) as Row[]
      if (seeded && !list.length) return // 真实为空，保留演示
      if (seeded) { demoSeeded.current = false; useTourStore.getState().setDemoActive(false) }
      setRows(list)
    } catch (e) { if (!seeded) setError(errMsg(e, '加载失败，请稍后重试')) }
    finally { if (!seeded) setLoading(false) }
  }, [api])
  useEffect(() => { void load() }, [load, user?.id])
  // 引导演示：无真实数据（未登录/空/加载失败）时注入演示行，结束恢复
  useEffect(() => {
    if (!tourDemo) {
      if (demoSeeded.current) {
        demoSeeded.current = false
        useTourStore.getState().setDemoActive(false)
        setRows([]); void load()
      }
      return
    }
    // 访客不等 loading 立即预置；已登录仍等真实列表确认为空才注入
    if ((!user ? true : !loading) && !rows.length && kind !== 'notes' && !demoSeeded.current) {
      demoSeeded.current = true
      setRows(demoContent[kind] as Row[])
      setError('')
      setLoading(false)
      useTourStore.getState().setDemoActive(true)
    }
    if (demoSeeded.current) useTourStore.getState().setDemoActive(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourDemo, loading, rows.length, kind])

  const isMine = useCallback((r: Row) => isMineRow(r, user), [user])
  const manageable = useCallback((r: Row) => canManage(r, user), [user])

  const categoriesOf = useCallback((r: Row): string[] => {
    if (kind === 'prompts') return [r.category?.trim() || '未分类']
    if (kind === 'skills') {
      const tags = (r.tags || '').split(/[,，、\s]+/).map((t) => t.trim()).filter(Boolean)
      return tags.length ? tags : ['未分类']
    }
    if (kind === 'notes') return [r.pinned ? '置顶' : '普通']
    return [priorityLabel(r.priority)]
  }, [kind])
  const searchText = (r: Row) =>
    [r.title, r.content, r.description, r.category, r.tags, r.sourceUrl]
      .filter(Boolean).join(' ').toLowerCase()

  /** 搜索 + 分类先叠加，scope 计数随之联动 */
  const baseFiltered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) =>
      (!q || searchText(r).includes(q))
      && (category === '全部' || categoriesOf(r).includes(category)))
  }, [rows, query, category, categoriesOf])
  const scopeCounts = useMemo(() => ({
    all: baseFiltered.length,
    mine: baseFiltered.filter(isMine).length,
    public: baseFiltered.filter((r) => r.visibility === 'public').length,
  }), [baseFiltered, isMine])
  /** 分类计数基于搜索 + scope 联动 */
  const categoryCounts = useMemo(() => {
    const q = query.trim().toLowerCase()
    const pool = rows.filter((r) =>
      (!q || searchText(r).includes(q))
      && (scope === 'all' || (scope === 'mine' ? isMine(r) : r.visibility === 'public')))
    const map = new Map<string, number>()
    for (const r of rows) for (const c of categoriesOf(r)) if (!map.has(c)) map.set(c, 0)
    for (const r of pool) for (const c of categoriesOf(r)) map.set(c, (map.get(c) || 0) + 1)
    return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [rows, query, scope, isMine, categoriesOf])
  const visible = useMemo(() => baseFiltered.filter((r) =>
    scope === 'all' || (scope === 'mine' ? isMine(r) : r.visibility === 'public')),
  [baseFiltered, scope, isMine])
  useEffect(() => {
    if (category !== '全部' && !categoryCounts.some(([c]) => c === category)) setCategory('全部')
  }, [categoryCounts, category])
  /** 分类折叠（仅提示词/Skill）：折叠时显示前 N 个，当前选中的分类即使在 N 之外也保留可见 */
  const catCollapsible = (kind === 'prompts' || kind === 'skills')
    && categoryCounts.length > CAT_COLLAPSE_N
  const visibleCats = !catCollapsible || catExpanded
    ? categoryCounts
    : [
        ...categoryCounts.slice(0, CAT_COLLAPSE_N),
        ...categoryCounts.slice(CAT_COLLAPSE_N).filter(([c]) => c === category),
      ]
  const hiddenCatCount = categoryCounts.length - visibleCats.length

  /* ---------- 编辑弹窗 ---------- */
  const [editing, setEditing] = useState<Row | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [skillFiles, setSkillFiles] = useState<EditableSkillFile[]>([])
  const [formError, setFormError] = useState('')
  const patch = (p: Partial<FormState>) => setForm((f) => ({ ...f, ...p }))

  function openCreate() {
    setReturnTo('')
    setEditing(null); setForm(emptyForm()); setFormError(''); setSkillFiles([]); setShowForm(true)
  }
  /** 关闭编辑弹窗；从详情页跳来的编辑，取消后回到详情 */
  function closeForm() {
    setShowForm(false)
    if (returnTo) { const to = returnTo; setReturnTo(''); navigate(to) }
  }
  function openEdit(r: Row) {
    setEditing(r)
    setForm({
      title: r.title, content: r.content || '', description: r.description || '',
      category: r.category || '', tags: r.tags || '', sourceUrl: r.sourceUrl || '', version: r.version || '',
      pinned: !!r.pinned, remindAt: toLocalInput(r.remindAt),
      done: !!r.done, dueAt: toLocalInput(r.dueAt),
      remindBeforeMin: r.remindBeforeMin == null ? 'none' : String(r.remindBeforeMin),
      priority: r.priority || 'normal',
      visibility: r.visibility,
    })
    setFormError(''); setSkillFiles([]); setShowForm(true)
  }
  /** 详情页「编辑」跳回列表自动打开现有编辑弹窗（?edit=id&return=详情路径） */
  useEffect(() => {
    const editId = searchParams.get('edit')
    if (!editId || loading) return
    const key = `${kind}:${editId}`
    if (handledEditRef.current === key) return
    const row = rows.find((r) => r.id === Number(editId))
    handledEditRef.current = key
    const back = searchParams.get('return') || ''
    setSearchParams({}, { replace: true })
    if (row && manageable(row)) {
      // return 只允许站内详情路径，防开放重定向
      setReturnTo(/^\/(skills|prompts)\/\d+$/.test(back) ? back : '')
      openEdit(row)
    } else if (row) {
      toast('没有编辑权限', 'error')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, rows, loading, kind])
  const guard = useCallback(async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true)
    try { await fn(); if (ok) toast(ok) }
    catch (e) { toast(errMsg(e), 'error') }
    finally { setBusy(false) }
  }, [])

  async function save() {
    const f = form
    setFormError('')
    if (!f.title.trim()) { setFormError('标题不能为空'); return }
    if (kind !== 'todos' && !f.content.trim()) { setFormError('内容不能为空'); return }
    if (f.sourceUrl.trim() && !/^https?:\/\//i.test(f.sourceUrl.trim())) {
      setFormError('来源链接需以 http:// 或 https:// 开头'); return
    }
    const payload: Record<string, unknown> = { title: f.title.trim() }
    if (isAdmin) payload.visibility = f.visibility
    if (kind === 'prompts') Object.assign(payload, { content: f.content, category: f.category.trim(), tags: f.tags.trim() })
    if (kind === 'skills') Object.assign(payload, {
      content: f.content, description: f.description.trim(),
      sourceUrl: f.sourceUrl.trim() || undefined, version: f.version.trim(), tags: f.tags.trim(),
      // 整包：SKILL.md 以内容框为准 + 文件管理区附带文件；新建也可直接带整包
      files: [
        { path: 'SKILL.md', content: f.content, binary: false },
        ...skillFiles.map((x) => ({ path: x.path, content: x.content, binary: x.binary, size: x.size, hash: x.hash })),
      ],
    })
    if (kind === 'notes') Object.assign(payload, {
      content: f.content, pinned: f.pinned,
      remindAt: f.remindAt ? new Date(f.remindAt).toISOString() : undefined,
    })
    if (kind === 'todos') Object.assign(payload, {
      description: f.description.trim(), done: f.done, priority: f.priority,
      dueAt: f.dueAt ? new Date(f.dueAt).toISOString() : null,
      // 没设截止时间提醒无从触发，一并清掉
      remindBeforeMin: f.dueAt && f.remindBeforeMin !== 'none' ? Number(f.remindBeforeMin) : null,
    })
    await guard(async () => {
      if (editing) await api.update(editing.id, payload)
      else await api.create(payload)
      setShowForm(false)
      await load()
      if (returnTo) { const to = returnTo; setReturnTo(''); navigate(to) }
    }, '已保存')
  }

  /* ---------- 删除 / 隐藏 / 快捷动作 ---------- */
  const [confirmState, setConfirmState] = useState<{
    title: string; body: string; label: string; run: () => Promise<void>
  } | null>(null)
  const askDelete = (r: Row) => {
    setReturnTo('') // 删除后留在列表，不回已删详情
    setConfirmState({
      title: `删除${meta.noun}？`, body: `「${r.title}」将被删除，此操作不可恢复。`, label: '删除',
      run: async () => { await api.remove(r.id); await load() },
    })
  }
  const askHide = (r: Row) => setConfirmState({
    title: '隐藏公共内容？',
    body: `「${r.title}」只会对你隐藏，其他人仍能看到，可在「已隐藏」中恢复。`, label: '隐藏',
    run: async () => { await api.setHidden(r.id, true); await load(); await loadHidden() },
  })
  async function runConfirm() {
    const c = confirmState
    if (!c) return
    await guard(async () => { await c.run(); setConfirmState(null); setShowForm(false) }, '已完成')
  }
  const toggleTodo = (r: Row) =>
    guard(async () => { await api.update(r.id, { done: !r.done }); await load() })
  const togglePin = (r: Row) =>
    guard(async () => { await api.update(r.id, { pinned: !r.pinned }); await load() })

  /* ---------- 已隐藏恢复（GET /hidden + GET /:id） ---------- */
  const [hiddenRows, setHiddenRows] = useState<Row[]>([])
  const [showHidden, setShowHidden] = useState(false)
  const loadHidden = useCallback(async () => {
    if (!isLoggedIn) { setHiddenRows([]); return }
    try {
      const { hidden } = await navApi.listHidden()
      const ids = hidden.filter((h) => h.targetType === meta.hiddenType).map((h) => h.targetId)
      const got = await Promise.all(ids.map((id) => api.get(id).catch(() => null)))
      setHiddenRows(got.filter(Boolean) as Row[])
    } catch { setHiddenRows([]) }
  }, [api, isLoggedIn, meta.hiddenType])
  useEffect(() => { void loadHidden() }, [loadHidden, user?.id])
  const unhide = (r: Row) => guard(async () => {
    await api.setHidden(r.id, false)
    await load(); await loadHidden()
  }, '已恢复显示')
  useEffect(() => {
    if (showHidden && !hiddenRows.length) setShowHidden(false)
  }, [showHidden, hiddenRows.length])

  /* ---------- Skill 导入 / 更新检查 ---------- */
  const [showSkillImport, setShowSkillImport] = useState(false)
  const [updateTarget, setUpdateTarget] = useState<Row | null>(null)
  const [updateMarks, setUpdateMarks] = useState<Record<number, 'update' | 'latest' | 'error'>>({})
  const [checkingAll, setCheckingAll] = useState('')
  async function checkAllUpdates() {
    const targets = rows.filter((r) => r.sourceUrl && manageable(r))
    if (!targets.length) { toast('没有带开源来源的 Skill 可检查'); return }
    let updates = 0; let failed = 0
    for (let i = 0; i < targets.length; i++) {
      setCheckingAll(`检查中 ${i + 1}/${targets.length}`)
      try {
        const r = await skillImportApi.checkUpdate(targets[i].id)
        setUpdateMarks((m) => ({ ...m, [targets[i].id]: r.status === 'update-available' ? 'update' : 'latest' }))
        if (r.status === 'update-available') updates++
      } catch {
        failed++
        setUpdateMarks((m) => ({ ...m, [targets[i].id]: 'error' }))
      }
      if (i + 1 < targets.length) await new Promise((res) => setTimeout(res, 300))
    }
    setCheckingAll('')
    toast(updates ? `${updates} 个 Skill 有更新${failed ? `，${failed} 个检查失败` : ''}` : `全部已是最新${failed ? `，${failed} 个检查失败` : ''}`)
  }

  const bodyOf = (r: Row) => (kind === 'todos'
    ? r.description || ''
    : kind === 'skills' ? r.description || r.content || '' : r.content || '')

  return (
    <main className="page">
      <div data-tour="content" className="flex flex-wrap items-start justify-between gap-3.5">
        <div>
          <h1 className="text-[26px] leading-tight font-bold tracking-[-0.01em]">{meta.title}</h1>
          <p className="mt-1.5 max-w-[640px] text-[13.5px] text-muted-foreground">{meta.desc}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <ViewToggle value={view} onChange={changeView} />
          {isLoggedIn && hiddenRows.length > 0 && (
            <Button variant="outline" onClick={() => setShowHidden(true)}>
              已隐藏 {hiddenRows.length}
            </Button>
          )}
          {kind === 'skills' && isLoggedIn && (
            <>
              <Button variant="outline" disabled={!!checkingAll} onClick={checkAllUpdates}>
                <RefreshCw />{checkingAll || '检查全部更新'}
              </Button>
              <Button variant="outline" onClick={() => setShowSkillImport(true)}>
                <Import />导入 Skill
              </Button>
            </>
          )}
          {isLoggedIn
            ? <Button onClick={openCreate}><Plus />新建{meta.noun}</Button>
            : <Button onClick={() => openLogin(`/${kind}`)}>登录后新建</Button>}
        </div>
      </div>

      <Label className="font-normal relative mt-5 block max-w-[520px]">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-[17px] -translate-y-1/2 text-faint" />
        <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder={`搜索${meta.title}…`} aria-label="搜索" className="h-11 rounded-md pl-10" />
      </Label>
      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="范围筛选">
          <Chip active={scope === 'all'} count={scopeCounts.all} onClick={() => setScope('all')}>全部</Chip>
          {isLoggedIn && (
            <Chip active={scope === 'mine'} count={scopeCounts.mine} onClick={() => setScope('mine')}>我的</Chip>
          )}
          <Chip active={scope === 'public'} count={scopeCounts.public} onClick={() => setScope('public')}>公共</Chip>
        </div>
        {(categoryCounts.length > 1 || category !== '全部') && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="分类筛选">
            <Chip active={category === '全部'} onClick={() => setCategory('全部')}>全部分类</Chip>
            {visibleCats.map(([c, n]) => (
              <Chip key={c} active={category === c} count={n} onClick={() => setCategory(c)}>{c}</Chip>
            ))}
            {catCollapsible && (
              <Button type="button" variant="outline" size="sm" aria-expanded={catExpanded}
                data-cat-toggle
                className="min-h-8 rounded-md bg-surface px-3.5 text-[13.5px] font-normal whitespace-nowrap text-muted-foreground hover:text-foreground"
                onClick={() => setCatExpanded((v) => !v)}>
                {catExpanded ? '收起分类' : `展开其余 ${hiddenCatCount} 个分类`}
                <ChevronDown aria-hidden className={cn('size-3.5 transition-transform', catExpanded && 'rotate-180')} />
              </Button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="mt-4 grid gap-3.5 md:grid-cols-2 lg:grid-cols-3" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="min-h-[150px] rounded-[var(--radius)] bg-surface" />
          ))}
        </div>
      ) : error ? (
        <div className="mt-3.5">
          <StateBox title="加载失败">
            <p className="text-[13.5px] text-muted-foreground">{error}</p>
            <Button className="mt-1.5" onClick={load}>重试</Button>
          </StateBox>
        </div>
      ) : !visible.length ? (
        <div className="mt-3.5">
          <StateBox title={rows.length ? '没有符合筛选的内容' : `还没有${meta.noun}`}>
            <p className="text-[13.5px] text-muted-foreground">
              {rows.length
                ? '换个关键词或清除筛选试试。'
                : isLoggedIn ? `新建第一个${meta.noun}吧。` : '公共内容暂无，登录后可创建自己的。'}
            </p>
            {rows.length > 0
              ? <Button variant="outline" className="mt-1.5"
                  onClick={() => { setQuery(''); setScope('all'); setCategory('全部') }}>清除筛选</Button>
              : isLoggedIn && (
                <Button className="mt-1.5" onClick={openCreate}><Plus />新建{meta.noun}</Button>
              )}
          </StateBox>
        </div>
      ) : (
        <div className={view === 'list' || kind === 'todos'
          ? 'mt-4 flex flex-col gap-2.5'
          : 'mt-4 grid gap-3.5 md:grid-cols-2 lg:grid-cols-3'}>
          {visible.map((r) => (
            <article key={r.id} data-view={view}
              title={kind === 'todos' ? '点击展开查看' : `点击查看${meta.noun}详情`}
              onClick={() => {
                if (kind === 'todos') setExpandedTodoId((cur) => (cur === r.id ? null : r.id))
                else navigate(`/${kind}/${r.id}`)
              }}
              className={cn('nav-card-surface group flex min-w-0 cursor-pointer flex-col gap-2 p-4 transition-colors hover:border-border-strong',
                kind !== 'todos' && view === 'card' && 'min-h-[172px]',
                view === 'list' && kind !== 'todos' && 'gap-2 p-3.5 sm:flex-row sm:items-center sm:gap-3')}>
              <div className="flex min-w-0 flex-1 flex-col gap-[7px]">
              <div className="flex items-start gap-2.5">
                {kind === 'todos' && (
                  <span className="-mt-1 -ml-1.5 grid size-8 shrink-0 place-items-center"
                    onClick={(e) => e.stopPropagation()}>
                    <Checkbox checked={!!r.done} disabled={!manageable(r) || busy}
                      aria-label={r.done ? '标为未完成' : '标为已完成'}
                      onCheckedChange={() => toggleTodo(r)} className="size-[21px]" />
                  </span>
                )}
                <h2 className={cn('min-w-0 flex-1 text-[15px] font-semibold [overflow-wrap:anywhere]',
                  kind === 'todos' && r.done && 'text-muted-foreground line-through')}>
                  {r.title}
                </h2>
                {kind === 'skills' && updateMarks[r.id] === 'update' && (
                  <Badge variant="outline" className="shrink-0 border-bad/50 text-bad">
                    <span aria-hidden className="size-1.5 rounded-full bg-bad" />有更新
                  </Badge>
                )}
                {kind === 'skills' && updateMarks[r.id] === 'error' && (
                  <Badge variant="outline" className="shrink-0">检查失败</Badge>
                )}
                <Badge variant="outline"
                  className={cn('shrink-0', r.visibility === 'public' &&
                    'border-foreground/40 bg-surface-2 text-foreground')}>
                  {r.visibility === 'public' ? '公共' : '我的'}
                </Badge>
                <span className="flex shrink-0 gap-1.5" onClick={(e) => e.stopPropagation()}>
                  {isLoggedIn && r.visibility === 'public' && (
                    <Hint label="只影响自己">
                      <Button variant="outline" size="sm" onClick={() => askHide(r)}>隐藏</Button>
                    </Hint>
                  )}
                  {manageable(r) && (
                    <Button variant="outline" size="sm" onClick={() => openEdit(r)}>编辑</Button>
                  )}
                  {manageable(r) && (
                    <Button variant="destructive" size="sm" onClick={() => askDelete(r)}>删除</Button>
                  )}
                </span>
              </div>
              {bodyOf(r) && !(kind === 'todos' && expandedTodoId === r.id) && (
                <p className={cn('text-[13.5px] whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]',
                  'line-clamp-2')}>
                  {bodyOf(r)}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                {categoriesOf(r).map((c) => (
                  <Badge key={c} variant="outline"
                    className={cn(kind === 'todos' && r.priority === 'high' && 'border-bad/50 text-bad')}>{c}</Badge>
                ))}
                {kind === 'skills' && r.version && <Badge variant="outline">v{r.version}</Badge>}
                {kind === 'notes' && r.remindAt && (
                  <Badge variant="outline">提醒 {fmtDateTimeShort(r.remindAt)}</Badge>
                )}
                {kind === 'todos' && r.dueAt && (
                  <Badge variant="outline">截止 {fmtDateTimeShort(r.dueAt)}</Badge>
                )}
                {kind === 'todos' && !r.done && r.dueAt && remindLabel(r.remindBeforeMin) && (
                  <Badge variant="outline">{remindLabel(r.remindBeforeMin)}</Badge>
                )}
                {kind === 'skills' && r.sourceUrl && (
                  <a href={r.sourceUrl} target="_blank" rel="noopener"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex min-h-8 items-center text-[13.5px] font-medium text-foreground underline-offset-4 hover:underline">
                    来源 ↗
                  </a>
                )}
                {kind === 'skills' && r.licenseUrl && (
                  <a href={r.licenseUrl} target="_blank" rel="noopener"
                    className="inline-flex min-h-8 items-center text-[13.5px] font-medium text-foreground underline-offset-4 hover:underline">
                    许可证 ↗
                  </a>
                )}
              </div>
              {kind === 'todos' && expandedTodoId === r.id && (
                <div className="mt-1 rounded-md border border-border bg-surface-2/50 px-3 py-2.5 text-[13.5px]"
                  onClick={(e) => e.stopPropagation()}>
                  <dl className="grid gap-1.5">
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="shrink-0 text-muted-foreground">状态</dt>
                      <dd className="font-medium">
                        {r.done ? '已完成'
                          : r.dueAt && new Date(r.dueAt).getTime() < Date.now() ? '已逾期' : '未完成'}
                      </dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="shrink-0 text-muted-foreground">优先级</dt>
                      <dd>{priorityLabel(r.priority)}</dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="shrink-0 text-muted-foreground">截止</dt>
                      <dd className={cn(!r.done && r.dueAt && new Date(r.dueAt).getTime() < Date.now() && 'font-medium text-destructive')}>
                        {r.dueAt ? fmtDateTime(r.dueAt) : '未设置'}
                      </dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="shrink-0 text-muted-foreground">备注</dt>
                      <dd className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                        {r.description?.trim() || '暂无备注'}
                      </dd>
                    </div>
                  </dl>
                  {manageable(r) && (
                    <Button variant="outline" size="sm" className="mt-2.5" disabled={busy}
                      onClick={() => toggleTodo(r)}>
                      {r.done ? '标为未完成' : '标为已完成'}
                    </Button>
                  )}
                </div>
              )}
              </div>
              <div onClick={(e) => e.stopPropagation()}
                className={cn('mt-auto flex flex-wrap items-center gap-2 pt-1',
                view === 'list' && 'mt-0 shrink-0 flex-nowrap pt-0 max-sm:flex-wrap')}>
                {kind === 'todos' ? (
                  <Button variant="outline" size="sm" aria-expanded={expandedTodoId === r.id}
                    onClick={() => setExpandedTodoId((cur) => (cur === r.id ? null : r.id))}>
                    <Eye />{expandedTodoId === r.id ? '收起' : '查看'}
                    <ChevronDown aria-hidden className={cn('size-3.5 transition-transform', expandedTodoId === r.id && 'rotate-180')} />
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => navigate(`/${kind}/${r.id}`)}>
                    <Eye />查看
                  </Button>
                )}
                {kind !== 'todos' && <span className="flex-1" />}
                {kind !== 'todos' && (
                  <CopyButton variant="outline" size="sm" label="复制"
                    text={r.content || r.description || r.title} okMsg="已复制"
                    fallbackTitle={`复制${meta.noun}「${r.title}」`} />
                )}
                {kind === 'notes' && manageable(r) && (
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => togglePin(r)}>
                    {r.pinned ? '取消置顶' : '置顶'}
                  </Button>
                )}
                {kind === 'skills' && r.sourceUrl && manageable(r) && (
                  <Button variant="outline" size="sm" onClick={() => setUpdateTarget(r)}>
                    <RefreshCw />检查更新
                  </Button>
                )}
                {kind === 'skills' && (
                  <>
                    <Button variant="outline" size="sm" asChild>
                      <a href={`${API_BASE}/skills/${r.id}/export.md`} download>
                        <Download />导出 .md
                      </a>
                    </Button>
                    <Button variant="outline" size="sm" asChild>
                      <a href={`${API_BASE}/skills/${r.id}/export.zip`} download>导出 zip</a>
                    </Button>
                  </>
                )}

              </div>
            </article>
          ))}
        </div>
      )}

      {showForm && (
        <OpsDialog title={`${editing ? '编辑' : '新建'}${meta.noun}`} onClose={closeForm}
          footer={(
            <>
              {editing && (
                <Button variant="destructive" disabled={busy} onClick={() => askDelete(editing)}>删除</Button>
              )}
              <span className="flex-1" />
              <Button variant="outline" disabled={busy} onClick={closeForm}>取消</Button>
              <Button disabled={busy} onClick={save}>{busy ? '保存中…' : '保存'}</Button>
            </>
          )}>
          <form noValidate className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); void save() }}>
            <Field label="标题 *">
              <Input value={form.title} maxLength={255} autoFocus placeholder={`${meta.noun}标题`}
                onChange={(e) => patch({ title: e.target.value })} />
            </Field>
            {kind === 'prompts' && (
              <>
                <FieldRow>
                  <Field label="分类">
                    <CategoryCombobox value={form.category} placeholder="选择或输入新分类"
                      options={rows.map((r) => r.category || '')}
                      onChange={(v) => patch({ category: v })} />
                  </Field>
                  <Field label="标签">
                    <TagsInput value={form.tags} placeholder="输入后回车添加"
                      suggestions={rows.map((r) => r.tags || '')}
                      onChange={(v) => patch({ tags: v })} />
                  </Field>
                </FieldRow>
                <Field label="提示词内容 *">
                  <Textarea rows={9} value={form.content} placeholder="粘贴提示词全文…"
                    className={textareaClass} onChange={(e) => patch({ content: e.target.value })} />
                </Field>
              </>
            )}
            {kind === 'skills' && (
              <>
                <Field label="描述">
                  <Textarea rows={2} maxLength={512} value={form.description} placeholder="一句话说明用途"
                    className={textareaClass} onChange={(e) => patch({ description: e.target.value })} />
                </Field>
                <FieldRow>
                  <Field label="来源链接">
                    <Input value={form.sourceUrl} inputMode="url" placeholder="https://…"
                      onChange={(e) => patch({ sourceUrl: e.target.value })} />
                  </Field>
                  <Field label="版本">
                    <Input value={form.version} maxLength={32} placeholder="如 1.0.0"
                      onChange={(e) => patch({ version: e.target.value })} />
                  </Field>
                </FieldRow>
                <Field label="标签">
                  <TagsInput value={form.tags} placeholder="输入后回车添加"
                    suggestions={rows.map((r) => r.tags || '')}
                    onChange={(v) => patch({ tags: v })} />
                </Field>
                <Field label="Skill 内容 *">
                  <Textarea rows={9} value={form.content} placeholder="SKILL.md 内容或说明…"
                    className={textareaClass} onChange={(e) => patch({ content: e.target.value })} />
                </Field>
                <SkillFileManager skillId={editing?.id ?? null} files={skillFiles}
                  onChange={setSkillFiles}
                  onSkillMd={(md) => patch({ content: md })} />
              </>
            )}
            {kind === 'notes' && (
              <>
                <Field label="内容 *">
                  <Textarea rows={8} value={form.content} placeholder="记点什么…"
                    className={textareaClass} onChange={(e) => patch({ content: e.target.value })} />
                </Field>
                <FieldRow>
                  <CheckRow checked={form.pinned} onChange={(v) => patch({ pinned: v })}>置顶</CheckRow>
                  <Field label="提醒时间">
                    <DateTimePicker value={form.remindAt} ariaLabel="提醒时间"
                      placeholder="选择提醒时间"
                      onChange={(v) => patch({ remindAt: v })} />
                  </Field>
                </FieldRow>
              </>
            )}
            {kind === 'todos' && (
              <>
                <Field label="描述">
                  <Textarea rows={3} maxLength={5000} value={form.description} placeholder="补充说明（可选）"
                    className={textareaClass} onChange={(e) => patch({ description: e.target.value })} />
                </Field>
                <FieldRow>
                  <Field label="优先级">
                    <AppSelect value={form.priority} ariaLabel="优先级"
                      onChange={(v) => patch({ priority: v as FormState['priority'] })}
                      options={[
                        { value: 'low', label: '低' },
                        { value: 'normal', label: '普通' },
                        { value: 'high', label: '高' },
                      ]} />
                  </Field>
                  <Field label="截止时间">
                    <DateTimePicker value={form.dueAt} ariaLabel="截止时间"
                      placeholder="选择截止时间"
                      onChange={(v) => patch({ dueAt: v })} />
                  </Field>
                </FieldRow>
                <Field label="到期提醒" hint={form.dueAt
                  ? '到时间经告警通道发送（个人中心配置），只发一次。'
                  : '先设截止时间才能提醒。'}>
                  <AppSelect value={form.remindBeforeMin} ariaLabel="到期提醒"
                    onChange={(v) => patch({ remindBeforeMin: v })}
                    options={REMIND_OPTIONS} />
                </Field>
                <CheckRow checked={form.done} onChange={(v) => patch({ done: v })}>已完成</CheckRow>
              </>
            )}
            {isAdmin ? (
              <Field label="可见性" hint="公共内容所有访客可见；私有仅自己可见。">
                <SegControl value={form.visibility} ariaLabel="可见性"
                  onChange={(v) => patch({ visibility: v })}
                  options={[
                    { value: 'private', label: '私有' },
                    { value: 'public', label: '公共' },
                  ]} />
              </Field>
            ) : (
              <p className="text-[13.5px] text-faint">保存后仅自己可见（私有）。</p>
            )}
            {formError && <Alert variant="destructive" className="border-bad/45 bg-bad/[0.08] px-3.5 py-2.5"><AlertDescription className="text-[13.5px]">{formError}</AlertDescription></Alert>}
          </form>
        </OpsDialog>
      )}

      {showHidden && (
        <OpsDialog title="已隐藏的公共内容" wide={false} onClose={() => setShowHidden(false)}
          footer={(
            <>
              <span className="flex-1" />
              <Button onClick={() => setShowHidden(false)}>关闭</Button>
            </>
          )}>
          <p className="mb-3.5 text-[13.5px] text-muted-foreground">
            这些只对你隐藏，恢复后重新出现在列表中。
          </p>
          <div className="flex flex-col gap-2">
            {hiddenRows.map((r) => (
              <div key={r.id}
                className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3.5 py-2.5">
                <span className="min-w-0 flex-1 truncate">{r.title}</span>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => unhide(r)}>
                  恢复显示
                </Button>
              </div>
            ))}
            {!hiddenRows.length && <p className="text-muted-foreground">没有已隐藏的内容。</p>}
          </div>
        </OpsDialog>
      )}

      {kind === 'skills' && showSkillImport && (
        <SkillImportDialog onClose={() => setShowSkillImport(false)} onDone={() => void load()} />
      )}
      {kind === 'skills' && updateTarget && (
        <SkillUpdateDialog skillId={updateTarget.id} title={updateTarget.title}
          onClose={() => setUpdateTarget(null)}
          onDone={() => {
            setUpdateMarks((m) => ({ ...m, [updateTarget.id]: 'latest' }))
            void load()
          }} />
      )}

      <ConfirmDialog
        open={!!confirmState}
        title={confirmState?.title || ''}
        body={confirmState?.body || ''}
        label={busy ? '处理中…' : confirmState?.label || ''}
        danger busy={busy}
        onClose={() => setConfirmState(null)}
        onConfirm={runConfirm}
      />
    </main>
  )
}
