'use client'
// Skill 整包文件树 + 源码查看：SKILL.md 默认友好渲染，其他文件等宽源码（行号/复制/语言标识）。
// 源码只展示不执行。移动端文件列表折叠在上方，桌面端左侧文件树。
import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, File, FileCode2, Folder, FolderOpen } from 'lucide-react'
import { skillFilesApi, type SkillFileMeta } from '@/api/content'
import { errMsg } from '@/utils/permissions'
import { CopyButton } from '@/components/common/CopyButton'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import Markdown from './Markdown'

const LANG: Record<string, string> = {
  py: 'Python', js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', ts: 'TypeScript',
  tsx: 'TSX', jsx: 'JSX', sh: 'Shell', bash: 'Shell', zsh: 'Shell', json: 'JSON',
  yaml: 'YAML', yml: 'YAML', toml: 'TOML', md: 'Markdown', txt: '文本', html: 'HTML',
  css: 'CSS', sql: 'SQL', go: 'Go', rs: 'Rust', java: 'Java', rb: 'Ruby', php: 'PHP',
  c: 'C', h: 'C', cpp: 'C++', cs: 'C#', swift: 'Swift', kt: 'Kotlin', xml: 'XML', csv: 'CSV',
}
export const langOf = (path: string) => {
  const base = path.split('/').pop() ?? path
  if (/^dockerfile$/i.test(base)) return 'Dockerfile'
  if (/^makefile$/i.test(base)) return 'Makefile'
  const ext = base.includes('.') ? base.split('.').pop()!.toLowerCase() : ''
  return LANG[ext] ?? (ext ? ext.toUpperCase() : '文本')
}
const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

interface TreeNode { name: string; path: string; dir: boolean; children: TreeNode[]; meta?: SkillFileMeta }
function buildTree(files: SkillFileMeta[]): TreeNode[] {
  const roots: TreeNode[] = []
  const dirs = new Map<string, TreeNode>()
  const sorted = [...files].sort((a, b) =>
    (/^skill\.md$/i.test(a.path) ? -1 : /^skill\.md$/i.test(b.path) ? 1 : a.path.localeCompare(b.path)))
  for (const f of sorted) {
    const parts = f.path.split('/')
    let level = roots
    let prefix = ''
    for (let i = 0; i < parts.length - 1; i++) {
      prefix = prefix ? `${prefix}/${parts[i]}` : parts[i]
      let node = dirs.get(prefix)
      if (!node) {
        node = { name: parts[i], path: prefix, dir: true, children: [] }
        dirs.set(prefix, node)
        level.push(node)
      }
      level = node.children
    }
    level.push({ name: parts[parts.length - 1], path: f.path, dir: false, children: [], meta: f })
  }
  const sortLevel = (list: TreeNode[]) => {
    list.sort((a, b) => Number(b.dir) - Number(a.dir)
      || (/^skill\.md$/i.test(a.path) ? -1 : /^skill\.md$/i.test(b.path) ? 1 : a.name.localeCompare(b.name)))
    list.forEach((n) => sortLevel(n.children))
  }
  sortLevel(roots)
  return roots
}

