/**
 * API token 权限范围：只开放个人内容五类（知识库/书签/提示词/Skill/待办），
 * 服务器/监控/告警/终端/Docker/管理员/站点设置/备份/用户管理永远不在范围内。
 * 每类分 read/write；已有 notes-only 令牌保持原 scope，不自动扩权。
 */
export const API_RESOURCES = ['notes', 'bookmarks', 'prompts', 'skills', 'todos'] as const;
export type ApiResource = (typeof API_RESOURCES)[number];

export const ALL_API_SCOPES: string[] = API_RESOURCES.flatMap((r) => [`${r}:read`, `${r}:write`]);
export const DEFAULT_API_SCOPES = ['notes:read', 'notes:write'];

/** 路径 -> 资源。返回 null 表示 token 永远不能访问（服务器相关等）。 */
export function resourceForPath(path: string): ApiResource | null {
  const p = path.replace(/^\/api(?=\/|$)/, '');
  if (/^\/notes(\/|$)/.test(p)) return 'notes';
  if (/^\/prompts(\/|$)/.test(p)) return 'prompts';
  if (/^\/skills(\/|$)/.test(p)) return 'skills';
  if (/^\/todos(\/|$)/.test(p)) return 'todos';
  // 书签：分组/条目/文件夹/批量导入。状态探测（服务端发请求探内网）与图标上传不开放。
  if (/^\/items\/status$/.test(p)) return null;
  if (/^\/(groups|items|folders)(\/|$)/.test(p)) return 'bookmarks';
  if (/^\/(nav\/import|bookmarks\/import)$/.test(p)) return 'bookmarks';
  return null;
}

/** 校验并规范化用户勾选的 scopes；非法值抛错由调用方转 400。 */
export function normalizeScopes(input?: string[] | null): string[] {
  if (input == null) return [...DEFAULT_API_SCOPES];
  const picked = new Set<string>();
  for (const s of input) {
    const v = String(s).trim();
    if (!ALL_API_SCOPES.includes(v)) throw new Error(`不支持的权限范围：${v}`);
    picked.add(v);
  }
  if (!picked.size) throw new Error('至少勾选一项权限范围');
  return ALL_API_SCOPES.filter((s) => picked.has(s));
}
