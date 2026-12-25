import { HttpStatus } from '@nestjs/common';
import { apiError } from '../common/errors';
import { DockerTransport } from './docker-transport';

/**
 * Docker Engine API 只读客户端 + 归一化。
 * 安全约定：inspect 的 Config.Env 脱敏回传（敏感键名/带口令 URL 的值 ***，
 * 常含密码/Token）；labels 里键名含 secret/token/password/key 的值打码；
 * 错误只回友好文案。
 */

const SECRET_LABEL = /(secret|token|password|passwd|credential|private[_-]?key)/i;
const SECRET_ENV = /(pass|secret|token|key|auth|credential|dsn|private|cert|salt|sign)/i;
/** 环境变量脱敏：键名保留，敏感键/带口令 URL 的值打码，其余截断展示。 */
export function sanitizeEnv(env: string[] | null | undefined): { key: string; value: string; masked: boolean }[] {
  return (env ?? []).slice(0, 200).map((line) => {
    const i = String(line).indexOf('=');
    const key = i >= 0 ? String(line).slice(0, i) : String(line);
    const value = i >= 0 ? String(line).slice(i + 1) : '';
    const masked = SECRET_ENV.test(key) || /:\/\/[^/@\s]+:[^/@\s]+@/.test(value);
    return { key, value: masked ? '***' : value.slice(0, 256), masked };
  });
}
export function sanitizeLabels(labels: Record<string, string> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(labels ?? {})) out[k] = SECRET_LABEL.test(k) ? '***' : String(v).slice(0, 512);
  return out;
}

export interface ComposeRef { project: string; service: string | null; workingDir: string | null; configFiles: string | null }
export function composeRefFromLabels(labels: Record<string, string> | null | undefined): ComposeRef | null {
  const project = labels?.['com.docker.compose.project'];
  if (!project) return null;
  return {
    project,
    service: labels?.['com.docker.compose.service'] ?? null,
    workingDir: labels?.['com.docker.compose.project.working_dir'] ?? null,
    configFiles: labels?.['com.docker.compose.project.config_files'] ?? null,
  };
}

export function normalizeContainer(c: any) {
  return {
    id: c.Id, shortId: String(c.Id).slice(0, 12),
    name: (c.Names?.[0] ?? '').replace(/^\//, ''),
    image: c.Image, state: c.State, status: c.Status,
    createdAt: c.Created ? new Date(c.Created * 1000).toISOString() : null,
    ports: (c.Ports ?? []).map((p: any) => ({
      privatePort: p.PrivatePort, publicPort: p.PublicPort ?? null, type: p.Type, ip: p.IP ?? null,
    })),
    labels: sanitizeLabels(c.Labels),
    compose: composeRefFromLabels(c.Labels),
    mounts: (c.Mounts ?? []).map((m: any) => ({ type: m.Type, name: m.Name ?? null, source: m.Source ?? null, destination: m.Destination })),
  };
}

export function normalizeImage(i: any) {
  return {
    id: i.Id, shortId: String(i.Id).replace(/^sha256:/, '').slice(0, 12),
    repoTags: i.RepoTags ?? [], dangling: !i.RepoTags?.length,
    sizeBytes: i.Size ?? null,
    createdAt: i.Created ? new Date(i.Created * 1000).toISOString() : null,
    labels: sanitizeLabels(i.Labels),
  };
}

export function normalizeVolume(v: any) {
  return {
    name: v.Name, driver: v.Driver, mountpoint: v.Mountpoint, scope: v.Scope ?? null,
    createdAt: v.CreatedAt ?? null, labels: sanitizeLabels(v.Labels),
  };
}

export function normalizeNetwork(n: any) {
  const cfg = n.IPAM?.Config?.[0] ?? {};
  return {
    id: n.Id, shortId: String(n.Id).slice(0, 12), name: n.Name, driver: n.Driver, scope: n.Scope ?? null,
    internal: !!n.Internal, attachable: !!n.Attachable,
    subnet: cfg.Subnet ?? null, gateway: cfg.Gateway ?? null,
    containerCount: n.Containers ? Object.keys(n.Containers).length : 0,
    labels: sanitizeLabels(n.Labels),
  };
}

/** inspect 归一化：Env 脱敏后回传（敏感值 ***），只留运维需要看的字段。 */
export function normalizeInspect(d: any) {
  return {
    id: d.Id, name: String(d.Name ?? '').replace(/^\//, ''), image: d.Image,
    imageName: d.Config?.Image ?? null,
    createdAt: d.Created ?? null, restartCount: d.RestartCount ?? 0, platform: d.Platform ?? null,
    state: {
      status: d.State?.Status ?? null, running: !!d.State?.Running,
      startedAt: d.State?.StartedAt ?? null, finishedAt: d.State?.FinishedAt ?? null,
      exitCode: d.State?.ExitCode ?? null, health: d.State?.Health?.Status ?? null,
      oomKilled: !!d.State?.OOMKilled,
    },
    config: {
      hostname: d.Config?.Hostname ?? null, user: d.Config?.User ?? null,
      workingDir: d.Config?.WorkingDir ?? null,
      cmd: d.Config?.Cmd ?? null, entrypoint: d.Config?.Entrypoint ?? null,
      labels: sanitizeLabels(d.Config?.Labels),
      compose: composeRefFromLabels(d.Config?.Labels),
      env: sanitizeEnv(d.Config?.Env),
    },
    ports: Object.entries(d.NetworkSettings?.Ports ?? {}).flatMap(([spec, binds]: [string, any]) =>
      (binds?.length ? binds : [null]).map((b: any) => ({
        containerPort: spec, hostIp: b?.HostIp || null, hostPort: b?.HostPort || null,
      }))),
    hostConfig: {
      restartPolicy: d.HostConfig?.RestartPolicy?.Name ?? null,
      networkMode: d.HostConfig?.NetworkMode ?? null,
      privileged: !!d.HostConfig?.Privileged, readonlyRootfs: !!d.HostConfig?.ReadonlyRootfs,
    },
    mounts: (d.Mounts ?? []).map((m: any) => ({
      type: m.Type, name: m.Name ?? null, source: m.Source ?? null, destination: m.Destination, rw: m.RW !== false,
    })),
    networks: Object.entries(d.NetworkSettings?.Networks ?? {}).map(([name, v]: [string, any]) => ({
      name, ipAddress: v?.IPAddress || null, gateway: v?.Gateway || null,
    })),
  };
}

/** Docker 日志多路复用帧（非 TTY 时每帧 8 字节头）解包；纯文本原样返回。 */
export function demuxLogs(buf: Buffer): string {
  if (buf.length < 8 || ![0, 1, 2].includes(buf[0]) || buf[1] !== 0 || buf[2] !== 0 || buf[3] !== 0)
    return buf.toString('utf8');
  let out = '', off = 0;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off + 4);
    if (len < 0 || off + 8 + len > buf.length) break;
    out += buf.subarray(off + 8, off + 8 + len).toString('utf8');
    off += 8 + len;
  }
  return out || buf.toString('utf8');
}

