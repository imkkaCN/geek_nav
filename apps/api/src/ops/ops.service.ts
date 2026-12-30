import { BadRequestException, ForbiddenException, HttpStatus, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { promises as fs } from 'fs';
import * as path from 'path';
import { ComposeStack, Server, User } from '../entities';
import { ServersService, publicServer } from '../servers/servers.service';
import { apiError } from '../common/errors';
import { sha256Hex } from '../common/crypto';
import { DockerClient } from './docker-client';
import { createDockerTransport, dockerEnabled, isMockMode, isWriteEnabled } from './docker-transport';
import { DiscoveredStack, SCAN_MAX_DEPTH, SCAN_SKIP_DIRS, isComposeFile, isPathInScanDirs, isSafeAbsPath, mergeStacks, parseComposeFileHead, parseScanOutput, resolveScanDirs, stacksFromContainers, stacksFromScan } from './compose';
import { ComposeTemplate, composeTemplate, normalizeDir, stackFilePaths, validateComposeBasic, validateEnvBasic, validateParentDir, validateStackName } from './compose-edit';
import { shellQuote, sshConnect, sshExec, sshExecOn } from './ssh';
import { AuditService } from './audit.service';
import { FeaturesService } from '../users/features.service';
import { CONTAINER_ID_RE, NO_SHELL_MESSAGE, TerminalService } from './terminal.service';
import { AgentHubService } from './agent-hub.service';
import { AuthConfigService } from '../auth/auth-config.service';

/**
 * Docker / Compose / 终端（第三阶段）：
 * - 只读：容器/镜像/卷/网络列表、容器详情/日志、版本信息、Compose 发现
 *   （labels + 目录扫描合并落库）。连接失败友好错误码，不返回假数据；
 *   mock 模式（OPS_DOCKER_MOCK=true，staging 验证）响应明确带 mock:true。
 * - 写操作：容器 start/stop/restart、Compose 编辑/新建/部署。默认禁用
 *   （OPS_WRITE_ENABLED=true 才开，mock 假执行器除外），必须 confirm:true，
 *   全部审计。Agent 型经反连 hub 下发（另验 docker_write 能力开关），
 *   Compose 路径必须在扫描目录内；终端经 hub PTY 转发（terminal 能力开关）。
 * - 归属：仅 owner 本人，管理员无特权，他人/不存在统一 404。
 */
@Injectable()
export class OpsService {
  constructor(
    private servers: ServersService,
    private cfg: ConfigService,
    @InjectRepository(ComposeStack) private stacksRepo: Repository<ComposeStack>,
    private audit: AuditService,
    private features?: FeaturesService,
    @Optional() private terminal?: TerminalService,
    @Optional() private agentHub?: AgentHubService,
    @Optional() private authConfig?: AuthConfigService,
  ) {}
  private writeOn() { return (this.authConfig ? this.authConfig.opsWriteEnabled : this.cfg.get<string>('OPS_WRITE_ENABLED') === 'true') || isMockMode(this.cfg); }
  private terminalOn() { return this.authConfig ? this.authConfig.opsTerminalEnabled : this.cfg.get<string>('OPS_TERMINAL_ENABLED') === 'true'; }

  private async resolveServer(user: User, serverId?: number): Promise<Server | null> {
    if (serverId != null) return this.servers.getOwned(user, serverId);
    const { servers } = await this.servers.list(user);
    // 只勾选监控（未开 Docker）的服务器不进 Docker 页，默认也不选它
    const first = servers.find((s) => s.enableDocker);
    if (!first) return null;
    return this.servers.getOwned(user, first.id);
  }

  private async withClient<T>(user: User, server: Server, fn: (c: DockerClient) => Promise<T>): Promise<T> {
    const client = new DockerClient(createDockerTransport(server, this.cfg, undefined,
      { user, agentChannel: this.agentHub }));
    try { return await fn(client); } finally { await client.close(); }
  }

  /** 有 SSH 通道：ssh 型，或 TCP+TLS 型另填了 SSH 用户+凭据（扫描未部署栈/部署靠它） */
  private hasSsh(server: Server): boolean {
    // Agent 型只走反连通道（写/Compose/终端经 hub 下发），不借 SSH
    if (server.connType === 'agent') return false;
    return server.connType === 'ssh' || (!!server.sshUser && (!!server.secretEncrypted || server.authType === 'none'));
  }

  /** Compose 编辑/新建/部署通道：SSH，或 Agent 型且 docker_write 能力已开（hub 逐命令再验）。 */
  private canCompose(server: Server): boolean {
    if (server.connType === 'agent') return !!(server as any).agentDockerWrite;
    return this.hasSsh(server);
  }

  private meta(server: Server) {
    const isAgent = server.connType === 'agent';
    const agentRead = isAgent && !!(server as any).agentDockerRead;
    const agentWrite = isAgent && !!(server as any).agentDockerWrite;
    const agentTerm = isAgent && !!(server as any).agentTerminal;
    const globalWrite = this.agentHub ? this.agentHub.globalWriteEnabled() : this.writeOn();
    const globalTerminal = this.terminalOn();
    return {
      configured: true, mock: isMockMode(this.cfg) && !isAgent,
      // 前端据此禁用写按钮+友好提示（服务端仍强制门控，见 assertWriteGate 与 hub 逐命令校验）；
      // Agent 型写按钮 = 全局写开关 + docker_write 能力都开才可用
      writeEnabled: isAgent ? (globalWrite && agentWrite) : this.writeOn(),
      readOnly: isAgent && !agentWrite,
      readOnlyReason: isAgent && !agentWrite ? 'agent-docker-write-disabled' : null,
      agentOnline: isAgent ? (this.agentHub?.isOnline(server.id) ?? false) : null,
      agentDockerRead: isAgent ? agentRead : null,
      agentDockerWrite: isAgent ? agentWrite : null,
      agentTerminal: isAgent ? agentTerm : null,
      agentCapabilities: isAgent ? {
        monitor: server.enableMonitor == null ? true : !!server.enableMonitor,
        dockerRead: agentRead, dockerWrite: agentWrite, terminal: agentTerm,
      } : null,
      globalWriteEnabled: globalWrite,
      globalTerminalEnabled: globalTerminal,
      agentDockerAvailable: isAgent ? !!(server as any).agentDockerAvailable : null,
      agentVersion: isAgent ? ((server as any).agentVersion ?? null) : null,
      terminalEnabled: isAgent
        ? (globalTerminal && globalWrite && agentTerm)
        : (globalTerminal && !isAgent),
      // 能力矩阵：部署/编辑/新建需 SSH 或 Agent docker_write；目录扫描 SSH/socket/Agent 只读或写
      capabilities: {
        deploy: this.canCompose(server),
        edit: this.canCompose(server),
        create: this.canCompose(server),
        scan: this.hasSsh(server) || server.connType === 'docker_socket'
          || (isAgent && (agentRead || agentWrite)),
      },
      server: { id: server.id, name: server.name, connType: server.connType },
    };
  }

  /** GET /docker/{containers,images,volumes,networks}?serverId= */
  async dockerList(user: User, kind: 'containers' | 'images' | 'volumes' | 'networks', serverId?: number) {
    await this.features?.assertEnabled(user, 'docker');
    const server = await this.resolveServer(user, serverId);
    if (!server) return { [kind]: [], configured: false, code: 'NO_SERVER', message: '尚未添加服务器' };
    const items = await this.withClient(user, server, (c) => c[kind]());
    return { ...this.meta(server), [kind]: items };
  }

  async dockerVersion(user: User, serverId?: number) {
    await this.features?.assertEnabled(user, 'docker');
    const server = await this.resolveServer(user, serverId);
    if (!server) return { configured: false, code: 'NO_SERVER', message: '尚未添加服务器', version: null, info: null };
    const { version, info } = await this.withClient(user, server, async (c) => ({
      version: await c.version(), info: await c.info(),
    }));
    return { ...this.meta(server), version, info };
  }

  async containerDetail(user: User, containerId: string, serverId?: number) {
    await this.features?.assertEnabled(user, 'docker');
    const server = await this.resolveServer(user, serverId);
    if (!server) throw apiError(HttpStatus.NOT_FOUND, 'NO_SERVER', '尚未添加服务器');
    const container = await this.withClient(user, server, (c) => c.inspect(containerId));
    return { ...this.meta(server), container };
  }

  async containerLogs(user: User, containerId: string, serverId: number | undefined, tail: number) {
    await this.features?.assertEnabled(user, 'docker');
    const server = await this.resolveServer(user, serverId);
    if (!server) throw apiError(HttpStatus.NOT_FOUND, 'NO_SERVER', '尚未添加服务器');
    const lines = await this.withClient(user, server, (c) => c.logs(containerId, tail));
    return { ...this.meta(server), containerId, tail, lines };
  }

  // ---------- Compose 发现 ----------

  private scanDirs(server: Server): string[] {
    return resolveScanDirs(server.composeDirs);
  }

  /** 目录扫描：ssh 远端 find+head；socket 本机 fs；tcp_tls 无法扫文件系统（明确标注跳过）。 */
  private async scanComposeFiles(user: User, server: Server): Promise<{ files: { path: string; head?: string }[]; note?: string }> {
    if (isMockMode(this.cfg)) {
      return {
        files: [
          { path: '/opt/stacks/demo/compose.yml', head: 'name: demo\nservices:\n  web:\n    image: nginx:alpine\n  db:\n    image: mysql:5.7\n' },
          { path: '/opt/stacks/only-scan/compose.yml', head: 'services:\n  app:\n    image: redis:7-alpine\n' },
        ],
      };
    }
    const dirs = this.scanDirs(server);
    if (server.connType === 'agent') {
      if (!this.agentHub) return { files: [], note: 'Agent 通道未就绪，仅显示 labels 发现结果' };
      // agent 扫描配置目录（含未部署栈）；能力/在线由 hub 逐命令校验，失败由调用方记 scanNote
      return this.agentHub.composeScan(user, server, dirs);
    }
    if (server.connType === 'docker_tcp_tls' && !this.hasSsh(server))
      return { files: [], note: 'Docker TCP+TLS 无法扫描远端文件系统，未部署的 Compose 栈不会显示（仅 labels 发现）；在个人中心编辑该服务器，补填可选 SSH 后即可扫描未部署栈并部署' };
    if (server.connType === 'docker_socket') {
      const files: { path: string; head?: string }[] = [];
      const walk = async (dir: string, depth: number) => {
        if (depth > SCAN_MAX_DEPTH || files.length >= 200) return;
        let entries: any[] = [];
        try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
          const p = path.join(dir, e.name);
          if (e.isDirectory() && !SCAN_SKIP_DIRS.includes(e.name)) await walk(p, depth + 1);
          else if (e.isFile() && isComposeFile(p)) {
            let head = '';
            try { head = (await fs.readFile(p, 'utf8')).slice(0, 8192); } catch {}
            files.push({ path: p, head });
          }
        }
      };
      for (const d of dirs) await walk(d, 0);
      return { files };
    }
    // 只读扫描：限深 4、跳过 node_modules/.git，文件数封顶防失控
    const prune = SCAN_SKIP_DIRS.map((d) => `-name ${d}`).join(' -o ');
    const findCmd = `find ${dirs.map(shellQuote).join(' ')} -maxdepth ${SCAN_MAX_DEPTH} \\( -type d \\( ${prune} \\) -prune \\) -o \\( -type f \\( -name compose.yml -o -name compose.yaml -o -name docker-compose.yml -o -name docker-compose.yaml \\) -print \\) 2>/dev/null | sort -u | head -n 200`;
    const client = await sshConnect(server, this.cfg);
    try {
      const found = await sshExecOn(client, findCmd, 30000);
      const paths = found.stdout.split('\n').map((x) => x.trim()).filter((p) => isComposeFile(p) && isSafeAbsPath(p));
      if (!paths.length) return { files: [] };
      const catCmd = paths.map((p) => `echo ===FILE ${p}; head -n 200 ${shellQuote(p)}`).join('; ');
      const heads = await sshExecOn(client, catCmd, 30000);
      return { files: parseScanOutput(heads.stdout) };
    } finally {
      client.end();
    }
  }

  /** GET /docker/compose-stacks：labels + 扫描合并，落库缓存（部署按 id 引用），返回带 id。 */
  async composeStacks(user: User, serverId?: number) {
    await this.features?.assertEnabled(user, 'docker');
    const server = await this.resolveServer(user, serverId);
    if (!server) return { composeStacks: [], configured: false, code: 'NO_SERVER', message: '尚未添加服务器' };
    const raw = await this.withClient(user, server, (c) => c.rawContainers());
    const fromLabels = stacksFromContainers(raw);
    let scanNote: string | undefined;
    let fromScan: DiscoveredStack[] = [];
    try {
      const scan = await this.scanComposeFiles(user, server);
      fromScan = stacksFromScan(scan.files);
      scanNote = scan.note;
    } catch (e: any) {
      scanNote = `目录扫描失败（${e?.response?.code ?? 'SCAN_FAILED'}），仅显示 labels 发现结果`;
    }
    const merged = mergeStacks(fromLabels, fromScan);
    const now = new Date();
    const out = [];
    for (const s of merged) {
      let id: number | null = null;
      if (s.workingDir) {
        const dirHash = sha256Hex(s.workingDir);
        const existing = await this.stacksRepo.findOne({ where: { serverId: server.id, dirHash } });
        const row = {
          serverId: server.id, name: s.name.slice(0, 128), workingDir: s.workingDir, dirHash,
          configFiles: s.configFiles.join(',') || null, source: s.source,
          services: JSON.stringify(s.services), discoveredAt: now,
        };
        const saved = existing
          ? await this.stacksRepo.save(Object.assign(existing, row))
          : await this.stacksRepo.save(this.stacksRepo.create(row));
        id = saved.id;
      }
      out.push({
        id, ...s,
        // 部署/编辑需 SSH 或 Agent docker_write；Agent 型另要求目录在扫描目录内（防穿越）
        deployable: !!s.workingDir && this.canCompose(server)
          && (server.connType !== 'agent' || isPathInScanDirs(s.workingDir, this.scanDirs(server))),
        editable: !!s.workingDir && !!id && this.canCompose(server)
          && (server.connType !== 'agent' || isPathInScanDirs(s.workingDir, this.scanDirs(server))),
        deployed: s.containers.length > 0,
        runningCount: s.containers.filter((c) => /running|up/i.test(c.state)).length,
        totalCount: s.containers.length,
      });
    }
    return {
      ...this.meta(server), composeStacks: out,
      scanDirs: this.scanDirs(server), scannedAt: now.toISOString(),
      ...(scanNote ? { scanNote } : {}),
    };
  }

  // ---------- 写操作骨架（默认禁用 + confirm + 审计） ----------

  private async assertWriteGate(
    user: User, action: string, targetType: string, targetId: string,
    serverId: number, confirm: boolean | undefined, ip?: string,
  ) {
    if (!confirm) {
      await this.audit.record({ userId: user.id, action, targetType, targetId, serverId, result: 'denied', detail: 'CONFIRM_REQUIRED', ip });
      throw new BadRequestException({ code: 'CONFIRM_REQUIRED', message: '写操作需要 confirm:true 二次确认' });
    }
    if (!this.writeOn()) {
      await this.audit.record({ userId: user.id, action, targetType, targetId, serverId, result: 'disabled', detail: '运维写操作未开启', ip });
      throw new ForbiddenException({
        code: 'OPS_WRITE_DISABLED',
        message: '写操作默认禁用：管理员在「管理后台 → 站点设置 → 运维功能」开启',
      });
    }
  }

  async containerAction(
    user: User, containerId: string, action: 'start' | 'stop' | 'restart',
    dto: { serverId?: number; confirm?: boolean; timeoutSec?: number }, ip?: string,
  ) {
    await this.features?.assertEnabled(user, 'docker');
    let server: Server | null;
    try {
      server = await this.resolveServer(user, dto.serverId);
    } catch (e) {
      await this.audit.record({ userId: user.id, action: `container.${action}`, targetType: 'container', targetId: containerId, serverId: dto.serverId ?? null, result: 'denied', detail: 'NOT_OWNER_OR_NOT_FOUND', ip });
      throw e;
    }
    if (!server) throw apiError(HttpStatus.NOT_FOUND, 'NO_SERVER', '尚未添加服务器');
    // Agent 型经反连通道下发 POST start/stop/restart，hub 逐命令验 docker_write+全局开关
    await this.assertWriteGate(user, `container.${action}`, 'container', containerId, server.id, dto.confirm, ip);
    try {
      const result = await this.withClient(user, server, (c) => c.containerAction(containerId, action, dto.timeoutSec));
      await this.audit.record({
        userId: user.id, action: `container.${action}`, targetType: 'container', targetId: containerId,
        serverId: server.id, result: 'ok', detail: isMockMode(this.cfg) ? 'mock executor' : null, ip,
      });
      return { ...result, mock: isMockMode(this.cfg), serverId: server.id };
    } catch (e: any) {
      await this.audit.record({
        userId: user.id, action: `container.${action}`, targetType: 'container', targetId: containerId,
        serverId: server.id, result: e?.status === 403 || e?.response?.statusCode === 403 ? 'disabled' : 'error',
        detail: e?.response?.code ?? 'DOCKER_API_ERROR', ip,
      });
      throw e;
    }
  }

  /**
   * Compose 部署骨架：只接受已发现 stack 的 id（路径以落库发现结果为准），
   * SSH 执行 `docker compose up -d`（可选先 pull）。同步执行带超时，
   * 输出尾部截断回传；长部署异步任务队列为剩余项。未真连生产验证。
   */
  async composeDeploy(
    user: User, stackId: number,
    dto: { serverId?: number; confirm?: boolean; pull?: boolean }, ip?: string,
  ) {
    await this.features?.assertEnabled(user, 'docker');
    const server = await this.resolveServer(user, dto.serverId);
    if (!server) throw apiError(HttpStatus.NOT_FOUND, 'NO_SERVER', '尚未添加服务器');
    const stack = await this.stacksRepo.findOne({ where: { id: stackId, serverId: server.id } });
    if (!stack) throw apiError(HttpStatus.NOT_FOUND, 'COMPOSE_STACK_NOT_FOUND', 'Compose stack 不存在（请先刷新发现列表）');
    await this.assertWriteGate(user, 'compose.deploy', 'compose_stack', String(stackId), server.id, dto.confirm, ip);
    const configFiles = (stack.configFiles ?? '').split(',').map((f) => f.trim()).filter((f) => isSafeAbsPath(f));
    if (!isSafeAbsPath(stack.workingDir))
      throw apiError(HttpStatus.BAD_REQUEST, 'COMPOSE_DIR_INVALID', 'stack 工作目录不合法，已拒绝部署');
    if (isMockMode(this.cfg) && server.connType !== 'agent') {
      await this.audit.record({ userId: user.id, action: 'compose.deploy', targetType: 'compose_stack', targetId: String(stackId), serverId: server.id, result: 'ok', detail: 'mock executor', ip });
      return {
        ok: true, mock: true, stackId, name: stack.name, workingDir: stack.workingDir,
        output: `[mock] docker compose ${dto.pull ? 'pull && ' : ''}up -d in ${stack.workingDir}\n[mock] containers started`,
      };
    }
    if (server.connType === 'agent') {
      // Agent 部署：hub 验 docker_write+全局开关+路径在扫描目录内，日志流式回传后汇总
      try {
        const dep = await this.runDeploy(user, server, stack, !!dto.pull);
        await this.audit.record({ userId: user.id, action: 'compose.deploy', targetType: 'compose_stack', targetId: String(stackId), serverId: server.id, result: 'ok', detail: 'agent', ip });
        return { ok: true, mock: false, stackId, name: stack.name, workingDir: stack.workingDir, output: dep.output };
      } catch (e: any) {
        await this.audit.record({
          userId: user.id, action: 'compose.deploy', targetType: 'compose_stack', targetId: String(stackId),
          serverId: server.id, result: e?.response?.statusCode === 403 ? 'disabled' : 'error',
          detail: e?.response?.code ?? 'DEPLOY_ERROR', ip,
        });
        throw e;
      }
    }
    if (!this.hasSsh(server)) {
      await this.audit.record({ userId: user.id, action: 'compose.deploy', targetType: 'compose_stack', targetId: String(stackId), serverId: server.id, result: 'denied', detail: 'COMPOSE_DEPLOY_UNSUPPORTED', ip });
      throw apiError(HttpStatus.SERVICE_UNAVAILABLE, 'COMPOSE_DEPLOY_UNSUPPORTED',
        'Compose 部署需要 SSH（Docker TCP+TLS 只能操作容器；请在个人中心为该服务器补填可选 SSH）');
    }
    const fileArgs = configFiles.map((f) => `-f ${shellQuote(f)}`).join(' ');
    const compose = `docker compose ${fileArgs}`.trim();
    const cmd = `cd ${shellQuote(stack.workingDir)} && ${dto.pull ? `${compose} pull && ` : ''}${compose} up -d`;
    const timeoutMs = Math.min(Math.max(parseInt(this.cfg.get<string>('OPS_DEPLOY_TIMEOUT_MS', '180000'), 10) || 180000, 10000), 600000);
    try {
      const { stdout, stderr, code } = await sshExec(server, this.cfg, cmd, timeoutMs);
      const output = `${stdout}\n${stderr}`.trim().slice(-4000);
      await this.audit.record({
        userId: user.id, action: 'compose.deploy', targetType: 'compose_stack', targetId: String(stackId),
        serverId: server.id, result: code === 0 ? 'ok' : 'error', detail: `exit=${code}`, ip,
      });
      if (code !== 0)
        throw apiError(HttpStatus.BAD_GATEWAY, 'COMPOSE_DEPLOY_FAILED', `docker compose up -d 失败（exit=${code}）`);
      return { ok: true, mock: false, stackId, name: stack.name, workingDir: stack.workingDir, output };
    } catch (e: any) {
      if (e?.response?.code !== 'COMPOSE_DEPLOY_FAILED')
        await this.audit.record({ userId: user.id, action: 'compose.deploy', targetType: 'compose_stack', targetId: String(stackId), serverId: server.id, result: 'error', detail: e?.response?.code ?? 'DEPLOY_ERROR', ip });
      throw e;
    }
  }

  // ---------- Compose 编辑 / 新建（SSH 读写文件，写开关+confirm+审计） ----------

  private sshRequiredError(what: string, server?: Server) {
    if (server?.connType === 'agent')
      return apiError(HttpStatus.FORBIDDEN, 'AGENT_DOCKER_WRITE_DISABLED',
        `${what}需要 Agent Docker 写能力：个人中心编辑该服务器，打开「Docker 写」后再试。`);
    return apiError(HttpStatus.SERVICE_UNAVAILABLE, 'COMPOSE_SSH_REQUIRED',
      `${what}需要 SSH：Docker TCP+TLS 只能操作容器，读写 Compose 文件要 SSH。需补 SSH：个人中心编辑服务器填 SSH 用户（及凭据）后即可用。`);
  }

  private async resolveStack(user: User, stackId: number, serverId?: number) {
    const server = await this.resolveServer(user, serverId);
    if (!server) throw apiError(HttpStatus.NOT_FOUND, 'NO_SERVER', '尚未添加服务器');
    const stack = await this.stacksRepo.findOne({ where: { id: stackId, serverId: server.id } });
    if (!stack) throw apiError(HttpStatus.NOT_FOUND, 'COMPOSE_STACK_NOT_FOUND', 'Compose 栈不存在（请先刷新发现列表）');
    return { server, stack };
  }

  /** base64 写入片段：内容不进 shell 解析，路径已白名单校验+引号。backup 时先 cp -a 备份并回显路径。 */
  private writeFileSnippet(filePath: string, content: string, backup: boolean): string {
    const b64 = Buffer.from(content, 'utf8').toString('base64');
    const bak = backup
      ? `if [ -f ${shellQuote(filePath)} ]; then ts=$(date +%Y%m%d%H%M%S); cp -a ${shellQuote(filePath)} ${shellQuote(filePath)}".bak.$ts" && echo "BACKUP ${filePath}.bak.$ts"; fi; `
      : '';
    return `${bak}printf %s ${shellQuote(b64)} | base64 -d > ${shellQuote(filePath + '.hn-tmp')} && mv ${shellQuote(filePath + '.hn-tmp')} ${shellQuote(filePath)}`;
  }

  private async sshReadFile(client: any, filePath: string): Promise<string | null> {
    const r = await sshExecOn(client,
      `if [ -f ${shellQuote(filePath)} ]; then base64 ${shellQuote(filePath)}; else echo __HN_MISSING__; fi`, 30000, 1024 * 1024);
    const out = r.stdout.trim();
    if (out === '__HN_MISSING__') return null;
    const buf = Buffer.from(out.replace(/\s/g, ''), 'base64');
    if (buf.length > 256 * 1024)
      throw apiError(HttpStatus.BAD_REQUEST, 'COMPOSE_FILE_TOO_LARGE', `${filePath} 超过 256KB，暂不支持在线编辑`);
    return buf.toString('utf8');
  }

  /** 校验：基础 YAML/.env 检查 + SSH 临时目录 docker compose config -q（不碰原栈文件）。 */
  async composeValidate(user: User, dto: { serverId?: number; composeContent: string; envContent?: string }) {
    await this.features?.assertEnabled(user, 'docker');
    const server = await this.resolveServer(user, dto.serverId);
    if (!server) throw apiError(HttpStatus.NOT_FOUND, 'NO_SERVER', '尚未添加服务器');
    const basic = [...validateComposeBasic(dto.composeContent), ...validateEnvBasic(dto.envContent)];
    if (basic.length) return { ok: false, stage: 'basic', errors: basic, mock: isMockMode(this.cfg) && server.connType !== 'agent' };
    if (server.connType === 'agent') {
      if (!this.agentHub) throw this.sshRequiredError('Compose 校验', server);
      const r = await this.agentHub.composeValidate(user, server, {
        composeContent: dto.composeContent, envContent: dto.envContent,
      });
      return { ok: !!r.ok, stage: 'docker-compose-config', errors: r.errors ?? [], mock: false };
    }
    if (isMockMode(this.cfg)) return { ok: true, stage: 'mock', errors: [], mock: true };
    if (!this.hasSsh(server)) throw this.sshRequiredError('Compose 校验', server);
    const composeB64 = Buffer.from(dto.composeContent, 'utf8').toString('base64');
    const envB64 = Buffer.from(dto.envContent ?? '', 'utf8').toString('base64');
    const cmd = `d=$(mktemp -d) && printf %s ${shellQuote(composeB64)} | base64 -d > "$d/compose.yml" && printf %s ${shellQuote(envB64)} | base64 -d > "$d/.env" && (cd "$d" && docker compose config -q) 2>&1; echo __HN_EXIT__$?; rm -rf "$d"`;
    const r = await sshExec(server, this.cfg, cmd, 60000);
    const m = r.stdout.match(/__HN_EXIT__(\d+)/);
    const code = m ? parseInt(m[1], 10) : 1;
    if (code === 0) return { ok: true, stage: 'docker-compose-config', errors: [], mock: false };
    const detail = r.stdout.replace(/__HN_EXIT__\d+/, '').replace(/\/tmp\/[^\s:'"]+/g, '栈目录').trim().slice(0, 2000);
    return {
      ok: false, stage: 'docker-compose-config', mock: false,
      errors: [`docker compose config 校验未通过：\n${detail || '未知错误，请检查 YAML 缩进与字段'}`],
    };
  }

  /** 读取栈 compose + .env（只读，SSH）。TCP 无 SSH 明确拒绝并给补 SSH 指引。 */
  async composeFiles(user: User, stackId: number, serverId?: number) {
    await this.features?.assertEnabled(user, 'docker');
    const { server, stack } = await this.resolveStack(user, stackId, serverId);
    const paths = stackFilePaths(stack.workingDir, (stack.configFiles ?? '').split(','));
    if (!paths) throw apiError(HttpStatus.BAD_REQUEST, 'COMPOSE_DIR_INVALID', '该栈没有合法的工作目录（仅 labels 发现），无法编辑文件');
    if (server.connType === 'agent') {
      if (!this.agentHub) throw this.sshRequiredError('Compose 编辑', server);
      const r = await this.agentHub.composeRead(user, server, {
        dir: stack.workingDir, composePath: paths.composePath, envPath: paths.envPath,
        scanDirs: this.scanDirs(server),
      });
      if (r.composeContent == null)
        throw apiError(HttpStatus.NOT_FOUND, 'COMPOSE_FILE_NOT_FOUND', `找不到 ${paths.composePath}，请刷新重扫确认栈目录`);
      return {
        stackId, name: stack.name, workingDir: stack.workingDir, ...paths,
        composeContent: r.composeContent, envContent: r.envContent ?? '',
        envExists: r.envContent != null, mock: false,
        editable: !!(server as any).agentDockerWrite,
      };
    }
    if (isMockMode(this.cfg)) {
      const tpl = composeTemplate('nginx', stack.name);
      return {
        stackId, name: stack.name, workingDir: stack.workingDir, ...paths,
        composeContent: tpl.compose, envContent: tpl.env, envExists: true, mock: true, editable: true,
      };
    }
    if (!this.hasSsh(server)) throw this.sshRequiredError('Compose 编辑', server);
    const client = await sshConnect(server, this.cfg);
    try {
      const composeContent = await this.sshReadFile(client, paths.composePath);
      if (composeContent == null)
        throw apiError(HttpStatus.NOT_FOUND, 'COMPOSE_FILE_NOT_FOUND', `找不到 ${paths.composePath}，请刷新重扫确认栈目录`);
      const envContent = await this.sshReadFile(client, paths.envPath);
      return {
        stackId, name: stack.name, workingDir: stack.workingDir, ...paths,
        composeContent, envContent: envContent ?? '', envExists: envContent != null,
        mock: false, editable: true,
      };
    } finally { client.end(); }
  }

  /** 保存 compose/.env：校验通过才写，保存前备份（.bak.时间戳），可选保存并部署。 */
  async composeSave(
    user: User, stackId: number,
    dto: { serverId?: number; confirm?: boolean; composeContent: string; envContent?: string; deploy?: boolean; pull?: boolean },
    ip?: string,
  ) {
    await this.features?.assertEnabled(user, 'docker');
    const { server, stack } = await this.resolveStack(user, stackId, dto.serverId);
    await this.assertWriteGate(user, 'compose.save', 'compose_stack', String(stackId), server.id, dto.confirm, ip);
    const paths = stackFilePaths(stack.workingDir, (stack.configFiles ?? '').split(','));
    if (!paths) throw apiError(HttpStatus.BAD_REQUEST, 'COMPOSE_DIR_INVALID', '该栈没有合法的工作目录，无法保存');
    if (server.connType !== 'agent' && !isMockMode(this.cfg) && !this.hasSsh(server)) {
      await this.audit.record({ userId: user.id, action: 'compose.save', targetType: 'compose_stack', targetId: String(stackId), serverId: server.id, result: 'denied', detail: 'COMPOSE_SSH_REQUIRED', ip });
      throw this.sshRequiredError('Compose 编辑', server);
    }
    const v = await this.composeValidate(user, { serverId: server.id, composeContent: dto.composeContent, envContent: dto.envContent });
    if (!v.ok) {
      await this.audit.record({ userId: user.id, action: 'compose.save', targetType: 'compose_stack', targetId: String(stackId), serverId: server.id, result: 'denied', detail: 'COMPOSE_VALIDATE_FAILED', ip });
      throw apiError(HttpStatus.BAD_REQUEST, 'COMPOSE_VALIDATE_FAILED', `校验未通过，未保存：\n${v.errors.join('\n')}`);
    }
    let backups: string[] = [];
    if (server.connType === 'agent') {
      if (!this.agentHub) throw this.sshRequiredError('Compose 编辑', server);
      // hub 验 docker_write+全局开关+路径在扫描目录内；agent 写前备份、原子替换
      const r = await this.agentHub.composeWrite(user, server, {
        dir: stack.workingDir, composePath: paths.composePath, envPath: paths.envPath,
        composeContent: dto.composeContent, envContent: dto.envContent,
        scanDirs: this.scanDirs(server),
      });
      backups = Array.isArray(r?.backups) ? r.backups : [];
    } else if (!isMockMode(this.cfg)) {
      const parts = [this.writeFileSnippet(paths.composePath, dto.composeContent, true)];
      if (dto.envContent !== undefined) parts.push(this.writeFileSnippet(paths.envPath, dto.envContent, true));
      const r = await sshExec(server, this.cfg, parts.join(' && '), 60000);
      backups = [...r.stdout.matchAll(/^BACKUP (.+)$/gm)].map((x) => x[1].trim());
      if (r.code !== 0) {
        await this.audit.record({ userId: user.id, action: 'compose.save', targetType: 'compose_stack', targetId: String(stackId), serverId: server.id, result: 'error', detail: `exit=${r.code}`, ip });
        throw apiError(HttpStatus.BAD_GATEWAY, 'COMPOSE_SAVE_FAILED', '写入文件失败（目录权限？），原文件已备份未被破坏');
      }
    }
    const parsed = parseComposeFileHead(dto.composeContent);
    await this.stacksRepo.save(Object.assign(stack, {
      services: JSON.stringify(parsed.services), discoveredAt: new Date(),
    }));
    await this.audit.record({
      userId: user.id, action: 'compose.save', targetType: 'compose_stack', targetId: String(stackId),
      serverId: server.id, result: 'ok', detail: isMockMode(this.cfg) && server.connType !== 'agent' ? 'mock executor' : `backups=${backups.length}`, ip,
    });
    const base = { ok: true, saved: true, mock: isMockMode(this.cfg) && server.connType !== 'agent', stackId, name: stack.name, workingDir: stack.workingDir, backups };
    if (!dto.deploy) return base;
    try {
      const dep = await this.runDeploy(user, server, stack, !!dto.pull);
      await this.audit.record({ userId: user.id, action: 'compose.deploy', targetType: 'compose_stack', targetId: String(stackId), serverId: server.id, result: 'ok', detail: 'save+deploy', ip });
      return { ...base, deployOk: true, output: dep.output };
    } catch (e: any) {
      await this.audit.record({ userId: user.id, action: 'compose.deploy', targetType: 'compose_stack', targetId: String(stackId), serverId: server.id, result: 'error', detail: e?.response?.code ?? 'DEPLOY_ERROR', ip });
      return { ...base, deployOk: false, output: '', message: `文件已保存，但部署失败：${e?.response?.message ?? 'docker compose up -d 失败'}（可看容器日志后重试部署）` };
    }
  }

  /** 新建栈：父目录须存在、目标目录不存在或为空；写 compose.yml+.env，可选立即部署。 */
  async composeCreate(
    user: User,
    dto: { serverId?: number; confirm?: boolean; parentDir: string; name: string; template?: string; composeContent?: string; envContent?: string; deploy?: boolean },
    ip?: string,
  ) {
    await this.features?.assertEnabled(user, 'docker');
    const server = await this.resolveServer(user, dto.serverId);
    if (!server) throw apiError(HttpStatus.NOT_FOUND, 'NO_SERVER', '尚未添加服务器');
    const name = (dto.name ?? '').trim();
    await this.assertWriteGate(user, 'compose.create', 'compose_stack', name || '(unnamed)', server.id, dto.confirm, ip);
    const nameErr = validateStackName(name);
    if (nameErr) throw apiError(HttpStatus.BAD_REQUEST, 'COMPOSE_NAME_INVALID', nameErr);
    const parentErr = validateParentDir(dto.parentDir ?? '');
    if (parentErr) throw apiError(HttpStatus.BAD_REQUEST, 'COMPOSE_PARENT_INVALID', parentErr);
    const parentDir = normalizeDir(dto.parentDir.trim());
    const workingDir = `${parentDir}/${name}`;
    if (server.connType !== 'agent' && !isMockMode(this.cfg) && !this.hasSsh(server)) {
      await this.audit.record({ userId: user.id, action: 'compose.create', targetType: 'compose_stack', targetId: name, serverId: server.id, result: 'denied', detail: 'COMPOSE_SSH_REQUIRED', ip });
      throw this.sshRequiredError('新建 Compose 栈', server);
    }
    const tplName = (['blank', 'nginx', 'redis', 'alpine'].includes(dto.template ?? '') ? dto.template : 'blank') as ComposeTemplate;
    const tpl = composeTemplate(tplName, name);
    const composeContent = dto.composeContent ?? tpl.compose;
    const envContent = dto.envContent ?? tpl.env;
    const v = await this.composeValidate(user, { serverId: server.id, composeContent, envContent });
    if (!v.ok) {
      await this.audit.record({ userId: user.id, action: 'compose.create', targetType: 'compose_stack', targetId: name, serverId: server.id, result: 'denied', detail: 'COMPOSE_VALIDATE_FAILED', ip });
      throw apiError(HttpStatus.BAD_REQUEST, 'COMPOSE_VALIDATE_FAILED', `校验未通过，未创建：\n${v.errors.join('\n')}`);
    }
    if (server.connType === 'agent') {
      if (!this.agentHub) throw this.sshRequiredError('新建 Compose 栈', server);
      // hub 验 docker_write+全局开关+父目录在扫描目录内；agent 验父目录存在/目标为空
      try {
        await this.agentHub.composeCreate(user, server, {
          parentDir, name, composeContent, envContent, scanDirs: this.scanDirs(server),
        });
      } catch (e: any) {
        const code = e?.response?.code ?? '';
        const msg = String(e?.response?.message ?? '');
        if (code === 'AGENT_CMD_FAILED' && msg.includes('COMPOSE_PARENT_NOT_FOUND'))
          throw apiError(HttpStatus.BAD_REQUEST, 'COMPOSE_PARENT_NOT_FOUND', `父目录 ${parentDir} 不存在，请先在服务器上建好或换一个已有目录（如 /opt/stacks）`);
        if (code === 'AGENT_CMD_FAILED' && msg.includes('COMPOSE_DIR_NOT_EMPTY'))
          throw apiError(HttpStatus.CONFLICT, 'COMPOSE_DIR_NOT_EMPTY', `${workingDir} 已存在且非空，为防覆盖已有栈已拒绝；换个栈名，或先在服务器上确认该目录`);
        throw e;
      }
    } else if (!isMockMode(this.cfg)) {
      const cmd = [
        `if [ ! -d ${shellQuote(parentDir)} ]; then echo __HN_PARENT_MISSING__; exit 3; fi`,
        `if [ -e ${shellQuote(workingDir)} ] && [ -n "$(ls -A ${shellQuote(workingDir)} 2>/dev/null)" ]; then echo __HN_NOT_EMPTY__; exit 4; fi`,
        `mkdir -p ${shellQuote(workingDir)}`,
        this.writeFileSnippet(`${workingDir}/compose.yml`, composeContent, false),
        this.writeFileSnippet(`${workingDir}/.env`, envContent, false),
        'echo __HN_OK__',
      ].join(' && ');
      // 前两条是 if 语句不能直接 && 串联退出码，改分号串联并靠标记判断
      const script = cmd.replace('exit 3; fi &&', 'exit 3; fi;').replace('exit 4; fi &&', 'exit 4; fi;');
      const r = await sshExec(server, this.cfg, script, 60000);
      if (r.stdout.includes('__HN_PARENT_MISSING__'))
        throw apiError(HttpStatus.BAD_REQUEST, 'COMPOSE_PARENT_NOT_FOUND', `父目录 ${parentDir} 不存在，请先在服务器上建好或换一个已有目录（如 /opt/stacks）`);
      if (r.stdout.includes('__HN_NOT_EMPTY__'))
        throw apiError(HttpStatus.CONFLICT, 'COMPOSE_DIR_NOT_EMPTY', `${workingDir} 已存在且非空，为防覆盖已有栈已拒绝；换个栈名，或先在服务器上确认该目录`);
      if (!r.stdout.includes('__HN_OK__')) {
        await this.audit.record({ userId: user.id, action: 'compose.create', targetType: 'compose_stack', targetId: name, serverId: server.id, result: 'error', detail: `exit=${r.code}`, ip });
        throw apiError(HttpStatus.BAD_GATEWAY, 'COMPOSE_CREATE_FAILED', '创建目录/文件失败（父目录权限？）');
      }
    }
    const parsed = parseComposeFileHead(composeContent);
    const dirHash = sha256Hex(workingDir);
    const existing = await this.stacksRepo.findOne({ where: { serverId: server.id, dirHash } });
    const row = {
      serverId: server.id, name, workingDir, dirHash,
      configFiles: `${workingDir}/compose.yml`, source: 'scan' as const,
      services: JSON.stringify(parsed.services), discoveredAt: new Date(),
    };
    const saved = existing
      ? await this.stacksRepo.save(Object.assign(existing, row))
      : await this.stacksRepo.save(this.stacksRepo.create(row));
    await this.audit.record({
      userId: user.id, action: 'compose.create', targetType: 'compose_stack', targetId: String(saved.id),
      serverId: server.id, result: 'ok', detail: isMockMode(this.cfg) && server.connType !== 'agent' ? 'mock executor' : workingDir, ip,
    });
    const base = { ok: true, created: true, mock: isMockMode(this.cfg) && server.connType !== 'agent', stackId: saved.id, name, workingDir };
    if (!dto.deploy) return base;
    try {
      const dep = await this.runDeploy(user, server, saved, false);
      await this.audit.record({ userId: user.id, action: 'compose.deploy', targetType: 'compose_stack', targetId: String(saved.id), serverId: server.id, result: 'ok', detail: 'create+deploy', ip });
      return { ...base, deployOk: true, output: dep.output };
    } catch (e: any) {
      await this.audit.record({ userId: user.id, action: 'compose.deploy', targetType: 'compose_stack', targetId: String(saved.id), serverId: server.id, result: 'error', detail: e?.response?.code ?? 'DEPLOY_ERROR', ip });
      return { ...base, deployOk: false, output: '', message: `栈已创建，但部署失败：${e?.response?.message ?? 'docker compose up -d 失败'}` };
    }
  }

  /**
   * 部署执行本体（composeDeploy/save/create 共用）：mock 假输出；
   * Agent 型经 hub 下发 compose.deploy（日志流式回传汇总，exit 非 0 抛错）；
   * 其余真实走 SSH docker compose up -d。
   */
  private async runDeploy(user: User, server: Server, stack: ComposeStack, pull: boolean): Promise<{ output: string }> {
    if (server.connType === 'agent') {
      if (!this.agentHub) throw this.sshRequiredError('Compose 部署', server);
      const configFiles = (stack.configFiles ?? '').split(',').map((f) => f.trim()).filter((f) => isSafeAbsPath(f));
      const timeoutMs = Math.min(Math.max(parseInt(this.cfg.get<string>('OPS_DEPLOY_TIMEOUT_MS', '180000'), 10) || 180000, 10000), 600000);
      let streamed = '';
      const r = await this.agentHub.composeDeploy(user, server, {
        dir: stack.workingDir, configFiles, pull, scanDirs: this.scanDirs(server),
      }, (chunk) => { streamed = (streamed + chunk).slice(-16000); }, timeoutMs);
      const output = (r?.output || streamed).trim().slice(-4000);
      if (!r || r.exitCode !== 0)
        throw apiError(HttpStatus.BAD_GATEWAY, 'COMPOSE_DEPLOY_FAILED',
          `docker compose up -d 失败（exit=${r?.exitCode ?? '?'}）：${output.slice(-500)}`);
      return { output };
    }
    if (isMockMode(this.cfg))
      return { output: `[mock] docker compose ${pull ? 'pull && ' : ''}up -d in ${stack.workingDir}\n[mock] containers started` };
    if (!this.hasSsh(server)) throw this.sshRequiredError('Compose 部署', server);
    const configFiles = (stack.configFiles ?? '').split(',').map((f) => f.trim()).filter((f) => isSafeAbsPath(f));
    if (!isSafeAbsPath(stack.workingDir))
      throw apiError(HttpStatus.BAD_REQUEST, 'COMPOSE_DIR_INVALID', 'stack 工作目录不合法，已拒绝部署');
    const fileArgs = configFiles.map((f) => `-f ${shellQuote(f)}`).join(' ');
    const compose = `docker compose ${fileArgs}`.trim();
    const cmd = `cd ${shellQuote(stack.workingDir)} && ${pull ? `${compose} pull && ` : ''}${compose} up -d`;
    const timeoutMs = Math.min(Math.max(parseInt(this.cfg.get<string>('OPS_DEPLOY_TIMEOUT_MS', '180000'), 10) || 180000, 10000), 600000);
    const { stdout, stderr, code } = await sshExec(server, this.cfg, cmd, timeoutMs);
    const output = `${stdout}\n${stderr}`.trim().slice(-4000);
    if (code !== 0)
      throw apiError(HttpStatus.BAD_GATEWAY, 'COMPOSE_DEPLOY_FAILED', `docker compose up -d 失败（exit=${code}）：${output.slice(-500)}`);
    return { output };
  }

  /**
   * 终端会话信息（WebSocket 本体在 terminal.service，默认禁用）。
   * 带 containerId 时自动探测可用 shell：全无返回 enabled:false + NO_SHELL
   * 友好提示（scratch 镜像），前端弹框直接展示，不盲连 WS 甩 OCI 报错。
   */
  async terminalSession(user: User, serverId: number, containerId?: string) {
    const server = await this.servers.getOwned(user, serverId); // 非本人 404
    const featureOn = this.features ? (await this.features.getForUser(user.id)).terminal : false;
    const envOn = this.terminalOn();
    const isAgent = server.connType === 'agent';
    // Agent 型全局写开关以 env 为准（mock 不冒充）；其余沿用 isWriteEnabled（含 mock）
    const writeOn = isAgent
      ? (this.agentHub ? this.agentHub.globalWriteEnabled() : this.cfg.get<string>('OPS_WRITE_ENABLED') === 'true')
      : this.writeOn();
    const agentTermOn = !isAgent || !!(server as any).agentTerminal;
    let enabled = featureOn && envOn && writeOn && dockerEnabled(server) && agentTermOn;
    let reason = enabled ? null
      : !dockerEnabled(server) ? 'DOCKER_DISABLED'
      : !featureOn ? 'FEATURE_DISABLED'
      : !envOn ? 'TERMINAL_DISABLED'
      : !writeOn ? 'OPS_WRITE_DISABLED'
      : 'AGENT_TERMINAL_DISABLED';
    let shell: string | null = null;
    if (enabled && containerId && CONTAINER_ID_RE.test(containerId) && this.terminal) {
      shell = await this.terminal.probeShell(server, containerId, undefined, user);
      if (!shell) { enabled = false; reason = 'NO_SHELL'; }
    }
    return {
      server: publicServer(server), enabled, mock: isMockMode(this.cfg) && !isAgent,
      wsPath: '/api/terminal/ws', shells: ['bash', 'sh', 'ash', 'zsh'], shell, writeEnabled: writeOn,
      agentTerminal: isAgent ? agentTermOn : null,
      agentOnline: isAgent ? (this.agentHub?.isOnline(server.id) ?? false) : null,
      ...(reason ? {
        code: reason,
        message: reason === 'NO_SHELL' ? NO_SHELL_MESSAGE
          : reason === 'AGENT_TERMINAL_DISABLED'
            ? '该服务器未开启 Agent 终端能力（默认关）：在个人中心编辑该服务器，打开「终端」后再试'
            : '容器终端默认禁用（需功能开关 terminal + 管理员开启终端与写操作）',
      } : {}),
    };
  }

  async auditList(user: User, limit = 100) {
    return { logs: await this.audit.listForUser(user.id, limit) };
  }
}
