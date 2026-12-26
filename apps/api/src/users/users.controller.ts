import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Optional, Param, ParseIntPipe, Patch, Post, Put, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ConflictException } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { hashPasswordBcrypt, verifyPassword } from '../auth/password';
import { User } from '../entities';
import { CurrentUser, RequireAuth, Roles, publicUser } from '../common/auth.guard';
import { FeaturesService } from './features.service';
import { AVATAR_MAX_BYTES, AvatarService } from './avatar';
import { IsObject } from 'class-validator';

class ProfileDto {
  @IsOptional() @IsString() @MaxLength(64) nickname?: string;
  /** 补绑用户名/邮箱（无邮箱迁移用户可后补邮箱；唯一性 service 校验，空串=解绑但两者不能同时为空） */
  @IsOptional() @IsString() @MaxLength(64) username?: string;
  @IsOptional() @IsString() @MaxLength(191) email?: string;
  @IsOptional() @IsString() @MaxLength(512) avatarUrl?: string;
  @IsOptional() @IsString() @MaxLength(255) bio?: string;
}
class PasswordDto {
  @IsString() @Length(1, 72) currentPassword: string;
  @IsString() @Length(8, 72) newPassword: string;
  /** 确认新密码：必填且须与 newPassword 一致 */
  @IsString() @Length(8, 72) confirmPassword: string;
}
class RoleDto { @IsIn(['admin', 'user']) role: 'admin' | 'user'; }
class FeaturesDto { @IsObject() features: Record<string, unknown>; }

@Controller('users')
export class UsersController {
  constructor(@InjectRepository(User) private users: Repository<User>,
    private featuresSvc: FeaturesService, private avatarSvc: AvatarService,
    @Optional() private cfg?: ConfigService) {}

