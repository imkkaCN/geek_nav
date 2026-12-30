'use client'
// base: shadcn/ui + animate-ui motion（Tabs/Button/Badge/Progress 原语 + 卡片入场弹簧）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { intlLocale } from '@/utils/datetime'
import { Link } from 'react-router'
import { openLogin } from '@/stores/login'
import { motion, useReducedMotion } from 'motion/react'
import NumberFlow from '@number-flow/react'
import { Info, RefreshCw, TriangleAlert } from 'lucide-react'
import { useAuthStore } from '@/stores/auth'
import { isTourGuestDemo, useTourDemo, useTourStore } from '@/stores/tour'
import { demoMonitorServers } from '@/api/demo'
import { useSettingsStore } from '@/stores/settings'
import {
  opsApi, type MonitorHistoryPoint, type MonitorRange, type MonitorServer,
} from '@/api/ops'
import { ApiError } from '@/api/client'
import type { ServerDto } from '@/api/types'
import { nezhaApi, type AlertBinding } from '@/api/nezha'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/common/hint'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  AlertBell, OpsDialog, Spinner, StateBox, ViewToggle,
} from '@/components/ops/shared'
import AlertBindingModal from '@/components/ops/AlertBindingModal'
import { ServicePanel } from '@/components/ops/MonitorPanels'
import { toast } from '@/components/common/toast'
import { errMsg } from '@/utils/permissions'
import { cn } from '@/lib/utils'

/**
 * 监控页：服务器监控 / 服务监控双 tab（localStorage 记住选择）。
 * 服务器：5 秒轮询、概览一行、卡片/列表、四指标条、CPU 曲线、详情图表（多范围多序列）、
 * SSH 采集、告警铃铛、全局告警、数据保留。服务：检查列表+全局告警。（对齐 Vue MonitorView）
 */
const TAB_KEY = 'geeknav-monitor-tab'
const RANGE_OPTIONS: Array<{ value: MonitorRange; label: string }> = [
  { value: '1h', label: '1h' }, { value: '6h', label: '6h' }, { value: '24h', label: '24h' },
  { value: '7d', label: '7天' }, { value: '30d', label: '30天' }, { value: '1y', label: '1年' },
]

const connLabel = (s: ServerDto) =>
  s.connType === 'agent' ? 'Agent 反连' : s.connType === 'ssh' ? 'SSH'
    : s.connType === 'docker_tcp_tls' ? 'Docker TLS' : '本机 Socket'
const pct = (used?: number | null, total?: number | null) =>
  used != null && total ? Math.round((used / total) * 100) : null
const cpuOf = (s: MonitorServer) => s.metrics?.cpuPct ?? s.metrics?.summary?.cpuPct ?? null
const memOf = (s: MonitorServer) => pct(s.metrics?.memUsedMb, s.metrics?.memTotalMb)
  ?? (s.metrics?.summary?.memPct != null ? Math.round(s.metrics.summary.memPct) : null)
const diskOf = (s: MonitorServer) => pct(s.metrics?.diskUsedMb, s.metrics?.diskTotalMb)
  ?? (s.metrics?.summary?.diskPct != null ? Math.round(s.metrics.summary.diskPct) : null)
