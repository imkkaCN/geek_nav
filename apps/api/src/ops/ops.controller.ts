import {
  BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, ParseIntPipe, Post, Put, Query, Req, Res,
} from '@nestjs/common';
import { createReadStream, existsSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { CurrentUser, RequireAuth } from '../common/auth.guard';
import { OpsService } from './ops.service';
import { MonitorService } from './monitor.service';
import { RetentionService } from './retention.service';
import { AgentReportDto, ComposeCreateDto, UpdateRetentionDto, ComposeDeployDto, ComposeSaveDto, ComposeValidateDto, ContainerActionDto } from './dto';
import { CONTAINER_ID_RE } from './terminal.service';
import { User } from '../entities';

const optInt = (v?: string) => (v == null || v === '' ? undefined : parseInt(v, 10));
function containerId(v: string): string {
  if (!CONTAINER_ID_RE.test(v)) throw new BadRequestException('containerId 不合法');
  return v;
}
const clientIp = (req: any) => req?.ip ?? req?.socket?.remoteAddress ?? undefined;

/**
 * Docker/监控/终端路由。读接口 RequireAuth + 归属校验；
 * 写接口（容器启停重启、Compose 部署）默认禁用+confirm+审计（见 ops.service）；
 * agent 上报无会话，靠 x-agent-token / Authorization: Bearer 鉴权（哈希比对）。
 */
@Controller()
export class OpsController {
  constructor(private ops: OpsService, private monitor: MonitorService, private retention: RetentionService) {}

  // ---- Docker 只读 ----
  @Get('docker/containers') @RequireAuth()
  containers(@CurrentUser() me: User, @Query('serverId') serverId?: string) {
    return this.ops.dockerList(me, 'containers', optInt(serverId));
  }
  @Get('docker/images') @RequireAuth()
  images(@CurrentUser() me: User, @Query('serverId') serverId?: string) {
    return this.ops.dockerList(me, 'images', optInt(serverId));
  }
  @Get('docker/volumes') @RequireAuth()
  volumes(@CurrentUser() me: User, @Query('serverId') serverId?: string) {
    return this.ops.dockerList(me, 'volumes', optInt(serverId));
  }
  @Get('docker/networks') @RequireAuth()
  networks(@CurrentUser() me: User, @Query('serverId') serverId?: string) {
    return this.ops.dockerList(me, 'networks', optInt(serverId));
  }
  @Get('docker/compose-stacks') @RequireAuth()
  composeStacks(@CurrentUser() me: User, @Query('serverId') serverId?: string) {
    return this.ops.composeStacks(me, optInt(serverId));
  }
  @Get('docker/version') @RequireAuth()
  version(@CurrentUser() me: User, @Query('serverId') serverId?: string) {
    return this.ops.dockerVersion(me, optInt(serverId));
  }
  @Get('docker/containers/:id') @RequireAuth()
  containerDetail(@CurrentUser() me: User, @Param('id') id: string, @Query('serverId') serverId?: string) {
    return this.ops.containerDetail(me, containerId(id), optInt(serverId));
  }
  @Get('docker/containers/:id/logs') @RequireAuth()
  containerLogs(
    @CurrentUser() me: User, @Param('id') id: string,
    @Query('serverId') serverId?: string, @Query('tail') tail?: string,
  ) {
    const n = Math.min(Math.max(optInt(tail) ?? 200, 1), 2000);
    return this.ops.containerLogs(me, containerId(id), optInt(serverId), n);
  }

  // ---- Docker 写操作骨架（默认禁用） ----
  @Post('docker/containers/:id/start') @RequireAuth() @HttpCode(200)
  start(@CurrentUser() me: User, @Param('id') id: string, @Body() dto: ContainerActionDto, @Req() req: any) {
    return this.ops.containerAction(me, containerId(id), 'start', dto, clientIp(req));
  }
  @Post('docker/containers/:id/stop') @RequireAuth() @HttpCode(200)
  stop(@CurrentUser() me: User, @Param('id') id: string, @Body() dto: ContainerActionDto, @Req() req: any) {
    return this.ops.containerAction(me, containerId(id), 'stop', dto, clientIp(req));
  }
  @Post('docker/containers/:id/restart') @RequireAuth() @HttpCode(200)
  restart(@CurrentUser() me: User, @Param('id') id: string, @Body() dto: ContainerActionDto, @Req() req: any) {
    return this.ops.containerAction(me, containerId(id), 'restart', dto, clientIp(req));
  }
  @Post('docker/compose-stacks/:id/deploy') @RequireAuth() @HttpCode(200)
  deploy(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: ComposeDeployDto, @Req() req: any) {
    return this.ops.composeDeploy(me, id, dto, clientIp(req));
  }
  // ---- Compose 编辑/新建（SSH 文件读写，写开关+confirm+审计） ----
  @Get('docker/compose-stacks/:id/files') @RequireAuth()
  composeFiles(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Query('serverId') serverId?: string) {
    return this.ops.composeFiles(me, id, optInt(serverId));
  }
  @Put('docker/compose-stacks/:id/files') @RequireAuth() @HttpCode(200)
  composeSave(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: ComposeSaveDto, @Req() req: any) {
    return this.ops.composeSave(me, id, dto, clientIp(req));
  }
  @Post('docker/compose-validate') @RequireAuth() @HttpCode(200)
  composeValidate(@CurrentUser() me: User, @Body() dto: ComposeValidateDto) {
    return this.ops.composeValidate(me, dto);
  }
  @Post('docker/compose-stacks') @RequireAuth() @HttpCode(200)
  composeCreate(@CurrentUser() me: User, @Body() dto: ComposeCreateDto, @Req() req: any) {
    return this.ops.composeCreate(me, dto, clientIp(req));
  }

  // ---- 监控 ----
  @Post('monitor/agent/report') @HttpCode(200)
  agentReport(
    @Headers('x-agent-token') token: string | undefined,
    @Headers('authorization') auth: string | undefined,
    @Body() dto: AgentReportDto,
  ) {
    const bearer = auth?.startsWith('Bearer ') ? auth.slice(7) : undefined;
    return this.monitor.agentReport(token ?? bearer, dto);
  }
  @Get('monitor/servers') @RequireAuth()
  monitorServers(@CurrentUser() me: User) { return this.monitor.monitorServers(me); }
  @Get('monitor/servers/:id/metrics') @RequireAuth()
  monitorMetrics(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Query('range') range?: string) {
    return this.monitor.monitorMetrics(me, id, range ?? '24h');
  }
  @Get('monitor/retention') @RequireAuth()
  getRetention(@CurrentUser() me: User) { return this.retention.getRetention(me); }
  @Put('monitor/retention') @RequireAuth() @HttpCode(200)
  updateRetention(@CurrentUser() me: User, @Body() dto: UpdateRetentionDto) {
    return this.retention.updateRetention(me, dto);
  }
  @Get('monitor/retention/usage') @RequireAuth()
  retentionUsage(@CurrentUser() me: User) { return this.retention.usage(me); }
  @Post('monitor/servers/:id/collect') @RequireAuth() @HttpCode(200)
  collect(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) {
    return this.monitor.collect(me, id);
  }

  // ---- Agent 反连 ----
  /**
   * Agent 脚本下载（安装命令 curl 拉取）：脚本本身无秘密（token 在配置文件里），
   * 公开可下；与服务端同版本发布，no-cache 防旧缓存。路径：apps/api/agent/geeknav-agent.py（旧 hn-agent.py 路径保留兼容已装 agent 重启拉取）
   * （容器内 /app/agent/，Dockerfile COPY；AGENT_SCRIPT_PATH 可覆盖）。
   */
  @Get(['agent/geeknav-agent.py', 'agent/hn-agent.py'])
  agentScript(@Res() res: any) {
    const candidates = [
      process.env.AGENT_SCRIPT_PATH,
      join(__dirname, '..', '..', 'agent', 'geeknav-agent.py'),
      join(process.cwd(), 'agent', 'geeknav-agent.py'),
    ].filter(Boolean) as string[];
    const file = candidates.find((p) => existsSync(p));
    if (!file) {
      res.status(404).json({ code: 'AGENT_SCRIPT_NOT_FOUND', message: 'agent 脚本不存在（部署缺失 apps/api/agent/geeknav-agent.py）' });
      return;
    }
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(readFileSync(file, 'utf8'));
  }

  /**
   * Agent 静态二进制下载（无 python3 机器选此版，Go 交叉编译 amd64/arm64/arm）。
   * 与脚本同理无秘密、公开可下；二进制在镜像构建时生成到 /app/agent-bin/。
   */
  @Get(['agent/geeknav-agent-linux-:arch', 'agent/hn-agent-linux-:arch'])
  agentBinary(@Param('arch') arch: string, @Res() res: any) {
    if (!['amd64', 'arm64', 'arm'].includes(arch)) {
      res.status(404).json({ code: 'AGENT_ARCH_UNSUPPORTED', message: '不支持的架构（仅 amd64/arm64/arm）' });
      return;
    }
    const name = `geeknav-agent-linux-${arch}`;
    const candidates = [
      process.env.AGENT_BIN_DIR ? join(process.env.AGENT_BIN_DIR, name) : '',
      join(__dirname, '..', '..', 'agent-bin', name),
      join(process.cwd(), 'agent-bin', name),
    ].filter(Boolean) as string[];
    const file = candidates.find((p) => existsSync(p));
    if (!file) {
      res.status(404).json({ code: 'AGENT_BINARY_NOT_FOUND', message: 'agent 二进制不存在（部署缺失 agent-bin）' });
      return;
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.setHeader('Content-Length', String(statSync(file).size));
    res.setHeader('Cache-Control', 'no-cache');
    createReadStream(file).pipe(res);
  }

  // ---- 终端 / 审计 ----
  @Get('terminal/servers/:id/session') @RequireAuth()
  terminalSession(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number,
    @Query('containerId') cid?: string) {
    return this.ops.terminalSession(me, id, cid ? containerId(cid) : undefined);
  }
  @Get('ops/audit') @RequireAuth()
  audit(@CurrentUser() me: User, @Query('limit') limit?: string) {
    return this.ops.auditList(me, optInt(limit) ?? 100);
  }
}
