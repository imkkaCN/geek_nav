'use client'
// 公开服务状态页（免登录）：只展示用户在服务监控里主动开启「公开」的服务。
// 数据来自 /api/status/<slug>（每人独立，不含 target 等私有信息），30 秒自动刷新。
import { useCallback, useEffect, useState } from 'react'
import { intlLocale } from '@/utils/datetime'
import { useParams } from 'react-router'
import { motion } from 'motion/react'
import { ExternalLink } from 'lucide-react'
import { apiFetch } from '@/api/client'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { Hint } from '@/components/common/hint'

interface PublicService {
  name: string; iconUrl: string | null; type: string; group: string | null
  status: string; latencyMs: number | null; sslDaysLeft: number | null
  lastCheckedAt: string | null
  hourly: Array<{ hour: string; up: number; down: number; avgLatencyMs: number | null }>
}
interface PublicStatus {
  overall: 'up' | 'partial' | 'down' | 'unknown'; label: string
  total: number; up: number; down: number
  services: PublicService[]; updatedAt: string; owner?: { slug: string; nickname: string }
}

const grade = (status: string, ms: number | null) =>
  status === 'down' ? 'bad' : status !== 'up' ? 'unknown' : ms != null && ms > 500 ? 'warn' : 'ok'
const barCls = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', unknown: 'bg-unknown' } as const
const textCls = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', unknown: 'text-muted-foreground' } as const
const gradeLabel = { ok: '正常', warn: '缓慢', bad: '不可用', unknown: '未检查' } as const


