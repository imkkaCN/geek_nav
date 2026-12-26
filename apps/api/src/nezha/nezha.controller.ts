import { Body, Controller, Delete, Get, GoneException, Header, HttpCode, Param, ParseIntPipe, Patch, Post, Put } from '@nestjs/common';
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
  @Get('status-slug') async statusSlug(@CurrentUser() me: User) { return { slug: await this.nezha.ensureStatusSlug(me) }; }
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

/**
 * 个人公开服务状态（免登录，用户隔离）：/api/status/<slug> 明细、
 * /api/status/<slug>/badge(.svg) 徽章。只含该用户主动公开的服务，
 * 可跨站嵌入博客页脚，故放开 CORS 且允许短缓存（30s）。
 * 无 slug 的全局接口已下线（410），避免跨用户汇总。
 */
@Controller('status')
export class PublicStatusController {
  constructor(private nezha: NezhaService) {}

  @Get()
  gone() { throw new GoneException('请使用个人状态页 /status/<slug>'); }
  @Get('badge')
  goneBadge() { throw new GoneException('请使用个人徽章 /api/status/<slug>/badge'); }
  @Get('badge.svg')
  goneBadgeSvg() { throw new GoneException('请使用个人徽章 /api/status/<slug>/badge.svg'); }

  @Get(':slug')
  @Header('Access-Control-Allow-Origin', '*')
  @Header('Cache-Control', 'public, max-age=30')
  status(@Param('slug') slug: string) { return this.nezha.publicStatus(slug); }

  @Get(':slug/badge')
  @Header('Access-Control-Allow-Origin', '*')
  @Header('Cache-Control', 'public, max-age=30')
  badge(@Param('slug') slug: string) { return this.nezha.publicBadge(slug); }

  /** SVG 徽章（无 JS）：博客等会过滤 <script> 的页脚用 <img> 嵌入。
   *  badge-img 为无后缀别名：CDN 常按 .svg 静态扩展名长缓存（ESA 1 小时），
   *  状态变化不及时，嵌入代码默认用 badge-img 走 30s 短缓存。 */
  @Get([':slug/badge.svg', ':slug/badge-img'])
  @Header('Access-Control-Allow-Origin', '*')
  @Header('Cache-Control', 'public, max-age=30')
  @Header('Content-Type', 'image/svg+xml; charset=utf-8')
  async badgeSvg(@Param('slug') slug: string) {
    const b = await this.nezha.publicBadge(slug);
    const color = b.overall === 'up' ? '#22c55e' : b.overall === 'partial' ? '#f59e0b' : b.overall === 'down' ? '#ef4444' : '#999999';
    const label = b.label.replace(/[<>&"]/g, '');
    const width = 24 + label.length * 13;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${label}"><circle cx="6" cy="10" r="4" fill="${color}"/><text x="16" y="14" font-family="system-ui,-apple-system,'PingFang SC','Microsoft YaHei',sans-serif" font-size="13" fill="${color}">${label}</text></svg>`;
  }
}
