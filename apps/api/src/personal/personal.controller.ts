import {
  Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put,
  Res, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { ArrayMaxSize, IsArray, IsInt, IsObject, IsString, MaxLength } from 'class-validator';
import { Type } from 'class-transformer';
import { User } from '../entities';
import { CurrentUser, RequireAuth, Roles } from '../common/auth.guard';
import { PersonalService, WALLPAPER_MAX_BYTES } from './personal.service';
import { fetchWeather, isPrivateIp } from './weather';
import { fetchHitokoto } from './hitokoto';
import { Query, Req } from '@nestjs/common';
import type { Request } from 'express';

class PrefsDto { @IsObject() prefs: Record<string, unknown>; }
class ItemRefDto { @IsInt() itemId: number; }
class PinsReplaceDto {
  @IsArray() @ArrayMaxSize(100) @Type(() => Number) @IsInt({ each: true }) itemIds: number[];
}
class MetaDto { @IsString() @MaxLength(500) value: string; }

/**
 * 个人数据接口（第六阶段）：
 * - /users/me/prefs|pins|recent|clicks|wallpaper：登录隔离，只动自己的。
 * - /site-meta：读公开（站点标题等），写/删仅管理员。
 */
@Controller()
export class PersonalController {
  constructor(private svc: PersonalService) {}

  @Get('users/me/prefs') @RequireAuth()
  getPrefs(@CurrentUser() me: User) { return this.svc.getPrefs(me); }
  @Patch('users/me/prefs') @RequireAuth()
  patchPrefs(@CurrentUser() me: User, @Body() dto: PrefsDto) { return this.svc.updatePrefs(me, dto.prefs); }
  @Put('users/me/prefs') @RequireAuth()
  putPrefs(@CurrentUser() me: User, @Body() dto: PrefsDto) { return this.svc.updatePrefs(me, dto.prefs); }

  @Get('users/me/pins') @RequireAuth()
  listPins(@CurrentUser() me: User) { return this.svc.listPins(me); }
  @Post('users/me/pins') @RequireAuth() @HttpCode(200)
  addPin(@CurrentUser() me: User, @Body() dto: ItemRefDto) { return this.svc.addPin(me, dto.itemId); }
  @Put('users/me/pins') @RequireAuth()
  replacePins(@CurrentUser() me: User, @Body() dto: PinsReplaceDto) { return this.svc.replacePins(me, dto.itemIds); }
  @Delete('users/me/pins/:itemId') @RequireAuth()
  removePin(@CurrentUser() me: User, @Param('itemId', ParseIntPipe) itemId: number) {
    return this.svc.removePin(me, itemId);
  }

  @Get('users/me/recent') @RequireAuth()
  listRecent(@CurrentUser() me: User) { return this.svc.listRecent(me); }
  @Post('users/me/recent') @RequireAuth() @HttpCode(200)
  touchRecent(@CurrentUser() me: User, @Body() dto: ItemRefDto) { return this.svc.touchRecent(me, dto.itemId); }
  @Delete('users/me/recent/:itemId') @RequireAuth()
  removeRecent(@CurrentUser() me: User, @Param('itemId', ParseIntPipe) itemId: number) {
    return this.svc.removeRecent(me, itemId);
  }
  @Delete('users/me/recent') @RequireAuth()
  clearRecent(@CurrentUser() me: User) { return this.svc.clearRecent(me); }

  @Get('users/me/clicks') @RequireAuth()
  listClicks(@CurrentUser() me: User) { return this.svc.listClicks(me); }
  @Post('users/me/clicks') @RequireAuth() @HttpCode(200)
  recordClick(@CurrentUser() me: User, @Body() dto: ItemRefDto) { return this.svc.recordClick(me, dto.itemId); }
  @Delete('users/me/clicks') @RequireAuth()
  clearClicks(@CurrentUser() me: User) { return this.svc.clearClicks(me); }

  /** 壁纸上传（multipart file，≤5MB，魔数校验）；成功后 prefs 自动切 custom。 */
  @Post('users/me/wallpaper') @RequireAuth() @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: WALLPAPER_MAX_BYTES, files: 1 } }))
  uploadWallpaper(@CurrentUser() me: User, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.svc.uploadWallpaper(me, file);
  }
  @Delete('users/me/wallpaper') @RequireAuth()
  removeWallpaper(@CurrentUser() me: User) { return this.svc.removeWallpaper(me); }
  /** 自己的壁纸图片（需登录，同源 img 带 cookie；?v= 版本失效缓存） */
  @Get('users/me/wallpaper') @RequireAuth()
  async myWallpaper(@CurrentUser() me: User, @Res() res: Response) {
    return this.sendWallpaper(me.id, res);
  }
  @Get('users/:id/wallpaper') @RequireAuth()
  async userWallpaper(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    return this.sendWallpaper(id, res);
  }
  private async sendWallpaper(userId: number, res: Response) {
    const { mime, data, updatedAt } = await this.svc.getWallpaper(userId);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', data.length);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Last-Modified', new Date(updatedAt).toUTCString());
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(data);
  }

  /** 天气（公开，现网同形）：?lat=&lon=&place=（浏览器定位）/ ?ip=1（IP 兜底）/ ?city=北京 */
  @Get('weather')
  weather(@Req() req: Request, @Query('city') city?: string, @Query('lat') lat?: string,
    @Query('lon') lon?: string, @Query('place') place?: string, @Query('ip') ip?: string) {
    // 经 CDN/反向代理回源且未开 TRUST_PROXY 时 req.ip 是回源私网地址；
    // 天气 IP 兜底读转发头里第一个公网 IP（伪造也只是改自己看到的城市，无风险）
    const forwarded = [req.headers['cf-connecting-ip'], req.headers['x-real-ip'],
      req.headers['x-forwarded-for']].flatMap((h) => String(h ?? '').split(','))
      .map((s) => s.trim()).find((s) => s && !isPrivateIp(s));
    return fetchWeather(city, lat != null ? Number(lat) : undefined,
      lon != null ? Number(lon) : undefined, place, ip ? (forwarded ?? req.ip ?? '') : undefined);
  }

  /** 每日一言（公开）：开关/API 由管理员在站点设置配置（site-meta），失败本地兜底。 */
  @Get('hitokoto')
  async hitokoto() { return fetchHitokoto((await this.svc.getMeta()).meta); }

  @Get('site-meta')
  getMeta() { return this.svc.getMeta(); }
  @Get('site-meta/:key')
  getMetaKey(@Param('key') key: string) { return this.svc.getMetaKey(key); }
  @Post('site-meta/icon/upload') @Roles('admin') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } }))
  uploadIcon(@UploadedFile() file: Express.Multer.File | undefined) {
    return this.svc.uploadSiteIcon('icon', file);
  }
  @Post('site-meta/favicon/upload') @Roles('admin') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } }))
  uploadFavicon(@UploadedFile() file: Express.Multer.File | undefined) {
    return this.svc.uploadSiteIcon('favicon', file);
  }
  @Put('site-meta/:key') @Roles('admin')
  setMeta(@Param('key') key: string, @Body() dto: MetaDto) { return this.svc.setMeta(key, dto.value); }
  @Patch('site-meta/:key') @Roles('admin')
  patchMeta(@Param('key') key: string, @Body() dto: MetaDto) { return this.svc.setMeta(key, dto.value); }
  @Delete('site-meta/:key') @Roles('admin')
  deleteMeta(@Param('key') key: string) { return this.svc.deleteMeta(key); }
}
