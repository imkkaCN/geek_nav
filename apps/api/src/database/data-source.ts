import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../entities';
import { DB_TIMEZONE } from './timezone';
import { Init1735000000000 } from './migrations/1735000000000-Init';
import { CoreModules1735100000000 } from './migrations/1735100000000-CoreModules';
import { OpsPhase31735200000000 } from './migrations/1735200000000-OpsPhase3';
import { Phase41735300000000 } from './migrations/1735300000000-Phase4';
import { Phase61735400000000 } from './migrations/1735400000000-Phase6';
import { UploadsToFiles1735500000000 } from './migrations/1735500000000-UploadsToFiles';
import { ServerSshPort1735600000000 } from './migrations/1735600000000-ServerSshPort';
import { NezhaPhase1735700000000 } from './migrations/1735700000000-NezhaPhase';
import { MonitorAlertScopes1735800000000 } from './migrations/1735800000000-MonitorAlertScopes';
import { MonitorRetention1735900000000 } from './migrations/1735900000000-MonitorRetention';
import { IndexAndComments1736000000000 } from './migrations/1736000000000-IndexAndComments';
import { AgentReverse1736100000000 } from './migrations/1736100000000-AgentReverse';
import { AgentReverse21736200000000 } from './migrations/1736200000000-AgentReverse2';
import { AgentEnableSync1736300000000 } from './migrations/1736300000000-AgentEnableSync';
import { AlertBindings1736400000000 } from './migrations/1736400000000-AlertBindings';
import { GlobalAlertSwitch1736500000000 } from './migrations/1736500000000-GlobalAlertSwitch';
import { ServiceRecentChecks1736600000000 } from './migrations/1736600000000-ServiceRecentChecks';
import { FolderDescription1736700000000 } from './migrations/1736700000000-FolderDescription';
import { ServiceIcon1736800000000 } from './migrations/1736800000000-ServiceIcon';
import { CollapsedGroups1736900000000 } from './migrations/1736900000000-CollapsedGroups';
import { AuthProviders1737000000000 } from './migrations/1737000000000-AuthProviders';
import { AgentDockerByCapability1737100000000 } from './migrations/1737100000000-AgentDockerByCapability';

/** TypeORM CLI 迁移用数据源（编译后 dist/database/data-source.js）。运行时配置见 app.module。 */
export default new DataSource({
  type: 'mysql',
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: parseInt(process.env.DB_PORT ?? '3306', 10),
  username: process.env.DB_USER ?? 'geeknav',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'geeknav',
  entities: ENTITIES,
  migrations: [Init1735000000000, CoreModules1735100000000, OpsPhase31735200000000, Phase41735300000000, Phase61735400000000, UploadsToFiles1735500000000, ServerSshPort1735600000000, NezhaPhase1735700000000, MonitorAlertScopes1735800000000, MonitorRetention1735900000000, IndexAndComments1736000000000, AgentReverse1736100000000, AgentReverse21736200000000, AgentEnableSync1736300000000, AlertBindings1736400000000, GlobalAlertSwitch1736500000000, ServiceRecentChecks1736600000000, FolderDescription1736700000000, ServiceIcon1736800000000, CollapsedGroups1736900000000, AuthProviders1737000000000, AgentDockerByCapability1737100000000],
  synchronize: false,
  charset: 'utf8mb4',
  timezone: DB_TIMEZONE, // 与 app.module 一致：DATETIME 墙钟为 Asia/Shanghai
});
