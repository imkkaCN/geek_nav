'use client'
import { useNavigate, useSearchParams } from 'react-router'
import { toast } from '@/components/common/toast'
import LoginCard from '@/components/auth/LoginCard'
import SiteLogo from '@/components/common/SiteLogo'
import { Card } from '@/components/ui/card'
import { useSettingsStore } from '@/stores/settings'

export default function LoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const redirect = params.get('redirect') || '/'
  const siteTitle = useSettingsStore((s) => s.siteTitle)
  return (
    <main className="page">
      <Card data-tour="login" className="nav-card-surface mx-auto mt-10 w-full max-w-[440px] gap-0 overflow-hidden rounded-3xl py-0 max-md:mt-4">
        <div className="flex flex-col items-center gap-3 px-9 pt-9 text-center max-md:px-[18px]">
          <SiteLogo className="size-[52px] shrink-0 object-contain" />
          <h1 className="text-[20px] font-bold">登录 {siteTitle.trim() || 'GeekNav'}</h1>
        </div>
        <LoginCard hideHeading className="pt-3" onDone={() => { toast('登录成功'); navigate(redirect) }} />
      </Card>
    </main>
  )
}
