import { composeRefFromLabels } from './docker-client';

/**
 * Compose 发现：容器 labels（project/working_dir/config_files/service）与
 * 目录扫描（compose.yml 等文件）两路合并，按 working_dir 归一去重。
 * 纯函数部分在此，SSH/本地 fs 扫描在 ops.service。
 */

export interface DiscoveredStack {
  name: string;
  workingDir: string;
  configFiles: string[];
  services: string[];
  source: 'labels' | 'scan' | 'both';
  containers: { id: string; name: string; service: string | null; state: string }[];
}

const normDir = (d: string) => d.replace(/\/+$/, '') || '/';
const basename = (p: string) => normDir(p).split('/').filter(Boolean).pop() ?? p;
/** 默认自动扫描根目录（只读）：/opt/stacks 与其父级 /opt、/srv、/home。
 *  服务器配置 composeDirs 是在此基础上追加的自定义目录（可多个）。 */
export const DEFAULT_SCAN_DIRS = ['/opt/stacks', '/opt', '/srv', '/home'];
export const SCAN_MAX_DEPTH = 4;
export const SCAN_SKIP_DIRS = ['node_modules', '.git'];
export function resolveScanDirs(custom?: string | null): string[] {
  const extra = (custom ?? '').split(/[,\n]/).map((d) => d.trim()).filter(Boolean);
  return [...new Set([...DEFAULT_SCAN_DIRS, ...extra])];
}
export const COMPOSE_FILENAMES = ['compose.yml', 'compose.yaml', 'docker-compose.yml', 'docker-compose.yaml'];
export const isComposeFile = (p: string) => COMPOSE_FILENAMES.includes(basename(p));
/** 扫描回来的路径再校验一遍字符集，防奇怪文件名进后续命令。 */
export const isSafeAbsPath = (p: string) => /^\/[A-Za-z0-9._/-]+$/.test(p) && !p.includes('..');

export function stacksFromContainers(rawContainers: any[]): DiscoveredStack[] {
  const byDir = new Map<string, DiscoveredStack>();
  const noDir: DiscoveredStack[] = [];
  for (const c of rawContainers) {
    const ref = composeRefFromLabels(c.Labels);
    if (!ref) continue;
    const container = {
      id: c.Id, name: (c.Names?.[0] ?? '').replace(/^\//, ''),
      service: ref.service, state: c.State,
    };
    if (!ref.workingDir) {
      let s = noDir.find((x) => x.name === ref.project);
      if (!s) { s = { name: ref.project, workingDir: '', configFiles: [], services: [], source: 'labels', containers: [] }; noDir.push(s); }
      s.containers.push(container);
      if (ref.service && !s.services.includes(ref.service)) s.services.push(ref.service);
      continue;
    }
    const dir = normDir(ref.workingDir);
    let s = byDir.get(dir);
    if (!s) {
      s = {
        name: ref.project, workingDir: dir,
        configFiles: (ref.configFiles ?? '').split(',').map((f) => f.trim()).filter(Boolean),
        services: [], source: 'labels', containers: [],
      };
      byDir.set(dir, s);
    }
    s.containers.push(container);
    if (ref.service && !s.services.includes(ref.service)) s.services.push(ref.service);
  }
  return [...byDir.values(), ...noDir];
}

/** 极简 compose 文件头解析：顶层 name: 与 services: 下一级服务名（不做完整 YAML）。 */
export function parseComposeFileHead(content: string): { name: string | null; services: string[] } {
  let name: string | null = null;
  const services: string[] = [];
  let inServices = false;
  for (const line of content.split('\n').slice(0, 400)) {
    if (/^\S/.test(line)) inServices = /^services\s*:/.test(line);
    const nameM = line.match(/^name\s*:\s*['"]?([A-Za-z0-9._-]+)['"]?\s*$/);
    if (nameM && !name) name = nameM[1];
    if (inServices) {
      const svcM = line.match(/^ {2}([A-Za-z0-9._-]+)\s*:\s*$/);
      if (svcM && !services.includes(svcM[1])) services.push(svcM[1]);
    }
  }
  return { name, services };
}

/** 扫描结果：文件绝对路径 + 可选文件头内容 → stacks（同目录多文件合并，优先 compose.yml）。 */
export function stacksFromScan(files: { path: string; head?: string }[]): DiscoveredStack[] {
  const byDir = new Map<string, DiscoveredStack>();
  for (const f of files) {
    if (!isComposeFile(f.path) || !isSafeAbsPath(f.path)) continue;
    const dir = normDir(f.path.slice(0, f.path.length - basename(f.path).length));
    const parsed = f.head ? parseComposeFileHead(f.head) : { name: null, services: [] };
    let s = byDir.get(dir);
    if (!s) {
      s = { name: parsed.name ?? basename(dir), workingDir: dir, configFiles: [], services: [], source: 'scan', containers: [] };
      byDir.set(dir, s);
    }
    if (!s.configFiles.includes(f.path)) s.configFiles.push(f.path);
    for (const svc of parsed.services) if (!s.services.includes(svc)) s.services.push(svc);
    if (parsed.name) s.name = parsed.name;
  }
  for (const s of byDir.values())
    s.configFiles.sort((a, b) => COMPOSE_FILENAMES.indexOf(basename(a)) - COMPOSE_FILENAMES.indexOf(basename(b)));
  return [...byDir.values()];
}

/** labels 与 scan 合并：同 working_dir → both，字段互补（labels 的 project 名优先，scan 的 services 补齐）。 */
export function mergeStacks(fromLabels: DiscoveredStack[], fromScan: DiscoveredStack[]): DiscoveredStack[] {
  const byDir = new Map<string, DiscoveredStack>();
  for (const s of fromLabels) byDir.set(s.workingDir || `name:${s.name}`, { ...s, containers: [...s.containers], services: [...s.services], configFiles: [...s.configFiles] });
  for (const s of fromScan) {
    const hit = byDir.get(s.workingDir);
    if (!hit) { byDir.set(s.workingDir, s); continue; }
    hit.source = 'both';
    if (!hit.configFiles.length) hit.configFiles = s.configFiles;
    for (const svc of s.services) if (!hit.services.includes(svc)) hit.services.push(svc);
  }
  return [...byDir.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** 解析 SSH 扫描输出：===FILE <path> 分段，后跟文件头。 */
export function parseScanOutput(stdout: string): { path: string; head: string }[] {
  const out: { path: string; head: string }[] = [];
  let cur: { path: string; head: string } | null = null;
  for (const line of stdout.split('\n')) {
    const m = line.match(/^===FILE (\/.+)$/);
    if (m) { cur = { path: m[1].trim(), head: '' }; out.push(cur); }
    else if (cur) cur.head += line + '\n';
  }
  return out.filter((f) => isComposeFile(f.path));
}

/**
 * 路径是否落在扫描目录内（Agent Compose 读/写/部署防穿越，服务端与 agent 双校验）：
 * 必须是安全绝对路径、规范化后等于扫描根或在其子目录下；含 .. 一律拒绝。
 * labels 发现但不在扫描目录内的栈需先在服务器设置里把目录加进 composeDirs。
 */
export function isPathInScanDirs(p: string, scanDirs: string[]): boolean {
  if (!p || !isSafeAbsPath(p)) return false;
  const norm = normDir(p);
  if (norm === '/') return false;
  return scanDirs.some((d) => {
    const root = normDir(d);
    return isSafeAbsPath(root) && (norm === root || norm.startsWith(root + '/'));
  });
}
