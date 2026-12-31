import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiToken, Folder, FolderItem, NavGroup, NavItem, SiteMeta, User } from './entities';
import { AuthGuard } from './common/auth.guard';
import { RedisModule } from './redis/redis.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { NavModule } from './nav/nav.module';
import { HealthModule } from './health/health.module';
import { SeedService } from './database/seed.service';
import { AdminBootstrapService } from './database/admin-bootstrap.service';
import { databaseOptions } from './database/database.config';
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
import { ServicePublic1737200000000 } from './database/migrations/1737200000000-ServicePublic';
import { ServiceHourlyChecks1737300000000 } from './database/migrations/1737300000000-ServiceHourlyChecks';
import { ServiceGroupSort1737400000000 } from './database/migrations/1737400000000-ServiceGroupSort';
import { UserStatusSlug1737500000000 } from './database/migrations/1737500000000-UserStatusSlug';
import { FolderParent1737600000000 } from './database/migrations/1737600000000-FolderParent';
import { KnowledgeBase1737700000000 } from './database/migrations/1737700000000-KnowledgeBase';
import { ApiTokenScopes1737800000000 } from './database/migrations/1737800000000-ApiTokenScopes';
import { SnapshotsIdempotency1737900000000 } from './database/migrations/1737900000000-SnapshotsIdempotency';
import { SkillImportSource1738000000000 } from './database/migrations/1738000000000-SkillImportSource';
import { AiAssistant1738100000000 } from './database/migrations/1738100000000-AiAssistant';
import { SkillFiles1738200000000 } from './database/migrations/1738200000000-SkillFiles';
import { AuthConfig1738300000000 } from './database/migrations/1738300000000-AuthConfig';
import { HideSearchMenu1738400000000 } from './database/migrations/1738400000000-HideSearchMenu';
import { ShowAiAccess1738500000000 } from './database/migrations/1738500000000-ShowAiAccess';
import { LiquidGlass1738600000000 } from './database/migrations/1738600000000-LiquidGlass';
import { TodoReminder1738700000000 } from './database/migrations/1738700000000-TodoReminder';
import { SslCheckDaily1738800000000 } from './database/migrations/1738800000000-SslCheckDaily';
import { TourSeen1738900000000 } from './database/migrations/1738900000000-TourSeen';
import { SkillFileStorage1739000000000 } from './database/migrations/1739000000000-SkillFileStorage';
import { ContentModule } from './content/content.module';
import { SnapshotsModule } from './snapshots/snapshots.module';
import { ServersModule } from './servers/servers.module';
import { OpsModule } from './ops/ops.module';
import { PersonalModule } from './personal/personal.module';
import { NezhaModule } from './nezha/nezha.module';
import { AssistantModule } from './assistant/assistant.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => databaseOptions(
        (k) => cfg.get<string>(k),
        [Init1735000000000, CoreModules1735100000000, OpsPhase31735200000000, Phase41735300000000, Phase61735400000000, UploadsToFiles1735500000000, ServerSshPort1735600000000, NezhaPhase1735700000000, MonitorAlertScopes1735800000000, MonitorRetention1735900000000, IndexAndComments1736000000000, AgentReverse1736100000000, AgentReverse21736200000000, AgentEnableSync1736300000000, AlertBindings1736400000000, GlobalAlertSwitch1736500000000, ServiceRecentChecks1736600000000, FolderDescription1736700000000, ServiceIcon1736800000000, CollapsedGroups1736900000000, AuthProviders1737000000000, AgentDockerByCapability1737100000000, ServicePublic1737200000000, ServiceHourlyChecks1737300000000, ServiceGroupSort1737400000000, UserStatusSlug1737500000000, FolderParent1737600000000, KnowledgeBase1737700000000, ApiTokenScopes1737800000000, SnapshotsIdempotency1737900000000, SkillImportSource1738000000000, AiAssistant1738100000000, SkillFiles1738200000000, AuthConfig1738300000000, HideSearchMenu1738400000000, ShowAiAccess1738500000000, LiquidGlass1738600000000, TodoReminder1738700000000, SslCheckDaily1738800000000, TourSeen1738900000000, SkillFileStorage1739000000000],
      ) as never,
    }),
    TypeOrmModule.forFeature([User, ApiToken, NavGroup, NavItem, SiteMeta, Folder, FolderItem]),
    RedisModule, AuthModule, UsersModule, NavModule, HealthModule, ContentModule, SnapshotsModule, ServersModule, OpsModule, PersonalModule, NezhaModule, AssistantModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, SeedService, AdminBootstrapService],
})
export class AppModule {}
