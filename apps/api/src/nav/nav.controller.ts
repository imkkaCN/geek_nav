import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { NavService } from './nav.service';
import * as D from './dto';
import { CurrentUser, RequireAuth } from '../common/auth.guard';
import { User } from '../entities';

@Controller()
export class NavController {
  constructor(private nav: NavService) {}

  @Get('groups') list(@CurrentUser() me: User | null) { return this.nav.listGroups(me); }
  @Post('groups') @RequireAuth() createGroup(@CurrentUser() me: User, @Body() dto: D.CreateGroupDto) { return this.nav.createGroup(me, dto); }
  @Post('groups/reorder') @RequireAuth() @HttpCode(200) reorderGroups(@CurrentUser() me: User, @Body() dto: D.ReorderDto) { return this.nav.reorderGroups(me, dto.entries); }
  @Patch('groups/:id') @RequireAuth() updateGroup(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateGroupDto) { return this.nav.updateGroup(me, id, dto); }
  @Delete('groups/:id') @RequireAuth() deleteGroup(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.deleteGroup(me, id); }
  @Post('groups/:id/hide') @RequireAuth() @HttpCode(200) hideGroup(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.setHidden(me, 'group', id, true); }
  @Delete('groups/:id/hide') @RequireAuth() unhideGroup(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.setHidden(me, 'group', id, false); }

  @Post('items') @RequireAuth() createItem(@CurrentUser() me: User, @Body() dto: D.CreateItemDto) { return this.nav.createItem(me, dto); }
  /** 批量导入一片（书签/备份）：前端分片调用驱动进度条；只验 URL 格式，不探活 */
  @Post('nav/import') @RequireAuth() @HttpCode(200) importNav(@CurrentUser() me: User, @Body() dto: D.ImportNavDto) { return this.nav.importNav(me, dto); }
  @Post('items/reorder') @RequireAuth() @HttpCode(200) reorderItems(@CurrentUser() me: User, @Body() dto: D.ReorderDto) { return this.nav.reorderItems(me, dto.entries); }
  @Patch('items/:id') @RequireAuth() updateItem(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateItemDto) { return this.nav.updateItem(me, id, dto); }
  @Delete('items/:id') @RequireAuth() deleteItem(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.deleteItem(me, id); }
  @Post('items/:id/hide') @RequireAuth() @HttpCode(200) hideItem(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.setHidden(me, 'item', id, true); }
  @Delete('items/:id/hide') @RequireAuth() unhideItem(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.setHidden(me, 'item', id, false); }

  @Post('items/status') @HttpCode(200) itemStatus(@CurrentUser() me: User | null, @Body() dto: D.ItemStatusDto) { return this.nav.itemStatus(me, dto); }
  @Post('folders') @RequireAuth() createFolder(@CurrentUser() me: User, @Body() dto: D.CreateFolderDto) { return this.nav.createFolder(me, dto); }
  @Post('folders/reorder') @RequireAuth() @HttpCode(200) reorderFolders(@CurrentUser() me: User, @Body() dto: D.ReorderDto) { return this.nav.reorderFolders(me, dto.entries); }
  @Patch('folders/:id') @RequireAuth() updateFolder(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateFolderDto) { return this.nav.updateFolder(me, id, dto); }
  @Delete('folders/:id') @RequireAuth() dissolve(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.dissolveFolder(me, id); }
  @Post('folders/:id/items') @RequireAuth() @HttpCode(200) addToFolder(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: D.FolderAddItemDto) { return this.nav.addItemToFolder(me, id, dto.itemId); }
  @Delete('folders/:id/items/:itemId') @RequireAuth() removeFromFolder(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Param('itemId', ParseIntPipe) itemId: number) { return this.nav.removeItemFromFolder(me, id, itemId); }
  @Post('folders/:id/reorder') @RequireAuth() @HttpCode(200) reorderFolder(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: D.ReorderDto) { return this.nav.reorderFolderItems(me, id, dto.entries); }
  @Post('folders/:id/hide') @RequireAuth() @HttpCode(200) hideFolder(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.setHidden(me, 'folder', id, true); }
  @Delete('folders/:id/hide') @RequireAuth() unhideFolder(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.setHidden(me, 'folder', id, false); }

  /** 分组/标签/文件夹图标上传（multipart file，≤2MB，魔数校验）；返回 /uploads/nav-icons/... 链接，保存时填入 icon/iconUrl。 */
  @Post('nav/icon/upload') @RequireAuth() @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } }))
  uploadIcon(@CurrentUser() me: User, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.nav.uploadIcon(me, file);
  }

  @Get('hidden') @RequireAuth() listHidden(@CurrentUser() me: User) { return this.nav.listHidden(me); }

  @Get('site-icon')
  async siteIcon(@CurrentUser() me: User | null, @Query('u') u: string, @Res() res: Response) {
    const found = await this.nav.siteIcon(me, u || '');
    if (!found) { res.status(404).set('Cache-Control', 'private, max-age=60').end(); return; }
    res.status(200).set({ 'Content-Type': found.type, 'Cache-Control': 'private, max-age=86400' }).end(found.buf);
  }
}
