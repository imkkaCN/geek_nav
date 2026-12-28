import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { CurrentUser, RequireAuth } from '../common/auth.guard';
import { User } from '../entities';
import { AssistantService } from './assistant.service';
import * as D from './dto';

/**
 * 内置 AI 助手：只允许登录会话（API token 路径不在五类 scope 内，守卫自动 403）。
 * 配置只回掩码；对话写操作走待确认动作，确认接口才真正写入。
 */
@Controller('ai-assistant')
export class AssistantController {
  constructor(private assistant: AssistantService) {}

  @Get('config') @RequireAuth()
  getConfig(@CurrentUser() me: User) { return this.assistant.getConfig(me); }

  @Put('config') @RequireAuth()
  saveConfig(@CurrentUser() me: User, @Body() dto: D.SaveAiConfigDto) {
    return this.assistant.saveConfig(me, dto);
  }

  @Delete('config') @RequireAuth()
  deleteConfig(@CurrentUser() me: User) { return this.assistant.deleteConfig(me); }

  @Post('config/test') @RequireAuth() @HttpCode(200)
  testConfig(@CurrentUser() me: User, @Body() dto: D.TestAiConfigDto) {
    return this.assistant.testConfig(me, dto ?? {});
  }

  @Post('chat') @RequireAuth() @HttpCode(200)
  chat(@CurrentUser() me: User, @Body() dto: D.AiChatDto) {
    return this.assistant.chat(me, dto);
  }

  @Post('actions/:id/confirm') @RequireAuth() @HttpCode(200)
  confirm(@CurrentUser() me: User, @Param('id') id: string) {
    return this.assistant.confirmAction(me, id);
  }

  @Post('actions/:id/cancel') @RequireAuth() @HttpCode(200)
  cancel(@CurrentUser() me: User, @Param('id') id: string) {
    return this.assistant.cancelAction(me, id);
  }
}