const fmtBytes = (mb?: number | null) => mb == null ? '—' : mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`
const fmtShort = (b?: number | null) => b == null ? '—' : b >= 1e9 ? `${(b / 1e9).toFixed(1)}G` : b >= 1e6 ? `${(b / 1e6).toFixed(1)}M` : b >= 1e3 ? `${(b / 1e3).toFixed(1)}K` : `${b}B`
const fmtRate = (bps?: number | null) => bps == null ? '—' : bps >= 1048576 ? `${(bps / 1048576).toFixed(1)} MB/s` : bps >= 1024 ? `${(bps / 1024).toFixed(1)} KB/s` : `${bps} B/s`
const agoOf = (iso?: string | null) => {
  if (!iso) return ''
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  return sec < 60 ? `${sec} 秒前上报` : `${Math.floor(sec / 60)} 分钟前上报`
}
const tagList = (s: MonitorServer) => (s.tags || '').split(',').map((x) => x.trim()).filter(Boolean)
const timeOf = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString(intlLocale(), { hour12: false }) : ''
type SparkRaw = { ts: string | null; cpuPct: number; memPct?: number | null; diskPct?: number | null; load1?: number | null; netRxBps?: number | null; netTxBps?: number | null }
type SparkMetric = 'cpu' | 'mem' | 'disk' | 'net'
const SPARK_TABS: Array<{ v: SparkMetric; l: string }> = [
  { v: 'cpu', l: 'CPU' }, { v: 'mem', l: '内存' }, { v: 'disk', l: '磁盘' }, { v: 'net', l: '网络' },
]
/** 抽稀：分桶取均值，最多 60 点，防点多卡顿；时间取桶末点 */
const downsampleSpark = (raw: MonitorServer['history']): SparkRaw[] => {
  const pts: SparkRaw[] = (raw || []).map((h) =>
    typeof h === 'number' ? { ts: null, cpuPct: h } : h).filter((x) => Number.isFinite(x.cpuPct))
  if (pts.length <= 60) return pts
  const out: SparkRaw[] = []
  const size = pts.length / 60
  const avg = (b: SparkRaw[], k: keyof SparkRaw) => {
    const v = b.map((x) => x[k]).filter((x): x is number => typeof x === 'number')
    return v.length ? v.reduce((a, c) => a + c, 0) / v.length : null
  }
  for (let i = 0; i < 60; i++) {
    const b = pts.slice(Math.floor(i * size), Math.floor((i + 1) * size))
    if (b.length) out.push({
      ts: b[b.length - 1].ts, cpuPct: avg(b, 'cpuPct') ?? 0, memPct: avg(b, 'memPct'),
      diskPct: avg(b, 'diskPct'), load1: avg(b, 'load1'), netRxBps: avg(b, 'netRxBps'), netTxBps: avg(b, 'netTxBps'),
    })
  }
  return out
}

/** 卡片内折线：CPU/内存/磁盘/网络切换，点/滑动看数值，纵向滚动不拦截 */
function Sparkline({ history }: { history: MonitorServer['history'] }) {
  const pts = useMemo(() => downsampleSpark(history), [history])
  const [metric, setMetric] = useState<SparkMetric>('cpu')
  const [active, setActive] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  if (pts.length < 3) return null
  const W = 300, H = 44, PAD = 3
  const seriesDef: Array<{ name: string; color: string; vals: (number | null)[]; fmt: (v: number) => string }> =
    metric === 'net'
      ? [
          { name: '下载', color: 'var(--foreground)', vals: pts.map((p) => p.netRxBps ?? null), fmt: fmtRate },
          { name: '上传', color: '#737373', vals: pts.map((p) => p.netTxBps ?? null), fmt: fmtRate },
        ]
      : [{
          name: SPARK_TABS.find((x) => x.v === metric)!.l, color: 'var(--brand)',
          vals: pts.map((p) => metric === 'cpu' ? p.cpuPct : metric === 'mem' ? (p.memPct ?? null) : (p.diskPct ?? null)),
          fmt: (v: number) => `${v.toFixed(1)}%`,
        }]
  const max = metric === 'net'
    ? Math.max(1, ...seriesDef.flatMap((s) => s.vals.map((v) => v ?? 0))) * 1.15 : 100
  const xyOf = (vals: (number | null)[]) => vals.map((v, i) => v == null ? null : [
    PAD + (i / (pts.length - 1)) * (W - PAD * 2),
    H - 4 - (Math.min(Math.max(v, 0), max) / max) * (H - 10),
  ] as const)
  const pick = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r || !r.width) return
    const ratio = Math.min(1, Math.max(0, (clientX - r.left) / r.width))
    setActive(Math.round(ratio * (pts.length - 1)))
  }
  const a = active != null ? pts[active] : null
  const ax = active != null ? ((PAD + (active / (pts.length - 1)) * (W - PAD * 2)) / W) * 100 : 0
  return (
    <div className="mt-2">
      <div className="mb-1 flex gap-1" role="tablist" aria-label="折线指标">
        {SPARK_TABS.map((x) => (
          <Button key={x.v} type="button" variant="ghost" size="xs" role="tab" aria-selected={metric === x.v}
            data-spark-metric={x.v}
            className={cn('hit-44 rounded-md px-2 py-0.5 text-[12.5px]',
              metric === x.v ? 'bg-foreground font-semibold text-background hover:bg-foreground hover:text-background' : 'text-muted-foreground hover:text-foreground')}
            onClick={() => { setMetric(x.v); setActive(null) }}>{x.l}</Button>
        ))}
        <span className="flex-1" />
        {metric === 'net' && (
          <span className="text-[12.5px] text-faint">
            <i aria-hidden className="mr-1 inline-block h-[3px] w-3 rounded-sm align-middle" style={{ background: 'var(--foreground)' }} />下载
            <i aria-hidden className="mx-1 ml-2 inline-block h-[3px] w-3 rounded-sm align-middle" style={{ background: '#737373' }} />上传
          </span>
        )}
      </div>
      <div ref={ref} data-sparkline={pts.length} data-spark-active-metric={metric}
        role="img" aria-label={`${SPARK_TABS.find((x) => x.v === metric)!.l} 历史曲线，可滑动查看数值`}
        className="relative h-[52px] w-full touch-pan-y select-none"
        onPointerDown={(e) => pick(e.clientX)}
        onPointerMove={(e) => { if (e.buttons || e.pointerType === 'mouse') pick(e.clientX) }}
        onPointerLeave={() => setActive(null)}>
        <svg className="block h-full w-full" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          {seriesDef.map((s, si) => {
            const xy = xyOf(s.vals)
            const line = xy.filter((p): p is readonly [number, number] => !!p).map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
            return (
              <g key={s.name}>
                {si === 0 && <polygon fill={s.color} opacity="0.12" points={`${PAD},${H} ${line} ${W - PAD},${H}`} />}
                <polyline fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" points={line} />
                {active != null && xy[active] && (
                  <circle cx={xy[active]![0]} cy={xy[active]![1]} r="3.5" fill={s.color} stroke="var(--background)" strokeWidth="1.5" />
                )}
              </g>
            )
          })}
          {active != null && (
            <line x1={PAD + (active / (pts.length - 1)) * (W - PAD * 2)} x2={PAD + (active / (pts.length - 1)) * (W - PAD * 2)}
              y1="0" y2={H} stroke="var(--faint)" strokeWidth="1" />
          )}
        </svg>
        {a && (
          <span data-spark-tooltip className="pointer-events-none absolute -top-1 z-10 -translate-x-1/2 rounded-md border border-border bg-popover px-2 py-1 text-[12.5px] whitespace-nowrap shadow-md"
            style={{ left: `${Math.min(84, Math.max(16, ax))}%` }}>
            {seriesDef.map((s) => {
              const v = s.vals[active!]
              return <span key={s.name} className="mr-2 last:mr-0">{s.name} <b className="tabular-nums">{v == null ? '—' : s.fmt(v)}</b></span>
            })}
            {a.ts && <span className="text-faint"> · {timeOf(a.ts)}</span>}
          </span>
        )}
      </div>
    </div>
  )
}

export default function MonitorPage() {
  const user = useAuthStore((s) => s.user)
  const tourDemo = useTourDemo()
  const checked = useAuthStore((s) => s.checked)
  const view = useSettingsStore((s) => s.monitorView)
  const updateSettings = useSettingsStore((s) => s.update)
  const reduceMotion = useReducedMotion()

  // 引导访客演示：首帧同步预置，不等 fetch、不闪骨架
  const [guestDemo] = useState(isTourGuestDemo)
  const [tab, setTab] = useState<'server' | 'service'>(() =>
    guestDemo ? 'server' : (localStorage.getItem(TAB_KEY) === 'service' ? 'service' : 'server'))
  const [servers, setServers] = useState<MonitorServer[]>(() => (guestDemo ? demoMonitorServers : []))
  const [loading, setLoading] = useState(!guestDemo)
  const [loadError, setLoadError] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')
  const [collecting, setCollecting] = useState<number | null>(null)
  const [serverBindings, setServerBindings] = useState<Record<string, AlertBinding>>({})
  const [bellTarget, setBellTarget] = useState<{ id: number; name: string } | null>(null)
  const serversRef = useRef(servers)
  serversRef.current = servers
  const tabRef = useRef(tab)
  tabRef.current = tab
  const userId = user?.id

  const demoSeededRef = useRef(guestDemo)
  const loadBindings = useCallback(async () => {
    if (!userId) { setServerBindings({}); return }
    try {
      const list = await nezhaApi.bindings.list()
      setServerBindings(Object.fromEntries(
        list.filter((b) => b.targetType === 'server' && b.enabled).map((b) => [b.targetKey, b])))
    } catch { /* 铃铛状态加载失败不打扰主列表 */ }
  }, [userId])

  const load = useCallback(async (silent = false) => {
    if (demoSeededRef.current) return serversRef.current // 演示已预置，不打后端
    if (!silent) setLoading(true)
    setLoadError('')
    try {
      if (!userId) { setServers([]); return [] }
      const res = await opsApi.monitorServers()
      setServers(res.servers)
      setUpdatedAt(new Date().toLocaleTimeString(intlLocale(), { hour12: false }))
      return res.servers
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setServers([])
      else if (!silent) setLoadError(errMsg(e, '服务器列表加载失败'))
      return serversRef.current
    } finally { if (!silent) setLoading(false) }
  }, [userId])

  useEffect(() => { void load(); void loadBindings() }, [load, loadBindings])
  // 引导演示：未登录/无服务器时注入演示监控数据，结束恢复
  useEffect(() => {
    if (!tourDemo) {
      if (demoSeededRef.current) {
        demoSeededRef.current = false
        useTourStore.getState().setDemoActive(false)
        setServers([]); void load()
      }
      return
    }
    // 访客不等 loading 立即预置；已登录仍等真实列表确认为空才注入
    if ((!user ? true : !loading) && !servers.length && !demoSeededRef.current) {
      demoSeededRef.current = true
      setTab('server')
      setServers(demoMonitorServers)
      setLoadError('')
      setLoading(false)
      setUpdatedAt(new Date().toLocaleTimeString(intlLocale(), { hour12: false }))
      useTourStore.getState().setDemoActive(true)
    }
    if (demoSeededRef.current) useTourStore.getState().setDemoActive(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourDemo, loading, servers.length])
  useEffect(() => {
    localStorage.setItem(TAB_KEY, tab)
    if (tab === 'server') void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  // 实时：5 秒轮询；SSH 型数据超 60 秒自动采集一次（节流防并发）
  const autoCollecting = useRef(new Set<number>())
  const lastAutoCollect = useRef(new Map<number, number>())
  useEffect(() => {
    const tick = async () => {
      if (demoSeededRef.current) return // 演示数据不被轮询冲掉
      const list = await load(true)
      for (const s of list) {
        const stale = !s.metrics?.ts || Date.now() - new Date(s.metrics.ts).getTime() > 60000
        const cooled = Date.now() - (lastAutoCollect.current.get(s.id) || 0) > 60000
        if (stale && cooled && s.connType !== 'agent' && (s.connType === 'ssh' || s.sshUser)
          && !autoCollecting.current.has(s.id)) {
          autoCollecting.current.add(s.id)
          lastAutoCollect.current.set(s.id, Date.now())
          opsApi.collectMetrics(s.id).then(() => load(true)).catch(() => undefined)
            .finally(() => autoCollecting.current.delete(s.id))
        }
      }
    }
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && tabRef.current === 'server') void tick()
    }, 5000)
    return () => clearInterval(t)
  }, [load])

  async function collect(s: MonitorServer) {
    setCollecting(s.id)
    try {
      await opsApi.collectMetrics(s.id)
      await load(true)
      toast('采集完成')
    } catch (e) { toast(errMsg(e, '采集失败'), 'error') } finally { setCollecting(null) }
  }

  const onlineCount = servers.filter((s) => s.online).length
  const avgOf = (fn: (s: MonitorServer) => number | null) => {
    const v = servers.filter((s) => s.online).map(fn).filter((x): x is number => x != null)
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null
  }
  const hotCount = servers.filter((s) => s.online
    && [cpuOf(s), memOf(s), diskOf(s)].some((v) => (v ?? 0) >= 85)).length

  // ---- 历史折线图 ----
  const [chartServer, setChartServer] = useState<MonitorServer | null>(null)
  const [chartRange, setChartRange] = useState<MonitorRange>('1h')
  const [chartData, setChartData] = useState<MonitorHistoryPoint[]>([])
  const [chartLoading, setChartLoading] = useState(false)
  const [chartActive, setChartActive] = useState<number | null>(null)
  const chartRef = useRef<HTMLDivElement>(null)
  const loadChart = useCallback(async (server: MonitorServer, range: MonitorRange) => {
    setChartLoading(true)
    try { setChartData((await opsApi.monitorMetrics(server.id, range)).history || []) }
    catch (e) { toast(errMsg(e, '历史数据加载失败'), 'error') } finally { setChartLoading(false) }
  }, [])
  function openChart(s: MonitorServer) {
    setChartServer(s); setChartActive(null)
    void loadChart(s, chartRange)
  }
  const series = useMemo(() => {
    const d = chartData
    const mk = (name: string, color: string, fn: (h: MonitorHistoryPoint) => number | null, max = 100) => {
      const vals = d.map(fn)
      const pts = vals.map((v, i) => v == null ? null
        : `${(i / Math.max(d.length - 1, 1) * 640).toFixed(1)},${(190 - Math.min(v / max, 1) * 180).toFixed(1)}`)
        .filter(Boolean).join(' ')
      const last = [...vals].reverse().find((v) => v != null)
      return { name, color, pts, vals, fmt: (v: number) => `${Math.round(v * 10) / 10}${max === 100 ? '%' : ''}`, last: last == null ? '—' : `${Math.round(last * 10) / 10}${max === 100 ? '%' : ''}` }
    }
    const loadMax = Math.max(1, ...d.map((h) => h.load1 ?? 0)) * 1.2
    const rate = (key: 'netRxBytes' | 'netTxBytes') => d.map((h, i) => {
      if (i === 0 || h[key] == null || d[i - 1][key] == null) return null
      const dt = (new Date(h.ts).getTime() - new Date(d[i - 1].ts).getTime()) / 1000
      return dt > 0 && h[key]! >= d[i - 1][key]! ? (h[key]! - d[i - 1][key]!) / dt / 1024 : null
    })
    const rx = rate('netRxBytes'), tx = rate('netTxBytes')
    const netMax = Math.max(1, ...[...rx, ...tx].map((v) => v ?? 0)) * 1.2
    const mkN = (name: string, color: string, vals: (number | null)[]) => ({
      name, color, vals, fmt: (v: number) => `${Math.round(v * 10) / 10} KB/s`,
      pts: vals.map((v, i) => v == null ? null
        : `${(i / Math.max(d.length - 1, 1) * 640).toFixed(1)},${(190 - Math.min(v / netMax, 1) * 180).toFixed(1)}`)
        .filter(Boolean).join(' '),
      last: (() => {
        const v = [...vals].reverse().find((x) => x != null)
        return v == null ? '—' : `${Math.round(v * 10) / 10} KB/s`
      })(),
    })
    return [
      mk('CPU', '#a3a3a3', (h) => h.cpuPct ?? null),
      mk('内存', '#22d3ee', (h) => pct(h.memUsedMb, h.memTotalMb)),
      mk('磁盘', '#34d399', (h) => pct(h.diskUsedMb, h.diskTotalMb)),
      mk('负载', '#f59e0b', (h) => h.load1 ?? null, loadMax),
      mkN('下载', '#38bdf8', rx),
      mkN('上传', '#f472b6', tx),
    ]
  }, [chartData])
  const chartTimes = useMemo(() => {
    const d = chartData
    if (!d.length) return []
    const longRange = chartRange === '7d' || chartRange === '30d' || chartRange === '1y'
    const f = (iso: string) => longRange
      ? new Date(iso).toLocaleDateString(intlLocale(), { month: 'numeric', day: 'numeric' })
      : new Date(iso).toLocaleTimeString(intlLocale(), { hour12: false, hour: '2-digit', minute: '2-digit' })
    return [f(d[0].ts), f(d[Math.floor(d.length / 2)].ts), f(d[d.length - 1].ts)]
  }, [chartData, chartRange])

  const meter = (value: number | null) => (
    <Progress value={Math.min(value || 0, 100)} aria-label="使用率"
      className={cn('my-1 h-1.5 bg-surface [&_[data-slot=progress-indicator]]:bg-gradient-to-r [&_[data-slot=progress-indicator]]:from-foreground [&_[data-slot=progress-indicator]]:to-muted-foreground',
        (value ?? 0) >= 85 && '[&_[data-slot=progress-indicator]]:from-warn [&_[data-slot=progress-indicator]]:to-bad')} />
  )
  const stat = (label: string, value: string, bar: number | null, sub: string, subTitle?: string,
    flow?: { value: number; suffix: string; decimals?: number }) => (
    <div className="min-w-0">
      <div className="text-[12.5px] text-faint">{label}</div>
      <div className="text-[20px] leading-[1.25] font-bold tabular-nums">
        {flow
          ? <NumberFlow value={flow.value} suffix={flow.suffix}
              format={{ minimumFractionDigits: flow.decimals ?? 0, maximumFractionDigits: flow.decimals ?? 0 }}
              animated={!reduceMotion} respectMotionPreference />
          : value}
      </div>
      {bar == null ? <div className="my-1 h-1.5" /> : meter(bar)}
      <Hint label={subTitle || sub}>
        <div className="truncate text-[12.5px] text-faint">{sub}</div>
      </Hint>
    </div>
  )

  const renderServer = (s: MonitorServer, i: number) => (
    <motion.article key={s.id}
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 320, damping: 30, delay: Math.min(i, 10) * 0.03 }}
      className={cn('nav-card-surface overflow-hidden',
        view === 'list' && 'min-[761px]:grid min-[761px]:grid-cols-[250px_1fr] min-[761px]:items-center')}>
      <div className={cn('flex min-h-12 flex-wrap items-center gap-2 px-3.5 py-2.5',
        view === 'list' && 'min-[761px]:flex-wrap')}>
        <span className="min-w-0 truncate whitespace-nowrap">
          <span className="text-[15px] font-bold">{s.name}</span>
          <span className="text-[12.5px] text-faint"> {s.host || (s.connType === 'agent' ? 'agent 反连' : '本机')}</span>
        </span>
        <Badge variant="outline" className={cn('text-muted-foreground',
          s.connType === 'docker_socket' && 'border-ok/55 text-ok')}>{connLabel(s)}</Badge>
        {tagList(s).map((t) => (
          <Badge key={t} variant="outline" className="border-primary/45 text-primary">{t}</Badge>
        ))}
        {!s.online && s.metrics && <span className="text-[13.5px] whitespace-nowrap text-muted-foreground">离线</span>}
        <span className="flex-1" />
        <AlertBell bound={!!serverBindings[String(s.id)]} label={`告警设置 ${s.name}`}
          onClick={() => setBellTarget({ id: s.id, name: s.name })} />
      </div>
      <div className={cn('border-t border-border px-3.5 pt-2.5 pb-3',
        view === 'list' && 'min-[761px]:border-t-0 min-[761px]:border-l min-[761px]:py-2')}>
        {s.metrics ? <>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5 min-[641px]:grid-cols-4">
            {stat('CPU', cpuOf(s) == null ? '—' : `${Math.round(cpuOf(s)! * 10) / 10}%`,
              cpuOf(s), `负载 ${s.metrics.load1 ?? '—'}`, undefined,
              cpuOf(s) == null ? undefined : { value: Math.round(cpuOf(s)! * 10) / 10, suffix: '%', decimals: 1 })}
            {stat('内存', memOf(s) == null ? '—' : `${memOf(s)}%`, memOf(s),
              `${fmtBytes(s.metrics.memUsedMb)} / ${fmtBytes(s.metrics.memTotalMb)}`, undefined,
              memOf(s) == null ? undefined : { value: memOf(s)!, suffix: '%' })}
            {stat('磁盘', diskOf(s) == null ? '—' : `${diskOf(s)}%`, diskOf(s),
              `${fmtBytes(s.metrics.diskUsedMb)} / ${fmtBytes(s.metrics.diskTotalMb)}`, undefined,
              diskOf(s) == null ? undefined : { value: diskOf(s)!, suffix: '%' })}
            {stat('运行时间', s.metrics.uptimeSec ? `${Math.floor(s.metrics.uptimeSec / 86400)} 天` : '—', null,
              `收 ${fmtShort(s.metrics.netRxBytes)} · 发 ${fmtShort(s.metrics.netTxBytes)}` +
              (s.metrics.containerRunning != null
                ? ` · 容器 ${s.metrics.containerRunning}/${s.metrics.containerTotal ?? '—'}` : ''),
              '累计流量')}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12.5px] text-muted-foreground">
            <span>↓ 下载 <b className="text-foreground tabular-nums">{fmtRate(s.metrics.netRxBps)}</b></span>
            <span>↑ 上传 <b className="text-foreground tabular-nums">{fmtRate(s.metrics.netTxBps)}</b></span>
            <span className="text-faint">累计 收 {fmtShort(s.metrics.netRxBytes)} · 发 {fmtShort(s.metrics.netTxBytes)}</span>
            <span className="flex-1" />
            <span className="text-faint">{agoOf(s.metrics.ts)}</span>
          </div>
          <Sparkline history={s.history} />
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12.5px] text-faint">
            <Badge variant="outline" className={s.online ? 'border-ok/55 text-ok' : 'border-bad/55 text-bad'}>
              {s.online ? '在线' : '离线（数据过期）'}
            </Badge>
            <span>{s.metrics.hostname || s.host}</span><span>·</span>
            <span>{timeOf(s.metrics.ts)}</span>
            <span className="flex-1" />
            {s.connType !== 'agent' && (s.connType === 'ssh' || s.sshUser) && (
              <Button size="sm" variant="ghost" className="h-[30px] px-1.5 text-[12.5px]"
                disabled={collecting === s.id} onClick={() => void collect(s)}>
                {collecting === s.id && <Spinner />}{collecting === s.id ? '采集中…' : 'SSH 采集'}
              </Button>
            )}
            <Button size="sm" variant="ghost" className="h-[30px] px-1.5 text-[12.5px]"
              onClick={() => openChart(s)}><Info className="size-3" />详情</Button>
          </div>
        </> : <>
          <div className="mt-1.5 flex items-start gap-2">
            <Badge variant="outline" className="shrink-0 border-bad/55 text-bad">无数据</Badge>
            <span className="flex-1 text-[13.5px] leading-[1.55] break-all text-bad">
              {s.message || '这台还没装监控 agent，所以没有指标。'}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12.5px] text-faint">
            <span>服务器管理在个人中心</span>
            <span className="flex-1" />
            {s.connType !== 'agent' && (s.connType === 'ssh' || s.sshUser) && (
              <Button size="sm" variant="ghost" className="h-[30px] px-1.5 text-[12.5px]"
                disabled={collecting === s.id} onClick={() => void collect(s)}>
                {collecting === s.id && <Spinner />}{collecting === s.id ? '采集中…' : 'SSH 采集一次'}
              </Button>
            )}
          </div>
        </>}
      </div>
    </motion.article>
  )

  return (
    <main className="page">
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <div className="min-w-[220px] flex-1">
          <h1 className="text-[26px] leading-tight font-bold">监控</h1>
          <h2 className="sr-only">{tab === 'server' ? '服务器列表' : '服务列表'}</h2>
          <p className="mt-1 text-[13.5px] text-muted-foreground">
            {tab === 'server'
              ? '全部服务器一屏看完，实时刷新（5 秒轮询，agent 每 10 秒上报）。'
              : 'HTTP / TCP / Ping / SSL 证书检查，服务不可用与证书临期单独告警。'}
          </p>
        </div>
        {tab === 'server' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <ViewToggle value={view} onChange={(v) => updateSettings({ monitorView: v })} />
            <Button variant="outline" onClick={() => void load()}>
              <RefreshCw className="size-3.5" />刷新
            </Button>
          </div>
        )}
      </div>


      {(tab === 'service' || !servers.length) && (
        <Tabs data-tour="monitor" value={tab} onValueChange={(v) => setTab(v as 'server' | 'service')} className="mb-3.5">
          <TabsList aria-label="监控类型" className="h-9 max-w-full">
            <TabsTrigger value="server" className="rounded-md px-3.5 text-[13.5px]">服务器监控</TabsTrigger>
            <TabsTrigger value="service" className="rounded-md px-3.5 text-[13.5px]">服务监控</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      {!user && checked && !tourDemo ? (
        <StateBox title="登录后查看监控">
          <p className="text-muted-foreground">服务器是私有资产，仅本人可见，管理员也无特权。</p>
          <Button className="mt-2" onClick={() => openLogin('/monitor')}>去登录</Button>
        </StateBox>
      ) : tab === 'service' && user ? (
        <>
          <ServicePanel />
          <p className="mt-3 text-[12.5px] text-muted-foreground">全局告警与数据保留在 <Link to="/profile#global-alerts" className="text-primary underline">个人中心</Link> 设置。</p>
        </>
      ) : loading && !servers.length ? (
        <div className="grid gap-2.5 min-[901px]:grid-cols-2" aria-label="加载中">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[196px] rounded-[var(--radius)]" />)}
        </div>
      ) : loadError ? (
        <StateBox title="加载失败">
          <p className="text-muted-foreground [overflow-wrap:anywhere]">{loadError}</p>
          <Button className="mt-2" onClick={() => void load()}>重试</Button>
        </StateBox>
      ) : !servers.length && (user || tourDemo) ? (
        <StateBox title="还没有启用监控的服务器">
          <p className="text-muted-foreground">去「个人中心 → 服务器管理」添加。</p>
          <Button asChild className="mt-2"><Link to="/profile#servers">去个人中心添加服务器</Link></Button>
        </StateBox>
      ) : servers.length ? (
        <>
          <section aria-label="监控概览" data-tour="monitor" className="nav-card-surface mb-3 px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13.5px]">
              {[
                <>在线 <b className="text-foreground tabular-nums">{onlineCount}/{servers.length}</b></>,
                <>平均 CPU <b className="text-foreground tabular-nums">{avgOf(cpuOf) ?? '—'}%</b></>,
                <>平均内存 <b className="text-foreground tabular-nums">{avgOf(memOf) ?? '—'}%</b></>,
                <>平均磁盘 <b className="text-foreground tabular-nums">{avgOf(diskOf) ?? '—'}%</b></>,
                ...(hotCount ? [<span className="inline-flex items-center gap-1 font-semibold text-bad">
                  <TriangleAlert className="size-3.5" />{hotCount} 台资源紧张</span>] : []),
                <>更新 <b className="text-foreground tabular-nums">{updatedAt}</b></>,
              ].map((node, i) => (
                <span key={i} className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-muted-foreground">
                  {node}
                </span>
              ))}
              <span className="flex-1" />
              <Tabs value={tab} onValueChange={(v) => setTab(v as 'server' | 'service')}>
                <TabsList aria-label="监控类型" className="h-9 max-w-full">
                  <TabsTrigger value="server" className="rounded-md px-3.5 text-[13.5px]">服务器监控</TabsTrigger>
                  <TabsTrigger value="service" className="rounded-md px-3.5 text-[13.5px]">服务监控</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </section>
          <div className={cn('grid items-start gap-2.5',
            view === 'list' ? 'grid-cols-1 gap-2' : 'grid-cols-1 min-[901px]:grid-cols-[repeat(auto-fill,minmax(430px,1fr))]')}>
            {servers.map(renderServer)}
          </div>
        </>
      ) : (
        <StateBox><p className="text-muted-foreground">加载中…</p></StateBox>
      )}

      {tab === 'server' && user && (
        <p className="mt-3 text-[12.5px] text-muted-foreground">全局告警与数据保留在 <Link to="/profile#global-alerts" className="text-primary underline">个人中心</Link> 设置。</p>
      )}

      {bellTarget && (
        <AlertBindingModal targetType="server" targetKey={String(bellTarget.id)}
          targetName={bellTarget.name} onClose={() => setBellTarget(null)}
          onSaved={(b) => setServerBindings((prev) => {
            const next = { ...prev }
            if (b) next[String(bellTarget.id)] = b
            else delete next[String(bellTarget.id)]
            return next
          })} />
      )}

      {chartServer && (
        <OpsDialog title={`${chartServer.name} · 详情`} onClose={() => setChartServer(null)}>
          <div>
            {chartServer.metrics && (
              <div className="mb-3 grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-x-4 gap-y-2 text-[13.5px] text-muted-foreground">
                <span>主机 <b className="font-semibold text-foreground">{chartServer.metrics.hostname || chartServer.host}</b></span>
                <span>系统 <b className="font-semibold text-foreground">{chartServer.metrics.platform || '—'} {chartServer.metrics.arch || ''}</b></span>
                <span>CPU <b className="font-semibold text-foreground">{chartServer.metrics.cpuModel || '—'} ×{chartServer.metrics.cpuCores ?? '—'}</b></span>
                <span>负载 <b className="font-semibold text-foreground">{chartServer.metrics.load1 ?? '—'} / {chartServer.metrics.load5 ?? '—'} / {chartServer.metrics.load15 ?? '—'}</b></span>
                <span>Swap <b className="font-semibold text-foreground">{fmtBytes(chartServer.metrics.swapUsedMb)} / {fmtBytes(chartServer.metrics.swapTotalMb)}</b></span>
                <span>连接 <b className="font-semibold text-foreground">TCP {chartServer.metrics.tcpConnCount ?? '—'} · UDP {chartServer.metrics.udpConnCount ?? '—'}</b></span>
                <span>进程 <b className="font-semibold text-foreground">{chartServer.metrics.processCount ?? '—'}</b></span>
                <span>流量 <b className="font-semibold text-foreground">↓{fmtRate(chartServer.metrics.netRxBps)} ↑{fmtRate(chartServer.metrics.netTxBps)}（累计 收{fmtShort(chartServer.metrics.netRxBytes)} 发{fmtShort(chartServer.metrics.netTxBytes)}）</b></span>
              </div>
            )}
            <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
              <Tabs value={chartRange} onValueChange={(v) => {
                setChartRange(v as MonitorRange)
                void loadChart(chartServer, v as MonitorRange)
              }}>
                <TabsList aria-label="时间范围" className="h-9 max-w-full flex-wrap">
                  {RANGE_OPTIONS.map((r) => (
                    <TabsTrigger key={r.value} value={r.value} className="rounded-md px-3 text-[13.5px]">
                      {r.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <span className="text-[12.5px] text-muted-foreground">
                {chartRange === '1h' ? '原始点' : chartRange === '1y' ? '1 小时聚合' : '5 分钟聚合'}
                {' · 最近数据 '}{chartServer.metrics?.ts ? timeOf(chartServer.metrics.ts) : '—'}
                {' · '}{chartData.length} 个点
              </span>
            </div>
            <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] text-muted-foreground">
              {series.map((x) => (
                <span key={x.name}>
                  <i aria-hidden className="mr-1.5 inline-block h-[3px] w-3.5 rounded-sm align-middle"
                    style={{ background: x.color }} />
                  {x.name} <b className="text-foreground tabular-nums">{x.last}</b>
                </span>
              ))}
            </div>
            {chartLoading
              ? <p className="text-[13.5px] text-muted-foreground">加载中…</p>
              : chartData.length < 2
                ? <p className="text-[13.5px] text-muted-foreground">这个时间范围数据点太少，agent 每 10 秒上报，稍等一会儿再看。</p>
                : <>
                  <div ref={chartRef} data-chart-detail className="relative touch-pan-y select-none"
                    onPointerDown={(e) => {
                      const r = chartRef.current?.getBoundingClientRect(); if (!r?.width) return
                      setChartActive(Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (chartData.length - 1)))
                    }}
                    onPointerMove={(e) => {
                      if (!e.buttons && e.pointerType !== 'mouse') return
                      const r = chartRef.current?.getBoundingClientRect(); if (!r?.width) return
                      setChartActive(Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (chartData.length - 1)))
                    }}
                    onPointerLeave={() => setChartActive(null)}>
                    <svg className="block h-[220px] w-full" viewBox="0 0 640 200"
                      preserveAspectRatio="none" aria-label="历史折线图，可滑动查看点位数据">
                      {[10, 55, 100, 145, 190].map((y) => (
                        <line key={y} x1="0" y1={y} x2="640" y2={y} stroke="var(--border)" strokeWidth="1" />
                      ))}
                      {series.map((x) => (
                        <polyline key={x.name} fill="none" stroke={x.color} strokeWidth="2" points={x.pts} />
                      ))}
                      {chartActive != null && chartData[chartActive] && (
                        <line x1={chartActive / Math.max(chartData.length - 1, 1) * 640}
                          x2={chartActive / Math.max(chartData.length - 1, 1) * 640}
                          y1="0" y2="200" stroke="var(--faint)" strokeWidth="1" />
                      )}
                    </svg>
                    {chartActive != null && chartData[chartActive] && (
                      <div data-chart-tooltip
                        className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 rounded-md border border-border bg-popover px-2.5 py-1.5 text-[12.5px] whitespace-nowrap shadow-md"
                        style={{ left: `${Math.min(78, Math.max(22, chartActive / Math.max(chartData.length - 1, 1) * 100))}%` }}>
                        <div className="mb-0.5 text-faint">
                          {new Date(chartData[chartActive].ts).toLocaleString(intlLocale(), { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </div>
                        {series.map((x) => (
                          <div key={x.name} className="flex items-center gap-1.5">
                            <i aria-hidden className="inline-block h-[3px] w-3 rounded-sm" style={{ background: x.color }} />
                            {x.name} <b className="tabular-nums">{x.vals[chartActive] == null ? '—' : x.fmt(x.vals[chartActive]!)}</b>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <p className="mt-1 text-[12.5px] text-faint">点或滑动折线查看该时刻各指标数值</p>
                  <div className="mt-1 flex justify-between text-[12.5px] text-faint">
                    {chartTimes.map((t, i) => <span key={i}>{t}</span>)}
                  </div>
                </>}
          </div>
        </OpsDialog>
      )}
    </main>
  )
}
