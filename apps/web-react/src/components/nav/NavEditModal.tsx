'use client'
import { useRef, useState } from 'react'
import { ImageUp, X } from 'lucide-react'
import { uploadNavIcon } from '@/api/nav'
import { toast } from '@/components/common/toast'
import type { NavGroup, NavItem, Visibility } from '@/api/types'
import { useIsAdmin } from '@/stores/auth'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Hint } from '@/components/common/hint'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { findFolder, flattenFolders, folderSubtreeIds } from '@/utils/folder-tree'

export interface NavEditPayload {
  title: string; url?: string; lanUrl?: string; description?: string; icon?: string
  groupId?: number; visibility?: Visibility
  /** 文件夹父级：null=分组根层，数字=挂到该文件夹下 */
  parentId?: number | null
  /** 书签所属文件夹：null/0=分组根层（未分类），数字=进该文件夹 */
  folderId?: number | null
}

export interface NavEditModalProps {
  kind: 'group' | 'item' | 'folder'
  item?: NavItem | null
  group?: NavGroup | null
  targetGroup?: NavGroup | null
  /** 新建子文件夹时预选的父文件夹 id */
  parentFolderId?: number | null
  /** 新建书签时预选的所属文件夹 id */
  initialFolderId?: number | null
  groups: NavGroup[]
  busy?: boolean
  onClose: () => void
  onSave: (p: NavEditPayload) => void
  onRemove: () => void
}

