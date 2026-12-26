import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../entities';
import { RedisService } from '../redis/redis.service';
import { sha256Hex } from './crypto';

export const SESSION_COOKIE = 'hn_session';
export const RequireAuth = () => SetMetadata('requireAuth', true);
export const Roles = (...roles: string[]) => SetMetadata('roles', roles);
export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().user ?? null);
/** 当前本地会话的哈希（OIDC token 按会话隔离存取用，不暴露明文 token） */
export const SessionHash = createParamDecorator((_d: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().sessionHash as string | undefined);

/** 全局守卫：解析 httpOnly cookie -> Redis 会话 -> req.user；@RequireAuth/@Roles 决定是否拒绝。访客路由不拒绝。 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private redis: RedisService,
    @InjectRepository(User) private users: Repository<User>) {}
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
    const roles = this.reflector.getAllAndOverride<string[]>('roles', [ctx.getHandler(), ctx.getClass()]);
    const requireAuth = this.reflector.getAllAndOverride<boolean>('requireAuth', [ctx.getHandler(), ctx.getClass()]);
    if ((requireAuth || roles?.length) && !req.user) throw new UnauthorizedException('未登录');
    if (roles?.length && !roles.includes(req.user.role)) throw new ForbiddenException('无权限');
    return true;
  }
}
export function publicUser(u: User) {
  return { id: u.id, username: u.username ?? null, email: u.email ?? null, nickname: u.nickname, role: u.role, avatarUrl: u.avatarUrl, bio: u.bio ?? null, lastLoginAt: u.lastLoginAt ?? null, createdAt: u.createdAt };
}
