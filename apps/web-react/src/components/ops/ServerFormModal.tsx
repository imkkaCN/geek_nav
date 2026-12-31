'use client'
// base: shadcn/ui + animate-ui motion（Dialog/Button/Input/Textarea/Checkbox/Select 原语）
import { useMemo, useState } from 'react'
import { intlLocale } from '@/utils/datetime'
import type { ServerDto, ServerInput } from '@/api/types'
import { errMsg } from '@/utils/permissions'
import { buildTlsScript, parseTlsPaste } from '@/utils/tls-wizard'
import { generateSshKey } from '@/utils/ssh-keygen'
import { toast } from '@/components/common/toast'
import { CopyButton } from '@/components/common/CopyButton'
import {
  AppSelect, CheckRow, Field, FieldRow, textareaClass, type SelectOption,
} from '@/components/common/form'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { OpsDialog, Spinner } from './shared'
import { cn } from '@/lib/utils'
import { useSettingsStore } from '@/stores/settings'
import { apiFetch, jsonBody } from '@/api/client'

/**
 * 服务器表单（Agent 反连默认，2026-12-24；对齐 Vue ServerFormModal）：
 * - 默认 Agent 反连：一键安装命令、不用开入站端口；SSH 为可选入口；
 *   存量 TCP/socket 只读兼容（可原样保存或切走，不能切回）
 * - Agent 能力分级：默认只监控，只读/写/终端三个独立开关（默认关，逐档说明风险）
 * - SSH 私钥可一键生成密钥对，授权命令自动带公钥
 * - Docker TCP 4 步向导：一键脚本（按 host 生成 SAN）→ 整段粘贴自动拆证书
 *   → 高级折叠原始三字段
 * - 凭据只写：加密存储、永不回显，编辑留空不修改
 */
type ConnType = ServerDto['connType']
type AuthType = 'password' | 'key' | 'none'
type TlsField = 'tlsCa' | 'tlsCert' | 'tlsKey'

interface ServerForm {
  name: string; host: string; port: number; connType: ConnType
  sshUser: string; sshPort: number; authType: AuthType; secret: string
  tlsCa: string; tlsCert: string; tlsKey: string
  composeDirs: string; sshHostKey: string; dockerHost: string; dockerPort: number
  enableDocker: boolean; enableMonitor: boolean
  agentDockerRead: boolean; agentDockerWrite: boolean; agentTerminal: boolean
  clearSecret: boolean
}
const DEFAULT_PORTS: Record<ConnType, number> = {
  agent: 0, ssh: 22, docker_tcp_tls: 2376, docker_socket: 0,
}
const AUTH_OPTIONS: SelectOption[] = [
  { value: 'password', label: '密码' },
  { value: 'key', label: '私钥' },
  { value: 'none', label: '无' },
]
const TLS_FIELDS: Array<{ key: TlsField; label: string; placeholder: string; expect: string }> = [
  { key: 'tlsCa', label: 'TLS CA 证书 ca.pem', placeholder: '-----BEGIN CERTIFICATE-----', expect: 'CERTIFICATE' },
  { key: 'tlsCert', label: 'TLS 客户端证书 cert.pem', placeholder: '-----BEGIN CERTIFICATE-----', expect: 'CERTIFICATE' },
  { key: 'tlsKey', label: 'TLS 客户端私钥 key.pem', placeholder: '-----BEGIN PRIVATE KEY-----', expect: 'PRIVATE KEY' },
]
const hintLine = 'text-[13.5px] leading-relaxed text-muted-foreground'
const pemClass = cn(textareaClass, 'font-mono text-[12.5px]')

