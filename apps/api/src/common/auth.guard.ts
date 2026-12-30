import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Optional, SetMetadata, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ApiToken, User } from '../entities';
import { RedisService } from '../redis/redis.service';
import { sha256Hex } from './crypto';
import { resourceForPath } from './api-scopes';

export const SESSION_COOKIE = 'hn_session';
export const RequireAuth = () => SetMetadata('requireAuth', true);
export const Roles = (...roles: string[]) => SetMetadata('roles', roles);
export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().user ?? null);
/** 本次请求是否经 API token 鉴权（token 写入强制私有、不能碰公共内容，service 层据此收紧） */
export const ViaApiToken = createParamDecorator((_d: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().apiTokenId != null);
/** API token 名称（快照记录来源用；会话请求为 null） */
export const ApiTokenName = createParamDecorator((_d: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().apiTokenName ?? null);
/** 当前本地会话的哈希（OIDC token 按会话隔离存取用，不暴露明文 token） */
export const SessionHash = createParamDecorator((_d: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().sessionHash as string | undefined);

/** 全局守卫：解析 httpOnly cookie -> Redis 会话 -> req.user；@RequireAuth/@Roles 决定是否拒绝。访客路由不拒绝。 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private redis: RedisService,
    @InjectRepository(User) private users: Repository<User>,
    @Optional() @InjectRepository(ApiToken) private apiTokens?: Repository<ApiToken>) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    req.user = null;
    req.sessionHash = undefined;
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) req.sessionHash = sha256Hex(token);
    if (token) {
      const uid = await this.redis.get(`sess:${sha256Hex(token)}`); // 键为 token 哈希，不存明文
      if (uid) req.user = (await this.users.findOne({ where: { id: parseInt(uid, 10) } })) ?? null;
    }
    // API token（Bearer）：给 AI 工具/脚本读写个人内容，scope 分五类
    // （notes/bookmarks/prompts/skills/todos，各 read/write）。
    // 带了 Bearer 就必须有效（无效/吊销/过期直接 401，不降级访客）；范围外一律 403——
    // 服务器/监控/告警/终端/Docker/管理员/站点设置/备份/用户管理与 token 管理本身永远拒绝。
    // 会话已登录时不走 token。
    const authz = String(req.headers?.authorization ?? '');
    if (!req.user && /^Bearer\s+/i.test(authz)) {
      const plain = authz.replace(/^Bearer\s+/i, '').trim();
      const row = plain && this.apiTokens
        ? await this.apiTokens.findOne({ where: { tokenHash: sha256Hex(plain) } })
        : null;
      if (!row || row.revokedAt || (row.expiresAt && new Date(row.expiresAt).getTime() <= Date.now()))
        throw new UnauthorizedException('API token 无效或已过期');
      const path = String(req.path ?? req.url ?? '').split('?')[0];
      const method = String(req.method ?? 'GET').toUpperCase();
      const scopes = String(row.scopes ?? '').split(',').map((x) => x.trim());
      const resource = resourceForPath(path);
      const need = resource ? `${resource}:${method === 'GET' ? 'read' : 'write'}` : null;
      if (!need || !scopes.includes(need))
        throw new ForbiddenException('API token 无权访问该接口（仅限勾选的个人内容范围，服务器相关永远不开放）');
      req.apiTokenScopes = scopes;
      req.user = (await this.users.findOne({ where: { id: row.ownerId } })) ?? null;
      if (!req.user) throw new UnauthorizedException('API token 无效或已过期');
      req.apiTokenId = row.id;
      req.apiTokenName = row.name;
      row.lastUsedAt = new Date();
      await this.apiTokens?.save(row);
    }
    const roles = this.reflector.getAllAndOverride<string[]>('roles', [ctx.getHandler(), ctx.getClass()]);
    const requireAuth = this.reflector.getAllAndOverride<boolean>('requireAuth', [ctx.getHandler(), ctx.getClass()]);
    if ((requireAuth || roles?.length) && !req.user) throw new UnauthorizedException('未登录');
    if (roles?.length && !roles.includes(req.user.role)) throw new ForbiddenException('无权限');
    return true;
  }
}
export function publicUser(u: User) {
  return { id: u.id, username: u.username ?? null, email: u.email ?? null, nickname: u.nickname, role: u.role, avatarUrl: u.avatarUrl, bio: u.bio ?? null, lastLoginAt: u.lastLoginAt ?? null, createdAt: u.createdAt, hasPassword: !!u.passwordHash, hasGoogle: !!u.googleSub, hasGithub: !!u.githubId };
}
