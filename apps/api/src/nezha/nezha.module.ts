import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AlertBinding, AlertConfig, NotifyChannel, Server, ServerStatusSummary, ServiceMonitor } from '../entities';
import { NezhaController } from './nezha.controller';
import { NezhaService } from './nezha.service';
import { OpsModule } from '../ops/ops.module';

@Module({
  imports: [
    // CronTask/DdnsRecord 实体与表保留（数据不删），但不再注入、不再执行
    OpsModule, // AgentHubService：Docker 绑定告警经反连通道读容器状态
    TypeOrmModule.forFeature([ServiceMonitor, NotifyChannel, AlertConfig, AlertBinding, Server, ServerStatusSummary]),
  ],
  controllers: [NezhaController],
  providers: [NezhaService],
})
export class NezhaModule {}
