import { apiFetch, jsonBody } from './client'
import type { NoteDto, PromptDto, SkillDto, TodoDto, Visibility } from './types'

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
