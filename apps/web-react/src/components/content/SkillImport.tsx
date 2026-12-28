'use client'
// Skill 开源导入弹窗（粘贴 SKILL.md / GitHub 链接 / zip）+ 更新检查差异预览弹窗。
// 预览走后端 /skills/import/preview（SSRF 防护拉取），确认走批量导入（快照+幂等+私有）。
import { useEffect, useRef, useState } from 'react'
import { skillImportApi, type SkillImportPreview, type SkillUpdateCheck } from '@/api/content'
import { errMsg } from '@/utils/permissions'
import { toast } from '@/components/common/toast'
import { Field, SegControl, textareaClass } from '@/components/common/form'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { OpsDialog } from '@/components/ops/shared'

type Mode = 'paste' | 'url' | 'zip'

const errBox = (msg: string) => (
  <Alert variant="destructive" className="border-bad/45 bg-bad/[0.08] px-3.5 py-2.5">
    <AlertDescription className="text-[13.5px]">{msg}</AlertDescription>
  </Alert>
)

export function SkillImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>('url')
  const [text, setText] = useState('')
  const [url, setUrl] = useState('')
  const [zipName, setZipName] = useState('')
  const [zipBase64, setZipBase64] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<SkillImportPreview | null>(null)
  const [conflictMode, setConflictMode] = useState<'overwrite' | 'save-as'>('overwrite')
  const fileRef = useRef<HTMLInputElement>(null)

  const reset = () => { setResult(null); setError('') }

  async function doPreview(overrideUrl?: string) {
    setBusy(true); setError(''); setResult(null)
    try {
      const input = mode === 'paste' ? { mode, text }
        : mode === 'url' ? { mode, url: overrideUrl ?? url }
        : { mode, zipBase64, fileName: zipName }
      const r = await skillImportApi.preview(input)
      setResult(r)
      setConflictMode('overwrite')
    } catch (e) { setError(errMsg(e, '预览失败')) }
    finally { setBusy(false) }
  }

  function pickZip(file: File | undefined) {
    if (!file) return
    if (file.size > 6 * 1024 * 1024) { setError('zip 文件超过 6MB 上限'); return }
    const reader = new FileReader()
    reader.onload = () => {
      const s = String(reader.result ?? '')
      setZipBase64(s.includes(',') ? s.split(',')[1] : s)
      setZipName(file.name)
      reset()
    }
    reader.readAsDataURL(file)
  }

  async function confirm() {
    if (!result?.entry) return
    const entry: Record<string, unknown> = { ...result.entry }
    if (result.conflict && conflictMode === 'save-as') {
      // 另存：name/title 加后缀避开去重键，本地版保留不动
      if (entry.name) entry.name = `${entry.name}-copy`.slice(0, 100)
      entry.title = `${entry.title}（副本）`.slice(0, 255)
    }
    if (result.conflict && conflictMode === 'overwrite' && result.conflict.name) {
      entry.name = result.conflict.name // 对齐已有去重键，确保覆盖而不是新建
    }
    setBusy(true); setError('')
    try {
      const r = await skillImportApi.confirm(entry)
      toast(r.updated ? '已覆盖更新到你的 Skill 收藏' : '已导入到你的 Skill 收藏（私有）')
      onDone()
      onClose()
    } catch (e) { setError(errMsg(e, '导入失败')) }
    finally { setBusy(false) }
  }

  const p = result?.preview
  return (
    <OpsDialog title="导入 Skill" onClose={onClose}
      footer={(
        <>
          <span className="flex-1" />
          <Button variant="outline" disabled={busy} onClick={onClose}>取消</Button>
          {p
            ? <Button disabled={busy} onClick={confirm}>{busy ? '导入中…' : '确认导入（私有）'}</Button>
            : <Button disabled={busy} onClick={() => doPreview()}>{busy ? '读取中…' : '预览'}</Button>}
        </>
      )}>
      <div className="flex flex-col gap-3.5">
        <SegControl value={mode} ariaLabel="导入方式"
          onChange={(v) => { setMode(v); reset() }}
          options={[
            { value: 'url', label: 'GitHub 链接' },
            { value: 'paste', label: '粘贴全文' },
            { value: 'zip', label: '上传 zip' },
          ]} />
        {mode === 'url' && (
          <Field label="仓库或 SKILL.md 文件链接"
            hint="支持 github.com 仓库链接（自动找根目录或 skills/ 下的 Skill）、blob 文件链接、raw 链接。整包导入：SKILL.md 连同 scripts/references 等源码一起保存，导入为私有收藏并记录来源与许可证。">
            <Input value={url} inputMode="url" autoFocus placeholder="https://github.com/owner/repo 或 …/blob/main/skills/xxx/SKILL.md"
              onChange={(e) => { setUrl(e.target.value); reset() }} />
          </Field>
        )}
        {mode === 'paste' && (
          <Field label="SKILL.md 全文" hint="粘贴带 frontmatter（name/description）的完整内容，正文原样保留。">
            <Textarea rows={10} value={text} autoFocus className={textareaClass}
              placeholder={'---\nname: my-skill\ndescription: 什么时候用这个 Skill\n---\n\n# 标题\n…'}
              onChange={(e) => { setText(e.target.value); reset() }} />
          </Field>
        )}
        {mode === 'zip' && (
          <Field label="zip 文件" hint="压缩包内含 SKILL.md 即可（多层目录自动查找），整包文件一起导入。上限 6MB / 解压 5MB / 200 个文件，单文件 512KB。">
            <div className="flex items-center gap-2.5">
              <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>选择 zip</Button>
              <span className="min-w-0 truncate text-[13.5px] text-muted-foreground">{zipName || '未选择文件'}</span>
              <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden"
                aria-label="选择 zip 文件" onChange={(e) => pickZip(e.target.files?.[0])} />
            </div>
          </Field>
        )}
        {error && errBox(error)}
        {result?.candidates && (
          <div className="flex flex-col gap-2">
            <p className="text-[13.5px] text-muted-foreground">{result.warnings[0] ?? '选一个 Skill 导入：'}</p>
            <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto">
              {result.candidates.map((c) => (
                <Button key={c.path} type="button" variant="outline" size="sm" disabled={busy}
                  onClick={() => { setUrl(c.url); void doPreview(c.url) }}>
                  {c.name}
                </Button>
              ))}
            </div>
          </div>
        )}
        {p && (
          <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface px-3.5 py-3" data-skill-preview>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-semibold [overflow-wrap:anywhere]">{p.title}</span>
              {p.name && <Badge variant="outline">{p.name}</Badge>}
              <Badge variant="outline">正文 {p.contentLength} 字</Badge>
              {p.fileCount != null && <Badge variant="outline">整包 {p.fileCount} 个文件</Badge>}
            </div>
            {p.description && <p className="text-[13.5px] text-muted-foreground [overflow-wrap:anywhere]">{p.description}</p>}
            {p.sourceUrl && (
              <p className="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
                来源：<a className="underline underline-offset-4" href={p.sourceUrl} target="_blank" rel="noopener">{p.sourceUrl}</a>
                {p.commit && <> · commit {p.commit.slice(0, 7)}</>}
              </p>
            )}
            {p.licenseUrl && (
              <p className="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
                许可证：<a className="underline underline-offset-4" href={p.licenseUrl} target="_blank" rel="noopener">{p.licenseUrl}</a>
              </p>
            )}
            {p.files && p.files.length > 1 && (
              <ul className="max-h-36 overflow-y-auto rounded-md border border-border bg-surface-2/40 px-3 py-2 font-mono text-[12px] text-muted-foreground" data-preview-files>
                {p.files.map((f) => (
                  <li key={f.path} className="truncate">{f.path}{f.binary ? '（二进制，只记录）' : ''}</li>
                ))}
              </ul>
            )}
            {result.skipped && result.skipped.length > 0 && (
              <div className="text-[13px] text-muted-foreground">
                <p>以下文件跳过未导入：</p>
                <ul className="list-disc pl-5">
                  {result.skipped.map((sk) => <li key={sk.path} className="[overflow-wrap:anywhere]">{sk.path}：{sk.reason}</li>)}
                </ul>
              </div>
            )}
            {result.warnings.map((w) => (
              <p key={w} className="text-[13px] text-muted-foreground">{w}</p>
            ))}
            {result.conflict && (
              <div className="mt-1 flex flex-col gap-2 border-t border-border pt-2.5">
                <p className="text-[13.5px]">已存在同名 Skill「{result.conflict.title}」，怎么处理？</p>
                <SegControl value={conflictMode} ariaLabel="同名处理" onChange={setConflictMode}
                  options={[
                    { value: 'overwrite', label: '覆盖已有' },
                    { value: 'save-as', label: '另存一份' },
                  ]} />
                <p className="text-[13px] text-muted-foreground">
                  {conflictMode === 'overwrite'
                    ? '覆盖前会自动快照，整理错了可恢复。'
                    : '另存会自动加后缀，两份并存。'}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </OpsDialog>
  )
}

export function SkillUpdateDialog({ skillId, title, onClose, onDone }: {
  skillId: number; title: string; onClose: () => void; onDone: () => void
}) {
  const [busy, setBusy] = useState(true)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState('')
  const [check, setCheck] = useState<SkillUpdateCheck | null>(null)

  useEffect(() => {
    let alive = true
    skillImportApi.checkUpdate(skillId)
      .then((r) => { if (alive) setCheck(r) })
      .catch((e) => { if (alive) setError(errMsg(e, '检查更新失败')) })
      .finally(() => { if (alive) setBusy(false) })
    return () => { alive = false }
  }, [skillId])

  async function apply(mode: 'overwrite' | 'save-as') {
    setApplying(true); setError('')
    try {
      await skillImportApi.applyUpdate(skillId, mode)
      toast(mode === 'save-as' ? '上游新版已另存为新 Skill，本地版保留' : '已更新到上游最新版（更新前已快照）')
      onDone()
      onClose()
    } catch (e) { setError(errMsg(e, '更新失败')) }
    finally { setApplying(false) }
  }

  const hasUpdate = check?.status === 'update-available'
  return (
    <OpsDialog title={`检查更新 · ${title}`} onClose={onClose}
      footer={(
        <>
          <span className="flex-1" />
          <Button variant="outline" disabled={applying} onClick={onClose}>关闭</Button>
          {hasUpdate && (
            <>
              <Button variant="outline" disabled={applying} onClick={() => apply('save-as')}>
                另存为新 Skill
              </Button>
              <Button variant={check.localModified ? 'destructive' : 'default'} disabled={applying}
                onClick={() => apply('overwrite')}>
                {applying ? '更新中…' : check.localModified ? '覆盖本地修改并更新' : '确认更新'}
              </Button>
            </>
          )}
        </>
      )}>
      <div className="flex flex-col gap-3">
        {busy && <p className="text-[13.5px] text-muted-foreground">正在拉取上游整包文件对比…</p>}
        {error && errBox(error)}
        {check && !hasUpdate && (
          <p className="text-[14px]" data-update-latest>
            已是最新{check.upstream.commit ? `（上游 commit ${check.upstream.commit.slice(0, 7)}）` : ''}，不用更新。
            {check.localModified && '你本地改过这个 Skill，本地修改保留不动。'}
          </p>
        )}
        {check && hasUpdate && (
          <div className="flex flex-col gap-2" data-update-diff>
            <p className="text-[14px] font-medium">上游有新版：</p>
            <ul className="list-disc pl-5 text-[13.5px] text-muted-foreground">
              {check.diff?.nameChanged && <li>名称：{check.current.name ?? '（无）'} → {check.upstream.name ?? '（无）'}</li>}
              {check.diff?.descriptionChanged && (
                <li className="[overflow-wrap:anywhere]">描述有变化：{check.upstream.description ?? '（上游已删除描述）'}</li>
              )}
              <li>正文新增 {check.diff?.addedLines ?? 0} 行、删除 {check.diff?.removedLines ?? 0} 行（上游共 {check.upstream.contentLength} 字）</li>
              {check.diff?.files && (check.diff.files.added.length > 0 || check.diff.files.modified.length > 0 || check.diff.files.removed.length > 0) && (
                <li>
                  整包文件变化（上游共 {check.upstream.fileCount ?? '?'} 个）：
                  {check.diff.files.added.length > 0 && <>新增 {check.diff.files.added.join('、')}；</>}
                  {check.diff.files.modified.length > 0 && <>修改 {check.diff.files.modified.join('、')}；</>}
                  {check.diff.files.removed.length > 0 && <>删除 {check.diff.files.removed.join('、')}</>}
                </li>
              )}
              {check.upstream.commit && (
                <li>上游 commit {check.upstream.commit.slice(0, 7)}
                  {check.current.commit ? `（导入时 ${check.current.commit.slice(0, 7)}）` : ''}</li>
              )}
            </ul>
            <p className="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
              来源：<a className="underline underline-offset-4" href={check.upstream.sourceUrl} target="_blank" rel="noopener">{check.upstream.sourceUrl}</a>
              {check.upstream.licenseUrl && (
                <> · <a className="underline underline-offset-4" href={check.upstream.licenseUrl} target="_blank" rel="noopener">许可证</a></>
              )}
            </p>
            {check.localModified ? (
              <Alert variant="destructive" className="border-bad/45 bg-bad/[0.08] px-3.5 py-2.5">
                <AlertDescription className="text-[13.5px]">
                  你本地改过这个 Skill。直接覆盖会丢掉本地修改（更新前有快照可恢复）；
                  想两份都留，选「另存为新 Skill」。
                </AlertDescription>
              </Alert>
            ) : (
              <p className="text-[13px] text-muted-foreground">更新前会自动快照，更新错了可恢复。</p>
            )}
          </div>
        )}
      </div>
    </OpsDialog>
  )
}
