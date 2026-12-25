/** 第三阶段 ops 单测装配：内存仓储 + 可配置 env（mock/写开关/MASTER_KEY）。 */
import { randomBytes } from 'crypto';
import { OpsService } from '../src/ops/ops.service';
import { MonitorService } from '../src/ops/monitor.service';
import { RetentionService } from '../src/ops/retention.service';
import { AuditService } from '../src/ops/audit.service';
import { ServersService } from '../src/servers/servers.service';
import { FeaturesService } from '../src/users/features.service';
import { AgentHubService } from '../src/ops/agent-hub.service';
import { TerminalService } from '../src/ops/terminal.service';
import { fakeCfg, fakeRedis, fakeRepo } from './fake-repo';

export const KEY = randomBytes(32).toString('base64');

export function setupOps(env: Record<string, string> = {}) {
  const cfg = fakeCfg({ MASTER_KEY: KEY, ...env });
  const serversRepo = fakeRepo();
  const stacksRepo = fakeRepo();
  const auditRepo = fakeRepo();
  const metricsRepo = fakeRepo();
  const statusRepo = fakeRepo();
  const featuresRepo = fakeRepo();
  const m5Repo = fakeRepo();
  const h1Repo = fakeRepo();
  const retentionRepo = fakeRepo();
  const redis = fakeRedis();
  const servers = new ServersService(serversRepo as any, cfg);
  const features = new FeaturesService(featuresRepo as any);
  const audit = new AuditService(auditRepo as any);
  const monitor = new MonitorService(
    serversRepo as any, metricsRepo as any, statusRepo as any, servers, redis as any, cfg, features,
    m5Repo as any, h1Repo as any);
  const agentHub = new AgentHubService(cfg, serversRepo as any, servers, monitor, audit);
  const usersRepo = fakeRepo();
  const terminal = new TerminalService(cfg, redis as any, usersRepo as any, servers, features, audit, undefined, agentHub);
  const ops = new OpsService(servers, cfg, stacksRepo as any, audit, features, terminal, agentHub);
  const retention = new RetentionService(
    serversRepo as any, metricsRepo as any, m5Repo as any, h1Repo as any, retentionRepo as any, cfg, features);
  return { cfg, serversRepo, stacksRepo, auditRepo, metricsRepo, statusRepo, featuresRepo, m5Repo, h1Repo, retentionRepo, redis, servers, features, audit, ops, monitor, retention, agentHub, terminal, usersRepo };
}
