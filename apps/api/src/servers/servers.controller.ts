import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { ServersService } from './servers.service';
import { CreateServerDto, ReorderServersDto, TestServerDto, UpdateServerDto } from './dto';
import { CurrentUser, RequireAuth } from '../common/auth.guard';
import { User } from '../entities';

@Controller('servers')
@RequireAuth()
export class ServersController {
  constructor(private servers: ServersService) {}
  @Get() list(@CurrentUser() me: User) { return this.servers.list(me); }
  @Post() create(@CurrentUser() me: User, @Body() dto: CreateServerDto) { return this.servers.create(me, dto); }
  @Post('reorder') @HttpCode(200) reorder(@CurrentUser() me: User, @Body() dto: ReorderServersDto) { return this.servers.reorder(me, dto.entries); }
  @Post('test') @HttpCode(200) test(@CurrentUser() me: User, @Body() dto: TestServerDto) { return this.servers.testConnection(me, dto); }
  @Get('agent-direct-base') agentDirectBase() { return { directBaseUrl: this.servers.directBaseUrl() }; }
  @Get(':id') get(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.servers.get(me, id); }
  @Patch(':id') update(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateServerDto) { return this.servers.update(me, id, dto); }
  @Delete(':id') remove(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.servers.remove(me, id); }
  @Post(':id/agent-token') @HttpCode(200) agentToken(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { return this.servers.rotateAgentToken(me, id); }
}
