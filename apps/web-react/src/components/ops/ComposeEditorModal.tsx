'use client'
// base: shadcn/ui + animate-ui motion（Dialog/Select/Input/Textarea/Checkbox/Button/Tabs 原语）
import { useEffect, useMemo, useState } from 'react'
import {
  opsApi, opsFriendlyError, type ComposeSaveResult, type ComposeStackRow,
} from '@/api/ops'
import { ApiError } from '@/api/client'
import type { ServerDto } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { OpsDialog, Spinner } from './shared'
import { toast } from '@/components/common/toast'
import { errMsg } from '@/utils/permissions'

/**
 * Compose 编辑/新建弹框（对齐 Vue 版）：
 * - 编辑：读取栈 workingDir 内 compose + .env，校验（基础+docker compose config）、
 *   保存（服务端保存前备份 .bak.时间戳）、保存并部署（二次确认）。
 * - 新建：选服务器+父目录（扫描目录/手填）+栈名+模板，校验后创建，可选立即部署。
 * 两者都需 SSH 或 Agent Docker 写能力，服务端写开关+confirm+审计兜底。
 */
const TEMPLATES: Record<string, (name: string) => { compose: string; env: string }> = {
  blank: (n) => ({
    compose: `name: ${n || 'my-stack'}\nservices:\n  app:\n    image: # TODO 填镜像，如 nginx:1.27-alpine\n    restart: unless-stopped\n`,
    env: 'TZ=Asia/Shanghai\n',
  }),
  nginx: (n) => ({
    compose: `name: ${n || 'my-stack'}\nservices:\n  web:\n    image: nginx:1.27-alpine\n    container_name: ${n || 'my-stack'}-web\n    restart: unless-stopped\n    ports:\n      - "\${WEB_PORT:-8080}:80"\n    environment:\n      - TZ=\${TZ:-Asia/Shanghai}\n`,
    env: 'TZ=Asia/Shanghai\nWEB_PORT=8080\n',
  }),
  redis: (n) => ({
    compose: `name: ${n || 'my-stack'}\nservices:\n  redis:\n    image: redis:7-alpine\n    container_name: ${n || 'my-stack'}-redis\n    restart: unless-stopped\n    ports:\n      - "127.0.0.1:\${REDIS_PORT:-6379}:6379"\n    volumes:\n      - ./data:/data\n    environment:\n      - TZ=\${TZ:-Asia/Shanghai}\n`,
    env: 'TZ=Asia/Shanghai\nREDIS_PORT=6379\n',
  }),
  alpine: (n) => ({
    compose: `name: ${n || 'my-stack'}\nservices:\n  app:\n    image: alpine:3.20\n    container_name: ${n || 'my-stack'}-app\n    restart: unless-stopped\n    command: ["sh", "-c", "while true; do sleep 3600; done"]\n    environment:\n      - TZ=\${TZ:-Asia/Shanghai}\n`,
    env: 'TZ=Asia/Shanghai\n',
  }),
}
const TEMPLATE_OPTIONS = [
  { value: 'nginx', label: 'Nginx 静态站（常用）' },
  { value: 'redis', label: 'Redis（常用）' },
  { value: 'alpine', label: 'Alpine 常驻占位' },
  { value: 'blank', label: '空白（自己填镜像）' },
]
const canComposeServer = (s: ServerDto) =>
  s.connType === 'ssh' || (s.connType === 'agent' && s.agentDockerWrite)
  || (!!s.sshUser && (!!s.hasSecret || s.authType === 'none'))

