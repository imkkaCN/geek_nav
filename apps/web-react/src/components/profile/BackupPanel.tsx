'use client'
// base: shadcn/ui + animate-ui motion（Button 原语）
import { useMemo, useState } from 'react'
import { useAuthStore } from '@/stores/auth'
import {
  buildBackup, parseBackup, backupCounts, importBackup, parseBookmarksHtml,
  type BackupFile, type ImportResult, type ImportProgress,
} from '@/api/backup'
import { errMsg } from '@/utils/permissions'
import { toast } from '@/components/common/toast'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Label } from '@/components/ui/label'
import { ConfirmDialog, Spinner } from '@/components/ops/shared'

/** 个人中心 · 导入导出（对齐 Vue BackupPanel）：JSON 备份，凭据不导出 */
export default function BackupPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const user = useAuthStore((s) => s.user)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [pending, setPending] = useState<BackupFile | null>(null)
  const [pendingKind, setPendingKind] = useState<'backup' | 'bookmarks'>('backup')
  const [bookmarkSkipped, setBookmarkSkipped] = useState(0)
  const [result, setResult] = useState<ImportResult | null>(null)
  const countsText = useMemo(() => {
    if (!pending) return ''
    const c = backupCounts(pending)
    if (pendingKind === 'bookmarks') return `分组 ${c.groups} · 链接 ${c.items} · 文件夹 ${c.folders}`
    return `分组 ${c.groups} · 链接 ${c.items} · 文件夹 ${c.folders} · 提示词 ${c.prompts} · Skill ${c.skills} · 知识库 ${c.notes} · 待办 ${c.todos} · 服务器 ${c.servers}`
  }, [pending, pendingKind])

  async function exportBackup() {
    if (!user || busy) return
    setBusy(true)
    try {
      const backup = await buildBackup(user)
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `geeknav-backup-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      const c = backupCounts(backup)
      toast(`已导出：分组 ${c.groups}、链接 ${c.items}、服务器 ${c.servers}（不含凭据）`)
    } catch (e) { toast(errMsg(e, '导出失败'), 'error') } finally { setBusy(false) }
  }
  async function onPickFile(file: File | undefined) {
    if (!file) return
    if (file.size > 10 * 1024 * 1024) { toast('备份文件过大（>10MB）', 'error'); return }
    try {
      setPending(parseBackup(await file.text())); setPendingKind('backup')
      setResult(null)
    } catch (err) { toast(errMsg(err, '备份文件解析失败'), 'error') }
  }
  async function onPickBookmarks(file: File | undefined) {
    if (!file) return
    if (file.size > 10 * 1024 * 1024) { toast('书签文件过大（>10MB）', 'error'); return }
    try {
      const parsed = parseBookmarksHtml(await file.text())
      setPending(parsed.backup); setPendingKind('bookmarks'); setBookmarkSkipped(parsed.skipped)
      setResult(null)
    } catch (err) { toast(errMsg(err, '书签文件解析失败'), 'error') }
  }
  async function runImport() {
    if (!user || !pending || busy) return
    setBusy(true)
    try {
      const r = await importBackup(pending, user, setProgress)
      setResult(r)
      setPending(null)
      toast(`导入完成：新建 ${r.created}，跳过 ${r.skipped}，失败 ${r.failed}`)
    } catch (e) { toast(errMsg(e, '导入失败'), 'error') }
    finally { setBusy(false); setProgress(null) }
  }

  return (
    <section className={embedded ? "flex flex-col items-start gap-[9px]" : "nav-card-surface flex flex-col items-start gap-[9px] p-4"}>
      {!embedded && <h2 className="text-[17px] font-semibold">导入 / 导出</h2>}
      <p className="text-[13.5px] leading-[1.7] text-muted-foreground">
        导出自己的私有导航（分组/链接/文件夹）、提示词/Skill/知识库/待办与服务器配置为 JSON 备份。
        <strong className="text-foreground">服务器凭据（密码/私钥/TLS 证书/agent token）不会导出</strong>，
        导入后需重新填写；公共内容不导出。
        导入一律建为私有，同名分组复用、同组同链接与同名服务器自动跳过。
      </p>
      <div className="flex flex-wrap gap-2.5">
        <Button disabled={busy} onClick={exportBackup}>
          {busy && <Spinner />}导出备份 JSON
        </Button>
        <Label className="font-normal inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-full border border-border bg-surface px-4 text-[13.5px] font-semibold whitespace-nowrap shadow-[var(--inner-hl)] transition-colors hover:border-border-strong hover:bg-surface-2">
          选择备份文件导入
          <input type="file" accept="application/json,.json" hidden
            onChange={(e) => {
              void onPickFile(e.target.files?.[0])
              e.target.value = ''
            }} />
        </Label>
        <Label className="font-normal inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-full border border-border bg-surface px-4 text-[13.5px] font-semibold whitespace-nowrap shadow-[var(--inner-hl)] transition-colors hover:border-border-strong hover:bg-surface-2">
          导入浏览器书签 HTML
          <input type="file" accept="text/html,.html,.htm" hidden
            onChange={(e) => {
              void onPickBookmarks(e.target.files?.[0])
              e.target.value = ''
            }} />
        </Label>
      </div>
      <p className="text-[13.5px] leading-[1.7] text-muted-foreground">
        浏览器书签管理器导出 HTML 后选择文件：顶层文件夹转为分组、子文件夹转为文件夹，全部私有，同链接跳过。localhost、内网 IP 等地址照样导入，不校验能否访问；批量导入并显示进度。
      </p>
      {progress && <ImportProgressBar progress={progress} />}
      {result && (
        <div role="status"
          className="w-full rounded-[14px] border border-ok/45 bg-ok/[0.08] px-4 py-[13px] text-[13.5px] leading-relaxed">
          <p>
            导入结果：新建 <strong>{result.created}</strong> · 跳过（已存在）
            <strong>{result.skipped}</strong> · 失败 <strong>{result.failed}</strong>
          </p>
          {result.errors.length > 0 && (
            <ul className="mt-1.5 ml-[18px] list-disc text-[13.5px] text-bad">
              {result.errors.map((err) => <li key={err}>{err}</li>)}
            </ul>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!pending}
        title={pendingKind === 'bookmarks' ? '确认导入浏览器书签？' : '确认导入备份？'}
        body={`将导入：${countsText}${pendingKind === 'bookmarks' && bookmarkSkipped ? `，另跳过 ${bookmarkSkipped} 条非 http(s) 链接` : ''}。全部建为你的私有内容，已存在的同名分组/链接会跳过，不会覆盖或删除现有数据。`}
        label="开始导入" busy={busy}
        onClose={() => setPending(null)}
        onConfirm={runImport}
      >
        {busy && (progress
          ? <ImportProgressBar progress={progress} />
          : <p className="text-[13.5px] text-muted-foreground">正在导入，请勿重复点击…</p>)}
      </ConfirmDialog>
    </section>
  )
}

/** 导入进度条：已处理/总数 + 百分比 + 当前阶段（批量分片推进，不是假动画） */
function ImportProgressBar({ progress }: { progress: ImportProgress }) {
  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 100
  return (
    <div className="w-full" role="status" aria-label={`导入进度 ${pct}%`}>
      <Progress value={pct} aria-label="导入进度" />
      <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-[13.5px] text-muted-foreground">
        <span>{progress.label}</span>
        <span className="tabular-nums">{progress.done}/{progress.total} · {pct}%</span>
      </p>
    </div>
  )
}
