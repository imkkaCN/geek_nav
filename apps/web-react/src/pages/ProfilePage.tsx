'use client'
// base: shadcn/ui + animate-ui motion（Button/Input/Textarea/Badge 原语）
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Pencil } from 'lucide-react'
import { useAuthStore, useIsAdmin, useIsLoggedIn } from '@/stores/auth'
import * as authApi from '@/api/auth'
import { fmtDateTime } from '@/utils/datetime'
import { toast } from '@/components/common/toast'
import { Field, textareaClass } from '@/components/common/form'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Hint } from '@/components/common/hint'
import AvatarCropModal from '@/components/profile/AvatarCropModal'
import ServerManager from '@/components/profile/ServerManager'
import BackupPanel from '@/components/profile/BackupPanel'
import ChannelManager from '@/components/ops/ChannelManager'
import PasskeyManager from '@/components/profile/PasskeyManager'
import { AlertPanel, RetentionPanel } from '@/components/ops/MonitorPanels'
import LoginModal from '@/components/auth/LoginModal'
import { Spinner } from '@/components/ops/shared'
import { cn } from '@/lib/utils'
import SiteLogo from '@/components/common/SiteLogo'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'

/**
 * 个人中心（对齐 Vue ProfileView）：身份头卡（头像裁剪上传/移除）+
 * 资料/密码双列 + 告警通道 + 服务器管理 + 导入导出 + 管理员入口。
 * 未登录显示登录引导卡。
 */
