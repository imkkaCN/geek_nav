'use client'
// Markdown 渲染：react-markdown + remark-gfm（表格/任务列表）+ rehype-sanitize（防 XSS，原始 HTML 一律消毒）
import { useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'
import { Check, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const text = String(
    (children as any)?.props?.children ?? '',
  ).replace(/\n$/, '')
  return (
    <div className="group relative my-3">
      <pre className="overflow-x-auto rounded-md border border-border bg-surface-2 p-3.5 text-[13px] leading-relaxed">
        {children}
      </pre>
      {text && (
        <Button type="button" variant="outline" size="sm" aria-label="复制代码"
          className="absolute top-2 right-2 h-7 bg-surface px-2 text-[12px] opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100"
          onClick={async () => {
            try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* 忽略 */ }
          }}>
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? '已复制' : '复制'}
        </Button>
      )}
    </div>
  )
}

export default function Markdown({ content, className }: { content: string; className?: string }) {
  return (
    <div className={cn('min-w-0 text-[14.5px] leading-[1.75] [overflow-wrap:anywhere]', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={{
          h1: ({ children }) => <h1 className="mt-5 mb-2.5 text-[20px] font-bold first:mt-0">{children}</h1>,
          h2: ({ children }) => <h2 className="mt-5 mb-2 text-[17px] font-bold first:mt-0">{children}</h2>,
          h3: ({ children }) => <h3 className="mt-4 mb-1.5 text-[15.5px] font-semibold first:mt-0">{children}</h3>,
          h4: ({ children }) => <h4 className="mt-3.5 mb-1 text-[14.5px] font-semibold first:mt-0">{children}</h4>,
          p: ({ children }) => <p className="my-2">{children}</p>,
          ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
          ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
          li: ({ children }) => <li className="[&>input]:mr-1.5">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="my-3 border-l-2 border-border-strong pl-3.5 text-muted-foreground">{children}</blockquote>
          ),
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer"
              className="font-medium text-foreground underline underline-offset-4 hover:opacity-80">{children}</a>
          ),
          code: ({ className: cls, children }) => {
            const block = /language-/.test(cls || '')
            return block
              ? <code className={cn('font-mono', cls)}>{children}</code>
              : <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[13px]">{children}</code>
          },
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-md border border-border">
              <table className="w-full border-collapse text-[13.5px]">{children}</table>
            </div>
          ),
          th: ({ children }) => <th className="border-b border-border bg-surface-2 px-3 py-2 text-left font-semibold">{children}</th>,
          td: ({ children }) => <td className="border-b border-border px-3 py-2 align-top">{children}</td>,
          hr: () => <hr className="my-4 border-border" />,
          img: ({ src, alt }) => (
            // 知识库图片走外链/站内路径，消毒后渲染；不做附件鉴权（MVP 范围外）
            <img src={src} alt={alt || ''} loading="lazy" className="my-3 max-w-full rounded-md border border-border" />
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