export class DockerClient {
  constructor(private transport: DockerTransport) {}
  get kind() { return this.transport.kind; }
  async close() { await this.transport.close(); }

  private async json<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.transport.request(method, path, body);
    if (res.status === 404) throw apiError(HttpStatus.NOT_FOUND, 'DOCKER_NOT_FOUND', 'Docker 对象不存在（容器可能已被删除）');
    if (res.status === 304) return undefined as T; // start 已运行 / stop 已停止
    if (res.status >= 400) {
      let msg = '';
      try { msg = JSON.parse(res.body.toString('utf8')).message ?? ''; } catch {}
      throw apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_API_ERROR',
        `Docker 返回错误（${res.status}）${msg ? `：${String(msg).slice(0, 200)}` : ''}`);
    }
    if (!res.body.length) return undefined as T;
    return JSON.parse(res.body.toString('utf8'));
  }

  async containers() { return (await this.json<any[]>('GET', '/containers/json?all=1')).map(normalizeContainer); }
  async rawContainers() { return this.json<any[]>('GET', '/containers/json?all=1'); }
  async images() { return (await this.json<any[]>('GET', '/images/json')).map(normalizeImage); }
  async volumes() { return ((await this.json<any>('GET', '/volumes')).Volumes ?? []).map(normalizeVolume); }
  async networks() { return (await this.json<any[]>('GET', '/networks')).map(normalizeNetwork); }
  async inspect(id: string) { return normalizeInspect(await this.json('GET', `/containers/${encodeURIComponent(id)}/json`)); }
  async version() {
    const v = await this.json<any>('GET', '/version');
    return { version: v.Version, apiVersion: v.ApiVersion, os: v.Os, arch: v.Arch };
  }
  async info() {
    const i = await this.json<any>('GET', '/info');
    return {
      name: i.Name ?? null, containers: i.Containers ?? null, containersRunning: i.ContainersRunning ?? null,
      containersStopped: i.ContainersStopped ?? null, images: i.Images ?? null,
      cpuCores: i.NCPU ?? null, memTotalBytes: i.MemTotal ?? null,
      serverVersion: i.ServerVersion ?? null, operatingSystem: i.OperatingSystem ?? null,
    };
  }
  async logs(id: string, tail: number): Promise<string[]> {
    const res = await this.transport.request('GET',
      `/containers/${encodeURIComponent(id)}/logs?stdout=1&stderr=1&timestamps=1&tail=${tail}`);
    if (res.status === 404) throw apiError(HttpStatus.NOT_FOUND, 'DOCKER_NOT_FOUND', '容器不存在（可能已被删除）');
    if (res.status >= 400) throw apiError(HttpStatus.BAD_GATEWAY, 'DOCKER_API_ERROR', `读取容器日志失败（${res.status}）`);
    const text = demuxLogs(res.body.subarray(0, 512 * 1024));
    return text.split('\n').filter((l) => l.length > 0).slice(-tail);
  }
  /** 写操作（调用方已做权限/开关/确认/审计门控）：start/stop/restart。 */
  async containerAction(id: string, action: 'start' | 'stop' | 'restart', timeoutSec?: number) {
    const q = action !== 'start' && timeoutSec != null ? `?t=${timeoutSec}` : '';
    await this.json('POST', `/containers/${encodeURIComponent(id)}/${action}${q}`);
    return { ok: true, action, containerId: id };
  }
}
