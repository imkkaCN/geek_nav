/**
 * Agent 反连一键安装命令（监控 + Docker 只读/写 + Compose + 终端，能力分级）。
 * - 命令含直连地址 agentPublicUrl（服务端 AGENT_PUBLIC_URL）与 token，
 *   绝不用面板 CDN 域名：长连接经 CDN 会被掐，agent 必须直连。
 * - 有 python3 直接装 Python 版；没有 python3 时执行中让用户选：
 *   1) 安装 python3 后继续（apt/apk/dnf/yum/pacman，需 sudo）
 *   2) 静态二进制（Go 编译，amd64/arm64/arm，不用 python，默认推荐）
 *   选择从 /dev/tty 读（命令本身走 heredoc stdin，不能从 stdin 读）；
 *   无终端时默认 2。自动化可预设 GEEKNAV_AGENT_CHOICE=1|2（旧 HN_AGENT_CHOICE 兼容）。
 * - 没有 curl/wget 时同样让用户选：1) 装 curl 2) 装 wget；
 *   无终端默认 1。自动化可预设 GEEKNAV_DOWNLOAD_CHOICE=1|2（旧 HN_DOWNLOAD_CHOICE 兼容）。
 * - 无 systemd user 且没有可用 crontab 时让用户选自启方式：
 *   1) 安装 cron 后写 @reboot 2) 登录自启（~/.profile，不用装东西，默认）
 *   3) 不设置自启。自动化可预设 GEEKNAV_AUTOSTART_CHOICE=1|2|3。
 * - 配置 ~/.config/geeknav-agent/config.json（600，含 token）；先 --once 验证
 *   连通+上报，成功才启用服务：systemd user 优先，nohup+自启兜底。
 */
