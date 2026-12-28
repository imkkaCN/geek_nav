'use client'
// base: shadcn/ui + animate-ui motion（Button/Input/Textarea/Badge/Alert/Avatar 原语）
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Fingerprint, KeyRound, Link2, Mail, Trash2, Unlink, Upload, UserRound } from 'lucide-react'
import * as accountApi from '@/api/account'
import type { AccountProfile, MfaVerification, SocialConnector } from '@/api/account'
import * as authApi from '@/api/auth'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/components/common/toast'
import { Field } from '@/components/common/form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ConfirmDialog, Spinner } from '@/components/ops/shared'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { fmtDateTime } from '@/utils/datetime'
import AvatarCropModal from '@/components/profile/AvatarCropModal'
import { Label } from '@/components/ui/label'

const SOCIAL_PENDING_KEY = 'geeknav-social-link'
const SOCIAL_INTENT_KEY = 'geeknav-social-link-intent'
// 敏感操作（解绑/删 Passkey/改密码/换邮箱）step-up 后回来续上的意图
const UNLINK_INTENT_KEY = 'geeknav-social-unlink-intent'
const PASSKEY_DELETE_INTENT_KEY = 'geeknav-passkey-delete-intent'
const EDIT_INTENT_KEY = 'geeknav-account-edit-intent'
interface SocialPending { connectorId: string; target: string; state: string; verificationRecordId: string }
// step-up 意图带时间戳、10 分钟过期：旧标签页残留的意图不能在
// 以后每次进个人中心时自动跳第三方/登录页（用户反馈乱跳后跳登录）
const INTENT_TTL_MS = 10 * 60 * 1000
function setIntent(key: string, value: string) {
  sessionStorage.setItem(key, JSON.stringify({ v: value, ts: Date.now() }))
}
function takeIntent(key: string): string | null {
  const raw = sessionStorage.getItem(key)
  if (!raw) return null
  sessionStorage.removeItem(key)
  try {
    const { v, ts } = JSON.parse(raw) as { v?: string; ts?: number }
    return v && ts && Date.now() - ts < INTENT_TTL_MS ? v : null
  } catch { return null } // 旧版无时间戳的残留意图直接丢弃
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <h3 className="flex items-center gap-1.5 text-[14px] font-semibold">{icon}{title}</h3>
      {children}
    </section>
  )
}

const connectorLabel = (c: SocialConnector) =>
  c.target === 'google' ? 'Google' : c.target.startsWith('github') ? 'GitHub'
    : typeof c.name === 'string' ? c.name : c.target

/**
 * 原生账户中心（OIDC/Logto 部署时替代本地资料/密码/Passkey 区）：
 * UI 在 nav，接口经后端代理 Logto Account API。敏感操作被 IdP 拒
 * （需近期登录）或无 token 时提示重新登录，跳 OIDC 回 /profile#account。
 */
/** 资料行。定义在组件外，避免每次渲染新组件类型导致子树重挂（同 Panel 失焦 bug）。 */
function Row({ label, value, action }: { label: string; value: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-2.5">
      <span className="w-24 shrink-0 text-[13px] text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 truncate text-[13.5px]">{value}</span>
      {action}
    </div>
  )
}