export default function ProfilePage() {
  const user = useAuthStore((s) => s.user)
  const isLoggedIn = useIsLoggedIn()
  const isAdmin = useIsAdmin()
  const [name, setName] = useState(user?.nickname || '')
  const [bio, setBio] = useState(user?.bio || '')
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loginOpen, setLoginOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)

  useEffect(() => {
    void useAuthStore.getState().refresh().then(() => {
      const u = useAuthStore.getState().user
      setName(u?.nickname || '')
      setBio(u?.bio || '')
    })
  }, [])

  async function saveProfile() {
    setBusy(true)
    try {
      useAuthStore.getState().setUser(
        await authApi.updateProfile({ nickname: name.trim(), bio: bio.trim() }))
      toast('资料已保存')
    } catch (e) { toast(e instanceof Error ? e.message : '保存失败', 'error') }
    finally { setBusy(false) }
  }
  async function savePassword() {
    if (newPassword.length < 8) { toast('新密码至少 8 位', 'error'); return }
    if (newPassword !== confirmPassword) { toast('两次输入的新密码不一致', 'error'); return }
    setBusy(true)
    try {
      await authApi.changePassword(oldPassword, newPassword, confirmPassword)
      setOldPassword(''); setNewPassword(''); setConfirmPassword('')
      toast('密码已修改')
    } catch (e) { toast(e instanceof Error ? e.message : '修改失败', 'error') }
    finally { setBusy(false) }
  }
  function onPickAvatar(file: File | undefined) {
    if (file) setCropFile(file)
  }
  async function onCropConfirm(blob: Blob) {
    setAvatarBusy(true)
    try {
      const { avatarUrl } = await authApi.uploadAvatar(blob)
      const u = useAuthStore.getState().user
      if (u) useAuthStore.getState().setUser({ ...u, avatarUrl })
      setCropFile(null)
      toast('头像已更新')
    } catch (e) { toast(e instanceof Error ? e.message : '头像上传失败', 'error') }
    finally { setAvatarBusy(false) }
  }
  async function removeAvatar() {
    setAvatarBusy(true)
    try {
      const { avatarUrl } = await authApi.deleteAvatar()
      const u = useAuthStore.getState().user
      if (u) useAuthStore.getState().setUser({ ...u, avatarUrl })
      toast('头像已移除')
    } catch (e) { toast(e instanceof Error ? e.message : '移除失败', 'error') }
    finally { setAvatarBusy(false) }
  }

  const avatarInput = (
    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
      onChange={(e) => {
        onPickAvatar(e.target.files?.[0])
        e.target.value = '' // 允许重复选同一文件
      }} />
  )

  return (
    <main className="page flex max-w-[820px] flex-col gap-2.5 text-[13.5px]">
      <h1 className="sr-only">个人中心</h1>
      {!isLoggedIn ? (
        <div className="nav-card-surface flex flex-col items-center gap-2.5 px-6 py-10 text-center">
          <SiteLogo className="size-[52px] object-contain" />
          <p className="text-[17px] font-bold">登录后进入个人中心</p>
          <p className="text-muted-foreground">管理头像、资料、服务器与告警通道，数据按账号隔离。</p>
          <Button className="mt-1.5 min-h-11 px-[26px]" onClick={() => setLoginOpen(true)}>
            登录 / 注册
          </Button>
        </div>
      ) : (
        <>
          {/* 身份头卡：头像/昵称/邮箱/注册时间/角色，一眼看清 */}
          <section className="nav-card-surface flex items-center gap-3 bg-[radial-gradient(420px_180px_at_8%_-40%,var(--glow-a),transparent_65%)] p-3.5 max-sm:items-start max-sm:gap-3 max-sm:p-3">
            <div className="relative shrink-0">
              <Avatar className="size-[56px] border border-border max-sm:size-[52px]">
                {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" className="object-cover" />}
                <AvatarFallback className="bg-primary text-[17px] font-bold text-primary-foreground">
                  {(user?.nickname || 'U').slice(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <Hint label="更换头像">
                <Label aria-label="更换头像"
                  className="font-normal hit-44 absolute -right-0.5 -bottom-0.5 grid size-7 cursor-pointer place-items-center rounded-full border-2 border-background bg-primary text-primary-foreground">
                  <Pencil className="size-3.5" />
                  {avatarInput}
                </Label>
              </Hint>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-[9px]">
                <strong className="text-[17px] [overflow-wrap:anywhere] max-sm:text-[15px]">
                  {user?.nickname}
                </strong>
                {isAdmin && (
                  <Badge variant="outline"
                    className="border-primary/45 font-bold text-primary">
                    管理员
                  </Badge>
                )}
              </div>
              <p className="mt-[3px] text-[13.5px] text-muted-foreground [overflow-wrap:anywhere]">
                {user?.email || '未绑定邮箱'}
                {user?.createdAt && ` · 注册于 ${fmtDateTime(user.createdAt)}`}
              </p>
              {user?.bio && (
                <p className="mt-1.5 text-[13.5px] leading-relaxed [overflow-wrap:anywhere]">
                  {user.bio}
                </p>
              )}
              <div className="mt-[11px] flex flex-wrap items-center gap-2">
                <Label className="font-normal hit-44 inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[12.5px] font-semibold whitespace-nowrap shadow-[var(--inner-hl)] transition-colors hover:border-border-strong hover:bg-surface-2">
                  更换头像
                  {avatarInput}
                </Label>
                {user?.avatarUrl && (
                  <Button variant="outline" size="sm" disabled={avatarBusy} onClick={removeAvatar}>
                    {avatarBusy && <Spinner />}移除头像
                  </Button>
                )}
                <span className="text-[12.5px] text-muted-foreground max-sm:flex-basis-full">
                  PNG/JPEG/WebP/GIF，裁剪后上传（≤2MB）
                </span>
              </div>
            </div>
          </section>

          <Accordion type="multiple" data-profile-accordion
            defaultValue={(() => { const h = window.location.hash.slice(1); return h ? [h] : [] })()}
            className="flex flex-col gap-2.5">
            <AccordionItem value="profile" className="nav-card-surface px-3">
              <AccordionTrigger className="text-[15px]">资料</AccordionTrigger>
              <AccordionContent className="flex flex-col gap-2 pb-3">
                <Field label="昵称"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
                <Field label="简介">
                  <Textarea rows={2} value={bio} placeholder="一句话介绍自己"
                    className={cn(textareaClass, 'px-3.5 py-2.5')} onChange={(e) => setBio(e.target.value)} />
                </Field>
                <div className="flex pt-1">
                  <Button disabled={busy} onClick={saveProfile} className="max-sm:min-h-11 max-sm:w-full">
                    {busy && <Spinner />}保存资料
                  </Button>
                </div>
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="password" className="nav-card-surface px-3">
              <AccordionTrigger className="text-[15px]">修改密码</AccordionTrigger>
              <AccordionContent className="flex flex-col gap-2 pb-3">
                <Field label="当前密码">
                  <Input type="password" autoComplete="current-password" value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)} />
                </Field>
                <Field label="新密码（至少 8 位）">
                  <Input type="password" autoComplete="new-password" value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)} />
                </Field>
                <Field label="确认新密码">
                  <Input type="password" autoComplete="new-password" placeholder="再输入一次"
                    value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') void savePassword() }} />
                </Field>
                <div className="flex pt-1">
                  <Button variant="outline" disabled={busy} onClick={savePassword} className="max-sm:min-h-11 max-sm:w-full">
                    {busy && <Spinner />}确认修改
                  </Button>
                </div>
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="passkey" className="nav-card-surface px-3">
              <AccordionTrigger className="text-[15px]">Passkey</AccordionTrigger>
              <AccordionContent className="flex flex-col gap-2 pb-3">
                <PasskeyManager />
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="alert-channels" id="alert-channels" className="nav-card-surface scroll-mt-24 px-4">
              <AccordionTrigger className="text-[15px]">告警通道</AccordionTrigger>
              <AccordionContent className="flex flex-col gap-2.5 pb-4">
                <span className="text-[12.5px] text-muted-foreground">Bark / Telegram / Webhook / 邮件，统一在这里维护</span>
                <ChannelManager />
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="global-alerts" id="global-alerts" className="nav-card-surface scroll-mt-24 px-4">
              <AccordionTrigger className="text-[15px]">全局告警</AccordionTrigger>
              <AccordionContent className="pb-4">
                <AlertPanel scope="server" />
                <AlertPanel scope="service" />
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="retention" id="retention" className="nav-card-surface scroll-mt-24 px-3">
              <AccordionTrigger className="text-[15px]">监控数据保留</AccordionTrigger>
              <AccordionContent className="pb-3"><RetentionPanel embedded /></AccordionContent>
            </AccordionItem>
            <AccordionItem value="servers" className="nav-card-surface px-4">
              <AccordionTrigger className="text-[15px]">我的服务器</AccordionTrigger>
              <AccordionContent className="pb-4"><ServerManager embedded /></AccordionContent>
            </AccordionItem>
            <AccordionItem value="backup" className="nav-card-surface px-4">
              <AccordionTrigger className="text-[15px]">导入 / 导出</AccordionTrigger>
              <AccordionContent className="pb-4"><BackupPanel embedded /></AccordionContent>
            </AccordionItem>
            {isAdmin && (
              <AccordionItem value="admin" className="nav-card-surface px-3">
                <AccordionTrigger className="text-[15px]">管理员</AccordionTrigger>
                <AccordionContent className="flex flex-wrap items-center gap-2.5 pb-3">
                  <span className="text-[12.5px] text-muted-foreground">用户与角色管理、操作审计</span>
                  <span className="flex-1" />
                  <Button asChild variant="outline" size="sm"><Link to="/admin">打开管理员面板</Link></Button>
                </AccordionContent>
              </AccordionItem>
            )}
          </Accordion>
        </>
      )}
      {cropFile && (
        <AvatarCropModal file={cropFile} busy={avatarBusy}
          onClose={() => setCropFile(null)} onConfirm={onCropConfirm} />
      )}
      <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} />
    </main>
  )
}
