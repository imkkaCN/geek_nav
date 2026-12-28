import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { makeZip } from '../common/zip';
import { ContentKind, ContentService } from './content.service';
import * as D from './dto';
import { ApiTokenName, CurrentUser, RequireAuth, ViaApiToken } from '../common/auth.guard';
import { SnapshotsService, SnapshotResource } from '../snapshots/snapshots.service';
import { User } from '../entities';

/**
 * prompts / skills / notes / todos 四组同构路由：
 * GET 列表（访客只看公共，?q= 搜索）/ GET :id / POST / PATCH :id / DELETE :id
 * POST reorder / POST :id/hide / DELETE :id/hide（个人隐藏公共）
 * 列表响应 { prompts: [...] } 等复数键；单条/创建/更新直接返回实体。
 */
@Controller()
export class ContentController {
  constructor(private content: ContentService, private snapshots: SnapshotsService) {}
  /** 批量写入：幂等键去重 + 写前自动快照（整理错了可恢复） */
  private batch<T>(me: User, resource: SnapshotResource, label: string,
    key: string | undefined, tokenName: string | null, fn: () => Promise<T>) {
    return this.snapshots.runIdempotent(me, key, `/${resource}/import`, async () => {
      await this.snapshots.capture(me, resource, label, tokenName);
      return fn();
    });
  }
  /** token 删除/排序前快照（单条小写不快照，删除与批量整理必须） */
  private async guardWrite<T>(me: User, resource: SnapshotResource, label: string,
    via: boolean, tokenName: string | null, fn: () => Promise<T>) {
    if (via) await this.snapshots.capture(me, resource, label, tokenName);
    return fn();
  }
  private async list(kind: ContentKind, key: string, me: User | null, q?: string) {
    return { [key]: await this.content.list(kind, me, q) };
  }

  /**
   * GeekNav Skill 公开下载（不含任何密钥）：AI 工具一句话自装用。
   * 源文件 skills/geeknav/（容器内 /app/skills/geeknav，Dockerfile COPY；SKILL_DIR 可覆盖）。
   */
  @Get('downloads/geeknav-skill.zip')
  downloadSkill(@Res() res: any) {
    const dirs = [
      process.env.SKILL_DIR,
      join(__dirname, '..', '..', 'skills', 'geeknav'),
      join(__dirname, '..', '..', '..', '..', 'skills', 'geeknav'),
      join(process.cwd(), 'skills', 'geeknav'),
      join(process.cwd(), '..', '..', 'skills', 'geeknav'),
    ].filter(Boolean) as string[];
    const dir = dirs.find((d) => existsSync(join(d, 'SKILL.md')) && existsSync(join(d, 'scripts', 'geeknav.py')));
    if (!dir) {
      res.status(404).json({ code: 'SKILL_NOT_FOUND', message: 'Skill 文件不存在（部署缺失 skills/geeknav）' });
      return;
    }
    const zip = makeZip([
      { name: 'geeknav/SKILL.md', data: readFileSync(join(dir, 'SKILL.md')) },
      { name: 'geeknav/scripts/geeknav.py', data: readFileSync(join(dir, 'scripts', 'geeknav.py')) },
    ]);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="geeknav-skill.zip"');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(zip);
  }

  @Get('prompts') listPrompts(@CurrentUser() me: User | null, @Query('q') q?: string) { return this.list('prompt', 'prompts', me, q); }
  @Post('prompts/reorder') @RequireAuth() @HttpCode(200) reorderPrompts(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Body() dto: D.ContentReorderDto) { return this.guardWrite(me, 'prompts', '批量排序提示词', via, tn, () => this.content.reorder('prompt', me, dto.entries, via)); }
  @Post('prompts/import') @RequireAuth() @HttpCode(200) importPrompts(@CurrentUser() me: User, @ApiTokenName() tn: string | null, @Headers('idempotency-key') key: string | undefined, @Body() dto: D.ImportPromptsDto) { return this.batch(me, 'prompts', `批量导入提示词 ${dto.entries.length} 条`, key ?? dto.batch_id, tn, () => this.content.importContent('prompt', me, dto.entries as any)); }
  @Get('prompts/:id') getPrompt(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number) { return this.content.get('prompt', me, id); }
  @Post('prompts') @RequireAuth() createPrompt(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Body() dto: D.CreatePromptDto) { return this.content.create('prompt', me, dto, via); }
  @Patch('prompts/:id') @RequireAuth() updatePrompt(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdatePromptDto) { return this.content.update('prompt', me, id, dto, via); }
  @Delete('prompts/:id') @RequireAuth() deletePrompt(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number) { return this.guardWrite(me, 'prompts', '删除提示词 #' + id, via, tn, () => this.content.remove('prompt', me, id, via)); }
  @Post('prompts/:id/hide') @RequireAuth() @HttpCode(200) hidePrompt(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('prompt', me, id, true); }
  @Delete('prompts/:id/hide') @RequireAuth() unhidePrompt(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('prompt', me, id, false); }

