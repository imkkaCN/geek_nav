'use client'
// 手动新建/编辑 Skill 的整包文件管理：上传文件夹、上传 zip、逐个添加文件、改名/删除/预览。
// 限制与导入一致（单文件 ≤512KB、整包文本 ≤5MB、≤200 个），超限逐条提示跳过。
import { useEffect, useRef, useState } from 'react'
import { FilePlus2, FolderUp, PackageOpen, Pencil, Trash2 } from 'lucide-react'
import { skillFilesApi, skillImportApi } from '@/api/content'
import { errMsg } from '@/utils/permissions'
import { toast } from '@/components/common/toast'
import { Field, textareaClass } from '@/components/common/form'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

export interface EditableSkillFile {
  path: string
  content: string | null
  binary: boolean
  size?: number
  hash?: string
}

const MAX_FILE = 512 * 1024
const MAX_TOTAL = 5 * 1024 * 1024
const MAX_FILES = 200
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|bmp|pdf|zip|gz|tgz|bz2|xz|7z|rar|tar|exe|dll|so|dylib|bin|dat|woff2?|ttf|otf|mp3|mp4|mov|wav|pyc|class|jar|wasm|db|sqlite3?)$/i
const safePath = (p: string) =>
  !!p && p.length <= 512 && !p.startsWith('/') && !p.includes('\\')
  && p.split('/').every((s) => s !== '' && s !== '.' && s !== '..')

