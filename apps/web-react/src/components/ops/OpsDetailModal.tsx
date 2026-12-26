'use client'
// base: shadcn/ui + animate-ui motion（Dialog/Button/Badge 原语）
import { useEffect, useState, type ReactNode } from 'react'
import {
  opsApi, opsFriendlyError, type ContainerDetail, type ContainerRow, type ComposeStackRow,
} from '@/api/ops'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { OpsDialog } from './shared'
import { errMsg } from '@/utils/permissions'

/** 查看详情弹框：栈看目录/文件/服务/容器/状态；容器看镜像/端口/挂载/环境变量（脱敏）/网络/重启策略。（对齐 Vue 版） */
export default function OpsDetailModal({ kind, serverId, serverHost, stack, container, onClose }: {
  kind: 'stack' | 'container'; serverId: number; serverHost?: string
  stack?: ComposeStackRow | null; container?: ContainerRow | null; onClose: () => void
}) {
  const [detail, setDetail] = useState<ContainerDetail | null>(null)
  const [loading, setLoading] = useState(kind === 'container')
  const [error, setError] = useState('')

  useEffect(() => {
    if (kind !== 'container' || !container) return
    let alive = true
    opsApi.containerDetail(container.id, serverId)
      .then((r) => { if (alive) setDetail(r.container) })
      .catch((e) => {
        if (alive) setError(opsFriendlyError(e instanceof ApiError ? e.code : undefined, errMsg(e, '容器详情加载失败')))
      })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [kind, container, serverId])

  const title = kind === 'stack'
    ? `Compose 栈详情 · ${stack?.name ?? ''}`
    : `容器详情 · ${container?.name ?? ''}`
  const sourceLabel = (s?: string) =>
    s === 'labels' ? '容器 labels' : s === 'scan' ? '目录扫描' : s === 'both' ? 'labels + 目录扫描' : (s || '自动发现')
  const fmtCmd = (v?: string[] | null) => (v?.length ? v.join(' ') : '—')

  const kv = (rows: Array<[string, ReactNode]>) => (
    <dl className="m-0 flex flex-col gap-2">
      {rows.map(([k, v]) => (
        <div key={k} className="flex min-w-0 gap-3 text-[13.5px]">
          <dt className="w-[76px] shrink-0 text-faint sm:w-[92px]">{k}</dt>
          <dd className="m-0 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  )
  const sec = (t: string) => <h3 className="mt-[18px] mb-2 text-[13.5px] font-semibold">{t}</h3>
  const rowList = (items: ReactNode[], empty: string) => items.length ? (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {items.map((it, i) => (
        <li key={i} className="flex min-w-0 flex-wrap items-center gap-2 rounded-[10px] [overflow-wrap:anywhere] border border-border bg-surface px-2.5 py-[7px] text-[13.5px]">{it}</li>
      ))}
    </ul>
  ) : <p className="text-[13.5px] text-muted-foreground">{empty}</p>
  const mono = 'font-mono text-[12.5px]'

  return (
    <OpsDialog title={title} onClose={onClose}
      footer={<Button onClick={onClose}>关闭</Button>}>
      <div>
        {kind === 'stack' && stack && <>
          {kv([
            ['状态', stack.totalCount ? `运行 ${stack.runningCount ?? 0}/${stack.totalCount}` : '未部署（仅发现 compose 文件）'],
            ['工作目录', <span className={mono}>{stack.workingDir || '（仅 labels 发现，无目录）'}</span>],
            ...(stack.configFiles?.length
              ? [['Compose 文件', <span className={mono}>{stack.configFiles.join('\n')}</span>] as [string, ReactNode]]
              : []),
            ['发现方式', sourceLabel(stack.source)],
            ...(stack.services?.length
              ? [[`服务（${stack.services.length}）`,
                <span className="inline-flex flex-wrap gap-1.5">
                  {stack.services.map((s) => <Badge key={s} variant="outline">{s}</Badge>)}
                </span>] as [string, ReactNode]]
              : []),
          ])}
          {sec(`容器（${stack.containers?.length ?? 0}）`)}
          {rowList((stack.containers ?? []).map((c) => <>
            <span aria-hidden className={`size-2 shrink-0 rounded-full ${/running|up/i.test(c.state) ? 'bg-ok' : 'bg-[var(--unknown)]'}`} />
            <strong>{c.name}</strong>
            {c.service && <span className="text-muted-foreground">服务 {c.service}</span>}
            <span className="flex-1" /><Badge variant="outline">{c.state}</Badge>
          </>), '还没有容器，点「部署」后这里会列出该栈的容器。')}
        </>}
        {kind === 'container' && (
          loading
            ? <p className="text-[13.5px] text-muted-foreground">正在加载容器详情…</p>
            : error
              ? <Alert variant="destructive" className="rounded-xl border-bad/45 bg-bad/[0.08] px-3.5 py-2.5"><AlertDescription className="text-[13.5px]">{error}</AlertDescription></Alert>
              : detail && <>
                {kv([
                  ['状态', `${detail.state?.status || '—'}${detail.state?.health ? ` · ${detail.state.health}` : ''}${detail.restartCount ? ` · 重启 ${detail.restartCount} 次` : ''}`],
                  ['镜像', <span className={mono}>{detail.imageName || detail.image || '—'}</span>],
                  ['重启策略', detail.hostConfig?.restartPolicy || 'no（不自动重启）'],
                  ['网络模式', detail.hostConfig?.networkMode || '—'],
                  ...(detail.config?.compose
                    ? [['Compose', `${detail.config.compose.project}${detail.config.compose.service ? ` / ${detail.config.compose.service}` : ''}`] as [string, ReactNode]]
                    : []),
                  ['启动命令', <span className={mono}>{fmtCmd(detail.config?.entrypoint)} {fmtCmd(detail.config?.cmd)}</span>],
                ])}
                {sec('端口')}
                {rowList((detail.ports ?? []).map((p) => {
                  const host = (serverHost || '').trim().replace(/^https?:\/\//i, '').split('/')[0].split(':')[0]
                    || (p.hostIp && !['0.0.0.0', '::', '127.0.0.1', '::1'].includes(p.hostIp) ? p.hostIp : '')
                  const port = Number(p.hostPort)
                  const url = host && port && !p.containerPort.endsWith('/udp') && p.hostIp !== '127.0.0.1'
                    ? `${port === 443 || port === 8443 ? 'https' : 'http'}://${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}:${port}` : null
                  return <>
                    <span className={mono}>{p.hostPort ? `${p.hostIp || '0.0.0.0'}:${p.hostPort} → ` : ''}{p.containerPort}</span>
                    {!p.hostPort && <span className="text-muted-foreground">（仅容器内）</span>}
                    <span className="flex-1" />
                    {url
                      ? <a href={url} target="_blank" rel="noreferrer" data-port-link={url}
                          className="inline-flex h-[26px] items-center rounded-full border border-border bg-surface px-2.5 text-[12.5px] hover:bg-foreground hover:text-background">打开 {url}</a>
                      : p.hostPort && <span className="text-[12.5px] text-muted-foreground">未配置服务器 IP/域名</span>}
                  </>
                }), '未映射端口。')}
                {sec('挂载')}
                {rowList((detail.mounts ?? []).map((m) => <>
                  <Badge variant="outline">{m.type}</Badge>
                  <span className={`${mono} min-w-0 [overflow-wrap:anywhere]`}>{m.source || m.name || ''} → {m.destination}</span>
                  <span className="text-muted-foreground">{m.rw ? '读写' : '只读'}</span>
                </>), '无挂载。')}
                {sec('网络')}
                {rowList((detail.networks ?? []).map((n) => <>
                  <strong>{n.name}</strong>
                  {n.ipAddress && <span className={`${mono} text-muted-foreground`}>{n.ipAddress}</span>}
                  {n.gateway && <span className="text-muted-foreground">网关 {n.gateway}</span>}
                </>), '未连接网络。')}
                {sec('环境变量（敏感值已脱敏）')}
                {rowList((detail.config?.env ?? []).map((e) => <>
                  <span className={`${mono} min-w-0 [overflow-wrap:anywhere]`}>{e.key}={e.value}</span>
                  {e.masked && <Badge variant="outline" className="shrink-0 border-warn/45 text-warn">已脱敏</Badge>}
                </>), '无环境变量。')}
              </>
        )}
      </div>
    </OpsDialog>
  )
}
