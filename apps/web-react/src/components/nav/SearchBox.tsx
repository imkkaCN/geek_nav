'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, CornerDownLeft, Folder as FolderIcon, Globe, Search, X } from 'lucide-react'
import { useSettingsStore } from '@/stores/settings'
import { useNavStore } from '@/stores/nav'
import type { NavGroup, NavItem } from '@/api/types'
import EngineLogo from './EngineLogo'
import FolderCard from './FolderCard'
import ItemIcon from './ItemIcon'
import { collectFolderLinks, countFolderLinks } from '@/utils/folder-tree'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Hint } from '@/components/common/hint'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import LiquidGlassLayer, { liquidLibEnabled } from '@/components/feature/LiquidGlassLayer'

/**
 * Spotlight 式搜索：聚焦放大 + 背景虚化，输入即在玻璃浮层里出结果
 * （文件夹名命中单独成区排在站点前，点击打开文件夹弹框；站点平铺），
 * 浮层底部单独一行网页搜索；
 * ↑↓ 选择（收藏结果与网页行），回车打开选中项，未选时回车走所选引擎，
 * Esc 关闭浮层/清空。结果只在弹框展示，首页内容区不联动。
 */
interface FolderHit {
  kind: 'folder'
  folder: NavItem
  /** 根层文件夹（弹框挂在它身上，pathIds 定位到命中的子文件夹） */
  root: NavItem
  group: NavGroup
  /** 分组名 / … / 父文件夹名（不含自身） */
  path: string
  pathIds: string[]
}
interface LinkHit { kind: 'link'; item: NavItem; group: string }
type SearchHit = FolderHit | LinkHit