function initForm(server?: ServerDto | null): ServerForm {
  return {
    name: server?.name ?? '',
    host: server?.host ?? '',
    port: server?.port ?? 22,
    connType: server?.connType ?? 'agent',
    sshUser: server?.sshUser ?? '',
    sshPort: server?.sshPort ?? 22,
    authType: server?.authType ?? 'password',
    secret: '',
    tlsCa: '', tlsCert: '', tlsKey: '',
    composeDirs: server?.composeDirs ?? '',
    sshHostKey: server?.sshHostKey ?? '',
    dockerHost: server?.dockerHost ?? '',
    dockerPort: server?.dockerPort ?? 2376,
    // Agent 型以能力开关为准：只勾监控（Docker 能力全关）=> 不进 Docker 页；
    // 新建默认 Agent 只监控，enableDocker 默认关（旧默认勾选是只监控仍进 Docker 的根源）
    enableDocker: server
      ? (server.connType === 'agent'
        ? !!(server.agentDockerRead || server.agentDockerWrite || server.agentTerminal)
        : server.enableDocker)
      : false,
    enableMonitor: server?.enableMonitor ?? true,
    agentDockerRead: server?.agentDockerRead ?? false,
    agentDockerWrite: server?.agentDockerWrite ?? false,
    agentTerminal: server?.agentTerminal ?? false,
    clearSecret: false,
  }
}

