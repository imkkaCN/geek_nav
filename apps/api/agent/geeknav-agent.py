#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GeekNav Agent（反连模式：监控 + Docker 只读/写 + Compose + 终端）。

形态：Python 3 标准库单文件，无第三方依赖，目标机只要 python3。
Agent 主动连回 nav 服务端 WebSocket（/api/agent/ws），不需要在被管机器
开任何入站端口，也不需要把 SSH/Docker TCP 暴露出来（参考哪吒/Beszel/Dockge）。

安全边界（能力分级，服务端逐命令校验开关后才下发，agent 侧白名单双保险）：
- 默认只上报指标（读 /proc、statvfs、docker 容器计数）；
- Docker 只读：仅转发白名单 GET 到本机 /var/run/docker.sock；
- Docker 写：仅放行 POST /containers/<id>/start|stop|restart，
  其余写方法/路径在 agent 侧直接拒绝；
- Compose：扫描/读/写/新建/部署的路径必须落在服务端下发的扫描目录内
  （防路径穿越，含符号链接逃逸），写文件前备份 .bak.时间戳；
  部署只执行 docker compose pull/up -d（固定 argv，无 shell 拼接）；
- 终端：容器 docker exec PTY 或宿主 shell PTY，经 WS 双向转发；
- token 只放在配置文件里（安装时写 600 权限），日志永不打印 token。

配置（JSON，默认 ~/.config/geeknav-agent/config.json，旧 ~/.config/hn-agent/ 兼容读取；
可用 --config 或环境变量 GEEKNAV_AGENT_CONFIG 指定）：
  {"server": "ws://192.168.1.12:3014", "token": "<agent token>",
   "intervalSec": 10, "dockerSocket": "/var/run/docker.sock"}
