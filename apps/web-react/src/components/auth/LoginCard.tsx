'use client'
import { useEffect, useRef, useState } from 'react'
import { Fingerprint, ShieldCheck } from 'lucide-react'
import * as authApi from '@/api/auth'
import { ApiError } from '@/api/client'
import type { AuthUser } from '@/api/types'
import { useAuthStore } from '@/stores/auth'
import { useSettingsStore } from '@/stores/settings'
import { hideAuthTransition, showAuthTransition } from '@/stores/transition'
import { toast } from '@/components/common/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp'
import { Spinner } from '@/components/ui/spinner'
import { Hint } from '@/components/common/hint'
import { SegControl } from '@/components/common/form'

/**
 * 登录卡片（登录页与顶栏弹窗共用）：让用户选登录方式，不直接跳转。
 * 配了统一账号登录（OIDC）时主按钮置顶「使用{显示名称}登录」，点了才跳；
 * 下面「或使用本站账号」邮箱两步（密码/验证码）+ 注册；
 * Google / GitHub / Passkey 一行小按钮。未配统一登录时邮箱升为主按钮。
 * 登录方式开关首帧读服务端注入（settings store），点登录零请求零 loading，
 * 打开后再后台刷新 providers 校准。开放注册关闭时隐藏注册入口。
 * initialMode='register' 时直接打开注册表单（注册关闭时回登录）。
 */
