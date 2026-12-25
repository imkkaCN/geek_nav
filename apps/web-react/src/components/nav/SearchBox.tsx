'use client'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { useSettingsStore } from '@/stores/settings'
import EngineLogo from './EngineLogo'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n'

/** 引擎按钮只显示 logo，名称仅在下拉与 aria 中出现；回车直达所选引擎（不筛选卡片） */
const engines = [
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=' },
  { id: 'bing', name: 'Bing 必应', url: 'https://www.bing.com/search?q=' },
  { id: 'baidu', name: '百度', url: 'https://www.baidu.com/s?wd=' },
  { id: 'duckduckgo', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
]

export default function SearchBox() {
  const engineId = useSettingsStore((s) => s.engine)
  const update = useSettingsStore((s) => s.update)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const t = useT()
  const engine = engines.find((e) => e.id === engineId) || engines[0]

  function submit() {
    const q = query.trim()
    if (!q) return
    window.open(engine.url + encodeURIComponent(q), '_blank', 'noopener')
  }
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onSlash = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const el = document.activeElement as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      e.preventDefault()
      inputRef.current?.focus()
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onSlash)
    return () => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onSlash)
    }
  }, [])

  return (
    <div ref={rootRef}
      className="glass-panel relative z-[45] mx-auto mt-6 mb-1.5 flex w-full max-w-[680px] items-center gap-2 rounded-lg px-2 py-1 focus-within:border-foreground focus-within:ring-[3px] focus-within:ring-brand-soft">
      <div className="relative shrink-0">
        <button type="button" aria-label={`搜索引擎：${engine.name}，点击切换`} title={engine.name}
          aria-expanded={open} onClick={() => setOpen(!open)}
          className="flex min-h-11 cursor-pointer items-center gap-1 rounded-md py-1.5 pr-2.5 pl-2 text-muted-foreground hover:bg-surface-2">
          <EngineLogo id={engine.id} size={21} />
          <ChevronDown size={12} strokeWidth={2.4} />
        </button>
        {open && (
          <div role="menu" aria-label={t('chooseEngine')}
            className="absolute top-[calc(100%+10px)] left-0 z-[60] min-w-[190px] rounded-lg border border-border bg-popover p-1.5 shadow-[var(--shadow),var(--inner-hl)] backdrop-blur-xl animate-in fade-in-0 slide-in-from-top-1 duration-150">
            {engines.map((e) => (
              <button key={e.id} type="button" role="menuitem"
                className={`flex hit-44 min-h-[38px] w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13.5px] ${e.id === engine.id ? 'bg-foreground font-medium text-background' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}`}
                onClick={() => { update({ engine: e.id }); setOpen(false) }}>
                <EngineLogo id={e.id} size={22} />{e.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <Input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)}
        type="search" enterKeyHint="search" aria-label={t('search')}
        placeholder={t('searchPlaceholder')}
        className="h-11 min-w-0 flex-1 border-0 bg-transparent px-1 text-base shadow-none outline-none focus-visible:ring-0 md:text-[15px] [&::-webkit-search-cancel-button]:hidden"
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return // 中文输入法选词回车不误搜
          e.preventDefault()
          submit()
        }} />
      {query && (
        <button type="button" aria-label={t('clear')} onClick={() => setQuery('')}
          className="hit-44 grid size-10 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground">
          <X size={16} />
        </button>
      )}
      <kbd aria-hidden className="mr-2 shrink-0 rounded-md border border-border px-[7px] py-0.5 text-[12.5px] text-faint max-sm:hidden">/</kbd>
    </div>
  )
}
