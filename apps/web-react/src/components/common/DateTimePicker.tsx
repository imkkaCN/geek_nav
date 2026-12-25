'use client'
// base: shadcn/ui Calendar + Popover（animate-ui 动画）；值格式与原 datetime-local 一致 YYYY-MM-DDTHH:mm
import { useState } from 'react'
import { CalendarIcon, X } from 'lucide-react'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

const pad = (n: number) => String(n).padStart(2, '0')
const toValue = (d: Date, time: string) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${time}`
const parse = (v: string): { date?: Date; time: string } => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v || '')
  if (!m) return { time: '09:00' }
  return {
    date: new Date(+m[1], +m[2] - 1, +m[3]),
    time: `${m[4]}:${m[5]}`,
  }
}
const labelOf = (v: string) => {
  const { date, time } = parse(v)
  if (!date) return ''
  const week = '日一二三四五六'[date.getDay()]
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 周${week} ${time}`
}

export function DateTimePicker({
  value, onChange, placeholder = '选择日期时间', ariaLabel,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const { date, time } = parse(value)
  const [draftDate, setDraftDate] = useState<Date | undefined>(date)
  const [draftTime, setDraftTime] = useState(time)

  const openChange = (o: boolean) => {
    if (o) {
      const p = parse(value)
      setDraftDate(p.date)
      setDraftTime(p.time)
    }
    setOpen(o)
  }
  const confirm = () => {
    if (draftDate) onChange(toValue(draftDate, draftTime || '09:00'))
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={openChange}>
      <PopoverTrigger asChild>
        <Button
          type="button" variant="outline" aria-label={ariaLabel || placeholder}
          data-slot="datetime-picker-trigger"
          className={cn(
            'h-10 w-full justify-start gap-2 rounded-[12px] bg-surface px-3 font-normal',
            !value && 'text-placeholder hover:text-placeholder',
          )}
        >
          <CalendarIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-left">
            {value ? labelOf(value) : placeholder}
          </span>
          {value && (
            <span
              role="button" aria-label="清除时间" tabIndex={-1}
              className="relative z-[1] grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-surface-2 hover:text-foreground"
              onClick={(e) => { e.stopPropagation(); e.preventDefault(); onChange('') }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <X className="size-3.5" />
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(94vw,344px)] p-2" align="start">
        <Calendar
          mode="single"
          selected={draftDate}
          defaultMonth={draftDate}
          onSelect={(d) => setDraftDate(d)}
        />
        <div className="flex items-center gap-1 border-t border-border px-1.5 pt-2 pb-1">
          <span className="shrink-0 text-[13.5px] whitespace-nowrap text-muted-foreground">时间</span>
          <Select value={draftTime.slice(0, 2)} onValueChange={(h) => setDraftTime(`${h}:${draftTime.slice(3, 5) || '00'}`)}>
            <SelectTrigger aria-label="小时" className="h-9 w-[60px] shrink-0 gap-1 px-2"><SelectValue /></SelectTrigger>
            <SelectContent>{Array.from({ length: 24 }, (_, i) => pad(i)).map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}</SelectContent>
          </Select><span className="shrink-0 text-[13.5px] text-muted-foreground">时</span>
          <Select value={draftTime.slice(3, 5) || '00'} onValueChange={(m) => setDraftTime(`${draftTime.slice(0, 2) || '09'}:${m}`)}>
            <SelectTrigger aria-label="分钟" className="h-9 w-[60px] shrink-0 gap-1 px-2"><SelectValue /></SelectTrigger>
            <SelectContent>{['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'].map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
          </Select><span className="shrink-0 text-[13.5px] text-muted-foreground">分</span>
          <span className="flex-1" />
          <Button type="button" variant="ghost" size="sm" className="px-1.5"
            onClick={() => { setDraftDate(new Date()); setDraftTime('09:00') }}>
            今天
          </Button>
          <Button type="button" variant="ghost" size="sm" className="px-1.5" disabled={!value && !draftDate}
            onClick={() => { onChange(''); setOpen(false) }}>
            清除
          </Button>
          <Button type="button" size="sm" className="px-2.5" disabled={!draftDate} onClick={confirm}>
            确定
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
