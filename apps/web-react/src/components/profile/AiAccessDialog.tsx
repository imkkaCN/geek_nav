'use client'
// AI 接入大弹窗：左侧菜单 + 右侧内容（和个人中心一致），移动端菜单变顶部横向。
// 使用指南 / API 令牌 / 一键复制文档 / Skill 安装 / 快照与恢复。顶栏与个人中心共用。
import { useState, type ComponentType } from 'react'
import { BookOpen, Copy, Download, History, KeyRound } from 'lucide-react'
import ApiTokenManager from '@/components/profile/ApiTokenManager'
import ApiDocs from '@/components/profile/ApiDocs'
import AiGuide, { type AiSection } from '@/components/profile/AiGuide'
import SnapshotManager from '@/components/profile/SnapshotManager'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const MENU: Array<{ id: AiSection; label: string; icon: ComponentType<{ className?: string }> }> = [
  { id: 'guide', label: '使用指南', icon: BookOpen },
  { id: 'tokens', label: 'API 令牌', icon: KeyRound },
  { id: 'docs', label: '一键复制文档', icon: Copy },
  { id: 'skill', label: 'Skill 安装', icon: Download },
  { id: 'snapshots', label: '快照与恢复', icon: History },
]

const TITLES: Record<AiSection, string> = {
  guide: '使用指南',
  tokens: 'API 令牌',
  docs: '一键复制文档',
  skill: 'Skill 安装',
  snapshots: '快照与恢复',
}

export default function AiAccessDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [section, setSection] = useState<AiSection>('guide')
  if (!open) return null
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent
        className={cn(
          'flex h-[92dvh] max-h-[92dvh] w-[min(1180px,calc(100vw-1rem))] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-[1180px]',
          'max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:w-[100vw]! max-md:max-w-[100vw]! max-md:rounded-none',
        )}>
        <DialogHeader className="shrink-0 border-b border-border px-6 py-4 pr-14 text-left max-md:px-4">
          <DialogTitle className="text-[17px]">AI 接入</DialogTitle>
          <DialogDescription>让 AI 帮你整理书签、待办和文档。</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          <aside className="w-[220px] shrink-0 overflow-y-auto border-r border-border p-3 max-md:w-full max-md:overflow-visible max-md:border-r-0 max-md:border-b max-md:p-2">
            <nav aria-label="AI 接入菜单" className="flex flex-col gap-0.5 max-md:flex-row max-md:overflow-x-auto">
              {MENU.map((m) => (
                <Button key={m.id} type="button" variant={section === m.id ? 'default' : 'ghost'}
                  onClick={() => setSection(m.id)}
                  aria-current={section === m.id ? 'page' : undefined}
                  className={cn(
                    'justify-start px-2.5 font-normal max-md:shrink-0',
                    section === m.id && 'font-semibold',
                  )}>
                  <m.icon className="size-4 shrink-0" />{m.label}
                </Button>
              ))}
            </nav>
          </aside>
          <main className="min-w-0 flex-1 overflow-y-auto px-7 py-6 max-md:px-4 max-md:py-5">
            <h2 className="mb-5 text-[17px] font-semibold">{TITLES[section]}</h2>
            {/* 各页保持挂载，切换菜单不丢令牌创建等状态 */}
            <div className={section === 'guide' ? '' : 'hidden'}>
              <AiGuide onNavigate={setSection} />
            </div>
            <div className={section === 'tokens' ? '' : 'hidden'}>
              <ApiTokenManager hideDocs />
            </div>
            <div className={section === 'docs' ? '' : 'hidden'}>
              <ApiDocs part="docs" />
            </div>
            <div className={section === 'skill' ? '' : 'hidden'}>
              <ApiDocs part="skill" />
            </div>
            <div className={section === 'snapshots' ? '' : 'hidden'}>
              <SnapshotManager />
            </div>
          </main>
        </div>
      </DialogContent>
    </Dialog>
  )
}
