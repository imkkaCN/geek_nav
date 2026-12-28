'use client'
// AI 接入一站式弹窗：创建令牌（名称+五类 scope+过期）、令牌列表/吊销、
// 一键复制 API 文档、下载 Skill、复制一句话让 AI 自己装。顶栏与个人中心共用同一个框。
import ApiTokenManager from '@/components/profile/ApiTokenManager'
import SnapshotManager from '@/components/profile/SnapshotManager'
import { OpsDialog } from '@/components/ops/shared'

export default function AiAccessDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null
  return (
    <OpsDialog title="AI 接入" onClose={onClose}>
      <div className="space-y-6">
        <ApiTokenManager />
        <div className="border-t pt-5">
          <SnapshotManager />
        </div>
      </div>
    </OpsDialog>
  )
}
