'use client'
// Skill / 提示词详情页（/skills/:id、/prompts/:id）。
// 样式对齐知识库详情（DetailShell：返回/标题/元信息/操作区/目录），正文复用 Markdown
// （react-markdown + remark-gfm + rehype-sanitize，代码块带复制，原始 HTML 消毒防 XSS）。
// 待办不做详情页（卡片展开查看，见 ContentPage）；知识库已有详情页，不在此重做。
// 编辑复用列表页现有弹窗：跳回列表带 ?edit=<id>，保存后凭 return 参数回到本详情页。
// 未登录/他人私有：后端单条接口统一 404，这里只显示「不存在或无权查看」，不泄露内容。
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Download, ExternalLink, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import { useAuthStore } from '@/stores/auth'
import { promptsApi, skillsApi } from '@/api/content'
import type { PromptDto, SkillDto } from '@/api/types'
import { canManage, errMsg } from '@/utils/permissions'
import { fmtDateTimeShort } from '@/utils/datetime'
import { toast } from '@/components/common/toast'
import { CopyButton } from '@/components/common/CopyButton'
import { SegControl } from '@/components/common/form'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ConfirmDialog } from '@/components/ops/shared'
import Markdown from './Markdown'
import SkillFiles from './SkillFiles'
import { API_BASE } from '@/api/client'
import { SkillUpdateDialog } from './SkillImport'
import { DetailShell, splitTags } from './DetailShell'
import { cn } from '@/lib/utils'

export type DetailKind = 'skills' | 'prompts'
type Row = SkillDto | PromptDto

const META: Record<DetailKind, { noun: string; backLabel: string }> = {
  skills: { noun: 'Skill', backLabel: '返回 Skill' },
  prompts: { noun: '提示词', backLabel: '返回提示词' },
}
const APIS = { skills: skillsApi, prompts: promptsApi }

/** 导出 SKILL.md：已有 frontmatter 原样导出；没有则补 name/description 头（与导入格式对齐） */
export function buildSkillMarkdown(s: SkillDto): string {
  const content = s.content || ''
  if (/^---\r?\n/.test(content)) return content
  const name = (s.name || s.title || 'skill').trim()
  const desc = (s.description || '').trim().replace(/\s+/g, ' ')
  const head = ['---', `name: ${name}`]
  if (desc) head.push(`description: ${desc}`)
  head.push('---', '')
  return `${head.join('\n')}\n${content}`
}

