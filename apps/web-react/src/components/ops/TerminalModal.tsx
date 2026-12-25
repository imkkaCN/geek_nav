'use client'
// base: shadcn/ui + animate-ui motion（Dialog/Button/Badge 原语；xterm 终端本体动态加载）
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Terminal } from '@xterm/xterm'
import type { FitAddon } from '@xterm/addon-fit'
import { opsApi, opsFriendlyError } from '@/api/ops'
import { API_BASE } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { useSettingsStore } from '@/stores/settings'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { NoticeBanner, OpsDialog, OpsEnableHint, Spinner } from './shared'
import { toast } from '@/components/common/toast'
import { errMsg } from '@/utils/permissions'
import { cn } from '@/lib/utils'

/**
 * 容器终端弹框（像日志一样点开）：打开即自动探测 shell 并连接，
 * 不用选 shell、没有终端菜单页。无 shell（scratch 镜像）友好提示。
 * 门控：功能开关 terminal + nav 服务端 OPS_TERMINAL_ENABLED + 写操作开启。（对齐 Vue 版）
 * xterm 动态 import，独立 chunk 不进首屏。
 */
type ConnState = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error'
const STATE_TEXT: Record<ConnState, string> = {
  idle: '未连接', connecting: '连接中…', connected: '已连接',
  disconnected: '已断开', error: '连接失败',
}

