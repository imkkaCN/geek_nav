'use client'
// 分类组合框 + 标签芯片输入（提示词/Skill/知识库新建编辑弹框共用）
// 分类：下拉选自己用过的，也可直接输入新分类；标签：回车/逗号加一个芯片，可删，
// 聚焦时下拉建议历史标签。存储格式不变（分类字符串 / 标签逗号分隔）。
import { useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export const splitTagList = (tags?: string | null) =>
  (tags || '').split(/[,，、\s]+/).map((t) => t.trim()).filter(Boolean)

const uniq = (list: string[]) => {
  const seen = new Set<string>()
  return list.filter((x) => {
    const k = x.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

function SuggestionList({ items, highlight, onPick, emptyHint, selected }: {
  items: string[]
  highlight: number
  selected?: string
  onPick: (v: string) => void
  emptyHint?: string
}) {
  if (!items.length && !emptyHint) return null
  return (
    <div data-slot="popover-content" role="listbox"
      className="absolute inset-x-0 top-full z-50 mt-1.5 max-h-56 overflow-y-auto rounded-[14px] border border-border bg-popover p-1 text-popover-foreground shadow-[var(--shadow),var(--inner-hl)]">
      {items.map((item, i) => (
        <button key={item} type="button" role="option" aria-selected={i === highlight}
          className={cn(
            'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13.5px] transition-colors',
            i === highlight ? 'bg-surface-2' : 'hover:bg-surface-2',
          )}
          onMouseDown={(e) => { e.preventDefault(); onPick(item) }}>
          <span className="min-w-0 flex-1 truncate">{item}</span>
          {selected != null && item === selected && <Check className="size-3.5 shrink-0" />}
        </button>
      ))}
      {emptyHint && (
        <p className="px-2.5 py-2 text-[12.5px] text-faint">{emptyHint}</p>
      )}
    </div>
  )
}

/** 分类：下拉选历史分类 + 可输入新分类 */
export function CategoryCombobox({ value, onChange, options, placeholder, maxLength = 64, id }: {
  value: string
  onChange: (v: string) => void
  options: string[]
  placeholder?: string
  maxLength?: number
  id?: string
}) {
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const all = useMemo(() => uniq(options.map((o) => o.trim()).filter(Boolean)), [options])
  const q = value.trim().toLowerCase()
  const filtered = all.filter((o) => !q || o.toLowerCase().includes(q))
  const isNew = !!q && !all.some((o) => o.toLowerCase() === q)

  const pick = (v: string) => { onChange(v); setOpen(false); setHighlight(-1) }

  return (
    <div className="relative">
      <Input id={id} ref={inputRef} value={value} maxLength={maxLength}
        placeholder={placeholder} autoComplete="off" role="combobox"
        aria-expanded={open} aria-haspopup="listbox" className="pr-9"
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setHighlight(-1) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setOpen(true)
            setHighlight((h) => {
              const n = filtered.length
              if (!n) return -1
              return e.key === 'ArrowDown' ? (h + 1) % n : (h - 1 + n) % n
            })
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (open && highlight >= 0 && filtered[highlight]) pick(filtered[highlight])
            else setOpen(false)
          } else if (e.key === 'Escape' && open) {
            e.stopPropagation(); setOpen(false)
          }
        }} />
      <button type="button" tabIndex={-1} aria-label="选择已有分类"
        className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-faint transition-colors hover:text-foreground"
        onMouseDown={(e) => {
          e.preventDefault()
          inputRef.current?.focus()
          setOpen((o) => !o)
        }}>
        <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (filtered.length > 0 || isNew) && (
        <SuggestionList items={filtered} highlight={highlight} onPick={pick} selected={value.trim()}
          emptyHint={isNew ? `回车使用新分类「${value.trim()}」` : undefined} />
      )}
    </div>
  )
}

/** 标签：回车/逗号加芯片，可删，下拉建议历史标签。value/onChange 为逗号分隔字符串 */
export function TagsInput({ value, onChange, suggestions, placeholder, id }: {
  value: string
  onChange: (v: string) => void
  suggestions: string[]
  placeholder?: string
  id?: string
}) {
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const tags = splitTagList(value)

  const commit = (next: string[]) => {
    const clean = uniq(next.map((t) => t.trim()).filter(Boolean))
    // 存储上限 255：超限的尾部标签不加入，避免保存时被截断
    const kept: string[] = []
    for (const t of clean) {
      if ([...kept, t].join(',').length > 255) break
      kept.push(t)
    }
    onChange(kept.join(','))
  }
  const addDraft = (raw: string) => {
    const parts = splitTagList(raw)
    if (parts.length) commit([...tags, ...parts])
    setDraft('')
    setHighlight(-1)
  }
  const remove = (t: string) => commit(tags.filter((x) => x !== t))

  const pool = useMemo(
    () => uniq(suggestions.flatMap((s) => splitTagList(s))),
    [suggestions],
  )
  const q = draft.trim().toLowerCase()
  const filtered = pool.filter((s) =>
    !tags.some((t) => t.toLowerCase() === s.toLowerCase())
    && (!q || s.toLowerCase().includes(q)))

  return (
    <div className="relative">
      <div
        className={cn(
          'flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-[12px] border border-border bg-surface px-2 py-1.5 transition-[color,box-shadow]',
          'focus-within:border-ring focus-within:ring-[3px] focus-within:ring-brand-soft',
        )}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) { e.preventDefault(); inputRef.current?.focus() }
        }}>
        {tags.map((t) => (
          <span key={t}
            className="inline-flex max-w-full items-center gap-1 rounded-md bg-surface-2 py-1 pr-1 pl-2 text-[13px] leading-none">
            <span className="truncate">{t}</span>
            <button type="button" aria-label={`删除标签 ${t}`}
              className="grid size-4 shrink-0 place-items-center rounded-sm text-faint transition-colors hover:text-foreground"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => remove(t)}>
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input id={id} ref={inputRef} value={draft} autoComplete="off" role="combobox"
          aria-expanded={open} aria-haspopup="listbox"
          placeholder={tags.length ? '继续添加…' : placeholder}
          className="min-w-[96px] flex-1 bg-transparent px-1 text-base text-foreground outline-none placeholder:text-placeholder md:text-[15px]"
          onFocus={() => setOpen(true)}
          onBlur={() => { if (draft.trim()) addDraft(draft); setOpen(false) }}
          onChange={(e) => {
            const v = e.target.value
            if (/[,，、]$/.test(v)) addDraft(v)
            else { setDraft(v); setOpen(true); setHighlight(-1) }
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text')
            if (/[,，、\n]/.test(text)) { e.preventDefault(); addDraft(text) }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (open && highlight >= 0 && filtered[highlight]) addDraft(filtered[highlight])
              else if (draft.trim()) addDraft(draft)
            } else if (e.key === 'Backspace' && !draft && tags.length) {
              remove(tags[tags.length - 1])
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setOpen(true)
              setHighlight((h) => {
                const n = filtered.length
                if (!n) return -1
                return e.key === 'ArrowDown' ? (h + 1) % n : (h - 1 + n) % n
              })
            } else if (e.key === 'Escape' && open) {
              e.stopPropagation(); setOpen(false)
            }
          }} />
      </div>
      {open && filtered.length > 0 && (
        <SuggestionList items={filtered} highlight={highlight}
          onPick={(v) => { addDraft(v); inputRef.current?.focus() }} />
      )}
    </div>
  )
}