export default function LoginCard({ initialMode = 'login', onDone, className = '', redirect, hideHeading = false }: {
  initialMode?: 'login' | 'register'
  onDone: () => void
  className?: string
  redirect?: string
  /** 登录页已有页头标题时隐藏卡内「登录」标题，避免重复 */
  hideHeading?: boolean
}) {
  const setUser = useAuthStore((s) => s.setUser)
  const refresh = useAuthStore((s) => s.refresh)
  // 首帧用服务端注入的公开开关同步渲染（零请求），缓存/providers 接口后台校准
  const preset = useSettingsStore.getState()
  const [providers, setProviders] = useState<Awaited<ReturnType<typeof authApi.fetchProviders>>>(
    () => authApi.readProvidersCache() ?? {
      password: { configured: true }, username: false,
      emailCode: { configured: preset.authEmailConfigured },
      google: { configured: preset.authGoogleConfigured },
      github: { configured: preset.authGithubConfigured },
      passkey: { configured: true },
      oidc: { configured: preset.authOidcConfigured, accountUrl: null, displayName: preset.authOidcName },
      registerEnabled: preset.registerEnabled,
    })
  const registerEnabled = providers?.registerEnabled !== false
  const [view, setView] = useState<'login' | 'register' | 'reset'>(
    initialMode === 'register' && preset.registerEnabled ? 'register' : 'login')
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  const [countdown, setCountdown] = useState(0)
  const timer = useRef<number | undefined>(undefined)
  const [email, setEmail] = useState('')
  const [step, setStep] = useState<1 | 2>(1)
  const [method, setMethod] = useState<'password' | 'code'>('password')
  const [pw, setPw] = useState('')
  const [code, setCode] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regPw, setRegPw] = useState('')
  const [regConfirmPw, setRegConfirmPw] = useState('')
  const [resetEmail, setResetEmail] = useState('')
  const [resetCode, setResetCode] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')

  const emailConfigured = providers?.emailCode.configured === true
  const googleConfigured = providers?.google.configured === true
  const githubConfigured = providers?.github?.configured === true
  const oidcConfigured = providers?.oidc?.configured === true
  const oidcName = providers?.oidc?.displayName?.trim() || preset.authOidcName || '统一账号'

  useEffect(() => {
    // 后台校准登录方式开关；接口失败保留首帧注入值，不闪变
    void authApi.fetchProviders().then((r) => { if (r) setProviders(r) })
    return () => window.clearInterval(timer.current)
  }, [])
  useEffect(() => () => hideAuthTransition(), [])

  // 限流提示：后端带剩余次数/等待秒数时拼成人话（后端 message 已含则不重复）
  const friendly = (e: unknown) => {
    if (!(e instanceof Error)) return '操作失败，请重试'
    if (e instanceof ApiError) {
      if (e.status === 429 && e.retryAfterSec && !e.message.includes('分钟后再试') && !e.message.includes('秒后再试'))
        return `操作过于频繁，请 ${Math.max(1, Math.ceil(e.retryAfterSec / 60))} 分钟后再试`
      if (typeof e.remainingAttempts === 'number' && !e.message.includes('还可尝试') && !e.message.includes('尝试次数已用完'))
        return e.remainingAttempts > 0
          ? `${e.message}，还可尝试 ${e.remainingAttempts} 次`
          : `${e.message}，尝试次数已用完${e.retryAfterSec ? `，请 ${Math.max(1, Math.ceil(e.retryAfterSec / 60))} 分钟后再试` : ''}`
    }
    return e.message
  }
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
  async function sendCode(email: string) {
    if (sending || countdown > 0) return
    if (!/^\S+@\S+\.\S+$/.test(email)) { setNotice('请输入正确的邮箱'); return }
    setSending(true); setNotice('')
    try {
      await authApi.sendEmailCode(email)
      setNotice(/@(gmail|googlemail)\.com$/i.test(email.trim()) ? '验证码已发送，Gmail 可能拒收，未收到请换邮箱' : '验证码已发送，请查收邮箱')
      startCountdown()
    } catch (e) { setNotice(friendly(e)) } finally { setSending(false) }
  }
  function nextStep() {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setNotice('请输入正确的邮箱'); return }
    setEmail(email.trim()); setNotice(''); setStep(2)
  }
  async function loginByPassword() {
    if (!/^\S+@\S+\.\S+$/.test(email)) { setNotice('请输入正确的邮箱'); return }
    if (!pw) { setNotice('请输入密码'); return }
    setBusy(true); setNotice('')
    try { await done(await authApi.loginByPassword(email, pw)) }
    catch (e) { setNotice(friendly(e)) } finally { setBusy(false) }
  }
  async function loginByCode() {
    if (!/^\S+@\S+\.\S+$/.test(email)) { setNotice('请输入正确的邮箱'); return }
    if (!code.trim()) { setNotice('请输入验证码'); return }
    setBusy(true); setNotice('')
    try { await done(await authApi.loginByEmailCode(email, code.trim())) }
    catch (e) { setNotice(friendly(e)) } finally { setBusy(false) }
  }
  async function registerByPassword() {
    if (!/^\S+@\S+\.\S+$/.test(regEmail.trim())) { setNotice('请输入正确的邮箱'); return }
    if (regPw.length < 8) { setNotice('密码至少 8 位'); return }
    if (regPw !== regConfirmPw) { setNotice('两次输入的密码不一致'); return }
    setBusy(true); setNotice('')
    try {
      await done(await authApi.registerByPassword(regEmail.trim(), regPw, regConfirmPw))
      toast('已注册并登录')
    } catch (e) { setNotice(friendly(e)) } finally { setBusy(false) }
  }
  async function resetPassword() {
    if (!/^\S+@\S+\.\S+$/.test(resetEmail)) { setNotice('请输入正确的邮箱'); return }
    if (!/^\d{6}$/.test(resetCode.trim())) { setNotice('请输入 6 位验证码'); return }
    if (newPw.length < 8) { setNotice('新密码至少 8 位'); return }
    if (newPw !== confirmPw) { setNotice('两次输入的密码不一致'); return }
    setBusy(true); setNotice('')
    try {
      await authApi.resetPasswordByEmailCode(resetEmail, resetCode.trim(), newPw, confirmPw)
      setEmail(resetEmail); setPw(''); setStep(2); setMethod('password')
      setResetCode(''); setNewPw(''); setConfirmPw('')
      setView('login')
      setNotice('密码已重置，请使用新密码登录')
    } catch (e) { setNotice(friendly(e)) } finally { setBusy(false) }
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
      setNotice(/not\s*allowed|timed?\s*out|cancel|abort/i.test(msg) && !msg.includes('已取消或超时')
        ? 'Passkey 登录已取消或超时，请重试，或用邮箱登录' : msg)
    } finally { setBusy(false) }
  }

  const fieldCls = 'flex flex-col gap-1.5 text-[13.5px] text-muted-foreground'
  const subCls = 'text-[13.5px] text-muted-foreground'
  const divider = (text: string) => (
    <div className="flex items-center gap-3 text-[12.5px] text-faint">
      <Separator className="flex-1" />{text}<Separator className="flex-1" />
    </div>
  )
  const terms = (
    <p className={`${subCls} text-center`}>
      登录或注册即代表同意
      <a href="/terms" target="_blank" rel="noopener" className="font-semibold text-foreground underline underline-offset-4">《用户协议》</a>
      与
      <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-foreground underline underline-offset-4">《隐私政策》</a>
      。
    </p>
  )
  const noticeBlock = notice && (
    <Alert role="status"><AlertDescription className="text-center text-warn">{notice}</AlertDescription></Alert>
  )
  const codeField = (id: string, value: string, setValue: (v: string) => void,
    email: string, onEnter: () => void) => (
    <div className={fieldCls}>
      <Label htmlFor={id}>验证码</Label>
      <span className="flex flex-wrap items-center gap-2">
        <InputOTP id={id} maxLength={6} inputMode="numeric" autoComplete="one-time-code"
          aria-label="6 位验证码" value={value}
          onChange={(v) => setValue(v.replace(/\D/g, ''))}
          onKeyDown={(e) => { if (e.key === 'Enter') onEnter() }}>
          <InputOTPGroup>
            {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} />)}
          </InputOTPGroup>
        </InputOTP>
        <Button variant="outline" className="shrink-0" aria-busy={sending}
          disabled={busy || sending || countdown > 0 || !emailConfigured}
          onClick={() => void sendCode(email)}>
          {sending ? <><Spinner aria-hidden />发送中</>
            : countdown > 0 ? `${countdown}s` : '获取验证码'}
        </Button>
      </span>
    </div>
  )
  const googleIcon = (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden><path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.3h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" /><path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.9-3c-1.1.7-2.5 1.2-4 1.2a7.2 7.2 0 0 1-6.8-5H1.2v3.1A12 12 0 0 0 12 24Z" /><path fill="#FBBC05" d="M5.2 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.2a12 12 0 0 0 0 10.8l4-3.1Z" /><path fill="#EA4335" d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2A12 12 0 0 0 1.2 6.6l4 3.1c1-3 3.7-5 6.8-5Z" /></svg>
  )
  const googleBtn = googleConfigured ? (
    <Button asChild variant="outline" className="min-w-0 flex-1">
      <a href={authApi.googleLoginUrl()} onClick={() => showAuthTransition('正在跳转登录…')}>
        {googleIcon}Google
      </a>
    </Button>
  ) : (
    <Hint label="服务端未配置 Google 登录（管理后台可配）">
      <span className="block min-w-0 flex-1">
        <Button variant="outline" className="w-full" disabled>{googleIcon}Google</Button>
      </span>
    </Hint>
  )
  const githubIcon = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55v-2.17c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.75 2.68 1.25 3.34.95.1-.74.4-1.25.72-1.53-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.68.41.36.77 1.05.77 2.12v3.14c0 .3.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/></svg>
  )
  const githubBtn = githubConfigured ? (
    <Button asChild variant="outline" className="min-w-0 flex-1">
      <a href={authApi.githubLoginUrl()} onClick={() => showAuthTransition('正在跳转登录…')}>
        {githubIcon}GitHub
      </a>
    </Button>
  ) : (
    <Hint label="服务端未配置 GitHub 登录（管理后台可配）">
      <span className="block min-w-0 flex-1">
        <Button variant="outline" className="w-full" disabled>{githubIcon}GitHub</Button>
      </span>
    </Hint>
  )

  // 邮箱+密码注册：无 SMTP/OAuth 时的建号入口，成功自动登录
  if (view === 'register') {
    return (
      <section className={`flex flex-col gap-3.5 px-9 py-10 max-md:px-[18px] max-md:py-[22px] ${className}`}>
        <h2 className="text-center text-[22px] font-semibold text-foreground">注册</h2>
        <p className={`${subCls} text-center`}>用邮箱和密码创建账号</p>
        <div className={fieldCls}>
          <Label htmlFor="register-email">邮箱</Label>
          <Input id="register-email" type="email" autoComplete="email" autoFocus placeholder="you@example.com"
            value={regEmail} onChange={(e) => setRegEmail(e.target.value)} />
        </div>
        <div className={fieldCls}>
          <Label htmlFor="register-pw">密码</Label>
          <Input id="register-pw" type="password" autoComplete="new-password" placeholder="至少 8 位"
            value={regPw} onChange={(e) => setRegPw(e.target.value)} />
        </div>
        <div className={fieldCls}>
          <Label htmlFor="register-pw-confirm">确认密码</Label>
          <Input id="register-pw-confirm" type="password" autoComplete="new-password" placeholder="再次输入密码"
            value={regConfirmPw} onChange={(e) => setRegConfirmPw(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void registerByPassword() }} />
        </div>
        <Button className="w-full" disabled={busy} onClick={() => void registerByPassword()}>注册并登录</Button>
        {noticeBlock}
        <Button variant="ghost" className="w-full text-muted-foreground hover:text-foreground"
          onClick={() => { setView('login'); setNotice('') }}>
          已有账号？返回登录
        </Button>
        {terms}
      </section>
    )
  }

  // 本地忘记密码：邮箱验证码重置
  if (view === 'reset') {
    return (
      <section className={`flex flex-col gap-3.5 px-9 py-10 max-md:px-[18px] max-md:py-[22px] ${className}`}>
        <h2 className="text-center text-[22px] font-semibold text-foreground">重置密码</h2>
        <p className={`${subCls} text-center`}>通过邮箱验证码重置密码</p>
        <div className={fieldCls}>
          <Label htmlFor="reset-email">邮箱</Label>
          <Input id="reset-email" type="email" autoComplete="email" placeholder="you@example.com"
            value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} />
        </div>
        {codeField('reset-code', resetCode, setResetCode, resetEmail, () => void resetPassword())}
        <div className={fieldCls}>
          <Label htmlFor="reset-pw">新密码</Label>
          <Input id="reset-pw" type="password" autoComplete="new-password" placeholder="至少 8 位"
            value={newPw} onChange={(e) => setNewPw(e.target.value)} />
        </div>
        <div className={fieldCls}>
          <Label htmlFor="reset-pw-confirm">确认新密码</Label>
          <Input id="reset-pw-confirm" type="password" autoComplete="new-password" placeholder="再次输入新密码"
            value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void resetPassword() }} />
        </div>
        <Button className="w-full" disabled={busy || !emailConfigured} onClick={() => void resetPassword()}>
          重置密码
        </Button>
        {providers && !emailConfigured && (
          <p className={subCls}>邮箱验证码尚未配置，无法自助重置密码，请联系管理员。</p>
        )}
        {noticeBlock}
        <Button variant="ghost" className="w-full text-muted-foreground hover:text-foreground"
          onClick={() => { setView('login'); setNotice('') }}>
          返回登录
        </Button>
      </section>
    )
  }

  return (
    <section className={`flex flex-col gap-3.5 px-9 py-10 max-md:px-[18px] max-md:py-[22px] ${className}`}>
      {!hideHeading && <h2 className="text-center text-[22px] font-semibold text-foreground">登录</h2>}
      <p className={`${subCls} text-center`}>
        {registerEnabled ? '登录已有账号，或注册新账号' : '登录已有账号'}
      </p>
      {step === 1 ? (
        <>
          {oidcConfigured && (
            <>
              <Button asChild className="h-11 w-full text-[15px]">
                <a href={authApi.oidcLoginUrl(redirect)}
                  onClick={() => showAuthTransition('正在跳转登录…')}>
                  <ShieldCheck size={18} aria-hidden />使用{oidcName}登录
                </a>
              </Button>
              <p className="-mt-1.5 text-center text-[12.5px] text-faint">
                跳转{oidcName}，一次登录各站通用
              </p>
              {divider('或使用本站账号')}
            </>
          )}
          <div className={fieldCls}>
            <Label htmlFor="login-email">邮箱</Label>
            <Input id="login-email" type="email" autoComplete="email" autoFocus={!oidcConfigured} placeholder="you@example.com"
              value={email} onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') nextStep() }} />
          </div>
          <Button variant={oidcConfigured ? 'secondary' : 'default'} className="w-full" disabled={busy} onClick={nextStep}>下一步</Button>
          {registerEnabled && (
            <Button variant="outline" className="w-full" disabled={busy}
              onClick={() => { setRegEmail(email.trim()); setNotice(''); setView('register') }}>
              还没有账号？注册
            </Button>
          )}
          {noticeBlock}
          {divider('或')}
          <div className="flex gap-2">
            {googleBtn}
            {githubBtn}
            <Button variant="outline" className="min-w-0 flex-1" disabled={busy} onClick={() => void loginByPasskey()}>
              <Fingerprint size={17} aria-hidden />Passkey
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-surface px-3.5 py-2.5">
            <span className="min-w-0 truncate text-[13.5px] font-medium text-foreground">{email}</span>
            <button type="button"
              className="shrink-0 text-[12.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              onClick={() => { setStep(1); setNotice('') }}>
              更换邮箱
            </button>
          </div>
          <SegControl value={method} ariaLabel="登录方式"
            onChange={(v) => { setMethod(v); setNotice('') }}
            options={[
              { value: 'password', label: '密码登录' },
              { value: 'code', label: providers && !emailConfigured ? '验证码登录（未配置）' : '验证码登录' },
            ]} />
          {method === 'password' ? (
            <>
              <div className={fieldCls}>
                <span className="flex items-center justify-between">
                  <Label htmlFor="login-pw">密码</Label>
                  <button type="button"
                    className="text-[12.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    onClick={() => { setResetEmail(email); setNotice(''); setView('reset') }}>
                    忘记密码？
                  </button>
                </span>
                <Input id="login-pw" type="password" autoComplete="current-password" autoFocus placeholder="请输入密码"
                  value={pw} onChange={(e) => setPw(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void loginByPassword() }} />
              </div>
              <Button className="w-full" disabled={busy} onClick={() => void loginByPassword()}>登录</Button>
              {oidcConfigured && (
                <p className={`${subCls} text-center`}>
                  用{oidcName}登录的账号，
                  <a href={authApi.oidcLoginUrl(redirect, false, true)}
                    onClick={() => showAuthTransition('正在跳转登录…')}
                    className="font-semibold text-foreground underline underline-offset-4">
                    去{oidcName}重置密码
                  </a>
                </p>
              )}
            </>
          ) : (
            <>
              {codeField('login-code', code, setCode, email, () => void loginByCode())}
              <Button className="w-full" disabled={busy || !emailConfigured} onClick={() => void loginByCode()}>登录</Button>
              {providers && !emailConfigured && (
                <p className={subCls}>邮箱验证码尚未配置，请使用密码登录；还没有账号可返回上一步注册。</p>
              )}
            </>
          )}
          {noticeBlock}
          <Button variant="ghost" className="w-full text-muted-foreground hover:text-foreground"
            onClick={() => { setStep(1); setNotice('') }}>
            返回上一步
          </Button>
        </>
      )}
      {terms}
    </section>
  )
}
