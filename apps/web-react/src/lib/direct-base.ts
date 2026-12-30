import { apiFetch } from '@/api/client'
import { appBase } from '@/lib/base-path'

let cached: Promise<string | null> | null = null

/**
 * 部署方显式配置的直连基址（如飞牛包注入 http://NAS_IP:向导端口）。
 * 只在网关子路径入口（/app/<name>）时查询：此时当前 origin 是网关域名，
 * Agent/Skill 命令默认应走直连；普通域名/直连入口不查、不改现有行为。
 */
export function fetchDirectBaseUrl(): Promise<string | null> {
  if (!appBase()) return Promise.resolve(null)
  cached ??= apiFetch<{ directBaseUrl: string | null }>('/servers/agent-direct-base')
    .then((r) => r.directBaseUrl?.replace(/\/+$/, '') || null)
    .catch(() => null)
  return cached
}
