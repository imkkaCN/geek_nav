'use client'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useTourStore } from '@/stores/tour'
import { Button } from '@/components/ui/button'
import SiteLogo from '@/components/common/SiteLogo'
import { preloadTourRoutes } from '@/lib/tour-preload'

/**
 * 首次打开全站功能引导：欢迎卡 + 跨页聚光灯步骤（自实现遮罩挖洞，无新依赖）。
 * 每步切到对应路由、找 [data-tour] 目标高亮；找不到目标就居中出卡，不卡死。
 * 引导期间未登录/无数据页面渲染演示数据（见 api/demo.ts 与各页注入），
 * 结束/跳过即退出演示模式。文案中文原文走 DOM 翻译层（en 字典已补）。
 *
 * 流畅度要点：
 * - 说明卡常驻挂载，内容交叉淡入（不按 step 重挂），高度恒定不跳；
 * - 演示数据预留在前端：访客各页首帧同步渲染演示数据（见各页 guestDemo
 *   预置），路由 chunk 在欢迎卡阶段 idle 预加载，切步即时呈现、无等待；
 * - 切步页面过渡与动画并行：跨页旧页 120ms 淡出上移、新页 280ms 淡入
 *   上浮，遮罩高亮框同步滑动，点击即动、不硬闪；完成/跳过回首页同样过渡；
 * - 键盘在 window 捕获阶段最先拦截并 stopImmediatePropagation，
 *   应用快捷键（/ 搜索等）不会穿透。
 */
interface Step { route: string; target?: string; title: string; body: string }
const STEPS: Step[] = [
  { route: '/', target: 'search', title: '搜索', body: '按 / 或点这里，搜收藏和网页都能直达；右侧可切换搜索引擎，聚焦后是 Spotlight 浮层。' },
  { route: '/', target: 'groups', title: '分组与文件夹', body: '常用服务按分组排好，文件夹点开看里面的链接；状态点绿了说明服务在线。' },
  { route: '/', target: 'edit', title: '编辑模式与拖拽', body: '点「编辑」或长按卡片进编辑模式，拖拽排序、跨组移动、拖进文件夹都可以。' },
  { route: '/', target: 'personal', title: '置顶 / 最近 / 最常', body: '置顶的、最近打开的、最常用的入口会自动排在搜索框下面，一步直达。' },
  { route: '/docker', target: 'docker', title: 'Docker', body: '容器和 Compose 栈一屏看完：启动、停止、重启、详情、日志、终端都在卡片上。' },
  { route: '/monitor', target: 'monitor', title: '监控与告警', body: '服务器 CPU、内存、磁盘、网络实时刷新；服务监控盯 HTTP/TCP/SSL，异常会告警。' },
  { route: '/prompts', target: 'content', title: '提示词', body: '常用 AI 提示词收藏在这里，分类筛选、一键复制，公共的也能隐藏。' },
  { route: '/skills', target: 'content', title: 'Skill', body: '技能清单与来源，可从 GitHub 导入、检查更新、整包管理文件。' },
  { route: '/notes', target: 'notes', title: '知识库', body: '分类、标签加 Markdown 条目，运维手册和故障记录都沉淀在这里。' },
  { route: '/todos', target: 'content', title: '待办', body: '待办事项带优先级和截止时间，点卡片展开备注，勾选完成。' },
  { route: '/', target: 'ai', title: 'AI 接入', body: '生成令牌后把文档发给 AI，它能帮你整理书签、待办和文档；纯聊天 AI 用粘贴导入，写前自动快照可回滚。' },
  { route: '/', target: 'settings', title: '设置', body: '主题、语言、壁纸、布局、首页区块和功能菜单开关都在齿轮里。' },
  { route: '/profile', target: 'profile', title: '个人中心', body: '账号资料、我的服务器、告警通道、全局告警、导入导出都在这里，数据按账号隔离。' },
]

