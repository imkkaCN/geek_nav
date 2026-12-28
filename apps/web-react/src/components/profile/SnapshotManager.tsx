'use client'
// 快照恢复：AI 批量整理/导入前服务端自动存快照，整理错了在这里一键恢复。
// 恢复/删除只允许登录会话，API token 无权。恢复前会自动再存一份当前状态。
import { useCallback, useEffect, useState } from 'react'
import { Camera, History, RotateCcw, Trash2 } from 'lucide-react'
import { snapshotsApi, SnapshotDto } from '@/api/content'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/common/toast'
import { ConfirmDialog } from '@/components/ops/shared'

const RESOURCE_LABEL: Record<string, string> = {
  bookmarks: '书签', notes: '知识库', prompts: '提示词',
  skills: 'Skill', todos: '待办', all: '全部',
}

export default function SnapshotManager() {
  const t = (s: string) => s
  const [rows, setRows] = useState<SnapshotDto[]>([])
  const [loading, setLoading] = useState(true)
  const [restoreTarget, setRestoreTarget] = useState<SnapshotDto | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<SnapshotDto | null>(null)

  const load = useCallback(async () => {
    try { setRows(await snapshotsApi.list()) } catch { /* 未登录等静默 */ }
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const capture = async () => {
    try {
      await snapshotsApi.capture()
      toast(t('已保存手动快照'))
      await load()
    } catch (e) { toast(e instanceof Error ? e.message : t('保存失败'), 'error') }
  }
  const restore = async () => {
    if (!restoreTarget) return
    try {
      await snapshotsApi.restore(restoreTarget.id)
      toast(t('已恢复到该快照（恢复前的状态也已自动保存）'))
      setRestoreTarget(null)
      await load()
    } catch (e) { toast(e instanceof Error ? e.message : t('恢复失败'), 'error') }
  }
  const remove = async () => {
    if (!deleteTarget) return
    try {
      await snapshotsApi.remove(deleteTarget.id)
      toast(t('快照已删除'))
      setDeleteTarget(null)
      await load()
    } catch (e) { toast(e instanceof Error ? e.message : t('删除失败'), 'error') }
  }

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <History className="h-4 w-4 shrink-0" />
        <h3 className="text-sm font-medium">{t('快照与恢复')}</h3>
        <Button variant="outline" size="sm" className="ml-auto h-7" onClick={capture}>
          <Camera className="mr-1 h-3.5 w-3.5" />{t('手动快照')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('AI 批量整理、导入、删除前会自动保存快照（保留最近 20 份）。整理结果不对，选一份恢复即可；恢复前也会自动保存当前状态。')}
      </p>
      {loading ? (
        <p className="text-sm text-muted-foreground">{t('加载中…')}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('暂无快照')}</p>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-md border px-3 py-2">
              <span className="rounded-md border px-1.5 py-0.5 text-xs">{t(RESOURCE_LABEL[r.resource] ?? r.resource)}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{r.label}</div>
                <div className="text-xs text-muted-foreground">
                  {new Date(r.createdAt).toLocaleString()}
                  {r.tokenName ? ` · ${t('令牌')} ${r.tokenName}` : ` · ${t('手动/会话')}`}
                </div>
              </div>
              <Button variant="outline" size="sm" className="h-7" onClick={() => setRestoreTarget(r)}>
                <RotateCcw className="mr-1 h-3.5 w-3.5" />{t('恢复')}
              </Button>
              <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => setDeleteTarget(r)} aria-label={t('删除快照')}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}
      {restoreTarget && (
        <ConfirmDialog
          open
          title={t('恢复到这份快照？')}
          body={`${t(RESOURCE_LABEL[restoreTarget.resource] ?? restoreTarget.resource)} · ${restoreTarget.label}（${new Date(restoreTarget.createdAt).toLocaleString()}）${t('。恢复会覆盖当前同类私有数据，恢复前的状态会自动保存为新快照。')}`}
          label={t('恢复')}
          onConfirm={restore}
          onClose={() => setRestoreTarget(null)}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          open
          danger
          title={t('删除这份快照？')}
          body={deleteTarget.label}
          label={t('删除')}
          onConfirm={remove}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
