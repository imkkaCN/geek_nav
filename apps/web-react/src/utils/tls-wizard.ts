/**
 * Docker TCP+TLS 向导：
 * 一键脚本按填写的 host 生成 SAN（IP 走 IP:、域名走 DNS:），
 * 普通用户执行自动 sudo 提权（证书落 /etc/docker/tls），
 * 写 daemon.json 前备份、保留原配置、校验 JSON，
 * systemd ExecStart 带 -H 时加 drop-in 避免与 daemon.json hosts 冲突，
 * 重启 Docker 失败自动回滚；成功整段输出 ---CA---/---CERT---/---KEY---，
 * 粘贴回本站自动拆分。脚本幂等，可重跑。
 */
export function buildTlsScript(hostRaw: string): string {
  const h = (hostRaw || '').trim().replace(/[^A-Za-z0-9._:\-]/g, '') || '你的服务器IP或域名'
  return [
    '# 在目标服务器上整段粘贴执行（普通用户即可，会自动 sudo 提权并提示输密码；执行完会重启 Docker）',
    '# 不懂这段脚本在干什么就不要复制执行；只在自己拥有、完全信任的机器上运行。',
    "# 整段是一个 bash heredoc：shell 先读完整段再执行，sudo 输密码不会吃掉后面的行。",
    "bash <<'HOME_NAV_TLS_EOF'",
    'set -e',
    `HOST="${h}"`,
    'for c in openssl python3 systemctl; do command -v "$c" >/dev/null || { echo "缺少 $c，请先安装再重跑" >&2; exit 1; }; done',
    'if [ "$(id -u)" = "0" ]; then SUDO=""; else SUDO="sudo"; echo "需要 sudo 提权，请输入当前用户密码："; sudo -v; fi',
    'WORK=$(mktemp -d); trap \'rm -rf "$WORK"\' EXIT; cd "$WORK"',
    'if echo "$HOST" | grep -Eq "^[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+$"; then SAN="IP:$HOST"; else SAN="DNS:$HOST"; fi',
    'openssl genrsa -out ca-key.pem 4096 2>/dev/null',
    'openssl req -new -x509 -days 3650 -key ca-key.pem -sha256 -out ca.pem -subj "/CN=geeknav-ca" 2>/dev/null',
    'openssl genrsa -out server-key.pem 4096 2>/dev/null',
    'openssl req -subj "/CN=$HOST" -sha256 -new -key server-key.pem -out server.csr 2>/dev/null',
    'printf "subjectAltName = %s\\n" "$SAN" > ext.cnf',
    'openssl x509 -req -days 3650 -sha256 -in server.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -out server-cert.pem -extfile ext.cnf 2>/dev/null',
    'openssl genrsa -out key.pem 4096 2>/dev/null',
    'openssl req -subj "/CN=client" -new -key key.pem -out client.csr 2>/dev/null',
    'printf "extendedKeyUsage = clientAuth\\n" > ext2.cnf',
    'openssl x509 -req -days 3650 -sha256 -in client.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -out cert.pem -extfile ext2.cnf 2>/dev/null',
    '# 证书落 /etc/docker/tls（CA 私钥不落盘，脚本结束随临时目录删除）',
    '$SUDO install -d -m 700 /etc/docker/tls',
    '$SUDO install -m 644 ca.pem server-cert.pem /etc/docker/tls/',
    '$SUDO install -m 600 server-key.pem /etc/docker/tls/',
    'TS=$(date +%Y%m%d%H%M%S); BACKUP=""; DROPIN=/etc/systemd/system/docker.service.d/geeknav-tls.conf; DROPIN_BACKUP=""',
    'if $SUDO test -f /etc/docker/daemon.json; then BACKUP=/etc/docker/daemon.json.bak-$TS; $SUDO cp -a /etc/docker/daemon.json "$BACKUP"; echo "原 daemon.json 已备份到 $BACKUP"; fi',
    'if $SUDO test -f "$DROPIN"; then DROPIN_BACKUP=$DROPIN.bak-$TS; $SUDO cp -a "$DROPIN" "$DROPIN_BACKUP"; fi',
    'rollback() {',
    '  echo "!! Docker 重启/验证失败，正在回滚…" >&2',
    '  if [ -n "$BACKUP" ]; then $SUDO cp -a "$BACKUP" /etc/docker/daemon.json; else $SUDO rm -f /etc/docker/daemon.json; fi',
    '  if [ -n "$DROPIN_BACKUP" ]; then $SUDO cp -a "$DROPIN_BACKUP" "$DROPIN"; else $SUDO rm -f "$DROPIN"; fi',
    '  $SUDO systemctl daemon-reload || true',
    '  $SUDO systemctl restart docker || true',
    '  echo "已回滚到执行前配置。看日志排查：journalctl -u docker -n 50" >&2',
    '}',
    '# 保留 daemon.json 原有其它配置，只改 hosts/tls 四项；原文件不是合法 JSON 直接停（未改动）',
    'if ! $SUDO python3 - <<PYEOF',
    'import json,os,sys',
    'path="/etc/docker/daemon.json"',
    'cfg={}',
    'if os.path.exists(path):',
    '    try:',
    '        with open(path) as f: cfg=json.load(f)',
    '    except Exception as e:',
    '        print("原 daemon.json 不是合法 JSON，未做任何改动：%s" % e, file=sys.stderr); sys.exit(2)',
    'cfg["hosts"]=["unix:///var/run/docker.sock","tcp://0.0.0.0:2376"]',
    'cfg["tlsverify"]=True',
    'cfg["tlscacert"]="/etc/docker/tls/ca.pem"',
    'cfg["tlscert"]="/etc/docker/tls/server-cert.pem"',
    'cfg["tlskey"]="/etc/docker/tls/server-key.pem"',
    'tmp=path+".new"',
    'with open(tmp,"w") as f: json.dump(cfg,f,indent=2)',
    'with open(tmp) as f: json.load(f)',
    'os.replace(tmp,path)',
    'PYEOF',
    'then echo "写 daemon.json 失败，未重启 Docker。" >&2; exit 1; fi',
    '# systemd 单元带 -H 时与 daemon.json hosts 冲突：drop-in 去掉 -H，保留 containerd 参数',
    '# drop-in 可能 600 权限（如 proxy.conf）：必须 sudo cat，且 stderr 吞掉不吓人',
    'if $SUDO systemctl cat docker 2>/dev/null | grep -Eq "^ExecStart=.* -H "; then',
    '  DOCKERD=$(command -v dockerd || echo /usr/sbin/dockerd)',
    '  EXTRA=""; $SUDO systemctl cat docker 2>/dev/null | grep -q -- "--containerd=" && EXTRA=" --containerd=/run/containerd/containerd.sock"',
    '  $SUDO install -d /etc/systemd/system/docker.service.d',
    '  printf "[Service]\\nExecStart=\\nExecStart=%s%s\\n" "$DOCKERD" "$EXTRA" | $SUDO tee "$DROPIN" >/dev/null',
    '  $SUDO systemctl daemon-reload',
    'fi',
    'echo "正在重启 Docker（容器会短暂中断）…"',
    'if ! $SUDO systemctl restart docker; then rollback; exit 1; fi',
    'OK=0; for i in $(seq 1 15); do if $SUDO docker info >/dev/null 2>&1; then OK=1; break; fi; sleep 1; done',
    'if [ "$OK" != "1" ]; then rollback; exit 1; fi',
    '# 真验证 2376 TLS：用刚生成的客户端证书请求 /version',
    'if command -v curl >/dev/null; then',
    '  if echo "$HOST" | grep -Eq "^[0-9.]+$"; then URL="https://$HOST:2376/version"; RESOLVE=""; else URL="https://$HOST:2376/version"; RESOLVE="--resolve $HOST:2376:127.0.0.1"; fi',
    '  if ! curl -sf $RESOLVE --cacert ca.pem --cert cert.pem --key key.pem "$URL" >/dev/null; then echo "2376 TLS 验证失败" >&2; rollback; exit 1; fi',
    'fi',
    'echo "Docker 已重启，2376 TLS 已开启并验证通过。（重跑脚本会换新证书，旧证书作废，粘贴新输出即可）"',
    'echo ""',
    'echo "===== 复制下面整段，粘贴回本站 ====="',
    'echo "---CA---"; cat ca.pem',
    'echo "---CERT---"; cat cert.pem',
    'echo "---KEY---"; cat key.pem',
    'echo "===== 复制到这里结束 ====="',
    'HOME_NAV_TLS_EOF',
  ].join('\n')
}

/** 粘贴整段输出自动拆 ca/cert/key；无标记时按 PEM 块顺序兜底。 */
export function parseTlsPaste(text: string): { ca: string; cert: string; key: string } {
  const grab = (a: string, b: string | null) => {
    const m = text.match(new RegExp(`---${a}---([\\s\\S]*?)${b ? `---${b}---` : '(?:=====|$)'}`))
    return m ? m[1].trim() : ''
  }
  let ca = grab('CA', 'CERT')
  let cert = grab('CERT', 'KEY')
  let key = grab('KEY', null)
  if (!ca || !cert || !key) {
    const blocks = text.match(/-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g) || []
    if (blocks.length >= 3) [ca, cert, key] = blocks.slice(0, 3)
  }
  return { ca, cert, key }
}