export default function AccountCenter() {
  const [profile, setProfile] = useState<AccountProfile | null>(null)
  const [passkeys, setPasskeys] = useState<MfaVerification[]>([])
  const [passkeyError, setPasskeyError] = useState<string | null>(null)
  const [connectors, setConnectors] = useState<SocialConnector[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [relogin, setRelogin] = useState(false)
  const [busy, setBusy] = useState('')
  const [edit, setEdit] = useState<'profile'|'email'|'password'|null>(null)
  const [confirm, setConfirm] = useState<{ title: string; body: string; run: () => Promise<void> } | null>(null)

  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState('')
  const [bio, setBio] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const [emailVerificationId, setEmailVerificationId] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const callbackHandled = useRef(false)

  const handleError = useCallback((e: unknown, fallback: string) => {
    if (accountApi.isReloginError(e)) {
      setRelogin(true)
      toast('该操作需要重新登录确认身份', 'error')
    } else {
      toast(e instanceof Error ? e.message : fallback, 'error')
    }
  }, [])

  const load = useCallback(async () => {
    try {
      // Passkey 列表拉取失败不能当成「未添加」：IdP 账户中心 fields
      // 只开了 passkey 没开 mfa 时 GET mfa-verifications 会被拒，
      // 之前 catch 成空数组，用户明明注册时绑了却显示未添加。
      let mfaError: string | null = null
      const [p, mfa, social] = await Promise.all([
        accountApi.fetchAccountProfile(),
        accountApi.fetchMfaVerifications().catch((e: unknown) => {
          mfaError = e instanceof Error ? e.message : 'Passkey 列表加载失败'
          return [] as MfaVerification[]
        }),
        accountApi.fetchSocialConnectors().catch(() => [] as SocialConnector[]),
      ])
      setProfile(p)
      setBio(p.customData?.bio || useAuthStore.getState().user?.bio || '')
      setName(p.name || '')
      setAvatar(p.avatar || '')
      setPasskeyError(mfaError)
      setPasskeys(mfa.filter((m) => m.type === 'WebAuthn'))
      setConnectors(social)
      setLoadError(null)
      setRelogin(false)
      return { profile: p, connectors: social, passkeys: mfa.filter((m) => m.type === 'WebAuthn') }
    } catch (e) {
      if (accountApi.isReloginError(e)) setRelogin(true)
      else setLoadError(e instanceof Error ? e.message : '账户信息加载失败')
      return null
    }
  }, [])

  // 敏感操作前查认证新鲜度：不新鲜先记住意图、强制重新认证，
  // 回来自动续上（和绑定同一套）。之前解绑没做这步，只弹
  // 「需要重新登录」却不跳转，用户点了确认也永远解绑不了。
  const ensureFresh = useCallback(async (intentKey: string, intentValue: string, actionLabel: string) => {
    const { fresh } = await accountApi.fetchAuthFreshness().catch(() => ({ fresh: true }))
    if (fresh) return true
    setIntent(intentKey, intentValue)
    toast(`需要先重新登录确认身份，完成后自动继续${actionLabel}`)
    window.location.assign(authApi.oidcLoginUrl('/profile#account', true))
    return false
  }, [])

  // 社交绑定回调：第三方授权后回 /profile?code=..&state=..，验签后绑定
  useEffect(() => {
    if (callbackHandled.current) return
    callbackHandled.current = true
    const pendingRaw = sessionStorage.getItem(SOCIAL_PENDING_KEY)
    const params = new URLSearchParams(window.location.search)
    const finish = async () => {
      if (pendingRaw && (params.has('code') || params.has('error'))) {
        sessionStorage.removeItem(SOCIAL_PENDING_KEY)
        window.history.replaceState(null, '', '/profile#account')
        const pending = JSON.parse(pendingRaw) as SocialPending
        try {
          if (params.has('error')) throw new Error('第三方授权已取消或失败')
          if (params.get('state') !== pending.state) throw new Error('授权状态校验失败，请重试绑定')
          const connectorData = {
            ...Object.fromEntries(params.entries()),
            redirectUri: `${window.location.origin}/profile`,
          }
          const verified = await accountApi.verifySocialLink(pending.verificationRecordId, connectorData)
          await accountApi.linkIdentity(verified.verificationRecordId)
          toast('社交账号已绑定')
        } catch (e) {
          if (accountApi.isReloginError(e)) {
            // 认证过期（>10 分钟）被 IdP 拒：记住要绑哪个，强制重新
            // 认证后回来自动继续，不让用户手动重走一遍
            setIntent(SOCIAL_INTENT_KEY, pending.target)
            window.location.assign(authApi.oidcLoginUrl('/profile#account', true))
            return
          }
          handleError(e, '绑定失败，请重试')
        }
      }
      setBio('') // 简介以 auth customData 为准，load 后填充
      const loaded = await load()
      // 账户信息没加载成功（需重新登录等）不消费任何意图，绝不自动跳转；
      // 意图过期/旧版残留同样丢弃（takeIntent 内处理）
      if (!loaded) return
      // step-up 回来后自动继续刚才的绑定
      const intent = takeIntent(SOCIAL_INTENT_KEY)
      if (intent) {
        const target = loaded.connectors.find((c) => c.target === intent)
        if (target) await startLink(target, true)
      }
      // step-up 回来后自动续上解绑确认（认证已新鲜，点确认即可解绑）
      const unlinkIntent = takeIntent(UNLINK_INTENT_KEY)
      if (unlinkIntent) {
        const c = loaded.connectors.find((x) => identityTargetFor(x, loaded.profile) === unlinkIntent)
        if (c && loaded.profile.identities?.[unlinkIntent]) openUnlinkConfirm(c, unlinkIntent)
      }
      const passkeyIntent = takeIntent(PASSKEY_DELETE_INTENT_KEY)
      if (passkeyIntent) {
        const pk = loaded.passkeys.find((x) => x.id === passkeyIntent)
        if (pk) openPasskeyDeleteConfirm(pk)
      }
      const editIntent = takeIntent(EDIT_INTENT_KEY)
      if (editIntent === 'email' || editIntent === 'password') setEdit(editIntent)
    }
    void finish()
  }, [handleError, load])

  async function run(key: string, fn: () => Promise<void>, fallback: string) {
    setBusy(key)
    try { await fn() } catch (e) { handleError(e, fallback) } finally { setBusy('') }
  }

  const saveProfile = () => run('profile', async () => {
    await accountApi.updateAccountProfile({
      name: name.trim() || null,
      avatar: avatar.trim() || null,
      customData: { bio: bio.trim() || null },
    })
    useAuthStore.getState().setUser(await authApi.updateProfile({ bio: bio.trim() }))
    await useAuthStore.getState().refresh()
    toast('资料已保存'); setEdit(null)
    await load()
  }, '保存失败')

  // 上传头像：裁剪后落本站文件存储，拿公开绝对 URL 写回 IdP 头像
  // （auth 及其它站点靠这个 URL 显示），本地头像随后同步刷新
  const onCropConfirm = async (blob: Blob) => {
    setAvatarBusy(true)
    try {
      const { avatarUrl, absoluteUrl } = await authApi.uploadAvatar(blob)
      const url = absoluteUrl || new URL(avatarUrl, window.location.origin).toString()
      await accountApi.updateAccountProfile({ avatar: url })
      setAvatar(url)
      setCropFile(null)
      await useAuthStore.getState().refresh()
      toast('头像已更新')
      await load()
    } catch (e) { handleError(e, '头像上传失败') }
    finally { setAvatarBusy(false) }
  }

  const sendCode = () => run('email-send', async () => {
    const email = newEmail.trim().toLowerCase()
    if (!email.includes('@')) { toast('请输入新邮箱', 'error'); return }
    const { verificationRecordId } = await accountApi.sendEmailCode(email)
    setEmailVerificationId(verificationRecordId)
    toast('验证码已发送到新邮箱')
  }, '验证码发送失败')

  const changeEmail = () => run('email-change', async () => {
    const email = newEmail.trim().toLowerCase()
    const verified = await accountApi.verifyEmailCode(email, emailVerificationId, emailCode.trim())
    await accountApi.updatePrimaryEmail(email, verified.verificationRecordId)
    setNewEmail(''); setEmailCode(''); setEmailVerificationId('')
    await useAuthStore.getState().refresh()
    toast('邮箱已更换'); setEdit(null)
    await load()
  }, '换绑邮箱失败')

  const changePassword = () => run('password', async () => {
    if (newPassword.length < 8) { toast('新密码至少 8 位', 'error'); return }
    if (newPassword !== confirmPassword) { toast('两次输入的新密码不一致', 'error'); return }
    await accountApi.changeAccountPassword(newPassword)
    setNewPassword(''); setConfirmPassword('')
    toast('密码已修改'); setEdit(null)
  }, '修改密码失败')

  const addPasskey = () => run('passkey-add', async () => {
    await accountApi.addPasskey()
    toast('Passkey 已添加')
    await load()
  }, '添加 Passkey 失败')

  // 绑定连接器 target=github-account；登录绑的旧身份在 github 下也认
  function identityTargetFor(c: SocialConnector, p: AccountProfile) {
    return p.identities?.[c.target] ? c.target
      : c.target === 'github-account' && p.identities?.github ? 'github' : c.target
  }

  function openUnlinkConfirm(c: SocialConnector, identityTarget: string) {
    setConfirm({ title: `解绑 ${connectorLabel(c)}？`, body: `解绑后将不能再用 ${connectorLabel(c)} 账号登录。`,
      run: async () => {
        try {
          await accountApi.unlinkIdentity(identityTarget)
        } catch (e) {
          // 预检后仍被拒（刚过窗口等）：记住意图去 step-up，回来续上
          if (accountApi.isReloginError(e)) {
            setConfirm(null)
            setIntent(UNLINK_INTENT_KEY, identityTarget)
            toast('需要先重新登录确认身份，完成后自动继续解绑')
            window.location.assign(authApi.oidcLoginUrl('/profile#account', true))
            return
          }
          throw e
        }
        toast('已解绑'); await load()
      } })
  }

  async function startUnlink(c: SocialConnector, identityTarget: string) {
    if (await ensureFresh(UNLINK_INTENT_KEY, identityTarget, '解绑')) openUnlinkConfirm(c, identityTarget)
  }

  function openPasskeyDeleteConfirm(pk: MfaVerification) {
    setConfirm({ title: '删除这个 Passkey？', body: '删除后该设备将不能再用指纹 / 面容免密登录。',
      run: async () => {
        try {
          await accountApi.deleteMfaVerification(pk.id)
        } catch (e) {
          if (accountApi.isReloginError(e)) {
            setConfirm(null)
            setIntent(PASSKEY_DELETE_INTENT_KEY, pk.id)
            toast('需要先重新登录确认身份，完成后自动继续删除')
            window.location.assign(authApi.oidcLoginUrl('/profile#account', true))
            return
          }
          throw e
        }
        toast('已删除'); await load()
      } })
  }

  async function startPasskeyDelete(pk: MfaVerification) {
    if (await ensureFresh(PASSKEY_DELETE_INTENT_KEY, pk.id, '删除')) openPasskeyDeleteConfirm(pk)
  }

  const startLink = (c: SocialConnector, skipFreshnessCheck = false) => run(`link-${c.id}`, async () => {
    // IdP 要求 10 分钟内认证过才许绑定。先查新鲜度，不新鲜先强制
    // 重新认证（回来自动继续），免得去第三方授权一圈回来才被拒。
    if (!skipFreshnessCheck && !(await ensureFresh(SOCIAL_INTENT_KEY, c.target, '绑定'))) return
    const state = crypto.randomUUID().replaceAll('-', '')
    const redirectUri = `${window.location.origin}/profile`
    const { verificationRecordId, authorizationUri } =
      await accountApi.startSocialLink(c.id, state, redirectUri)
    const pending: SocialPending = { connectorId: c.id, target: c.target, state, verificationRecordId }
    sessionStorage.setItem(SOCIAL_PENDING_KEY, JSON.stringify(pending))
    window.location.assign(authorizationUri)
  }, '发起绑定失败')

  if (relogin && !profile) {
    return (
      <Alert>
        <KeyRound className="size-4" />
        <AlertTitle>需要重新登录</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-2.5">
          <span>账户中心需要通过单点登录确认身份后使用。</span>
          <Button size="sm" onClick={() => window.location.assign(authApi.oidcLoginUrl('/profile#account', true))}>
            重新登录
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  if (!profile) {
    return loadError
      ? <p className="text-[13.5px] text-muted-foreground">{loadError}
          <Button variant="ghost" size="sm" onClick={() => void load()}>重试</Button></p>
      : <p className="flex items-center gap-2 text-[13.5px] text-muted-foreground"><Spinner />加载账户信息…</p>
  }

  const editBtn = (k:'profile'|'email'|'password') => (
    <Button variant="ghost" size="sm" onClick={async () => {
      // 换邮箱/改密码是敏感操作：不新鲜先 step-up，回来自动打开弹窗
      if (k !== 'profile' && !(await ensureFresh(EDIT_INTENT_KEY, k, '修改'))) return
      setEdit(k)
    }}>修改</Button>
  )
  const dlg = (k:'profile'|'email'|'password',title:string,desc:string,body:ReactNode,footer:ReactNode) => (
    <Dialog open={edit===k} onOpenChange={(o)=>{if(!o)setEdit(null)}}>
      <DialogContent className="max-w-[420px] rounded-2xl p-6">
        <DialogHeader>
          <DialogTitle className="text-[17px]">{title}</DialogTitle>
          <DialogDescription>{desc}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 py-1">{body}</div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={()=>setEdit(null)}>取消</Button>
          {footer}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  const accountUrl = authApi.readProvidersCache()?.oidc?.accountUrl
  return (
    <div className="flex flex-col">
      <div className="mb-3 flex flex-wrap items-center gap-2.5 rounded-md border border-border px-3 py-2.5">
        <span className="min-w-0 flex-1 text-[12.5px] text-muted-foreground">
          昵称、头像、简介、邮箱、密码、Passkey 与绑定统一在 GeekAuth 维护，改一次全站同步显示。
        </span>
        {accountUrl && (
          <Button variant="outline" size="sm" asChild>
            <a href={accountUrl} target="_blank" rel="noreferrer">去 GeekAuth 维护</a>
          </Button>
        )}
      </div>
      {relogin && (
        <Alert className="mb-3">
          <KeyRound className="size-4" />
          <AlertTitle>敏感操作需要重新登录确认身份</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-2.5">
            <span>登录时间较久，改密码、换邮箱、解绑等操作需重新登录后进行。</span>
            <Button size="sm" onClick={() => window.location.assign(authApi.oidcLoginUrl('/profile#account', true))}>重新登录</Button>
          </AlertDescription>
        </Alert>
      )}

      <Section icon={<UserRound className="size-4" />} title="资料">
        <div className="divide-y divide-border">
          <Row label="头像" value={
            <span className="flex items-center gap-2">
              <Avatar className="size-8 border border-border">
                {profile.avatar && <AvatarImage src={profile.avatar} alt="" className="object-cover" />}
                <AvatarFallback className="bg-primary text-[12px] font-bold text-primary-foreground">{(profile.name||'U').slice(0,1).toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="truncate text-muted-foreground">{profile.avatar || '未设置'}</span>
            </span>} action={editBtn('profile')} />
          <Row label="昵称" value={profile.name || '未设置'} action={editBtn('profile')} />
          <Row label="简介" value={bio || '未设置'} action={editBtn('profile')} />
        </div>
      </Section>

      <Section icon={<Mail className="size-4" />} title="邮箱">
        <div className="divide-y divide-border">
          <Row label="邮箱" value={profile.primaryEmail || '未绑定'} action={editBtn('email')} />
        </div>
      </Section>

      <Section icon={<KeyRound className="size-4" />} title="密码">
        <div className="divide-y divide-border">
          <Row label="密码" value={profile.hasPassword ? '••••••••' : '未设置'} action={editBtn('password')} />
        </div>
      </Section>

      <Section icon={<Fingerprint className="size-4" />} title="Passkey">
        {passkeyError
          ? <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
              Passkey 列表加载失败（{passkeyError}）
              <Button variant="ghost" size="sm" onClick={() => void load()}>重试</Button>
            </span>
          : passkeys.length===0 && <span className="text-[12.5px] text-muted-foreground">未添加，绑定后可用指纹 / 面容免密登录</span>}
        {passkeys.map((pk) => (
          <div key={pk.id} className="flex items-center gap-2 text-[13.5px]">
            <Fingerprint size={16} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{pk.name || 'Passkey'}
              <span className="text-muted-foreground"> · 添加于 {fmtDateTime(pk.createdAt)}{pk.lastUsedAt && ` · 最近使用 ${fmtDateTime(pk.lastUsedAt)}`}</span>
            </span>
            <Button variant="ghost" size="icon" aria-label="删除 Passkey"
              onClick={() => void startPasskeyDelete(pk)}>
              <Trash2 size={15} />
            </Button>
          </div>
        ))}
        <div className="flex pt-0.5">
          <Button variant="outline" size="sm" disabled={busy==='passkey-add'} onClick={addPasskey}>
            {busy==='passkey-add' ? <Spinner/> : <Fingerprint size={16} aria-hidden/>}添加 Passkey
          </Button>
        </div>
      </Section>

      <Section icon={<Link2 className="size-4" />} title="社交账号">
        {connectors.length===0 && <span className="text-[12.5px] text-muted-foreground">暂无可绑定的社交账号</span>}
        {connectors.map((c) => {
          const identityTarget = identityTargetFor(c, profile)
          const identity = profile.identities?.[identityTarget]
          const detail = identity?.details
          return (
            <div key={c.id} className="flex items-center gap-2.5 py-1 text-[13.5px]">
              {c.logo && <img src={c.logo} alt="" className="size-5 shrink-0 object-contain" />}
              <span className="w-20 shrink-0 font-medium">{connectorLabel(c)}</span>
              {identity ? (<>
                <Badge variant="outline">已绑定</Badge>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{detail?.name || detail?.email || identity.userId}</span>
                <Button variant="ghost" size="sm"
                  onClick={() => void startUnlink(c, identityTarget)}>
                  <Unlink size={14} aria-hidden/>解绑
                </Button>
              </>) : (<>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">未绑定</span>
                <Button variant="outline" size="sm" disabled={busy===`link-${c.id}`} onClick={() => void startLink(c)}>
                  {busy===`link-${c.id}` && <Spinner/>}绑定
                </Button>
              </>)}
            </div>
          )
        })}
      </Section>

      {dlg('profile','修改资料','昵称与头像同步到所有站点。',<>
        <Field label="昵称"><Input value={name} onChange={(e)=>setName(e.target.value)} placeholder="显示名称" /></Field>
        <Field label="头像">
          <div className="flex items-center gap-3">
            <Avatar className="size-11 border border-border">
              {avatar && <AvatarImage src={avatar} alt="" className="object-cover" />}
              <AvatarFallback className="bg-primary text-[14px] font-bold text-primary-foreground">{(name||profile.name||'U').slice(0,1).toUpperCase()}</AvatarFallback>
            </Avatar>
            <Label aria-label="上传头像" className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-[13px] font-normal hover:bg-surface-2">
              {avatarBusy ? <Spinner/> : <Upload size={14} aria-hidden/>}上传头像
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
                onChange={(e)=>{ const f=e.target.files?.[0]; if(f) setCropFile(f); e.target.value='' }} />
            </Label>
            {avatar && <Button variant="ghost" size="sm" onClick={()=>setAvatar('')}>移除</Button>}
          </div>
        </Field>
        <Field label="头像 URL"><Input value={avatar} onChange={(e)=>setAvatar(e.target.value)} placeholder="https://…（留空移除头像）" inputMode="url" /></Field>
        <Field label="简介"><Textarea rows={2} value={bio} placeholder="一句话介绍自己" onChange={(e)=>setBio(e.target.value)} /></Field>
      </>,<Button disabled={busy==='profile'} onClick={saveProfile}>{busy==='profile'&&<Spinner/>}保存</Button>)}

      {dlg('email','更换邮箱','验证码将发送到新邮箱。',<>
        <Field label="新邮箱"><Input value={newEmail} onChange={(e)=>setNewEmail(e.target.value)} placeholder="new@example.com" inputMode="email" autoComplete="email" /></Field>
        {emailVerificationId && <Field label="验证码"><Input value={emailCode} onChange={(e)=>setEmailCode(e.target.value)} placeholder="6 位验证码" inputMode="numeric" autoComplete="one-time-code" /></Field>}
      </>, emailVerificationId
        ? <Button disabled={busy==='email-change'||!emailCode.trim()} onClick={changeEmail}>{busy==='email-change'&&<Spinner/>}确认换绑</Button>
        : <Button disabled={busy==='email-send'||!newEmail.trim()} onClick={sendCode}>{busy==='email-send'&&<Spinner/>}发送验证码</Button>)}

      {dlg('password',profile.hasPassword?'修改密码':'设置密码','至少 8 位。',<>
        <Field label="新密码"><Input type="password" autoComplete="new-password" value={newPassword} onChange={(e)=>setNewPassword(e.target.value)} /></Field>
        <Field label="确认新密码"><Input type="password" autoComplete="new-password" placeholder="再输入一次" value={confirmPassword} onChange={(e)=>setConfirmPassword(e.target.value)} onKeyDown={(e)=>{if(e.key==='Enter')void changePassword()}} /></Field>
      </>,<Button disabled={busy==='password'||!newPassword} onClick={changePassword}>{busy==='password'&&<Spinner/>}保存</Button>)}

      {cropFile && <AvatarCropModal file={cropFile} busy={avatarBusy} onClose={() => setCropFile(null)} onConfirm={onCropConfirm} />}
      <ConfirmDialog open={!!confirm} title={confirm?.title ?? ''} body={confirm?.body ?? ''}
        label="确认" danger busy={busy==='confirm'}
        onClose={() => setConfirm(null)}
        onConfirm={() => { const c=confirm; if(!c)return; void run('confirm', async()=>{await c.run(); setConfirm(null)},'操作失败') }} />
    </div>
  )
}