  /** OIDC 配置时头像/昵称以 IdP 账户中心为唯一来源，本地禁止改（下次登录也会被同步覆盖） */
  private get oidcConfigured() {
    return !!['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'OIDC_REDIRECT_URI']
      .every((k) => this.cfg?.get<string>(k));
  }
  private assertLocalProfileEditable() {
    if (this.oidcConfigured)
      throw new BadRequestException('已启用单点登录，头像与昵称请到账户中心修改');
  }

  @Get('me') @RequireAuth()
  me(@CurrentUser() me: User) { return { user: publicUser(me) }; }

  @Patch('me') @RequireAuth()
  async updateMe(@CurrentUser() me: User, @Body() dto: ProfileDto) {
    if (dto.username !== undefined) {
      const username = dto.username.trim() || null;
      if (username && (username.length < 2 || /[\s@]/.test(username)))
        throw new BadRequestException('用户名至少 2 位且不能含空格或 @');
      if (username && username !== me.username &&
          await this.users.findOne({ where: { username } })) throw new ConflictException('用户名已被占用');
      me.username = username;
    }
    if (dto.email !== undefined) {
      const email = dto.email.trim().toLowerCase() || null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('邮箱格式不正确');
      if (email && email !== me.email &&
          await this.users.findOne({ where: { email } })) throw new ConflictException('邮箱已注册');
      me.email = email;
    }
    if (!me.username && !me.email) throw new BadRequestException('用户名与邮箱不能同时为空');
    if (dto.nickname !== undefined && dto.nickname.trim() !== me.nickname) this.assertLocalProfileEditable();
    if (dto.avatarUrl !== undefined && (dto.avatarUrl || null) !== me.avatarUrl) this.assertLocalProfileEditable();
    if (dto.nickname !== undefined) me.nickname = dto.nickname.trim();
    if (dto.avatarUrl !== undefined) me.avatarUrl = dto.avatarUrl || null;
    if (dto.bio !== undefined) me.bio = dto.bio.trim() || null;
    return { user: publicUser(await this.users.save(me)) };
  }

  @Post('me/password') @RequireAuth() @HttpCode(200)
  async changePassword(@CurrentUser() me: User, @Body() dto: PasswordDto) {
    if (dto.newPassword !== dto.confirmPassword) throw new BadRequestException('两次输入的新密码不一致');
    // 双验：scrypt 旧密码也可改密，改后一律 bcrypt
    if (!me.passwordHash || !(await verifyPassword(dto.currentPassword, me)))
      throw new BadRequestException('当前密码错误');
    me.passwordHash = await hashPasswordBcrypt(dto.newPassword);
    me.passwordAlgo = 'bcrypt';
    await this.users.save(me);
    return { ok: true }; // TODO: 改密后吊销该用户其他会话（需会话索引 sess-user:{id}）
  }

  /**
   * 头像上传（multipart 字段 file，≤2MB，PNG/JPEG/WebP/GIF 魔数校验；裁剪由前端）。
   * OIDC 时也放行：文件落本站存储，前端拿 absoluteUrl（以 OIDC 回调域名
   * 为准的公开地址）写回 IdP 头像，本地 avatarUrl 随后由账户中心同步覆盖。
   */
  @Post('me/avatar') @RequireAuth() @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: AVATAR_MAX_BYTES, files: 1 } }))
  async uploadAvatar(@CurrentUser() me: User, @UploadedFile() file: Express.Multer.File | undefined) {
    const result = await this.avatarSvc.upload(me, file);
    let absoluteUrl: string | undefined;
    const redirectUri = this.cfg?.get<string>('OIDC_REDIRECT_URI');
    if (this.oidcConfigured && redirectUri) {
      try { absoluteUrl = new URL(result.avatarUrl, new URL(redirectUri).origin).toString(); }
      catch { /* 配置异常时前端用当前域名拼 */ }
    }
    return { ...result, ...(absoluteUrl ? { absoluteUrl } : {}) };
  }

  @Delete('me/avatar') @RequireAuth()
  removeAvatar(@CurrentUser() me: User) { this.assertLocalProfileEditable(); return this.avatarSvc.remove(me); }

  /** 头像图片（需登录；同源 img 带 cookie）。长缓存靠 ?v= 版本参数失效。 */
  @Get(':id/avatar') @RequireAuth()
  async getAvatar(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const { mime, data, updatedAt } = await this.avatarSvc.get(id);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', data.length);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Last-Modified', new Date(updatedAt).toUTCString());
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(data);
  }

  /** 功能开关（菜单显隐依据）：GET 全量（含默认值），PUT/PATCH 部分更新。 */
  @Get('me/features') @RequireAuth()
  async getFeatures(@CurrentUser() me: User) { return { features: await this.featuresSvc.getForUser(me.id) }; }

  @Put('me/features') @RequireAuth()
  putFeatures(@CurrentUser() me: User, @Body() dto: FeaturesDto) {
    return this.featuresSvc.updateForUser(me.id, dto.features);
  }

  @Patch('me/features') @RequireAuth()
  patchFeatures(@CurrentUser() me: User, @Body() dto: FeaturesDto) {
    return this.featuresSvc.updateForUser(me.id, dto.features);
  }

  @Get() @Roles('admin')
  async list() {
    const rows = await this.users.find({ order: { id: 'ASC' } });
    return { users: rows.map(publicUser) };
  }

  @Patch(':id/role') @Roles('admin')
  async setRole(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: RoleDto) {
    const u = await this.users.findOne({ where: { id } });
    if (!u) throw new NotFoundException('用户不存在');
    if (u.id === me.id && dto.role !== 'admin') throw new BadRequestException('不能降级自己');
    u.role = dto.role;
    return { user: publicUser(await this.users.save(u)) };
  }

  @Delete(':id') @Roles('admin')
  async remove(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) {
    if (id === me.id) throw new BadRequestException('不能删除自己');
    const u = await this.users.findOne({ where: { id } });
    if (!u) throw new NotFoundException('用户不存在');
    await this.users.remove(u); // 其私有 groups/items/folders/hidden 由外键 CASCADE 清理
    return { ok: true };
  }
}
