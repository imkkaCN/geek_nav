'use client'
// 详情页共享壳：Skill / 提示词 / 待办 / 知识库统一「返回 + 标题区 + 元信息 + 操作区 + 正文（+ 目录）」。
// 正文渲染复用 Markdown（react-markdown + remark-gfm + rehype-sanitize，代码块带复制）。
import { useMemo, useRef, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { StateBox } from '@/components/ops/shared'

export const splitTags = (tags?: string | null) =>
  (tags || '').split(/[,，、\s]+/).map((t) => t.trim()).filter(Boolean)

/** 从 Markdown 提取标题做目录（跳过代码围栏内行） */
export function extractHeadings(content?: string | null) {
  if (!content) return []
  const out: Array<{ level: number; text: string }> = []
  let inFence = false
  for (const line of content.split('\n')) {
    if (/^```/.test(line)) { inFence = !inFence; continue }
    if (inFence) continue
    const m = /^(#{1,4})\s+(.+)$/.exec(line)
    if (m) out.push({ level: m[1].length, text: m[2].replace(/[*_`]/g, '').trim() })
  }
  return out
}

export function DetailShell({ backTo, backLabel, loading, error, notFoundTitle, title, meta, actions, tocContent, children }: {
  backTo: string
  backLabel: string
  loading?: boolean
  /** 非空 = 加载失败 / 不存在 / 无权查看（后端对他人私有统一 404，不泄露存在性） */
  error?: string
  notFoundTitle: string
  title?: ReactNode
  meta?: ReactNode
  actions?: ReactNode
  /** 传 Markdown 全文则在宽屏显示目录（标题 >1 个时） */
  tocContent?: string | null
  children?: ReactNode
}) {
  const navigate = useNavigate()
  const articleRef = useRef<HTMLElement>(null)
  const headings = useMemo(() => extractHeadings(tocContent), [tocContent])
  const scrollToHeading = (idx: number) => {
    const els = articleRef.current?.querySelectorAll('[data-detail-body] h1,[data-detail-body] h2,[data-detail-body] h3,[data-detail-body] h4')
    els?.[idx]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return (
    <main className="page">
      <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate(backTo)}>
        <ArrowLeft />{backLabel}
      </Button>
      {loading ? (
        <div className="mt-4 flex flex-col gap-2.5" aria-busy="true">
          <Skeleton className="h-8 w-2/3 bg-surface" />
          <Skeleton className="min-h-[320px] bg-surface" />
        </div>
      ) : error ? (
        <div className="mt-4">
          <StateBox title={notFoundTitle}>
            <p className="text-[13.5px] text-muted-foreground">{error}</p>
            <Button className="mt-1.5" onClick={() => navigate(backTo)}>{backLabel}</Button>
          </StateBox>
        </div>
      ) : (
        <div className="mt-3 flex items-start gap-4">
          <article ref={articleRef} className="nav-card-surface min-w-0 flex-1 p-5 max-sm:p-4">
            <h1 className="text-[20px] font-bold [overflow-wrap:anywhere]">{title}</h1>
            {meta && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted-foreground">
                {meta}
              </div>
            )}
            {actions && (
              <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
                {actions}
              </div>
            )}
            <div data-detail-body className="mt-4 border-t border-border pt-4">
              {children}
            </div>
          </article>
          {headings.length > 1 && (
            <aside className="nav-card-surface sticky top-[72px] hidden w-[220px] shrink-0 p-3.5 lg:block">
              <p className="mb-2 text-[13px] font-semibold">目录</p>
              <nav className="flex flex-col gap-0.5" aria-label="详情目录">
                {headings.map((h, i) => (
                  <button key={i} type="button" onClick={() => scrollToHeading(i)}
                    className="rounded-md px-2 py-1 text-left text-[13px] text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                    style={{ paddingLeft: 8 + (h.level - 1) * 12 }}>
                    <span className="line-clamp-2">{h.text}</span>
                  </button>
                ))}
              </nav>
            </aside>
          )}
        </div>
      )}
    </main>
  )
}
