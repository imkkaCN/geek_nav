'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { openLogin } from '@/stores/login'
import { Check, EyeOff, FolderPlus, Link2, Pin } from 'lucide-react'
import {
  DragDropProvider, KeyboardSensor, PointerSensor,
  type DragEndEvent, type DragMoveEvent, type DragStartEvent,
} from '@dnd-kit/react'
import { AutoScroller, PointerActivationConstraints, type Sensors } from '@dnd-kit/dom'
import { useNavStore } from '@/stores/nav'
import { isTourGuestDemo, useTourDemo, useTourStore } from '@/stores/tour'
import { mockGroups } from '@/api/mock'
import { useSettingsStore } from '@/stores/settings'
import { useAuthStore, useIsLoggedIn } from '@/stores/auth'
import * as navApi from '@/api/nav'
import * as personalApi from '@/api/personal'
import { API_BASE } from '@/api/client'
import type { NavGroup, NavItem } from '@/api/types'
import { canManage, errMsg } from '@/utils/permissions'
import { collectFolderLinks, countFolderLinks, countSubFolders, findFolder, flattenFolders } from '@/utils/folder-tree'
import { toast } from '@/components/common/toast'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/common/hint'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle,
} from '@/components/ui/dialog'
import { Dock, DockCard, DockDivider } from '@/components/feature/dock'
import SearchBox from '@/components/nav/SearchBox'
import GroupSection, { countGroupTags } from '@/components/nav/GroupSection'
import FolderListView, { type ListMove } from '@/components/nav/FolderListView'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import SkeletonGrid from '@/components/nav/SkeletonGrid'
import NavEditModal, { type NavEditPayload } from '@/components/nav/NavEditModal'
import SortableWrap from '@/components/nav/SortableWrap'
import NavContextMenu, { NavMenuContext, type MovePos, type NavMenuActions } from '@/components/nav/NavContextMenu'
import WeatherIcon, { weatherKind } from '@/components/nav/WeatherIcon'
import { LOCALES, useLocale, useT } from '@/lib/i18n'
import { cacheWeatherLocation, resolveWeatherLocation } from '@/lib/weather-location'

interface EditState {
  kind: 'group' | 'item' | 'folder'
  item?: NavItem | null; group?: NavGroup | null; targetGroup?: NavGroup | null
  /** 新建链接后直接放入该文件夹（右键「在此文件夹添加链接」） */
  folderId?: number
  /** 新建子文件夹的父文件夹（文件夹视图「新建子文件夹」预选） */
  parentFolderId?: number | null
}
interface ConfirmState { title: string; body: string; actionLabel: string; run: () => Promise<void> }

const numericId = (item: NavItem) => Number(item.id.replace(/^folder-/, ''))