function downloadSkill(s: SkillDto) {
  const blob = new Blob([buildSkillMarkdown(s)], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'SKILL.md'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  toast('已导出 SKILL.md')
}

export default function ContentDetail({ kind }: { kind: DetailKind }) {
  const params = useParams()
  const id = Number(params.id)
  const validId = Number.isInteger(id) && id > 0
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const api = APIS[kind]
  const meta = META[kind]

  const [row, setRow] = useState<Row | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [updateOpen, setUpdateOpen] = useState(false)
  // 提示词默认保留原文格式（占位符/尖括号标签不被 Markdown 吞掉），可切渲染视图
  const [promptView, setPromptView] = useState<'raw' | 'render'>('raw')

  const load = useCallback(async () => {
    if (!validId) { setLoading(false); setError('链接不正确，该条目不存在。'); return }
    setLoading(true); setError('')
    try { setRow(await api.get(id) as Row) }
    catch (e) { setError(errMsg(e, '该条目可能已被删除，或你没有查看权限。')) }
    finally { setLoading(false) }
  }, [api, id, validId])
  useEffect(() => { void load() }, [load, user?.id])

  const manageable = row ? canManage(row, user) : false
  const skill = kind === 'skills' ? (row as SkillDto | null) : null
  const prompt = kind === 'prompts' ? (row as PromptDto | null) : null

  const importHash = skill?.importHash
  const canCheckUpdate = !!skill?.sourceUrl && manageable

  return (
    <>
      <DetailShell
        backTo={`/${kind}`} backLabel={meta.backLabel}
        loading={loading} error={!loading && !row ? (error || '该条目可能已被删除。') : ''}
        notFoundTitle={`${meta.noun}不存在或无权查看`}
        title={row?.title}
        tocContent={skill?.content}
        meta={row && (
          <>
            <Badge variant="outline" className={cn(row.visibility === 'public' &&
              'border-foreground/40 bg-surface-2 text-foreground')}>
              {row.visibility === 'public' ? '公共' : '我的'}
            </Badge>
            {skill?.name && <Badge variant="outline" className="font-mono">{skill.name}</Badge>}
            {skill?.version && <Badge variant="outline">v{skill.version}</Badge>}
            {prompt?.category && <Badge variant="outline">{prompt.category}</Badge>}
            {splitTags(skill?.tags || prompt?.tags).map((t) => (
              <Badge key={t} variant="outline">#{t}</Badge>
            ))}
            
            <span>更新 {fmtDateTimeShort(row.updatedAt)}</span>
          </>
        )}
        actions={row && (
          <>
            <CopyButton variant="outline" size="sm" label="复制全文"
              text={row.content || ''}
              okMsg="已复制全文" fallbackTitle={`复制${meta.noun}「${row.title}」`} />
            {skill && (
              <Button variant="outline" size="sm" onClick={() => downloadSkill(skill)}>
                <Download />导出 SKILL.md
              </Button>
            )}
            {skill && (
              <Button variant="outline" size="sm" asChild>
                <a href={`${API_BASE}/skills/${skill.id}/export.zip`} download>
                  <Download />导出整包 zip
                </a>
              </Button>
            )}
            {skill?.sourceUrl && (
              <Button variant="outline" size="sm" asChild>
                <a href={skill.sourceUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink />来源
                </a>
              </Button>
            )}
            {canCheckUpdate && (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => setUpdateOpen(true)}>
                <RefreshCw />检查更新
              </Button>
            )}
            {manageable && (
              <Button variant="outline" size="sm"
                onClick={() => navigate(`/${kind}?edit=${row.id}&return=${encodeURIComponent(`/${kind}/${row.id}`)}`)}>
                <Pencil />编辑
              </Button>
            )}
            {manageable && (
              <>
                <span className="flex-1" />
                <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
                  <Trash2 />删除
                </Button>
              </>
            )}
          </>
        )}>
        {skill && (
          <>
            {skill.description && (
              <p className="mb-4 text-[14.5px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                {skill.description}
              </p>
            )}
            {(skill.sourceUrl || skill.licenseUrl || importHash || skill.importCommit) && (
              <dl className="mb-4 grid gap-1.5 rounded-md border border-border bg-surface-2/50 px-3.5 py-3 text-[13px]">
                {skill.sourceUrl && (
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="shrink-0 text-muted-foreground">来源</dt>
                    <dd className="min-w-0 [overflow-wrap:anywhere]">
                      <a href={skill.sourceUrl} target="_blank" rel="noopener noreferrer"
                        className="font-medium underline-offset-4 hover:underline">{skill.sourceUrl}</a>
                    </dd>
                  </div>
                )}
                {skill.licenseUrl && (
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="shrink-0 text-muted-foreground">许可证</dt>
                    <dd className="min-w-0 [overflow-wrap:anywhere]">
                      <a href={skill.licenseUrl} target="_blank" rel="noopener noreferrer"
                        className="font-medium underline-offset-4 hover:underline">{skill.licenseUrl}</a>
                    </dd>
                  </div>
                )}
                {skill.importCommit && (
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="shrink-0 text-muted-foreground">导入版本</dt>
                    <dd className="font-mono text-[12px]">{skill.importCommit.slice(0, 12)}</dd>
                  </div>
                )}
                {importHash && (
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="shrink-0 text-muted-foreground">导入哈希</dt>
                    <dd className="min-w-0 font-mono text-[12px] [overflow-wrap:anywhere]">{importHash}</dd>
                  </div>
                )}
              </dl>
            )}
            <SkillFiles skillId={skill.id} mdContent={skill.content || ''} />
          </>
        )}
        {prompt && (
          <>
            <div className="mb-3.5 flex flex-wrap items-center gap-2">
              <SegControl value={promptView} ariaLabel="提示词查看方式" onChange={setPromptView}
                options={[{ value: 'raw', label: '原文' }, { value: 'render', label: 'Markdown 渲染' }]} />
              <span className="text-[12.5px] text-faint">原文保留占位符与换行，复制以原文为准。</span>
            </div>
            {promptView === 'render'
              ? <Markdown content={prompt.content || ''} />
              : (
                <div className="rounded-md border border-border bg-surface-2/50 px-4 py-3.5">
                  <p className="text-[14.5px] leading-[1.8] whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {prompt.content || '暂无内容。'}
                  </p>
                </div>
              )}
          </>
        )}
      </DetailShell>

      {updateOpen && skill && (
        <SkillUpdateDialog skillId={skill.id} title={skill.title}
          onClose={() => setUpdateOpen(false)} onDone={() => void load()} />
      )}
      <ConfirmDialog open={confirmDelete} title={`删除${meta.noun}？`}
        body={`「${row?.title ?? ''}」将被删除，此操作不可恢复。`}
        label={busy ? '处理中…' : '删除'} danger busy={busy}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!row) return
          setBusy(true)
          try { await api.remove(row.id); toast('已删除'); navigate(`/${kind}`) }
          catch (e) { toast(errMsg(e), 'error') }
          finally { setBusy(false) }
        }} />
    </>
  )
}
