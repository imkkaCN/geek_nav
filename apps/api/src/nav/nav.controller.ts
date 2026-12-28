import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { NavService } from './nav.service';
import * as D from './dto';
import { ApiTokenName, CurrentUser, RequireAuth, ViaApiToken } from '../common/auth.guard';
import { SnapshotsService } from '../snapshots/snapshots.service';
import { User } from '../entities';

@Controller()
export class NavController {
  constructor(private nav: NavService, private snapshots: SnapshotsService) {}
  /** 书签批量导入：幂等键去重 + 写前自动快照 */
  private batch<T>(me: User, label: string, key: string | undefined, tn: string | null, fn: () => Promise<T>) {
    return this.snapshots.runIdempotent(me, key, '/bookmarks/import', async () => {
      await this.snapshots.capture(me, 'bookmarks', label, tn);
      return fn();
    });
  }
  /** token 删除/批量整理前快照 */
  private async guardWrite<T>(me: User, label: string, via: boolean, tn: string | null, fn: () => Promise<T>) {
    if (via) await this.snapshots.capture(me, 'bookmarks', label, tn);
    return fn();
  }

  @Get('groups') list(@CurrentUser() me: User | null) { return this.nav.listGroups(me); }
  @Post('groups') @RequireAuth() createGroup(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Body() dto: D.CreateGroupDto) { return this.nav.createGroup(me, dto, via); }
  @Post('groups/reorder') @RequireAuth() @HttpCode(200) reorderGroups(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Body() dto: D.ReorderDto) { return this.guardWrite(me, '批量排序分组', via, tn, () => this.nav.reorderGroups(me, dto.entries, via)); }
  @Patch('groups/:id') @RequireAuth() updateGroup(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateGroupDto) { return this.nav.updateGroup(me, id, dto, via); }
  @Delete('groups/:id') @RequireAuth() deleteGroup(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number) { return this.guardWrite(me, '删除分组 #' + id, via, tn, () => this.nav.deleteGroup(me, id, via)); }
  @Post('groups/:id/hide') @RequireAuth() @HttpCode(200) hideGroup(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.setHidden(me, 'group', id, true); }
  @Delete('groups/:id/hide') @RequireAuth() unhideGroup(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.setHidden(me, 'group', id, false); }

  @Get('items') searchItems(@CurrentUser() me: User | null, @Query('q') q?: string) { return this.nav.searchItems(me, q); }
  @Get('items/:id') getItem(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number) { return this.nav.getItemDetail(me, id); }
  @Post('items') @RequireAuth() createItem(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Body() dto: D.CreateItemDto) { return this.nav.createItem(me, dto, via); }
  /** 批量导入一片（书签/备份）：前端分片调用驱动进度条；只验 URL 格式，不探活 */
  @Post('nav/import') @RequireAuth() @HttpCode(200) importNav(@CurrentUser() me: User, @ApiTokenName() tn: string | null, @Headers('idempotency-key') key: string | undefined, @Body() dto: D.ImportNavDto) { return this.batch(me, `批量导入书签 ${dto.groups.length} 组`, key ?? dto.batch_id, tn, () => this.nav.importNav(me, dto)); }
  /** 扁平书签批量导入（AI 工具）：group/folderPath 自动建，同组同 URL 跳过 */
  @Post('bookmarks/import') @RequireAuth() @HttpCode(200) importBookmarks(@CurrentUser() me: User, @ApiTokenName() tn: string | null, @Headers('idempotency-key') key: string | undefined, @Body() dto: D.ImportBookmarksDto) { return this.batch(me, `批量导入书签 ${dto.entries.length} 条`, key ?? dto.batch_id, tn, () => this.nav.importBookmarks(me, dto.entries)); }
  @Post('items/reorder') @RequireAuth() @HttpCode(200) reorderItems(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Body() dto: D.ReorderDto) { return this.guardWrite(me, '批量排序书签', via, tn, () => this.nav.reorderItems(me, dto.entries, via)); }
  @Patch('items/:id') @RequireAuth() updateItem(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateItemDto) { return this.nav.updateItem(me, id, dto, via); }
  @Delete('items/:id') @RequireAuth() deleteItem(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number) { return this.guardWrite(me, '删除书签 #' + id, via, tn, () => this.nav.deleteItem(me, id, via)); }
  @Post('items/:id/hide') @RequireAuth() @HttpCode(200) hideItem(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.setHidden(me, 'item', id, true); }
  @Delete('items/:id/hide') @RequireAuth() unhideItem(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nav.setHidden(me, 'item', id, false); }

  @Post('items/status') @HttpCode(200) itemStatus(@CurrentUser() me: User | null, @Body() dto: D.ItemStatusDto) { return this.nav.itemStatus(me, dto); }
  @Post('folders') @RequireAuth() createFolder(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Body() dto: D.CreateFolderDto) { return this.nav.createFolder(me, dto, via); }
  @Post('folders/reorder') @RequireAuth() @HttpCode(200) reorderFolders(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Body() dto: D.ReorderDto) { return this.guardWrite(me, '批量排序文件夹', via, tn, () => this.nav.reorderFolders(me, dto.entries, via)); }
  @Patch('folders/:id') @RequireAuth() updateFolder(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateFolderDto) { return this.nav.updateFolder(me, id, dto, via); }
  @Delete('folders/:id') @RequireAuth() dissolve(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number) { return this.guardWrite(me, '解散文件夹 #' + id, via, tn, () => this.nav.dissolveFolder(me, id, via)); }
  @Post('folders/:id/to-group') @RequireAuth() @HttpCode(200) toGroup(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number) { return this.guardWrite(me, '文件夹转为分组 #' + id, via, tn, () => this.nav.folderToGroup(me, id, via)); }
  @Post('folders/:id/items') @RequireAuth() @HttpCode(200) addToFolder(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number, @Body() dto: D.FolderAddItemDto) { return this.guardWrite(me, '书签移入文件夹 #' + id, via, tn, () => this.nav.addItemToFolder(me, id, dto.itemId, via)); }
  @Delete('folders/:id/items/:itemId') @RequireAuth() removeFromFolder(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number, @Param('itemId', ParseIntPipe) itemId: number) { return this.guardWrite(me, '书签移出文件夹 #' + id, via, tn, () => this.nav.removeItemFromFolder(me, id, itemId, via)); }
  @Post('folders/:id/reorder') @RequireAuth() @HttpCode(200) reorderFolder(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number, @Body() dto: D.ReorderDto) { return this.guardWrite(me, '批量排序文件夹内书签', via, tn, () => this.nav.reorderFolderItems(me, id, dto.entries, via)); }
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
