'use client'
import { useNavigate, useSearchParams } from 'react-router'
import { toast } from '@/components/common/toast'
import LoginCard from '@/components/auth/LoginCard'
import SiteLogo from '@/components/common/SiteLogo'
import { useSettingsStore } from '@/stores/settings'

export default function LoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const redirect = params.get('redirect') || '/'
  const siteTitle = useSettingsStore((s) => s.siteTitle)
  return (
    <main className="page">
      <div className="nav-card-surface mx-auto w-full max-w-[440px] overflow-hidden rounded-3xl">
        <div className="flex items-center gap-3 px-9 pt-8 max-md:px-[18px]">
          <SiteLogo className="size-[42px] shrink-0 object-contain" />
          <div>
            <h1 className="text-[17px] font-bold">{siteTitle.trim() || 'GeekNav'}</h1>
          </div>
        </div>
        <LoginCard className="pt-4" onDone={() => { toast('登录成功'); navigate(redirect) }} />
      </div>
    </main>
  )
}