export default function ComposeEditorModal({ mode, serverId, servers, stack, scanDirs, onClose, onDone }: {
  mode: 'edit' | 'create'; serverId: number; servers: ServerDto[]
  stack?: ComposeStackRow | null; scanDirs?: string[]
  onClose: () => void; onDone: (res: ComposeSaveResult, serverId: number) => void
}) {
  const [loading, setLoading] = useState(mode === 'edit')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [validatedOk, setValidatedOk] = useState(false)
  const [fileTab, setFileTab] = useState<'compose' | 'env'>('compose')
  const [composeContent, setComposeContent] = useState('')
  const [envContent, setEnvContent] = useState('')
  const [composePath, setComposePath] = useState('')
  const [envExists, setEnvExists] = useState(true)

  const [createServerId, setCreateServerId] = useState(serverId)
  const [parentChoice, setParentChoice] = useState(scanDirs?.[0] ?? '/opt/stacks')
  const [parentCustom, setParentCustom] = useState('')
  const [stackName, setStackName] = useState('')
  const [template, setTemplate] = useState('nginx')
  const [deployAfter, setDeployAfter] = useState(false)
  const [confirmDeploy, setConfirmDeploy] = useState(false)

  const parentOptions = useMemo(() => [
    ...(scanDirs ?? ['/opt/stacks']).map((d) => ({ value: d, label: d })),
    { value: '__custom__', label: '手填其它目录…' },
  ], [scanDirs])
  const parentDir = parentChoice === '__custom__' ? parentCustom.trim() : parentChoice
  const title = mode === 'edit' ? `编辑 Compose · ${stack?.name ?? ''}` : '新建 Compose 栈'
  const activeServerId = mode === 'edit' ? serverId : createServerId

  function applyTemplate(tpl = template, name = stackName) {
    const t = TEMPLATES[tpl](name.trim())
    setComposeContent(t.compose)
    setEnvContent(t.env)
    setValidatedOk(false); setErrors([])
  }

  useEffect(() => {
    if (mode === 'create') { applyTemplate(); return }
    let alive = true
    opsApi.composeFiles(stack!.id!, serverId)
      .then((res) => {
        if (!alive) return
        setComposeContent(res.composeContent)
        setEnvContent(res.envContent)
        setComposePath(res.composePath)
        setEnvExists(res.envExists)
      })
      .catch((e) => {
        if (alive) setError(opsFriendlyError(e instanceof ApiError ? e.code : undefined, errMsg(e, '读取 Compose 文件失败')))
      })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  async function validate(): Promise<boolean> {
    setBusy('validate'); setErrors([]); setValidatedOk(false)
    try {
      const res = await opsApi.composeValidate(activeServerId, composeContent, envContent)
      if (res.ok) { setValidatedOk(true); toast('校验通过（docker compose config）') }
      else setErrors(res.errors)
      return res.ok
    } catch (e) {
      setErrors([opsFriendlyError(e instanceof ApiError ? e.code : undefined, errMsg(e, '校验失败'))])
      return false
    } finally { setBusy('') }
  }

  async function save(deploy: boolean) {
    if (deploy && !confirmDeploy) { setConfirmDeploy(true); return }
    setBusy(deploy ? 'save-deploy' : 'save'); setErrors([])
    try {
      const res = await opsApi.composeSave(stack!.id!, serverId, composeContent, envContent, deploy)
      if (res.deployOk === false) toast(res.message || '已保存，部署失败', 'error')
      else toast(deploy ? `已保存并部署「${res.name}」` : `已保存「${res.name}」${res.backups?.length ? '（原文件已备份）' : ''}`)
      onDone(res, serverId)
      onClose()
    } catch (e) {
      setErrors(opsFriendlyError(e instanceof ApiError ? e.code : undefined, errMsg(e, '保存失败')).split('\n'))
    } finally { setBusy(''); setConfirmDeploy(false) }
  }

  async function create() {
    if (!stackName.trim()) { setErrors(['请填栈名（小写字母、数字、-、_，会用作目录名）']); return }
    if (!parentDir) { setErrors(['请填父目录（如 /opt/stacks）']); return }
    setBusy('create'); setErrors([])
    try {
      const res = await opsApi.composeCreate({
        serverId: createServerId, parentDir, name: stackName.trim(),
        template, composeContent, envContent, deploy: deployAfter,
      })
      if (res.deployOk === false) toast(res.message || '已创建，部署失败', 'error')
      else toast(deployAfter ? `已新建并部署「${res.name}」` : `已新建栈「${res.name}」（${res.workingDir}）`)
      onDone(res, createServerId)
      onClose()
    } catch (e) {
      setErrors(opsFriendlyError(e instanceof ApiError ? e.code : undefined, errMsg(e, '新建失败')).split('\n'))
    } finally { setBusy('') }
  }

  const fld = 'flex min-w-0 flex-col gap-1.5 text-[13.5px] text-muted-foreground'
  const editorCls = 'min-h-36 w-full min-w-0 resize-y overflow-x-hidden font-mono text-[12.5px] leading-[1.5] whitespace-pre-wrap [overflow-wrap:anywhere] [tab-size:2] sm:min-h-52 sm:text-[13.5px]'

  return (
    <OpsDialog title={title} onClose={onClose} className="gap-3 p-3.5 sm:p-5"
      footer={<div className="flex w-full min-w-0 gap-2">
        <Button variant="outline" className="min-w-0 flex-[0.75] px-2" disabled={!!busy} onClick={onClose}>取消</Button>
        {!loading && !error && <>
          <Button variant="outline" className="min-w-0 flex-[0.75] px-2" disabled={!!busy} onClick={() => void validate()}>
            {busy === 'validate' && <Spinner />}校验
          </Button>
          {mode === 'edit' ? <>
            <Button variant="outline" className="min-w-0 flex-[0.75] px-2" disabled={!!busy} onClick={() => void save(false)}>
              {busy === 'save' && <Spinner />}保存
            </Button>
            <Button className="min-w-0 flex-[1.5] px-3" disabled={!!busy} onClick={() => void save(true)}>
              {busy === 'save-deploy' && <Spinner />}
              {confirmDeploy ? '确认保存并部署？' : '保存并部署'}
            </Button>
          </> : (
            <Button className="min-w-0 flex-[1.5] px-3" disabled={!!busy} onClick={() => void create()}>
              {busy === 'create' && <Spinner />}
              {deployAfter ? '新建并部署' : '新建栈'}
            </Button>
          )}
        </>}
      </div>}>
      <div>
        {loading
          ? <p className="text-[13.5px] text-muted-foreground">正在读取 Compose 文件…</p>
          : error
            ? <Alert variant="destructive" className="rounded-xl border-bad/45 bg-bad/[0.08] px-3.5 py-2.5"><AlertDescription className="text-[13.5px]">{error}</AlertDescription></Alert>
            : <>
              {mode === 'create' ? <>
                <div className="mb-2 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div className={fld}>
                    <Label>服务器（需 SSH 或 Agent 写能力）</Label>
                    <Select value={String(createServerId)} onValueChange={(v) => setCreateServerId(Number(v))}>
                      <SelectTrigger aria-label="选择服务器" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {servers.map((s) => (
                          <SelectItem key={s.id} value={String(s.id)} disabled={!canComposeServer(s)}>
                            {s.name}（{s.host || 'agent 反连'}）· {
                              s.connType === 'agent'
                                ? (s.agentDockerWrite ? 'Agent 写已开' : '需开 Docker 写能力')
                                : canComposeServer(s) ? '有 SSH' : '无 SSH'}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className={fld}>
                    <Label>父目录</Label>
                    <Select value={parentChoice} onValueChange={setParentChoice}>
                      <SelectTrigger aria-label="父目录" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {parentOptions.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  {parentChoice === '__custom__' && (
                    <div className={fld}>
                      <Label>手填父目录（须已存在）</Label>
                      <Input value={parentCustom} onChange={(e) => setParentCustom(e.target.value)}
                        placeholder="/opt/stacks" autoComplete="off" spellCheck={false} />
                    </div>
                  )}
                  <div className={fld}>
                    <Label>栈名（目录名/项目名）</Label>
                    <Input value={stackName} placeholder="如 my-blog" autoComplete="off" spellCheck={false}
                      onChange={(e) => setStackName(e.target.value)}
                      onBlur={() => applyTemplate(template, stackName)} />
                  </div>
                  <div className={fld}>
                    <Label>模板</Label>
                    <Select value={template} onValueChange={(v) => { setTemplate(v); applyTemplate(v) }}>
                      <SelectTrigger aria-label="模板" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {TEMPLATE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <p className="my-2 text-[12.5px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                  将在 <code>{parentDir || '父目录'}/{stackName.trim() || '栈名'}</code> 创建 compose.yml 与 .env；
                  目录已存在且非空时会拒绝，防止覆盖已有栈。
                </p>
              </> : (
                <p className="my-2 text-[12.5px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                  工作目录 <code>{stack?.workingDir}</code>；保存前自动备份原文件（.bak.时间戳），保存并部署会执行 docker compose up -d。
                </p>
              )}

              <div className="mb-2 flex min-w-0 flex-wrap items-center gap-2">
                <Tabs value={fileTab} onValueChange={(v) => setFileTab(v as 'compose' | 'env')} className="min-w-0 max-w-full">
                  <TabsList aria-label="文件" className="max-w-full group-data-[orientation=horizontal]/tabs:h-9">
                    <TabsTrigger value="compose" className="flex-none px-2.5 text-[12.5px]">
                      {mode === 'edit' ? (composePath.split('/').pop() || 'compose.yml') : 'compose.yml'}
                    </TabsTrigger>
                    <TabsTrigger value="env" className="flex-none px-2.5 text-[12.5px]">
                      .env{mode === 'edit' && !envExists && <span className="text-faint">（新建）</span>}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
                <span className="flex-1" />
                {validatedOk && <span className="text-[13.5px] font-semibold text-ok">✓ 校验通过</span>}
              </div>
              {fileTab === 'compose'
                ? <Textarea value={composeContent} rows={10} spellCheck={false} autoComplete="off"
                    aria-label="Compose 内容" className={editorCls}
                    onChange={(e) => { setComposeContent(e.target.value); setValidatedOk(false) }} />
                : <Textarea value={envContent} rows={10} spellCheck={false} autoComplete="off"
                    aria-label=".env 内容" placeholder="KEY=VALUE，每行一个" className={editorCls}
                    onChange={(e) => { setEnvContent(e.target.value); setValidatedOk(false) }} />}
              <p className="my-2 text-[12.5px] leading-relaxed text-muted-foreground">
                缩进用空格不要用 Tab；.env 每行 KEY=VALUE。校验会真跑 docker compose config，不通过不会保存。
              </p>
              {errors.length > 0 && (
                <Alert variant="destructive" className="mt-2.5 rounded-xl border-bad/45 bg-bad/[0.08] px-3.5 py-2.5">
                  <AlertDescription className="w-full justify-items-stretch text-[13.5px]">
                    <strong>校验/保存未通过：</strong>
                    <pre className="mt-1.5 font-mono text-[12.5px] leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {errors.join('\n')}
                    </pre>
                  </AlertDescription>
                </Alert>
              )}
              {mode === 'create' && (
                <Label className="font-normal mt-3 flex cursor-pointer items-center gap-2.5 text-[13.5px]">
                  <Checkbox checked={deployAfter} aria-label="创建后立即部署"
                    onCheckedChange={(v) => setDeployAfter(v === true)} />
                  创建后立即部署（docker compose up -d）
                </Label>
              )}
            </>}
      </div>
    </OpsDialog>
  )
}