server 必须是直连地址（局域网 IP / 直连域名），不要填走 CDN 的面板域名：
长连接经 CDN 会被掐断。wss:// 走 TLS（证书校验开启）。
"""
import argparse
import base64
import hashlib
import json
import os
import platform
import posixpath
import random
import re
import shutil
import subprocess
import tempfile
import signal
import socket
import ssl
import struct
import sys
import threading
import time
import urllib.parse

AGENT_VERSION = "2.1.0"
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_FRAME_BYTES = 8 * 1024 * 1024       # 单帧上限（与服务端一致）
MAX_DOCKER_BODY = 4 * 1024 * 1024       # Docker 响应体上限（base64 后仍 < 服务端消息上限）
PING_INTERVAL_SEC = 30
DEAD_AFTER_SEC = 90                     # 这么久没收到任何帧（含 pong）判定连接已死，重连
MAX_CONCURRENT_CMDS = 4                 # agent 侧命令并发上限（服务端另有上限）
MAX_TERM_SESSIONS = 4                   # agent 侧终端会话上限
COMPOSE_MAX_BYTES = 256 * 1024          # compose/.env 在线编辑上限（与服务端一致）
COMPOSE_FILENAMES = ("compose.yml", "compose.yaml", "docker-compose.yml", "docker-compose.yaml")
SCAN_SKIP_DIRS = ("node_modules", ".git")
SCAN_MAX_DEPTH = 4
SCAN_MAX_FILES = 200
TERMINAL_SHELLS = ("bash", "sh", "ash", "zsh")
# Docker 白名单（与服务端 agent-hub 逐字一致，双保险）
DOCKER_READ_PATH_RE = re.compile(
    r"^/(containers/json|containers/[A-Za-z0-9][A-Za-z0-9_.-]{0,127}/(json|logs)"
    r"|images/json|volumes|networks|version|info)(\?.*)?$")
DOCKER_WRITE_PATH_RE = re.compile(
    r"^/containers/[A-Za-z0-9][A-Za-z0-9_.-]{0,127}/(start|stop|restart)(\?t=\d{1,3})?$")
SAFE_ABS_PATH_RE = re.compile(r"^/[A-Za-z0-9._/-]+$")
STACK_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
TERMINAL_ENV = [
    "TERM=xterm-256color", "COLORTERM=truecolor", "LANG=C.UTF-8",
    "LS_COLORS=di=01;34:ln=01;36:ex=01;32:*.tar=01;31:*.gz=01;31:*.zip=01;31",
    "GREP_COLORS=ms=01;31:mc=01;31:sl=:cx=:fn=35:ln=32:bn=32:se=36",
]

_stop = threading.Event()

# 容器版 agent：安装命令把宿主根目录挂到 /host 并设 GEEKNAV_HOST_ROOT=/host。
# 指标读宿主 /proc（LXC 里是虚拟化的限额值，容器自带 /proc 是物理宿主机值，
# 如 PVE 62G 会误报到 4G 的 LXC 上）；Compose 文件按宿主路径翻译后读写。
HOST_ROOT = os.environ.get("GEEKNAV_HOST_ROOT", "").rstrip("/")
if HOST_ROOT and not os.path.isdir(HOST_ROOT):
    HOST_ROOT = ""


def _host_path(path):
    """逻辑宿主路径 -> agent 实际访问路径（容器版加 /host 前缀）。"""
    return HOST_ROOT + path if HOST_ROOT else path


def _proc_path(name):
    host = _host_path("/proc/" + name)
    return host if HOST_ROOT and os.path.exists(host) else "/proc/" + name


def _cgroup_mem_limit():
    """自身 cgroup 内存上限/用量（docker --memory / LXC 限额），无上限返回 (None, None)。
    v2: memory.max/current（用量扣 inactive_file）；v1: limit/usage_in_bytes。"""
    for base in ("/sys/fs/cgroup", _host_path("/sys/fs/cgroup")):
        try:
            with open(base + "/memory.max") as f:
                raw = f.read().strip()
            if raw and raw != "max":
                limit = int(raw)
                used = None
                try:
                    with open(base + "/memory.current") as f:
                        used = int(f.read().strip())
                    inactive = 0
                    with open(base + "/memory.stat") as f:
                        for line in f:
                            if line.startswith("inactive_file "):
                                inactive = int(line.split()[1])
                    used = max(0, used - inactive)
                except (OSError, ValueError):
                    pass
                if limit > 0:
                    return limit, used
        except (OSError, ValueError):
            pass
        try:
            with open(base + "/memory/memory.limit_in_bytes") as f:
                limit = int(f.read().strip())
            # v1 无上限时是天文数字（接近 2^63），超过物理内存视为无上限
            if 0 < limit < (1 << 62):
                used = None
                try:
                    with open(base + "/memory/memory.usage_in_bytes") as f:
                        used = int(f.read().strip())
                except (OSError, ValueError):
                    pass
                return limit, used
        except (OSError, ValueError):
            pass
    return None, None


def log(msg):
    print("[%s] %s" % (time.strftime("%Y-%m-%d %H:%M:%S"), msg), flush=True)


# ---------------------------------------------------------------- 配置

def load_config(path):
    with open(path, "r", encoding="utf-8") as f:
        cfg = json.load(f)
    server = str(cfg.get("server") or "").strip()
    token = str(cfg.get("token") or "").strip()
    if not server or not token:
        raise ValueError("config 缺少 server/token: %s" % path)
    u = urllib.parse.urlparse(server)
    if u.scheme not in ("ws", "wss") or not u.hostname:
        raise ValueError("server 必须是 ws:// 或 wss:// 直连地址: %s" % server)
    interval = cfg.get("intervalSec") or 10
    try:
        interval = max(5, min(300, int(interval)))
    except (TypeError, ValueError):
        interval = 10
    return {
        "server": server.rstrip("/"),
        "token": token,
        "intervalSec": interval,
        "dockerSocket": str(cfg.get("dockerSocket") or "/var/run/docker.sock"),
    }


# ---------------------------------------------------------------- WebSocket 客户端（RFC6455）

class WsError(Exception):
    pass


class WsAuthError(WsError):
    """握手被拒（401/403）：token 无效或已被轮换，退避更久并明确日志。"""


class WsClient:
    """最小 RFC6455 客户端：masked 发送、ping/pong、close、分片重组。"""

    def __init__(self, url, token, timeout=15):
        u = urllib.parse.urlparse(url)
        self.scheme = u.scheme
        self.host = u.hostname
        self.port = u.port or (443 if u.scheme == "wss" else 80)
        path = u.path or ""
        if not path.endswith("/api/agent/ws"):
            path = path.rstrip("/") + "/api/agent/ws"
        self.path = path + (("?" + u.query) if u.query else "")
        self.token = token
        self.timeout = timeout
        self.sock = None
        self._buf = b""
        self._send_lock = threading.Lock()
        self.last_recv_at = time.time()

    def connect(self):
        raw = socket.create_connection((self.host, self.port), timeout=self.timeout)
        if self.scheme == "wss":
            ctx = ssl.create_default_context()
            raw = ctx.wrap_socket(raw, server_hostname=self.host)
        self.sock = raw
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        host_hdr = self.host if ":" not in self.host else "[%s]" % self.host
        if (self.scheme == "ws" and self.port != 80) or (self.scheme == "wss" and self.port != 443):
            host_hdr = "%s:%d" % (host_hdr, self.port)
        req = (
            "GET %s HTTP/1.1\r\n"
            "Host: %s\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            "Sec-WebSocket-Key: %s\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "x-agent-token: %s\r\n"
            "User-Agent: geeknav-agent/%s\r\n"
            "\r\n" % (self.path, host_hdr, key, self.token, AGENT_VERSION)
        )
        self.sock.sendall(req.encode("ascii"))
        # 读握手响应头（可能与后续帧同包，剩余字节留给帧解析）
        data = b""
        self.sock.settimeout(self.timeout)
        while b"\r\n\r\n" not in data:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise WsError("握手时连接被关闭")
            data += chunk
            if len(data) > 65536:
                raise WsError("握手响应过大")
        head, _, rest = data.partition(b"\r\n\r\n")
        self._buf = rest
        lines = head.decode("latin-1").split("\r\n")
        status = lines[0] if lines else ""
        if " 101" not in status:
            code = status.split(" ")[1] if len(status.split(" ")) > 1 else "?"
            self.close()
            if code in ("401", "403"):
                raise WsAuthError("服务端拒绝连接（HTTP %s）：token 无效或已被轮换，请在面板重新生成安装命令" % code)
            raise WsError("握手失败：%s" % status[:120])
        expect = base64.b64encode(
            hashlib.sha1((key + WS_GUID).encode("ascii")).digest()).decode("ascii")
        accept = ""
        for line in lines[1:]:
            if line.lower().startswith("sec-websocket-accept:"):
                accept = line.split(":", 1)[1].strip()
        if accept != expect:
            self.close()
            raise WsError("握手校验失败（Sec-WebSocket-Accept 不符），对方可能不是 GeekNav 服务端")
        self.last_recv_at = time.time()
        # 握手后切回阻塞读：静默判死由主循环 DEAD_AFTER_SEC 检查后 close() 打断，
        # 不能留着握手超时，否则空闲 15 秒 reader 就误判断线反复重连。
        self.sock.settimeout(None)

    def _read_exact(self, n):
        while len(self._buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise WsError("连接已关闭")
            self._buf += chunk
        out, self._buf = self._buf[:n], self._buf[n:]
        return out

    def recv_message(self):
        """阻塞读一条完整消息（文本/二进制），自动回 pong；close 抛 WsError。"""
        payload = b""
        opcode = None
        while True:
            b0, b1 = self._read_exact(2)
            fin = bool(b0 & 0x80)
            op = b0 & 0x0F
            masked = bool(b1 & 0x80)
            length = b1 & 0x7F
            if length == 126:
                length = struct.unpack(">H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack(">Q", self._read_exact(8))[0]
            if length > MAX_FRAME_BYTES:
                raise WsError("帧过大（%d 字节），断开" % length)
            mask = self._read_exact(4) if masked else None
            data = self._read_exact(length) if length else b""
            if mask:
                data = bytes(c ^ mask[i % 4] for i, c in enumerate(data))
            self.last_recv_at = time.time()
            if op == 0x9:      # ping -> pong
                self._send_frame(0xA, data)
                continue
            if op == 0xA:      # pong
                continue
            if op == 0x8:      # close
                code = struct.unpack(">H", data[:2])[0] if len(data) >= 2 else 1005
                reason = data[2:].decode("utf-8", "replace")[:120] if len(data) > 2 else ""
                raise WsError("服务端关闭连接（code=%s %s）" % (code, reason))
            if op in (0x1, 0x2):
                opcode = op
                payload = data
            elif op == 0x0:    # continuation
                payload += data
                if len(payload) > MAX_FRAME_BYTES:
                    raise WsError("分片消息过大，断开")
            else:
                raise WsError("未知帧类型 %d" % op)
            if fin:
                return opcode, payload

    def _send_frame(self, opcode, payload):
        if isinstance(payload, str):
            payload = payload.encode("utf-8")
        mask = os.urandom(4)
        n = len(payload)
        if n < 126:
            head = struct.pack(">BB", 0x80 | opcode, 0x80 | n)
        elif n < 65536:
            head = struct.pack(">BBH", 0x80 | opcode, 0x80 | 126, n)
        else:
            head = struct.pack(">BBQ", 0x80 | opcode, 0x80 | 127, n)
        masked = bytes(c ^ mask[i % 4] for i, c in enumerate(payload))
        with self._send_lock:
            sock = self.sock
            if sock is None:
                raise WsError("连接已关闭")
            sock.sendall(head + mask + masked)

    def send_json(self, obj):
        self._send_frame(0x1, json.dumps(obj, ensure_ascii=False, separators=(",", ":")))

    def ping(self):
        self._send_frame(0x9, b"hn")

    def close(self):
        try:
            if self.sock:
                self.sock.close()
        except OSError:
            pass
        self.sock = None


# ---------------------------------------------------------------- 指标采集（只读）

def _read(path):
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            return f.read()
    except OSError:
        return ""


def _cpu_times():
    for line in _read(_proc_path("stat")).splitlines():
        if line.startswith("cpu "):
            nums = [int(x) for x in line.split()[1:]]
            idle = nums[3] + (nums[4] if len(nums) > 4 else 0)
            return sum(nums), idle
    return None


def collect_metrics(docker_socket):
    m = {}
    # CPU：两次采样 0.5s 算使用率（与 SSH 采集同口径）
    t1 = _cpu_times()
    if t1:
        time.sleep(0.5)
        t2 = _cpu_times()
        if t2 and t2[0] > t1[0]:
            busy = 1 - (t2[1] - t1[1]) / (t2[0] - t1[0])
            m["cpuPct"] = round(min(max(busy, 0.0), 1.0) * 1000) / 10
    mem = {}
    for line in _read(_proc_path("meminfo")).splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[0].endswith(":"):
            try:
                mem[parts[0][:-1]] = int(parts[1])
            except ValueError:
                pass
    if mem.get("MemTotal"):
        m["memTotalMb"] = round(mem["MemTotal"] / 1024)
        if mem.get("MemAvailable") is not None:
            m["memUsedMb"] = round((mem["MemTotal"] - mem["MemAvailable"]) / 1024)
    # 容器版（HOST_ROOT）：LXCFS 按读者 cgroup 虚拟化 meminfo，agent 容器里
    # MemAvailable 是自身用量口径（会接近总量、已用近 0）；改用宿主 cgroup
    # anon+slab 算已用，与 free 的 used 口径接近，总量仍取宿主 meminfo 限额。
    if HOST_ROOT and mem.get("MemTotal"):
        stat = {}
        for line in _read(_host_path("/sys/fs/cgroup/memory.stat")).splitlines():
            parts = line.split()
            if len(parts) == 2 and parts[0] in ("anon", "slab"):
                try:
                    stat[parts[0]] = int(parts[1])
                except ValueError:
                    pass
        if stat.get("anon"):
            m["memUsedMb"] = min(m["memTotalMb"],
                                  round((stat["anon"] + stat.get("slab", 0)) / 1048576))
    # cgroup 上限小于 meminfo 总量时以限额为准（容器/LXC 限额场景）
    cg_limit, cg_used = _cgroup_mem_limit()
    if cg_limit and mem.get("MemTotal") and cg_limit < mem["MemTotal"] * 1024:
        m["memTotalMb"] = round(cg_limit / 1048576)
        if cg_used is not None:
            m["memUsedMb"] = min(m["memTotalMb"], round(cg_used / 1048576))
    if mem.get("SwapTotal") is not None:
        m["swapTotalMb"] = round(mem["SwapTotal"] / 1024)
        if mem.get("SwapFree") is not None:
            m["swapUsedMb"] = round((mem["SwapTotal"] - mem["SwapFree"]) / 1024)
    load = _read(_proc_path("loadavg")).split()
    if len(load) >= 3:
        try:
            m["load1"], m["load5"], m["load15"] = float(load[0]), float(load[1]), float(load[2])
        except ValueError:
            pass
    up = _read(_proc_path("uptime")).split()
    if up:
        try:
            m["uptimeSec"] = int(float(up[0]))
        except ValueError:
            pass
    if HOST_ROOT:
        # LXCFS 把 uptime 虚拟化成 agent 容器存活时长；用宿主 btime + PID1
        # 启动时刻（starttime ticks，CLK_TCK=100）算被管机器真实 uptime。
        try:
            btime = 0
            for line in _read(_proc_path("stat")).splitlines():
                if line.startswith("btime "):
                    btime = int(line.split()[1])
            pid1 = _read(_proc_path("1/stat")).rsplit(") ", 1)[-1].split()
            start_ticks = int(pid1[19])  # field 22 starttime（comm 后第 20 个）
            if btime and start_ticks:
                real_up = int(time.time() - btime - start_ticks / 100)
                if real_up > 0:
                    m["uptimeSec"] = real_up
        except (ValueError, IndexError):
            pass
    rx = tx = 0
    seen = False
    for line in _read(_proc_path("net/dev")).splitlines():
        if ":" not in line:
            continue
        name, rest = line.split(":", 1)
        if name.strip() == "lo":
            continue
        cols = rest.split()
        if len(cols) >= 9:
            try:
                rx += int(cols[0]); tx += int(cols[8]); seen = True
            except ValueError:
                pass
    if seen:
        m["netRxBytes"], m["netTxBytes"] = rx, tx
    try:
        st = os.statvfs(_host_path("/opt") if HOST_ROOT and os.path.isdir(_host_path("/opt")) else (HOST_ROOT or "/"))
        m["diskTotalMb"] = round(st.f_blocks * st.f_frsize / 1048576)
        m["diskUsedMb"] = round((st.f_blocks - st.f_bfree) * st.f_frsize / 1048576)
    except OSError:
        pass
    m["cpuCores"] = (len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else os.cpu_count()) or None
    m["hostname"] = socket.gethostname()[:128]
    m["platform"] = platform.system()[:64] or None
    m["arch"] = platform.machine()[:32] or None
    for line in _read(_proc_path("cpuinfo")).splitlines():
        if line.lower().startswith("model name") and ":" in line:
            m["cpuModel"] = line.split(":", 1)[1].strip()[:128]
            break
    # 连接/进程数（哪吒对照字段，与旧 HTTP agent 同口径）
    def _lines(paths):
        n = 0
        for p in paths:
            n += _read(p).count("\n")
        return n
    tcp = _lines([_proc_path("net/tcp"), _proc_path("net/tcp6")])
    udp = _lines([_proc_path("net/udp"), _proc_path("net/udp6")])
    if tcp:
        m["tcpConnCount"] = max(0, tcp - 1)
    if udp:
        m["udpConnCount"] = max(0, udp - 1)
    try:
        m["processCount"] = sum(1 for e in os.listdir(_proc_path("")) if e.isdigit())
    except OSError:
        pass
    # Docker 容器计数（只读 GET；不可用则不填，不编造 0）
    docker_ok, running, total = docker_counts(docker_socket)
    m["dockerAvailable"] = docker_ok
    if docker_ok:
        m["containerRunning"] = running
        m["containerTotal"] = total
    return m


# ---------------------------------------------------------------- Docker（unix socket HTTP，白名单）

class AgentError(Exception):
    """带稳定错误码的 agent 执行错误（服务端按 errorCode 分支）。"""
    def __init__(self, code, message):
        super().__init__("%s：%s" % (code, message))
        self.code = code


def validate_docker_request(method, path):
    """docker.request 白名单（agent 侧双保险，与服务端一致）：
    GET 只读路径 -> 'read'；POST 容器 start/stop/restart -> 'write'；其余拒绝。"""
    if not isinstance(path, str) or not path.startswith("/") or ".." in path \
            or any(ord(c) <= 32 for c in path):
        raise AgentError("AGENT_READ_ONLY", "Docker 路径不合法，已拒绝")
    if method == "GET" and DOCKER_READ_PATH_RE.match(path):
        return "read"
    if method == "POST" and DOCKER_WRITE_PATH_RE.match(path):
        return "write"
    raise AgentError(
        "AGENT_READ_ONLY",
        "仅放行只读 GET（列表/详情/日志）与容器 start/stop/restart，其余 Docker 操作不执行")


def _docker_http(sock_path, method, path, body_obj=None, timeout=20, upgrade=False):
    """经 docker.sock 发 HTTP 请求。返回 (status, headers, body, sock, leftover)。
    upgrade=True 且服务端 101 时 sock 为劫持后的双向流（exec 终端），调用方负责关闭；
    其余情况 sock=None、body 为完整响应体。仅供本文件内部白名单/终端逻辑调用。"""
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(timeout)
    try:
        s.connect(sock_path)
        payload = b""
        headers = ["Host: docker", "Accept: application/json"]
        if body_obj is not None:
            payload = json.dumps(body_obj).encode("utf-8")
            headers.append("Content-Type: application/json")
            headers.append("Content-Length: %d" % len(payload))
        if upgrade:
            headers.append("Connection: Upgrade")
            headers.append("Upgrade: tcp")
        else:
            headers.append("Connection: close")
        req = ("%s %s HTTP/1.1\r\n%s\r\n\r\n" % (method, path, "\r\n".join(headers)))
        s.sendall(req.encode("ascii") + payload)
        data = b""
        while b"\r\n\r\n" not in data:
            chunk = s.recv(65536)
            if not chunk:
                break
            data += chunk
            if len(data) > 65536:
                raise AgentError("AGENT_CMD_FAILED", "Docker 响应头过大")
        head, _, body = data.partition(b"\r\n\r\n")
        lines = head.decode("latin-1").split("\r\n")
        status = int(lines[0].split(" ")[1]) if len(lines[0].split(" ")) > 1 else 0
        hdrs = {}
        for line in lines[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                hdrs[k.strip().lower()] = v.strip()
        if upgrade and status == 101:
            return status, hdrs, b"", s, body
        if hdrs.get("transfer-encoding", "").lower() == "chunked":
            body = _read_chunked(s, body)
        else:
            length = int(hdrs.get("content-length") or 0)
            while len(body) < length:
                chunk = s.recv(65536)
                if not chunk:
                    break
                body += chunk
                if len(body) > MAX_DOCKER_BODY:
                    raise AgentError("AGENT_CMD_FAILED", "Docker 响应体过大")
            body = body[:length] if length else body
        if len(body) > MAX_DOCKER_BODY:
            raise AgentError("AGENT_CMD_FAILED", "Docker 响应体过大")
        s.close()
        return status, hdrs, body, None, b""
    except Exception:
        try:
            s.close()
        except OSError:
            pass
        raise


def docker_request(sock_path, method, path, timeout=20):
    """docker.request 命令入口：先白名单校验，再转发到 docker.sock。"""
    validate_docker_request(method, path)
    status, _hdrs, body, _sock, _left = _docker_http(sock_path, method, path, timeout=timeout)
    return status, body


def _read_chunked(s, buf):
    out = b""
    while True:
        while b"\r\n" not in buf:
            chunk = s.recv(65536)
            if not chunk:
                return out
            buf += chunk
        line, _, buf = buf.partition(b"\r\n")
        try:
            size = int(line.strip().split(b";")[0], 16)
        except ValueError:
            return out
        if size == 0:
            return out
        while len(buf) < size + 2:
            chunk = s.recv(65536)
            if not chunk:
                return out + buf[:size]
            buf += chunk
        out += buf[:size]
        buf = buf[size + 2:]
        if len(out) > MAX_DOCKER_BODY:
            raise AgentError("AGENT_CMD_FAILED", "Docker 响应体过大")


def docker_counts(sock_path):
    try:
        status, body = docker_request(sock_path, "GET", "/containers/json?all=1", timeout=5)
        if status != 200:
            return False, None, None
        arr = json.loads(body.decode("utf-8"))
        running = sum(1 for c in arr if c.get("State") == "running")
        return True, running, len(arr)
    except Exception:
        return False, None, None


def docker_available(sock_path):
    try:
        status, _ = docker_request(sock_path, "GET", "/version", timeout=5)
        return status == 200
    except Exception:
        return False


# ---------------------------------------------------------------- Compose（扫描/读/写/新建/校验/部署）

def _norm_abs(path):
    if not isinstance(path, str) or not SAFE_ABS_PATH_RE.match(path):
        return None
    if ".." in path.split("/"):
        return None
    norm = posixpath.normpath(path)
    return norm if norm.startswith("/") and norm != "/" else None


def validate_scan_dirs(dirs):
    if not isinstance(dirs, list) or not dirs or len(dirs) > 16:
        raise AgentError("AGENT_PATH_FORBIDDEN", "扫描目录不合法，已拒绝")
    out = []
    for d in dirs:
        norm = _norm_abs(d)
        if not norm:
            raise AgentError("AGENT_PATH_FORBIDDEN", "扫描目录不合法，已拒绝：%s" % str(d)[:80])
        if norm not in out:
            out.append(norm)
    return out


def is_in_scan_dirs(path, scan_dirs):
    """路径必须落在扫描目录内（词法 + realpath 双判，防 .. 与符号链接逃逸）。"""
    norm = _norm_abs(path)
    if not norm:
        return False
    real = os.path.realpath(_host_path(norm))
    for root in scan_dirs:
        if norm == root or norm.startswith(root + "/"):
            root_real = os.path.realpath(_host_path(root))
            if real == root_real or real.startswith(root_real + "/"):
                return True
    return False


def validate_compose_paths(dir_path, files, scan_dirs):
    """files: [(path, 'compose'|'env')]；目录与文件都必须在扫描目录内、
    文件必须直属该目录且文件名在白名单（compose 文件 / .env）。"""
    scan_dirs = validate_scan_dirs(scan_dirs)
    norm_dir = _norm_abs(dir_path)
    if not norm_dir or not is_in_scan_dirs(norm_dir, scan_dirs):
        raise AgentError("AGENT_PATH_FORBIDDEN",
                         "目录不在扫描目录内，已拒绝（防路径穿越）：%s" % str(dir_path)[:120])
    for path, kind in files:
        norm = _norm_abs(path) if kind == "compose" else (
            posixpath.normpath(path) if isinstance(path, str)
            and re.match(r"^/[A-Za-z0-9._/-]+$", path) and ".." not in path.split("/") else None)
        base = posixpath.basename(norm) if norm else ""
        ok_name = base in COMPOSE_FILENAMES if kind == "compose" else base == ".env"
        if not norm or posixpath.dirname(norm) != norm_dir or not ok_name \
                or not is_in_scan_dirs(norm, scan_dirs):
            raise AgentError("AGENT_PATH_FORBIDDEN",
                             "文件不在扫描目录内或不合法，已拒绝（防路径穿越）：%s" % str(path)[:120])
    return norm_dir, scan_dirs


def compose_scan(dirs):
    """扫描配置目录下的 compose 文件（含未部署栈）：限深 4、跳过 node_modules/.git、
    不跟随目录符号链接、文件数封顶；返回路径 + 文件头（供服务端解析 name/services）。"""
    scan_dirs = validate_scan_dirs(dirs)
    files = []
    seen = set()
    visited = 0
    for root in scan_dirs:
        fs_root = _host_path(root)
        if not os.path.isdir(fs_root):
            continue
        for dirpath, dirnames, filenames in os.walk(fs_root, topdown=True, followlinks=False):
            visited += 1
            if visited > 50000 or len(files) >= SCAN_MAX_FILES:
                break
            rel_dir = os.path.relpath(dirpath, fs_root)
            depth = 0 if rel_dir == "." else rel_dir.count(os.sep) + 1
            dirnames[:] = [d for d in dirnames
                           if d not in SCAN_SKIP_DIRS
                           and not os.path.islink(os.path.join(dirpath, d))]
            if depth >= SCAN_MAX_DEPTH:
                dirnames[:] = []
            for name in filenames:
                if name not in COMPOSE_FILENAMES:
                    continue
                fs_path = os.path.join(dirpath, name)
                path = fs_path[len(HOST_ROOT):] if HOST_ROOT and fs_path.startswith(HOST_ROOT + "/") else fs_path
                rel_depth = depth + 1
                if rel_depth > SCAN_MAX_DEPTH or path in seen:
                    continue
                if not SAFE_ABS_PATH_RE.match(path) or os.path.islink(fs_path):
                    continue
                seen.add(path)
                head = ""
                try:
                    with open(fs_path, "rb") as f:
                        head = f.read(8192).decode("utf-8", "replace")
                except OSError:
                    pass
                files.append({"path": path, "head": head})
                if len(files) >= SCAN_MAX_FILES:
                    break
    files.sort(key=lambda f: f["path"])
    return {"files": files}


def _read_text_file(path):
    path = _host_path(path)
    if not os.path.isfile(path) or os.path.islink(path):
        return None
    if os.path.getsize(path) > COMPOSE_MAX_BYTES:
        raise AgentError("COMPOSE_FILE_TOO_LARGE", "%s 超过 256KB，暂不支持在线编辑" % path)
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        return f.read()


def compose_read(params):
    norm_dir, _ = validate_compose_paths(params.get("dir"), [
        (params.get("composePath"), "compose"), (params.get("envPath"), "env"),
    ], params.get("scanDirs"))
    return {
        "composeContent": _read_text_file(params["composePath"]),
        "envContent": _read_text_file(params["envPath"]),
    }


def _atomic_write(path, content, backup):
    """写前备份（.bak.时间戳）+ 同目录临时文件原子替换，保留原文件权限。"""
    if not isinstance(content, str) or len(content.encode("utf-8")) > COMPOSE_MAX_BYTES:
        raise AgentError("COMPOSE_FILE_TOO_LARGE", "文件内容过大（上限 256KB），已拒绝写入")
    logical_path = path
    path = _host_path(path)
    backup_path = None
    mode = 0o644
    if os.path.isfile(path) and not os.path.islink(path):
        mode = os.stat(path).st_mode & 0o777
        if backup:
            ts = time.strftime("%Y%m%d%H%M%S")
            backup_path = "%s.bak.%s" % (logical_path, ts)
            n = 1
            while os.path.exists(_host_path(backup_path)):
                backup_path = "%s.bak.%s.%d" % (logical_path, ts, n)
                n += 1
            shutil.copy2(path, _host_path(backup_path))
    tmp = "%s.geeknav-tmp-%d-%s" % (path, os.getpid(), os.urandom(4).hex())
    try:
        with open(tmp, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
        os.chmod(tmp, mode)
        os.replace(tmp, path)
    finally:
        try:
            if os.path.exists(tmp):
                os.unlink(tmp)
        except OSError:
            pass
    return backup_path


def compose_write(params):
    validate_compose_paths(params.get("dir"), [
        (params.get("composePath"), "compose"), (params.get("envPath"), "env"),
    ], params.get("scanDirs"))
    if not os.path.isdir(_host_path(params["dir"])):
        raise AgentError("COMPOSE_DIR_NOT_FOUND", "栈目录不存在：%s" % params["dir"])
    backups = []
    bak = _atomic_write(params["composePath"], params.get("composeContent") or "", backup=True)
    if bak:
        backups.append(bak)
    if params.get("envContent") is not None:
        bak = _atomic_write(params["envPath"], params["envContent"], backup=True)
        if bak:
            backups.append(bak)
    return {"backups": backups}


def compose_create(params):
    scan_dirs = validate_scan_dirs(params.get("scanDirs"))
    parent = _norm_abs(params.get("parentDir"))
    name = params.get("name") or ""
    if not STACK_NAME_RE.match(name):
        raise AgentError("AGENT_PATH_FORBIDDEN", "栈名不合法，已拒绝")
    if not parent or not is_in_scan_dirs(parent, scan_dirs):
        raise AgentError("AGENT_PATH_FORBIDDEN",
                         "父目录不在扫描目录内，已拒绝（防路径穿越）：%s" % str(params.get("parentDir"))[:120])
    working_dir = parent + "/" + name
    if not is_in_scan_dirs(working_dir, scan_dirs):
        raise AgentError("AGENT_PATH_FORBIDDEN", "目标目录不在扫描目录内，已拒绝")
    if not os.path.isdir(_host_path(parent)):
        raise AgentError("COMPOSE_PARENT_NOT_FOUND", "父目录不存在：%s" % parent)
    if os.path.lexists(_host_path(working_dir)):
        if not os.path.isdir(_host_path(working_dir)) or os.listdir(_host_path(working_dir)):
            raise AgentError("COMPOSE_DIR_NOT_EMPTY", "目标目录已存在且非空，为防覆盖已有栈已拒绝：%s" % working_dir)
    else:
        os.mkdir(_host_path(working_dir))
    _atomic_write(working_dir + "/compose.yml", params.get("composeContent") or "", backup=False)
    _atomic_write(working_dir + "/.env", params.get("envContent") or "", backup=False)
    return {"workingDir": working_dir}


_compose_cmd_cache = None


def compose_cmd():
    """docker compose 命令（固定 argv）：优先 compose 插件，其次 docker-compose。"""
    global _compose_cmd_cache
    if _compose_cmd_cache is not None:
        return _compose_cmd_cache or None
    cmd = None
    docker = shutil.which("docker")
    if docker:
        try:
            r = subprocess.run([docker, "compose", "version"], capture_output=True, timeout=15)
            if r.returncode == 0:
                cmd = [docker, "compose"]
        except Exception:
            pass
    if not cmd:
        legacy = shutil.which("docker-compose")
        if legacy:
            cmd = [legacy]
    _compose_cmd_cache = cmd or False
    return cmd


def compose_validate(params):
    cmd = compose_cmd()
    if not cmd:
        # 容器版 agent 无 compose CLI：服务端已做基础 YAML/.env 校验，
        # 这里降级放行以便保存编辑；部署仍需 CLI（见 compose_deploy 报错）。
        return {"ok": True, "errors": [], "degraded": "no-compose-cli"}
    tmp = tempfile.mkdtemp(prefix="geeknav-compose-validate-")
    try:
        with open(os.path.join(tmp, "compose.yml"), "w", encoding="utf-8") as f:
            f.write(params.get("composeContent") or "")
        with open(os.path.join(tmp, ".env"), "w", encoding="utf-8") as f:
            f.write(params.get("envContent") or "")
        r = subprocess.run(cmd + ["config", "-q"], cwd=tmp, capture_output=True,
                           text=True, timeout=30)
        if r.returncode == 0:
            return {"ok": True, "errors": []}
        detail = ((r.stdout or "") + (r.stderr or "")).replace(tmp, "栈目录").strip()[:2000]
        return {"ok": False, "errors": ["docker compose config 校验未通过：\n%s"
                                         % (detail or "未知错误，请检查 YAML 缩进与字段")]}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def compose_deploy(ws, cmd_id, params, send_log):
    """docker compose pull（可选）+ up -d：固定 argv、无 shell，输出逐行流式回传。"""
    config_files = params.get("configFiles") or []
    validate_compose_paths(params.get("dir"),
                           [(f, "compose") for f in config_files], params.get("scanDirs"))
    if not os.path.isdir(_host_path(params["dir"])):
        raise AgentError("COMPOSE_DIR_NOT_FOUND", "栈目录不存在：%s" % params["dir"])
    cmd = compose_cmd()
    if not cmd:
        raise AgentError("COMPOSE_CLI_UNAVAILABLE",
                         "被管机器未找到 docker compose 命令，无法部署（容器版 agent 无 CLI，请改用宿主版 agent 或在机器上手动 docker compose up -d）")
    base = list(cmd)
    for f in config_files:
        base += ["-f", _host_path(f)]
    steps = []
    if params.get("pull"):
        steps.append(base + ["pull"])
    steps.append(base + ["up", "-d"])
    output_tail = ""
    streamed = 0
    for argv in steps:
        send_log(ws, cmd_id, "$ %s\n" % " ".join(argv[1:] if len(argv) > 1 else argv))
        proc = subprocess.Popen(
            argv, cwd=_host_path(params["dir"]), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            start_new_session=True)
        killer = threading.Timer(600, _kill_process_group, args=(proc,))
        killer.daemon = True
        killer.start()
        try:
            for raw in iter(proc.stdout.readline, b""):
                line = raw.decode("utf-8", "replace")
                output_tail = (output_tail + line)[-16000:]
                if streamed < 256 * 1024:
                    send_log(ws, cmd_id, line)
                    streamed += len(line)
            proc.wait()
        finally:
            killer.cancel()
        if proc.returncode != 0:
            return {"exitCode": proc.returncode, "output": output_tail[-4000:]}
    return {"exitCode": 0, "output": output_tail[-4000:]}


def _kill_process_group(proc):
    try:
        os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


# ---------------------------------------------------------------- 终端（容器 exec / 宿主 PTY）

def terminal_cmd(shell):
    """彩色终端启动命令（与服务端 docker-exec.ts 同口径）：临时 rc + 交互 shell。"""
    rc_lines = [
        "PS1='\\[\\033[01;32m\\]\\u@\\h\\[\\033[00m\\]:\\[\\033[01;34m\\]\\w\\[\\033[00m\\]\\$ '",
        "alias ls='ls --color=auto'",
        "alias grep='grep --color=auto'",
        "alias ll='ls -alF --color=auto'",
    ]
    write = "printf '%%s\\n' %s > /tmp/.hn-termrc 2>/dev/null; " % " ".join(
        "'%s'" % line.replace("'", "'\\''") for line in rc_lines)
    if shell == "bash":
        return ["bash", "-c", write + "exec bash --rcfile /tmp/.hn-termrc -i"]
    if shell == "zsh":
        return ["zsh", "-i"]
    return [shell, "-c", write + "ENV=/tmp/.hn-termrc exec %s -i" % shell]


def _docker_exec_create(sock_path, container_id, cmd, tty, env=None):
    body = {"AttachStdin": True, "AttachStdout": True, "AttachStderr": True,
            "Tty": tty, "Cmd": cmd}
    if env:
        body["Env"] = env
    status, _h, data, _s, _l = _docker_http(
        sock_path, "POST", "/containers/%s/exec" % container_id, body_obj=body, timeout=15)
    if status >= 400:
        raise AgentError("DOCKER_EXEC_FAILED",
                         "Docker exec 创建失败（HTTP %d）：%s"
                         % (status, data.decode("utf-8", "replace")[:200]))
    exec_id = json.loads(data.decode("utf-8")).get("Id")
    if not exec_id:
        raise AgentError("DOCKER_EXEC_FAILED", "Docker 未返回 exec id")
    return exec_id


def _docker_exec_start(sock_path, exec_id, tty, cols=120, rows=32):
    status, _h, data, sock, leftover = _docker_http(
        sock_path, "POST", "/exec/%s/start" % exec_id,
        body_obj={"Detach": False, "Tty": tty, "ConsoleSize": [rows, cols]},
        timeout=15, upgrade=True)
    if status != 101 or sock is None:
        raise AgentError("DOCKER_EXEC_FAILED",
                         "Docker exec 启动失败（HTTP %d）：%s"
                         % (status, data.decode("utf-8", "replace")[:200]))
    return sock, leftover


def _docker_exec_exit_code(sock_path, exec_id):
    try:
        status, _h, data, _s, _l = _docker_http(
            sock_path, "GET", "/exec/%s/json" % exec_id, timeout=5)
        if status == 200:
            code = json.loads(data.decode("utf-8")).get("ExitCode")
            return code if isinstance(code, int) else None
    except Exception:
        pass
    return None


def probe_shell(sock_path, container_id, candidates):
    """依次试 bash/sh/ash/zsh（服务端下发顺序），全无返回 None（NO_SHELL）。"""
    for shell in candidates:
        if shell not in TERMINAL_SHELLS:
            continue
        try:
            exec_id = _docker_exec_create(sock_path, container_id, [shell, "-c", "exit 0"], tty=False)
            sock, leftover = _docker_exec_start(sock_path, exec_id, tty=False)
            sock.settimeout(5)
            try:
                while sock.recv(65536):
                    pass
            except OSError:
                pass
            finally:
                sock.close()
            if _docker_exec_exit_code(sock_path, exec_id) == 0:
                return shell
        except Exception:
            continue
    return None


# ---------------------------------------------------------------- 会话

class Session:
    def __init__(self, cfg):
        self.cfg = cfg
        self.ws = None
        self.cmd_sem = threading.BoundedSemaphore(MAX_CONCURRENT_CMDS)
        self.hello_ack = None
        self.term_sessions = {}
        self.term_lock = threading.Lock()

    def _hello(self):
        return {
            "type": "hello",
            "version": AGENT_VERSION,
            "hostname": socket.gethostname()[:128],
            "os": (platform.system() + " " + platform.release()).strip()[:64],
            "arch": platform.machine()[:32],
            "dockerAvailable": docker_available(self.cfg["dockerSocket"]),
        }

    @staticmethod
    def _cap_text(msg):
        caps = []
        if msg.get("dockerRead"):
            caps.append("Docker只读")
        if msg.get("dockerWrite"):
            caps.append("Docker写")
        if msg.get("terminal"):
            caps.append("终端")
        return "、".join(caps) if caps else "只监控（默认）"

    def run_once(self):
        """连接一次并服务到断开；抛异常由外层退避重连。"""
        ws = WsClient(self.cfg["server"], self.cfg["token"])
        ws.connect()
        self.ws = ws
        log("已连接 %s" % self.cfg["server"])
        ws.send_json(self._hello())
        reader = threading.Thread(target=self._reader, args=(ws,), daemon=True)
        reader.start()
        last_metrics = 0.0
        last_ping = time.time()
        try:
            while not _stop.is_set():
                now = time.time()
                if now - ws.last_recv_at > DEAD_AFTER_SEC:
                    raise WsError("超过 %ds 未收到服务端消息，判定连接已死" % DEAD_AFTER_SEC)
                if now - last_metrics >= self.cfg["intervalSec"]:
                    ws.send_json({"type": "metrics",
                                  "data": collect_metrics(self.cfg["dockerSocket"])})
                    last_metrics = now
                if now - last_ping >= PING_INTERVAL_SEC:
                    ws.ping()
                    last_ping = now
                _stop.wait(0.5)
        finally:
            self._close_all_terms()
            ws.close()
            self.ws = None

    def verify_once(self):
        """安装验证：连上、hello、发一帧指标、等 hello-ack 后退出。"""
        ws = WsClient(self.cfg["server"], self.cfg["token"])
        ws.connect()
        self.ws = ws
        try:
            ws.send_json(self._hello())
            ws.send_json({"type": "metrics",
                          "data": collect_metrics(self.cfg["dockerSocket"])})
            ws.sock.settimeout(10)
            deadline = time.time() + 10
            while time.time() < deadline:
                _op, payload = ws.recv_message()
                try:
                    msg = json.loads(payload.decode("utf-8"))
                except (ValueError, UnicodeDecodeError):
                    continue
                if msg.get("type") == "hello-ack":
                    log("验证成功：服务端已接受连接（能力：%s）" % self._cap_text(msg))
                    return True
            raise WsError("10 秒内未收到服务端 hello-ack")
        finally:
            ws.close()
            self.ws = None

    def _reader(self, ws):
        try:
            while not _stop.is_set():
                try:
                    _op, payload = ws.recv_message()
                except (socket.timeout, TimeoutError):
                    continue  # 空闲超时不是断线，静默判死归主循环
                try:
                    msg = json.loads(payload.decode("utf-8"))
                except (ValueError, UnicodeDecodeError):
                    continue
                t = msg.get("type")
                if t == "hello-ack":
                    self.hello_ack = msg
                    log("服务端确认能力：%s" % self._cap_text(msg))
                elif t == "ping":
                    ws.send_json({"type": "pong"})
                elif t == "cmd":
                    cmd_type = msg.get("cmdType") or ""
                    if cmd_type in ("term.input", "term.resize", "term.close"):
                        # 终端转发不占命令并发（输入频繁），直接处理
                        self._term_control(msg)
                        continue
                    if cmd_type == "term.open":
                        threading.Thread(target=self._term_open,
                                         args=(ws, msg), daemon=True).start()
                        continue
                    if not self.cmd_sem.acquire(blocking=False):
                        self._reply(ws, msg.get("id"), False, None,
                                    "命令并发已满", "AGENT_BUSY")
                        continue
                    threading.Thread(target=self._exec_cmd, args=(ws, msg), daemon=True).start()
        except Exception as e:  # 连接断开：关 socket 让主循环感知并重连
            log("连接中断：%s" % e)
            ws.close()

    def _reply(self, ws, cmd_id, ok, data, error, error_code=None):
        try:
            ws.send_json({"type": "result", "id": cmd_id, "ok": ok,
                          "data": data, "error": error, "errorCode": error_code})
        except Exception:
            pass

    def _send_log(self, ws, cmd_id, chunk):
        try:
            ws.send_json({"type": "log", "id": cmd_id, "chunk": chunk})
        except Exception:
            pass

    def _exec_cmd(self, ws, msg):
        cmd_id = msg.get("id")
        try:
            cmd_type = msg.get("cmdType") or msg.get("type")
            params = msg.get("params") or {}
            sock = self.cfg["dockerSocket"]
            if cmd_type == "docker.request":
                method = str(params.get("method") or "GET").upper()
                path = str(params.get("path") or "")
                status, body = docker_request(sock, method, path)
                data = {"status": status,
                        "bodyB64": base64.b64encode(body).decode("ascii")}
            elif cmd_type == "compose.scan":
                data = compose_scan(params.get("dirs"))
            elif cmd_type == "compose.read":
                data = compose_read(params)
            elif cmd_type == "compose.write":
                data = compose_write(params)
            elif cmd_type == "compose.create":
                data = compose_create(params)
            elif cmd_type == "compose.validate":
                data = compose_validate(params)
            elif cmd_type == "compose.deploy":
                data = compose_deploy(ws, cmd_id, params, self._send_log)
            elif cmd_type == "term.probe":
                container_id = str(params.get("containerId") or "")
                if not re.match(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$", container_id):
                    raise AgentError("BAD_CONTAINER_ID", "containerId 不合法")
                data = {"shell": probe_shell(sock, container_id,
                                             params.get("candidates") or list(TERMINAL_SHELLS))}
            else:
                raise AgentError("UNSUPPORTED_CMD", "不支持的命令：%s" % str(cmd_type)[:64])
            self._reply(ws, cmd_id, True, data, None)
        except AgentError as e:
            self._reply(ws, cmd_id, False, None, str(e), e.code)
        except Exception as e:
            self._reply(ws, cmd_id, False, None,
                        "%s: %s" % (type(e).__name__, str(e)[:300]), "AGENT_CMD_FAILED")
        finally:
            self.cmd_sem.release()

    # ---------- 终端会话 ----------

    def _send_term(self, ws, term_id, **fields):
        try:
            ws.send_json(dict({"type": "term", "id": term_id}, **fields))
        except Exception:
            pass

    def _term_open(self, ws, msg):
        params = msg.get("params") or {}
        term_id = params.get("termId") or msg.get("id")
        container_id = params.get("containerId")
        shell = params.get("shell")
        cols = max(20, min(500, int(params.get("cols") or 120)))
        rows = max(5, min(200, int(params.get("rows") or 32)))
        with self.term_lock:
            if len(self.term_sessions) >= MAX_TERM_SESSIONS:
                self._send_term(ws, term_id, exit=True, code=None, codeName="AGENT_BUSY",
                                error="终端会话已满")
                return
            self.term_sessions[term_id] = {"kind": "opening"}
        try:
            if container_id:
                entry = self._open_container_term(ws, term_id, str(container_id), shell, cols, rows)
            else:
                entry = self._open_host_term(ws, term_id, shell, cols, rows)
        except AgentError as e:
            with self.term_lock:
                self.term_sessions.pop(term_id, None)
            code_name = "NO_SHELL" if e.code == "NO_SHELL" else e.code
            self._send_term(ws, term_id, exit=True, code=None, codeName=code_name,
                            error=str(e)[:300])
            return
        except Exception as e:
            with self.term_lock:
                self.term_sessions.pop(term_id, None)
            self._send_term(ws, term_id, exit=True, code=None, codeName="AGENT_CMD_FAILED",
                            error="%s: %s" % (type(e).__name__, str(e)[:200]))
            return
        with self.term_lock:
            if term_id not in self.term_sessions:
                # 打开期间已被 close/断开：立即收尾
                self._close_term_entry(entry)
                return
            self.term_sessions[term_id] = entry
        threading.Thread(target=self._term_pump, args=(ws, term_id, entry), daemon=True).start()

    def _open_container_term(self, ws, term_id, container_id, shell, cols, rows):
        if not re.match(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$", container_id):
            raise AgentError("BAD_CONTAINER_ID", "containerId 不合法")
        sock_path = self.cfg["dockerSocket"]
        if shell not in TERMINAL_SHELLS:
            shell = probe_shell(sock_path, container_id, list(TERMINAL_SHELLS))
            if not shell:
                raise AgentError("NO_SHELL", "该容器无 shell（镜像里没有 sh/bash/ash/zsh）")
        try:
            exec_id = _docker_exec_create(sock_path, container_id,
                                          terminal_cmd(shell), tty=True, env=TERMINAL_ENV)
            sock, leftover = _docker_exec_start(sock_path, exec_id, tty=True, cols=cols, rows=rows)
        except AgentError as e:
            text = str(e).lower()
            if "executable file not found" in text or "no such file" in text:
                raise AgentError("NO_SHELL", "该容器无 shell（镜像里没有 sh/bash/ash/zsh）")
            raise
        sock.settimeout(None)
        return {"kind": "container", "sock": sock, "execId": exec_id, "leftover": leftover}

    def _open_host_term(self, ws, term_id, shell, cols, rows):
        import fcntl
        import pty as pty_mod
        import termios
        shell_path = None
        for cand in ([shell] if shell in TERMINAL_SHELLS else []) + list(TERMINAL_SHELLS):
            found = shutil.which(cand)
            if found:
                shell_path, shell = found, cand
                break
        if not shell_path:
            raise AgentError("NO_SHELL", "宿主无可用 shell（bash/sh/ash/zsh 均未找到）")
        master, slave = pty_mod.openpty()
        try:
            fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
            env = dict(os.environ)
            for kv in TERMINAL_ENV:
                k, _, v = kv.partition("=")
                env[k] = v
            def _preexec():
                # 新会话 + 把 slave 设为控制终端，否则 shell 无 job control/补全
                os.setsid()
                fcntl.ioctl(0, termios.TIOCSCTTY, 0)
            proc = subprocess.Popen(
                [shell_path, "-i"], stdin=slave, stdout=slave, stderr=slave,
                preexec_fn=_preexec, env=env,
                cwd=os.path.expanduser("~") if os.path.isdir(os.path.expanduser("~")) else "/")
        finally:
            os.close(slave)
        return {"kind": "host", "proc": proc, "master": master}

    def _term_pump(self, ws, term_id, entry):
        code = None
        try:
            if entry["kind"] == "container":
                if entry.get("leftover"):
                    self._send_term(ws, term_id,
                                    dataB64=base64.b64encode(entry["leftover"]).decode("ascii"))
                while True:
                    chunk = entry["sock"].recv(65536)
                    if not chunk:
                        break
                    self._send_term(ws, term_id,
                                    dataB64=base64.b64encode(chunk).decode("ascii"))
                code = _docker_exec_exit_code(self.cfg["dockerSocket"], entry["execId"])
            else:
                while True:
                    try:
                        chunk = os.read(entry["master"], 65536)
                    except OSError:
                        break
                    if not chunk:
                        break
                    self._send_term(ws, term_id,
                                    dataB64=base64.b64encode(chunk).decode("ascii"))
                try:
                    code = entry["proc"].wait(timeout=5)
                except Exception:
                    code = entry["proc"].poll()
        except Exception:
            pass
        finally:
            with self.term_lock:
                current = self.term_sessions.get(term_id)
                if current is entry:
                    self.term_sessions.pop(term_id, None)
            self._close_term_entry(entry)
            self._send_term(ws, term_id, exit=True, code=code)

    def _close_term_entry(self, entry):
        try:
            if entry.get("kind") == "container":
                entry["sock"].close()
            elif entry.get("kind") == "host":
                _kill_process_group(entry["proc"])
                os.close(entry["master"])
        except Exception:
            pass

    def _close_all_terms(self):
        with self.term_lock:
            entries = list(self.term_sessions.values())
            self.term_sessions.clear()
        for entry in entries:
            if entry.get("kind") in ("container", "host"):
                self._close_term_entry(entry)

    def _term_control(self, msg):
        params = msg.get("params") or {}
        term_id = params.get("termId")
        with self.term_lock:
            entry = self.term_sessions.get(term_id)
        if not entry or entry.get("kind") == "opening":
            return
        cmd_type = msg.get("cmdType")
        try:
            if cmd_type == "term.input":
                data = base64.b64decode(params.get("dataB64") or "")
                if not data:
                    return
                if entry["kind"] == "container":
                    entry["sock"].sendall(data)
                else:
                    os.write(entry["master"], data)
            elif cmd_type == "term.resize":
                cols = max(20, min(500, int(params.get("cols") or 120)))
                rows = max(5, min(200, int(params.get("rows") or 32)))
                if entry["kind"] == "container":
                    threading.Thread(target=self._term_resize_container,
                                     args=(entry, cols, rows), daemon=True).start()
                else:
                    import fcntl
                    import termios
                    fcntl.ioctl(entry["master"], termios.TIOCSWINSZ,
                                struct.pack("HHHH", rows, cols, 0, 0))
            elif cmd_type == "term.close":
                with self.term_lock:
                    self.term_sessions.pop(term_id, None)
                self._close_term_entry(entry)
        except Exception:
            pass

    def _term_resize_container(self, entry, cols, rows):
        try:
            _docker_http(self.cfg["dockerSocket"], "POST",
                         "/exec/%s/resize?h=%d&w=%d" % (entry["execId"], rows, cols),
                         body_obj={}, timeout=5)
        except Exception:
            pass



def main():
    ap = argparse.ArgumentParser(description="GeekNav Agent（反连，监控+Docker只读/写+Compose+终端）")
    _cfg_default = (os.environ.get("GEEKNAV_AGENT_CONFIG") or os.environ.get("HN_AGENT_CONFIG")
                    or os.path.expanduser("~/.config/geeknav-agent/config.json"))
    if not os.path.exists(_cfg_default):
        _legacy = os.path.expanduser("~/.config/hn-agent/config.json")
        if os.path.exists(_legacy):
            _cfg_default = _legacy
    ap.add_argument("--config", default=_cfg_default)
    ap.add_argument("--once", action="store_true", help="只验证连接+上报一次后退出（安装脚本用）")
    args = ap.parse_args()
    try:
        cfg = load_config(args.config)
    except Exception as e:
        log("配置错误：%s" % e)
        return 2
    signal.signal(signal.SIGTERM, lambda *_: _stop.set())
    signal.signal(signal.SIGINT, lambda *_: _stop.set())
    session = Session(cfg)
    if args.once:
        try:
            session.verify_once()
            return 0
        except Exception as e:
            log("验证失败：%s" % e)
            return 1
    backoff = 2.0
    while not _stop.is_set():
        started = time.time()
        try:
            session.run_once()
            backoff = 2.0
        except WsAuthError as e:
            log("%s（60 秒后重试）" % e)
            _stop.wait(60)
            continue
        except Exception as e:
            log("连接失败/断开：%s" % e)
        if _stop.is_set():
            break
        # 稳定运行过一段时间后断开：退避从头算；连不上则指数退避封顶 60s + 抖动
        if time.time() - started > 120:
            backoff = 2.0
        wait = min(backoff, 60) + random.uniform(0, 1)
        log("%.0f 秒后重连…" % wait)
        _stop.wait(wait)
        backoff = min(backoff * 2, 60)
    log("已停止")
    return 0


if __name__ == "__main__":
    sys.exit(main())
