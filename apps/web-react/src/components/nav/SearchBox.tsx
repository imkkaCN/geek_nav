'use client'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { useSettingsStore } from '@/stores/settings'
import EngineLogo from './EngineLogo'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Hint } from '@/components/common/hint'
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
    const onSlash = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const el = document.activeElement as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      e.preventDefault()
      inputRef.current?.focus()
    }
    document.addEventListener('keydown', onSlash)
    return () => document.removeEventListener('keydown', onSlash)
  }, [])

  return (
    <div ref={rootRef}
      className="glass-panel relative z-[45] mx-auto mt-6 mb-1.5 flex w-full max-w-[680px] items-center gap-2 rounded-lg px-2 py-1 focus-within:border-foreground focus-within:ring-[3px] focus-within:ring-brand-soft">
      <DropdownMenu>
        <Hint label={engine.name}>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" aria-label={`搜索引擎：${engine.name}，点击切换`}
              className="min-h-11 shrink-0 gap-1 px-2.5 py-1.5 text-muted-foreground hover:bg-surface-2">
              <EngineLogo id={engine.id} size={21} />
              <ChevronDown size={12} strokeWidth={2.4} />
            </Button>
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent align="start" sideOffset={10} aria-label={t('chooseEngine')}
          className="min-w-[190px] backdrop-blur-xl">
          <DropdownMenuRadioGroup value={engine.id}
            onValueChange={(v) => update({ engine: v })}>
            {engines.map((e) => (
              <DropdownMenuRadioItem key={e.id} value={e.id}
                className={`hit-44 min-h-[38px] gap-2.5 ${e.id === engine.id ? 'bg-foreground font-medium text-background focus:bg-foreground focus:text-background [&_svg]:!text-background' : ''}`}>
                <EngineLogo id={e.id} size={22} />{e.name}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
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
        <Button type="button" variant="ghost" size="icon" aria-label={t('clear')} onClick={() => setQuery('')}
          className="size-10 shrink-0 text-muted-foreground hover:bg-surface-2 hover:text-foreground">
          <X size={16} />
        </Button>
      )}
      <kbd aria-hidden className="mr-2 shrink-0 rounded-md border border-border px-[7px] py-0.5 text-[12.5px] text-faint max-sm:hidden">/</kbd>
    </div>
  )
}
