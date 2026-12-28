import { apiFetch, jsonBody } from './client'
import type { ApiTokenDto, NoteCategoryDto, NoteDto, PromptDto, SkillDto, TodoDto, Visibility } from './types'

/** prompts/skills/notes/todos 同构 CRUD 工厂（列表响应为复数键） */
function resource<T>(path: string, key: string) {
  return {
    list: async (q?: string): Promise<T[]> => {
      const res = await apiFetch<Record<string, T[]>>(`/${path}${q ? `?q=${encodeURIComponent(q)}` : ''}`)
      return res[key] ?? []
    },
    get: (id: number) => apiFetch<T>(`/${path}/${id}`),
    create: (input: Record<string, unknown> & { visibility?: Visibility }) =>
      apiFetch<T>(`/${path}`, { method: 'POST', ...jsonBody(input) }),
    update: (id: number, input: Record<string, unknown> & { visibility?: Visibility }) =>
      apiFetch<T>(`/${path}/${id}`, { method: 'PATCH', ...jsonBody(input) }),
    remove: (id: number) => apiFetch<{ ok: true }>(`/${path}/${id}`, { method: 'DELETE' }),
    reorder: (entries: Array<{ id: number; sort: number }>) =>
      apiFetch<{ ok: true }>(`/${path}/reorder`, { method: 'POST', ...jsonBody({ entries }) }),
    setHidden: (id: number, hide: boolean) =>
      apiFetch<{ ok: true; hidden: boolean }>(`/${path}/${id}/hide`, { method: hide ? 'POST' : 'DELETE' }),
  }
}

export const promptsApi = resource<PromptDto>('prompts', 'prompts')
export const skillsApi = resource<SkillDto>('skills', 'skills')
export const notesApi = resource<NoteDto>('notes', 'notes')
export const todosApi = resource<TodoDto>('todos', 'todos')

/** 知识库（notes 升级）：服务端筛选 + 摘要列表，full=1 全文（备份导出） */
export const knowledgeApi = {
  listNotes: async (opts: { q?: string; categoryId?: number | 'none'; tag?: string; full?: boolean } = {}) => {
    const qs = new URLSearchParams()
    if (opts.q) qs.set('q', opts.q)
    if (opts.categoryId !== undefined) qs.set('categoryId', String(opts.categoryId))
    if (opts.tag) qs.set('tag', opts.tag)
    if (opts.full) qs.set('full', '1')
    const res = await apiFetch<{ notes: NoteDto[] }>(`/notes${qs.size ? `?${qs}` : ''}`)
    return res.notes ?? []
  },
  listCategories: async () => {
    const res = await apiFetch<{ categories: NoteCategoryDto[] }>('/notes/categories')
    return res.categories ?? []
  },
  createCategory: (input: { name: string; parentId?: number | null }) =>
    apiFetch<NoteCategoryDto>('/notes/categories', { method: 'POST', ...jsonBody(input) }),
  updateCategory: (id: number, input: { name?: string; parentId?: number | null; sort?: number }) =>
    apiFetch<NoteCategoryDto>(`/notes/categories/${id}`, { method: 'PATCH', ...jsonBody(input) }),
  removeCategory: (id: number) =>
    apiFetch<{ ok: true }>(`/notes/categories/${id}`, { method: 'DELETE' }),
  importNotes: (entries: Array<Record<string, unknown>>) =>
    apiFetch<{ ok: true; created: number; updated: number; ids: number[] }>(
      '/notes/import', { method: 'POST', ...jsonBody({ entries }) }),
}

export const apiTokensApi = {
  list: async () => {
    const res = await apiFetch<{ tokens: ApiTokenDto[] }>('/api-tokens')
    return res.tokens ?? []
  },
  create: (input: { name: string; expiresAt?: string; scopes?: string[] }) =>
    apiFetch<ApiTokenDto & { token: string }>('/api-tokens', { method: 'POST', ...jsonBody(input) }),
  revoke: (id: number) => apiFetch<{ ok: true }>(`/api-tokens/${id}`, { method: 'DELETE' }),
}

export interface SnapshotDto {
  id: number
  resource: string
  label: string
  tokenName: string | null
  size: number
  createdAt: string
}
export const snapshotsApi = {
  list: async () => {
    const res = await apiFetch<{ snapshots: SnapshotDto[] }>('/snapshots')
    return res.snapshots ?? []
  },
  capture: () => apiFetch<{ id: number }>('/snapshots', { method: 'POST', ...jsonBody({ resource: 'all', label: '手动快照' }) }),
  restore: (id: number) => apiFetch<{ ok: true }>(`/snapshots/${id}/restore`, { method: 'POST', ...jsonBody({}) }),
  remove: (id: number) => apiFetch<{ ok: true }>(`/snapshots/${id}`, { method: 'DELETE' }),
}

/** Skill 开源导入/更新检查：预览不写库，确认走批量导入（快照+幂等+私有） */
export interface SkillImportPreview {
  entry?: Record<string, unknown>
  preview?: {
    name: string | null; title: string; description: string | null
    contentLength: number; sourceUrl: string | null; licenseUrl: string | null
    commit: string | null; hash: string
    fileCount?: number
    files?: Array<{ path: string; size: number; binary: boolean }>
  }
  conflict?: { id: number; name: string | null; title: string } | null
  candidates?: Array<{ name: string; path: string; url: string }>
  warnings: string[]
  skipped?: Array<{ path: string; reason: string }>
}
export interface SkillUpdateCheck {
  status: 'latest' | 'update-available'
  localModified: boolean
  current: { name: string | null; title: string; description: string | null; commit: string | null; fileCount?: number }
  upstream: {
    name: string | null; title: string; description: string | null; contentLength: number
    sourceUrl: string; licenseUrl: string | null; commit: string | null; hash: string
    fileCount?: number; skipped?: Array<{ path: string; reason: string }>
  }
  diff: {
    nameChanged: boolean; descriptionChanged: boolean; addedLines: number; removedLines: number
    files?: { added: string[]; modified: string[]; removed: string[] }
  } | null
}

/** Skill 整包文件树/源码（私有存储，owner 校验） */
export interface SkillFileMeta {
  id: number; path: string; size: number; hash: string; binary: boolean; hasContent: boolean
}
export const skillFilesApi = {
  list: (id: number) =>
    apiFetch<{ files: SkillFileMeta[]; hasPackage: boolean }>(`/skills/${id}/files`),
  content: (id: number, path: string) =>
    apiFetch<{ path: string; content: string | null; size: number; binary: boolean }>(
      `/skills/${id}/files/content?path=${encodeURIComponent(path)}`),
}
export const skillImportApi = {
  preview: (input: { mode: 'paste' | 'url' | 'zip'; text?: string; url?: string; zipBase64?: string; fileName?: string }) =>
    apiFetch<SkillImportPreview>('/skills/import/preview', { method: 'POST', ...jsonBody(input) }),
  confirm: (entry: Record<string, unknown>) =>
    apiFetch<{ ok: true; created: number; updated: number; ids: number[] }>(
      '/skills/import', { method: 'POST', ...jsonBody({ entries: [entry] }) }),
  checkUpdate: (id: number) =>
    apiFetch<SkillUpdateCheck>(`/skills/${id}/check-update`, { method: 'POST', ...jsonBody({}) }),
  applyUpdate: (id: number, mode: 'overwrite' | 'save-as') =>
    apiFetch<{ ok: true; mode: string }>(`/skills/${id}/apply-update`, { method: 'POST', ...jsonBody({ mode }) }),
}