export default function StatusPage() {
  const { slug } = useParams()
  const [data, setData] = useState<PublicStatus | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    if (!slug) { setError('状态页按用户隔离，请使用个人链接 /status/<slug>（登录后在「监控 → 服务监控 → 博客嵌入代码」复制）'); return }
    try { setData(await apiFetch<PublicStatus>(`/status/${encodeURIComponent(slug)}`)); setError('') }
    catch { setError('状态页不存在或加载失败') }
  }, [slug])
  useEffect(() => {
    void load()
    const id = window.setInterval(() => { if (!document.hidden) void load() }, 30_000)
    return () => window.clearInterval(id)
  }, [load])

  // 分组：按后端排序（sortOrder）首次出现顺序；未分组排最后，全部未分组时不显示标题
  const groups: Array<{ name: string | null; services: PublicService[] }> = []
  for (const s of data?.services ?? []) {
    const name = s.group?.trim() || null
    let g = groups.find((x) => x.name === name)
    if (!g) { g = { name, services: [] }; groups.push(g) }
    g.services.push(s)
  }
  groups.sort((a, b) => (a.name == null ? 1 : 0) - (b.name == null ? 1 : 0))
  const showGroupTitles = groups.some((g) => g.name != null)
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[1220px] flex-col px-5 pt-10 pb-6 max-md:px-3.5 max-md:pt-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 text-[26px] leading-tight font-bold tracking-[-0.01em]">
            {data?.owner?.nickname ? `${data.owner.nickname} 的服务状态` : '服务状态'}
          </h1>
          {data && (
            <p className="mt-1 text-[13.5px] text-muted-foreground">
              {data.total > 0 ? `${data.up}/${data.total} 正常 · ` : ''}
              更新于 {new Date(data.updatedAt).toLocaleTimeString(intlLocale(), { hour12: false })} · 30 秒刷新
            </p>
          )}
        </div>
        {data && (
          <span className="inline-flex items-center gap-2 rounded-md bg-foreground px-3.5 py-2 text-[13.5px] font-semibold text-background">
            <i aria-hidden className={cn('size-2 rounded-full', barCls[data.overall === 'up' ? 'ok' : data.overall === 'partial' ? 'warn' : data.overall === 'down' ? 'bad' : 'unknown'])} />
            {data.label}
          </span>
        )}
      </header>
      {!data && !error && (
        <div className="mt-5 flex flex-col gap-2.5" aria-label="加载中">
          <Skeleton className="h-[72px] w-full" />
          <Skeleton className="h-[120px] w-full" />
        </div>
      )}
      {error && !data && <p className="mt-5 text-[13.5px] text-bad">{error}</p>}
      {data && (
        <>
          {data.services.length === 0 ? (
            <p className="mt-5 text-[13.5px] text-muted-foreground">
              暂无公开服务。登录后在「监控 → 服务监控」编辑服务，开启「公开到状态页」即可展示在这里。
            </p>
          ) : (
            groups.map((group) => (
            <section key={group.name ?? '__ungrouped'} className="mt-5">
              {showGroupTitles && (
                <h2 className="mb-2.5 text-[15px] font-semibold">{group.name ?? '未分组'}</h2>
              )}
              <div className="flex flex-col gap-2.5">
              {group.services.map((s, i) => {
                const g = grade(s.status, s.latencyMs)
                // 每小时一格、共 48 小时：全正常绿、部分失败橙、全失败红、无数据灰
                const byHour = new Map((s.hourly || []).map((b) => [new Date(b.hour).getTime(), b]))
                const nowHour = new Date(); nowHour.setMinutes(0, 0, 0)
                const bars = Array.from({ length: 48 }, (_, j) => {
                  const at = new Date(nowHour.getTime() - (47 - j) * 3600_000)
                  return { at, bucket: byHour.get(at.getTime()) ?? null }
                })
                const totUp = (s.hourly || []).reduce((n, b) => n + b.up, 0)
                const totDown = (s.hourly || []).reduce((n, b) => n + b.down, 0)
                const upPct = totUp + totDown > 0 ? Math.round(totUp / (totUp + totDown) * 100) : null
                return (
                  <Card key={`${s.name}-${i}`} className="flex min-w-0 flex-col gap-2.5 px-4 py-3.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {s.iconUrl
                        ? <img src={s.iconUrl} alt="" className="size-8 shrink-0 rounded-[8px] object-contain"
                            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
                        : <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-surface-2 text-[13px] font-bold">{s.name.slice(0, 1)}</span>}
                      <b className="min-w-0 truncate text-[14.5px]">{s.name}</b>
                      <Badge variant="outline" className={cn('shrink-0 rounded-md', textCls[g])}>{gradeLabel[g]}</Badge>
                      {s.sslDaysLeft != null && (
                        <Badge variant="outline" className={cn('shrink-0 rounded-md', s.sslDaysLeft <= 7 ? 'text-bad' : s.sslDaysLeft <= 30 ? 'text-warn' : 'text-muted-foreground')}>
                          SSL {s.sslDaysLeft} 天
                        </Badge>
                      )}
                      <span className="ml-auto shrink-0 text-[12.5px] text-muted-foreground max-md:hidden">
                        {upPct != null ? `可用率 ${upPct}% · ` : ''}{s.latencyMs != null && s.status === 'up' ? `${s.latencyMs}ms · ` : ''}
                        {s.lastCheckedAt ? `检查于 ${new Date(s.lastCheckedAt).toLocaleTimeString(intlLocale(), { hour12: false })}` : ''}
                      </span>
                    </div>
                    <div className="flex items-end gap-[2px]" aria-label="最近 48 小时状态（每小时一格）">
                      {bars.map(({ at, bucket }, j) => {
                        const when = at.toLocaleString(intlLocale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
                        const label = !bucket ? `${when} 无数据`
                          : `${when} ${bucket.down === 0 ? '正常' : bucket.up === 0 ? '不可用' : '部分异常'}`
                            + `（${bucket.up}/${bucket.up + bucket.down} 次正常`
                            + `${bucket.avgLatencyMs != null ? ` · 平均 ${bucket.avgLatencyMs}ms` : ''}）`
                        const cls = !bucket ? 'bg-border'
                          : bucket.down === 0 ? barCls.ok : bucket.up === 0 ? 'bg-bad opacity-60' : barCls.warn
                        return (
                          <Hint key={j} label={label}>
                            <motion.i aria-hidden whileHover={{ scaleY: 1.45 }} transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                              className={cn('h-[22px] min-w-0 flex-1 origin-bottom cursor-default rounded-[2px]', cls)} />
                          </Hint>
                        )
                      })}
                    </div>
                    <div className="flex justify-between text-[11px] text-faint">
                      <span>48 小时前</span><span>现在</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-muted-foreground md:hidden">
                      {upPct != null && <span>可用率 {upPct}%</span>}

                      {s.lastCheckedAt && (
                        <span>检查于 {new Date(s.lastCheckedAt).toLocaleTimeString(intlLocale(), { hour12: false })}</span>
                      )}
                    </div>
                  </Card>
                )
              })}
              </div>
            </section>
            ))
          )}
        </>
      )}
      <footer className="mt-auto flex flex-wrap items-center justify-center gap-x-5 gap-y-1 pt-10 text-[12.5px] text-faint">
        <span>Powered by GeekNav</span>
        <a href="https://imkka.cn" target="_blank" rel="noopener"
          className="inline-flex min-h-11 items-center gap-0.5 hover:text-foreground hover:underline hover:underline-offset-4">
          作者主页<ExternalLink size={12} aria-hidden />
        </a>
        <a href="https://github.com/imkkaCN/geek_nav" target="_blank" rel="noopener"
          className="inline-flex min-h-11 items-center gap-0.5 hover:text-foreground hover:underline hover:underline-offset-4">
          GitHub<ExternalLink size={12} aria-hidden />
        </a>
      </footer>
    </main>
  )
}
