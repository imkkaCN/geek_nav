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
import { cn } from '@/lib/utils'
import BubbleMenu from '@/components/common/BubbleMenu'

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
          // 玻璃走全站 DialogContent 统一规则（半透+blur+折射，关玻璃实底），此处不另设底色
          'flex h-[92dvh] max-h-[92dvh] w-[min(1180px,calc(100vw-1rem))] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-[1180px]',
          'max-md:h-[94dvh] max-md:max-h-[94dvh]',
        )}>
        <DialogHeader className="shrink-0 border-b border-border px-6 py-4 pr-14 text-left max-md:px-4">
          <DialogTitle className="text-[17px]">AI 接入</DialogTitle>
          <DialogDescription>让 AI 帮你整理书签、待办和文档。</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          {/* 桌面左侧纵向菜单；手机顶部横向滚动条：正常滑动滚动，
              长按 300ms 进拖动气泡松手吸附（同个人中心） */}
          <aside className="w-[220px] shrink-0 overflow-y-auto overscroll-contain border-r border-border p-3 max-md:w-full max-md:min-w-0 max-md:overflow-visible max-md:border-r-0 max-md:border-b max-md:px-2 max-md:py-0">
            <BubbleMenu items={MENU} active={section} onPick={(id) => setSection(id as Section)}
              ariaLabel="AI 接入菜单" pillId="ai-access" mobileStack />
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