export default function SkillFiles({ skillId, mdContent }: { skillId: number; mdContent: string }) {
  const [files, setFiles] = useState<SkillFileMeta[] | null>(null)
  const [hasPackage, setHasPackage] = useState(false)
  const [selected, setSelected] = useState('SKILL.md')
  const [content, setContent] = useState<string | null>(null)
  const [binary, setBinary] = useState(false)
  const [loadingFile, setLoadingFile] = useState(false)
  const [error, setError] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [treeOpenMobile, setTreeOpenMobile] = useState(false)

  useEffect(() => {
    let alive = true
    skillFilesApi.list(skillId)
      .then((r) => { if (alive) { setFiles(r.files); setHasPackage(r.hasPackage) } })
      .catch(() => { if (alive) setFiles([]) })
    return () => { alive = false }
  }, [skillId])

  const tree = useMemo(() => buildTree(files ?? []), [files])
  const isMd = /^skill\.md$/i.test(selected)

  async function openFile(path: string) {
    setSelected(path)
    setTreeOpenMobile(false)
    setError('')
    if (/^skill\.md$/i.test(path)) { setContent(null); setBinary(false); return }
    setLoadingFile(true)
    try {
      const r = await skillFilesApi.content(skillId, path)
      setContent(r.content)
      setBinary(r.binary || r.content == null)
    } catch (e) { setError(errMsg(e, '文件读取失败')) }
    finally { setLoadingFile(false) }
  }

  const renderNode = (node: TreeNode, depth: number): React.ReactNode => {
    if (node.dir) {
      const closed = collapsed.has(node.path)
      return (
        <div key={node.path}>
          <Button type="button" variant="ghost" size="sm"
            className="h-7 w-full justify-start gap-1 px-1.5 text-[13px] font-normal"
            style={{ paddingLeft: 6 + depth * 14 }}
            onClick={() => setCollapsed((prev) => {
              const next = new Set(prev)
              if (next.has(node.path)) next.delete(node.path); else next.add(node.path)
              return next
            })}>
            {closed ? <ChevronRight className="size-3.5 shrink-0" /> : <ChevronDown className="size-3.5 shrink-0" />}
            {closed ? <Folder className="size-3.5 shrink-0" /> : <FolderOpen className="size-3.5 shrink-0" />}
            <span className="truncate">{node.name}</span>
          </Button>
          {!closed && node.children.map((c) => renderNode(c, depth + 1))}
        </div>
      )
    }
    const active = selected === node.path
    return (
      <Button key={node.path} type="button" variant="ghost" size="sm"
        data-skill-file={node.path}
        className={cn('h-7 w-full justify-start gap-1 px-1.5 text-[13px] font-normal',
          active && 'bg-surface-2 font-medium text-foreground')}
        style={{ paddingLeft: 6 + depth * 14 + 18 }}
        onClick={() => void openFile(node.path)}>
        {node.meta?.binary ? <File className="size-3.5 shrink-0" /> : <FileCode2 className="size-3.5 shrink-0" />}
        <span className="min-w-0 flex-1 truncate text-left">{node.name}</span>
        {node.meta && <span className="shrink-0 text-[11px] text-faint">{fmtSize(node.meta.size)}</span>}
      </Button>
    )
  }

  const treeBox = (
    <nav aria-label="Skill 文件" className="flex flex-col">
      {tree.map((n) => renderNode(n, 0))}
    </nav>
  )

  const lines = (content ?? '').split('\n')
  return (
    <section data-skill-files className="mt-1">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-[15px] font-semibold">整包文件</h2>
        <Badge variant="outline">{files ? `${files.length} 个文件` : '加载中…'}</Badge>
        {!hasPackage && files && <span className="text-[12.5px] text-muted-foreground">仅 SKILL.md（旧收藏无整包，点检查更新可补齐源码）</span>}
        <span className="flex-1" />
        <span className="text-[12px] text-faint">源码只展示，不执行</span>
      </div>
      <div className="flex items-start gap-3 max-md:flex-col">
        <div className="w-[240px] shrink-0 max-md:w-full">
          <Button type="button" variant="outline" size="sm" className="w-full justify-between md:hidden"
            onClick={() => setTreeOpenMobile((v) => !v)}>
            <span className="truncate font-mono text-[12.5px]">{selected}</span>
            {treeOpenMobile ? <ChevronDown /> : <ChevronRight />}
          </Button>
          <div className={cn('rounded-md border border-border bg-surface-2/40 p-1.5',
            treeOpenMobile ? 'mt-2 block' : 'max-md:hidden')}>
            {files === null
              ? <p className="px-2 py-1 text-[13px] text-muted-foreground">加载文件列表…</p>
              : treeBox}
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="min-w-0 truncate font-mono text-[13px] font-medium">{selected}</span>
            <Badge variant="outline">{langOf(selected)}</Badge>
            <span className="flex-1" />
            {!isMd && content != null && (
              <CopyButton variant="outline" size="sm" label="复制源码" text={content}
                okMsg="已复制源码" fallbackTitle={`复制 ${selected}`} />
            )}
          </div>
          {error && <p className="text-[13.5px] text-bad">{error}</p>}
          {isMd
            ? (mdContent?.trim() ? <Markdown content={mdContent} /> : <p className="text-muted-foreground">暂无正文。</p>)
            : loadingFile
              ? <p className="text-[13.5px] text-muted-foreground">读取中…</p>
              : binary
                ? <p className="rounded-md border border-border bg-surface-2/50 px-3.5 py-3 text-[13.5px] text-muted-foreground">
                    二进制文件，只记录了路径和大小，未保存内容。请到来源仓库获取原文件。
                  </p>
                : (
                  <div className="overflow-x-auto rounded-md border border-border bg-surface-2/40" data-skill-source>
                    <table className="w-full border-collapse font-mono text-[12.5px] leading-[1.65]">
                      <tbody>
                        {lines.map((line, i) => (
                          <tr key={i} className="hover:bg-surface-2/70">
                            <td className="w-10 shrink-0 px-2 text-right align-top text-faint select-none">{i + 1}</td>
                            <td className="px-2 whitespace-pre">{line || ' '}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
        </div>
      </div>
    </section>
  )
}
