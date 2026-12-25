export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '/api'
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === '1'

/** 后端错误体 { code?, message, statusCode }；code 为稳定错误码（如 EMAIL_NOT_CONFIGURED） */
export class ApiError extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      // API 随登录态变化，禁浏览器缓存（访客版分组被缓存会导致登录后不展示私有标签）
      cache: 'no-store',
      credentials: 'include',
      headers: {
        ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
    })
  } catch {
    throw new ApiError(0, '无法连接服务器，请检查后端是否已启动')
  }
  const data = (await res.json().catch(() => null)) as
    { message?: string | string[]; code?: string } | null
  if (!res.ok) {
    const message = Array.isArray(data?.message)
      ? data.message.join('；')
      : data?.message || `请求失败（${res.status}）`
    throw new ApiError(res.status, message, data?.code)
  }
  return data as T
}

export const jsonBody = (v: unknown): RequestInit => ({ body: JSON.stringify(v) })