export function buildReverseAgentInstallCommand(opts: {
  agentPublicUrl: string
  installBaseUrl: string
  token: string
}): string {
  const base = opts.installBaseUrl.replace(/\/+$/, '')
  const q = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`
  const config = JSON.stringify({ server: opts.agentPublicUrl, token: opts.token, intervalSec: 10 })
  return [
    `bash <<'GEEKNAV_AGENT_INSTALL_EOF'`,
    'set -e',
    '# 清理旧版 hn-agent，避免同 token 双 agent 并存',
    'systemctl --user disable --now hn-agent.service 2>/dev/null || true',
    'pkill -f "$HOME/.local/bin/hn-agent" 2>/dev/null || true',
    'mkdir -p "$HOME/.local/bin" "$HOME/.config/geeknav-agent" "$HOME/.local/share"',
    '# ---- 用系统包管理器装一个包（apt/apk/dnf/yum/pacman，需 sudo）----',
    'geeknav_install_pkg() {',
    '  GEEKNAV_SUDO=""; [ "$(id -u)" != "0" ] && GEEKNAV_SUDO=sudo',
    '  if command -v apt-get >/dev/null 2>&1; then $GEEKNAV_SUDO apt-get update && $GEEKNAV_SUDO apt-get install -y "$1"',
    '  elif command -v apk >/dev/null 2>&1; then $GEEKNAV_SUDO apk add --no-cache "$1"',
    '  elif command -v dnf >/dev/null 2>&1; then $GEEKNAV_SUDO dnf install -y "$1"',
    '  elif command -v yum >/dev/null 2>&1; then $GEEKNAV_SUDO yum install -y "$1"',
    '  elif command -v pacman >/dev/null 2>&1; then $GEEKNAV_SUDO pacman -Sy --noconfirm "$2"',
    '  else echo "没找到 apt/apk/dnf/yum/pacman，无法自动安装 $1" >&2; return 1; fi',
    '}',
    '# ---- 自启兜底：写 crontab @reboot（没 crontab 命令直接失败，不报错刷屏）----',
    'geeknav_write_crontab() {',
    '  command -v crontab >/dev/null 2>&1 || return 1',
    '  (crontab -l 2>/dev/null | grep -v \'geeknav-agent\'; echo "@reboot $GEEKNAV_EXEC >> $HOME/.local/share/geeknav-agent.log 2>&1") | crontab - 2>/dev/null',
    '}',
    '# ---- 装 cron（各发行版包名不同）并尽量启用服务 ----',
    'geeknav_install_cron() {',
    '  GEEKNAV_SUDO=""; [ "$(id -u)" != "0" ] && GEEKNAV_SUDO=sudo',
    '  if command -v apt-get >/dev/null 2>&1; then $GEEKNAV_SUDO apt-get update && $GEEKNAV_SUDO apt-get install -y cron',
    '  elif command -v apk >/dev/null 2>&1; then $GEEKNAV_SUDO apk add --no-cache dcron',
    '  elif command -v dnf >/dev/null 2>&1; then $GEEKNAV_SUDO dnf install -y cronie',
    '  elif command -v yum >/dev/null 2>&1; then $GEEKNAV_SUDO yum install -y cronie',
    '  elif command -v pacman >/dev/null 2>&1; then $GEEKNAV_SUDO pacman -Sy --noconfirm cronie',
    '  else echo "没找到 apt/apk/dnf/yum/pacman，无法自动安装 cron" >&2; return 1; fi',
    '  command -v crontab >/dev/null 2>&1 || return 1',
    '  $GEEKNAV_SUDO systemctl enable --now cron >/dev/null 2>&1 || $GEEKNAV_SUDO systemctl enable --now crond >/dev/null 2>&1 || true',
    '  $GEEKNAV_SUDO service cron start >/dev/null 2>&1 || $GEEKNAV_SUDO service crond start >/dev/null 2>&1 || true',
    '  if command -v rc-update >/dev/null 2>&1; then $GEEKNAV_SUDO rc-update add dcron default >/dev/null 2>&1 || $GEEKNAV_SUDO rc-update add crond default >/dev/null 2>&1 || true; $GEEKNAV_SUDO rc-service dcron start >/dev/null 2>&1 || $GEEKNAV_SUDO rc-service crond start >/dev/null 2>&1 || true; fi',
    '}',
    '# ---- 登录自启：不用装东西，登录 shell 时拉起（已运行不重复启动）----',
    'geeknav_profile_autostart() {',
    '  cat > "$HOME/.local/bin/geeknav-agent-autostart.sh" <<GEEKNAV_AGENT_AUTOSTART_EOF',
    '#!/bin/sh',
    '# geeknav-agent 登录自启',
    'if command -v pgrep >/dev/null 2>&1 && pgrep -f "$HOME/.local/bin/geeknav-agent" >/dev/null 2>&1; then exit 0; fi',
    'nohup $GEEKNAV_EXEC >> "$HOME/.local/share/geeknav-agent.log" 2>&1 &',
    'GEEKNAV_AGENT_AUTOSTART_EOF',
    '  chmod 700 "$HOME/.local/bin/geeknav-agent-autostart.sh"',
    '  for GEEKNAV_PROFILE in "$HOME/.profile" "$HOME/.bash_profile" "$HOME/.zprofile"; do',
    '    if [ "$GEEKNAV_PROFILE" = "$HOME/.profile" ] || [ -f "$GEEKNAV_PROFILE" ]; then',
    '      GEEKNAV_PROFILE_TMP="$(mktemp 2>/dev/null || echo "$HOME/.geeknav-agent-profile.tmp")"',
    '      grep -v \'geeknav-agent-autostart\' "$GEEKNAV_PROFILE" > "$GEEKNAV_PROFILE_TMP" 2>/dev/null || true',
    '      echo \'[ -x "$HOME/.local/bin/geeknav-agent-autostart.sh" ] && "$HOME/.local/bin/geeknav-agent-autostart.sh" # geeknav-agent\' >> "$GEEKNAV_PROFILE_TMP"',
    '      cat "$GEEKNAV_PROFILE_TMP" > "$GEEKNAV_PROFILE" && rm -f "$GEEKNAV_PROFILE_TMP"',
    '    fi',
    '  done',
    '}',
    '# ---- 选运行方式：有 python3 直接用；没有则让用户选装 python3 / 静态二进制 ----',
    'GEEKNAV_MODE=python',
    'if ! command -v python3 >/dev/null 2>&1; then',
    '  echo "这台机器没有 python3，选择安装方式："',
    '  echo "  1) 安装 python3 后继续（需要 sudo 和包管理器）"',
    '  echo "  2) 静态二进制（不用 python，推荐）"',
    '  GEEKNAV_CHOICE="${GEEKNAV_AGENT_CHOICE:-${HN_AGENT_CHOICE:-}}"',
    '  if [ -z "$GEEKNAV_CHOICE" ] && [ -r /dev/tty ]; then',
    '    printf "请输入 1 或 2 [2]: " > /dev/tty 2>/dev/null || true',
    '    read GEEKNAV_CHOICE < /dev/tty 2>/dev/null || GEEKNAV_CHOICE=2',
    '  fi',
    '  case "$GEEKNAV_CHOICE" in',
    '    1)',
    '      geeknav_install_pkg python3 python || { echo "请重跑并选 2 静态二进制" >&2; exit 1; }',
    '      command -v python3 >/dev/null 2>&1 || { echo "python3 安装后仍不可用，请重跑并选 2" >&2; exit 1; }',
    '      GEEKNAV_MODE=python ;;',
    '    *) GEEKNAV_MODE=binary ;;',
    '  esac',
    'fi',
    '# ---- 下载 agent：有 curl/wget 直接用；都没有则让用户选装 curl / 装 wget ----',
    'geeknav_download() {',
    '  if command -v curl >/dev/null 2>&1; then curl -fsSL --connect-timeout 10 -m 120 "$1" -o "$2"; return; fi',
    '  if command -v wget >/dev/null 2>&1; then wget -qT 120 -O "$2" "$1"; return; fi',
    '  echo "这台机器没有 curl / wget，选择下载方式："',
    '  echo "  1) 安装 curl 后继续（需要 sudo 和包管理器）"',
    '  echo "  2) 安装 wget 后继续（需要 sudo 和包管理器）"',
    '  GEEKNAV_DL_CHOICE="${GEEKNAV_DOWNLOAD_CHOICE:-${HN_DOWNLOAD_CHOICE:-}}"',
    '  if [ -z "$GEEKNAV_DL_CHOICE" ] && [ -r /dev/tty ]; then',
    '    printf "请输入 1 或 2 [1]: " > /dev/tty 2>/dev/null || true',
    '    read GEEKNAV_DL_CHOICE < /dev/tty 2>/dev/null || GEEKNAV_DL_CHOICE=1',
    '  fi',
    '  case "$GEEKNAV_DL_CHOICE" in',
    '    1) geeknav_install_pkg curl curl && command -v curl >/dev/null 2>&1 || { echo "curl 没装上；请重跑选 2 装 wget" >&2; exit 1; }',
    '       curl -fsSL --connect-timeout 10 -m 120 "$1" -o "$2" ;;',
    '    2) geeknav_install_pkg wget wget && command -v wget >/dev/null 2>&1 || { echo "wget 没装上；请重跑选 1 装 curl" >&2; exit 1; }',
    '       wget -qT 120 -O "$2" "$1" ;;',
    '    *) geeknav_install_pkg curl curl && command -v curl >/dev/null 2>&1 || { echo "curl 没装上；请重跑选 2 装 wget" >&2; exit 1; }',
    '       curl -fsSL --connect-timeout 10 -m 120 "$1" -o "$2" ;;',
    '  esac',
    '}',
    'if [ "$GEEKNAV_MODE" = "binary" ]; then',
    '  case "$(uname -m)" in',
    '    x86_64|amd64) GEEKNAV_ARCH=amd64 ;;',
    '    aarch64|arm64) GEEKNAV_ARCH=arm64 ;;',
    '    armv7l|armv6l|armhf) GEEKNAV_ARCH=arm ;;',
    '    *) echo "不支持的架构 $(uname -m)：请重跑选 1 装 python3，或改用容器/SSH 方式" >&2; exit 1 ;;',
    '  esac',
    `  geeknav_download ${q(`${base}/api/agent/geeknav-agent-linux-`)}"$GEEKNAV_ARCH" "$HOME/.local/bin/geeknav-agent"`,
    '  chmod 700 "$HOME/.local/bin/geeknav-agent"',
    '  GEEKNAV_EXEC="$HOME/.local/bin/geeknav-agent"',
    'else',
    `  geeknav_download ${q(`${base}/api/agent/geeknav-agent.py`)} "$HOME/.local/bin/geeknav-agent.py"`,
    '  chmod 700 "$HOME/.local/bin/geeknav-agent.py"',
    '  GEEKNAV_EXEC="$(command -v python3) $HOME/.local/bin/geeknav-agent.py"',
    'fi',
    `cat > "$HOME/.config/geeknav-agent/config.json" <<'GEEKNAV_AGENT_CFG_EOF'`,
    config,
    'GEEKNAV_AGENT_CFG_EOF',
    'chmod 600 "$HOME/.config/geeknav-agent/config.json"',
    '# 先验证：连上 nav 并上报一次，失败直接退出、不启用服务',
    '$GEEKNAV_EXEC --once',
    'if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then',
    '  mkdir -p "$HOME/.config/systemd/user"',
    '  cat > "$HOME/.config/systemd/user/geeknav-agent.service" <<GEEKNAV_AGENT_UNIT_EOF',
    '[Unit]',
    'Description=GeekNav Agent (reverse connect, monitor + docker + compose + terminal)',
    'After=network-online.target',
    '[Service]',
    'ExecStart=$GEEKNAV_EXEC',
    'Restart=always',
    'RestartSec=5',
    '[Install]',
    'WantedBy=default.target',
    'GEEKNAV_AGENT_UNIT_EOF',
    '  systemctl --user daemon-reload',
    '  systemctl --user enable geeknav-agent.service',
    '  systemctl --user restart geeknav-agent.service',
    '  loginctl enable-linger "$USER" 2>/dev/null || true',
    '  echo "geeknav-agent 已安装并以 systemd user service 运行（systemctl --user status geeknav-agent 查看状态）"',
    'else',
    '  GEEKNAV_AUTOSTART=""',
    '  if geeknav_write_crontab; then GEEKNAV_AUTOSTART="crontab @reboot"; fi',
    '  if [ -z "$GEEKNAV_AUTOSTART" ]; then',
    '    echo "这台机器没有可用的 crontab，选择自启方式："',
    '    echo "  1) 安装 cron 后继续（需要 sudo 和包管理器）"',
    '    echo "  2) 登录自启（写入 ~/.profile，登录时自动启动，不用装东西）"',
    '    echo "  3) 不设置自启（重启后手动启动）"',
    '    GEEKNAV_AS_CHOICE="${GEEKNAV_AUTOSTART_CHOICE:-${GEEKNAV_AUTOSTART_CHOICE:-}}"',
    '    if [ -z "$GEEKNAV_AS_CHOICE" ] && [ -r /dev/tty ]; then',
    '      printf "请输入 1、2 或 3 [2]: " > /dev/tty 2>/dev/null || true',
    '      read GEEKNAV_AS_CHOICE < /dev/tty 2>/dev/null || GEEKNAV_AS_CHOICE=2',
    '    fi',
    '    case "$GEEKNAV_AS_CHOICE" in',
    '      1) if geeknav_install_cron && geeknav_write_crontab; then GEEKNAV_AUTOSTART="crontab @reboot"; else echo "cron 没装上，改用登录自启" >&2; geeknav_profile_autostart; GEEKNAV_AUTOSTART="登录自启"; fi ;;',
    '      3) GEEKNAV_AUTOSTART="无自启" ;;',
    '      *) geeknav_profile_autostart; GEEKNAV_AUTOSTART="登录自启" ;;',
    '    esac',
    '  fi',
    '  pkill -f \'(geeknav-agent|hn-agent)(\\.py)?$\' 2>/dev/null || true',
    '  nohup $GEEKNAV_EXEC >> "$HOME/.local/share/geeknav-agent.log" 2>&1 &',
    '  echo "geeknav-agent 已安装并后台运行（无 systemd user：nohup + $GEEKNAV_AUTOSTART，日志 ~/.local/share/geeknav-agent.log）"',
    'fi',
    'GEEKNAV_AGENT_INSTALL_EOF',
  ].join('\n')
}

/**
 * 容器方式（二选一）：python:3-alpine + docker.sock + 宿主根目录挂载。
 * 宿主不用装 python；--network/--uts host + /host/proc 让指标是宿主真实值
 * （LXC 里读到虚拟化限额，不会误报物理机内存），/host/{opt,srv,home}
 * 让 Compose 扫描/编辑能找到宿主栈文件。agent 已有 docker.sock，
 * 挂载不扩大权限边界（docker.sock 本身即宿主 root 等价）。
 */
export function buildReverseAgentContainerCommand(opts: {
  agentPublicUrl: string
  installBaseUrl: string
  token: string
}): string {
  const config = JSON.stringify({ server: opts.agentPublicUrl, token: opts.token, intervalSec: 10 })
  const scriptUrl = `${opts.installBaseUrl.replace(/\/+$/, '')}/api/agent/geeknav-agent.py`
  const inner = [
    'mkdir -p /config',
    `printf %s '${config.replace(/'/g, `'\\''`)}' > /config/config.json`,
    'chmod 600 /config/config.json',
    `wget -qT 30 -O /config/geeknav-agent.py '${scriptUrl.replace(/'/g, `'\\''`)}'`,
    'exec python3 /config/geeknav-agent.py --config /config/config.json',
  ].join(' && ')
  return [
    'docker rm -f geeknav-agent hn-agent 2>/dev/null; docker run -d --name geeknav-agent --restart unless-stopped \\',
    '  --network host --uts host -e GEEKNAV_HOST_ROOT=/host \\',
    '  -v /var/run/docker.sock:/var/run/docker.sock \\',
    '  -v /proc:/host/proc:ro -v /sys/fs/cgroup:/host/sys/fs/cgroup:ro \\',
    '  -v /opt:/host/opt -v /srv:/host/srv -v /home:/host/home \\',
    '  -v geeknav-agent-config:/config \\',
    `  python:3-alpine sh -c '${inner.replace(/'/g, `'\\''`)}'`,
  ].join('\n')
}

