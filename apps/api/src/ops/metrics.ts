/**
 * 监控指标形状与 SSH 只读采集解析。
 * agent 上报与 SSH 采集共用 MetricInput；落库/Redis/摘要在 monitor.service。
 */

export interface MetricInput {
  cpuPct?: number | null;
  memUsedMb?: number | null;
  memTotalMb?: number | null;
  diskUsedMb?: number | null;
  diskTotalMb?: number | null;
  load1?: number | null;
  load5?: number | null;
  load15?: number | null;
  netRxBytes?: number | null;
  netTxBytes?: number | null;
  uptimeSec?: number | null;
  hostname?: string | null;
  cpuCores?: number | null;
  containerRunning?: number | null;
  containerTotal?: number | null;
  // 哪吒 State/Host 对照字段（设计参考 nezhahq/nezha，WTFPL）
  swapUsedMb?: number | null; swapTotalMb?: number | null;
  tcpConnCount?: number | null; udpConnCount?: number | null; processCount?: number | null;
  platform?: string | null; arch?: string | null; cpuModel?: string | null;
}

export const pct = (used?: number | null, total?: number | null): number | null =>
  used != null && total != null && total > 0 ? Math.round((used / total) * 1000) / 10 : null;

export function summarize(m: MetricInput) {
  return {
    cpuPct: m.cpuPct ?? null,
    memPct: pct(m.memUsedMb, m.memTotalMb),
    diskPct: pct(m.diskUsedMb, m.diskTotalMb),
    load1: m.load1 ?? null,
    uptimeSec: m.uptimeSec ?? null,
    containerRunning: m.containerRunning ?? null,
    containerTotal: m.containerTotal ?? null,
  };
}

/**
 * SSH 只读采集固定脚本（无任何插值）：/proc 两次采样算 CPU%，meminfo/loadavg/
 * uptime/net/dev、df 根分区、nproc、hostname、docker 容器计数（无 docker 时为空）。
 */
export const COLLECT_SCRIPT = [
  'echo ===STAT1; head -1 /proc/stat',
  'sleep 1',
  'echo ===STAT2; head -1 /proc/stat',
  'echo ===MEM; grep -E "^(MemTotal|MemAvailable|SwapTotal|SwapFree):" /proc/meminfo; echo ===CGROUP; cat /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.current 2>/dev/null; grep ^inactive_file /sys/fs/cgroup/memory.stat 2>/dev/null; cat /sys/fs/cgroup/memory/memory.limit_in_bytes /sys/fs/cgroup/memory/memory.usage_in_bytes 2>/dev/null',
  'echo ===LOAD; cat /proc/loadavg',
  'echo ===UPTIME; cat /proc/uptime',
  'echo ===NET; cat /proc/net/dev',
  'echo ===DF; df -kP / | tail -1',
  'echo ===NPROC; nproc 2>/dev/null || grep -c ^processor /proc/cpuinfo',
  'echo ===HOST; hostname',
  'echo ===CONN; cat /proc/net/tcp /proc/net/tcp6 2>/dev/null | wc -l; cat /proc/net/udp /proc/net/udp6 2>/dev/null | wc -l; ls -d /proc/[0-9]* 2>/dev/null | wc -l',
  'echo ===HOSTINFO; uname -s; uname -m; grep -m1 "model name" /proc/cpuinfo',
  'echo ===DOCKER; docker ps -q 2>/dev/null | wc -l; docker ps -aq 2>/dev/null | wc -l',
].join('; ');

function sections(stdout: string): Record<string, string> {
  const out: Record<string, string> = {};
  let cur = '';
  for (const line of stdout.split('\n')) {
    const m = line.match(/^===(\w+)$/);
    if (m) { cur = m[1]; out[cur] = ''; }
    else if (cur) out[cur] += line + '\n';
  }
  return out;
}

function cpuPctFromStat(a: string, b: string): number | null {
  const parse = (s: string) => {
    const nums = s.trim().split(/\s+/).slice(1).map(Number);
    if (nums.length < 4 || nums.some(Number.isNaN)) return null;
    const idle = nums[3] + (nums[4] ?? 0);
    return { idle, total: nums.reduce((x, y) => x + y, 0) };
  };
  const s1 = parse(a), s2 = parse(b);
  if (!s1 || !s2 || s2.total <= s1.total) return null;
  const busy = 1 - (s2.idle - s1.idle) / (s2.total - s1.total);
  return Math.round(Math.min(Math.max(busy, 0), 1) * 1000) / 10;
}