const engines = [
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=' },
  { id: 'bing', name: 'Bing 必应', url: 'https://www.bing.com/search?q=' },
  { id: 'baidu', name: '百度', url: 'https://www.baidu.com/s?wd=' },
  { id: 'duckduckgo', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
]

export default function SearchBox() {
  const engineId = useSettingsStore((s) => s.engine)
  const glassOn = useSettingsStore((s) => s.liquidGlass)
  const linkMode = useSettingsStore((s) => s.linkMode)
  const update = useSettingsStore((s) => s.update)
  const query = useNavStore((s) => s.searchQuery)
  const setQuery = useNavStore((s) => s.setSearchQuery)
  const groups = useNavStore((s) => s.groups)
  const [focused, setFocused] = useState(false)
  const [engineOpen, setEngineOpen] = useState(false)
  // 点文件夹结果后临时挂载 FolderCard 打开弹框（分组折叠/文件夹视图下真卡不在 DOM 也能开）
  const [openFolderHit, setOpenFolderHit] = useState<FolderHit | null>(null)
  const [sel, setSel] = useState(-1) // -1 未选（回车网页搜索），0..n-1 收藏，n 网页行
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const t = useT()
  const engine = engines.find((e) => e.id === engineId) || engines[0]
  const q = query.trim().toLowerCase()
  const open = focused && !!q

  const results = useMemo<SearchHit[]>(() => {
    if (!q) return []
    const hit = (i: NavItem) =>
      [i.title, i.description, i.url, i.lanUrl].some((v) => v?.toLowerCase().includes(q))
    // 文件夹只按自身名称/描述命中（分组名命中不把全部文件夹都带出来）
    const folderHit = (i: NavItem) =>
      [i.title, i.description].some((v) => v?.toLowerCase().includes(q))
    const seen = new Set<string>()
    const folders: FolderHit[] = []
    const links: LinkHit[] = []
    // 递归任意层级：文件夹名命中单独成条（点击开弹框），并带出其全部后代链接，
    // 链接结果标注完整路径好定位
    const walkFolder = (folder: NavItem, root: NavItem, group: NavGroup,
      path: string[], pathIds: string[], ancestorHit: boolean) => {
      const here = [...path, folder.title]
      const selfHit = folderHit(folder)
      if (selfHit)
        folders.push({
          kind: 'folder', folder, root, group,
          path: [group.name, ...path].join(' / '), pathIds,
        })
      const bringAll = ancestorHit || selfHit
      for (const c of folder.children) {
        if ((bringAll || hit(c)) && !seen.has(c.id)) {
          seen.add(c.id)
          links.push({ kind: 'link', item: c, group: [group.name, ...here].join(' / ') })
        }
      }
      for (const sub of folder.folders)
        walkFolder(sub, root, group, here, [...pathIds, sub.id], bringAll)
    }
    for (const g of groups) {
      const groupHit = g.name.toLowerCase().includes(q)
      for (const i of g.items) {
        if (i.type === 'folder') walkFolder(i, i, g, [], [], groupHit)
        else if ((groupHit || hit(i)) && !seen.has(i.id)) {
          seen.add(i.id)
          links.push({ kind: 'link', item: i, group: g.name })
        }
      }
    }
    return [...folders, ...links] // 文件夹在前、站点在后；全部命中进滚动区，不截断
  }, [groups, q])
  const folderResults = results.filter((r): r is FolderHit => r.kind === 'folder')
  const linkResults = results.filter((r): r is LinkHit => r.kind === 'link')

  useEffect(() => { setSel(-1) }, [q])
  // 聚焦浮层打开时锁背景滚动（滚轮/触摸/拖滚动条都动不了底部页面），关闭恢复。
  // 锁在 html 上：引擎下拉（Radix modal）只动 body，关下拉不会把这层锁解掉。
  useEffect(() => {
    if (!focused) return
    const html = document.documentElement
    const prevOverflow = html.style.overflow
    const prevPad = document.body.style.paddingRight
    const scrollbarW = window.innerWidth - html.clientWidth
    html.style.overflow = 'hidden'
    if (scrollbarW > 0 && !document.body.hasAttribute('data-scroll-locked'))
      document.body.style.paddingRight = `${scrollbarW}px`
    return () => {
      html.style.overflow = prevOverflow
      document.body.style.paddingRight = prevPad
    }
  }, [focused])
  // 键盘上下选择时把选中行滚进可视区（网页行固定底部，无需滚）
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (sel < 0 || sel >= results.length) return
    listRef.current?.querySelector(`[data-search-idx="${sel}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [sel, results.length])

  const hrefOf = (i: NavItem) =>
    linkMode === 'lan' ? i.lanUrl || i.url : i.url || i.lanUrl || ''
  function submitWeb() {
    const text = query.trim()
    if (!text) return
    window.open(engine.url + encodeURIComponent(text), '_blank', 'noopener')
  }
  function openItem(i: NavItem) {
    const href = hrefOf(i)
    if (href) window.open(href, '_blank', 'noopener')
  }
  function openHit(r: SearchHit) {
    if (r.kind === 'link') { openItem(r.item); return }
    // 先收搜索浮层再开文件夹弹框，两层不叠
    setFocused(false)
    inputRef.current?.blur()
    setOpenFolderHit(r)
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

  const rowCls = (active: boolean) => cn(
    'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
    active ? 'bg-foreground text-background' : 'hover:bg-surface-2')

  return (
    <>
      {focused && (
        <div aria-hidden className="search-focus-shade fixed inset-0 z-40 touch-none bg-black/35 backdrop-blur-[3px]"
          onPointerDown={() => { setFocused(false); inputRef.current?.blur() }} />
      )}
      {focused && <div aria-hidden className="mx-auto mt-5 mb-1.5 h-[66px] w-full max-w-[760px]" />}
      <div ref={rootRef} data-tour="search"
        onKeyDown={(e) => {
          // 引擎下拉是 portal，React 事件仍冒泡到这里；只处理 DOM 真在框内的按键
          if (!rootRef.current?.contains(e.target as Node)) return
          // 焦点陷阱：Tab 只在搜索框内循环，不落到底部页面
          if (e.key === 'Tab' && focused) {
            const els = [...(rootRef.current?.querySelectorAll<HTMLElement>(
              'input, button:not([disabled])') ?? [])]
              .filter((el) => el.offsetParent !== null)
            if (!els.length) return
            const idx = els.indexOf(document.activeElement as HTMLElement)
            const next = e.shiftKey
              ? els[idx <= 0 ? els.length - 1 : idx - 1]
              : els[idx === els.length - 1 || idx === -1 ? 0 : idx + 1]
            e.preventDefault()
            next.focus()
          } else if (e.key === 'Escape' && focused && document.activeElement !== inputRef.current) {
            e.preventDefault()
            setFocused(false)
            ;(document.activeElement as HTMLElement)?.blur()
          }
        }}
        className={cn(
          'liquid-search relative z-[45] mx-auto mt-5 mb-1.5 w-full max-w-[760px] rounded-2xl transition-[transform,box-shadow,border-color] duration-200',
          liquidLibEnabled && glassOn && 'has-liquid-lib',
          focused && 'fixed inset-x-0 top-[12vh] z-50 mt-0 w-[min(760px,92vw)] scale-[1.02] shadow-2xl ring-[3px] ring-brand-soft max-sm:scale-100')}>
        <LiquidGlassLayer cornerRadius={16} displacementScale={64} />
        <div className="flex items-center gap-2 px-2 py-1">
          <Search size={19} className="ml-2 shrink-0 text-muted-foreground" />
          <Input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)}
            type="search" enterKeyHint="search" aria-label={t('search')}
            placeholder={t('searchPlaceholder')}
            className="h-12 min-w-0 flex-1 border-0 bg-transparent px-1 text-base shadow-none outline-none focus-visible:ring-0 md:text-[16px] [&::-webkit-search-cancel-button]:hidden"
            onFocus={() => setFocused(true)}
            // 焦点移到框内（结果行/引擎按钮）或引擎下拉（portal）不关闭；真正离开才收起
            onBlur={(e) => {
              const rt = e.relatedTarget as HTMLElement | null
              if (!engineOpen && !rootRef.current?.contains(rt)
                && !rt?.closest?.('[data-slot="dropdown-menu-content"]'))
                setFocused(false)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return // 中文输入法选词不误触发
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const total = results.length + 1 // 含底部网页行
                setSel((v) => {
                  const next = e.key === 'ArrowDown' ? v + 1 : v - 1
                  return next < -1 ? total - 1 : next >= total ? -1 : next
                })
              } else if (e.key === 'Enter') {
                e.preventDefault()
                if (sel >= 0 && sel < results.length) openHit(results[sel])
                else submitWeb()
              } else if (e.key === 'Escape') {
                if (query) setQuery('')
                else inputRef.current?.blur()
              }
            }} />
          {query ? (
            <Button type="button" variant="ghost" size="icon" aria-label={t('clear')}
              onMouseDown={(e) => e.preventDefault()} onClick={() => setQuery('')}
              className="size-10 shrink-0 text-muted-foreground hover:bg-surface-2 hover:text-foreground">
              <X size={16} />
            </Button>
          ) : (
            <kbd aria-hidden className="mr-1 shrink-0 rounded-md border border-border px-[7px] py-0.5 text-[12.5px] text-faint max-sm:hidden">/</kbd>
          )}
          <DropdownMenu open={engineOpen} onOpenChange={(o) => {
            setEngineOpen(o)
            // 关下拉后焦点回输入框，搜索浮层保持打开；点遮罩关下拉时随后 blur 会收起
            if (!o && focused) requestAnimationFrame(() => {
              if (document.activeElement !== inputRef.current
                && rootRef.current?.contains(document.activeElement))
                inputRef.current?.focus()
            })
          }}>
            <Hint label={engine.name}>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" aria-label={`搜索引擎：${engine.name}，点击切换`}
                  className="min-h-9 shrink-0 gap-1 rounded-full border border-border bg-surface px-2.5 py-1 text-[12.5px] text-muted-foreground shadow-none hover:bg-surface-2 hover:text-foreground">
                  <EngineLogo id={engine.id} size={16} />
                  <span className="max-sm:hidden">{engine.name.split(' ')[0]}</span>
                  <ChevronDown size={12} strokeWidth={2.4} />
                </Button>
              </DropdownMenuTrigger>
            </Hint>
            <DropdownMenuContent align="end" sideOffset={10} aria-label={t('chooseEngine')}
              className="min-w-[190px] rounded-md backdrop-blur-xl">
              <DropdownMenuRadioGroup value={engine.id}
                onValueChange={(v) => update({ engine: v })}>
                {engines.map((e) => (
                  <DropdownMenuRadioItem key={e.id} value={e.id}
                    className={`hit-44 min-h-[38px] gap-2.5 rounded-md ${e.id === engine.id ? 'bg-foreground font-medium text-background focus:bg-foreground focus:text-background [&_svg]:!text-background' : ''}`}>
                    <EngineLogo id={e.id} size={22} />{e.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {focused && !q && (
          <div className="border-t border-border/70 p-2">
            <p className="px-3 py-2.5 text-[13.5px] text-muted-foreground">输入关键词，搜索收藏或网页</p>
          </div>
        )}
        {open && (
          <div role="listbox" aria-label="搜索结果"
            className="flex flex-col border-t border-border/70">
            {/* 收藏结果滚动区：最大高度与原来 8 条时一致，超出滚动 */}
            <div ref={listRef}
              className="max-h-[min(460px,calc(100dvh-12vh-150px))] overflow-y-auto overscroll-contain p-2 pb-1 [scrollbar-width:thin]">
            {results.length > 0 ? (
              <>
                {folderResults.length > 0 && (
                  <>
                    <p className="px-3 pt-1 pb-1.5 text-[12px] font-semibold tracking-wide text-faint">文件夹</p>
                    {folderResults.map((r, i) => {
                      const preview = collectFolderLinks(r.folder).slice(0, 9)
                      return (
                        <button key={`folder-${r.folder.id}`} type="button" role="option" aria-selected={sel === i}
                          data-search-idx={i} data-search-folder-id={r.folder.id}
                          aria-label={`文件夹 ${r.folder.title}，${countFolderLinks(r.folder)} 个链接`}
                          className={rowCls(sel === i)}
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => setSel(i)}
                          onClick={() => openHit(r)}>
                          {/* 图标组预览：与文件夹卡同款 3×3，和站点单图标一眼区分 */}
                          <span aria-hidden className={cn(
                            'grid size-[34px] shrink-0 grid-cols-3 grid-rows-3 gap-[2px] overflow-hidden rounded-[10px] border p-[3px]',
                            sel === i ? 'border-background/30' : 'border-border bg-surface-2')}>
                            {preview.length ? Array.from({ length: 9 }, (_, k) => {
                              const c = preview[k]
                              return (
                                <span key={c?.id ?? `empty-${k}`} className="relative min-h-0 min-w-0 overflow-hidden rounded-[3px]">
                                  {c && <ItemIcon title={c.title} icon={c.icon} url={c.url} fill />}
                                </span>
                              )
                            }) : (
                              <span className="col-span-full row-span-full grid place-items-center">
                                <FolderIcon size={16} />
                              </span>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 items-center gap-2">
                              <span data-no-i18n className="min-w-0 truncate text-[14.5px] font-semibold">{r.folder.title}</span>
                              <span className={cn(
                                'flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-px text-[11px] font-medium',
                                sel === i ? 'border-background/30 text-background/80' : 'border-border text-muted-foreground')}>
                                <FolderIcon size={11} />文件夹
                              </span>
                            </span>
                            <span data-no-i18n className={cn('block truncate text-[12.5px]',
                              sel === i ? 'text-background/70' : 'text-muted-foreground')}>
                              {r.path} · {countFolderLinks(r.folder)} 个链接
                            </span>
                          </span>
                          {sel === i && <CornerDownLeft size={15} className="shrink-0 opacity-70" />}
                        </button>
                      )
                    })}
                  </>
                )}
                {linkResults.length > 0 && (
                  <>
                    <p className="px-3 pt-1 pb-1.5 text-[12px] font-semibold tracking-wide text-faint">收藏</p>
                    {linkResults.map(({ item, group }, k) => {
                      const i = folderResults.length + k
                      return (
                        <button key={item.id} type="button" role="option" aria-selected={sel === i}
                          data-search-idx={i}
                          className={rowCls(sel === i)}
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => setSel(i)}
                          onClick={() => openItem(item)}>
                          <ItemIcon title={item.title} icon={item.icon} url={item.url} size={34} />
                          <span className="min-w-0 flex-1">
                            <span data-no-i18n className="block truncate text-[14.5px] font-semibold">{item.title}</span>
                            <span data-no-i18n className={cn('block truncate text-[12.5px]',
                              sel === i ? 'text-background/70' : 'text-muted-foreground')}>
                              {item.description || group}
                            </span>
                          </span>
                          {sel === i && <CornerDownLeft size={15} className="shrink-0 opacity-70" />}
                        </button>
                      )
                    })}
                  </>
                )}
              </>
            ) : (
              <p className="px-3 py-2.5 text-[13.5px] text-muted-foreground">收藏里没有匹配的</p>
            )}
            </div>
            {/* 网页搜索固定底部，不随结果滚动 */}
            <div className="shrink-0 border-t border-border/70 p-2 pt-1">
              <button type="button" role="option" aria-selected={sel === results.length}
                className={rowCls(sel === results.length)}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setSel(results.length)}
                onClick={submitWeb}>
                <span className={cn('grid size-[34px] shrink-0 place-items-center rounded-[10px] border',
                  sel === results.length ? 'border-background/30' : 'border-border bg-surface-2')}>
                  <Globe size={17} />
                </span>
                <span className="min-w-0 flex-1 truncate text-[14.5px]">
                  用 {engine.name} 搜索「<span data-no-i18n className="font-semibold">{query.trim()}</span>」
                </span>
                <CornerDownLeft size={15} className="shrink-0 opacity-70" />
              </button>
            </div>
          </div>
        )}
      </div>
      {/* 搜索打开的文件夹弹框：隐藏挂载 FolderCard（只用它的弹框），关后卸载 */}
      {openFolderHit && (
        <div hidden aria-hidden>
          <FolderCard key={`${openFolderHit.root.id}-${openFolderHit.folder.id}`}
            item={openFolderHit.root} group={openFolderHit.group}
            autoOpenPathIds={openFolderHit.pathIds}
            onDialogClose={() => setOpenFolderHit(null)} />
        </div>
      )}
    </>
  )
}
