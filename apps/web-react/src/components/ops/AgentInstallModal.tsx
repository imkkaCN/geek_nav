'use client'
// base: shadcn/ui + animate-ui motion（Dialog/Button/Tabs 原语）
import { useMemo, useState } from 'react'
import { Textarea } from '@/components/ui/textarea'
import {
  buildReverseAgentContainerCommand, buildReverseAgentContainerUninstallCommand,
  buildReverseAgentInstallCommand, buildReverseAgentUninstallCommand,
} from '@/utils/agent'
import { CopyButton } from '@/components/common/CopyButton'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { OpsDialog } from './shared'

/**
 * Agent 一键安装命令（对齐 Vue AgentInstallModal）：宿主安装 / 容器方式二选一，
 * 命令含直连地址与 token，只粘贴到自己的机器。服务端未配置直连地址时明确提示。
 */
export default function AgentInstallModal({ serverName, token, agentPublicUrl, agentLanUrl, agentInstallBaseUrl, onClose }: {
  serverName: string
  token: string
  agentPublicUrl?: string | null
  agentLanUrl?: string | null
  agentInstallBaseUrl?: string | null
  onClose: () => void
}) {
  const [mode, setMode] = useState<'host' | 'container'>('host')
  // 默认公网（外网机器可装）；内网仅管理员可选，普通用户只有公网，命令不含内网 IP。
  const [net, setNet] = useState<'lan' | 'public'>('public')
  const agentUrl = net === 'lan' && agentLanUrl ? agentLanUrl : agentPublicUrl
  const installBase = agentUrl ? agentUrl.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:') : agentInstallBaseUrl
  const configured = !!(agentUrl && installBase)
  const command = useMemo(() => {
    if (!configured) return ''
    const opts = { agentPublicUrl: agentUrl!, installBaseUrl: installBase!, token }
    return mode === 'host'
      ? buildReverseAgentInstallCommand(opts)
      : buildReverseAgentContainerCommand(opts)
  }, [configured, agentUrl, installBase, token, mode])

  return (
    <OpsDialog title={`Agent 一键安装 · ${serverName}`} onClose={onClose}
      footer={(
        <>
          <span className="flex-1" />
          <Button variant="outline" onClick={onClose}>关闭</Button>
          {configured && (
            <CopyButton text={command} label="复制命令" copiedLabel="已复制 ✓" fallbackTitle="手动复制安装命令" />
          )}
        </>
      )}>
      <p className="mb-3 text-[13.5px] text-muted-foreground">
        复制到被管机器执行（只粘贴到自己的机器，不懂别复制）。没装 python3 时执行中会让你选：装 python3 或静态二进制（不用 python）；没 curl/wget 也会让你选：装 curl 或装 wget；没 crontab 也会让你选：装 cron 或登录自启。复制按钮没反应就点下面文本框全选手动复制。
      </p>
      {!configured ? (
        <Alert className="rounded-xl border-warn/55 bg-warn/[0.08] px-3.5 py-3">
          <AlertDescription className="text-[13.5px] text-foreground">
            服务端未配置 Agent 直连地址（AGENT_PUBLIC_URL），配置并重启后重试。
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <Tabs value={mode} onValueChange={(v) => setMode(v as 'host' | 'container')}
            className="mb-3">
            <TabsList aria-label="安装方式" className="rounded-full">
              <TabsTrigger value="host" className="rounded-full px-4">宿主安装</TabsTrigger>
              <TabsTrigger value="container" className="rounded-full px-4">容器</TabsTrigger>
            </TabsList>
          </Tabs>
          {agentLanUrl && (
            <Tabs value={net} onValueChange={(v) => setNet(v as 'lan' | 'public')} className="mb-3">
              <TabsList aria-label="连接地址" className="rounded-full">
                <TabsTrigger value="public" className="rounded-full px-4">公网</TabsTrigger>
                <TabsTrigger value="lan" className="rounded-full px-4">内网</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          {/* 手动复制区常驻：只读文本框，点一下全选，Ctrl+C/⌘C 或长按复制 */}
          <Textarea readOnly spellCheck={false} aria-label="安装命令（点一下全选，手动复制）"
            value={command} rows={12}
            onFocus={(e) => { e.currentTarget.select(); e.currentTarget.setSelectionRange(0, command.length) }}
            onClick={(e) => { e.currentTarget.select(); e.currentTarget.setSelectionRange(0, command.length) }}
            className="max-h-80 w-full resize-none overflow-auto rounded-xl border border-border bg-surface px-3.5 py-[13px] font-mono text-[12.5px] leading-relaxed whitespace-pre [scrollbar-width:thin]" />
          <p className="mt-1.5 text-[12.5px] text-faint">手动复制：点文本框全选后按 Ctrl+C / ⌘C，手机长按选「复制」。</p>
        </>
      )}
    </OpsDialog>
  )
}

/**
 * Agent 卸载命令（个人中心）：宿主 / 容器二选一，复制到被管机器执行。
 * 只清理被管机器上的 agent；导航里的服务器记录需另行删除，
 * 想让旧 token 立即失效可在个人中心轮换 token 或删除服务器。
 */
export function AgentUninstallModal({ serverName, onClose }: {
  serverName: string
  onClose: () => void
}) {
  const [mode, setMode] = useState<'host' | 'container'>('host')
  const command = mode === 'host'
    ? buildReverseAgentUninstallCommand()
    : buildReverseAgentContainerUninstallCommand()
  return (
    <OpsDialog title={`Agent 卸载 · ${serverName}`} onClose={onClose}
      footer={(
        <>
          <span className="flex-1" />
          <Button variant="outline" onClick={onClose}>关闭</Button>
          <CopyButton text={command} label="复制卸载命令" copiedLabel="已复制 ✓" fallbackTitle="手动复制卸载命令" />
        </>
      )}>
      <p className="mb-3 text-[13.5px] text-muted-foreground">
        复制到被管机器执行，停服务并删除 agent 与配置（含 token）。这只清理那台机器；导航里的服务器记录还在，不用了请在个人中心删除服务器（旧 token 随之失效）。
      </p>
      <Tabs value={mode} onValueChange={(v) => setMode(v as 'host' | 'container')}
        className="mb-3">
        <TabsList aria-label="卸载方式" className="rounded-full">
          <TabsTrigger value="host" className="rounded-full px-4">宿主安装版</TabsTrigger>
          <TabsTrigger value="container" className="rounded-full px-4">容器版</TabsTrigger>
        </TabsList>
      </Tabs>
      <Textarea readOnly spellCheck={false} aria-label="卸载命令（点一下全选，手动复制）"
        value={command} rows={8}
        onFocus={(e) => { e.currentTarget.select(); e.currentTarget.setSelectionRange(0, command.length) }}
        onClick={(e) => { e.currentTarget.select(); e.currentTarget.setSelectionRange(0, command.length) }}
        className="max-h-80 w-full resize-none overflow-auto rounded-xl border border-border bg-surface px-3.5 py-[13px] font-mono text-[12.5px] leading-relaxed whitespace-pre [scrollbar-width:thin]" />
      <p className="mt-1.5 text-[12.5px] text-faint">手动复制：点文本框全选后按 Ctrl+C / ⌘C，手机长按选「复制」。</p>
    </OpsDialog>
  )
}
