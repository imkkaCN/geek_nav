'use client'
// base: shadcn/ui + animate-ui motion（Button/Badge 原语）
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { GripVertical } from 'lucide-react'
import { DragDropProvider, KeyboardSensor, PointerSensor, type DragEndEvent } from '@dnd-kit/react'
import { PointerActivationConstraints, type Sensors } from '@dnd-kit/dom'
import { useSortable, isSortable } from '@dnd-kit/react/sortable'
import { useNavigate } from 'react-router'
import { serversApi } from '@/api/servers'
import type { ServerDto, ServerInput } from '@/api/types'
import { errMsg } from '@/utils/permissions'
import { toast } from '@/components/common/toast'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/common/hint'
import { Badge } from '@/components/ui/badge'
import ServerFormModal from '@/components/ops/ServerFormModal'
import AgentInstallModal, { AgentUninstallModal } from '@/components/ops/AgentInstallModal'
import { ConfirmDialog } from '@/components/ops/shared'

/**
 * 个人中心 · 服务器管理（对齐 Vue ServerManager）：增删改（凭据只写不回显）
 * + Agent 一键安装 + 跳 Docker/监控。Agent 型新建保存后立即生成安装命令。
 */
const connLabel = (s: ServerDto) =>
  s.connType === 'agent' ? 'Agent 反连'
    : s.connType === 'ssh' ? 'SSH'
      : s.connType === 'docker_tcp_tls' ? 'Docker TLS' : '本机 Socket'
const hostLabel = (s: ServerDto) =>
  s.connType === 'agent' ? (s.host || 'agent 主动连回') : `${s.host}:${s.port}`

function SortableServer({ id, index, children }: { id: number; index: number; children: (handleRef: (el: Element | null) => void) => ReactNode }) {
  const { ref, handleRef, isDragging } = useSortable({
    id: `server-${id}`, index, group: 'profile-servers', type: 'profile-server', accept: 'profile-server',
    transition: { duration: 300, easing: 'cubic-bezier(.22,1,.36,1)' },
  })
  return <div ref={ref} className={isDragging ? 'opacity-70' : undefined}>{children(handleRef)}</div>
}

