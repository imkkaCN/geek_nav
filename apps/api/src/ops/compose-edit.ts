import { COMPOSE_FILENAMES, isSafeAbsPath } from './compose';

/**
 * Compose 编辑/新建的纯函数层：路径安全、栈名、基础 YAML/.env 校验、模板。
 * 真校验在 ops.service 里用 SSH 临时目录跑 `docker compose config -q`；
 * 这里先挡明显错误（空文件、Tab 缩进、无 services、服务无 image/build），
 * 给前端即时、好懂的中文提示。所有路径只允许栈 workingDir 内的
 * compose 文件与 .env，禁止穿越到目录外。
 */

export const COMPOSE_MAX_BYTES = 256 * 1024;
export const STACK_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** 系统目录禁止作为新建栈父目录（防误写系统路径）。 */
const FORBIDDEN_PARENT = ['/', '/etc', '/usr', '/bin', '/sbin', '/boot', '/proc', '/sys', '/dev', '/lib', '/lib64', '/var/lib/docker'];

export function normalizeDir(d: string): string {
  return d.replace(/\/+$/, '') || '/';
}

export function validateStackName(name: string): string | null {
  if (!STACK_NAME_RE.test(name ?? ''))
    return '栈名只能用小写字母、数字、-、_，以字母或数字开头，最长 64 个字符（会用作目录名与 Compose 项目名）';
  return null;
}

export function validateParentDir(dir: string): string | null {
  const d = normalizeDir((dir ?? '').trim());
  if (!isSafeAbsPath(d)) return '父目录必须是绝对路径，只允许字母、数字、.、_、-、/（如 /opt/stacks）';
  if (FORBIDDEN_PARENT.includes(d) || FORBIDDEN_PARENT.some((f) => f !== '/' && d.startsWith(f + '/')))
    return `父目录 ${d} 是系统目录，不能在这里新建栈，请换到 /opt/stacks 等数据目录`;
  if (d.split('/').filter(Boolean).length < 1) return '父目录不能是根目录 /，请选 /opt/stacks 等目录';
  return null;
}

/** 栈内可编辑文件：workingDir 下的 compose 文件（优先已发现的 configFiles[0]）与 .env。 */
export function stackFilePaths(workingDir: string, configFiles: string[]): { composePath: string; envPath: string } | null {
  const dir = normalizeDir(workingDir ?? '');
  if (!isSafeAbsPath(dir) || dir === '/') return null;
  const inDir = (configFiles ?? []).find((f) => {
    const p = f.trim();
    return isSafeAbsPath(p) && normalizeDir(p.slice(0, p.lastIndexOf('/'))) === dir &&
      COMPOSE_FILENAMES.includes(p.slice(p.lastIndexOf('/') + 1));
  });
  return { composePath: inDir ?? `${dir}/compose.yml`, envPath: `${dir}/.env` };
}

/** 基础 compose YAML 校验，返回中文错误列表（空 = 通过基础校验）。 */
export function validateComposeBasic(content: string): string[] {
  const errors: string[] = [];
  if (!content || !content.trim()) return ['Compose 内容为空，至少需要 services 和一个服务'];
  if (Buffer.byteLength(content, 'utf8') > COMPOSE_MAX_BYTES) errors.push('Compose 文件过大（上限 256KB）');
  const lines = content.split('\n');
  lines.forEach((line, i) => {
    if (/^\t/.test(line) || /^ +\t/.test(line))
      errors.push(`第 ${i + 1} 行用了 Tab 缩进，YAML 只允许空格缩进`);
  });
  if (errors.length) return errors;
  if (!/^services\s*:/m.test(content)) {
    errors.push('缺少顶层 services:，Compose 文件必须在 services 下定义至少一个服务');
    return errors;
  }
  // services 下一级服务名（2 空格缩进），逐个检查块内有 image 或 build
  const svcStarts: { name: string; line: number }[] = [];
  let inServices = false;
  lines.forEach((line, i) => {
    if (/^\S/.test(line)) inServices = /^services\s*:/.test(line);
    if (!inServices) return;
    const m = line.match(/^ {2}([A-Za-z0-9._-]+)\s*:\s*(#.*)?$/);
    if (m) svcStarts.push({ name: m[1], line: i });
  });
  if (!svcStarts.length) {
    errors.push('services 下没有服务：服务名要用 2 个空格缩进，如\nservices:\n  web:\n    image: nginx:alpine');
    return errors;
  }
  svcStarts.forEach((svc, idx) => {
    const end = idx + 1 < svcStarts.length ? svcStarts[idx + 1].line : lines.length;
    const block = lines.slice(svc.line + 1, end).join('\n');
    // 服务块在遇到下一个顶层键时截断
    const cut = block.search(/^\S/m);
    const body = cut >= 0 ? block.slice(0, cut) : block;
    if (!/^\s+(image|build)\s*:/m.test(body))
      errors.push(`服务「${svc.name}」缺少 image（或 build），Docker 不知道要运行什么镜像`);
  });
  return errors;
}

/** .env 基础校验：每行 KEY=VALUE / 注释 / 空行。 */
export function validateEnvBasic(content: string | null | undefined): string[] {
  if (content == null || content === '') return [];
  if (Buffer.byteLength(content, 'utf8') > COMPOSE_MAX_BYTES) return ['.env 文件过大（上限 256KB）'];
  const errors: string[] = [];
  content.split('\n').forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    if (!/^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(t))
      errors.push(`.env 第 ${i + 1} 行格式不对，应为 KEY=VALUE（如 TZ=Asia/Shanghai）`);
  });
  return errors;
}

export type ComposeTemplate = 'blank' | 'nginx' | 'redis' | 'alpine';

export function composeTemplate(tpl: ComposeTemplate, name: string): { compose: string; env: string } {
  switch (tpl) {
    case 'nginx':
      return {
        compose: `name: ${name}\nservices:\n  web:\n    image: nginx:1.27-alpine\n    container_name: ${name}-web\n    restart: unless-stopped\n    ports:\n      - "\${WEB_PORT:-8080}:80"\n    environment:\n      - TZ=\${TZ:-Asia/Shanghai}\n`,
        env: 'TZ=Asia/Shanghai\nWEB_PORT=8080\n',
      };
    case 'redis':
      return {
        compose: `name: ${name}\nservices:\n  redis:\n    image: redis:7-alpine\n    container_name: ${name}-redis\n    restart: unless-stopped\n    ports:\n      - "127.0.0.1:\${REDIS_PORT:-6379}:6379"\n    volumes:\n      - ./data:/data\n    environment:\n      - TZ=\${TZ:-Asia/Shanghai}\n`,
        env: 'TZ=Asia/Shanghai\nREDIS_PORT=6379\n',
      };
    case 'alpine':
      return {
        compose: `name: ${name}\nservices:\n  app:\n    image: alpine:3.20\n    container_name: ${name}-app\n    restart: unless-stopped\n    command: ["sh", "-c", "while true; do sleep 3600; done"]\n    environment:\n      - TZ=\${TZ:-Asia/Shanghai}\n`,
        env: 'TZ=Asia/Shanghai\n',
      };
    default:
      return {
        compose: `name: ${name}\nservices:\n  app:\n    image: # TODO 填镜像，如 nginx:1.27-alpine\n    restart: unless-stopped\n`,
        env: 'TZ=Asia/Shanghai\n',
      };
  }
}
