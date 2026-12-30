'use client'
// base: shadcn/ui + animate-ui motion（Tabs/Button/Badge/Checkbox 原语 + 卡片入场弹簧）
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { openLogin } from '@/stores/login'
import { motion, useReducedMotion } from 'motion/react'
import {
  ExternalLink, Info, Pencil, Play, RefreshCw, RotateCw, ScrollText, Square, Terminal as TerminalIcon, Upload,
} from 'lucide-react'
import { useAuthStore } from '@/stores/auth'
import { isTourGuestDemo, useTourDemo, useTourStore } from '@/stores/tour'
import { demoContainers, demoServers, demoStacks } from '@/api/demo'
import { useSettingsStore } from '@/stores/settings'
import { serversApi } from '@/api/servers'
import {
  opsApi, opsFriendlyError,
  type ContainerAction, type ContainerRow, type ComposeStackRow,
} from '@/api/ops'
import { ApiError } from '@/api/client'
import type { ServerDto } from '@/api/types'
import { nezhaApi, type AlertBinding } from '@/api/nezha'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/common/hint'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  AlertBell, ConfirmDialog, NoticeBanner, OpLogDialog, OpsEnableHint,
  Spinner, StateBadge, StateBox, StateDot, ViewToggle, type OpLogState, type StateKind,
} from '@/components/ops/shared'
import AlertBindingModal from '@/components/ops/AlertBindingModal'
import ContainerLogsModal from '@/components/ops/ContainerLogsModal'
import ComposeEditorModal from '@/components/ops/ComposeEditorModal'
import OpsDetailModal from '@/components/ops/OpsDetailModal'
import { toast } from '@/components/common/toast'
import { errMsg } from '@/utils/permissions'
import { cn } from '@/lib/utils'

const TerminalModal = lazy(() => import('@/components/ops/TerminalModal')) // xterm 懒加载

/**
 * Docker 页：容器启停/重启/日志/终端 + Compose 部署/编辑/新建。
 * 写操作默认受后端开关禁用：meta.writeEnabled=false 时按钮禁用+横幅友好提示；
 * 开启时每次写操作先确认弹窗，busy 防重复点，服务端 confirm+审计兜底。（对齐 Vue DockerView）
 */
type Tab = 'containers' | 'composeStacks'
interface TabState {
  rows: Array<ContainerRow | ComposeStackRow>; error: string; code: string
  configured: boolean; writeEnabled: boolean | null; mock: boolean
  scanNote: string; scanDirs: string[]
  capabilities: { deploy: boolean; scan: boolean; edit?: boolean; create?: boolean } | null
  readOnly?: boolean; agentOnline?: boolean | null; agentDockerRead?: boolean | null
  agentDockerWrite?: boolean | null; agentTerminal?: boolean | null
  terminalEnabled?: boolean | null; globalWriteEnabled?: boolean | null
}

