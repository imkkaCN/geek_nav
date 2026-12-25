import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put } from '@nestjs/common';
import { NezhaService } from './nezha.service';
import {
  CreateChannelDto, CreateServiceDto, UpdateAlertConfigDto, UpdateChannelDto, UpdateServiceDto,
  UpsertBindingDto,
} from './dto';
import { CurrentUser, RequireAuth } from '../common/auth.guard';
import { User } from '../entities';

/** 监控接口：全部登录 + 用户隔离（service 层按 user_id 过滤，他人资源 404）。 */
@Controller('nezha')
@RequireAuth()
export class NezhaController {
  constructor(private nezha: NezhaService) {}

  // 服务监控
  @Get('services') listServices(@CurrentUser() me: User) { return this.nezha.listServices(me); }
  @Post('services') createService(@CurrentUser() me: User, @Body() dto: CreateServiceDto) { return this.nezha.createService(me, dto); }
  @Patch('services/:id') updateService(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateServiceDto) { return this.nezha.updateService(me, id, dto); }
  @Delete('services/:id') removeService(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nezha.removeService(me, id); }
  @Post('services/:id/check') @HttpCode(200) checkService(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nezha.checkService(me, id); }

  // 通知渠道（scope 区分服务器/服务告警）
  @Get('channels') listChannels(@CurrentUser() me: User) { return this.nezha.listChannels(me); }
  @Post('channels') createChannel(@CurrentUser() me: User, @Body() dto: CreateChannelDto) { return this.nezha.createChannel(me, dto); }
  @Patch('channels/:id') updateChannel(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateChannelDto) { return this.nezha.updateChannel(me, id, dto); }
  @Delete('channels/:id') removeChannel(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nezha.removeChannel(me, id); }
  @Post('channels/:id/test') @HttpCode(200) testChannel(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nezha.testChannel(me, id); }

  // 单项告警绑定（服务器/服务/容器各自选通道+规则，无绑定走全局+scope）
  @Get('bindings') listBindings(@CurrentUser() me: User) { return this.nezha.listBindings(me); }
  @Put('bindings') upsertBinding(@CurrentUser() me: User, @Body() dto: UpsertBindingDto) { return this.nezha.upsertBinding(me, dto); }
  @Delete('bindings/:id') removeBinding(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.nezha.removeBinding(me, id); }

  // 告警配置（服务器阈值/离线 + 服务 down/SSL 到期）
  @Get('alert-config') getAlertConfig(@CurrentUser() me: User) { return this.nezha.getAlertConfig(me); }
  @Put('alert-config') putAlertConfig(@CurrentUser() me: User, @Body() dto: UpdateAlertConfigDto) { return this.nezha.putAlertConfig(me, dto); }
}
