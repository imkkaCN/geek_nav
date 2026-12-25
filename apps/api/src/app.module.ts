import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ENTITIES, NavGroup, NavItem, SiteMeta, User } from './entities';
import { AuthGuard } from './common/auth.guard';
import { RedisModule } from './redis/redis.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { NavModule } from './nav/nav.module';
import { HealthModule } from './health/health.module';
import { SeedService } from './database/seed.service';
import { DB_TIMEZONE } from './database/timezone';
import { Init1735000000000 } from './database/migrations/1735000000000-Init';
import { CoreModules1735100000000 } from './database/migrations/1735100000000-CoreModules';
import { OpsPhase31735200000000 } from './database/migrations/1735200000000-OpsPhase3';
import { Phase41735300000000 } from './database/migrations/1735300000000-Phase4';
import { Phase61735400000000 } from './database/migrations/1735400000000-Phase6';
import { UploadsToFiles1735500000000 } from './database/migrations/1735500000000-UploadsToFiles';
import { ServerSshPort1735600000000 } from './database/migrations/1735600000000-ServerSshPort';
import { NezhaPhase1735700000000 } from './database/migrations/1735700000000-NezhaPhase';
import { MonitorAlertScopes1735800000000 } from './database/migrations/1735800000000-MonitorAlertScopes';
import { MonitorRetention1735900000000 } from './database/migrations/1735900000000-MonitorRetention';
import { IndexAndComments1736000000000 } from './database/migrations/1736000000000-IndexAndComments';
import { AgentReverse1736100000000 } from './database/migrations/1736100000000-AgentReverse';
import { AgentReverse21736200000000 } from './database/migrations/1736200000000-AgentReverse2';
import { AgentEnableSync1736300000000 } from './database/migrations/1736300000000-AgentEnableSync';
import { AlertBindings1736400000000 } from './database/migrations/1736400000000-AlertBindings';
import { GlobalAlertSwitch1736500000000 } from './database/migrations/1736500000000-GlobalAlertSwitch';
import { ServiceRecentChecks1736600000000 } from './database/migrations/1736600000000-ServiceRecentChecks';
import { FolderDescription1736700000000 } from './database/migrations/1736700000000-FolderDescription';
import { ServiceIcon1736800000000 } from './database/migrations/1736800000000-ServiceIcon';
import { CollapsedGroups1736900000000 } from './database/migrations/1736900000000-CollapsedGroups';
import { AuthProviders1737000000000 } from './database/migrations/1737000000000-AuthProviders';
import { AgentDockerByCapability1737100000000 } from './database/migrations/1737100000000-AgentDockerByCapability';
import { ContentModule } from './content/content.module';
import { ServersModule } from './servers/servers.module';
import { OpsModule } from './ops/ops.module';
import { PersonalModule } from './personal/personal.module';
import { NezhaModule } from './nezha/nezha.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => ({
        type: 'mysql' as const,
        host: cfg.get<string>('DB_HOST', '127.0.0.1'),
        port: parseInt(cfg.get<string>('DB_PORT', '3306'), 10),
        username: cfg.get<string>('DB_USER', 'geeknav'),
        password: cfg.get<string>('DB_PASSWORD', ''),
        database: cfg.get<string>('DB_NAME', 'geeknav'),
        entities: ENTITIES,
        migrations: [Init1735000000000, CoreModules1735100000000, OpsPhase31735200000000, Phase41735300000000, Phase61735400000000, UploadsToFiles1735500000000, ServerSshPort1735600000000, NezhaPhase1735700000000, MonitorAlertScopes1735800000000, MonitorRetention1735900000000, IndexAndComments1736000000000, AgentReverse1736100000000, AgentReverse21736200000000, AgentEnableSync1736300000000, AlertBindings1736400000000, GlobalAlertSwitch1736500000000, ServiceRecentChecks1736600000000, FolderDescription1736700000000, ServiceIcon1736800000000, CollapsedGroups1736900000000, AuthProviders1737000000000, AgentDockerByCapability1737100000000],
        // 默认走迁移；仅 staging 临时可 DB_SYNCHRONIZE=true（生产禁用，会改表）
        synchronize: cfg.get<string>('DB_SYNCHRONIZE') === 'true',
        migrationsRun: cfg.get<string>('DB_MIGRATIONS_RUN') === 'true',
        charset: 'utf8mb4',
        // 时区全链路一致（2026-12-24 注册时间 +8h bug）：DB 会话 +08:00，
        // DATETIME 存北京时间墙钟；驱动必须按 +08:00 解析/格式化，
        // 否则容器 UTC 下 mysql2 'local' 把墙钟当 UTC，前端再 +8 显示错位。
        timezone: DB_TIMEZONE,
        retryAttempts: 10, retryDelay: 3000,
      }),
    }),
    TypeOrmModule.forFeature([User, NavGroup, NavItem, SiteMeta]),
    RedisModule, AuthModule, UsersModule, NavModule, HealthModule, ContentModule, ServersModule, OpsModule, PersonalModule, NezhaModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, SeedService],
})
export class AppModule {}