/**
 * Agent 卸载命令（宿主安装版）：停 systemd user service / 后台进程，
 * 删 crontab @reboot、登录自启（profile 行+脚本）、配置文件（含 token）、二进制/脚本与日志。
 * 只清理被管机器；导航里的服务器记录与 token 需在个人中心另行删除/轮换。
 */
export function buildReverseAgentUninstallCommand(): string {
  return [
    `bash <<'GEEKNAV_AGENT_UNINSTALL_EOF'`,
    'systemctl --user disable --now geeknav-agent.service hn-agent.service 2>/dev/null || true',
    'rm -f "$HOME/.config/systemd/user/geeknav-agent.service" "$HOME/.config/systemd/user/hn-agent.service"',
    'systemctl --user daemon-reload 2>/dev/null || true',
    `pkill -f "$HOME/.local/bin/geeknav-agent" 2>/dev/null || true`,
    `pkill -f "$HOME/.local/bin/hn-agent" 2>/dev/null || true`,
    'if command -v crontab >/dev/null 2>&1 && crontab -l >/dev/null 2>&1; then',
    '  GEEKNAV_CRON_TMP="$(mktemp 2>/dev/null || echo "$HOME/.geeknav-agent-crontab.tmp")"',
    `  crontab -l 2>/dev/null | grep -vE 'geeknav-agent|hn-agent' > "$GEEKNAV_CRON_TMP" || true`,
    '  crontab "$GEEKNAV_CRON_TMP" 2>/dev/null || true',
    '  rm -f "$GEEKNAV_CRON_TMP"',
    'fi',
    'for GEEKNAV_PROFILE in "$HOME/.profile" "$HOME/.bash_profile" "$HOME/.zprofile"; do',
    '  if [ -f "$GEEKNAV_PROFILE" ]; then',
    '    GEEKNAV_PROFILE_TMP="$(mktemp 2>/dev/null || echo "$HOME/.geeknav-agent-profile.tmp")"',
    `    grep -vE 'geeknav-agent-autostart|hn-agent-autostart' "$GEEKNAV_PROFILE" > "$GEEKNAV_PROFILE_TMP" || true`,
    '    cat "$GEEKNAV_PROFILE_TMP" > "$GEEKNAV_PROFILE" 2>/dev/null || true',
    '    rm -f "$GEEKNAV_PROFILE_TMP"',
    '  fi',
    'done',
    'rm -rf "$HOME/.config/geeknav-agent" "$HOME/.config/hn-agent" "$HOME/.local/bin/geeknav-agent" "$HOME/.local/bin/geeknav-agent.py" "$HOME/.local/bin/geeknav-agent-autostart.sh" "$HOME/.local/share/geeknav-agent.log" "$HOME/.local/bin/hn-agent" "$HOME/.local/bin/hn-agent.py" "$HOME/.local/bin/hn-agent-autostart.sh" "$HOME/.local/share/hn-agent.log"',
    'echo "geeknav-agent 已卸载（服务、配置、二进制/脚本、日志已删除）"',
    'GEEKNAV_AGENT_UNINSTALL_EOF',
  ].join('\n')
}

/** Agent 卸载命令（容器版）：删容器与配置卷（含 token）。 */
export function buildReverseAgentContainerUninstallCommand(): string {
  return [
    'docker rm -f geeknav-agent hn-agent 2>/dev/null || true',
    'docker volume rm geeknav-agent-config hn-agent-config 2>/dev/null || true',
    'echo "geeknav-agent 容器与配置卷已删除"',
  ].join('\n')
}
