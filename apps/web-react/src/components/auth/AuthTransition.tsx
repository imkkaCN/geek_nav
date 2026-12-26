'use client'
import { useEffect } from 'react'
import { useTransitionStore } from '@/stores/transition'
import { useAuthStore } from '@/stores/auth'
import SiteLogo from '@/components/common/SiteLogo'
import { Spinner } from '@/components/ui/spinner'

/**
 * 登录/退出整页跳转的平滑过渡层（挂在 App Shell，z 高于顶栏与弹窗）：
 * 背景与应用同色先淡入盖住中间界面，logo+spinner 延迟 350ms 才浮现——
 * 跳转快时用户只看到背景平滑切换，不闪「正在跳转」中间页；
 * 跳转慢时才有明确反馈。bfcache 返回（浏览器后退）时立即撤掉并
 * 重新校准登录态，避免遮罩残留或停留在旧登录态。
 */
export default function AuthTransition() {
  const phase = useTransitionStore((s) => s.phase)
  const label = useTransitionStore((s) => s.label)

  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      useTransitionStore.getState().reset()
      void useAuthStore.getState().refresh()
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  if (phase === 'hidden') return null
  return (
    <div role="status" aria-label={label || '加载中'}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-background transition-opacity duration-200 motion-reduce:transition-none ${phase === 'in' ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
      {/* 内容延迟浮现：快跳转不闪 logo/spinner，慢跳转才出现 */}
      <div className="flex animate-[auth-transition-in_.3s_ease_.35s_both] flex-col items-center gap-4 motion-reduce:animate-none">
        <SiteLogo className="size-11 object-contain" />
        <span className="flex items-center gap-2 text-[13.5px] text-muted-foreground">
          <Spinner aria-hidden />{label}
        </span>
      </div>
      <style>{`@keyframes auth-transition-in { from { opacity: 0; transform: translateY(4px) } to { opacity: 1; transform: none } }`}</style>
    </div>
  )
}