  @Get('skills') listSkills(@CurrentUser() me: User | null, @Query('q') q?: string) { return this.list('skill', 'skills', me, q); }
  @Post('skills/reorder') @RequireAuth() @HttpCode(200) reorderSkills(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Body() dto: D.ContentReorderDto) { return this.guardWrite(me, 'skills', '批量排序Skill', via, tn, () => this.content.reorder('skill', me, dto.entries, via)); }
  @Post('skills/import') @RequireAuth() @HttpCode(200) importSkills(@CurrentUser() me: User, @ApiTokenName() tn: string | null, @Headers('idempotency-key') key: string | undefined, @Body() dto: D.ImportSkillsDto) { return this.batch(me, 'skills', `批量导入 Skill ${dto.entries.length} 条`, key ?? dto.batch_id, tn, () => this.content.importContent('skill', me, dto.entries as any)); }
  /** Skill 导入预览（粘贴/链接/zip，不写库）；确认走 POST skills/import（快照+幂等） */
  @Post('skills/import/preview') @RequireAuth() @HttpCode(200) previewSkillImport(@CurrentUser() me: User, @Body() dto: D.SkillImportPreviewDto) { return this.content.previewSkillImport(me, dto); }
  /** 检查开源来源更新（只读）；确认更新前自动快照 */
  @Post('skills/:id/check-update') @RequireAuth() @HttpCode(200) checkSkillUpdate(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.checkSkillUpdate(me, id); }
  @Post('skills/:id/apply-update') @RequireAuth() @HttpCode(200) async applySkillUpdate(@CurrentUser() me: User, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number, @Body() dto: D.SkillApplyUpdateDto) {
    await this.snapshots.capture(me, 'skills', `更新 Skill #${id}（${dto.mode === 'save-as' ? '另存上游版' : '覆盖'}）`, tn);
    return this.content.applySkillUpdate(me, id, dto.mode);
  }
  @Get('skills/:id/export.md') async exportSkillMd(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number, @Res() res: any) {
    const { slug, md } = await this.content.exportSkill(me, id);
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}-SKILL.md"`);
    res.send(md);
  }
  @Get('skills/:id/export.zip') async exportSkillZip(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number, @Res() res: any) {
    const { slug, md, sourceNote, files } = await this.content.exportSkill(me, id);
    const entries = [{ name: `${slug}/SKILL.md`, data: Buffer.from(md, 'utf8') }];
    for (const f of files) entries.push({ name: `${slug}/${f.path}`, data: Buffer.from(f.content, 'utf8') });
    if (sourceNote) entries.push({ name: `${slug}/SOURCE.md`, data: Buffer.from(sourceNote, 'utf8') });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}-skill.zip"`);
    res.send(makeZip(entries));
  }
  /** 整包文件树/源码（私有存储，owner 校验；源码只展示不执行） */
  @Get('skills/:id/files') listSkillFiles(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number) { return this.content.listSkillFiles(me, id); }
  @Get('skills/:id/files/content') getSkillFile(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number, @Query('path') path: string) { return this.content.getSkillFile(me, id, path ?? ''); }
  @Get('skills/:id') getSkill(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number) { return this.content.get('skill', me, id); }
  @Post('skills') @RequireAuth() async createSkill(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Body() dto: D.CreateSkillDto) {
    if (dto.files?.length) await this.snapshots.capture(me, 'skills', '新建 Skill（带整包）前快照', tn);
    return this.content.create('skill', me, dto, via);
  }
  @Patch('skills/:id') @RequireAuth() async updateSkill(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateSkillDto) {
    if (dto.files?.length) await this.snapshots.capture(me, 'skills', `编辑 Skill #${id} 整包前快照`, tn);
    return this.content.update('skill', me, id, dto, via);
  }
  @Delete('skills/:id') @RequireAuth() deleteSkill(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number) { return this.guardWrite(me, 'skills', '删除Skill #' + id, via, tn, () => this.content.remove('skill', me, id, via)); }
  @Post('skills/:id/hide') @RequireAuth() @HttpCode(200) hideSkill(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('skill', me, id, true); }
  @Delete('skills/:id/hide') @RequireAuth() unhideSkill(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('skill', me, id, false); }

  // 知识库：列表默认摘要，full=1 全文（备份导出）；分类/导入路由必须在 notes/:id 之前
  @Get('notes') async listNotes(@CurrentUser() me: User | null, @Query('q') q?: string,
    @Query('categoryId') categoryId?: string, @Query('tag') tag?: string, @Query('full') full?: string) {
    return { notes: await this.content.listNotes(me, { q, categoryId, tag, full: full === '1' }) };
  }
  @Post('notes/reorder') @RequireAuth() @HttpCode(200) reorderNotes(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Body() dto: D.ContentReorderDto) { return this.guardWrite(me, 'notes', '批量排序知识库', via, tn, () => this.content.reorder('note', me, dto.entries, via)); }
  @Post('notes/import') @RequireAuth() @HttpCode(200) importNotes(@CurrentUser() me: User, @ApiTokenName() tn: string | null, @Headers('idempotency-key') key: string | undefined, @Body() dto: D.ImportNotesDto) { return this.batch(me, 'notes', `批量导入知识库 ${dto.entries.length} 条`, key ?? dto.batch_id, tn, () => this.content.importNotes(me, dto.entries as any)); }
  @Get('notes/categories') @RequireAuth() async listNoteCategories(@CurrentUser() me: User) {
    return { categories: await this.content.listCategories(me) };
  }
  @Post('notes/categories') @RequireAuth() createNoteCategory(@CurrentUser() me: User, @Body() dto: D.CreateNoteCategoryDto) { return this.content.createCategory(me, dto); }
  @Patch('notes/categories/:id') @RequireAuth() updateNoteCategory(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateNoteCategoryDto) { return this.content.updateCategory(me, id, dto); }
  @Delete('notes/categories/:id') @RequireAuth() deleteNoteCategory(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.removeCategory(me, id); }
  @Get('notes/:id') getNote(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number) { return this.content.get('note', me, id); }
  @Post('notes') @RequireAuth() createNote(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Body() dto: D.CreateNoteDto) { return this.content.create('note', me, dto, via); }
  @Patch('notes/:id') @RequireAuth() updateNote(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateNoteDto) { return this.content.update('note', me, id, dto, via); }
  @Delete('notes/:id') @RequireAuth() deleteNote(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number) { return this.guardWrite(me, 'notes', '删除知识库 #' + id, via, tn, () => this.content.remove('note', me, id, via)); }
  @Post('notes/:id/hide') @RequireAuth() @HttpCode(200) hideNote(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('note', me, id, true); }
  @Delete('notes/:id/hide') @RequireAuth() unhideNote(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('note', me, id, false); }

  // API token 管理：只能会话登录操作，token 本身访问这里会被守卫拒绝（防自我增殖）
  @Get('api-tokens') @RequireAuth() async listApiTokens(@CurrentUser() me: User) {
    return { tokens: await this.content.listApiTokens(me) };
  }
  @Post('api-tokens') @RequireAuth() createApiToken(@CurrentUser() me: User, @Body() dto: D.CreateApiTokenDto) { return this.content.createApiToken(me, dto); }
  @Delete('api-tokens/:id') @RequireAuth() revokeApiToken(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.revokeApiToken(me, id); }

  @Get('todos') listTodos(@CurrentUser() me: User | null, @Query('q') q?: string) { return this.list('todo', 'todos', me, q); }
  @Post('todos/reorder') @RequireAuth() @HttpCode(200) reorderTodos(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Body() dto: D.ContentReorderDto) { return this.guardWrite(me, 'todos', '批量排序待办', via, tn, () => this.content.reorder('todo', me, dto.entries, via)); }
  @Post('todos/import') @RequireAuth() @HttpCode(200) importTodos(@CurrentUser() me: User, @ApiTokenName() tn: string | null, @Headers('idempotency-key') key: string | undefined, @Body() dto: D.ImportTodosDto) { return this.batch(me, 'todos', `批量导入待办 ${dto.entries.length} 条`, key ?? dto.batch_id, tn, () => this.content.importContent('todo', me, dto.entries as any)); }
  @Get('todos/:id') getTodo(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number) { return this.content.get('todo', me, id); }
  @Post('todos') @RequireAuth() createTodo(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Body() dto: D.CreateTodoDto) { return this.content.create('todo', me, dto, via); }
  @Patch('todos/:id') @RequireAuth() updateTodo(@CurrentUser() me: User, @ViaApiToken() via: boolean, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateTodoDto) { return this.content.update('todo', me, id, dto, via); }
  @Delete('todos/:id') @RequireAuth() deleteTodo(@CurrentUser() me: User, @ViaApiToken() via: boolean, @ApiTokenName() tn: string | null, @Param('id', ParseIntPipe) id: number) { return this.guardWrite(me, 'todos', '删除待办 #' + id, via, tn, () => this.content.remove('todo', me, id, via)); }
  @Post('todos/:id/hide') @RequireAuth() @HttpCode(200) hideTodo(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('todo', me, id, true); }
  @Delete('todos/:id/hide') @RequireAuth() unhideTodo(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('todo', me, id, false); }
}