export default function NavEditModal({
  kind, item, group, targetGroup, parentFolderId = null, initialFolderId = null, groups, busy = false, onClose, onSave, onRemove,
}: NavEditModalProps) {
  const isAdmin = useIsAdmin()
  const isEdit = !!(item || group)
  const noun = kind === 'group' ? '分组' : kind === 'folder' ? '文件夹' : '链接'
  const [title, setTitle] = useState(item?.title ?? group?.name ?? '')
  const [url, setUrl] = useState(item?.url ?? '')
  const [lanUrl, setLanUrl] = useState(item?.lanUrl ?? '')
  const [description, setDescription] = useState(item?.description ?? '')
  const [icon, setIcon] = useState(item?.icon ?? group?.icon ?? '')
  const [groupId, setGroupId] = useState<number>(
    item?.groupId ? Number(item.groupId)
      : targetGroup ? Number(targetGroup.id)
      : Number(groups[0]?.id ?? 0),
  )
  // 父文件夹：编辑时取现有 parentId，新建子文件夹取预选，0=分组根层
  const [parentId, setParentId] = useState<number>(
    item?.type === 'folder' && item.parentId ? Number(item.parentId.replace(/^folder-/, ''))
      : parentFolderId ?? 0,
  )
  // 书签所属文件夹：编辑时从数据里找当前所在文件夹，新建取预选，0=根层未分类
  const [folderId, setFolderId] = useState<number>(() => {
    if (item?.type === 'link') {
      const hit = flattenFolders(groups).find(({ folder }) =>
        folder.children.some((c) => c.id === item.id))
      if (hit) return Number(hit.folder.id.replace(/^folder-/, ''))
    }
    return initialFolderId ?? 0
  })
  const [folderSearch, setFolderSearch] = useState('')
  const [visibility, setVisibility] = useState<Visibility>(
    item?.visibility ?? group?.visibility ?? targetGroup?.visibility ?? 'private',
  )
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  async function onPickIcon(file: File | undefined) {
    if (!file) return
    setUploading(true)
    try {
      const { url } = await uploadNavIcon(file)
      setIcon(url)
      toast('图标已上传')
    } catch (e) {
      toast(e instanceof Error ? e.message : '图标上传失败', 'error')
    } finally { setUploading(false) }
  }

  function submit() {
    setError('')
    if (!title.trim()) { setError('名称不能为空'); return }
    if (kind === 'item') {
      let u = url.trim()
      if (!u) { setError('链接地址不能为空'); return }
      if (!/^https?:\/\//i.test(u)) u = `https://${u}`
      try { new URL(u) } catch { setError('链接地址格式不正确'); return }
      let lan = lanUrl.trim()
      if (lan) {
        if (!/^https?:\/\//i.test(lan)) lan = `http://${lan}`
        try { new URL(lan) } catch { setError('内网地址格式不正确'); return }
      }
      if (!groupId) { setError('请先创建一个可管理的分组'); return }
      onSave({
        title: title.trim(), url: u, lanUrl: lan,
        description: description.trim(),
        icon: icon.trim(),
        groupId,
        folderId: folderId || null,
        ...(isAdmin ? { visibility } : {}),
      })
      return
    }
    onSave({
      title: title.trim(),
      ...(kind === 'folder' ? { description: description.trim(), parentId: parentId || null } : {}),
      // 文件夹图标统一，不写自定义 icon（旧数据忽略）
      ...(kind === 'folder' ? {} : { icon: icon.trim() }),
      ...(kind === 'folder' && !isEdit ? { groupId } : {}),
      ...(isAdmin ? { visibility } : {}),
    })
  }

  const fieldCls = 'flex flex-col gap-1.5 text-[13.5px] text-muted-foreground'
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent aria-label={`${isEdit ? '编辑' : '添加'}${noun}`}>
        <DialogTitle>{isEdit ? '编辑' : '添加'}{noun}</DialogTitle>
        <DialogDescription className="sr-only">
          {kind === 'item' ? '填写链接标题与地址' : `填写${noun}名称`}
        </DialogDescription>
        <form noValidate className="flex flex-col gap-2.5" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <div className={fieldCls}>
            <Label htmlFor="nav-edit-title">{kind === 'item' ? '标题' : '名称'} *</Label>
            <Input id="nav-edit-title" value={title} onChange={(e) => setTitle(e.target.value)}
              maxLength={255} placeholder="例如：NAS" autoFocus />
          </div>
          {kind === 'item' && (
            <>
              <div className={fieldCls}>
                <Label htmlFor="nav-edit-url">链接地址 *</Label>
                <Input id="nav-edit-url" value={url} onChange={(e) => setUrl(e.target.value)}
                  inputMode="url" placeholder="https://example.com" />
              </div>
              <div className={fieldCls}>
                <Label htmlFor="nav-edit-lan">内网地址（可选）</Label>
                <Input id="nav-edit-lan" value={lanUrl} onChange={(e) => setLanUrl(e.target.value)}
                  inputMode="url" placeholder="http://192.168.1.10:8080" />
                <span className="text-[12.5px] text-faint">
                  填了才有状态点检测；链接模式切到「内网优先」时卡片跳这里，留空清除。
                </span>
              </div>
              <div className={fieldCls}>
                <Label htmlFor="nav-edit-desc">描述</Label>
                <Input id="nav-edit-desc" value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={512} placeholder="一句话说明（可选）" />
              </div>
            </>
          )}
          {kind === 'folder' && (
            <div className={fieldCls}>
              <Label htmlFor="nav-edit-folder-desc">描述</Label>
              <Input id="nav-edit-folder-desc" value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={512} placeholder="一句话说明（可选）" />
            </div>
          )}
          {(kind === 'item' || (kind === 'folder' && !isEdit)) && (
            <div className={fieldCls}>
              <Label>所属分组</Label>
              <Select value={groupId ? String(groupId) : undefined}
                onValueChange={(v) => { setGroupId(Number(v)); setParentId(0); setFolderId(0) }}>
                <SelectTrigger aria-label="所属分组" className="h-10 w-full rounded-xl bg-surface">
                  <SelectValue placeholder="选择分组" />
                </SelectTrigger>
                <SelectContent>
                  {groups.map((g) => (
                    <SelectItem key={g.id} value={String(Number(g.id))} data-no-i18n>
                      {g.name}{g.visibility === 'public' ? '（公共）' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!groups.length && (
                <span className="text-[12.5px] text-faint">没有可管理的分组，请先添加私有分组。</span>
              )}
            </div>
          )}
          {kind === 'item' && (() => {
            // 所属文件夹：同分组文件夹树（完整路径），可搜索，含根层未分类
            const options = flattenFolders(groups.filter((g) => Number(g.id) === groupId))
              .filter(({ path }) => !folderSearch.trim()
                || path.join(' / ').toLowerCase().includes(folderSearch.trim().toLowerCase()))
            return (
              <div className={fieldCls}>
                <Label>所属文件夹</Label>
                <Input value={folderSearch} placeholder="搜索文件夹…" aria-label="搜索文件夹"
                  onChange={(e) => setFolderSearch(e.target.value)} />
                <Select value={String(folderId)} onValueChange={(v) => setFolderId(Number(v))}>
                  <SelectTrigger aria-label="所属文件夹" className="h-10 w-full rounded-xl bg-surface">
                    <SelectValue placeholder="选择文件夹" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">未分类（分组根层）</SelectItem>
                    {options.map(({ folder, path }) => (
                      <SelectItem key={folder.id} value={String(Number(folder.id.replace(/^folder-/, '')))} data-no-i18n>
                        {'　'.repeat(path.length - 1)}{path.join(' / ')}
                      </SelectItem>
                    ))}
                    {!options.length && (
                      <SelectItem value="-1" disabled>没有匹配的文件夹</SelectItem>
                    )}
                  </SelectContent>
                </Select>
                <span className="text-[12.5px] text-faint">保存后书签会进所选文件夹；选未分类则放在分组根层。</span>
              </div>
            )
          })()}
          {kind === 'folder' && (() => {
            // 可选父级：同分组全部文件夹（路径缩进），排除自己与后代防环
            const gid = isEdit && item?.groupId ? Number(item.groupId) : groupId
            const exclude = item?.type === 'folder'
              ? folderSubtreeIds(findFolder(groups, item.id)?.folder ?? item) : new Set<string>()
            const options = flattenFolders(groups.filter((g) => Number(g.id) === gid))
              .filter(({ folder }) => !exclude.has(folder.id))
            return (
              <div className={fieldCls}>
                <Label>所在位置</Label>
                <Select value={String(parentId)} onValueChange={(v) => setParentId(Number(v))}>
                  <SelectTrigger aria-label="所在位置" className="h-10 w-full rounded-xl bg-surface">
                    <SelectValue placeholder="选择位置" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">分组根层</SelectItem>
                    {options.map(({ folder, path }) => (
                      <SelectItem key={folder.id} value={String(Number(folder.id.replace(/^folder-/, '')))} data-no-i18n>
                        {'　'.repeat(path.length - 1)}{path.join(' / ')}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-[12.5px] text-faint">可多层嵌套，空文件夹也会保留显示。</span>
              </div>
            )
          })()}
          {kind !== 'folder' && (
          <div className={fieldCls}>
            <Label htmlFor="nav-edit-icon">图标（可选）</Label>
            <div className="flex items-center gap-2">
              {icon.trim() && (
                <img src={icon.trim()} alt="" data-icon-preview
                  className="size-10 shrink-0 rounded-xl object-cover" />
              )}
              <Input id="nav-edit-icon" value={icon} onChange={(e) => setIcon(e.target.value)}
                inputMode="url" className="min-w-0 flex-1"
                placeholder={kind === 'group' ? '图标 URL，留空用默认图标' : '图标 URL，留空自动获取'} />
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/x-icon,.ico"
                className="hidden" aria-label="上传图标"
                onChange={(e) => { void onPickIcon(e.target.files?.[0]); e.target.value = '' }} />
              <Button type="button" variant="outline" disabled={uploading} data-icon-upload
                onClick={() => fileRef.current?.click()}>
                <ImageUp />{uploading ? '上传中…' : '上传'}
              </Button>
              {icon.trim() && (
                <Hint label="清除图标">
                  <Button type="button" variant="ghost" size="icon" aria-label="清除图标"
                    onClick={() => setIcon('')}>
                    <X />
                  </Button>
                </Hint>
              )}
            </div>
          </div>
          )}
          {/* 非管理员不渲染可见性选择器：默认私有，后端同样强制 */}
          {isAdmin ? (
            <div className={fieldCls}>
              <Label>可见性</Label>
              <Tabs value={visibility} onValueChange={(v) => setVisibility(v as Visibility)}>
                <TabsList aria-label="可见性">
                  <TabsTrigger value="private">私有</TabsTrigger>
                  <TabsTrigger value="public">公共</TabsTrigger>
                </TabsList>
              </Tabs>
              <span className="text-[12.5px] text-faint">公共内容所有访客可见；私有仅自己可见。</span>
            </div>
          ) : (
            <p className="text-[13.5px] text-faint">保存后仅自己可见（私有）。</p>
          )}
          {error && <Alert variant="destructive" className="border-bad/45 bg-bad/[0.08] px-3.5 py-2.5"><AlertDescription className="text-[13.5px]">{error}</AlertDescription></Alert>}
        </form>
        <DialogFooter className="flex-row items-center gap-2 sm:justify-start">
          {isEdit && (
            <Button variant="destructive" disabled={busy} onClick={onRemove}>
              {kind === 'folder' ? '解散文件夹' : '删除'}
            </Button>
          )}
          <span className="flex-1" />
          <Button variant="outline" disabled={busy} onClick={onClose}>取消</Button>
          <Button disabled={busy} onClick={submit}>{busy ? '保存中…' : '保存'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
