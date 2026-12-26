'use client'
// base: shadcn/ui + animate-ui motion（Dialog/Button 原语；裁剪交互为原生 pointer）
import { useEffect, useRef, useState } from 'react'
import { Slider } from '@/components/ui/slider'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Label } from '@/components/ui/label'
import { OpsDialog, Spinner } from '@/components/ops/shared'

/**
 * 头像裁剪（对齐 Vue AvatarCropModal）：选图后正方形裁剪框内拖动平移 +
 * 滑杆缩放，圆形预览贴合头像形状；输出 512×512 PNG（通常远小于后端
 * 2MB 上限），格式/大小后端再校验（魔数）。
 * 选图阶段校验：PNG/JPEG/WebP/GIF 且 ≤10MB（裁剪后才上传）。
 */
const VIEW = 280 // 裁剪视口边长（px，CSS）
const OUT = 512

export default function AvatarCropModal({ file, busy, onClose, onConfirm }: {
  file: File
  busy?: boolean
  onClose: () => void
  onConfirm: (blob: Blob) => void
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [objectUrl, setObjectUrl] = useState('')
  const [error, setError] = useState('')
  const [scale, setScale] = useState(1)
  const [minScale, setMinScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; ox: number; oy: number } | null>(null)

  const naturalW = img?.naturalWidth ?? 0
  const naturalH = img?.naturalHeight ?? 0
  const displayW = naturalW * scale
  const displayH = naturalH * scale

  function clamp(x: number, y: number, s: number) {
    return {
      x: Math.min(0, Math.max(VIEW - naturalW * s, x)),
      y: Math.min(0, Math.max(VIEW - naturalH * s, y)),
    }
  }
  function onZoom(v: number) {
    const next = Math.min(minScale * 4, Math.max(minScale, v))
    // 以视口中心为锚缩放，避免画面跳走
    const cx = VIEW / 2
    const cy = VIEW / 2
    setOffset((o) => clamp(
      cx - ((cx - o.x) / scale) * next,
      cy - ((cy - o.y) / scale) * next,
      next,
    ))
    setScale(next)
  }

  useEffect(() => {
    const okTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
    if (!okTypes.includes(file.type)) { setError('只支持 PNG/JPEG/WebP/GIF 图片'); return }
    if (file.size > 10 * 1024 * 1024) { setError('图片不能超过 10MB'); return }
    const url = URL.createObjectURL(file)
    setObjectUrl(url)
    const el = new Image()
    el.onload = () => {
      if (el.naturalWidth < 16 || el.naturalHeight < 16) {
        setError('图片边长至少 16px')
        return
      }
      setImg(el)
      const fit = Math.max(VIEW / el.naturalWidth, VIEW / el.naturalHeight)
      setMinScale(fit)
      setScale(fit)
      setOffset({
        x: Math.min(0, Math.max(VIEW - el.naturalWidth * fit, (VIEW - el.naturalWidth * fit) / 2)),
        y: Math.min(0, Math.max(VIEW - el.naturalHeight * fit, (VIEW - el.naturalHeight * fit) / 2)),
      })
    }
    el.onerror = () => setError('图片读取失败，换一张试试')
    el.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])

  function confirm() {
    if (!img || error) return
    const canvas = document.createElement('canvas')
    canvas.width = OUT
    canvas.height = OUT
    const ctx = canvas.getContext('2d')
    if (!ctx) { setError('浏览器不支持裁剪'); return }
    const sx = -offset.x / scale
    const sy = -offset.y / scale
    const sSize = VIEW / scale
    ctx.drawImage(img, sx, sy, sSize, sSize, 0, 0, OUT, OUT)
    canvas.toBlob((blob) => {
      if (!blob) { setError('裁剪失败，请重试'); return }
      if (blob.size > 2 * 1024 * 1024) { setError('裁剪后仍超过 2MB，请缩小缩放再试'); return }
      onConfirm(blob)
    }, 'image/png')
  }

  return (
    <OpsDialog title="裁剪头像" wide={false} onClose={onClose}
      footer={(
        <>
          <span className="flex-1" />
          <Button variant="outline" disabled={busy} onClick={onClose}>取消</Button>
          <Button disabled={busy || !!error || !img} onClick={confirm}>
            {busy && <Spinner />}{busy ? '上传中…' : '使用这张头像'}
          </Button>
        </>
      )}>
      {error ? (
        <Alert variant="destructive" className="border-bad/45 bg-bad/[0.08] px-3.5 py-2.5"><AlertDescription className="text-[13.5px]">{error}</AlertDescription></Alert>
      ) : (
        <>
          <div
            className="relative mx-auto max-w-full cursor-grab touch-none overflow-hidden rounded-[18px] border border-border bg-surface select-none active:cursor-grabbing"
            style={{ width: VIEW, height: VIEW }}
            onPointerDown={(e) => {
              dragRef.current = {
                pointerId: e.pointerId, startX: e.clientX, startY: e.clientY,
                ox: offset.x, oy: offset.y,
              }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              const d = dragRef.current
              if (!d || e.pointerId !== d.pointerId) return
              setOffset(clamp(d.ox + (e.clientX - d.startX), d.oy + (e.clientY - d.startY), scale))
            }}
            onPointerUp={() => { dragRef.current = null }}
            onPointerCancel={() => { dragRef.current = null }}
          >
            {objectUrl && (
              <img src={objectUrl} alt="" draggable={false}
                className="pointer-events-none absolute top-0 left-0 max-w-none"
                style={{
                  width: displayW, height: displayH,
                  transform: `translate(${offset.x}px, ${offset.y}px)`,
                }} />
            )}
            <div aria-hidden
              className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/85 shadow-[0_0_0_999px_rgba(0,0,0,0.45)]" />
          </div>
          <Label className="font-normal mt-4 flex items-center gap-3 text-[13.5px] text-muted-foreground">
            <span>缩放</span>
            <Slider min={minScale} max={minScale * 4} step={0.001} value={[scale]}
              aria-label="缩放" className="min-h-11 flex-1"
              onValueChange={(v) => onZoom(v[0])} />
          </Label>
          <p className="mt-1.5 text-center text-[13.5px] text-muted-foreground">
            拖动图片调整位置，圆圈内即头像显示效果；上传即保存。
          </p>
        </>
      )}
    </OpsDialog>
  )
}
