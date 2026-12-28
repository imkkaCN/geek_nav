import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ContentKind, ContentService } from './content.service';
import * as D from './dto';
import { CurrentUser, RequireAuth } from '../common/auth.guard';
import { User } from '../entities';

/**
 * prompts / skills / notes / todos 四组同构路由：
 * GET 列表（访客只看公共，?q= 搜索）/ GET :id / POST / PATCH :id / DELETE :id
 * POST reorder / POST :id/hide / DELETE :id/hide（个人隐藏公共）
 * 列表响应 { prompts: [...] } 等复数键；单条/创建/更新直接返回实体。
 */
@Controller()
export class ContentController {
  constructor(private content: ContentService) {}
  private async list(kind: ContentKind, key: string, me: User | null, q?: string) {
    return { [key]: await this.content.list(kind, me, q) };
  }

  @Get('prompts') listPrompts(@CurrentUser() me: User | null, @Query('q') q?: string) { return this.list('prompt', 'prompts', me, q); }
  @Post('prompts/reorder') @RequireAuth() @HttpCode(200) reorderPrompts(@CurrentUser() me: User, @Body() dto: D.ContentReorderDto) { return this.content.reorder('prompt', me, dto.entries); }
  @Get('prompts/:id') getPrompt(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number) { return this.content.get('prompt', me, id); }
  @Post('prompts') @RequireAuth() createPrompt(@CurrentUser() me: User, @Body() dto: D.CreatePromptDto) { return this.content.create('prompt', me, dto); }
  @Patch('prompts/:id') @RequireAuth() updatePrompt(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdatePromptDto) { return this.content.update('prompt', me, id, dto); }
  @Delete('prompts/:id') @RequireAuth() deletePrompt(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.remove('prompt', me, id); }
  @Post('prompts/:id/hide') @RequireAuth() @HttpCode(200) hidePrompt(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('prompt', me, id, true); }
  @Delete('prompts/:id/hide') @RequireAuth() unhidePrompt(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('prompt', me, id, false); }

  @Get('skills') listSkills(@CurrentUser() me: User | null, @Query('q') q?: string) { return this.list('skill', 'skills', me, q); }
  @Post('skills/reorder') @RequireAuth() @HttpCode(200) reorderSkills(@CurrentUser() me: User, @Body() dto: D.ContentReorderDto) { return this.content.reorder('skill', me, dto.entries); }
  @Get('skills/:id') getSkill(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number) { return this.content.get('skill', me, id); }
  @Post('skills') @RequireAuth() createSkill(@CurrentUser() me: User, @Body() dto: D.CreateSkillDto) { return this.content.create('skill', me, dto); }
  @Patch('skills/:id') @RequireAuth() updateSkill(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateSkillDto) { return this.content.update('skill', me, id, dto); }
  @Delete('skills/:id') @RequireAuth() deleteSkill(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.remove('skill', me, id); }
  @Post('skills/:id/hide') @RequireAuth() @HttpCode(200) hideSkill(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('skill', me, id, true); }
  @Delete('skills/:id/hide') @RequireAuth() unhideSkill(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('skill', me, id, false); }

  // 知识库：列表默认摘要，full=1 全文（备份导出）；分类/导入路由必须在 notes/:id 之前
  @Get('notes') async listNotes(@CurrentUser() me: User | null, @Query('q') q?: string,
    @Query('categoryId') categoryId?: string, @Query('tag') tag?: string, @Query('full') full?: string) {
    return { notes: await this.content.listNotes(me, { q, categoryId, tag, full: full === '1' }) };
  }
  @Post('notes/reorder') @RequireAuth() @HttpCode(200) reorderNotes(@CurrentUser() me: User, @Body() dto: D.ContentReorderDto) { return this.content.reorder('note', me, dto.entries); }
  @Post('notes/import') @RequireAuth() @HttpCode(200) importNotes(@CurrentUser() me: User, @Body() dto: D.ImportNotesDto) { return this.content.importNotes(me, dto.entries as any); }
  @Get('notes/categories') @RequireAuth() async listNoteCategories(@CurrentUser() me: User) {
    return { categories: await this.content.listCategories(me) };
  }
  @Post('notes/categories') @RequireAuth() createNoteCategory(@CurrentUser() me: User, @Body() dto: D.CreateNoteCategoryDto) { return this.content.createCategory(me, dto); }
  @Patch('notes/categories/:id') @RequireAuth() updateNoteCategory(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateNoteCategoryDto) { return this.content.updateCategory(me, id, dto); }
  @Delete('notes/categories/:id') @RequireAuth() deleteNoteCategory(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.removeCategory(me, id); }
  @Get('notes/:id') getNote(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number) { return this.content.get('note', me, id); }
  @Post('notes') @RequireAuth() createNote(@CurrentUser() me: User, @Body() dto: D.CreateNoteDto) { return this.content.create('note', me, dto); }
  @Patch('notes/:id') @RequireAuth() updateNote(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateNoteDto) { return this.content.update('note', me, id, dto); }
  @Delete('notes/:id') @RequireAuth() deleteNote(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.remove('note', me, id); }
  @Post('notes/:id/hide') @RequireAuth() @HttpCode(200) hideNote(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('note', me, id, true); }
  @Delete('notes/:id/hide') @RequireAuth() unhideNote(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('note', me, id, false); }

  // API token 管理：只能会话登录操作，token 本身访问这里会被守卫拒绝（scope 只限 notes）
  @Get('api-tokens') @RequireAuth() async listApiTokens(@CurrentUser() me: User) {
    return { tokens: await this.content.listApiTokens(me) };
  }
  @Post('api-tokens') @RequireAuth() createApiToken(@CurrentUser() me: User, @Body() dto: D.CreateApiTokenDto) { return this.content.createApiToken(me, dto); }
  @Delete('api-tokens/:id') @RequireAuth() revokeApiToken(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.revokeApiToken(me, id); }

  @Get('todos') listTodos(@CurrentUser() me: User | null, @Query('q') q?: string) { return this.list('todo', 'todos', me, q); }
  @Post('todos/reorder') @RequireAuth() @HttpCode(200) reorderTodos(@CurrentUser() me: User, @Body() dto: D.ContentReorderDto) { return this.content.reorder('todo', me, dto.entries); }
  @Get('todos/:id') getTodo(@CurrentUser() me: User | null, @Param('id', ParseIntPipe) id: number) { return this.content.get('todo', me, id); }
  @Post('todos') @RequireAuth() createTodo(@CurrentUser() me: User, @Body() dto: D.CreateTodoDto) { return this.content.create('todo', me, dto); }
  @Patch('todos/:id') @RequireAuth() updateTodo(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: D.UpdateTodoDto) { return this.content.update('todo', me, id, dto); }
  @Delete('todos/:id') @RequireAuth() deleteTodo(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.remove('todo', me, id); }
  @Post('todos/:id/hide') @RequireAuth() @HttpCode(200) hideTodo(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('todo', me, id, true); }
  @Delete('todos/:id/hide') @RequireAuth() unhideTodo(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.content.setHidden('todo', me, id, false); }
}
