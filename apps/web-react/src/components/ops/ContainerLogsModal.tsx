'use client'
// base: shadcn/ui + animate-ui motion（Dialog/Select/Button 原语）
import { useCallback, useEffect, useRef, useState } from 'react'
import { opsApi } from '@/api/ops'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { OpsDialog, Spinner } from './shared'
import { errMsg } from '@/utils/permissions'
import { cn } from '@/lib/utils'

/**
 * 容器日志：tail 快照 + 跟随模式轮询（2s）实现流式感；
 * 后端只有 tail 接口（无 follow 流），轮询替换并自动滚到底。（对齐 Vue 版）
 */
export default function ContainerLogsModal({ serverId, containerId, containerName, onClose }: {
  serverId: number; containerId: string; containerName: string; onClose: () => void
}) {
  const [lines, setLines] = useState<string[]>([])
  const [tail, setTail] = useState(200)
  const [follow, setFollow] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const boxRef = useRef<HTMLPreElement>(null)
  const tailRef = useRef(tail)
  tailRef.current = tail

  const load = useCallback(async (scroll = true) => {
    try {
      const res = await opsApi.containerLogs(containerId, serverId, tailRef.current)
      setLines(res.lines)
      setError('')
      if (scroll) requestAnimationFrame(() => {
        if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight
      })
    } catch (e) { setError(errMsg(e, '日志加载失败')) } finally { setLoading(false) }
  }, [containerId, serverId])

  useEffect(() => { void load() }, [load])
  // 最新日志在底部：内容变化后滚到底（rAF 在弹窗动画期可能量错高度）
  useEffect(() => {
    const el = boxRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines])
  useEffect(() => {
    if (!follow) return
    const t = setInterval(() => void load(), 2000)
    return () => clearInterval(t)
  }, [follow, load])

  return (
    <OpsDialog title={`日志 · ${containerName}`} onClose={onClose}
      footer={<>
        <span className="mr-auto text-[12.5px] text-muted-foreground">只读日志，不会改动容器</span>
        <Button variant="outline" onClick={onClose}>关闭</Button>
      </>}>
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2.5">
          <Label className="font-normal inline-flex items-center gap-2 text-[13.5px] text-muted-foreground">
            最近
            <Select value={String(tail)} onValueChange={(v) => { setTail(Number(v)); tailRef.current = Number(v); void load() }}>
              <SelectTrigger aria-label="日志行数" className="h-[38px] w-[118px] text-[13.5px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[100, 200, 500, 1000].map((n) => (
                  <SelectItem key={n} value={String(n)}>{n} 行</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Label>
          <Button size="sm" variant={follow ? 'default' : 'outline'} onClick={() => setFollow(!follow)}>
            {follow && <Spinner />}{follow ? '跟随中（2s 刷新）' : '跟随刷新'}
          </Button>
          <span className="flex-1" />
          <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>刷新</Button>
        </div>
        {loading && !lines.length
          ? <p className="py-7 text-center text-[13.5px] text-muted-foreground">加载日志中…</p>
          : error
            ? <p className="py-7 text-center text-[13.5px] text-bad">{error}</p>
            : !lines.length
              ? <p className="py-7 text-center text-[13.5px] text-muted-foreground">该容器暂无日志输出。</p>
              : (
                <pre ref={boxRef} className={cn(
                  'max-h-[52dvh] overflow-auto rounded-[14px] border border-border bg-[#0a0b0e] px-4 py-3.5',
                  'font-mono text-[12.5px] leading-[1.65] whitespace-pre-wrap text-[#d6d6de] [overflow-wrap:anywhere]',
                  '[[data-theme=light]_&]:bg-[#17171c] [[data-theme=light]_&]:text-[#e8e8ee]')}>
                  {lines.join('\n')}
                </pre>
              )}
      </div>
    </OpsDialog>
  )
}