export default function ServerManager({ embedded = false }: { embedded?: boolean } = {}) {
  const navigate = useNavigate()
  const [servers, setServers] = useState<ServerDto[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<ServerDto | null>(null)
  const [deleting, setDeleting] = useState<ServerDto | null>(null)
  const [uninstalling, setUninstalling] = useState<ServerDto | null>(null)
  const [agent, setAgent] = useState<{
    token: string; serverName: string
    agentPublicUrl: string | null; agentLanUrl: string | null; agentInstallBaseUrl: string | null
  } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try { setServers(await serversApi.list()) }
    catch (e) { toast(errMsg(e, '服务器列表加载失败'), 'error') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  const rotateToken = useCallback(async (s: ServerDto) => {
    setBusy(true)
    try {
      const r = await serversApi.rotateAgentToken(s.id)
      setAgent({
        token: r.agentToken, serverName: s.name,
        agentPublicUrl: r.agentPublicUrl, agentLanUrl: r.agentLanUrl, agentInstallBaseUrl: r.agentInstallBaseUrl,
      })
      await load()
    } catch (e) { toast(errMsg(e), 'error') } finally { setBusy(false) }
  }, [load])

  async function save(input: ServerInput) {
    setBusy(true)
    try {
      if (editing) {
        await serversApi.update(editing.id, input)
        setShowForm(false); setEditing(null)
        await load(); toast('服务器已保存')
      } else {
        const created = await serversApi.create(
          input as Required<Pick<ServerInput, 'name' | 'host'>> & ServerInput)
        setShowForm(false); setEditing(null)
        await load(); toast('服务器已保存')
        // Agent 型默认流程：保存后立即生成一键安装命令
        if (created.connType === 'agent') await rotateToken(created)
      }
    } catch (e) { toast(errMsg(e), 'error') } finally { setBusy(false) }
  }
  async function remove() {
    if (!deleting || busy) return
    setBusy(true)
    try {
      await serversApi.remove(deleting.id)
      setDeleting(null); setShowForm(false); setEditing(null)
      await load(); toast('服务器已删除')
    } catch (e) { toast(errMsg(e), 'error') } finally { setBusy(false) }
  }

  const sensors = useMemo<Sensors>(() => [
    PointerSensor.configure({ activationConstraints: [new PointerActivationConstraints.Distance({ value: 3 })] }),
    KeyboardSensor,
  ], [])
  async function onDragEnd(event: DragEndEvent) {
    if (event.canceled || busy) return
    const source = event.operation.source
    if (!isSortable(source)) return
    const from = source.initialIndex, to = source.index
    if (from === to || from < 0 || to < 0) return
    const next = [...servers]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    setServers(next)
    setBusy(true)
    try {
      await serversApi.reorder(next.map((s, i) => ({ id: s.id, sort: i * 10 })))
      setServers(next.map((s, i) => ({ ...s, sortOrder: i * 10 })))
      toast('服务器顺序已保存')
    } catch (e) { toast(errMsg(e, '排序保存失败'), 'error'); await load() }
    finally { setBusy(false) }
  }

  return (
    <section id="servers" className={embedded ? "flex scroll-mt-24 flex-col gap-2.5" : "nav-card-surface flex scroll-mt-24 flex-col gap-2.5 p-4"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {!embedded && <h2 className="text-[17px] font-semibold">我的服务器</h2>}
          <p className="text-[13.5px] text-muted-foreground">
            仅本人可见，管理员也无特权；凭据加密存储、永不回显。
          </p>
        </div>
      </div>
      {loading ? (
        <p className="text-muted-foreground">加载中…</p>
      ) : !servers.length ? (
        <p className="text-[13.5px] text-muted-foreground">
          还没有服务器。添加家里主机后，可在 Docker / 监控 / 终端里使用。
        </p>
      ) : (
        <DragDropProvider sensors={sensors} onDragEnd={(e) => void onDragEnd(e)}>
        {servers.map((s, idx) => (
        <SortableServer key={s.id} id={s.id} index={idx}>
          {(handleRef) => (
        <article
          className="flex min-w-0 flex-col gap-2.5 rounded-[14px] border border-border bg-surface px-4 py-3.5">
          <div className="flex min-w-0 flex-col gap-[3px]">
            <span className="flex min-w-0 items-center gap-1.5">
              <Hint label="拖动排序">
                <Button type="button" variant="ghost" size="icon-xs" ref={handleRef}
                  aria-label={`拖动排序 ${s.name}`}
                  className="size-6 shrink-0 cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:bg-transparent hover:text-foreground active:cursor-grabbing">
                  <GripVertical size={16} />
                </Button>
              </Hint>
              <strong className="truncate">{s.name}</strong>
            </span>
            <span className="truncate text-[13.5px] text-muted-foreground">
              {hostLabel(s)} · {connLabel(s)}
              {s.sshUser && s.connType !== 'agent' && ` · ${s.sshUser}`}
            </span>
            <span className="mt-1 flex flex-wrap gap-1.5">
              <Badge variant="outline">{s.enableMonitor ? '监控' : '无监控'}</Badge>
              <Badge variant="outline">{s.enableDocker ? 'Docker' : '无 Docker'}</Badge>
              <Badge variant="outline">{s.hasSecret ? '凭据已保存' : '无凭据'}</Badge>
              <Badge variant="outline">{s.hasTls ? 'TLS 已配置' : 'TLS 未配置'}</Badge>
              <Badge variant="outline">{s.hasAgentToken ? 'agent 已生成' : '无 agent'}</Badge>
              {s.connType === 'agent' && s.agentVersion && (
                <Badge variant="outline">agent v{s.agentVersion}</Badge>
              )}
            </span>
          </div>
          <div className="flex flex-wrap gap-[7px]">
            {s.enableDocker && <Button variant="outline" size="sm" onClick={() => navigate('/docker')}>Docker</Button>}
            {s.enableMonitor && <Button variant="outline" size="sm" onClick={() => navigate('/monitor')}>监控</Button>}
            {!s.agentVersion && !s.agentConnectedAt && (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => rotateToken(s)}>
                Agent 一键安装
              </Button>
            )}
            {s.connType === 'agent' && (
              <Button variant="outline" size="sm" onClick={() => setUninstalling(s)}>
                Agent 卸载
              </Button>
            )}
            <Button variant="outline" size="sm"
              onClick={() => { setEditing(s); setShowForm(true) }}>编辑</Button>
            <Button variant="destructive" size="sm" onClick={() => setDeleting(s)}>删除</Button>
          </div>
        </article>
          )}
        </SortableServer>
        ))}
        </DragDropProvider>
      )}

      <div className="flex flex-wrap items-center gap-3.5">
        <span className="text-[13.5px] text-muted-foreground">
          Agent：一键命令安装；SSH：填账号即可。不懂命令不要复制执行。
        </span>
        <Button size="sm" onClick={() => { setEditing(null); setShowForm(true) }}>
          ＋ 添加服务器
        </Button>
      </div>

      {showForm && (
        <ServerFormModal server={editing} busy={busy}
          onClose={() => { setShowForm(false); setEditing(null) }}
          onSave={save}
          onRemove={() => { if (editing) setDeleting(editing) }} />
      )}
      {uninstalling && (
        <AgentUninstallModal serverName={uninstalling.name}
          onClose={() => setUninstalling(null)} />
      )}
      {agent && (
        <AgentInstallModal serverName={agent.serverName} token={agent.token}
          agentPublicUrl={agent.agentPublicUrl}
          agentLanUrl={agent.agentLanUrl}
          agentInstallBaseUrl={agent.agentInstallBaseUrl}
          onClose={() => setAgent(null)} />
      )}
      <ConfirmDialog
        open={!!deleting}
        title="删除服务器？"
        body={deleting
          ? `「${deleting.name}」（${deleting.host}）的配置、凭据与监控数据将被删除，此操作不可恢复。`
          : ''}
        label="确认删除" danger busy={busy}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
      />
    </section>
  )
}
