import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post } from '@nestjs/common';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, RequireAuth } from '../common/auth.guard';
import { User } from '../entities';
import { SnapshotsService, SnapshotResource } from './snapshots.service';

class CaptureSnapshotDto {
  @IsOptional() @IsIn(['bookmarks', 'notes', 'prompts', 'skills', 'todos', 'all']) resource?: SnapshotResource;
  @IsOptional() @IsString() @MaxLength(255) label?: string;
}

/**
 * 快照恢复入口：只允许登录会话。API token 访问 /snapshots 在守卫层一律 403
 * （resourceForPath 不含 snapshots），防 AI 把恢复兜底也删了。
 */
@Controller('snapshots')
export class SnapshotsController {
  constructor(private snapshots: SnapshotsService) {}

  @Get() @RequireAuth()
  async list(@CurrentUser() me: User) {
    return { snapshots: await this.snapshots.list(me) };
  }

  @Post() @RequireAuth()
  capture(@CurrentUser() me: User, @Body() dto: CaptureSnapshotDto) {
    return this.snapshots.capture(me, dto.resource ?? 'all', dto.label ?? '手动快照', null);
  }

  @Post(':id/restore') @RequireAuth() @HttpCode(200)
  restore(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) {
    return this.snapshots.restore(me, id);
  }

  @Delete(':id') @RequireAuth()
  remove(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) {
    return this.snapshots.remove(me, id);
  }
}
