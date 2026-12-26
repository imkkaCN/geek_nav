'use client'
import { useEffect, useRef, useState } from 'react'
import { Fingerprint } from 'lucide-react'
import * as authApi from '@/api/auth'
import type { AuthUser } from '@/api/types'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/components/common/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp'
import { Spinner } from '@/components/ui/spinner'
import { Hint } from '@/components/common/hint'

/**
 * 登录卡片（登录页与顶栏弹窗共用）：邮箱密码 / 邮箱验证码 / Google / GitHub / Passkey。
 * 验证码与 OAuth 未注册自动建号；邮箱密码供管理员首启账号与已设密码用户。
 * initialMode 仅保留兼容旧调用方，不再切换注册表单。
 */
export default function LoginCard({ onDone, className = '' }: {
  initialMode?: 'login' | 'register'
  onDone: () => void
  className?: string
}) {
  const setUser = useAuthStore((s) => s.setUser)
  const refresh = useAuthStore((s) => s.refresh)
  const [providers, setProviders] = useState<Awaited<ReturnType<typeof authApi.fetchProviders>>>(null)
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  const [countdown, setCountdown] = useState(0)
  const timer = useRef<number | undefined>(undefined)
  const [pwEmail, setPwEmail] = useState('')
  const [pw, setPw] = useState('')
  const [codeEmail, setCodeEmail] = useState('')
  const [code, setCode] = useState('')

  const emailConfigured = providers?.emailCode.configured === true
  const googleConfigured = providers?.google.configured === true
  const githubConfigured = providers?.github?.configured === true

  useEffect(() => {
    void authApi.fetchProviders().then(setProviders)
    return () => window.clearInterval(timer.current)
  }, [])

  const friendly = (e: unknown) => (e instanceof Error ? e.message : '操作失败，请重试')
  async function done(user: AuthUser | null) {
    if (user) setUser(user)
    else await refresh()
    onDone()
  }
  function startCountdown() {
    setCountdown(60)
    timer.current = window.setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) window.clearInterval(timer.current)
        return c - 1
      })
    }, 1000)
  }
  async function sendCode() {
    if (sending || countdown > 0) return
    if (!/^\S+@\S+\.\S+$/.test(codeEmail)) { setNotice('请输入正确的邮箱'); return }
    setSending(true); setNotice('')
    try {
      await authApi.sendEmailCode(codeEmail)
      setNotice(/@(gmail|googlemail)\.com$/i.test(codeEmail.trim()) ? '验证码已发送，Gmail 可能拒收，未收到请换邮箱' : '验证码已发送，请查收邮箱')
      startCountdown()
    } catch (e) { setNotice(friendly(e)) } finally { setSending(false) }
  }
  async function loginByPassword() {
    if (!/^\S+@\S+\.\S+$/.test(pwEmail)) { setNotice('请输入正确的邮箱'); return }
    if (!pw) { setNotice('请输入密码'); return }
    setBusy(true); setNotice('')
    try { await done(await authApi.loginByPassword(pwEmail, pw)) }
    catch (e) { setNotice(friendly(e)) } finally { setBusy(false) }
  }
  async function loginByCode() {
    if (!/^\S+@\S+\.\S+$/.test(codeEmail)) { setNotice('请输入正确的邮箱'); return }
    if (!code.trim()) { setNotice('请输入验证码'); return }
    setBusy(true); setNotice('')
    try { await done(await authApi.loginByEmailCode(codeEmail, code.trim())) }
    catch (e) { setNotice(friendly(e)) } finally { setBusy(false) }
  }
  async function loginByPasskey() {
    setBusy(true); setNotice('')
    try {
      try { await done(await authApi.passkeyLogin()) }
      catch (e) {
        if (e instanceof Error && e.message.includes('还没绑定')) {
          await done(await authApi.passkeyRegister())
          toast('已创建 Passkey 并登录')
        } else throw e
      }
    } catch (e) {
      const msg = friendly(e)
      setNotice(msg.includes('NotAllowed') || msg.includes('cancel') ? '已取消 Passkey 验证' : msg)
    } finally { setBusy(false) }
  }

  const fieldCls = 'flex flex-col gap-1.5 text-[13.5px] text-muted-foreground'
  const subCls = 'text-[13.5px] text-muted-foreground'
  const divider = (text: string) => (
    <div className="flex items-center gap-3 text-[12.5px] text-faint">
      <Separator className="flex-1" />{text}<Separator className="flex-1" />
    </div>
  )
  const googleBtn = googleConfigured ? (
    <Button asChild variant="outline" className="w-full">
      <a href={authApi.googleLoginUrl()}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden><path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.3h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" /><path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.9-3c-1.1.7-2.5 1.2-4 1.2a7.2 7.2 0 0 1-6.8-5H1.2v3.1A12 12 0 0 0 12 24Z" /><path fill="#FBBC05" d="M5.2 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.2a12 12 0 0 0 0 10.8l4-3.1Z" /><path fill="#EA4335" d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2A12 12 0 0 0 1.2 6.6l4 3.1c1-3 3.7-5 6.8-5Z" /></svg>
        使用 Google 登录
      </a>
    </Button>
  ) : (
    <Hint label="服务端未配置 Google OAuth">
      <span className="block w-full">
        <Button variant="outline" className="w-full" disabled>
          使用 Google 登录（未配置）
        </Button>
      </span>
    </Hint>
  )
  const githubIcon = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55v-2.17c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.75 2.68 1.25 3.34.95.1-.74.4-1.25.72-1.53-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.68.41.36.77 1.05.77 2.12v3.14c0 .3.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/></svg>
  )
  const githubBtn = githubConfigured ? (
    <Button asChild variant="outline" className="w-full">
      <a href={authApi.githubLoginUrl()}>{githubIcon}使用 GitHub 登录</a>
    </Button>
  ) : (
    <Hint label="服务端未配置 GitHub OAuth">
      <span className="block w-full">
        <Button variant="outline" className="w-full" disabled>
          {githubIcon}使用 GitHub 登录（未配置）
        </Button>
      </span>
    </Hint>
  )

  return (
    <section className={`flex flex-col gap-3.5 px-9 py-10 max-md:px-[18px] max-md:py-[22px] ${className}`}>
      <h2 className="text-center text-[22px] font-semibold text-foreground">登录</h2>
      <p className={`${subCls} text-center`}>未注册自动建号</p>
      {googleBtn}
      {githubBtn}
      <Button variant="outline" className="w-full" disabled={busy} onClick={() => void loginByPasskey()}>
        <Fingerprint size={18} aria-hidden />使用 Passkey 登录
      </Button>
      {divider('邮箱密码')}
      <div className={fieldCls}>
        <Label htmlFor="login-pw-email">邮箱</Label>
        <Input id="login-pw-email" type="email" autoComplete="email" placeholder="you@example.com"
          value={pwEmail} onChange={(e) => setPwEmail(e.target.value)} />
      </div>
      <div className={fieldCls}>
        <Label htmlFor="login-pw">密码</Label>
        <Input id="login-pw" type="password" autoComplete="current-password" placeholder="请输入密码"
          value={pw} onChange={(e) => setPw(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void loginByPassword() }} />
      </div>
      <Button className="w-full" disabled={busy} onClick={() => void loginByPassword()}>
        登录
      </Button>
      {divider('邮箱验证码')}
      <div className={fieldCls}>
        <Label htmlFor="login-code-email">邮箱</Label>
        <Input id="login-code-email" type="email" autoComplete="email" placeholder="you@example.com"
          value={codeEmail} onChange={(e) => setCodeEmail(e.target.value)} />
      </div>
      <div className={fieldCls}>
        <Label htmlFor="login-code">验证码</Label>
        <span className="flex flex-wrap items-center gap-2">
          <InputOTP id="login-code" maxLength={6} inputMode="numeric" autoComplete="one-time-code"
            aria-label="6 位验证码" value={code}
            onChange={(v) => setCode(v.replace(/\D/g, ''))}
            onKeyDown={(e) => { if (e.key === 'Enter') void loginByCode() }}>
            <InputOTPGroup>
              {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} />)}
            </InputOTPGroup>
          </InputOTP>
          <Button variant="outline" className="shrink-0" aria-busy={sending}
            disabled={busy || sending || countdown > 0 || !emailConfigured}
            onClick={() => void sendCode()}>
            {sending ? <><Spinner aria-hidden />发送中</>
              : countdown > 0 ? `${countdown}s` : '获取验证码'}
          </Button>
        </span>
      </div>
      <Button className="w-full" disabled={busy || !emailConfigured} onClick={() => void loginByCode()}>
        登录
      </Button>
      {providers && !emailConfigured && (
        <p className={subCls}>邮箱验证码尚未配置，请使用邮箱密码 / Google / GitHub / Passkey 登录。</p>
      )}
      {notice && (
        <Alert role="status"><AlertDescription className="text-center text-warn">{notice}</AlertDescription></Alert>
      )}
      <p className={`${subCls} text-center`}>
        登录即代表同意
        <a href="/terms" target="_blank" rel="noopener" className="font-semibold text-foreground underline underline-offset-4">《用户协议》</a>
        与
        <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-foreground underline underline-offset-4">《隐私政策》</a>
        。
      </p>
    </section>
  )
}
