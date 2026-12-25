import { apiFetch, jsonBody } from './client'
import type { ServerDto, ServerInput } from './types'

/** 服务器仅本人可见（管理员无特权）；凭据只写，响应只有 hasSecret 等布尔 */
export const serversApi = {
  list: async (): Promise<ServerDto[]> =>
    (await apiFetch<{ servers: ServerDto[] }>('/servers')).servers,
  get: (id: number) => apiFetch<ServerDto>(`/servers/${id}`),
  create: (input: Required<Pick<ServerInput, 'name' | 'host'>> & ServerInput) =>
    apiFetch<ServerDto>('/servers', { method: 'POST', ...jsonBody(input) }),
  update: (id: number, input: ServerInput) =>
    apiFetch<ServerDto>(`/servers/${id}`, { method: 'PATCH', ...jsonBody(input) }),
  reorder: (entries: Array<{ id: number; sort: number }>) =>
    apiFetch<{ ok: true }>('/servers/reorder', { method: 'POST', ...jsonBody({ entries }) }),
  remove: (id: number) => apiFetch<{ ok: true }>(`/servers/${id}`, { method: 'DELETE' }),
  /** 明文 token 只回这一次，库里只存哈希；同时回直连地址（AGENT_PUBLIC_URL，未配置为 null） */
  rotateAgentToken: (id: number) =>
    apiFetch<{ agentToken: string; agentPublicUrl: string | null; agentLanUrl: string | null; agentInstallBaseUrl: string | null }>(
      `/servers/${id}/agent-token`, { method: 'POST' }),
}