/** 解析 COLLECT_SCRIPT 输出；缺哪段哪项为 null，不编造。 */
export function parseCollectOutput(stdout: string): MetricInput {
  const s = sections(stdout);
  const m: MetricInput = {};
  if (s.STAT1 && s.STAT2) m.cpuPct = cpuPctFromStat(s.STAT1, s.STAT2);
  const memTotal = s.MEM?.match(/MemTotal:\s+(\d+)\s*kB/);
  const memAvail = s.MEM?.match(/MemAvailable:\s+(\d+)\s*kB/);
  if (memTotal) {
    m.memTotalMb = Math.round(Number(memTotal[1]) / 1024);
    if (memAvail) m.memUsedMb = Math.round((Number(memTotal[1]) - Number(memAvail[1])) / 1024);
  }
  // cgroup 上限小于 meminfo 时以限额为准（LXC/容器限额，防误报物理机内存）
  const cgNums = (s.CGROUP ?? '').trim().split(/\s+/).filter(Boolean);
  const cgLimit = cgNums.map(Number).find((v) => v > 0 && v < 2 ** 62);
  if (cgLimit && memTotal && cgLimit < Number(memTotal[1]) * 1024) {
    m.memTotalMb = Math.round(cgLimit / 1048576);
    const cgUsed = cgNums.map(Number).filter((v) => v > 0 && v !== cgLimit)[0];
    const inactive = Number((s.CGROUP ?? '').match(/inactive_file\s+(\d+)/)?.[1] ?? 0);
    if (cgUsed) m.memUsedMb = Math.min(m.memTotalMb, Math.round(Math.max(0, cgUsed - inactive) / 1048576));
  }
  const swapTotal = s.MEM?.match(/SwapTotal:\s+(\d+)\s*kB/);
  const swapFree = s.MEM?.match(/SwapFree:\s+(\d+)\s*kB/);
  if (swapTotal) { m.swapTotalMb = Math.round(Number(swapTotal[1]) / 1024); if (swapFree) m.swapUsedMb = Math.round((Number(swapTotal[1]) - Number(swapFree[1])) / 1024); }
  const conn = (s.CONN ?? '').trim().split('\n').map((x) => parseInt(x, 10));
  if (conn.length >= 3 && !conn.some(Number.isNaN)) {
    m.tcpConnCount = Math.max(0, conn[0] - 1); m.udpConnCount = Math.max(0, conn[1] - 1); m.processCount = conn[2];
  }
  const hi = (s.HOSTINFO ?? '').trim().split('\n');
  if (hi[0]) m.platform = hi[0].trim().slice(0, 64);
  if (hi[1]) m.arch = hi[1].trim().slice(0, 64);
  const cm = (s.HOSTINFO ?? '').match(/model name\s*:\s*(.+)/);
  if (cm) m.cpuModel = cm[1].trim().slice(0, 128);
  const load = s.LOAD?.trim().split(/\s+/).map(Number);
  if (load && load.length >= 3 && !load.slice(0, 3).some(Number.isNaN)) [m.load1, m.load5, m.load15] = load;
  const up = parseFloat(s.UPTIME ?? '');
  if (!Number.isNaN(up)) m.uptimeSec = Math.floor(up);
  if (s.NET) {
    let rx = 0, tx = 0, seen = false;
    for (const line of s.NET.split('\n')) {
      const mm = line.match(/^\s*([^:\s]+):\s*(.*)$/);
      if (!mm || mm[1] === 'lo') continue;
      const cols = mm[2].trim().split(/\s+/).map(Number);
      if (cols.length >= 9 && !Number.isNaN(cols[0]) && !Number.isNaN(cols[8])) { rx += cols[0]; tx += cols[8]; seen = true; }
    }
    if (seen) { m.netRxBytes = rx; m.netTxBytes = tx; }
  }
  const df = s.DF?.trim().split(/\s+/);
  if (df && df.length >= 4) {
    const totalKb = Number(df[1]), usedKb = Number(df[2]);
    if (!Number.isNaN(totalKb) && !Number.isNaN(usedKb)) {
      m.diskTotalMb = Math.round(totalKb / 1024);
      m.diskUsedMb = Math.round(usedKb / 1024);
    }
  }
  const nproc = parseInt(s.NPROC ?? '', 10);
  if (!Number.isNaN(nproc) && nproc > 0) m.cpuCores = nproc;
  const host = s.HOST?.trim();
  if (host) m.hostname = host.slice(0, 128);
  const dockerLines = (s.DOCKER ?? '').trim().split('\n').map((x) => parseInt(x, 10));
  if (dockerLines.length >= 2 && !dockerLines.some(Number.isNaN)) {
    // docker 不可用时 wc -l 也会输出 0/0，与"真的没容器"无法区分；两者都为 0 时按未知处理更诚实
    if (dockerLines[0] > 0 || dockerLines[1] > 0) {
      m.containerRunning = dockerLines[0];
      m.containerTotal = dockerLines[1];
    }
  }
  return m;
}

/** 历史点抽稀到至多 max 个（等距取样，保留首尾）。 */
export function downsample<T>(points: T[], max: number): T[] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]);
}
