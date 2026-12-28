'use client'
// AI 接入大弹窗：左侧菜单 + 右侧内容（和个人中心一致），移动端菜单变顶部横向。
// 使用指南 / AI 助手 / 粘贴导入 / API 令牌 / 一键复制文档 / Skill 安装 / 快照与恢复。顶栏与个人中心共用。
import { useState, type ComponentType } from 'react'
import { BookOpen, Bot, ClipboardPaste, Copy, Download, History, KeyRound } from 'lucide-react'
import ApiTokenManager from '@/components/profile/ApiTokenManager'
import ApiDocs from '@/components/profile/ApiDocs'
import AiGuide, { type AiSection } from '@/components/profile/AiGuide'
import SnapshotManager from '@/components/profile/SnapshotManager'
import PasteImport from '@/components/profile/PasteImport'
import AiAssistant from '@/components/profile/AiAssistant'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Section = AiSection | 'assistant'

const MENU: Array<{ id: Section; label: string; shortLabel: string; icon: ComponentType<{ className?: string }> }> = [
  { id: 'guide', label: '使用指南', shortLabel: '指南', icon: BookOpen },
  { id: 'assistant', label: 'AI 助手', shortLabel: '助手', icon: Bot },
  { id: 'paste', label: '粘贴导入', shortLabel: '粘贴', icon: ClipboardPaste },
  { id: 'tokens', label: 'API 令牌', shortLabel: '令牌', icon: KeyRound },
  { id: 'docs', label: '一键复制文档', shortLabel: '文档', icon: Copy },
  { id: 'skill', label: 'Skill 安装', shortLabel: 'Skill', icon: Download },
  { id: 'snapshots', label: '快照与恢复', shortLabel: '快照', icon: History },
]

const TITLES: Record<Section, string> = {
  guide: '使用指南',
  paste: '粘贴导入',
  tokens: 'API 令牌',
  docs: '一键复制文档',
  skill: 'Skill 安装',
  snapshots: '快照与恢复',
  assistant: 'AI 助手',
}

export default function AiAccessDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [section, setSection] = useState<Section>('guide')
  if (!open) return null
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent
        className={cn(
          'ai-dialog-glow flex h-[92dvh] max-h-[92dvh] w-[min(1180px,calc(100vw-1rem))] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-[1180px]',
          'max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:w-[100vw]! max-md:max-w-[100vw]! max-md:rounded-none',
        )}>
        <DialogHeader className="shrink-0 border-b border-border px-6 py-4 pr-14 text-left max-md:px-4">
          <DialogTitle className="text-[17px]">AI 接入</DialogTitle>
          <DialogDescription>让 AI 帮你整理书签、待办和文档。</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          {/* 移动端：7 项图标+短标签一行均分，不滚动（横滑容器会让纵轴也变可滚动并裁切） */}
          <aside className="w-[220px] shrink-0 overflow-y-auto overscroll-contain border-r border-border p-3 max-md:h-16 max-md:w-full max-md:shrink-0 max-md:overflow-hidden max-md:border-r-0 max-md:border-b max-md:p-0">
            <nav aria-label="AI 接入菜单" className="flex flex-col gap-0.5 max-md:grid max-md:h-full max-md:grid-cols-7 max-md:gap-0">
              {MENU.map((m) => (
                <Button key={m.id} type="button" variant={section === m.id ? 'default' : 'ghost'}
                  onClick={() => setSection(m.id)}
                  aria-current={section === m.id ? 'page' : undefined}
                  aria-label={m.label}
                  className={cn(
                    'justify-start px-2.5 font-normal',
                    'max-md:h-full max-md:flex-col max-md:justify-center max-md:gap-1 max-md:rounded-none max-md:px-1 max-md:py-2 max-md:text-[11px] max-md:leading-none',
                    section === m.id && 'font-semibold max-md:bg-surface-2 max-md:text-foreground max-md:shadow-none',
                    section !== m.id && 'max-md:text-muted-foreground',
                  )}>
                  <m.icon className="size-4 shrink-0 max-md:size-5" />
                  <span className="max-md:hidden">{m.label}</span>
                  <span className="hidden max-md:block">{m.shortLabel}</span>
                </Button>
              ))}
            </nav>
          </aside>
          <main className="min-w-0 flex-1 overflow-y-auto overscroll-contain px-7 py-6 max-md:px-4 max-md:py-5">
            <h2 className="mb-5 text-[17px] font-semibold">{TITLES[section]}</h2>
            {/* 各页保持挂载，切换菜单不丢令牌创建等状态 */}
            <div className={section === 'guide' ? '' : 'hidden'}>
              <AiGuide onNavigate={setSection} />
            </div>
            <div className={section === 'paste' ? '' : 'hidden'}>
              <PasteImport />
            </div>
            <div className={section === 'tokens' ? '' : 'hidden'}>
              <ApiTokenManager hideDocs />
            </div>
            <div className={section === 'docs' ? '' : 'hidden'}>
              <ApiDocs part="docs" />
            </div>
            <div className={section === 'skill' ? '' : 'hidden'}>
              <ApiDocs part="skill" onGoTokens={() => setSection('tokens')} />
            </div>
            <div className={section === 'snapshots' ? '' : 'hidden'}>
              <SnapshotManager />
            </div>
            <div className={section === 'assistant' ? '' : 'hidden'}>
              <AiAssistant onUsePasteImport={() => setSection('paste')} />
            </div>
          </main>
        </div>
      </DialogContent>
    </Dialog>
  )
}