export default function DockerPage() {
  const user = useAuthStore((s) => s.user)
  const tourDemo = useTourDemo()
  const checked = useAuthStore((s) => s.checked)
  const view = useSettingsStore((s) => s.dockerView)
  const terminalFeature = useSettingsStore((s) => s.features.terminal)
  const updateSettings = useSettingsStore((s) => s.update)
  const reduceMotion = useReducedMotion()

  // 引导访客演示：首帧同步预置演示服务器/容器/栈，不等 fetch、不闪骨架
  const [guestDemo] = useState(isTourGuestDemo)
  const demoCache = (): Record<string, TabState> => {
    const mk = (rows: TabState['rows']): TabState => ({
      rows, error: '', code: '', configured: true, writeEnabled: false,
      mock: true, scanNote: '', scanDirs: [], capabilities: null,
      agentOnline: true, agentDockerWrite: false, agentTerminal: false,
    })
    const seeded: Record<string, TabState> = {}
    for (const s of demoServers) {
      seeded[`${s.id}:containers`] = mk(demoContainers)
      seeded[`${s.id}:composeStacks`] = mk(demoStacks)
    }
    return seeded
  }
  const [servers, setServers] = useState<ServerDto[]>(() => (guestDemo ? demoServers : []))
  const [serverId, setServerId] = useState<number | null>(() => (guestDemo ? demoServers[0].id : null))
  const [tab, setTab] = useState<Tab>('containers')
  const [loading, setLoading] = useState(!guestDemo)
  const [cache, setCache] = useState<Record<string, TabState>>(() => (guestDemo ? demoCache() : {}))
  const [tabLoading, setTabLoading] = useState(false)
  const [actionBusyKey, setActionBusyKey] = useState('')
  const busyRef = useRef('')
  const cacheRef = useRef(cache)
  cacheRef.current = cache
  const serverIdRef = useRef(serverId)
  serverIdRef.current = serverId
  const tabRef = useRef(tab)
  tabRef.current = tab

  const current = serverId ? cache[`${serverId}:${tab}`] ?? null : null
  const writeEnabled = current?.writeEnabled ?? null
  const selectedServer = useMemo(
    () => servers.find((s) => s.id === serverId) ?? null, [servers, serverId])

  const loadTab = useCallback(async (sid: number, t: Tab, force = false, silent = false) => {
    const key = `${sid}:${t}`
    if (cacheRef.current[key] && !force) return cacheRef.current[key]
    if (!silent) setTabLoading(true)
    try {
      const res = t === 'containers' ? await opsApi.containers(sid) : await opsApi.composeStacks(sid)
      const rows = (res[t] as Array<ContainerRow | ComposeStackRow> | undefined) ?? []
      const state: TabState = {
        rows: Array.isArray(rows) ? rows : [],
        error: res.configured === false ? (res.message || '尚未添加服务器') : '',
        code: res.code || '', configured: res.configured !== false,
        writeEnabled: typeof res.writeEnabled === 'boolean' ? res.writeEnabled : null,
        mock: !!res.mock, scanNote: res.scanNote || '', scanDirs: res.scanDirs ?? [],
        capabilities: (res.capabilities as TabState['capabilities']) ?? null,
        readOnly: !!res.readOnly, agentOnline: res.agentOnline ?? null,
        agentDockerRead: res.agentDockerRead ?? null,
        agentDockerWrite: res.agentDockerWrite ?? null,
        agentTerminal: res.agentTerminal ?? null,
        terminalEnabled: res.terminalEnabled ?? null,
        globalWriteEnabled: res.globalWriteEnabled ?? null,
      }
      setCache((c) => ({ ...c, [key]: state }))
      return state
    } catch (e) {
      const state: TabState = {
        rows: [],
        error: opsFriendlyError(e instanceof ApiError ? e.code : undefined, errMsg(e, 'Docker 接口暂不可用')),
        code: e instanceof ApiError ? e.code || '' : '', configured: false,
        writeEnabled: null, mock: false, scanNote: '', scanDirs: [], capabilities: null,
      }
      setCache((c) => ({ ...c, [key]: state }))
      return state
    } finally { if (!silent) setTabLoading(false) }
  }, [])

  /** 预加载另一页签：概览条的容器/Compose 栈数字靠它（页签按钮本身不带数量） */
  const preloadOtherTab = useCallback(async (sid: number, t: Tab) => {
    const other: Tab = t === 'containers' ? 'composeStacks' : 'containers'
    if (cacheRef.current[`${sid}:${other}`]) return
    try { await loadTab(sid, other, false, true) } catch { /* 预加载失败不打扰 */ }
  }, [loadTab])

  const [dockerBindings, setDockerBindings] = useState<Record<string, AlertBinding>>({})
  const loadDockerBindings = useCallback(async (loggedIn: boolean) => {
    if (!loggedIn) { setDockerBindings({}); return }
    try {
      const list = await nezhaApi.bindings.list()
      setDockerBindings(Object.fromEntries(
        list.filter((b) => b.targetType === 'docker' && b.enabled).map((b) => [b.targetKey, b])))
    } catch { /* 铃铛状态失败不打扰 */ }
  }, [])

  const loadServers = useCallback(async (loggedIn: boolean) => {
    setLoading(true)
    try {
      const list = loggedIn ? (await serversApi.list()).filter((s) => s.enableDocker) : []
      setServers(list)
      return list
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) toast(errMsg(e, '服务器列表加载失败'), 'error')
      setServers([])
      return []
    } finally { setLoading(false) }
  }, [])

  // 登录态变化（含首帧）：清缓存重拉
  const userId = user?.id
  useEffect(() => {
    if (isTourGuestDemo()) return // 演示已预置，访客 fetch 只会清掉它
    let alive = true
    setCache({})
    cacheRef.current = {}
    void (async () => {
      const list = await loadServers(!!userId)
      if (!alive) return
      const sid = list.length ? list[0].id : null
      setServerId(sid)
      if (sid) {
        await loadTab(sid, tabRef.current)
        void preloadOtherTab(sid, tabRef.current)
      }
      void loadDockerBindings(!!userId)
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  // 引导演示：未登录/无服务器时注入演示服务器与容器/栈，结束恢复真实状态
  const demoSeeded = useRef(guestDemo)
  useEffect(() => {
    if (!tourDemo) {
      if (demoSeeded.current) {
        demoSeeded.current = false
        useTourStore.getState().setDemoActive(false)
        setServers([]); setServerId(null); setCache({}); cacheRef.current = {}
        void loadServers(!!useAuthStore.getState().user).then((list) => {
          if (list.length) setServerId(list[0].id)
        })
      }
      return
    }
    if (demoSeeded.current && servers.length && !serverId) {
      // 登录态异步加载可能把 serverId 清掉，演示期间补回
      if (!cacheRef.current[`${demoServers[0].id}:containers`]) {
        const mk2 = (rows: TabState['rows']): TabState => ({
          rows, error: '', code: '', configured: true, writeEnabled: false,
          mock: true, scanNote: '', scanDirs: [], capabilities: null, agentOnline: true,
        })
        const seeded: Record<string, TabState> = {}
        for (const sv of demoServers) {
          seeded[`${sv.id}:containers`] = mk2(demoContainers)
          seeded[`${sv.id}:composeStacks`] = mk2(demoStacks)
        }
        setCache(seeded); cacheRef.current = seeded
      }
      setServerId(demoServers[0].id)
      return
    }
    // 访客不等 loading 立即预置；已登录仍等真实列表确认为空才注入
    if ((!user ? true : !loading) && !servers.length && !demoSeeded.current) {
      demoSeeded.current = true
      const seeded = demoCache()
      setServers(demoServers)
      setCache(seeded); cacheRef.current = seeded
      setServerId(demoServers[0].id)
      setLoading(false)
      useTourStore.getState().setDemoActive(true)
    }
    if (demoSeeded.current) useTourStore.getState().setDemoActive(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourDemo, loading, servers.length, serverId])

  // 切服务器/页签：走缓存，未命中才拉；同时预加载另一页签供概览数字
  useEffect(() => {
    if (!serverId) return
    void loadTab(serverId, tab).then(() => preloadOtherTab(serverId, tab))
  }, [serverId, tab, loadTab, preloadOtherTab])

  // 15 秒自动刷新（页面可见且无写操作进行中）
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && serverIdRef.current && serverIdRef.current > 0 && !busyRef.current)
        void loadTab(serverIdRef.current, tabRef.current, true, true)
    }, 15000)
    return () => clearInterval(t)
  }, [loadTab])

  async function refreshTab() {
    if (!serverId || serverId < 0) return // 演示数据不打后端
    const state = await loadTab(serverId, tab, true)
    if (tab === 'composeStacks' && state && !state.error)
      toast(`已重扫，发现 ${state.rows.length} 个 Compose 栈`)
  }
  const [detailTarget, setDetailTarget] = useState<
    { kind: 'stack' | 'container'; stack?: ComposeStackRow; container?: ContainerRow } | null>(null)
  const [editorState, setEditorState] = useState<{ mode: 'edit' | 'create'; stack?: ComposeStackRow } | null>(null)
  const [logsTarget, setLogsTarget] = useState<ContainerRow | null>(null)
  const [terminalTarget, setTerminalTarget] = useState<ContainerRow | null>(null)
  const [bellTarget, setBellTarget] = useState<{ key: string; name: string } | null>(null)

  /** 有 SSH 通道：ssh 型或 TCP+TLS 另填了 SSH 用户（编辑/新建/部署 Compose 靠它） */
  const hasSsh = useMemo(() => {
    const s = selectedServer
    if (!s || s.connType === 'agent') return false
    return s.connType === 'ssh' || (!!s.sshUser && (!!s.hasSecret || s.authType === 'none'))
  }, [selectedServer])
  const isAgent = selectedServer?.connType === 'agent'
  const agentWriteCap = current?.agentDockerWrite ?? selectedServer?.agentDockerWrite ?? false
  const agentTermCap = current?.agentTerminal ?? selectedServer?.agentTerminal ?? false
  /** Compose 编辑/新建/部署通道：SSH，或 Agent 且 Docker 写能力已开 */
  const canCompose = hasSsh || (isAgent && agentWriteCap)
  const AGENT_WRITE_HINT = '未开启 Docker 写能力：个人中心编辑该服务器，打开「Docker 写」后可用'
  const AGENT_TERM_HINT = '未开启终端能力：个人中心编辑该服务器，打开「终端」后可用'
  const SSH_HINT = '需补 SSH：个人中心编辑服务器填 SSH 用户'

  async function onEditorDone(_res: unknown, sid: number) {
    setCache((c) => {
      const next = { ...c }
      delete next[`${sid}:composeStacks`]
      delete next[`${sid}:containers`]
      cacheRef.current = next
      return next
    })
    if (sid !== serverId) setServerId(sid)
    setTab('composeStacks')
    await loadTab(sid, 'composeStacks', true, true)
  }

  const isContainerRow = (_r: ContainerRow | ComposeStackRow): _r is ContainerRow => tab === 'containers'
  const rowName = (r: ContainerRow | ComposeStackRow) => r.name || '未命名'
  const rowSub = (r: ContainerRow | ComposeStackRow) =>
    isContainerRow(r)
      ? [r.image, r.compose ? `Compose ${r.compose.project}${r.compose.service ? `/${r.compose.service}` : ''}` : '']
          .filter(Boolean).join(' · ')
      : [(r as ComposeStackRow).workingDir, ((r as ComposeStackRow).services ?? []).join(', ')].filter(Boolean).join(' · ')
  const rowState = (r: ContainerRow | ComposeStackRow) => {
    if (!isContainerRow(r)) return (r as ComposeStackRow).status || ((r as ComposeStackRow).deployable ? '可部署' : '仅发现')
    const health = /unhealthy/i.test(r.status ?? '') ? ' · unhealthy'
      : /\(healthy\)/i.test(r.status ?? '') ? ' · healthy'
      : /health: starting/i.test(r.status ?? '') ? ' · starting' : ''
    return r.state ? `${r.state}${health}` : (r.status || '')
  }
  const isRunning = (r: ContainerRow | ComposeStackRow) =>
    isContainerRow(r) ? /running|up|healthy/i.test(`${r.state ?? ''} ${r.status ?? ''}`) : false
  const stateKind = (r: ContainerRow | ComposeStackRow): StateKind => {
    if (!isContainerRow(r)) return (r as ComposeStackRow).runningCount ? 'ok' : 'off'
    const s = `${r.state ?? ''} ${r.status ?? ''}`.toLowerCase()
    if (/unhealthy|restarting|dead|removing/.test(s)) return 'bad'
    if (/paused|created/.test(s)) return 'warn'
    if (/running|up|healthy/.test(s)) return 'ok'
    return 'off'
  }

  // ---- 写操作：确认弹窗 + 操作日志 + 状态轮询 ----
  interface ConfirmState {
    title: string; body: string; label: string; danger: boolean; key: string
    logTitle: string; containerId?: string; expectRunning?: boolean
    run: (log: (line: string) => void) => Promise<void>
  }
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null)
  const [deployPull, setDeployPull] = useState(false)
  const deployPullRef = useRef(false)
  deployPullRef.current = deployPull
  const [opLog, setOpLog] = useState<OpLogState | null>(null)
  const opLogTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const stopOpLogPoll = () => { if (opLogTimer.current) { clearInterval(opLogTimer.current); opLogTimer.current = null } }
  useEffect(() => stopOpLogPoll, [])

  const actionLabels: Record<ContainerAction, string> = { start: '启动', stop: '停止', restart: '重启' }
  function askContainerAction(c: ContainerRow, action: ContainerAction) {
    if (!serverId || busyRef.current) return
    const sid = serverId
    setConfirmState({
      title: `${actionLabels[action]}容器？`,
      body: `将在服务器「${selectedServer?.name}」上${actionLabels[action]}容器「${c.name}」` +
        (action === 'stop' ? '，容器内服务将中断。' : action === 'restart' ? '，服务会短暂中断。' : '。') +
        '此操作会记入审计日志。',
      label: `确认${actionLabels[action]}`,
      danger: action !== 'start',
      key: `${c.id}:${action}`,
      logTitle: `${actionLabels[action]}容器 · ${c.name}`,
      containerId: c.id, expectRunning: action !== 'stop',
      run: async (log) => {
        log(`正在${actionLabels[action]}容器「${c.name}」…`)
        await opsApi.containerAction(c.id, action, sid)
        log(`✓ ${actionLabels[action]}指令已完成，正在确认状态…`)
        toast(`容器「${c.name}」已${actionLabels[action]}`)
      },
    })
  }
  function askDeploy(s: ComposeStackRow) {
    if (!serverId || busyRef.current || s.id == null) return
    const sid = serverId
    setDeployPull(false)
    setConfirmState({
      title: '部署 Compose 栈？',
      body: `将在服务器「${selectedServer?.name}」的 ${s.workingDir} 执行 docker compose up -d 部署「${s.name}」。` +
        (!canCompose
          ? `注意：${isAgent ? AGENT_WRITE_HINT : SSH_HINT}，否则部署会被服务端拒绝。`
          : '部署可能需要数十秒到数分钟，请勿重复点击。此操作会记入审计日志。'),
      label: '确认部署',
      danger: false,
      key: `deploy:${s.id}`,
      logTitle: `部署 Compose 栈 · ${s.name}`,
      run: async (log) => {
        log(`正在 ${s.workingDir} 执行 docker compose ${deployPullRef.current ? 'pull && ' : ''}up -d …（可能需要数十秒）`)
        const res = await opsApi.composeDeploy(s.id!, sid, deployPullRef.current)
        log(res.output || '（无输出）')
        log('✓ 部署完成')
        toast(`Compose 栈「${res.name}」部署完成`)
      },
    })
  }

  async function refreshUntilStable(sid: number, t: Tab, containerId?: string, expectRunning?: boolean) {
    for (let i = 0; i < 8; i++) {
      const state = await loadTab(sid, t, true, true)
      if (!containerId || expectRunning == null) return
      const row = (state?.rows as ContainerRow[] | undefined)?.find((r) => r.id === containerId)
      if (row) {
        const running = /running|up|healthy/i.test(`${row.state ?? ''} ${row.status ?? ''}`)
        if (running === expectRunning) return
      }
      await new Promise((r) => setTimeout(r, 1500))
    }
  }

  async function runConfirm() {
    if (!confirmState || busyRef.current || !serverId) return
    const cs = confirmState
    const sid = serverId
    const t = tab
    busyRef.current = cs.key
    setActionBusyKey(cs.key)
    setConfirmState(null)
    setOpLog({ title: cs.logTitle, lines: [], running: true, ok: null })
    const log = (line: string) =>
      setOpLog((prev) => (prev ? { ...prev, lines: [...prev.lines, ...line.split('\n')] } : prev))
    // 容器操作期间轮询容器日志尾部，实时追加（去重：只追加新增行）
    const seenLogs = new Set<string>()
    if (cs.containerId) {
      const cid = cs.containerId
      const pollLogs = async () => {
        try {
          const res = await opsApi.containerLogs(cid, sid, 30)
          const fresh = (res.lines ?? []).filter((l) => l && !seenLogs.has(l))
          fresh.forEach((l) => seenLogs.add(l))
          if (fresh.length) log(fresh.join('\n'))
        } catch { /* 容器停止时日志接口可能失败，忽略 */ }
      }
      void pollLogs()
      opLogTimer.current = setInterval(pollLogs, 2000)
    }
    try {
      await cs.run(log)
      await refreshUntilStable(sid, t, cs.containerId, cs.expectRunning)
      if (!cs.containerId) await loadTab(sid, t, true, true)
      log('✓ 状态已刷新')
      setOpLog((prev) => (prev ? { ...prev, running: false, ok: true } : prev))
    } catch (e) {
      const msg = opsFriendlyError(e instanceof ApiError ? e.code : undefined, errMsg(e, '操作失败'))
      log(`✗ ${msg}`)
      toast(msg, 'error')
      setOpLog((prev) => (prev ? { ...prev, running: false, ok: false } : prev))
      await loadTab(sid, t, true, true).catch(() => undefined)
    } finally {
      stopOpLogPoll()
      busyRef.current = ''
      setActionBusyKey('')
    }
  }

  const deployTitle = (r: ComposeStackRow): string => {
    if (isAgent && !agentWriteCap) return AGENT_WRITE_HINT
    if (!canCompose) return `${SSH_HINT}（及凭据）后即可部署；Docker TCP+TLS 只能操作容器`
    if (writeEnabled === false) return '写操作已被 nav 服务端全局禁用'
    if (!r.workingDir) return '该栈没有工作目录（仅 labels 发现），无法部署'
    if (r.deployable === false) return '该栈目录不在扫描目录内：个人中心编辑该服务器，把目录加进「Compose 扫描目录」'
    return '执行 docker compose up -d 部署该栈'
  }
  const editTitle = (r: ComposeStackRow): string => {
    if (isAgent && !agentWriteCap) return AGENT_WRITE_HINT
    if (!canCompose) return `${SSH_HINT}（及凭据）后即可编辑；Docker TCP+TLS 只能操作容器`
    if (writeEnabled === false) return '写操作已被 nav 服务端全局禁用'
    if (r.id == null || !r.workingDir) return '该栈没有工作目录（仅 labels 发现），无法编辑文件'
    if (r.editable === false) return '该栈目录不在扫描目录内：个人中心编辑该服务器，把目录加进「Compose 扫描目录」'
    return '编辑 compose 文件与 .env（保存前自动备份）'
  }
  const createTitle = isAgent && !agentWriteCap
    ? AGENT_WRITE_HINT
    : !canCompose
      ? `${SSH_HINT}（及凭据）后即可新建栈；Docker TCP+TLS 只能操作容器`
      : writeEnabled === false ? '写操作已被 nav 服务端全局禁用' : '在该服务器上新建 Compose 栈（目录+compose.yml+.env）'
  const containerWriteTitle = isAgent && !agentWriteCap
    ? AGENT_WRITE_HINT
    : writeEnabled === false ? '写操作已被 nav 服务端全局禁用' : ''

  // 概览数字（静态长框一行，框内无动画）
  const containersCache = serverId ? cache[`${serverId}:containers`] : undefined
  const stacksCache = serverId ? cache[`${serverId}:composeStacks`] : undefined
  const runningCount = (containersCache?.rows as ContainerRow[] | undefined)
    ?.filter((r) => /running|up|healthy/i.test(`${r.state ?? ''} ${r.status ?? ''}`)).length
  const abnormalCount = (containersCache?.rows as ContainerRow[] | undefined)
    ?.filter((r) => /unhealthy|restarting|dead/i.test(`${r.state ?? ''} ${r.status ?? ''}`)).length


  /** 容器端口访问：服务器 IP/域名 + 映射端口，新标签打开 */
  const portLinks = (r: ContainerRow) => {
    const seen = new Set<string>()
    return (r.ports ?? []).filter((p) => {
      if (!p.publicPort) return false
      const k = `${p.publicPort}/${p.type || 'tcp'}`
      if (seen.has(k)) return false
      seen.add(k); return true
    }).sort((a, b) => (a.publicPort ?? 0) - (b.publicPort ?? 0))
  }
  const portUrl = (publicPort: number, bindIp?: string | null) => {
    let host = (selectedServer?.host || selectedServer?.dockerHost || '').trim()
      .replace(/^https?:\/\//i, '').split('/')[0].split(':')[0]
    if (!host && bindIp && !['0.0.0.0', '::', '127.0.0.1', '::1'].includes(bindIp)) host = bindIp
    if (!host) return null
    const h = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
    return `${publicPort === 443 || publicPort === 8443 ? 'https' : 'http'}://${h}:${publicPort}`
  }
  const actionBtnCls = 'h-[26px] min-w-0 flex-1 gap-[2px] px-1 text-[12.5px] whitespace-nowrap'
  const renderRow = (r: ContainerRow | ComposeStackRow, i: number) => (
    <motion.article
      key={String((r as ContainerRow).id ?? r.name ?? i)}
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 320, damping: 30, delay: Math.min(i, 12) * 0.03 }}
      className={cn('nav-card-surface flex min-w-0 gap-2',
        view === 'card' ? 'flex-col p-[11px]' : 'flex-wrap items-center px-4 py-3 min-[900px]:flex-nowrap')}>
      <div className={cn("flex min-w-0 items-center gap-[9px]", view === 'list' && "min-[900px]:w-[300px] min-[900px]:shrink-0")}>
        <StateDot kind={stateKind(r)} />
        <div className="flex min-w-0 flex-1 flex-col gap-px">
          <strong className="truncate text-[15px]">{rowName(r)}
              {isContainerRow(r) && /healthy|unhealthy|starting/i.test((r as ContainerRow).status ?? '') &&
                <span className="ml-1.5 text-[12.5px] font-normal text-faint">
                  {((r as ContainerRow).status ?? '').match(/healthy|unhealthy|starting/i)?.[0].toLowerCase()}</span>}
            </strong>
          {rowSub(r) && <span className="truncate text-[12.5px] text-muted-foreground">{rowSub(r)}</span>}
        </div>
        {!isContainerRow(r) && !(r as ComposeStackRow).totalCount
          ? <Badge variant="outline" className="border-warn/45 text-warn">未部署</Badge>
          : !isContainerRow(r) && (
            <Badge variant="outline" className={cn((r as ComposeStackRow).runningCount && 'border-ok/45 text-ok')}>
              运行 {(r as ComposeStackRow).runningCount ?? 0}/{(r as ComposeStackRow).totalCount ?? 0}
            </Badge>
          )}
        {rowState(r) && <StateBadge kind={stateKind(r)}>{rowState(r)}</StateBadge>}
        {tab === 'containers' && serverId && (
          <AlertBell bound={!!dockerBindings[`${serverId}:${rowName(r)}`]}
            label={`告警设置 ${rowName(r)}`}
            onClick={() => setBellTarget({ key: `${serverId}:${rowName(r)}`, name: rowName(r) })} />
        )}
      </div>
      {tab === 'containers' && portLinks(r as ContainerRow).length > 0 && (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-container-ports>
          {portLinks(r as ContainerRow).map((p) => {
            const url = (p.type || 'tcp') === 'tcp' ? portUrl(p.publicPort!, p.ip) : null
            const localOnly = p.ip === '127.0.0.1' || p.ip === '::1'
            const label = `${p.publicPort} → ${p.privatePort}${(p.type || 'tcp') !== 'tcp' ? `/${p.type}` : ''}`
            return url && !localOnly ? (
              <Hint key={label} label={`新标签打开 ${url}`}>
                <a href={url} target="_blank" rel="noreferrer" data-port-link={url}
                  className="inline-flex h-[26px] items-center gap-1 rounded-full border border-border bg-surface px-2.5 text-[12.5px] tabular-nums hover:bg-foreground hover:text-background">
                  <ExternalLink className="size-3" />{label}
                </a>
              </Hint>
            ) : (
              <Hint key={label}
                label={localOnly ? '仅绑定本机，外部无法访问' : (p.type || 'tcp') !== 'tcp' ? '非 TCP 端口，浏览器无法打开' : '未配置服务器 IP/域名：个人中心编辑该服务器填写主机'}>
                <span data-port-link=""
                  className="inline-flex h-[26px] items-center rounded-full border border-border px-2.5 text-[12.5px] tabular-nums text-muted-foreground">
                  {label}
                </span>
              </Hint>
            )
          })}
        </div>
      )}
      {tab === 'containers' ? (
        <div className={cn("flex min-w-0 items-center gap-[3px] overflow-hidden", view === 'list' && "w-full min-[900px]:ml-auto min-[900px]:w-[430px] min-[900px]:shrink-0")}>
          <Hint label={containerWriteTitle || undefined}>
            <span className="inline-flex min-w-0 flex-1">
              <Button size="sm" variant="outline"
                disabled={writeEnabled === false || !!actionBusyKey || isRunning(r)}
                onClick={() => askContainerAction(r as ContainerRow, 'start')}
                className={cn(actionBtnCls, 'w-full', 'enabled:border-ok/40 enabled:text-ok enabled:hover:bg-ok/10')}>
                {actionBusyKey === `${(r as ContainerRow).id}:start` ? <Spinner /> : <Play className="size-2.5" />}启动
              </Button>
            </span>
          </Hint>
          <Hint label={containerWriteTitle || undefined}>
            <span className="inline-flex min-w-0 flex-1">
              <Button size="sm" variant="outline"
                disabled={writeEnabled === false || !!actionBusyKey || !isRunning(r)}
                onClick={() => askContainerAction(r as ContainerRow, 'stop')}
                className={cn(actionBtnCls, 'w-full', 'enabled:border-bad/40 enabled:text-bad enabled:hover:bg-bad/10')}>
                {actionBusyKey === `${(r as ContainerRow).id}:stop` ? <Spinner /> : <Square className="size-2.5" />}停止
              </Button>
            </span>
          </Hint>
          <Hint label={containerWriteTitle || undefined}>
            <span className="inline-flex min-w-0 flex-1">
              <Button size="sm" variant="outline"
                disabled={writeEnabled === false || !!actionBusyKey}
                onClick={() => askContainerAction(r as ContainerRow, 'restart')}
                className={cn(actionBtnCls, 'w-full', 'enabled:border-warn/40 enabled:text-warn enabled:hover:bg-warn/10')}>
                {actionBusyKey === `${(r as ContainerRow).id}:restart` ? <Spinner /> : <RotateCw className="size-2.5" />}重启
              </Button>
            </span>
          </Hint>
          <Button size="sm" variant="outline" className={actionBtnCls}
            onClick={() => setDetailTarget({ kind: 'container', container: r as ContainerRow })}><Info className="size-2.5" />详情</Button>
          <Button size="sm" variant="outline" className={actionBtnCls}
            onClick={() => setLogsTarget(r as ContainerRow)}>
            <ScrollText className="size-2.5" />日志
          </Button>
          <Hint label={isAgent && !agentTermCap ? AGENT_TERM_HINT
            : terminalFeature ? '打开容器终端' : '终端功能开关未打开，点开后可开启'}>
            <span className="inline-flex min-w-0 flex-1">
              <Button size="sm" variant="outline" className={cn(actionBtnCls, 'w-full')}
                disabled={!isRunning(r) || (isAgent && !agentTermCap)}
                onClick={() => setTerminalTarget(r as ContainerRow)}>
                <TerminalIcon className="size-2.5" />终端
              </Button>
            </span>
          </Hint>
        </div>
      ) : (
        <div className={cn("flex min-w-0 items-center gap-[3px] overflow-hidden", view === 'list' && "w-full min-[900px]:ml-auto min-[900px]:w-[430px] min-[900px]:shrink-0")}>
          <Button size="sm" variant="outline" className={cn(actionBtnCls, 'flex-none px-2.5')}
            onClick={() => setDetailTarget({ kind: 'stack', stack: r as ComposeStackRow })}><Info className="size-3.5 shrink-0" strokeWidth={2.25} />详情</Button>
          <Hint label={editTitle(r as ComposeStackRow)}><span className="inline-flex shrink-0">
            <Button size="sm" variant="outline" className={actionBtnCls}
              disabled={!canCompose || writeEnabled === false || !!actionBusyKey
                || (r as ComposeStackRow).id == null || !(r as ComposeStackRow).workingDir
                || (r as ComposeStackRow).editable === false}
              onClick={() => setEditorState({ mode: 'edit', stack: r as ComposeStackRow })}>
              <Pencil className="size-3.5 shrink-0" strokeWidth={2.25} />编辑
            </Button>
          </span></Hint>
          {isAgent && !agentWriteCap
            ? <Badge variant="outline" className="shrink-0 border-warn/45 text-warn">需 Docker 写能力</Badge>
            : !canCompose && <Badge variant="outline" className="shrink-0 border-warn/45 text-warn">编辑/部署需 SSH</Badge>}
          <span className="min-w-0 flex-1" />
          <Hint label={deployTitle(r as ComposeStackRow)}><span className="inline-flex shrink-0">
            <Button size="sm" className={actionBtnCls}
              disabled={!canCompose || writeEnabled === false || !!actionBusyKey
                || (r as ComposeStackRow).id == null || !(r as ComposeStackRow).workingDir
                || (r as ComposeStackRow).deployable === false}
              onClick={() => askDeploy(r as ComposeStackRow)}>
              {actionBusyKey === `deploy:${(r as ComposeStackRow).id}` ? <Spinner /> : <Upload className="size-3.5 shrink-0" strokeWidth={2.25} />}部署
            </Button>
          </span></Hint>
        </div>
      )}
    </motion.article>
  )

  return (
    <main className="page">
      <div className="mb-4 flex flex-wrap items-start gap-3">
        <div className="min-w-[220px] flex-1">
          <h1 className="text-[26px] leading-tight font-bold">Docker</h1>
          <h2 className="sr-only">容器与 Compose 栈</h2>
          <p className="mt-1 text-[13.5px] text-muted-foreground">
            {selectedServer
              ? <>{selectedServer.name}{selectedServer.host && <> {selectedServer.host}</>}
                  {isAgent && current && <> · Agent {current.agentOnline ? '在线' : '离线'}</>}
                  {current?.mock && <> · 演示数据</>}</>
              : '容器与 Compose 栈，启停、日志、终端与部署。'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewToggle value={view} onChange={(v) => updateSettings({ dockerView: v })} />
          {servers.length > 0 && (<>
            <Button size="sm" variant="outline" disabled={tabLoading} onClick={() => void refreshTab()}>
              {tabLoading ? <Spinner /> : <RefreshCw className="size-3.5" />}
              {tab === 'composeStacks' ? '刷新重扫' : '刷新'}
            </Button>
            <Hint label={createTitle}><span className="inline-flex shrink-0">
              <Button size="sm" disabled={!canCompose || writeEnabled === false}
                onClick={() => { setTab('composeStacks'); setEditorState({ mode: 'create' }) }}>＋ 新建栈</Button>
            </span></Hint>
          </>)}
        </div>
      </div>

      {!user && checked && !tourDemo ? (
        <StateBox title="登录后查看 Docker">
          <p className="text-muted-foreground">服务器是私有资产，仅本人可见。</p>
          <Button className="mt-2" onClick={() => openLogin('/docker')}>去登录</Button>
        </StateBox>
      ) : loading ? (
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3" aria-label="加载中">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[104px] rounded-[var(--radius)]" />)}
        </div>
      ) : !servers.length ? (
        <StateBox title="还没有开启 Docker 的服务器">
          <p className="text-muted-foreground">在个人中心添加服务器，并勾选 Docker 管理；只勾选监控的服务器不会出现在这里。</p>
          <Button asChild className="mt-2"><Link to="/profile#servers">去个人中心添加服务器</Link></Button>
        </StateBox>
      ) : (
        <>
          <div className="flex min-w-0 flex-wrap gap-1.5" role="group" aria-label="选择服务器">
            {servers.map((sv) => (
              <Button key={sv.id} size="sm" variant={sv.id === serverId ? 'default' : 'outline'}
                aria-pressed={sv.id === serverId} onClick={() => setServerId(sv.id)}
                className="h-8 rounded-md px-3 text-[13.5px]">
                {sv.name}
                <span className={cn('text-[12.5px]', sv.id === serverId ? 'opacity-80' : 'text-faint')}>
                  {sv.host || (sv.connType === 'agent' ? '反连' : '')}
                </span>
              </Button>
            ))}
            <Button asChild size="sm" variant="outline" className="h-8 rounded-md px-3 text-[13.5px]">
              <Link to="/profile#servers">＋ 添加服务器</Link>
            </Button>
          </div>

          <section aria-label="Docker 概览" data-tour="docker" className="nav-card-surface mt-3 px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13.5px] text-muted-foreground">
              <span>容器 <b className="text-[15px] text-foreground tabular-nums">{containersCache?.rows.length ?? '—'}</b>
                {' '}运行 <b className="text-[15px] text-foreground tabular-nums">{runningCount ?? '—'}</b></span>
              <span>Compose 栈 <b className="text-[15px] text-foreground tabular-nums">{stacksCache?.rows.length ?? '—'}</b></span>
              {!!abnormalCount && <span className="font-semibold text-bad">{abnormalCount} 个容器异常</span>}
              <span className="flex-1" />
              <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
                <TabsList aria-label="Docker 页签" className="h-9">
                  <TabsTrigger value="containers" className="rounded-md px-3.5">容器</TabsTrigger>
                  <TabsTrigger value="composeStacks" className="rounded-md px-3.5">Compose 栈</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </section>

          {writeEnabled === false && current && !current.error && (
            <NoticeBanner title="写操作已禁用。"><OpsEnableHint /></NoticeBanner>
          )}
          {tab === 'composeStacks' && selectedServer && !hasSsh && !isAgent && (
            <NoticeBanner title="这台服务器没有 SSH，Compose 编辑/新建/部署暂不可用。">
              Docker TCP+TLS 只能操作容器，读写 compose 文件与执行部署需要 SSH。
              {SSH_HINT}（及凭据）后即可用；容器启停/日志/详情不受影响。
            </NoticeBanner>
          )}
          {tab === 'composeStacks' && isAgent && !agentWriteCap && (
            <NoticeBanner title="Agent 已扫描目录发现 Compose 栈（含未部署）。">
              编辑/新建/部署需 Docker 写能力：个人中心编辑该服务器，打开「Docker 写」后可用；路径限扫描目录内。
            </NoticeBanner>
          )}
          {tab === 'composeStacks' && !!current?.scanDirs?.length && current.capabilities?.scan !== false && (
            <p className="mt-3 text-[13.5px] text-muted-foreground">
              自动扫描目录：{current.scanDirs.join('、')}（限深 4 层，跳过 node_modules/.git），并合并容器 labels；点「刷新重扫」重新扫描。
            </p>
          )}
          {current?.scanNote && <p className="mt-3 text-[13.5px] text-muted-foreground">{current.scanNote}</p>}

          {tabLoading && !current ? (
            <div className="mt-3.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3" aria-label="加载中">
              {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-[92px] rounded-[var(--radius)]" />)}
            </div>
          ) : current?.error ? (
            <div className="mt-3.5">
              <StateBox title={current.code === 'NO_SERVER' ? '尚未添加服务器' : 'Docker 数据暂不可用'}>
                <p className="text-muted-foreground [overflow-wrap:anywhere]">
                  {current.error}{current.code && <span className="text-faint">（{current.code}）</span>}
                </p>
                <Button variant="outline" className="mt-2" onClick={() => serverId && void loadTab(serverId, tab, true)}>重试</Button>
              </StateBox>
            </div>
          ) : current && !current.rows.length ? (
            <div className="mt-3.5">
              <StateBox title={`没有${tab === 'containers' ? '容器' : ' Compose 栈'}`}>
                <p className="max-w-[640px] text-muted-foreground">
                  {tab === 'containers'
                    ? '该服务器当前没有可展示的容器。'
                    : '未发现 Compose 栈：自动扫描 /opt/stacks、/opt、/srv、/home 及服务器设置里的自定义目录（compose.yml/yaml、docker-compose.yml/yaml），并合并容器 labels；确认文件存在后点「刷新重扫」。'}
                </p>
              </StateBox>
            </div>
          ) : current && (
            <div className={cn('mt-3.5',
              view === 'card'
                ? 'grid grid-cols-1 gap-2.5 min-[560px]:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]'
                : 'flex flex-col gap-1.5')}>
              {current.rows.map(renderRow)}
            </div>
          )}
        </>
      )}

      {bellTarget && (
        <AlertBindingModal targetType="docker" targetKey={bellTarget.key} targetName={bellTarget.name}
          onClose={() => setBellTarget(null)}
          onSaved={(b) => setDockerBindings((prev) => {
            const next = { ...prev }
            if (b) next[bellTarget.key] = b
            else delete next[bellTarget.key]
            return next
          })} />
      )}
      {detailTarget && serverId && (
        <OpsDetailModal kind={detailTarget.kind} serverId={serverId} serverHost={selectedServer?.host || selectedServer?.dockerHost || ''}
          stack={detailTarget.stack} container={detailTarget.container}
          onClose={() => setDetailTarget(null)} />
      )}
      {editorState && serverId && (
        <ComposeEditorModal mode={editorState.mode} serverId={serverId} servers={servers}
          stack={editorState.stack} scanDirs={current?.scanDirs}
          onClose={() => setEditorState(null)}
          onDone={(res, sid) => void onEditorDone(res, sid)} />
      )}
      {logsTarget && serverId && (
        <ContainerLogsModal serverId={serverId} containerId={logsTarget.id}
          containerName={logsTarget.name} onClose={() => setLogsTarget(null)} />
      )}
      {terminalTarget && serverId && (
        <Suspense fallback={null}>
          <TerminalModal serverId={serverId} containerId={terminalTarget.id}
            containerName={terminalTarget.name} onClose={() => setTerminalTarget(null)} />
        </Suspense>
      )}
      {confirmState && (
        <ConfirmDialog open title={confirmState.title} body={confirmState.body}
          label={confirmState.label} danger={confirmState.danger} busy={!!actionBusyKey}
          onClose={() => setConfirmState(null)} onConfirm={() => void runConfirm()}>
          {confirmState.key.startsWith('deploy:') && (
            <Label className="font-normal flex cursor-pointer items-center gap-2.5 text-[13.5px]">
              <Checkbox checked={deployPull} disabled={!!actionBusyKey} aria-label="部署前先拉取最新镜像"
                onCheckedChange={(v) => setDeployPull(v === true)} />
              部署前先拉取最新镜像（docker compose pull，可能较慢）
            </Label>
          )}
        </ConfirmDialog>
      )}
      <OpLogDialog log={opLog} onClose={() => setOpLog(null)} />
    </main>
  )
}
