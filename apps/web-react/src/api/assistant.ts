import { apiFetch, jsonBody } from './client'

export interface AiPreset {
  id: string
  label: string
  baseUrl: string
  model: string
  hint: string
}

export interface AiConfigView {
  configured: boolean
  provider?: string
  baseUrl?: string
  model?: string
  /** 掩码，如 sk-…abcd；明文永不回传 */
  keyMask?: string
  presets: AiPreset[]
}

export interface AiPendingActionView {
  id: string
  summary: string
  items: Array<{ tool: string; text: string }>
}

export interface AiChatReply {
  reply: string
  pendingAction: AiPendingActionView | null
}

export const assistantApi = {
  getConfig: () => apiFetch<AiConfigView>('/ai-assistant/config'),
  saveConfig: (v: { provider: string; baseUrl: string; model: string; apiKey?: string }) =>
    apiFetch<AiConfigView>('/ai-assistant/config', { method: 'PUT', ...jsonBody(v) }),
  deleteConfig: () => apiFetch<{ ok: boolean }>('/ai-assistant/config', { method: 'DELETE' }),
  testConfig: (v: { provider?: string; baseUrl?: string; model?: string; apiKey?: string }) =>
    apiFetch<{ ok: boolean; toolCalling: boolean; message: string }>('/ai-assistant/config/test', {
      method: 'POST', ...jsonBody(v),
    }),
  chat: (messages: Array<{ role: 'user' | 'assistant'; content: string }>) =>
    apiFetch<AiChatReply>('/ai-assistant/chat', { method: 'POST', ...jsonBody({ messages }) }),
  confirmAction: (id: string) =>
    apiFetch<{ ok: boolean; summary: string; results: string[] }>(`/ai-assistant/actions/${id}/confirm`, { method: 'POST' }),
  cancelAction: (id: string) =>
    apiFetch<{ ok: boolean }>(`/ai-assistant/actions/${id}/cancel`, { method: 'POST' }),
}
