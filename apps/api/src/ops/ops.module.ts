import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog, ComposeStack, MonitorMetric, MonitorMetric1h, MonitorMetric5m, MonitorRetentionConfig, Server, ServerStatusSummary, User } from '../entities';
import { ServersModule } from '../servers/servers.module';
import { UsersModule } from '../users/users.module';
import { AuthModule } from '../auth/auth.module';
import { OpsController } from './ops.controller';
import { OpsService } from './ops.service';
import { MonitorService } from './monitor.service';
import { RetentionService } from './retention.service';
import { AuditService } from './audit.service';
import { TerminalService } from './terminal.service';
import { AgentHubService } from './agent-hub.service';

@Module({
  imports: [
    ServersModule, UsersModule, AuthModule,
    TypeOrmModule.forFeature([Server, User, ComposeStack, MonitorMetric, MonitorMetric5m, MonitorMetric1h, MonitorRetentionConfig, ServerStatusSummary, AuditLog]),
  ],
  controllers: [OpsController],
  providers: [OpsService, MonitorService, RetentionService, AuditService, TerminalService, AgentHubService],
  exports: [AgentHubService],
})
export class OpsModule {}