export default function HomePage() {
  const nav = useNavStore()
  const tourDemo = useTourDemo()
  const user = useAuthStore((s) => s.user)
  const isLoggedIn = useIsLoggedIn()
  const settings = useSettingsStore()
  const navigate = useNavigate()
  const t = useT()
  const locale = useLocale()
  const [now, setNow] = useState(new Date())
  // v2：天气加载中/不可用都不显示，不再暴露「暂不可用」
  const [weather, setWeather] = useState<{ text: string; code: number | null }>(
    { text: '', code: null })
  const [editState, setEditState] = useState<EditState | null>(null)
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null)
  const [busy, setBusy] = useState(false)
  const [dropTargetId, setDropTargetId] = useState('')

  // v2 Hero 一行：问候+昵称作标题，副标题降为同行小字；开关逻辑不变、分别可隐藏
  const heroText = useMemo(() => {
    const h = now.getHours()
    const g = t(h < 6 ? 'greetingLate' : h < 9 ? 'greetingMorning' : h < 12 ? 'greetingForenoon' : h < 14 ? 'greetingNoon' : h < 18 ? 'greetingAfternoon' : 'greetingEvening')
    const name = (user?.nickname || user?.username || '').trim()
    const greet = settings.homeHero.greeting
      ? (name ? `${g}${locale === 'zh' ? '，' : ', '}${name}` : g) : ''
    const subtitle = settings.homeHero.subtitle ? (settings.heroSubtitle || t('heroSub')) : ''
    return { greet, subtitle }
  }, [now, t, locale, settings.heroSubtitle, settings.homeHero, user])
  const [hitokoto, setHitokoto] = useState<{ text: string; from: string } | null>(null)
  useEffect(() => {
    if (!settings.hitokotoEnabled || !settings.homeHero.hitokoto) { setHitokoto(null); return }
    let alive = true
    void (async () => {
      try {
        const r = await fetch(`${API_BASE}/hitokoto`)
        if (!r.ok) return
        const j = await r.json() as { enabled: boolean; text: string; from: string }
        if (alive && j.enabled && j.text) setHitokoto({ text: j.text, from: j.from || '' })
      } catch { /* 一言拉取失败不阻塞主页 */ }
    })()
    return () => { alive = false }
  }, [settings.hitokotoEnabled, settings.hitokotoApi, settings.homeHero.hitokoto])
  const intl = LOCALES.find((l) => l.v === locale)?.intl ?? 'zh-CN'
  const clockText = now.toLocaleTimeString(intl, { hour: '2-digit', minute: '2-digit', hour12: false })
  const dateText = locale === 'zh' ? `${now.getMonth() + 1}月${now.getDate()}日周${'日一二三四五六'[now.getDay()]}`
    : now.toLocaleDateString(intl, { month: 'short', day: 'numeric', weekday: 'short' })

  /* ---------- 置顶/最近/最常（登录后） ---------- */
  const [pins, setPins] = useState<personalApi.PinRow[]>([])
  const [recent, setRecent] = useState<personalApi.RecentRow[]>([])
  const [clicks, setClicks] = useState<personalApi.ClickRow[]>([])
  const pinnedIds = useMemo(() => new Set(pins.map((p) => String(p.itemId))), [pins])
  const itemById = useMemo(() => {
    const m = new Map<string, NavItem>()
    for (const g of nav.groups) for (const item of g.items) {
      if (item.type === 'folder') for (const c of collectFolderLinks(item)) m.set(c.id, c)
      else m.set(item.id, item)
    }
    return m
  }, [nav.groups])
  const resolveRows = useCallback(<T extends { itemId: number }>(rows: T[]) =>
    rows.map((r) => itemById.get(String(r.itemId))).filter((x): x is NavItem => !!x), [itemById])
  const pinnedItems = useMemo(() => resolveRows(pins), [pins, resolveRows])
  const recentItems = useMemo(() => resolveRows(recent).slice(0, 8), [recent, resolveRows])
  const frequentItems = useMemo(() => resolveRows(clicks).slice(0, 8), [clicks, resolveRows])

  const loadPersonal = useCallback(async () => {
    if (!useAuthStore.getState().user) { setPins([]); setRecent([]); setClicks([]); return }
    try {
      const [p, r, c] = await Promise.all([
        personalApi.fetchPins(), personalApi.fetchRecent(), personalApi.fetchClicks()])
      setPins(p); setRecent(r); setClicks(c)
    } catch { /* 个人数据加载失败不阻塞主页 */ }
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 20000)
    void (async () => {
      // 定位链：浏览器定位 > 本地缓存(24h) > 后端 IP 兜底(结果回填缓存) > 保存城市/北京
      // 不再挂载时抢跑 prefs 同步取默认「北京」，城市不再乱飘
      type W = { city: string; text: string; temp: number; min: number; max: number; code?: number; lat?: number; lon?: number }
      const get = async (qs: string): Promise<W> => {
        const r = await fetch(`${API_BASE}/weather?${qs}`)
        if (!r.ok) throw new Error(String(r.status))
        return r.json() as Promise<W>
      }
      try {
        const loc = await resolveWeatherLocation()
        let w: W
        if (loc) {
          w = await get(`lat=${loc.lat}&lon=${loc.lon}&place=${encodeURIComponent(loc.place)}`)
          // 后端反查出的城市回填缓存，下次直接带地名、不再显示「当前位置」
          if (!loc.place && w.city && w.city !== '当前位置')
            cacheWeatherLocation({ ...loc, place: w.city })
        } else {
          try {
            w = await get('ip=1')
            if (Number.isFinite(w.lat) && Number.isFinite(w.lon))
              cacheWeatherLocation({ lat: w.lat!, lon: w.lon!, place: w.city, source: 'ip' })
          } catch {
            w = await get(`city=${encodeURIComponent(useSettingsStore.getState().weatherCity || '北京')}`)
          }
        }
        setWeather({ text: `${w.city} ${w.text} ${w.temp}°C（${w.min}~${w.max}°C）`, code: w.code ?? null })
      } catch { setWeather({ text: '', code: null }) }
    })()
    void useNavStore.getState().load().then(() => {
      void useNavStore.getState().refreshStatus(useSettingsStore.getState().linkMode)
    })
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => { void loadPersonal() }, [user?.id, loadPersonal])
  const demoSeeded = useRef(false)
  useEffect(() => {
    if (!tourDemo) {
      if (demoSeeded.current) {
        demoSeeded.current = false
        useTourStore.getState().setDemoActive(false)
        void useNavStore.getState().load(true) // 退出演示恢复真实数据
      }
      return
    }
    // 访客不等 nav 加载完：分组为空就立即预置演示；真实公共分组
    // 后到会覆盖演示（见下），演示只是垫底不盖真实内容
    if (isTourGuestDemo() && !nav.groups.length && !demoSeeded.current) {
      demoSeeded.current = true
      useNavStore.setState({ groups: mockGroups, error: '', loaded: true, loading: false })
      useTourStore.getState().setDemoActive(true)
      return
    }
    if (demoSeeded.current && nav.groups.length && nav.groups !== mockGroups) {
      demoSeeded.current = false
      useTourStore.getState().setDemoActive(false)
      return
    }
    if (!nav.loading && (nav.error || !nav.groups.length) && !demoSeeded.current) {
      demoSeeded.current = true
      useNavStore.setState({ groups: mockGroups, error: '', loaded: true })
      useTourStore.getState().setDemoActive(true)
    }
  }, [tourDemo, nav.loading, nav.error, nav.groups])
  /* ---------- 已隐藏公共导航（恢复入口） ---------- */
  type HiddenNavRow = { id: number; targetType: string; targetId: number; name?: string | null }
  const [hiddenNav, setHiddenNav] = useState<HiddenNavRow[]>([])
  const [showHiddenNav, setShowHiddenNav] = useState(false)
  const loadHiddenNav = useCallback(async () => {
    if (!useAuthStore.getState().user) { setHiddenNav([]); return }
    try {
      const { hidden } = await navApi.listHidden()
      setHiddenNav(hidden.filter((h) => ['group', 'item', 'folder'].includes(h.targetType)))
    } catch { setHiddenNav([]) }
  }, [])
  useEffect(() => { void loadHiddenNav() }, [user?.id, loadHiddenNav])
  const unhideNav = (row: HiddenNavRow) => guard(async () => {
    const kind = row.targetType === 'group' ? 'groups' : row.targetType === 'folder' ? 'folders' : 'items'
    await nav.setHidden(kind, row.targetId, false)
    await loadHiddenNav()
  }, '已恢复显示')
  /* 登录/登出后分组可见性变了（访客只有公共、登录含私有），必须强制重拉，
     否则刚登录成功要手动刷新才展示我的标签。首帧（含缓存登录态）不重复拉。 */
  const prevUserId = useRef(user?.id ?? null)
  useEffect(() => {
    const id = user?.id ?? null
    if (prevUserId.current === id) return
    prevUserId.current = id
    void useNavStore.getState().load(true).then(() => {
      void useNavStore.getState().refreshStatus(useSettingsStore.getState().linkMode)
    })
  }, [user?.id])
  useEffect(() => {
    if (nav.loaded) void nav.refreshStatus(settings.linkMode)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.linkMode])

  async function togglePin(item: NavItem) {
    const id = Number(item.id)
    try {
      const next = pinnedIds.has(item.id)
        ? await personalApi.removePin(id) : await personalApi.addPin(id)
      setPins(next)
      toast(next.some((p) => String(p.itemId) === item.id) ? '已置顶' : '已取消置顶')
    } catch (e) { toast(errMsg(e, '置顶操作失败'), 'error') }
  }
  const itemHref = (item: NavItem) =>
    settings.linkMode === 'lan' ? item.lanUrl || item.url : item.url || item.lanUrl || ''

  const manageableGroups = useMemo(
    () => nav.groups.filter((g) => canManage(g, user)), [nav.groups, user])
  // 搜索只在 SearchBox 弹框出结果，内容区不联动过滤
  const displayGroups = nav.groups
  const findGroupIn = (groups: NavGroup[], id: string) => groups.find((g) => g.id === id)
  function findItemIn(groups: NavGroup[], id: string) {
    for (const group of groups) {
      const index = group.items.findIndex((i) => i.id === id)
      if (index >= 0) return { group, item: group.items[index], index }
    }
    return null
  }

  /* ---------- 编辑弹窗 / 确认 ---------- */
  async function guard(fn: () => Promise<void>, okText?: string) {
    setBusy(true)
    try { await fn(); if (okText) toast(okText) }
    catch (e) { toast(errMsg(e), 'error'); await nav.load(true).catch(() => undefined) }
    finally { setBusy(false) }
  }
  async function onSave(p: NavEditPayload) {
    const st = editState
    if (!st) return
    await guard(async () => {
      if (st.kind === 'group') {
        if (st.group) await nav.updateGroup(Number(st.group.id), { name: p.title, icon: p.icon, visibility: p.visibility })
        else await nav.createGroup({ name: p.title, icon: p.icon, visibility: p.visibility ?? 'private' })
      } else if (st.kind === 'folder') {
        if (st.item) await nav.updateFolder(numericId(st.item), { name: p.title, description: p.description, icon: p.icon, visibility: p.visibility, parentId: p.parentId })
        else await nav.createFolder({ groupId: p.groupId!, parentId: p.parentId ?? st.parentFolderId ?? null, name: p.title, description: p.description, icon: p.icon, visibility: p.visibility })
      } else if (st.item) {
        // 保存前先记当前所在文件夹，改选后移入/移出
        const currentFolder = flattenFolders(useNavStore.getState().groups)
          .find(({ folder }) => folder.children.some((c) => c.id === st.item!.id))?.folder
        await nav.updateItem(numericId(st.item), {
          title: p.title, url: p.url, lanUrl: p.lanUrl ?? '', description: p.description, iconUrl: p.icon,
          groupId: p.groupId, visibility: p.visibility,
        })
        if (p.folderId) {
          await nav.mutate(() => navApi.addItemToFolder(p.folderId!, numericId(st.item!)))
        } else if (currentFolder) {
          await nav.mutate(() => navApi.removeItemFromFolder(numericId(currentFolder), numericId(st.item!)))
        }
      } else {
        const created = await nav.createItem({
          groupId: p.groupId!, title: p.title, url: p.url!, lanUrl: p.lanUrl || undefined,
          description: p.description, iconUrl: p.icon, visibility: p.visibility,
        }) as { id: number }
        const targetFolderId = p.folderId ?? st.folderId
        if (targetFolderId && created?.id)
          await nav.mutate(() => navApi.addItemToFolder(targetFolderId, created.id))
      }
      setEditState(null)
    }, '已保存')
  }
  function askRemoveItem(item: NavItem) {
    const isFolder = item.type === 'folder'
    setConfirmState({
      title: isFolder ? '解散文件夹？' : '删除链接？',
      body: isFolder
        ? `「${item.title}」将被解散，里面的 ${countFolderLinks(item)} 个链接会保留在分组中${countSubFolders(item) ? `，${countSubFolders(item)} 个子文件夹会提升到上一层` : ''}。`
        : `「${item.title}」将被删除，此操作不可恢复。`,
      actionLabel: isFolder ? '解散' : '删除',
      run: async () => {
        if (isFolder) await nav.deleteFolder(numericId(item))
        else await nav.deleteItem(numericId(item))
      },
    })
  }
  function askHide(kind: 'groups' | 'items' | 'folders', id: number, name: string) {
    setConfirmState({
      title: '隐藏公共内容？',
      body: `「${name}」只会对你隐藏，其他人仍能看到。可在主页「已隐藏」中恢复。`,
      actionLabel: '隐藏',
      run: async () => { await nav.setHidden(kind, id, true); await loadHiddenNav() },
    })
  }
  function askRemoveGroup(group: NavGroup) {
    setConfirmState({
      title: '删除分组？',
      body: `「${group.name}」及其 ${countGroupTags(group)} 个标签将被删除，此操作不可恢复。`,
      actionLabel: '删除分组',
      run: async () => { await nav.deleteGroup(Number(group.id)) },
    })
  }
  async function runConfirm() {
    const c = confirmState
    if (!c) return
    await guard(async () => { await c.run(); setConfirmState(null); setEditState(null) }, '已完成')
  }
  function onModalRemove() {
    const st = editState
    if (!st) return
    if (st.kind === 'group' && st.group) askRemoveGroup(st.group)
    else if (st.item) askRemoveItem(st.item)
  }
  async function ejectChild(folder: NavItem, child: NavItem) {
    await guard(async () => {
      await nav.mutate(() => navApi.removeItemFromFolder(numericId(folder), numericId(child)))
    }, `已把「${child.title}」移出文件夹`)
  }
  async function reorderChildren(folder: NavItem, orderedIds: string[]) {
    await guard(async () => {
      await nav.mutate(() => navApi.reorderFolderItems(
        numericId(folder), orderedIds.map((id, i) => ({ id: Number(id), sort: i * 10 }))))
      void nav.refreshStatus(settings.linkMode)
    }, '文件夹内顺序已保存')
  }
  function enterEdit() {
    if (!isLoggedIn) { toast('登录后可编辑导航', 'error'); openLogin('/'); return }
    nav.setEditMode(true)
  }

  /* ---------- PC 右键菜单动作（复用拖拽的持久化逻辑） ---------- */
  const reorderInPlace = <T,>(arr: T[], from: number, pos: MovePos): T[] | null => {
    const to = pos === 'prev' ? from - 1 : pos === 'next' ? from + 1
      : pos === 'first' ? 0 : arr.length - 1
    if (to < 0 || to >= arr.length || to === from) return null
    const next = [...arr]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    return next
  }
  function menuMoveCard(item: NavItem, pos: MovePos) {
    const groups = useNavStore.getState().groups.map((g) => ({ ...g, items: [...g.items] }))
    const found = findItemIn(groups, item.id)
    if (!found) return
    const next = reorderInPlace(found.group.items, found.index, pos)
    if (!next) { toast('已经到边了'); return }
    found.group.items = next
    nav.setGroups(groups)
    void guard(async () => { await persistOrder(found.group.id, found.group.id, item) }, '顺序已保存')
  }
  function menuMoveChild(folder: NavItem, child: NavItem, pos: MovePos) {
    const groups = structuredClone(useNavStore.getState().groups)
    const found = findFolder(groups, folder.id)
    if (!found) return
    const from = found.folder.children.findIndex((c) => c.id === child.id)
    const next = from >= 0 ? reorderInPlace(found.folder.children, from, pos) : null
    if (!next) { toast('已经到边了'); return }
    found.folder.children = next
    nav.setGroups(groups)
    void reorderChildren(found.folder, next.map((c) => c.id))
  }
  function menuMoveGroup(group: NavGroup, dir: -1 | 1) {
    const groups = [...useNavStore.getState().groups]
    const from = groups.findIndex((g) => g.id === group.id)
    const next = from >= 0 ? reorderInPlace(groups, from, dir < 0 ? 'prev' : 'next') : null
    if (!next) { toast('已经到边了'); return }
    nav.setGroups(next)
    void persistGroupOrder()
  }
  function menuMoveToGroup(item: NavItem, target: NavGroup) {
    const groups = useNavStore.getState().groups.map((g) => ({ ...g, items: [...g.items] }))
    const found = findItemIn(groups, item.id)
    const dest = findGroupIn(groups, target.id)
    if (!found || !dest) return
    const [raw] = found.group.items.splice(found.index, 1)
    dest.items.push({ ...raw, groupId: dest.id })
    nav.setGroups(groups)
    void guard(async () => { await persistOrder(found.group.id, dest.id, item) }, `已移到「${target.name}」`)
  }

  /* ---------- 文件夹视图拖拽/移动菜单 ---------- */
  function listMove(move: ListMove) {
    const groups = useNavStore.getState().groups
    // 定位源：顶层卡片 / 文件夹内链接 / 子文件夹
    type Ctx = { item: NavItem; group: NavGroup; parent: NavItem | null; container: NavItem[] }
    const locate = (id: string): Ctx | null => {
      const top = findItemIn(groups, id)
      if (top) return { item: top.item, group: top.group, parent: null, container: top.group.items }
      for (const { folder, group } of flattenFolders(groups)) {
        const child = folder.children.find((c) => c.id === id)
        if (child) return { item: child, group, parent: folder, container: folder.children }
        const sub = folder.folders.find((f) => f.id === id)
        if (sub) return { item: sub, group, parent: folder, container: folder.folders }
      }
      return null
    }
    const src = locate(move.sourceId)
    if (!src || !canManage(src.item, user)) return
    const isDescendant = (folder: NavItem, id: string): boolean =>
      folder.id === id || folder.folders.some((f) => isDescendant(f, id))

    void guard(async () => {
      // 拖入文件夹
      if (move.position === 'into' && move.targetKind === 'folder') {
        const tgt = locate(move.targetId)
        if (!tgt || tgt.item.type !== 'folder') throw new Error('目标文件夹不存在')
        if (move.sourceKind === 'folder') {
          if (isDescendant(src.item, tgt.item.id)) throw new Error('不能把文件夹拖进自己或子文件夹')
          if (src.group.id !== tgt.group.id) throw new Error('文件夹暂不支持跨分组拖动，请在原分组内移动')
          await navApi.updateFolder(numericId(src.item), { parentId: numericId(tgt.item) })
          await nav.load(true)
          toast(`已把「${src.item.title}」移入「${tgt.item.title}」`)
        } else {
          await dropInto(src.item.id, tgt.item.id, src.item, tgt.item, tgt.group)
        }
        return
      }
      // 移到分组顶层
      if (move.position === 'into' && move.targetKind === 'group') {
        const dest = findGroupIn(groups, move.targetId)
        if (!dest) throw new Error('目标分组不存在')
        if (move.sourceKind === 'folder' && src.parent) {
          if (src.group.id !== dest.id) throw new Error('文件夹暂不支持跨分组拖动')
          await navApi.updateFolder(numericId(src.item), { parentId: null })
          await nav.load(true)
          toast(`已把「${src.item.title}」移到顶层`)
          return
        }
        if (move.sourceKind === 'link' && src.parent) {
          await navApi.removeItemFromFolder(numericId(src.parent), numericId(src.item))
          if (src.group.id !== dest.id)
            await navApi.updateItem(numericId(src.item), { groupId: Number(dest.id) })
          await nav.load(true)
          toast(`已把「${src.item.title}」移到「${dest.name}」顶层`)
          return
        }
        if (src.group.id === dest.id) { toast('已经在这个分组顶层了'); return }
        menuMoveToGroup(src.item, dest)
        return
      }
      // 排序：拖到某行前/后
      const tgt = locate(move.targetId)
      if (!tgt) throw new Error('目标已不存在')
      const insertIndex = (arr: NavItem[]) => {
        const i = arr.findIndex((x) => x.id === move.targetId)
        return move.position === 'after' ? i + 1 : i
      }
      // 同容器内排序
      if (src.container === tgt.container) {
        const from = src.container.findIndex((x) => x.id === move.sourceId)
        const next = [...src.container]
        const [moved] = next.splice(from, 1)
        let dest = insertIndex(next)
        if (dest < 0) dest = next.length
        next.splice(dest, 0, moved)
        if (next.map((x) => x.id).join() === src.container.map((x) => x.id).join()) return
        if (!src.parent) {
          const cloned = groups.map((g) => g.id === src.group.id ? { ...g, items: next } : g)
          nav.setGroups(cloned)
          await persistOrder(src.group.id, src.group.id, src.item)
        } else if (move.sourceKind === 'link') {
          await reorderChildren(src.parent, next.map((c) => c.id))
        } else {
          await navApi.reorderFolders(next.map((f, i) => ({ id: numericId(f), sort: i * 10 })))
          await nav.load(true)
          toast('顺序已保存')
        }
        return
      }
      // 跨容器：链接进/出/换文件夹（按目标行位置插入）
      if (move.sourceKind === 'link') {
        if (tgt.parent) {
          // 目标在文件夹内：进该文件夹并排到目标位置
          if (src.group.id !== tgt.group.id)
            await navApi.updateItem(numericId(src.item), { groupId: Number(tgt.group.id) })
          await navApi.addItemToFolder(numericId(tgt.parent), numericId(src.item))
          const order = tgt.parent.children.filter((c) => c.id !== src.item.id).map((c) => c.id)
          order.splice(Math.max(0, insertIndex(tgt.parent.children.filter((c) => c.id !== src.item.id))), 0, src.item.id)
          await navApi.reorderFolderItems(numericId(tgt.parent),
            order.map((id, i) => ({ id: Number(id), sort: i * 10 })))
          await nav.load(true)
          toast(`已把「${src.item.title}」移入「${tgt.parent.title}」`)
          return
        }
        // 目标在顶层：出文件夹/跨分组并插入
        if (src.parent) await navApi.removeItemFromFolder(numericId(src.parent), numericId(src.item))
        const cloned = groups.map((g) => ({ ...g, items: [...g.items] }))
        const destGroup = cloned.find((g) => g.id === tgt.group.id)!
        const fromGroup = cloned.find((g) => g.id === src.group.id)!
        const gi = fromGroup.items.findIndex((i) => i.id === src.item.id)
        if (gi >= 0) fromGroup.items.splice(gi, 1)
        destGroup.items.splice(Math.max(0, insertIndex(destGroup.items)), 0,
          { ...src.item, groupId: destGroup.id })
        nav.setGroups(cloned)
        await persistOrder(src.group.id, tgt.group.id, src.item)
        toast('顺序已保存')
        return
      }
      // 文件夹跨容器排序：挂到目标父级下并排序
      if (src.group.id !== tgt.group.id) throw new Error('文件夹暂不支持跨分组拖动')
      if (tgt.parent && isDescendant(src.item, tgt.parent.id))
        throw new Error('不能把文件夹拖进自己或子文件夹')
      await navApi.updateFolder(numericId(src.item),
        { parentId: tgt.parent ? numericId(tgt.parent) : null })
      await nav.load(true)
      toast(`已移动「${src.item.title}」`)
    })
  }
  async function menuCopyLink(item: NavItem) {
    const href = itemHref(item)
    try {
      await navigator.clipboard.writeText(href)
      toast('链接已复制')
    } catch {
      const ta = document.createElement('textarea')
      ta.value = href; ta.style.position = 'fixed'; ta.style.opacity = '0'
      document.body.appendChild(ta); ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      toast(ok ? '链接已复制' : '复制失败，请手动复制', ok ? undefined : 'error')
    }
  }
  const navMenuActions: NavMenuActions = {
    user, groups: nav.groups, pinnedIds, editMode: nav.editMode,
    openItem: (item) => window.open(itemHref(item), '_blank', 'noopener'),
    copyLink: (item) => void menuCopyLink(item),
    togglePin: (item) => void togglePin(item),
    editItem: (item) => setEditState({ kind: item.type === 'folder' ? 'folder' : 'item', item }),
    editGroup: (group) => setEditState({ kind: 'group', group }),
    addItem: (group) => setEditState({ kind: 'item', targetGroup: group }),
    addItemToFolder: (folder, group) =>
      setEditState({ kind: 'item', targetGroup: group, folderId: numericId(folder) }),
    addFolder: (group) => setEditState({ kind: 'folder', targetGroup: group }),
    addSubfolder: (folder, group) =>
      setEditState({ kind: 'folder', targetGroup: group, parentFolderId: numericId(folder) }),
    moveFolderTo: (folder, parent) => void guard(async () => {
      await nav.updateFolder(numericId(folder), { parentId: parent ? numericId(parent) : null })
    }, parent ? `已移到「${parent.title}」下` : '已移到分组根层'),
    addGroup: () => setEditState({ kind: 'group' }),
    removeItem: askRemoveItem,
    folderToGroup: (item: NavItem) => setConfirmState({
      title: '文件夹转为分组？',
      body: `「${item.title}」将升为分组，子文件夹和书签跟随过去。导入时分类层级错了可以用这个救。`,
      actionLabel: '转为分组',
      run: async () => { await nav.mutate(() => navApi.folderToGroup(numericId(item))) },
    }),
    hideItem: (item) => askHide(item.type === 'folder' ? 'folders' : 'items', numericId(item), item.title),
    removeGroup: askRemoveGroup,
    hideGroup: (group) => askHide('groups', Number(group.id), group.name),
    ejectChild: (folder, child) => void ejectChild(folder, child),
    moveCard: menuMoveCard,
    moveChild: menuMoveChild,
    moveGroup: menuMoveGroup,
    moveToGroup: menuMoveToGroup,
    moveIntoFolder: (item, folder) => void guard(async () => { await dropInto(item.id, folder.id) }),
    createFolderWith: (item) => void guard(async () => {
      const created = await navApi.createFolder({
        groupId: Number(item.groupId), name: '新建文件夹', visibility: item.visibility,
      })
      await navApi.addItemToFolder(created.id, numericId(item))
      await nav.load(true)
      const folder = useNavStore.getState().groups
        .flatMap((g) => g.items).find((i) => i.id === `folder-${created.id}`)
      if (folder) setEditState({ kind: 'folder', item: folder })
    }, '已创建文件夹，可改名'),
    enterEdit,
    exitEdit: () => nav.setEditMode(false),
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && useNavStore.getState().editMode && !editState && !confirmState)
        useNavStore.getState().setEditMode(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editState, confirmState])

  /* ---------- 拖拽：@dnd-kit/react useSortable 手动排序（直译 Vue 版） ----------
   * 长按 480ms 进编辑（滑动取消）；编辑中卡片/分组/文件夹子项走 dnd-kit 排序让位；
   * 停留建文件夹：dragMove 判定指针在目标卡中心区冻结排序，静止停留 650ms into，
   * 松手入夹/建夹。数据移动用 structuredClone 不可变更新（数据量小）。
   */
  const drag = useRef({
    suppressClickUntil: 0,
    dwellTimer: 0,
    dwellTargetId: '',
    intoTargetId: '',
    dwellPos: null as { x: number; y: number } | null,
    lastMovePos: null as { x: number; y: number } | null,
    lastMoveAt: 0,
    lastDir: 0,
    pendingKey: '',
    pendingSince: 0,
    pendingTimer: 0,
    snapshot: null as NavGroup[] | null,
    kind: '',
    sourceId: '',
    /* 自动滚动性能：dragMove 合并到 rAF（触摸 60-120Hz 事件只处理最新一帧），
     * 页面滚动时节流重判让位（手指停在边缘、内容滚过手指也要让位） */
    moveRaf: 0,
    movePos: null as { x: number; y: number } | null,
    lastPointer: null as { x: number; y: number } | null,
    lastScrollAt: 0,
    scrollTimer: 0,
    pressTimer: 0,
    pressStart: null as { x: number; y: number } | null,
  })

  const cleanupPress = useCallback(() => {
    const d = drag.current
    window.clearTimeout(d.pressTimer); d.pressStart = null
    window.removeEventListener('pointermove', onPressMove)
    window.removeEventListener('pointerup', cleanupPress)
    window.removeEventListener('pointercancel', cleanupPress)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const onPressMove = useCallback((e: PointerEvent) => {
    const d = drag.current
    if (d.pressStart && Math.hypot(e.clientX - d.pressStart.x, e.clientY - d.pressStart.y) > 10)
      cleanupPress()
  }, [cleanupPress])
  useEffect(() => cleanupPress, [cleanupPress])

  function onPointerDown(e: React.PointerEvent) {
    if (nav.editMode || (e.button !== undefined && e.button !== 0)) return
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-card-id]')
    if (!el) return
    const d = drag.current
    d.pressStart = { x: e.clientX, y: e.clientY }
    window.clearTimeout(d.pressTimer)
    d.pressTimer = window.setTimeout(() => {
      if (!d.pressStart) return
      if (!useAuthStore.getState().user) { toast('登录后可长按编辑导航', 'error'); return }
      useNavStore.getState().setEditMode(true)
      d.suppressClickUntil = Date.now() + 600
      navigator.vibrate?.(15)
    }, 480)
    window.addEventListener('pointermove', onPressMove)
    window.addEventListener('pointerup', cleanupPress)
    window.addEventListener('pointercancel', cleanupPress)
  }

  function eligibleInto(dragged: NavItem, target: NavItem): boolean {
    if (dragged.id === target.id || dragged.type !== 'link') return false
    if (!canManage(dragged, user) || !canManage(target, user)) return false
    return target.type === 'folder' || target.type === 'link'
  }
  function clearDwell() {
    const d = drag.current
    window.clearTimeout(d.dwellTimer)
    d.dwellTargetId = ''; d.intoTargetId = ''; d.dwellPos = null
    setDropTargetId('')
  }

  /* 自动滚动降速+缩小触发区（默认 acceleration 25、上下各 20% 视口，
   * 滚太快又步进感强）；只滚纵向。引用固定，避免每次渲染重注册插件 */
  const plugins = useMemo<React.ComponentProps<typeof DragDropProvider>['plugins']>(
    () => (defaults) => defaults.map((p) => p === AutoScroller
      ? AutoScroller.configure({ acceleration: 10, threshold: { x: 0, y: 0.12 } })
      : p), [])
  /* 传感器：距离 5px 激活（触摸不延迟，跟手）；角标按钮不触发拖拽 */
  const sensors = useMemo<Sensors>(() => [
    PointerSensor.configure({
      activationConstraints: [new PointerActivationConstraints.Distance({ value: 3 })],
      preventActivation: (event: PointerEvent) =>
        !!(event.target as HTMLElement).closest?.('.edit-badge'),
    }),
    KeyboardSensor,
  ], [])

  /* dragMove 合并到一帧：高频 pointermove 只保留最新坐标，rAF 里统一判定，
   * 避免每事件深拷贝+命中检测把主线程占满、自动滚动掉帧 */
  function queueMove(x: number, y: number) {
    const d = drag.current
    d.movePos = { x, y }
    if (d.moveRaf) return
    d.moveRaf = requestAnimationFrame(() => {
      d.moveRaf = 0
      const p = d.movePos; d.movePos = null
      if (p && d.kind) handleDragMove(p.x, p.y)
    })
  }
  /* 自动滚动中手指不动、内容滚过手指：scroll 事件节流（50ms+尾随）重判让位，
   * 让位本身还有 reorderGate 的 280ms 门控，不会频繁挤 */
  function onDragScroll() {
    const d = drag.current
    if (!d.kind || !d.lastPointer) return
    const now = performance.now()
    const wait = 50 - (now - d.lastScrollAt)
    if (wait > 0) {
      window.clearTimeout(d.scrollTimer)
      d.scrollTimer = window.setTimeout(onDragScroll, wait)
      return
    }
    d.lastScrollAt = now
    queueMove(d.lastPointer.x, d.lastPointer.y)
  }

  function onDragStart(event: DragStartEvent) {
    const d = drag.current
    d.snapshot = JSON.parse(JSON.stringify(useNavStore.getState().groups)) as NavGroup[]
    d.kind = String(event.operation.source?.data?.kind ?? '')
    d.sourceId = String(event.operation.source?.id ?? '')
    clearDwell(); d.lastMovePos = null; d.lastMoveAt = 0; d.lastDir = 0; d.pendingKey = ''
    d.lastPointer = null; d.movePos = null; d.lastScrollAt = 0
    window.clearTimeout(d.pendingTimer)
    window.addEventListener('scroll', onDragScroll, { passive: true })
    document.body.classList.add('dragging-active')
    d.suppressClickUntil = Date.now() + 800
  }

  function pointerCard(nodes: Element[]): { el: HTMLElement; id: string } | null {
    for (const node of nodes) {
      const el = (node as HTMLElement).closest?.('[data-group-grid] > [data-sort-id]') as HTMLElement | null
      if (el && el.dataset.sortId !== drag.current.sourceId) return { el, id: el.dataset.sortId! }
    }
    return null
  }

  /* 让位门控（iOS 式稳定感）：目标落点须稳定 90ms、两次让位间隔 ≥280ms、
   * 指针行程 ≥ 0.75 卡宽、短时反向让位需更大行程。动画中卡片矩形在移动，
   * 无门控时指针会反复命中不同卡导致频繁来回挤。 */
  function reorderGate(key: string, dir: number, unit: number, e: { clientX: number; clientY: number }): boolean {
    const d = drag.current
    const now = performance.now()
    if (d.pendingKey !== key) {
      d.pendingKey = key; d.pendingSince = now
      window.clearTimeout(d.pendingTimer)
      d.pendingTimer = window.setTimeout(() => {
        const p = drag.current.lastPointer
        if (drag.current.pendingKey === key && p) queueMove(p.x, p.y)
      }, 70)
      return false
    }
    if (now - d.pendingSince < 90) return false
    if (now - d.lastMoveAt < 280) return false
    const travel = d.lastMovePos ? Math.hypot(e.clientX - d.lastMovePos.x, e.clientY - d.lastMovePos.y) : Infinity
    if (travel < Math.max(30, unit * 0.75)) return false
    if (dir !== 0 && d.lastDir === -dir && now - d.lastMoveAt < 380 && travel < unit * 0.9) return false
    d.lastMoveAt = now; d.lastMovePos = { x: e.clientX, y: e.clientY }
    if (dir !== 0) d.lastDir = dir
    d.pendingKey = ''
    window.clearTimeout(d.pendingTimer)
    return true
  }

  function onDragMove(event: DragMoveEvent) {
    const e = event.nativeEvent as PointerEvent | undefined
    if (!e || typeof e.clientX !== 'number') return
    drag.current.lastPointer = { x: e.clientX, y: e.clientY }
    queueMove(e.clientX, e.clientY)
  }

  function handleDragMove(clientX: number, clientY: number) {
    const e = { clientX, clientY }
    const d = drag.current
    /* 浅拷贝分组/卡片数组即可（旧 structuredClone 深拷贝全部卡片+子项，
     * 每帧执行是自动滚动掉帧主因之一）；卡片对象只读，改 groupId 时换新对象 */
    const groups = useNavStore.getState().groups.map((g) => ({ ...g, items: [...g.items] }))
    const commit = () => useNavStore.getState().setGroups(groups)
    const nodes = document.elementsFromPoint(clientX, clientY)

    if (d.kind === 'nav-group') {
      const gid = d.sourceId.replace(/^group-/, '')
      for (const node of nodes) {
        const sec = (node as HTMLElement).closest?.('[data-group-section]') as HTMLElement | null
        if (!sec || sec.dataset.groupSection === d.sourceId) continue
        const targetId = sec.dataset.groupSection!.replace(/^group-/, '')
        const from = groups.findIndex((g) => g.id === gid)
        const to = groups.findIndex((g) => g.id === targetId)
        if (from < 0 || to < 0) return
        const r = sec.getBoundingClientRect()
        const after = e.clientY > r.top + r.height / 2
        const dest = Math.max(0, Math.min(groups.length - 1, to + (after ? 1 : 0) - (from < to ? 1 : 0)))
        if (dest !== from && reorderGate(`group:${targetId}:${dest}`, Math.sign(dest - from), r.height, e)) {
          const [moved] = groups.splice(from, 1)
          groups.splice(dest, 0, moved)
          commit()
        }
        return
      }
      return
    }
    if (d.kind === 'folder-child') {
      const childId = d.sourceId.replace(/^child-/, '')
      for (const node of nodes) {
        const card = (node as HTMLElement).closest?.('[data-folder-child-id]') as HTMLElement | null
        if (!card || card.dataset.folderChildId === childId) continue
        // 任意层级文件夹内的链接排序：深拷贝后定位所属文件夹再换序
        const cloned = structuredClone(useNavStore.getState().groups)
        for (const { folder: item } of flattenFolders(cloned)) {
          const from = item.children.findIndex((c) => c.id === childId)
          const to = item.children.findIndex((c) => c.id === card.dataset.folderChildId)
          if (from < 0 || to < 0) continue
          const r = card.getBoundingClientRect()
          const after = Math.abs(e.clientY - (r.top + r.height / 2)) > r.height * 0.4
            ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2
          const dest = Math.max(0, Math.min(item.children.length - 1, to + (after ? 1 : 0) - (from < to ? 1 : 0)))
          if (dest !== from && reorderGate(`child:${card.dataset.folderChildId}:${dest}`, Math.sign(dest - from), r.width, e)) {
            const [moved] = item.children.splice(from, 1)
            item.children.splice(dest, 0, moved)
            useNavStore.getState().setGroups(cloned)
          }
          return
        }
        return
      }
      return
    }
    if (d.kind !== 'nav-card') return
    const dragged = findItemIn(groups, d.sourceId)?.item
    if (!dragged) return
    const hit = pointerCard(nodes)
    if (!hit) {
      if (d.dwellTargetId || d.intoTargetId) clearDwell()
      // 网格空白处：移到该分组末尾
      for (const node of nodes) {
        const grid = (node as HTMLElement).closest?.('[data-group-grid]') as HTMLElement | null
        if (!grid) continue
        const to = findGroupIn(groups, grid.dataset.groupGrid!)
        const cur = findItemIn(groups, d.sourceId)
        if (!to || !cur || !canManage(to, user)) return
        if (cur.group.id === to.id && cur.index === to.items.length - 1) return
        if (!reorderGate(`blank:${to.id}`, 1, 80, e)) return
        const [raw] = cur.group.items.splice(cur.index, 1)
        to.items.push({ ...raw, groupId: to.id })
        commit()
        return
      }
      return
    }
    const targetFound = findItemIn(groups, hit.id)
    if (!targetFound) return
    const r = hit.el.getBoundingClientRect()
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2
    const inCenter = Math.abs(e.clientX - cx) < r.width * 0.2 && Math.abs(e.clientY - cy) < r.height * 0.26
    if (inCenter && eligibleInto(dragged, targetFound.item)) {
      // 中心区冻结排序，静止停留 650ms into
      if (d.dwellTargetId !== hit.id || !d.dwellPos || Math.hypot(e.clientX - d.dwellPos.x, e.clientY - d.dwellPos.y) > 10) {
        d.dwellTargetId = hit.id; setDropTargetId(hit.id)
        if (d.intoTargetId !== hit.id) d.intoTargetId = ''
        d.dwellPos = { x: e.clientX, y: e.clientY }
        window.clearTimeout(d.dwellTimer)
        const candidate = hit.id
        d.dwellTimer = window.setTimeout(() => {
          if (drag.current.dwellTargetId === candidate) {
            drag.current.intoTargetId = candidate
            navigator.vibrate?.(10)
          }
        }, 450)
      }
      return
    }
    if (d.dwellTargetId || d.intoTargetId) clearDwell()
    if (!canManage(targetFound.group, user)) return
    // 中心死区：指针须越过目标中心 ±22% 卡宽（跨行 ±20% 卡高）才判定前后，
    // 贴着中心线滑动不触发让位，避免动画中矩形漂移造成反复横跳
    const dx = e.clientX - cx, dy = e.clientY - cy
    const vertical = Math.abs(dy) > r.height * 0.55
    if (vertical ? Math.abs(dy) < r.height * 0.2 : Math.abs(dx) < r.width * 0.22) return
    const after = vertical ? dy > 0 : dx > 0
    const cur = findItemIn(groups, d.sourceId)
    if (!cur) return
    const dest = Math.max(0, Math.min(targetFound.group.items.length - (cur.group.id === targetFound.group.id ? 1 : 0),
      targetFound.index + (after ? 1 : 0) - (cur.group.id === targetFound.group.id && cur.index < targetFound.index ? 1 : 0)))
    if (cur.group.id === targetFound.group.id && cur.index === dest) return
    const dir = cur.group.id === targetFound.group.id ? Math.sign(dest - cur.index) : (after ? 1 : -1)
    if (!reorderGate(`card:${targetFound.group.id}:${hit.id}:${dest}`, dir, r.width, e)) return
    const [raw] = cur.group.items.splice(cur.index, 1)
    targetFound.group.items.splice(dest, 0, { ...raw, groupId: targetFound.group.id })
    commit()
  }

  async function onDragEnd(event: DragEndEvent) {
    const d = drag.current
    document.body.classList.remove('dragging-active')
    window.removeEventListener('scroll', onDragScroll)
    window.clearTimeout(d.scrollTimer)
    if (d.moveRaf) cancelAnimationFrame(d.moveRaf)
    d.moveRaf = 0; d.movePos = null; d.lastPointer = null
    window.clearTimeout(d.pendingTimer); d.pendingKey = ''
    d.suppressClickUntil = Date.now() + 500
    const snapshot = d.snapshot; d.snapshot = null
    const into = d.intoTargetId
    const kind = d.kind; const sourceId = d.sourceId
    d.kind = ''; d.sourceId = ''
    clearDwell()
    if (event.canceled) { if (snapshot) nav.setGroups(snapshot); return }
    try {
      if (kind === 'nav-group') {
        const before = snapshot?.map((g) => g.id).join(',')
        if (before !== useNavStore.getState().groups.map((g) => g.id).join(',')) await persistGroupOrder()
        return
      }
      if (kind === 'folder-child') {
        const childId = sourceId.replace(/^child-/, '')
        for (const { folder: item } of flattenFolders(useNavStore.getState().groups)) {
          if (!item.children.some((c) => c.id === childId)) continue
          const before = snapshot ? findFolder(snapshot, item.id)?.folder.children.map((c) => c.id).join(',') : undefined
          if (before !== item.children.map((c) => c.id).join(',')) await reorderChildren(item, item.children.map((c) => c.id))
          return
        }
        return
      }
      if (kind !== 'nav-card') return
      if (into) {
        const groups = structuredClone(useNavStore.getState().groups)
        const draggedFound = findItemIn(groups, sourceId)
        const targetFound = findItemIn(groups, into)
        const draggedItem = draggedFound?.item
        const targetItem = targetFound?.item
        const targetGroup = targetFound?.group
        if (draggedFound && targetFound && draggedFound.item.type === 'link') {
          const gi = draggedFound.group.items.findIndex((i) => i.id === sourceId)
          if (gi >= 0) draggedFound.group.items.splice(gi, 1)
          if (targetFound.item.type === 'folder') {
            if (!targetFound.item.children.some((c) => c.id === sourceId)) targetFound.item.children.push(draggedFound.item)
          } else {
            const ti = targetFound.group.items.findIndex((i) => i.id === into)
            if (ti >= 0) targetFound.group.items.splice(ti, 1, {
              ...targetFound.item, id: `folder-tmp-${into}`, type: 'folder', title: '新建文件夹',
              children: [targetFound.item, draggedFound.item], folders: [],
            } as NavItem)
          }
          nav.setGroups(groups)
          await new Promise((r) => requestAnimationFrame(r))
        }
        await dropInto(sourceId, into, draggedItem, targetItem, targetGroup)
        return
      }
      const cur = findItemIn(useNavStore.getState().groups, sourceId)
      if (!cur || !snapshot) return
      let initialGroupId = ''; let initialIndex = -1
      for (const g of snapshot) {
        const i = g.items.findIndex((x) => x.id === sourceId)
        if (i >= 0) { initialGroupId = g.id; initialIndex = i }
      }
      if (initialGroupId === cur.group.id && initialIndex === cur.index) return
      await persistOrder(initialGroupId, cur.group.id, cur.item)
    } catch (err) {
      toast(errMsg(err, '拖动保存失败，已恢复'), 'error')
      await nav.load(true).catch(() => { if (snapshot) nav.setGroups(snapshot) })
    }
  }

  /** 卡片 sort 赋值：不可改卡为锚点，可改链接/文件夹在其间取整数定位 */
  function cardSortEntries(group: NavGroup) {
    const entries: Array<{ id: number; sort: number }> = []
    const folderEntries: Array<{ id: number; sort: number }> = []
    const items = group.items
    let segStart = 0
    let prevAnchor: number | null = null
    const flush = (end: number, nextAnchor: number | null) => {
      const seg = items.slice(segStart, end).filter((i) => canManage(i, user))
      seg.forEach((item, i) => {
        let sort: number
        if (prevAnchor === null && nextAnchor === null) sort = i * 10
        else if (prevAnchor === null) sort = nextAnchor! - (seg.length - i)
        else if (nextAnchor === null) sort = prevAnchor + (i + 1) * 10
        else if (nextAnchor - prevAnchor > seg.length) sort = prevAnchor + Math.floor(((i + 1) * (nextAnchor - prevAnchor)) / (seg.length + 1))
        else sort = prevAnchor + i + 1
        ;(item.type === 'folder' ? folderEntries : entries).push({ id: numericId(item), sort })
      })
    }
    items.forEach((item, idx) => {
      if (!canManage(item, user)) {
        flush(idx, item.sort ?? idx * 10)
        prevAnchor = item.sort ?? idx * 10
        segStart = idx + 1
      }
    })
    flush(items.length, null)
    return { links: entries, folders: folderEntries }
  }

  async function persistOrder(fromGroupId: string, toGroupId: string, item: NavItem) {
    if (fromGroupId !== toGroupId) {
      if (item.type === 'link') {
        await navApi.updateItem(numericId(item), { groupId: Number(toGroupId) })
      } else {
        // 文件夹无跨分组接口：目标分组递归重建整棵树（空文件夹也建）-> 链接逐个移组入夹 -> 旧树自底向上解散
        const target = findGroupIn(useNavStore.getState().groups, toGroupId)!
        const recreate = async (src: NavItem, parentId: number | null): Promise<void> => {
          const created = await navApi.createFolder({
            groupId: Number(toGroupId), parentId, name: src.title,
            description: src.description, icon: src.icon, visibility: target.visibility,
          })
          for (const child of src.children) {
            await navApi.updateItem(numericId(child), { groupId: Number(toGroupId) })
            await navApi.addItemToFolder(created.id, numericId(child))
          }
          for (const sub of src.folders) await recreate(sub, created.id)
        }
        await recreate(item, null)
        const oldIds: number[] = []
        const collectOld = (f: NavItem) => { oldIds.push(numericId(f)); f.folders.forEach(collectOld) }
        collectOld(item)
        for (const fid of oldIds.reverse()) await navApi.deleteFolder(fid)
      }
    }
    for (const gid of new Set([fromGroupId, toGroupId])) {
      const g = findGroupIn(useNavStore.getState().groups, gid)
      if (!g) continue
      const { links, folders } = cardSortEntries(g)
      if (links.length) await navApi.reorderItems(links)
      if (folders.length) await navApi.reorderFolders(folders)
    }
    await nav.load(true)
  }

  async function dropInto(itemId: string, targetId: string, draggedArg?: NavItem, targetArg?: NavItem, targetGroupArg?: NavGroup) {
    const groups = useNavStore.getState().groups
    const dragged = draggedArg ?? findItemIn(groups, itemId)?.item
      ?? flattenFolders(groups).flatMap(({ folder }) => folder.children).find((c) => c.id === itemId)
    const targetFound = findItemIn(groups, targetId)
    const targetFolderFound = targetFound ? null : findFolder(groups, targetId)
    const target = targetArg ?? targetFound?.item ?? targetFolderFound?.folder
    const targetGroup = targetGroupArg ?? targetFound?.group ?? targetFolderFound?.group
    if (!dragged || !target || !targetGroup) throw new Error('目标已不存在')
    if (dragged.groupId !== targetGroup.id) {
      await navApi.updateItem(numericId(dragged), { groupId: Number(targetGroup.id) })
    }
    if (target.type === 'folder') {
      await navApi.addItemToFolder(numericId(target), numericId(dragged))
      await nav.load(true)
      toast(`已放入文件夹「${target.title}」`)
    } else {
      const created = await navApi.createFolder({
        groupId: Number(targetGroup.id), name: '新建文件夹', visibility: target.visibility,
      })
      await navApi.addItemToFolder(created.id, numericId(target))
      await navApi.addItemToFolder(created.id, numericId(dragged))
      await nav.load(true)
      toast('已创建文件夹，点角标可改名')
    }
  }

  async function persistGroupOrder() {
    try {
      const groups = useNavStore.getState().groups
      const entries: Array<{ id: number; sort: number }> = []
      let segStart = 0; let prevAnchor: number | null = null
      const flush = (end: number, nextAnchor: number | null) => {
        const seg = groups.slice(segStart, end).filter((g) => canManage(g, user))
        seg.forEach((g, i) => {
          let sort: number
          if (prevAnchor === null && nextAnchor === null) sort = i * 10
          else if (prevAnchor === null) sort = nextAnchor! - (seg.length - i)
          else if (nextAnchor === null) sort = prevAnchor + (i + 1) * 10
          else if (nextAnchor - prevAnchor > seg.length) sort = prevAnchor + Math.floor(((i + 1) * (nextAnchor - prevAnchor)) / (seg.length + 1))
          else sort = prevAnchor + i + 1
          entries.push({ id: Number(g.id), sort })
        })
      }
      groups.forEach((g, idx) => {
        if (!canManage(g, user)) { flush(idx, g.sort ?? idx * 10); prevAnchor = g.sort ?? idx * 10; segStart = idx + 1 }
      })
      flush(groups.length, null)
      if (entries.length) await navApi.reorderGroups(entries)
      await nav.load(true)
      void nav.refreshStatus(settings.linkMode)
      toast('分组顺序已保存')
    } catch (err) {
      toast(errMsg(err, '分组排序保存失败，已恢复'), 'error')
      await nav.load(true).catch(() => undefined)
    }
  }

  function onClickCapture(e: React.MouseEvent) {
    if (Date.now() < drag.current.suppressClickUntil) {
      e.preventDefault(); e.stopPropagation()
      return
    }
    // 点击计数+最近使用（登录后、非编辑模式）：不拦截跳转，失败静默
    if (!isLoggedIn || nav.editMode) return
    const card = (e.target as HTMLElement).closest<HTMLElement>('[data-card-id],[data-folder-child-id],[data-personal-id]')
    const raw = card?.dataset.cardId || card?.dataset.folderChildId || card?.dataset.personalId
    const itemId = Number(raw)
    if (Number.isInteger(itemId) && itemId > 0)
      void personalApi.recordClick(itemId).then(loadPersonal).catch(() => undefined)
  }

  const demoPersonal = tourDemo && !pinnedItems.length && !recentItems.length && !frequentItems.length
    ? [...itemById.values()].slice(0, 6) : []
  const personalSections = [
    { key: 'pins', label: t('pinned'), items: pinnedItems.length ? pinnedItems : demoPersonal.slice(0, 2) },
    { key: 'recent', label: t('recent'), items: recentItems.length ? recentItems : demoPersonal.slice(2, 4) },
    { key: 'frequent', label: t('frequent'), items: frequentItems.length ? frequentItems : demoPersonal.slice(4, 6) },
  ].filter((s) => s.items.length && settings.homeSections[s.key as keyof typeof settings.homeSections])

  // v2 布局切换：宫格/紧凑/列表映射现有 layout，文件夹视图保留为第四档（功能不丢）
  const layoutValue = settings.homeView === 'folder' ? 'folder'
    : settings.layout === 'compact' ? 'compact' : settings.layout === 'list' ? 'list' : 'grid'
  const layoutToggle = (
    <ToggleGroup type="single" value={layoutValue} aria-label="书签视图"
      onValueChange={(v) => {
        if (v === 'folder') settings.update({ homeView: 'folder' })
        else if (v === 'grid') settings.update({ homeView: 'grid', layout: 'comfortable' })
        else if (v === 'compact') settings.update({ homeView: 'grid', layout: 'compact' })
        else if (v === 'list') settings.update({ homeView: 'grid', layout: 'list' })
      }}
      className="shrink-0 gap-0.5 rounded-md border border-border bg-surface p-[2px]">
      {([['grid', '宫格'], ['compact', '紧凑'], ['list', '列表'], ['folder', '文件夹']] as const).map(([v, label]) => (
        <ToggleGroupItem key={v} value={v} aria-label={`${label}视图`}
          className="h-7 min-h-7 flex-none rounded-[5px] px-2.5 text-[12px] font-medium whitespace-nowrap text-muted-foreground data-[state=off]:hover:bg-transparent data-[state=off]:hover:text-foreground data-[state=on]:bg-foreground data-[state=on]:text-background data-[state=on]:hover:bg-foreground data-[state=on]:hover:text-background max-sm:px-2">
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
  // v2：已隐藏/编辑/布局切换进首个分组行右侧；文件夹视图/编辑模式/无分组时退回独立工具栏行
  const headerTools = (
    <div className="flex shrink-0 flex-nowrap items-center gap-2">
      {!nav.editMode && isLoggedIn && hiddenNav.length > 0 && (
        <Button size="sm" variant="outline" className="max-sm:hidden" onClick={() => setShowHiddenNav(true)}>
          <EyeOff />已隐藏 {hiddenNav.length}
        </Button>
      )}
      {!nav.editMode && (isLoggedIn || tourDemo) && (
        <Button size="sm" variant="outline" data-tour="edit" onClick={enterEdit}>编辑</Button>
      )}
      {layoutToggle}
    </div>
  )
  const toolsInGroupRow = settings.homeView === 'grid' && !nav.editMode
    && nav.loaded && !nav.error && displayGroups.length > 0

  return (
    <NavMenuContext.Provider value={navMenuActions}>
    <main className="page"
      onPointerDown={onPointerDown}
      onClickCapture={onClickCapture}>
      {/* v2 Hero 一行：问候+昵称左，时间/日期/天气紧随，一言右侧截断（手机并入第二行）；
          去掉重复大 logo+大标题，搜索为视觉焦点 */}
      <section aria-label="GeekNav" className="relative z-[45] pt-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
          {(heroText.greet || heroText.subtitle) && (
            <h1 className="text-[24px] font-semibold tracking-[-.02em] max-sm:text-[21px]">
              {heroText.greet || heroText.subtitle}
            </h1>
          )}
          {settings.showClockWeather && (
            <div className="flex flex-nowrap items-center gap-1.5 text-[13px] whitespace-nowrap text-muted-foreground">
              <span className="tabular-nums">{clockText}</span>
              <span aria-hidden="true" className="text-faint">·</span>
              <span>{dateText}</span>
              {weather.text && (
                <>
                  <span aria-hidden="true" className="text-faint">·</span>
                  <WeatherIcon kind={weatherKind(weather.code, now.getHours())} size={19} />
                  <span>{weather.text}</span>
                </>
              )}
            </div>
          )}
          {heroText.greet && heroText.subtitle && (
            <span className="text-[13px] text-faint max-lg:hidden">{heroText.subtitle}</span>
          )}
          {hitokoto && (
            <p data-hitokoto data-no-i18n
              className="ml-auto max-w-[420px] truncate text-[13px] text-faint max-md:order-4 max-md:ml-0 max-md:w-full max-md:max-w-full">
              {hitokoto.text}{hitokoto.from ? <span> —— {hitokoto.from}</span> : null}
            </p>
          )}
        </div>
        <SearchBox />
      </section>

      {/* v2：置顶/最近/最常合并一行 chip（带小标签），数据与开关逻辑不动；手机横滑 */}
      {(isLoggedIn || tourDemo) && personalSections.length > 0 && (
        <section aria-label="常用入口" data-tour="personal"
          className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-2 max-md:flex-nowrap max-md:overflow-x-auto max-md:pb-1 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden">
          {personalSections.map((sec) => (
            <span key={sec.key} className="contents">
              <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] text-faint">
                {sec.key === 'pins' && <Pin size={12} fill="currentColor" />}{sec.label}
              </span>
              {sec.items.map((item) => {
                const ownerGroup = nav.groups.find((g) => g.items.some((i) => i.id === item.id))
                const chip = (
                <span key={item.id}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-surface py-0.5 pr-1 pl-3 text-[13px]">
                  {item.status === 'online' && <span aria-hidden className="mr-0.5 size-1.5 rounded-full bg-ok" />}
                  {item.status === 'offline' && <span aria-hidden className="mr-0.5 size-1.5 rounded-full bg-bad" />}
                  <a href={itemHref(item)} target="_blank" rel="noopener" data-personal-id={item.id}
                    className="hit-44 inline-flex min-h-8 items-center whitespace-nowrap">{item.title}</a>
                  <Hint label={pinnedIds.has(item.id) ? '取消置顶' : '置顶'}>
                    <Button type="button" variant="ghost" size="icon-sm"
                      aria-label={pinnedIds.has(item.id) ? '取消置顶' : '置顶'}
                      className={`hit-44 size-7 hover:bg-transparent ${pinnedIds.has(item.id) ? 'text-brand hover:text-brand' : 'text-faint'}`}
                      onClick={() => void togglePin(item)}>
                      <Pin size={12} strokeWidth={2.2} fill={pinnedIds.has(item.id) ? 'currentColor' : 'none'} />
                    </Button>
                  </Hint>
                </span>
                )
                return ownerGroup
                  ? <NavContextMenu key={item.id} target={{ kind: 'card', item, group: ownerGroup }}>{chip}</NavContextMenu>
                  : chip
              })}
            </span>
          ))}
        </section>
      )}

      {/* 工具栏：宫格视图时进首个分组行右侧，其余情况独立一行右对齐。
          独立行上边距必须与 GroupSection 首个分组的 mt-[30px]/max-sm:mt-4 一致，
          否则切文件夹/编辑模式时布局切换控件会上下跳 */}
      {!toolsInGroupRow && (
        <div className="mt-[30px] flex h-[38px] flex-nowrap items-center gap-2.5 max-sm:mt-4">
          {!nav.editMode && isLoggedIn && (
            <span className="text-[13px] text-muted-foreground max-sm:hidden">长按卡片也可进入编辑</span>
          )}
          <span className="flex-1" />
          {headerTools}
        </div>
      )}

      {nav.loading && !nav.loaded ? (
        <SkeletonGrid />
      ) : nav.error ? (
        <div className="nav-card-surface mt-3.5 flex flex-col items-center gap-2.5 px-[18px] py-[22px] text-center">
          <p className="text-[17px] font-bold">导航数据加载失败</p>
          <p className="text-muted-foreground">{nav.error}。请确认后端已启动后重试；本地预览可设 VITE_USE_MOCK=1。</p>
          <Button className="mt-1.5" onClick={() => void nav.load(true)}>重试</Button>
        </div>
      ) : !nav.groups.length ? (
        <div className="nav-card-surface mt-3.5 flex flex-col items-center gap-2.5 px-[18px] py-[22px] text-center">
          <p className="text-[17px] font-bold">还没有导航分组</p>
          <p className="text-muted-foreground">
            {isLoggedIn ? '添加第一个分组，开始收藏常用服务。' : '登录后添加分组与链接，这里会自动显示。'}
          </p>
          {isLoggedIn ? (
            <Button className="mt-1.5" onClick={() => setEditState({ kind: 'group' })}>{t('addGroup')}</Button>
          ) : (
            <Button className="mt-1.5" onClick={() => openLogin('/')}>去登录</Button>
          )}
        </div>
      ) : (
        <NavContextMenu target={{ kind: 'blank-page' }}>
        <div data-tour="groups">
        {settings.homeView === 'folder' ? (
          <FolderListView groups={displayGroups} editMode={nav.editMode} pinnedIds={pinnedIds}
            onTogglePin={(item) => void togglePin(item)}
            onEdit={(item) => setEditState({ kind: item.type === 'folder' ? 'folder' : 'item', item })}
            onRemove={askRemoveItem}
            onHide={(item) => askHide(item.type === 'folder' ? 'folders' : 'items', numericId(item), item.title)}
            onEditChild={(item) => setEditState({ kind: 'item', item })}
            onRemoveChild={askRemoveItem}
            onHideChild={(item) => askHide('items', numericId(item), item.title)}
            onEjectChild={(f, c) => void ejectChild(f, c)}
            onAddItem={(group) => setEditState({ kind: 'item', targetGroup: group })}
            onAddFolder={(group) => setEditState({ kind: 'folder', targetGroup: group })}
            onAddSubfolder={(folder, group) => setEditState({ kind: 'folder', targetGroup: group, parentFolderId: numericId(folder) })}
            onAddFolderLink={(folder, group) => setEditState({ kind: 'item', targetGroup: group, folderId: numericId(folder) })}
            onEditGroup={(group) => setEditState({ kind: 'group', group })}
            onRemoveGroup={askRemoveGroup}
            onHideGroup={(group) => askHide('groups', Number(group.id), group.name)}
            onMove={listMove} />
        ) : (
        <DragDropProvider sensors={sensors} plugins={plugins}
          onDragStart={onDragStart} onDragMove={onDragMove}
          onDragOver={() => { /* 手动排序，不用乐观更新 */ }}
          onDragEnd={(e) => void onDragEnd(e)}>
          {displayGroups.map((g, gi) => (
            <SortableWrap key={g.id} id={`group-${g.id}`} index={gi}
              group="nav-groups" type="nav-group"
              disabledDrag={!nav.editMode || !canManage(g, user)}>
              {(handleRef) => (
                <GroupSection group={g} editMode={nav.editMode} handleRef={handleRef}
                  headerExtra={gi === 0 && toolsInGroupRow ? headerTools : undefined}
                  dropTargetId={dropTargetId} pinnedIds={pinnedIds}
                  onTogglePin={(item) => void togglePin(item)}
                  onEdit={(item) => setEditState({ kind: item.type === 'folder' ? 'folder' : 'item', item })}
                  onRemove={askRemoveItem}
                  onHide={(item) => askHide(item.type === 'folder' ? 'folders' : 'items', numericId(item), item.title)}
                  onEditChild={(item) => setEditState({ kind: 'item', item })}
                  onRemoveChild={askRemoveItem}
                  onHideChild={(item) => askHide('items', numericId(item), item.title)}
                  onEjectChild={(f, c) => void ejectChild(f, c)}
                  onAddItem={(group) => setEditState({ kind: 'item', targetGroup: group })}
                  onAddSubfolder={(folder, group) => setEditState({ kind: 'folder', targetGroup: group, parentFolderId: numericId(folder) })}
                  onAddFolderLink={(folder, group) => setEditState({ kind: 'item', targetGroup: group, folderId: numericId(folder) })}
                  onEditGroup={(group) => setEditState({ kind: 'group', group })}
                  onRemoveGroup={askRemoveGroup}
                  onHideGroup={(group) => askHide('groups', Number(group.id), group.name)} />
              )}
            </SortableWrap>
          ))}
        </DragDropProvider>
        )}
        </div>
        </NavContextMenu>
      )}

      {/* Cult UI Dock：编辑模式底部操作坞（放大镜弹簧，自带 motion） */}
      {nav.editMode && (
        <div className="fixed bottom-[calc(18px+env(safe-area-inset-bottom))] left-1/2 z-[70] -translate-x-1/2">
          <Dock aria-label="编辑操作">
            <DockCard id="1" label={t('addGroup')} onClick={() => setEditState({ kind: 'group' })}>
              <span className="flex flex-col items-center gap-0.5">
                <FolderPlus size={19} /><span className="text-[12.5px] leading-none">分组</span>
              </span>
            </DockCard>
            <DockCard id="2" label={t('addLink')} onClick={() => {
              const target = manageableGroups[0]
              if (!target) { toast('请先添加一个可管理的分组', 'error'); return }
              setEditState({ kind: 'item', targetGroup: target })
            }}>
              <span className="flex flex-col items-center gap-0.5">
                <Link2 size={19} /><span className="text-[12.5px] leading-none">链接</span>
              </span>
            </DockCard>
            <DockDivider />
            <DockCard id="3" label="完成编辑" active onClick={() => nav.setEditMode(false)}>
              <span className="flex flex-col items-center gap-0.5">
                <Check size={19} /><span className="text-[12.5px] leading-none">完成</span>
              </span>
            </DockCard>
          </Dock>
        </div>
      )}

      {editState && (
        <NavEditModal kind={editState.kind} item={editState.item ?? null}
          group={editState.group ?? null} targetGroup={editState.targetGroup ?? null}
          parentFolderId={editState.parentFolderId ?? null}
          initialFolderId={editState.folderId ?? null}
          groups={manageableGroups} busy={busy}
          onClose={() => setEditState(null)}
          onSave={(p) => void onSave(p)} onRemove={onModalRemove} />
      )}

      <Dialog open={showHiddenNav} onOpenChange={setShowHiddenNav}>
        <DialogContent aria-label="已隐藏的公共内容">
          <DialogTitle>已隐藏</DialogTitle>
          <DialogDescription className="text-[13.5px]">只对你隐藏的公共内容，恢复后重新显示。</DialogDescription>
          <div className="flex max-h-[50dvh] flex-col gap-2 overflow-y-auto">
            {hiddenNav.map((row) => (
              <div key={`${row.targetType}-${row.targetId}`}
                className="flex items-center gap-2.5 rounded-xl border border-border px-3 py-2">
                <span className="shrink-0 rounded-full border border-border px-2 py-px text-[12.5px] text-faint">
                  {row.targetType === 'group' ? '分组' : row.targetType === 'folder' ? '文件夹' : '链接'}
                </span>
                <span data-no-i18n className="min-w-0 flex-1 truncate text-[13.5px]">
                  {row.name || `#${row.targetId}`}
                </span>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void unhideNav(row)}>
                  恢复
                </Button>
              </div>
            ))}
            {!hiddenNav.length && <p className="text-[13.5px] text-muted-foreground">没有已隐藏的内容。</p>}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!confirmState} onOpenChange={(o) => { if (!o) setConfirmState(null) }}>
        {confirmState && (
          <DialogContent aria-label={confirmState.title}>
            <DialogTitle>{confirmState.title}</DialogTitle>
            <DialogDescription className="text-[15px] leading-[1.65] text-foreground">
              {confirmState.body}
            </DialogDescription>
            <DialogFooter className="flex-row items-center gap-2 sm:justify-start">
              <span className="flex-1" />
              <Button variant="outline" disabled={busy} onClick={() => setConfirmState(null)}>取消</Button>
              <Button variant="destructive" disabled={busy} onClick={() => void runConfirm()}>
                {busy ? '处理中…' : confirmState.actionLabel}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </main>
    </NavMenuContext.Provider>
  )
}