export default function ServerFormModal({ server, busy, onClose, onSave, onRemove }: {
  server?: ServerDto | null
  busy?: boolean
  onClose: () => void
  onSave: (input: ServerInput) => void
  onRemove: () => void
}) {
  const sshCredEnabled = useSettingsStore((s) => s.sshCredentialsEnabled)
  const [form, setForm] = useState<ServerForm>(() => initForm(server))
  const [error, setError] = useState('')
  const patch = (p: Partial<ServerForm>) => setForm((f) => ({ ...f, ...p }))

  const connOptions = useMemo<SelectOption[]>(() => [
    { value: 'agent', label: 'Agent 反连（推荐）' },
    { value: 'ssh', label: 'SSH' },
    // 存量 TCP/socket 记录兼容显示（禁用，保存时切到 Agent/SSH）
    ...(server && !['agent', 'ssh'].includes(server.connType)
      ? [{
          value: server.connType,
          label: server.connType === 'docker_tcp_tls'
            ? 'Docker TCP + TLS（存量，请改选 Agent/SSH）'
            : '本机 Socket（存量，请改选 Agent/SSH）',
          disabled: true,
        }]
      : []),
  ], [server])
  const connHint = form.connType === 'docker_socket'
    ? '当前为旧版内置连接（已去掉该选项）：不改选直接保存保持不变；改选 Agent / SSH / TCP+TLS 后按新方式连接，且不能切回本机。'
    : form.connType === 'agent'
      ? '保存后生成一键安装命令，粘贴到被管机器执行即可。'
      : form.connType === 'ssh'
        ? (sshCredEnabled ? '填 SSH 账号密码/私钥即可。' : '本部署不保存 SSH 密码、不支持私钥登录：只保存主机与用户，密码在测试连接时每次手工输入。长期监控/Docker 请用 Agent 反连。')
        : '存量连接方式，请改选 Agent 或 SSH。'

  function setConnType(next: ConnType) {
    setForm((f) => ({
      ...f, connType: next,
      port: f.port === DEFAULT_PORTS[f.connType] ? DEFAULT_PORTS[next] : f.port,
      enableDocker: next === 'agent'
        ? !!(f.agentDockerRead || f.agentDockerWrite || f.agentTerminal)
        : (!server ? true : f.enableDocker),
    }))
  }
  // 能力与「管理 Docker」一致：开任一 Docker 能力自动勾管理 Docker；
  // 取消管理 Docker（Agent 型）则关全部能力
  function setCap(key: 'agentDockerRead' | 'agentDockerWrite' | 'agentTerminal', v: boolean) {
    setForm((f) => {
      const next = { ...f, [key]: v }
      // 能力全关（只监控）=> enableDocker 关，Docker 页不显示；任一开 => 显示
      next.enableDocker = !!(next.agentDockerRead || next.agentDockerWrite || next.agentTerminal)
      return next
    })
  }
  function setEnableDocker(v: boolean) {
    setForm((f) => ({
      ...f, enableDocker: v,
      ...(!v && f.connType === 'agent'
        ? { agentDockerRead: false, agentDockerWrite: false, agentTerminal: false }
        : {}),
    }))
  }

  // ---- SSH 密钥生成 + 授权命令 ----
  const [authCommand, setAuthCommand] = useState('')
  const [publicKey, setPublicKey] = useState('')
  const isSecureContext = window.isSecureContext
  const [keygenBusy, setKeygenBusy] = useState(false)
  async function genKey() {
    setKeygenBusy(true)
    try {
      const k = await generateSshKey()
      patch({ secret: k.privateKeyPem })
      setAuthCommand(k.authCommand)
      setPublicKey(k.publicKey)
      toast('密钥对已生成：复制授权命令到目标机执行一次')
    } catch (e) { toast(errMsg(e, '生成失败'), 'error') } finally { setKeygenBusy(false) }
  }

  // 飞牛模式：SSH 密码每次手工输入、只用于本次测试连接，不保存
  const [manualBusy, setManualBusy] = useState(false)
  async function manualSshTest() {
    setManualBusy(true)
    try {
      const r = await apiFetch<{ ok: boolean; results: Array<{ label: string; ok: boolean; message: string }> }>(
        '/servers/test', { method: 'POST', ...jsonBody({
          id: server?.id, name: form.name, host: form.host, port: form.port, connType: 'ssh',
          sshUser: form.sshUser, sshPort: form.sshPort, authType: 'password',
          secret: form.secret, sshHostKey: form.sshHostKey, enableDocker: false,
        }) })
      const ssh = r.results.find((x) => x.label.includes('SSH')) ?? r.results[0]
      toast(ssh ? ssh.message : (r.ok ? '连接成功' : '连接失败'), ssh?.ok ? undefined : 'error')
    } catch (e) { toast(errMsg(e, '测试失败'), 'error') } finally {
      setManualBusy(false); patch({ secret: '' })
    }
  }

  // ---- Docker TLS 向导 ----
  const [tlsPaste, setTlsPaste] = useState('')
  const [tlsParseState, setTlsParseState] = useState('')
  function onTlsPaste(v: string) {
    setTlsPaste(v)
    const t = v.trim()
    if (!t) { setTlsParseState(''); return }
    const { ca, cert, key } = parseTlsPaste(t)
    if (ca && cert && key) {
      patch({ tlsCa: ca, tlsCert: cert, tlsKey: key })
      setTlsParseState('✓ 三份证书已自动填好')
    } else {
      setTlsParseState('没认全，请确认整段都复制了（从 ---CA--- 到 ---KEY--- 的内容）')
    }
  }
  function getTlsScript(): string | null {
    if (!form.host.trim()) {
      toast('先填主机 IP / 域名，脚本要按这个地址生成', 'error')
      return null
    }
    return buildTlsScript(form.host)
  }
  async function importPem(field: TlsField, file: File | undefined) {
    if (!file) return
    if (file.size > 64 * 1024) { setError('证书文件过大（>64KB），请确认选对了文件'); return }
    patch({ [field]: (await file.text()).trim() } as Partial<ServerForm>)
    setError('')
    toast(`已导入 ${file.name}`)
  }
  const validPem = (text: string, expect: string) =>
    text.includes(`-----BEGIN ${expect}-----`)
    || text.includes('-----BEGIN RSA PRIVATE KEY-----')
    || text.includes('-----BEGIN EC PRIVATE KEY-----')
  const showTls = sshCredEnabled && (form.connType === 'docker_tcp_tls'
    || (form.connType === 'ssh' && !!form.dockerHost.trim()))

  function buildInput(): ServerInput | null {
    setError('')
    const f = form
    if (!f.name.trim()) { setError('服务器名称不能为空'); return null }
    if (f.connType !== 'docker_socket' && f.connType !== 'agent' && !f.host.trim()) {
      setError('主机地址不能为空（Agent 反连型可空）'); return null
    }
    if (f.connType !== 'agent'
      && (!Number.isInteger(f.port) || f.port < 0 || f.port > 65535
        || (f.connType !== 'docker_socket' && f.port < 1))) {
      setError('端口需在 1-65535 之间'); return null
    }
    if (f.connType === 'ssh' && !f.sshUser.trim()) { setError('SSH 用户不能为空'); return null }
    const input: ServerInput = {
      name: f.name.trim(),
      host: f.host.trim() || (f.connType === 'docker_socket' ? 'localhost' : ''),
      port: f.connType === 'agent' ? 0 : f.port,
      connType: f.connType,
      sshUser: f.sshUser.trim() || undefined,
      sshPort: f.sshPort,
      authType: f.authType,
      composeDirs: f.composeDirs.trim(),
      sshHostKey: f.sshHostKey.trim(),
      dockerHost: f.dockerHost.trim(),
      dockerPort: f.dockerPort,
      enableDocker: f.connType === 'agent'
        ? !!(f.agentDockerRead || f.agentDockerWrite || f.agentTerminal)
        : f.enableDocker,
      enableMonitor: f.enableMonitor,
      agentDockerRead: f.agentDockerRead,
      agentDockerWrite: f.agentDockerWrite,
      agentTerminal: f.agentTerminal,
    }
    if (f.secret && sshCredEnabled) input.secret = f.secret
    if (!sshCredEnabled) input.authType = 'password'
    if (showTls) {
      const provided = TLS_FIELDS.filter((t) => f[t.key].trim())
      for (const t of provided) {
        if (!validPem(f[t.key].trim(), t.expect)) {
          setError(`${t.label} 不是有效的 PEM（应含 -----BEGIN ${t.expect}-----）`)
          return null
        }
      }
      if (!server?.hasTls && provided.length > 0 && provided.length < 3) {
        setError('Docker TLS 需 CA、客户端证书、私钥三件套齐全')
        return null
      }
      if (f.connType === 'docker_tcp_tls' && !server?.hasTls && provided.length === 0) {
        setError('Docker TCP 必须填写 TLS 证书（照向导生成后整段粘贴），不能只填 IP 裸连')
        return null
      }
      if (f.tlsCa.trim()) input.dockerTlsCa = f.tlsCa.trim()
      if (f.tlsCert.trim()) input.dockerTlsCert = f.tlsCert.trim()
      if (f.tlsKey.trim()) input.dockerTlsKey = f.tlsKey.trim()
    }
    if (server && f.clearSecret) input.clearSecret = true
    return input
  }
  function submit() {
    const input = buildInput()
    if (input) onSave(input)
  }

  const secretField = (rows: number) => sshCredEnabled && form.authType !== 'none' && (
    <Field label={`${form.authType === 'key' ? '私钥' : '密码'}${server?.hasSecret ? '（已保存，留空不修改）' : ''}`}>
      {form.authType === 'key' ? (
        <Textarea rows={rows} autoComplete="off" value={form.secret} className={pemClass}
          placeholder={rows > 3 ? '粘贴私钥，或点下方一键生成；加密存储、永不回显' : '粘贴私钥；加密存储、永不回显'}
          onChange={(e) => patch({ secret: e.target.value })} />
      ) : (
        <Input type="password" autoComplete="new-password" value={form.secret}
          placeholder="加密存储、永不回显"
          onChange={(e) => patch({ secret: e.target.value })} />
      )}
    </Field>
  )

  return (
    <OpsDialog title={server ? '编辑服务器' : '添加服务器'} onClose={onClose}
      footer={(
        <>
          {server && (
            <Button variant="destructive" disabled={busy} onClick={onRemove}>删除服务器</Button>
          )}
          <span className="flex-1" />
          <Button variant="outline" disabled={busy} onClick={onClose}>取消</Button>
          <Button disabled={busy} onClick={submit}>
            {busy ? '保存中…' : (!server && form.connType === 'agent' ? '保存并生成安装命令' : '保存')}
          </Button>
        </>
      )}>
      <form noValidate className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <FieldRow>
          <Field label="名称 *">
            <Input value={form.name} maxLength={128} autoFocus placeholder="如：家里服务器"
              onChange={(e) => patch({ name: e.target.value })} />
          </Field>
          <Field label={`主机${form.connType === 'docker_socket'
            ? '（本机存量可留空）'
            : form.connType === 'agent' ? ' IP / 域名（可选，端口访问用）' : ' IP / 域名 *'}`}>
            <Input value={form.host} maxLength={255}
              placeholder={form.connType === 'agent'
                ? '可留空；填 IP/域名后可点容器端口打开' : '192.168.1.10 或域名'}
              onChange={(e) => patch({ host: e.target.value })} />
          </Field>
        </FieldRow>
        <FieldRow>
          <Field label="连接方式">
            <AppSelect value={form.connType} options={connOptions} ariaLabel="连接方式"
              onChange={(v) => setConnType(v as ConnType)} />
          </Field>
          {form.connType !== 'agent' ? (
            <Field label={form.connType === 'docker_tcp_tls' ? 'Docker TLS 端口' : '端口'}>
              <Input type="number" min={0} max={65535} value={form.port}
                disabled={form.connType === 'docker_socket'}
                onChange={(e) => patch({ port: Number(e.target.value) })} />
            </Field>
          ) : (
            <Field label="入站端口">
              <p className={cn(hintLine, 'flex min-h-10 items-center')}>
                不用开：agent 主动连回 nav 的直连地址
              </p>
            </Field>
          )}
        </FieldRow>
        <p className={hintLine}>{connHint}</p>

        {form.connType === 'agent' && (
          <>
            {!server && (
              <p className={hintLine}>
                保存后弹出安装命令（含直连地址，不要改成面板域名），粘贴到被管机器执行；不懂命令就不要复制。
              </p>
            )}
            <div role="group" aria-label="Agent 能力分级"
              className="flex flex-col gap-[9px] rounded-2xl border border-border bg-surface px-[15px] py-[13px]">
              <p className="text-[13.5px] font-semibold">能力（默认只监控）</p>
              <CheckRow checked={form.enableMonitor}
                onChange={(v) => patch({ enableMonitor: v })}>
                <b>监控</b>
              </CheckRow>
              <CheckRow checked={form.agentDockerRead} className="items-start leading-relaxed"
                onChange={(v) => setCap('agentDockerRead', v)}>
                <span className="text-[13.5px] text-muted-foreground">
                  <b className="text-foreground">Docker 只读</b>：看容器/日志/Compose
                </span>
              </CheckRow>
              <CheckRow checked={form.agentDockerWrite} className="items-start leading-relaxed"
                onChange={(v) => setCap('agentDockerWrite', v)}>
                <span className="text-[13.5px] text-muted-foreground">
                  <b className="text-foreground">Docker 写</b>：启停容器、编辑/部署 Compose
                </span>
              </CheckRow>
              <CheckRow checked={form.agentTerminal} className="items-start leading-relaxed"
                onChange={(v) => setCap('agentTerminal', v)}>
                <span className="text-[13.5px] text-muted-foreground">
                  <b className="text-foreground">终端</b>：容器内 shell（最高风险）
                </span>
              </CheckRow>
            </div>
            {(server?.agentVersion || server?.agentConnectedAt) && (
              <p className={hintLine}>
                Agent 状态：{server.agentVersion ? `v${server.agentVersion}` : '版本未知'}
                {server.agentHostname && ` · ${server.agentHostname}`}
                {server.agentOs && ` · ${server.agentOs}`}
                {server.agentArch && ` · ${server.agentArch}`}
                {` · Docker ${server.agentDockerAvailable ? '可用' : '不可用（权限或未安装）'}`}
                {server.agentConnectedAt && ` · 最近连接 ${new Date(server.agentConnectedAt).toLocaleString(intlLocale(), { hour12: false })}`}
              </p>
            )}
          </>
        )}

        {form.connType === 'ssh' && (
          <>
            <FieldRow>
              <Field label="SSH 用户">
                <Input value={form.sshUser} maxLength={128} placeholder="如 alice"
                  onChange={(e) => patch({ sshUser: e.target.value })} />
              </Field>
              <Field label="认证方式">
                <AppSelect value={form.authType} options={sshCredEnabled ? AUTH_OPTIONS : AUTH_OPTIONS.filter((o) => o.value !== 'key')} ariaLabel="认证方式"
                  onChange={(v) => patch({ authType: v as AuthType })} />
              </Field>
            </FieldRow>
            {secretField(4)}
            {!sshCredEnabled && (
              <>
                <Field label="SSH 密码（每次手工输入，不保存）">
                  <Input type="password" autoComplete="off" value={form.secret}
                    placeholder="只用于本次测试连接，关闭即清除"
                    onChange={(e) => patch({ secret: e.target.value })} />
                </Field>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button type="button" variant="outline" size="sm" disabled={manualBusy || !form.secret} onClick={manualSshTest}>
                    {manualBusy && <Spinner />}手工输入密码测试连接
                  </Button>
                  <span className={hintLine}>不保存密码、不支持私钥、不自动登录</span>
                </div>
              </>
            )}
            {sshCredEnabled && form.authType === 'key' && (
              <>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button type="button" variant="outline" size="sm" disabled={keygenBusy} onClick={genKey}>
                    {keygenBusy && <Spinner />}一键生成密钥对
                  </Button>
                  <span className={hintLine}>私钥自动填入上方，授权命令自动带公钥</span>
                </div>
                {!isSecureContext && (
                  <p className={hintLine}>
                    当前是 http 地址，浏览器不允许一键生成密钥对（需要 https 或 localhost）；
                    可改用 https 地址打开本站，或手动粘贴私钥 / 改用密码。
                  </p>
                )}
                {authCommand && (
                  <Field label="授权命令（复制到目标机，用登录用户执行一次即可免密 SSH）"
                    hint="不懂这条命令在干什么，就不要复制执行；只粘贴到自己拥有、完全信任的机器上。">
                    <div className="flex flex-wrap gap-2">
                      <Input readOnly value={authCommand}
                        className="min-w-0 flex-[1_1_180px] font-mono text-[12.5px]"
                        onFocus={(e) => e.target.select()} />
                      <CopyButton variant="outline" size="sm" text={authCommand} label="复制命令"
                        okMsg="命令已复制，到目标机粘贴执行" fallbackTitle="复制 SSH 授权命令" />
                      {publicKey && (
                        <CopyButton variant="outline" size="sm" text={publicKey} label="复制公钥"
                          okMsg="公钥已复制" fallbackTitle="复制 SSH 公钥" />
                      )}
                    </div>
                  </Field>
                )}
              </>
            )}
            <Field label="SSH 主机公钥指纹（可选）">
              <Input value={form.sshHostKey} maxLength={128} placeholder="SHA256:… 填了连接时校验"
                onChange={(e) => patch({ sshHostKey: e.target.value })} />
            </Field>
            <FieldRow>
              <Field label="Docker TCP 主机（可选，混合连接）">
                <Input value={form.dockerHost} maxLength={255}
                  placeholder="填了则 Docker 走 TCP+TLS，监控/终端仍 SSH"
                  onChange={(e) => patch({ dockerHost: e.target.value })} />
              </Field>
              <Field label="Docker TCP 端口">
                <Input type="number" min={0} max={65535} value={form.dockerPort}
                  onChange={(e) => patch({ dockerPort: Number(e.target.value) })} />
              </Field>
            </FieldRow>
          </>
        )}

        {form.connType === 'docker_tcp_tls' && (
          <>
            <p className={hintLine}>
              通俗讲：给 Docker 加一把锁，只有拿着钥匙（证书）的本站能连，别人扫到端口也进不来。
              不用懂证书，照下面 4 步做就行。
            </p>
            <div className="flex flex-col gap-2.5">
              {[
                {
                  no: 1, title: '先在上面填好「主机 IP / 域名」',
                  body: <p>就是你平时访问这台服务器用的地址。脚本会按这个地址自动生成钥匙（SAN），填错了连不上。</p>,
                },
                {
                  no: 2, title: '复制一键脚本，到目标服务器上粘贴执行',
                  body: (
                    <>
                      <p>
                        普通用户即可，会自动 sudo 提权（提示输密码）。它会自动生成证书、给 Docker
                        开加密端口 2376 并重启 Docker（容器会短暂中断，挑个不忙的时候）。
                        不懂脚本在干什么就不要复制执行。
                      </p>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <CopyButton size="sm" getText={getTlsScript} label="复制一键脚本"
                          okMsg="脚本已复制，到目标服务器粘贴执行" fallbackTitle="复制 Docker TLS 一键脚本" />
                        <span className={hintLine}>
                          {form.host.trim() ? `脚本已按主机 ${form.host.trim()} 生成` : '还没填主机，先填第 1 步'}
                        </span>
                      </div>
                    </>
                  ),
                },
                {
                  no: 3, title: '把脚本最后输出的一整段，粘贴到下面',
                  body: (
                    <>
                      <p>
                        脚本跑完会打印「复制下面整段」到「复制到这里结束」之间的内容，整段复制过来即可，
                        系统自动拆分{server?.hasTls ? '（已配置过证书，不想换就留空）' : ''}。
                      </p>
                      <Textarea rows={4} spellCheck={false} value={tlsPaste} className={pemClass}
                        placeholder="把脚本输出的整段粘贴到这里…"
                        onChange={(e) => onTlsPaste(e.target.value)} />
                      {tlsParseState && (
                        <p className={cn('text-[13.5px] text-warn',
                          tlsParseState.startsWith('✓') && 'text-ok')}>
                          {tlsParseState}
                        </p>
                      )}
                    </>
                  ),
                },
                {
                  no: 4, title: '放行端口',
                  body: (
                    <p>
                      在云厂商安全组 / 防火墙放行 TCP {form.port || 2376}
                      （只放给本站所在机器的出口 IP 更安全；切勿开 2375 明文端口）。保存即可。
                    </p>
                  ),
                },
              ].map((step) => (
                <div key={step.no}
                  className="flex gap-3 rounded-2xl border border-border bg-surface px-4 py-3.5">
                  <span aria-hidden
                    className="mt-px grid size-[26px] shrink-0 place-items-center rounded-full bg-primary text-[13.5px] font-bold text-primary-foreground">
                    {step.no}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-[7px] [&_p]:text-[13.5px] [&_p]:leading-relaxed [&_p]:text-muted-foreground">
                    <b className="text-[15px]">{step.title}</b>
                    {step.body}
                  </div>
                </div>
              ))}
            </div>
            <Accordion type="single" collapsible defaultValue={form.sshUser ? 'ssh' : undefined}
              className="rounded-2xl border border-border bg-surface px-4">
              <AccordionItem value="ssh" className="border-b-0">
              <AccordionTrigger className="min-h-12">
                可选：补填 SSH（扫描未部署 Compose 栈 + 部署）
              </AccordionTrigger>
              <AccordionContent className="flex flex-col gap-3">
                <p className={hintLine}>
                  Docker TCP 只能操作容器，看不到还没部署的 Compose 文件、也不能部署。
                  补填这台机器的 SSH 后，未部署栈会自动扫出来（标注「未部署」），部署按钮也能用。
                  不填不影响容器管理。
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label="SSH 用户（可选）">
                    <Input value={form.sshUser} maxLength={128} placeholder="如 alice / root"
                      onChange={(e) => patch({ sshUser: e.target.value })} />
                  </Field>
                  <Field label="SSH 端口">
                    <Input type="number" min={1} max={65535} value={form.sshPort}
                      onChange={(e) => patch({ sshPort: Number(e.target.value) })} />
                  </Field>
                  <Field label="认证方式">
                    <AppSelect value={form.authType} options={sshCredEnabled ? AUTH_OPTIONS : AUTH_OPTIONS.filter((o) => o.value !== 'key')} ariaLabel="认证方式"
                      onChange={(v) => patch({ authType: v as AuthType })} />
                  </Field>
                </div>
                {secretField(3)}
              </AccordionContent>
              </AccordionItem>
            </Accordion>
          </>
        )}

        {showTls && (
          <Accordion type="single" collapsible className="rounded-2xl border border-border bg-surface px-4">
            <AccordionItem value="tls" className="border-b-0">
            <AccordionTrigger className="min-h-12">
              高级：分别粘贴三份证书（一般用不到）{server?.hasTls ? ' · 已保存，留空不修改' : ''}
            </AccordionTrigger>
            <AccordionContent className="flex flex-col gap-3">
              {TLS_FIELDS.map((t) => (
                <Field key={t.key} label={t.label}>
                  <Textarea rows={3} autoComplete="off" spellCheck={false}
                    value={form[t.key]} className={pemClass}
                    placeholder={server?.hasTls ? '已保存，留空不修改' : t.placeholder}
                    onChange={(e) => patch({ [t.key]: e.target.value } as Partial<ServerForm>)} />
                  <Label className="font-normal inline-flex min-h-[38px] cursor-pointer items-center self-start rounded-md border border-border bg-surface px-3 text-[12.5px] font-semibold shadow-[var(--inner-hl)] transition-colors hover:border-border-strong hover:bg-surface-2">
                    从文件导入
                    <input type="file" accept=".pem,.crt,.cer,.key,.txt" hidden
                      onChange={(e) => {
                        void importPem(t.key, e.target.files?.[0])
                        e.target.value = ''
                      }} />
                  </Label>
                </Field>
              ))}
            </AccordionContent>
            </AccordionItem>
          </Accordion>
        )}

        <Field label="Compose 扫描目录（可选）" hint="默认自动扫描，这里填追加目录（逗号分隔）">
          <Input value={form.composeDirs} maxLength={2048}
            placeholder="追加目录，如 /data/compose,/srv/apps"
            onChange={(e) => patch({ composeDirs: e.target.value })} />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {/* Agent 型 Docker 是否显示由上方能力开关决定，不再放重复的「管理 Docker」
              （两套开关打架正是只勾监控却进 Docker 页的原因） */}
          {form.connType !== 'agent' && (
            <CheckRow checked={form.enableDocker} onChange={setEnableDocker}>管理 Docker</CheckRow>
          )}
          {form.connType !== 'agent' && (
            <CheckRow checked={form.enableMonitor}
              title={form.connType === 'docker_tcp_tls' ? 'TCP+TLS 靠 agent 上报监控（个人中心一键安装）' : undefined}
              onChange={(v) => patch({ enableMonitor: v })}>
              监控这台机器
              {form.connType === 'docker_tcp_tls' && (
                <span className="text-[12.5px] text-faint">（TCP+TLS 用 agent 上报）</span>
              )}
            </CheckRow>
          )}
        </div>
        {server && (server.hasSecret || server.hasTls) && (
          <CheckRow checked={form.clearSecret} onChange={(v) => patch({ clearSecret: v })}>
            清除已保存凭据（SSH 凭据与 TLS 证书）
          </CheckRow>
        )}

        {error && <Alert variant="destructive" className="border-bad/45 bg-bad/[0.08] px-3.5 py-2.5"><AlertDescription className="text-[13.5px]">{error}</AlertDescription></Alert>}
      </form>
    </OpsDialog>
  )
}