const PAD = 8
interface Rect { top: number; left: number; width: number; height: number }
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export default function TourOverlay() {
  const phase = useTourStore((s) => s.phase)
  const step = useTourStore((s) => s.step)
  const demoActive = useTourStore((s) => s.demoActive)
  const { start, skip, finish, setStep, maybeWelcome } = useTourStore.getState()
  const navigate = useNavigate()
  const location = useLocation()
  const locationRef = useRef(location.pathname)
  locationRef.current = location.pathname
  // rect 只在每步定位完成时更新一次；切步时保留旧位置，
  // 遮罩挖洞靠 CSS 变量过渡滑到新目标，不闪、不逐帧重渲染
  const [rect, setRect] = useState<Rect | null>(null)
  // 跨页过渡层：盖住切路由 + 数据加载，页面稳定后淡出揭开
  const [cover, setCover] = useState(false)
  const coverRef = useRef(false)
  coverRef.current = cover
  // 说明卡内容交叉淡入：shownStep 滞后 step 半拍，卡片本身不重挂
  const [shownStep, setShownStep] = useState(0)
  const [fading, setFading] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  // 上一步/上一阶段：只有引导内切步才做旧页淡出，刚进入引导不淡出当前页
  const prevStepRef = useRef<number | null>(null)
  const prevPhaseRef = useRef(phase)
  const endingRef = useRef(false)
  const enterTimerRef = useRef(0)

  // 新页入场：给 <html> 加标记，CSS 对新挂载的 main.page 做淡入上浮；
  // 标记在 navigate 同一任务内加上，新页首帧即带动画，不闪未动画帧
  const armEnter = () => {
    if (reducedMotion()) return
    document.documentElement.classList.add('tour-entering')
    window.clearTimeout(enterTimerRef.current)
    // 保留 1s：懒加载页挂载慢时入场动画不被提前摘标记截断；
    // 动画 fill both 结束态即正常样式，标记多留一会儿无副作用
    enterTimerRef.current = window.setTimeout(
      () => document.documentElement.classList.remove('tour-entering'), 1000)
  }

  useEffect(() => {
    if (location.pathname.startsWith('/status')) return
    preloadTourRoutes() // 欢迎卡阶段就预取各步页面 chunk，切步不等代码
    const t = setTimeout(maybeWelcome, 600)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const cur = phase === 'tour' ? STEPS[Math.min(step, STEPS.length - 1)] : null
  const shown = STEPS[Math.min(shownStep, STEPS.length - 1)]

  // 内容交叉淡入：先淡出旧文案、换内容、再淡入；高度由 min-h 恒定，不跳
  useEffect(() => {
    if (phase !== 'tour' || step === shownStep) return
    if (reducedMotion()) { setShownStep(step); return }
    setFading(true)
    const t = setTimeout(() => { setShownStep(step); setFading(false) }, 60)
    return () => clearTimeout(t)
  }, [phase, step, shownStep])

  // 引导期间锁定页面：背景不可滚（程序化滚动时临时解锁）、
  // 滚轮/触摸滑动全部拦截。点击由整层遮罩挡住，目标元素也点不了。
  useEffect(() => {
    if (phase === 'idle') return
    document.body.classList.add('tour-lock')
    const block = (e: Event) => { e.preventDefault(); e.stopPropagation() }
    window.addEventListener('wheel', block, { passive: false, capture: true })
    window.addEventListener('touchmove', block, { passive: false, capture: true })
    return () => {
      document.body.classList.remove('tour-lock')
      window.removeEventListener('wheel', block, true)
      window.removeEventListener('touchmove', block, true)
    }
  }, [phase])

  // 切步：演示数据已预置、chunk 已预加载，目标首帧可量就直接定位；
  // 量不到才 rAF 短暂兜底（上限 1.2s），不等数据、不等骨架、不盖过渡层。
  // 跨页加页面过渡：旧页 120ms 淡出上移后切路由，新页淡入上浮，
  // 高亮框同步滑动——点击即动，动画与切步并行，不引入等待感。
  useEffect(() => {
    if (!cur) { prevStepRef.current = null; prevPhaseRef.current = phase; return }
    preloadTourRoutes()
    let alive = true
    let raf = 0
    let navTimer = 0
    let exitEl: HTMLElement | null = null
    const routeChange = locationRef.current !== cur.route
    const inTourStepChange = prevPhaseRef.current === 'tour'
      && prevStepRef.current !== null && prevStepRef.current !== step
    prevStepRef.current = step
    prevPhaseRef.current = phase
    if (routeChange) {
      if (inTourStepChange && !reducedMotion()) {
        exitEl = document.querySelector<HTMLElement>('main.page')
        exitEl?.classList.add('tour-page-exit')
        navTimer = window.setTimeout(() => { navigate(cur.route); armEnter() }, 120)
      } else {
        navigate(cur.route)
        armEnter()
      }
    }

    const measure = (el: HTMLElement) => {
      const r = el.getBoundingClientRect()
      // 新页入场动画带 translateY，量到的 top 含位移；扣掉当前位移，
      // 高亮框落在动画结束后的最终位置，不跟着页面漂移
      let ty = 0
      const main = el.closest('main')
      if (main) {
        const t = getComputedStyle(main).transform
        if (t && t !== 'none') ty = new DOMMatrixReadOnly(t).m42
      }
      setRect({
        top: Math.max(r.top - ty - PAD, 4), left: Math.max(r.left - PAD, 4),
        width: Math.min(r.width + PAD * 2, window.innerWidth - 8),
        height: r.height + PAD * 2,
      })
      setCover(false)
    }
    const locate = (el: HTMLElement) => {
      const r = el.getBoundingClientRect()
      const inView = r.top >= 56 && r.bottom <= window.innerHeight - 8
      if (!inView) {
        // 引导锁定中瞬时滚到位再量，不做平滑滚动等待
        document.body.classList.remove('tour-lock')
        el.scrollIntoView({ block: 'center' })
        document.body.classList.add('tour-lock')
      }
      measure(el)
    }
    const t0 = performance.now()
    const tryLocate = () => {
      if (!alive) return
      // 搜索被用户隐藏时该步锚定问候行，不卡死不报错
      const el = cur.target
        ? document.querySelector<HTMLElement>(`[data-tour="${cur.target}"]`)
          ?? (cur.target === 'search'
            ? document.querySelector<HTMLElement>('[data-tour="hero"]') : null)
        : null
      if (locationRef.current === cur.route && el && el.getBoundingClientRect().height > 0) {
        locate(el)
        return
      }
      if (performance.now() - t0 > 1200) { setRect(null); setCover(false); return }
      raf = requestAnimationFrame(tryLocate)
    }
    raf = requestAnimationFrame(tryLocate)

    // resize 时 rAF 节流重测一次，不监听 scroll
    let resizeRaf = 0
    const onResize = () => {
      cancelAnimationFrame(resizeRaf)
      resizeRaf = requestAnimationFrame(() => {
        if (!cur.target) return
        const el = document.querySelector<HTMLElement>(`[data-tour="${cur.target}"]`)
        if (el) measure(el)
      })
    }
    window.addEventListener('resize', onResize)
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      cancelAnimationFrame(resizeRaf)
      window.clearTimeout(navTimer)
      exitEl?.classList.remove('tour-page-exit')
      window.removeEventListener('resize', onResize)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, step])

  // 完成/跳过统一收尾：退出演示模式并回首页（不在首页时带页面过渡，
  // 旧页淡出 -> 切首页淡入上浮）；已在首页直接结束不折腾
  const endTour = (done: () => void) => {
    if (endingRef.current) return
    if (locationRef.current === '/' || reducedMotion()) {
      if (locationRef.current !== '/') { navigate('/'); armEnter() }
      done()
      return
    }
    endingRef.current = true
    const main = document.querySelector<HTMLElement>('main.page')
    main?.classList.add('tour-page-exit')
    window.setTimeout(() => {
      endingRef.current = false
      navigate('/')
      armEnter()
      done()
    }, 120)
  }
  const handleSkip = () => endTour(skip)
  const handleFinish = () => endTour(finish)

  const next = () => {
    if (step >= STEPS.length - 1) handleFinish()
    else setStep(step + 1)
  }
  const prev = () => { if (step > 0) setStep(step - 1) }

  // 键盘全拦截：window 捕获阶段最先到，stopImmediatePropagation 截断传播，
  // 应用快捷键（/ 搜索、空格、字母键等）一律到不了页面；
  // 只放 Esc / 左右方向键 / 卡内 Tab 循环 / 卡内回车空格。
  useEffect(() => {
    if (phase === 'idle') return
    const inCard = () => !!cardRef.current?.contains(document.activeElement)
    const onKeyDown = (e: KeyboardEvent) => {
      e.stopImmediatePropagation()
      e.stopPropagation()
      if (e.key === 'Escape') { e.preventDefault(); handleSkip(); return }
      if (phase === 'tour' && e.key === 'ArrowRight') { e.preventDefault(); next(); return }
      if (phase === 'tour' && e.key === 'ArrowLeft') { e.preventDefault(); prev(); return }
      if (e.key === 'Tab') {
        e.preventDefault()
        const btns = cardRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])')
        if (!btns?.length) return
        const list = [...btns].filter((b) => b.offsetParent !== null)
        if (!list.length) return
        const idx = list.indexOf(document.activeElement as HTMLElement)
        const target = e.shiftKey
          ? list[idx <= 0 ? list.length - 1 : idx - 1]
          : list[idx === -1 || idx === list.length - 1 ? 0 : idx + 1]
        target.focus()
        return
      }
      if ((e.key === 'Enter' || e.key === ' ') && inCard()) return
      e.preventDefault()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      e.stopImmediatePropagation()
      e.stopPropagation()
      if (!((e.key === 'Enter' || e.key === ' ') && inCard())) e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('keypress', onKeyUp, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('keypress', onKeyUp, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, step])

  // 只在进入引导/欢迎时聚焦一次（主按钮：开始引导/下一步，
  // 不能聚焦「跳过」否则空格误跳）；切步不抢焦点，避免焦点框闪烁
  useEffect(() => {
    if (phase === 'idle') return
    const btns = cardRef.current?.querySelectorAll('button')
    btns?.[btns.length - 1]?.focus({ preventScroll: true })
  }, [phase])

  if (phase === 'idle') return null

  if (phase === 'welcome') {
    return (
      <div className="fixed inset-0 z-[90] flex items-center justify-center p-4"
        role="dialog" aria-modal="true" aria-label="欢迎使用 GeekNav">
        <div className="tour-shade" style={{ '--tour-w': '0px', '--tour-h': '0px' } as React.CSSProperties} />
        <div ref={cardRef}
          className="tour-welcome-in relative w-full max-w-[420px] rounded-2xl border border-border bg-popover p-6 text-center shadow-2xl">
          <SiteLogo className="mx-auto size-[52px] object-contain" />
          <h2 className="mt-3 text-[19px] font-bold">欢迎使用 GeekNav</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
            自托管导航：服务、Docker 与监控，一个入口。花一分钟看看都有什么功能，
            没登录或没数据的页面会用演示数据带你看。
          </p>
          <div className="mt-5 flex gap-2.5">
            <Button variant="outline" className="min-h-11 flex-1" onClick={handleSkip}>跳过</Button>
            <Button className="min-h-11 flex-1" onClick={start}>开始引导</Button>
          </div>
        </div>
      </div>
    )
  }

  if (!cur) return null
  const isMobile = window.innerWidth < 768
  // 卡片位置始终用数值 left/top（居中也算数值），过渡不跳变
  const cardStyle: React.CSSProperties = isMobile
    ? { left: 12, right: 12, bottom: 'calc(12px + env(safe-area-inset-bottom))' }
    : rect
      ? {
          width: 360,
          left: Math.min(Math.max(rect.left, 12), window.innerWidth - 372),
          top: rect.top + rect.height + 14 + 210 < window.innerHeight
            ? rect.top + rect.height + 14
            : Math.max(rect.top - 224, 66),
        }
      : { width: 360, left: window.innerWidth / 2 - 180, top: window.innerHeight / 2 - 120 }

  return (
    <div className="fixed inset-0 z-[90] touch-none" role="dialog" aria-modal="true" aria-label="功能引导">
      {/* 单层遮罩：洞外压暗+轻模糊（周围可辨认但退后）、洞内清晰；
          整层接事件，页面与目标都不可操作 */}
      <div className="tour-shade" style={rect ? {
        '--tour-x': `${rect.left}px`, '--tour-y': `${rect.top}px`,
        '--tour-w': `${rect.width}px`, '--tour-h': `${rect.height}px`,
      } as React.CSSProperties : undefined} />
      {rect && (
        <div aria-hidden className="tour-ring"
          style={{
            top: rect.top, left: rect.left, width: rect.width, height: rect.height,
            opacity: cover ? 0 : 1,
          }} />
      )}
      {/* 跨页过渡层：盖住切路由与数据加载，稳定后淡出 */}
      <div aria-hidden className="tour-cover" style={{ opacity: cover ? 1 : 0 }} />
      <div aria-hidden={!demoActive || cover}
        className="tour-demo-badge absolute top-[calc(62px+env(safe-area-inset-top))] left-1/2 -translate-x-1/2 rounded-md border border-border bg-background/90 px-3 py-1.5 text-[12.5px] font-medium whitespace-nowrap shadow-lg backdrop-blur transition-opacity duration-300"
        style={{ opacity: demoActive && !cover ? 1 : 0 }}>
        演示数据 · 登录后换成你自己的
      </div>
      <div ref={cardRef} style={cardStyle}
        className="tour-card absolute rounded-2xl border border-border bg-popover p-5 shadow-2xl">
        <div className={`tour-card-content ${fading ? 'is-fading' : ''}`}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[16px] font-bold">{shown.title}</h2>
            <span className="shrink-0 text-[12.5px] text-faint tabular-nums">
              {shownStep + 1} / {STEPS.length}
            </span>
          </div>
          <p className="mt-1.5 min-h-[66px] text-[13.5px] leading-relaxed text-muted-foreground">{shown.body}</p>
          <div className="mt-3 flex gap-1" aria-hidden>
            {STEPS.map((_, i) => (
              <span key={i} className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i <= shownStep ? 'bg-foreground' : 'bg-border'}`} />
            ))}
          </div>
          <div className="mt-4 flex items-center gap-2">
            <Button variant="ghost" size="sm" className="min-h-10" onClick={handleSkip}>跳过</Button>
            <span className="flex-1" />
            <Button variant="outline" size="sm" disabled={shownStep === 0}
              className={`min-h-10 ${shownStep === 0 ? 'invisible' : ''}`} onClick={prev}>
              上一步
            </Button>
            <Button size="sm" className="min-h-10 px-4" onClick={next}>
              {shownStep >= STEPS.length - 1 ? '完成' : '下一步'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