export default function SkillFileManager({ skillId, files, onChange, onSkillMd }: {
  /** 编辑已有 Skill 时传 id，自动加载现有整包；新建传 null */
  skillId: number | null
  files: EditableSkillFile[]
  onChange: (files: EditableSkillFile[]) => void
  /** 上传文件夹/zip 里有 SKILL.md 时回调正文（填进内容框） */
  onSkillMd?: (md: string) => void
}) {
  const [selected, setSelected] = useState<string>('')
  const [newPath, setNewPath] = useState('')
  const [newContent, setNewContent] = useState('')
  const [renaming, setRenaming] = useState<string>('')
  const [renameValue, setRenameValue] = useState('')
  const folderRef = useRef<HTMLInputElement>(null)
  const zipRef = useRef<HTMLInputElement>(null)
  const loadedFor = useRef<number | null>(null)

  // 编辑已有：加载整包（含内容）进编辑状态；SKILL.md 正文以内容框为准，不进文件列表重复编辑
  useEffect(() => {
    if (!skillId || loadedFor.current === skillId) return
    loadedFor.current = skillId
    void (async () => {
      try {
        const { files: metas, hasPackage } = await skillFilesApi.list(skillId)
        if (!hasPackage) return
        const loaded: EditableSkillFile[] = []
        for (const m of metas) {
          if (/^skill\.md$/i.test(m.path)) continue
          if (m.binary || !m.hasContent) {
            loaded.push({ path: m.path, content: null, binary: true, size: m.size, hash: m.hash })
          } else {
            const r = await skillFilesApi.content(skillId, m.path)
            loaded.push({ path: m.path, content: r.content, binary: false, size: m.size, hash: m.hash })
          }
        }
        onChange(loaded)
      } catch { /* 加载失败不阻断编辑，保存时不带 files 则保留原整包 */ }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skillId])

  function merge(incoming: EditableSkillFile[], sourceLabel: string) {
    const map = new Map(files.map((f) => [f.path, f]))
    const skipped: string[] = []
    let total = files.reduce((n, f) => n + (f.binary ? 0 : (f.size ?? new Blob([f.content ?? '']).size)), 0)
    for (const f of incoming) {
      if (/^skill\.md$/i.test(f.path)) {
        if (f.content != null) onSkillMd?.(f.content)
        continue
      }
      if (!safePath(f.path)) { skipped.push(`${f.path}（路径不合法）`); continue }
      const size = f.size ?? new Blob([f.content ?? '']).size
      if (!f.binary && size > MAX_FILE) { skipped.push(`${f.path}（超过 512KB）`); continue }
      if (!map.has(f.path) && map.size >= MAX_FILES) { skipped.push(`${f.path}（超过 ${MAX_FILES} 个文件）`); continue }
      if (!f.binary && total + size > MAX_TOTAL) { skipped.push(`${f.path}（整包超过 5MB）`); continue }
      if (!f.binary) total += size
      map.set(f.path, { ...f, size })
    }
    onChange([...map.values()].sort((a, b) => a.path.localeCompare(b.path)))
    toast(skipped.length
      ? `${sourceLabel}完成，跳过 ${skipped.length} 个：${skipped.slice(0, 3).join('；')}`
      : `${sourceLabel}完成，共 ${map.size} 个附带文件`, skipped.length ? 'error' : undefined)
  }

  async function pickFolder(list: FileList | null) {
    if (!list?.length) return
    const incoming: EditableSkillFile[] = []
    for (const file of Array.from(list)) {
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
      // 去掉最外层文件夹名，保留 Skill 内相对路径
      const path = rel.includes('/') ? rel.split('/').slice(1).join('/') : rel
      if (!path || path.split('/').some((s) => s === '.git' || s === 'node_modules' || s === '__pycache__')) continue
      if (BINARY_EXT.test(path)) {
        incoming.push({ path, content: null, binary: true, size: file.size })
      } else {
        const text = await file.text()
        if (text.includes('\0')) incoming.push({ path, content: null, binary: true, size: file.size })
        else incoming.push({ path, content: text, binary: false, size: file.size })
      }
    }
    merge(incoming, '文件夹上传')
  }

  async function pickZip(file: File | undefined) {
    if (!file) return
    if (file.size > 6 * 1024 * 1024) { toast('zip 文件超过 6MB 上限', 'error'); return }
    try {
      const buf = await file.arrayBuffer()
      let bin = ''
      const bytes = new Uint8Array(buf)
      for (let i = 0; i < bytes.length; i += 0x8000)
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      const r = await skillImportApi.preview({ mode: 'zip', zipBase64: btoa(bin), fileName: file.name })
      const entryFiles = (r.entry?.files as EditableSkillFile[] | undefined) ?? []
      merge(entryFiles, 'zip 上传')
      if (r.skipped?.length) toast(`跳过 ${r.skipped.length} 个：${r.skipped.map((s) => s.path).join('、')}`, 'error')
    } catch (e) { toast(errMsg(e, 'zip 读取失败'), 'error') }
  }

  function addFile() {
    const path = newPath.trim()
    if (!safePath(path)) { toast('路径不合法，如 scripts/run.py', 'error'); return }
    if (/^skill\.md$/i.test(path)) { toast('SKILL.md 就是上面的内容框，不用重复添加', 'error'); return }
    merge([{ path, content: newContent, binary: false }], '添加文件')
    setSelected(path)
    setNewPath(''); setNewContent('')
  }

  const current = files.find((f) => f.path === selected)
  return (
    <Field label="整包文件（源码）" hint="可放 scripts/references/assets 等目录和代码，详情页文件树查看。单文件 ≤512KB、整包 ≤5MB、≤200 个；二进制只记录。保存前自动快照。">
      <div className="flex flex-col gap-2.5 rounded-md border border-border bg-surface-2/40 p-3" data-skill-file-manager>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => folderRef.current?.click()}>
            <FolderUp />上传文件夹
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => zipRef.current?.click()}>
            <PackageOpen />上传 zip
          </Button>
          <Badge variant="outline">{files.length} 个附带文件</Badge>
          <input ref={folderRef} type="file" className="hidden" aria-label="上传 Skill 文件夹"
            {...({ webkitdirectory: '' } as Record<string, string>)}
            onChange={(e) => { void pickFolder(e.target.files); e.target.value = '' }} />
          <input ref={zipRef} type="file" accept=".zip,application/zip" className="hidden" aria-label="上传 Skill zip"
            onChange={(e) => { void pickZip(e.target.files?.[0]); e.target.value = '' }} />
        </div>

        {files.length > 0 && (
          <ul className="flex max-h-44 flex-col overflow-y-auto rounded-md border border-border bg-surface">
            {files.map((f) => (
              <li key={f.path} className={cn('flex items-center gap-1.5 px-2 py-1 text-[13px]',
                selected === f.path && 'bg-surface-2')}>
                {renaming === f.path ? (
                  <>
                    <Input value={renameValue} className="h-7 flex-1 font-mono text-[12.5px]" autoFocus
                      aria-label="新路径" onChange={(e) => setRenameValue(e.target.value)} />
                    <Button type="button" size="sm" className="h-7" onClick={() => {
                      const next = renameValue.trim()
                      if (!safePath(next) || /^skill\.md$/i.test(next)) { toast('路径不合法', 'error'); return }
                      if (files.some((x) => x.path === next && x.path !== f.path)) { toast('已有同名文件', 'error'); return }
                      onChange(files.map((x) => (x.path === f.path ? { ...x, path: next } : x))
                        .sort((a, b) => a.path.localeCompare(b.path)))
                      setSelected(next); setRenaming('')
                    }}>确定</Button>
                    <Button type="button" variant="outline" size="sm" className="h-7" onClick={() => setRenaming('')}>取消</Button>
                  </>
                ) : (
                  <>
                    <Button type="button" variant="ghost" size="sm"
                      className="h-7 min-w-0 flex-1 justify-start px-1 font-mono text-[12.5px] font-normal"
                      onClick={() => setSelected(selected === f.path ? '' : f.path)}>
                      <span className="truncate">{f.path}</span>
                      {f.binary && <Badge variant="outline" className="ml-1 shrink-0">二进制</Badge>}
                    </Button>
                    <Button type="button" variant="ghost" size="sm" className="h-7 px-1.5" aria-label={`改名 ${f.path}`}
                      onClick={() => { setRenaming(f.path); setRenameValue(f.path) }}>
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button type="button" variant="ghost" size="sm" className="h-7 px-1.5" aria-label={`删除 ${f.path}`}
                      onClick={() => {
                        onChange(files.filter((x) => x.path !== f.path))
                        if (selected === f.path) setSelected('')
                      }}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

        {current && (
          current.binary || current.content == null
            ? <p className="text-[13px] text-muted-foreground">二进制文件，只记录路径和大小，未保存内容。</p>
            : (
              <Field label={`编辑 ${current.path}`}>
                <Textarea rows={8} value={current.content} className={cn(textareaClass, 'font-mono text-[12.5px]')}
                  aria-label={`文件内容 ${current.path}`}
                  onChange={(e) => onChange(files.map((x) =>
                    x.path === current.path ? { ...x, content: e.target.value, size: undefined } : x))} />
              </Field>
            )
        )}

        <div className="flex flex-col gap-2 border-t border-border pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Input value={newPath} placeholder="相对路径，如 scripts/run.py" aria-label="新文件相对路径"
              className="h-8 min-w-[200px] flex-1 font-mono text-[12.5px]"
              onChange={(e) => setNewPath(e.target.value)} />
            <Button type="button" variant="outline" size="sm" onClick={addFile}>
              <FilePlus2 />添加文件
            </Button>
          </div>
          <Textarea rows={4} value={newContent} placeholder="文件代码内容…" aria-label="新文件内容"
            className={cn(textareaClass, 'font-mono text-[12.5px]')}
            onChange={(e) => setNewContent(e.target.value)} />
        </div>
      </div>
    </Field>
  )
}