export default function TerminalModal({ serverId, containerId, containerName, onClose }: {
  serverId: number; containerId: string; containerName: string; onClose: () => void
}) {
  const isLoggedIn = useAuthStore((s) => !!s.user)
  const terminalFeature = useSettingsStore((s) => s.features.terminal)
  const toggleFeature = useSettingsStore((s) => s.toggleFeature)
  const [gateError, setGateError] = useState('')
  const [gateCode, setGateCode] = useState('')
  const [shell, setShell] = useState('')
  const [state, setState] = useState<ConnState>('idle')
  const stateRef = useRef(state)
  stateRef.current = state

  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const intentionalClose = useRef(false)

  const ensureTerm = useCallback(async () => {
    if (termRef.current || !hostRef.current) return
    const [{ Terminal }, { FitAddon }] = await Promise.all([
      import('@xterm/xterm'), import('@xterm/addon-fit'),
      import('@xterm/xterm/css/xterm.css'),
    ])
    if (!hostRef.current || termRef.current) return
    const light = document.documentElement.dataset.theme === 'light'
    const term = new Terminal({
      cursorBlink: true, fontSize: 13.5, lineHeight: 1.35,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      theme: {
        background: light ? '#17171c' : '#0a0b0e', foreground: '#e8e8ee', cursor: '#a78bfa',
        selectionBackground: 'rgba(163,163,163,.45)',
        black: '#484f58', red: '#ff7b72', green: '#3fb950', yellow: '#d29922',
        blue: '#58a6ff', magenta: '#bc8cff', cyan: '#39c5cf', white: '#b1bac4',
        brightBlack: '#6e7681', brightRed: '#ffa198', brightGreen: '#56d364', brightYellow: '#e3b341',
        brightBlue: '#79c0ff', brightMagenta: '#d2a8ff', brightCyan: '#56d4dd', brightWhite: '#f0f6fc',
      },
      scrollback: 5000, convertEol: false,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(hostRef.current)
    fit.fit()
    term.onData((data) => {
      if (wsRef.current?.readyState === WebSocket.OPEN)
        wsRef.current.send(JSON.stringify({ type: 'input', data }))
    })
    termRef.current = term
    fitRef.current = fit
  }, [])

  useEffect(() => {
    if (!hostRef.current) return
    const obs = new ResizeObserver(() => {
      if (!fitRef.current || !termRef.current) return
      fitRef.current.fit()
      if (wsRef.current?.readyState === WebSocket.OPEN)
        wsRef.current.send(JSON.stringify({ type: 'resize', cols: termRef.current.cols, rows: termRef.current.rows }))
    })
    obs.observe(hostRef.current)
    return () => obs.disconnect()
  }, [])

  const wsUrl = useCallback(() => {
    const path = `/terminal/ws?serverId=${serverId}&containerId=${encodeURIComponent(containerId)}`
    if (/^https?:\/\//.test(API_BASE)) return API_BASE.replace(/^http/, 'ws') + path
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${proto}//${window.location.host}${API_BASE}${path}`
  }, [serverId, containerId])

  const connect = useCallback(async () => {
    if (stateRef.current === 'connecting' || stateRef.current === 'connected') return
    setGateError(''); setGateCode('')
    setState('connecting')
    let foundShell = ''
    try {
      // 连接前查门控+探测 shell：无 shell/禁用时友好提示，不盲连 WS
      const info = await opsApi.terminalSession(serverId, containerId)
      if (!info.enabled) {
        setState('idle')
        setGateCode(info.code ?? '')
        setGateError(opsFriendlyError(info.code, info.message || '终端当前不可用'))
        return
      }
      foundShell = info.shell ?? ''
      setShell(foundShell)
    } catch (e) {
      setState('error')
      setGateError(errMsg(e, '终端会话检查失败'))
      return
    }
    await ensureTerm()
    fitRef.current?.fit()
    intentionalClose.current = false
    termRef.current?.writeln(`\x1b[90m[连接 ${containerName}${foundShell ? ` / ${foundShell}` : ''} …]\x1b[0m`)
    const ws = new WebSocket(wsUrl())
    wsRef.current = ws
    ws.onopen = () => {
      setState('connected')
      if (termRef.current) ws.send(JSON.stringify({ type: 'resize', cols: termRef.current.cols, rows: termRef.current.rows }))
      termRef.current?.focus()
    }
    ws.onmessage = (ev) => {
      const text = String(ev.data)
      if (text.startsWith('{"type":"exit"')) {
        try {
          const msg = JSON.parse(text) as { code?: number | null; codeName?: string }
          if (msg.codeName === 'NO_SHELL') {
            setGateCode('NO_SHELL')
            setGateError('该容器无 shell（镜像里没有 sh/bash/ash/zsh，如 scratch 精简镜像），无法打开终端。可改看「日志」。')
            setState('idle')
          } else {
            termRef.current?.writeln(`\r\n\x1b[90m[进程已退出${msg.code != null ? `，exit=${msg.code}` : ''}]\x1b[0m`)
          }
          return
        } catch { /* 非 JSON 按普通输出 */ }
      }
      termRef.current?.write(text)
    }
    ws.onerror = () => {
      if (stateRef.current === 'connecting') {
        setState('error')
        setGateError('终端连接失败：可能被服务端门控拒绝或容器未运行，请确认开关与容器状态后重试。')
      }
    }
    ws.onclose = () => {
      const was = stateRef.current
      wsRef.current = null
      if (was === 'connected') {
        setState('disconnected')
        termRef.current?.writeln(`\r\n\x1b[90m[${intentionalClose.current ? '已断开' : '连接已关闭'}，可点「重新连接」]\x1b[0m`)
      } else if (was === 'connecting' && stateRef.current !== 'error') setState('disconnected')
    }
  }, [serverId, containerId, containerName, ensureTerm, wsUrl])

  const disconnect = useCallback(() => {
    intentionalClose.current = true
    wsRef.current?.close()
    wsRef.current = null
    if (stateRef.current === 'connected' || stateRef.current === 'connecting') setState('disconnected')
  }, [])

  useEffect(() => {
    void ensureTerm().then(() => connect())
    return () => {
      disconnect()
      termRef.current?.dispose()
      termRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function enableFeature() {
    try {
      await toggleFeature('terminal', isLoggedIn)
      toast('终端功能开关已打开')
      void connect()
    } catch (e) { toast(errMsg(e, '开关保存失败'), 'error') }
  }

  return (
    <OpsDialog noAnim className="overflow-hidden no-dialog-anim" title={`终端 · ${containerName}`} onClose={onClose}
      footer={<>
        <span className="mr-auto min-w-0 flex-1 text-[12.5px] [overflow-wrap:anywhere] text-muted-foreground">
          终端等同在容器内执行命令，请谨慎操作；会话有审计（不记录输入）
        </span>
        <Button variant="outline" onClick={onClose}>关闭</Button>
      </>}>
      <div>
        {!terminalFeature ? (
          <NoticeBanner title="终端功能开关未打开。">
            <span>这是你的个人功能开关（默认关），打开后还需 nav 服务端开启终端与写操作才能连接。</span>
            <Button size="sm" className="mt-2 w-fit" onClick={enableFeature}>打开终端开关</Button>
          </NoticeBanner>
        ) : gateError && (
          <NoticeBanner title="终端当前不可用。">
            <span>{gateError}{gateCode && <span className="text-faint">（{gateCode}）</span>}</span>
            {(gateCode === 'TERMINAL_DISABLED' || gateCode === 'OPS_WRITE_DISABLED') && <>
              <p>这里的「服务端」指 GeekNav 自身（部署 GeekNav 的机器），不是目标服务器。</p>
              <OpsEnableHint />
            </>}
          </NoticeBanner>
        )}
        <div className="mt-3 mb-2.5 flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={cn(
            state === 'connected' && 'border-ok/45 bg-ok/10 text-ok',
            (state === 'error' || state === 'disconnected') && 'border-bad/45 bg-bad/10 text-bad',
            state === 'connecting' && 'border-warn/45 bg-warn/10 text-warn')}>
            <span aria-hidden className={cn('size-[7px] rounded-full',
              state === 'connected' ? 'bg-ok' : state === 'connecting' ? 'bg-warn'
                : state === 'idle' ? 'bg-[var(--unknown)]' : 'bg-bad')} />
            {STATE_TEXT[state]}
          </Badge>
          {shell && <Badge variant="outline" className="max-w-full truncate">shell: {shell}（自动探测）</Badge>}
          <span className="flex-1" />
          {state !== 'connected'
            ? (
              <Button size="sm" disabled={state === 'connecting'} onClick={() => void connect()}>
                {state === 'connecting' && <Spinner />}
                {state === 'connecting' ? '连接中…' : state === 'disconnected' || state === 'error' ? '重新连接' : '连接'}
              </Button>
            )
            : <Button size="sm" variant="destructive" onClick={disconnect}>断开</Button>}
        </div>
        <div className="w-full min-w-0 overflow-hidden rounded-[14px] border border-border bg-[#0a0b0e] p-2 [[data-theme=light]_&]:bg-[#17171c]">
          <div ref={hostRef} aria-label="终端" className="h-[46dvh] min-h-[260px] w-full min-w-0 overflow-hidden" />
        </div>
      </div>
    </OpsDialog>
  )
}
