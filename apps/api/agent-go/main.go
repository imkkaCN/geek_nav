// GeekNav Agent 静态二进制版（与 geeknav-agent.py 同协议、同能力边界）。
// 无 python3 的机器选此版：单文件静态二进制，零依赖。
// 安全边界与 Python 版一致：Docker 白名单、Compose 路径限扫描目录、
// 终端会话上限、token 只在配置文件（600），日志不打印 token。
package main

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"crypto/sha1"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"math"
	mrand "math/rand"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

const agentVersion = "2.2.0-static"
const maxFrameBytes = 8 * 1024 * 1024
const maxDockerBody = 4 * 1024 * 1024
const composeMaxBytes = 256 * 1024

// 容器版 agent 把宿主根目录挂到 /host 并设 GEEKNAV_HOST_ROOT=/host：
// 指标读宿主 /proc（LXC 虚拟化限额），避免误报物理宿主机内存。
var hostRoot = func() string {
	r := strings.TrimSuffix(os.Getenv("GEEKNAV_HOST_ROOT"), "/")
	if r != "" {
		if st, err := os.Stat(r); err != nil || !st.IsDir() {
			return ""
		}
	}
	return r
}()

func procPath(name string) string {
	if hostRoot != "" {
		p := hostRoot + "/proc/" + name
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}
	return "/proc/" + name
}

// cgroupMemLimit 自身 cgroup 内存上限/用量（字节），无上限返回 0,0。
func cgroupMemLimit() (int64, int64) {
	for _, base := range []string{"/sys/fs/cgroup", hostRoot + "/sys/fs/cgroup"} {
		if raw := strings.TrimSpace(readFileStr(base + "/memory.max")); raw != "" && raw != "max" {
			if limit, err := strconv.ParseInt(raw, 10, 64); err == nil && limit > 0 {
				used, _ := strconv.ParseInt(strings.TrimSpace(readFileStr(base+"/memory.current")), 10, 64)
				for _, line := range strings.Split(readFileStr(base+"/memory.stat"), "\n") {
					if strings.HasPrefix(line, "inactive_file ") {
						if f := strings.Fields(line); len(f) == 2 {
							inactive, _ := strconv.ParseInt(f[1], 10, 64)
							used -= inactive
						}
					}
				}
				if used < 0 {
					used = 0
				}
				return limit, used
			}
		}
		if raw := strings.TrimSpace(readFileStr(base + "/memory/memory.limit_in_bytes")); raw != "" {
			if limit, err := strconv.ParseInt(raw, 10, 64); err == nil && limit > 0 && limit < (1<<62) {
				used, _ := strconv.ParseInt(strings.TrimSpace(readFileStr(base+"/memory/memory.usage_in_bytes")), 10, 64)
				return limit, used
			}
		}
	}
	return 0, 0
}

var composeFilenames = map[string]bool{
	"compose.yml": true, "compose.yaml": true,
	"docker-compose.yml": true, "docker-compose.yaml": true,
}
var terminalShells = []string{"bash", "sh", "ash", "zsh"}
var dockerReadRe = regexp.MustCompile(`^/(containers/json|containers/[A-Za-z0-9][A-Za-z0-9_.-]{0,127}/(json|logs)|images/json|volumes|networks|version|info)(\?.*)?$`)
var dockerWriteRe = regexp.MustCompile(`^/containers/[A-Za-z0-9][A-Za-z0-9_.-]{0,127}/(start|stop|restart)(\?t=\d{1,3})?$`)
var safeAbsPathRe = regexp.MustCompile(`^/[A-Za-z0-9._/-]+$`)
var stackNameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)
var containerIDRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$`)
var terminalEnv = []string{
	"TERM=xterm-256color", "COLORTERM=truecolor", "LANG=C.UTF-8",
	"LS_COLORS=di=01;34:ln=01;36:ex=01;32:*.tar=01;31:*.gz=01;31:*.zip=01;31",
	"GREP_COLORS=ms=01;31:mc=01;31:sl=:cx=:fn=35:ln=32:bn=32:se=36",
}

func logf(format string, args ...any) {
	fmt.Printf("[%s] %s\n", time.Now().Format("2006-01-02 15:04:05"), fmt.Sprintf(format, args...))
}

type config struct {
	Server       string `json:"server"`
	Token        string `json:"token"`
	IntervalSec  int    `json:"intervalSec"`
	DockerSocket string `json:"dockerSocket"`
}

func loadConfig(p string) (*config, error) {
	data, err := os.ReadFile(p)
	if err != nil {
		return nil, err
	}
	var cfg config
	if err := json.Unmarshal(data, &cfg); err != nil {
		return nil, err
	}
	cfg.Server = strings.TrimRight(strings.TrimSpace(cfg.Server), "/")
	cfg.Token = strings.TrimSpace(cfg.Token)
	if cfg.Server == "" || cfg.Token == "" {
		return nil, fmt.Errorf("config 缺少 server/token: %s", p)
	}
	u, err := url.Parse(cfg.Server)
	if err != nil || (u.Scheme != "ws" && u.Scheme != "wss") || u.Hostname() == "" {
		return nil, fmt.Errorf("server 必须是 ws:// 或 wss:// 直连地址: %s", cfg.Server)
	}
	if cfg.IntervalSec < 5 || cfg.IntervalSec > 300 {
		cfg.IntervalSec = 10
	}
	if cfg.DockerSocket == "" {
		cfg.DockerSocket = "/var/run/docker.sock"
	}
	return &cfg, nil
}

// ---------------- WebSocket 客户端（RFC6455，标准库手写） ----------------

type wsAuthError struct{ msg string }

func (e *wsAuthError) Error() string { return e.msg }

type wsClient struct {
	conn     net.Conn
	reader   *bufio.Reader
	sendMu   sync.Mutex
	lastRecv time.Time
	mu       sync.Mutex
}

func dialWS(server, token string) (*wsClient, error) {
	u, err := url.Parse(server)
	if err != nil {
		return nil, err
	}
	host := u.Hostname()
	port := u.Port()
	if port == "" {
		if u.Scheme == "wss" {
			port = "443"
		} else {
			port = "80"
		}
	}
	d := net.Dialer{Timeout: 15 * time.Second}
	var conn net.Conn
	if u.Scheme == "wss" {
		conn, err = tls.DialWithDialer(&d, "tcp", net.JoinHostPort(host, port),
			&tls.Config{ServerName: host, MinVersion: tls.VersionTLS12})
	} else {
		conn, err = d.Dial("tcp", net.JoinHostPort(host, port))
	}
	if err != nil {
		return nil, err
	}
	ws := &wsClient{conn: conn, reader: bufio.NewReader(conn), lastRecv: time.Now()}
	p := u.Path
	if !strings.HasSuffix(p, "/api/agent/ws") {
		p = strings.TrimRight(p, "/") + "/api/agent/ws"
	}
	if u.RawQuery != "" {
		p += "?" + u.RawQuery
	}
	keyBytes := make([]byte, 16)
	rand.Read(keyBytes)
	key := base64.StdEncoding.EncodeToString(keyBytes)
	hostHdr := host
	if strings.Contains(host, ":") {
		hostHdr = "[" + host + "]"
	}
	if (u.Scheme == "ws" && port != "80") || (u.Scheme == "wss" && port != "443") {
		hostHdr += ":" + port
	}
	req := fmt.Sprintf("GET %s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\nx-agent-token: %s\r\nUser-Agent: geeknav-agent/%s\r\n\r\n",
		p, hostHdr, key, token, agentVersion)
	conn.SetDeadline(time.Now().Add(15 * time.Second))
	if _, err := conn.Write([]byte(req)); err != nil {
		conn.Close()
		return nil, err
	}
	statusLine, err := ws.reader.ReadString('\n')
	if err != nil {
		conn.Close()
		return nil, err
	}
	headers := map[string]string{}
	for {
		line, err := ws.reader.ReadString('\n')
		if err != nil {
			conn.Close()
			return nil, err
		}
		line = strings.TrimRight(line, "\r\n")
		if line == "" {
			break
		}
		if i := strings.Index(line, ":"); i > 0 {
			headers[strings.ToLower(strings.TrimSpace(line[:i]))] = strings.TrimSpace(line[i+1:])
		}
	}
	conn.SetDeadline(time.Time{})
	if !strings.Contains(statusLine, " 101") {
		conn.Close()
		code := "?"
		if f := strings.Fields(statusLine); len(f) > 1 {
			code = f[1]
		}
		if code == "401" || code == "403" {
			return nil, &wsAuthError{fmt.Sprintf("服务端拒绝连接（HTTP %s）：token 无效或已被轮换，请在面板重新生成安装命令", code)}
		}
		return nil, fmt.Errorf("握手失败：%s", strings.TrimSpace(statusLine))
	}
	h := sha1.Sum([]byte(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	if headers["sec-websocket-accept"] != base64.StdEncoding.EncodeToString(h[:]) {
		conn.Close()
		return nil, errors.New("握手校验失败（Sec-WebSocket-Accept 不符），对方可能不是 GeekNav 服务端")
	}
	ws.lastRecv = time.Now()
	return ws, nil
}

func (ws *wsClient) close() { ws.conn.Close() }

func (ws *wsClient) sendFrame(opcode byte, payload []byte) error {
	ws.sendMu.Lock()
	defer ws.sendMu.Unlock()
	mask := make([]byte, 4)
	rand.Read(mask)
	n := len(payload)
	var head []byte
	switch {
	case n < 126:
		head = []byte{0x80 | opcode, 0x80 | byte(n)}
	case n < 65536:
		head = []byte{0x80 | opcode, 0x80 | 126, byte(n >> 8), byte(n)}
	default:
		head = make([]byte, 10)
		head[0] = 0x80 | opcode
		head[1] = 0x80 | 127
		binary.BigEndian.PutUint64(head[2:], uint64(n))
	}
	masked := make([]byte, n)
	for i, c := range payload {
		masked[i] = c ^ mask[i%4]
	}
	buf := append(head, mask...)
	buf = append(buf, masked...)
	_, err := ws.conn.Write(buf)
	return err
}

func (ws *wsClient) sendJSON(v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return ws.sendFrame(0x1, data)
}

func (ws *wsClient) recvMessage() ([]byte, error) {
	var payload []byte
	for {
		head := make([]byte, 2)
		if _, err := io.ReadFull(ws.reader, head); err != nil {
			return nil, err
		}
		fin := head[0]&0x80 != 0
		op := head[0] & 0x0F
		masked := head[1]&0x80 != 0
		length := uint64(head[1] & 0x7F)
		if length == 126 {
			b := make([]byte, 2)
			io.ReadFull(ws.reader, b)
			length = uint64(binary.BigEndian.Uint16(b))
		} else if length == 127 {
			b := make([]byte, 8)
			io.ReadFull(ws.reader, b)
			length = binary.BigEndian.Uint64(b)
		}
		if length > maxFrameBytes {
			return nil, fmt.Errorf("帧过大（%d 字节），断开", length)
		}
		var mask []byte
		if masked {
			mask = make([]byte, 4)
			io.ReadFull(ws.reader, mask)
		}
		data := make([]byte, length)
		if length > 0 {
			if _, err := io.ReadFull(ws.reader, data); err != nil {
				return nil, err
			}
		}
		if masked {
			for i := range data {
				data[i] ^= mask[i%4]
			}
		}
		ws.mu.Lock()
		ws.lastRecv = time.Now()
		ws.mu.Unlock()
		switch op {
		case 0x9:
			ws.sendFrame(0xA, data)
			continue
		case 0xA:
			continue
		case 0x8:
			code := 1005
			if len(data) >= 2 {
				code = int(binary.BigEndian.Uint16(data[:2]))
			}
			return nil, fmt.Errorf("服务端关闭连接（code=%d）", code)
		case 0x1, 0x2:
			payload = data
		case 0x0:
			payload = append(payload, data...)
			if len(payload) > maxFrameBytes {
				return nil, errors.New("分片消息过大，断开")
			}
		default:
			return nil, fmt.Errorf("未知帧类型 %d", op)
		}
		if fin {
			return payload, nil
		}
	}
}

func (ws *wsClient) lastRecvAt() time.Time {
	ws.mu.Lock()
	defer ws.mu.Unlock()
	return ws.lastRecv
}

// ---------------- 指标采集（只读） ----------------

func readFileStr(p string) string {
	b, err := os.ReadFile(p)
	if err != nil {
		return ""
	}
	return string(b)
}

func cpuTimes() (uint64, uint64, bool) {
	for _, line := range strings.Split(readFileStr(procPath("stat")), "\n") {
		if strings.HasPrefix(line, "cpu ") {
			f := strings.Fields(line)[1:]
			var total, idle uint64
			for i, s := range f {
				n, _ := strconv.ParseUint(s, 10, 64)
				total += n
				if i == 3 || i == 4 {
					idle += n
				}
			}
			return total, idle, true
		}
	}
	return 0, 0, false
}

func collectMetrics(dockerSocket string) map[string]any {
	m := map[string]any{}
	if t1, i1, ok := cpuTimes(); ok {
		time.Sleep(500 * time.Millisecond)
		if t2, i2, ok2 := cpuTimes(); ok2 && t2 > t1 {
			busy := 1 - float64(i2-i1)/float64(t2-t1)
			m["cpuPct"] = math.Round(math.Min(math.Max(busy, 0), 1)*1000) / 10
		}
	}
	mem := map[string]int64{}
	for _, line := range strings.Split(readFileStr(procPath("meminfo")), "\n") {
		f := strings.Fields(line)
		if len(f) >= 2 && strings.HasSuffix(f[0], ":") {
			if n, err := strconv.ParseInt(f[1], 10, 64); err == nil {
				mem[strings.TrimSuffix(f[0], ":")] = n
			}
		}
	}
	if mem["MemTotal"] > 0 {
		m["memTotalMb"] = math.Round(float64(mem["MemTotal"]) / 1024)
		if v, ok := mem["MemAvailable"]; ok {
			m["memUsedMb"] = math.Round(float64(mem["MemTotal"]-v) / 1024)
		}
	}
	if hostRoot != "" && mem["MemTotal"] > 0 {
		// LXCFS 按读者 cgroup 虚拟化 meminfo，容器里 MemAvailable 口径失真；
		// 已用改宿主 cgroup anon+slab（近 free used），总量取宿主 meminfo。
		var anon, slab int64
		for _, line := range strings.Split(readFileStr(hostRoot+"/sys/fs/cgroup/memory.stat"), "\n") {
			f := strings.Fields(line)
			if len(f) == 2 && (f[0] == "anon" || f[0] == "slab") {
				n, _ := strconv.ParseInt(f[1], 10, 64)
				if f[0] == "anon" {
					anon = n
				} else {
					slab = n
				}
			}
		}
		if anon > 0 {
			m["memUsedMb"] = math.Min(m["memTotalMb"].(float64), math.Round(float64(anon+slab)/1048576))
		}
	}
	if limit, used := cgroupMemLimit(); limit > 0 && mem["MemTotal"] > 0 && limit < mem["MemTotal"]*1024 {
		m["memTotalMb"] = math.Round(float64(limit) / 1048576)
		if used > 0 {
			m["memUsedMb"] = math.Min(m["memTotalMb"].(float64), math.Round(float64(used)/1048576))
		}
	}
	if v, ok := mem["SwapTotal"]; ok {
		m["swapTotalMb"] = math.Round(float64(v) / 1024)
		if f, ok2 := mem["SwapFree"]; ok2 {
			m["swapUsedMb"] = math.Round(float64(v-f) / 1024)
		}
	}
	if f := strings.Fields(readFileStr(procPath("loadavg"))); len(f) >= 3 {
		for i, k := range []string{"load1", "load5", "load15"} {
			if v, err := strconv.ParseFloat(f[i], 64); err == nil {
				m[k] = v
			}
		}
	}
	if f := strings.Fields(readFileStr(procPath("uptime"))); len(f) >= 1 {
		if v, err := strconv.ParseFloat(f[0], 64); err == nil {
			m["uptimeSec"] = int64(v)
		}
	}
	if hostRoot != "" {
		// LXCFS uptime 是容器存活时长；btime + PID1 starttime 算真实 uptime
		var btime int64
		for _, line := range strings.Split(readFileStr(procPath("stat")), "\n") {
			if strings.HasPrefix(line, "btime ") {
				btime, _ = strconv.ParseInt(strings.Fields(line)[1], 10, 64)
			}
		}
		pid1 := readFileStr(procPath("1/stat"))
		if i := strings.LastIndex(pid1, ") "); i >= 0 && btime > 0 {
			f := strings.Fields(pid1[i+2:])
			if len(f) > 19 {
				if ticks, err := strconv.ParseInt(f[19], 10, 64); err == nil && ticks > 0 {
					if realUp := time.Now().Unix() - btime - ticks/100; realUp > 0 {
						m["uptimeSec"] = realUp
					}
				}
			}
		}
	}
	var rx, tx uint64
	seen := false
	for _, line := range strings.Split(readFileStr(procPath("net/dev")), "\n") {
		i := strings.Index(line, ":")
		if i < 0 || strings.TrimSpace(line[:i]) == "lo" {
			continue
		}
		cols := strings.Fields(line[i+1:])
		if len(cols) >= 9 {
			r, _ := strconv.ParseUint(cols[0], 10, 64)
			t, _ := strconv.ParseUint(cols[8], 10, 64)
			rx += r
			tx += t
			seen = true
		}
	}
	if seen {
		m["netRxBytes"] = rx
		m["netTxBytes"] = tx
	}
	var st syscall.Statfs_t
	diskRoot := "/"
	if hostRoot != "" {
		diskRoot = hostRoot + "/opt"
		if _, err := os.Stat(diskRoot); err != nil {
			diskRoot = hostRoot
		}
	}
	if err := syscall.Statfs(diskRoot, &st); err == nil {
		m["diskTotalMb"] = math.Round(float64(st.Blocks) * float64(st.Bsize) / 1048576)
		m["diskUsedMb"] = math.Round(float64(st.Blocks-st.Bfree) * float64(st.Bsize) / 1048576)
	}
	m["cpuCores"] = runtime.NumCPU()
	if hn, err := os.Hostname(); err == nil {
		m["hostname"] = truncate(hn, 128)
	}
	m["platform"] = "Linux"
	m["arch"] = runtime.GOARCH
	for _, line := range strings.Split(readFileStr(procPath("cpuinfo")), "\n") {
		if strings.HasPrefix(strings.ToLower(line), "model name") && strings.Contains(line, ":") {
			m["cpuModel"] = truncate(strings.TrimSpace(line[strings.Index(line, ":")+1:]), 128)
			break
		}
	}
	countLines := func(paths ...string) int {
		n := 0
		for _, p := range paths {
			n += strings.Count(readFileStr(p), "\n")
		}
		return n
	}
	if tcp := countLines(procPath("net/tcp"), procPath("net/tcp6")); tcp > 0 {
		m["tcpConnCount"] = max(0, tcp-1)
	}
	if udp := countLines(procPath("net/udp"), procPath("net/udp6")); udp > 0 {
		m["udpConnCount"] = max(0, udp-1)
	}
	if entries, err := os.ReadDir("/proc"); err == nil {
		n := 0
		for _, e := range entries {
			if _, err := strconv.Atoi(e.Name()); err == nil {
				n++
			}
		}
		m["processCount"] = n
	}
	ok, running, total := dockerCounts(dockerSocket)
	m["dockerAvailable"] = ok
	if ok {
		m["containerRunning"] = running
		m["containerTotal"] = total
	}
	return m
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

// ---------------- Docker（unix socket HTTP，白名单） ----------------

type agentError struct {
	code string
	msg  string
}

func (e *agentError) Error() string { return e.code + "：" + e.msg }

func validateDockerRequest(method, p string) error {
	if !strings.HasPrefix(p, "/") || strings.Contains(p, "..") {
		return &agentError{"AGENT_READ_ONLY", "Docker 路径不合法，已拒绝"}
	}
	for _, c := range p {
		if c <= 32 {
			return &agentError{"AGENT_READ_ONLY", "Docker 路径不合法，已拒绝"}
		}
	}
	if method == "GET" && dockerReadRe.MatchString(p) {
		return nil
	}
	if method == "POST" && dockerWriteRe.MatchString(p) {
		return nil
	}
	return &agentError{"AGENT_READ_ONLY", "仅放行只读 GET（列表/详情/日志）与容器 start/stop/restart，其余 Docker 操作不执行"}
}

// dockerHTTP 经 docker.sock 发请求。upgrade 且 101 时返回劫持连接与剩余字节。
func dockerHTTP(sockPath, method, p string, bodyObj any, timeout time.Duration, upgrade bool) (int, []byte, net.Conn, []byte, error) {
	conn, err := net.DialTimeout("unix", sockPath, timeout)
	if err != nil {
		return 0, nil, nil, nil, err
	}
	conn.SetDeadline(time.Now().Add(timeout))
	var payload []byte
	headers := []string{"Host: docker", "Accept: application/json"}
	if bodyObj != nil {
		payload, _ = json.Marshal(bodyObj)
		headers = append(headers, "Content-Type: application/json",
			fmt.Sprintf("Content-Length: %d", len(payload)))
	}
	if upgrade {
		headers = append(headers, "Connection: Upgrade", "Upgrade: tcp")
	} else {
		headers = append(headers, "Connection: close")
	}
	req := fmt.Sprintf("%s %s HTTP/1.1\r\n%s\r\n\r\n", method, p, strings.Join(headers, "\r\n"))
	if _, err := conn.Write(append([]byte(req), payload...)); err != nil {
		conn.Close()
		return 0, nil, nil, nil, err
	}
	br := bufio.NewReader(conn)
	resp, err := http.ReadResponse(br, &http.Request{Method: method})
	if err != nil {
		conn.Close()
		return 0, nil, nil, nil, err
	}
	if upgrade && resp.StatusCode == 101 {
		conn.SetDeadline(time.Time{})
		return resp.StatusCode, nil, &bufferedConn{Conn: conn, r: br}, nil, nil
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxDockerBody+1))
	resp.Body.Close()
	conn.Close()
	if err != nil {
		return 0, nil, nil, nil, err
	}
	if len(body) > maxDockerBody {
		return 0, nil, nil, nil, &agentError{"AGENT_CMD_FAILED", "Docker 响应体过大"}
	}
	return resp.StatusCode, body, nil, nil, nil
}

type bufferedConn struct {
	net.Conn
	r *bufio.Reader
}

func (c *bufferedConn) Read(b []byte) (int, error) { return c.r.Read(b) }

func dockerRequest(sockPath, method, p string) (int, []byte, error) {
	if err := validateDockerRequest(method, p); err != nil {
		return 0, nil, err
	}
	status, body, _, _, err := dockerHTTP(sockPath, method, p, nil, 20*time.Second, false)
	return status, body, err
}

func dockerCounts(sockPath string) (bool, int, int) {
	status, body, err := dockerRequest(sockPath, "GET", "/containers/json?all=1")
	if err != nil || status != 200 {
		return false, 0, 0
	}
	var arr []struct{ State string }
	if json.Unmarshal(body, &arr) != nil {
		return false, 0, 0
	}
	running := 0
	for _, c := range arr {
		if c.State == "running" {
			running++
		}
	}
	return true, running, len(arr)
}

func dockerAvailable(sockPath string) bool {
	status, _, err := dockerRequest(sockPath, "GET", "/version")
	return err == nil && status == 200
}

// ---------------- Compose ----------------

func normAbs(p string) string {
	if !safeAbsPathRe.MatchString(p) {
		return ""
	}
	for _, seg := range strings.Split(p, "/") {
		if seg == ".." {
			return ""
		}
	}
	n := path.Clean(p)
	if !strings.HasPrefix(n, "/") || n == "/" {
		return ""
	}
	return n
}

func toStringSlice(v any) []string {
	arr, _ := v.([]any)
	out := []string{}
	for _, x := range arr {
		if s, ok := x.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

func validateScanDirs(v any) ([]string, error) {
	dirs := toStringSlice(v)
	if len(dirs) == 0 || len(dirs) > 16 {
		return nil, &agentError{"AGENT_PATH_FORBIDDEN", "扫描目录不合法，已拒绝"}
	}
	out := []string{}
	seen := map[string]bool{}
	for _, d := range dirs {
		n := normAbs(d)
		if n == "" {
			return nil, &agentError{"AGENT_PATH_FORBIDDEN", "扫描目录不合法，已拒绝：" + truncate(d, 80)}
		}
		if !seen[n] {
			seen[n] = true
			out = append(out, n)
		}
	}
	return out, nil
}

func isInScanDirs(p string, scanDirs []string) bool {
	n := normAbs(p)
	if n == "" {
		return false
	}
	real, err := filepath.EvalSymlinks(n)
	if err != nil {
		real = n
	}
	for _, root := range scanDirs {
		if n == root || strings.HasPrefix(n, root+"/") {
			rootReal, err := filepath.EvalSymlinks(root)
			if err != nil {
				rootReal = root
			}
			if real == rootReal || strings.HasPrefix(real, rootReal+"/") {
				return true
			}
		}
	}
	return false
}

type composeFileRef struct{ path, kind string }

func validateComposePaths(dir string, files []composeFileRef, scanDirsRaw any) (string, []string, error) {
	scanDirs, err := validateScanDirs(scanDirsRaw)
	if err != nil {
		return "", nil, err
	}
	normDir := normAbs(dir)
	if normDir == "" || !isInScanDirs(normDir, scanDirs) {
		return "", nil, &agentError{"AGENT_PATH_FORBIDDEN", "目录不在扫描目录内，已拒绝（防路径穿越）：" + truncate(dir, 120)}
	}
	for _, f := range files {
		n := normAbs(f.path)
		if f.kind == "env" {
			// .env 文件名含点，normAbs 正则已允许
			n = normAbs(f.path)
		}
		base := path.Base(n)
		okName := composeFilenames[base]
		if f.kind == "env" {
			okName = base == ".env"
		}
		if n == "" || path.Dir(n) != normDir || !okName || !isInScanDirs(n, scanDirs) {
			return "", nil, &agentError{"AGENT_PATH_FORBIDDEN", "文件不在扫描目录内或不合法，已拒绝（防路径穿越）：" + truncate(f.path, 120)}
		}
	}
	return normDir, scanDirs, nil
}

func composeScan(dirsRaw any) (map[string]any, error) {
	scanDirs, err := validateScanDirs(dirsRaw)
	if err != nil {
		return nil, err
	}
	type fileEntry struct {
		Path string `json:"path"`
		Head string `json:"head"`
	}
	files := []fileEntry{}
	seen := map[string]bool{}
	visited := 0
	for _, root := range scanDirs {
		if st, err := os.Stat(root); err != nil || !st.IsDir() {
			continue
		}
		filepath.Walk(root, func(p string, info os.FileInfo, err error) error {
			if err != nil {
				return nil
			}
			rel, _ := filepath.Rel(root, p)
			depth := 0
			if rel != "." {
				depth = strings.Count(rel, string(os.PathSeparator)) + 1
			}
			if info.IsDir() {
				visited++
				if visited > 50000 || len(files) >= 200 {
					return filepath.SkipDir
				}
				if info.Name() == "node_modules" || info.Name() == ".git" {
					return filepath.SkipDir
				}
				if info.Mode()&os.ModeSymlink != 0 && p != root {
					return filepath.SkipDir
				}
				if depth > 4 {
					return filepath.SkipDir
				}
				return nil
			}
			if !composeFilenames[info.Name()] || depth > 4 || seen[p] || len(files) >= 200 {
				return nil
			}
			if !safeAbsPathRe.MatchString(p) || info.Mode()&os.ModeSymlink != 0 {
				return nil
			}
			seen[p] = true
			head := ""
			if f, err := os.Open(p); err == nil {
				b, _ := io.ReadAll(io.LimitReader(f, 8192))
				head = string(b)
				f.Close()
			}
			files = append(files, fileEntry{p, head})
			return nil
		})
	}
	sort.Slice(files, func(i, j int) bool { return files[i].Path < files[j].Path })
	return map[string]any{"files": files}, nil
}

func readTextFile(p string) (any, error) {
	st, err := os.Lstat(p)
	if err != nil || !st.Mode().IsRegular() {
		return nil, nil
	}
	if st.Size() > composeMaxBytes {
		return nil, &agentError{"COMPOSE_FILE_TOO_LARGE", p + " 超过 256KB，暂不支持在线编辑"}
	}
	b, err := os.ReadFile(p)
	if err != nil {
		return nil, err
	}
	return string(b), nil
}

func strParam(params map[string]any, k string) string {
	s, _ := params[k].(string)
	return s
}

func composeRead(params map[string]any) (map[string]any, error) {
	if _, _, err := validateComposePaths(strParam(params, "dir"), []composeFileRef{
		{strParam(params, "composePath"), "compose"}, {strParam(params, "envPath"), "env"},
	}, params["scanDirs"]); err != nil {
		return nil, err
	}
	cc, err := readTextFile(strParam(params, "composePath"))
	if err != nil {
		return nil, err
	}
	ec, err := readTextFile(strParam(params, "envPath"))
	if err != nil {
		return nil, err
	}
	return map[string]any{"composeContent": cc, "envContent": ec}, nil
}

func atomicWrite(p, content string, backup bool) (string, error) {
	if len(content) > composeMaxBytes {
		return "", &agentError{"COMPOSE_FILE_TOO_LARGE", "文件内容过大（上限 256KB），已拒绝写入"}
	}
	backupPath := ""
	mode := os.FileMode(0o644)
	if st, err := os.Lstat(p); err == nil && st.Mode().IsRegular() {
		mode = st.Mode().Perm()
		if backup {
			ts := time.Now().Format("20060102150405")
			backupPath = fmt.Sprintf("%s.bak.%s", p, ts)
			for n := 1; ; n++ {
				if _, err := os.Stat(backupPath); os.IsNotExist(err) {
					break
				}
				backupPath = fmt.Sprintf("%s.bak.%s.%d", p, ts, n)
			}
			data, err := os.ReadFile(p)
			if err != nil {
				return "", err
			}
			if err := os.WriteFile(backupPath, data, mode); err != nil {
				return "", err
			}
		}
	}
	tmp := fmt.Sprintf("%s.geeknav-tmp-%d-%d", p, os.Getpid(), time.Now().UnixNano())
	if err := os.WriteFile(tmp, []byte(content), mode); err != nil {
		return "", err
	}
	defer os.Remove(tmp)
	if err := os.Chmod(tmp, mode); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, p); err != nil {
		return "", err
	}
	return backupPath, nil
}

func composeWrite(params map[string]any) (map[string]any, error) {
	if _, _, err := validateComposePaths(strParam(params, "dir"), []composeFileRef{
		{strParam(params, "composePath"), "compose"}, {strParam(params, "envPath"), "env"},
	}, params["scanDirs"]); err != nil {
		return nil, err
	}
	if st, err := os.Stat(strParam(params, "dir")); err != nil || !st.IsDir() {
		return nil, &agentError{"COMPOSE_DIR_NOT_FOUND", "栈目录不存在：" + strParam(params, "dir")}
	}
	backups := []string{}
	bak, err := atomicWrite(strParam(params, "composePath"), strParam(params, "composeContent"), true)
	if err != nil {
		return nil, err
	}
	if bak != "" {
		backups = append(backups, bak)
	}
	if v, ok := params["envContent"]; ok && v != nil {
		bak, err := atomicWrite(strParam(params, "envPath"), strParam(params, "envContent"), true)
		if err != nil {
			return nil, err
		}
		if bak != "" {
			backups = append(backups, bak)
		}
	}
	return map[string]any{"backups": backups}, nil
}

func composeCreate(params map[string]any) (map[string]any, error) {
	scanDirs, err := validateScanDirs(params["scanDirs"])
	if err != nil {
		return nil, err
	}
	parent := normAbs(strParam(params, "parentDir"))
	name := strParam(params, "name")
	if !stackNameRe.MatchString(name) {
		return nil, &agentError{"AGENT_PATH_FORBIDDEN", "栈名不合法，已拒绝"}
	}
	if parent == "" || !isInScanDirs(parent, scanDirs) {
		return nil, &agentError{"AGENT_PATH_FORBIDDEN", "父目录不在扫描目录内，已拒绝（防路径穿越）：" + truncate(strParam(params, "parentDir"), 120)}
	}
	workingDir := parent + "/" + name
	if !isInScanDirs(workingDir, scanDirs) {
		return nil, &agentError{"AGENT_PATH_FORBIDDEN", "目标目录不在扫描目录内，已拒绝"}
	}
	if st, err := os.Stat(parent); err != nil || !st.IsDir() {
		return nil, &agentError{"COMPOSE_PARENT_NOT_FOUND", "父目录不存在：" + parent}
	}
	if entries, err := os.ReadDir(workingDir); err == nil {
		if len(entries) > 0 {
			return nil, &agentError{"COMPOSE_DIR_NOT_EMPTY", "目标目录已存在且非空，为防覆盖已有栈已拒绝：" + workingDir}
		}
	} else if _, err := os.Lstat(workingDir); err == nil {
		return nil, &agentError{"COMPOSE_DIR_NOT_EMPTY", "目标目录已存在且非空，为防覆盖已有栈已拒绝：" + workingDir}
	} else if err := os.Mkdir(workingDir, 0o755); err != nil {
		return nil, err
	}
	if _, err := atomicWrite(workingDir+"/compose.yml", strParam(params, "composeContent"), false); err != nil {
		return nil, err
	}
	if _, err := atomicWrite(workingDir+"/.env", strParam(params, "envContent"), false); err != nil {
		return nil, err
	}
	return map[string]any{"workingDir": workingDir}, nil
}

var composeCmdCache []string
var composeCmdChecked bool

func composeCmd() []string {
	if composeCmdChecked {
		return composeCmdCache
	}
	composeCmdChecked = true
	if docker, err := exec.LookPath("docker"); err == nil {
		ctx := exec.Command(docker, "compose", "version")
		if ctx.Run() == nil {
			composeCmdCache = []string{docker, "compose"}
			return composeCmdCache
		}
	}
	if legacy, err := exec.LookPath("docker-compose"); err == nil {
		composeCmdCache = []string{legacy}
	}
	return composeCmdCache
}

func composeValidate(params map[string]any) (map[string]any, error) {
	cmd := composeCmd()
	if cmd == nil {
		return nil, &agentError{"COMPOSE_CLI_UNAVAILABLE", "被管机器未找到 docker compose 命令，无法校验/部署（请安装 Docker Compose 插件）"}
	}
	tmp, err := os.MkdirTemp("", "geeknav-compose-validate-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmp)
	os.WriteFile(filepath.Join(tmp, "compose.yml"), []byte(strParam(params, "composeContent")), 0o644)
	os.WriteFile(filepath.Join(tmp, ".env"), []byte(strParam(params, "envContent")), 0o644)
	c := exec.Command(cmd[0], append(cmd[1:], "config", "-q")...)
	c.Dir = tmp
	out, err := c.CombinedOutput()
	if err == nil {
		return map[string]any{"ok": true, "errors": []string{}}, nil
	}
	detail := strings.TrimSpace(strings.ReplaceAll(string(out), tmp, "栈目录"))
	if len(detail) > 2000 {
		detail = detail[:2000]
	}
	if detail == "" {
		detail = "未知错误，请检查 YAML 缩进与字段"
	}
	return map[string]any{"ok": false, "errors": []string{"docker compose config 校验未通过：\n" + detail}}, nil
}

// ---------------- 终端 ----------------

func terminalCmd(shell string) []string {
	rc := []string{
		`PS1='\[\033[01;32m\]\u@\h\[\033[00m\]:\[\033[01;34m\]\w\[\033[00m\]\$ '`,
		"alias ls='ls --color=auto'",
		"alias grep='grep --color=auto'",
		"alias ll='ls -alF --color=auto'",
	}
	quoted := make([]string, len(rc))
	for i, l := range rc {
		quoted[i] = "'" + strings.ReplaceAll(l, "'", `'\''`) + "'"
	}
	write := fmt.Sprintf("printf '%%s\\n' %s > /tmp/.hn-termrc 2>/dev/null; ", strings.Join(quoted, " "))
	switch shell {
	case "bash":
		return []string{"bash", "-c", write + "exec bash --rcfile /tmp/.hn-termrc -i"}
	case "zsh":
		return []string{"zsh", "-i"}
	default:
		return []string{shell, "-c", write + "ENV=/tmp/.hn-termrc exec " + shell + " -i"}
	}
}

func dockerExecCreate(sockPath, containerID string, cmd []string, tty bool, env []string) (string, error) {
	body := map[string]any{
		"AttachStdin": true, "AttachStdout": true, "AttachStderr": true,
		"Tty": tty, "Cmd": cmd,
	}
	if env != nil {
		body["Env"] = env
	}
	status, data, _, _, err := dockerHTTP(sockPath, "POST", "/containers/"+containerID+"/exec", body, 15*time.Second, false)
	if err != nil {
		return "", err
	}
	if status >= 400 {
		return "", &agentError{"DOCKER_EXEC_FAILED", fmt.Sprintf("Docker exec 创建失败（HTTP %d）：%s", status, truncate(string(data), 200))}
	}
	var out struct{ Id string }
	json.Unmarshal(data, &out)
	if out.Id == "" {
		return "", &agentError{"DOCKER_EXEC_FAILED", "Docker 未返回 exec id"}
	}
	return out.Id, nil
}

func dockerExecStart(sockPath, execID string, tty bool, cols, rows int) (net.Conn, error) {
	status, data, conn, _, err := dockerHTTP(sockPath, "POST", "/exec/"+execID+"/start",
		map[string]any{"Detach": false, "Tty": tty, "ConsoleSize": []int{rows, cols}}, 15*time.Second, true)
	if err != nil {
		return nil, err
	}
	if status != 101 || conn == nil {
		return nil, &agentError{"DOCKER_EXEC_FAILED", fmt.Sprintf("Docker exec 启动失败（HTTP %d）：%s", status, truncate(string(data), 200))}
	}
	return conn, nil
}

func dockerExecExitCode(sockPath, execID string) any {
	status, data, _, _, err := dockerHTTP(sockPath, "GET", "/exec/"+execID+"/json", nil, 5*time.Second, false)
	if err == nil && status == 200 {
		var out struct{ ExitCode *int }
		if json.Unmarshal(data, &out) == nil && out.ExitCode != nil {
			return *out.ExitCode
		}
	}
	return nil
}

func probeShell(sockPath, containerID string, candidates []string) string {
	for _, shell := range candidates {
		valid := false
		for _, s := range terminalShells {
			if s == shell {
				valid = true
			}
		}
		if !valid {
			continue
		}
		execID, err := dockerExecCreate(sockPath, containerID, []string{shell, "-c", "exit 0"}, false, nil)
		if err != nil {
			continue
		}
		conn, err := dockerExecStart(sockPath, execID, false, 120, 32)
		if err != nil {
			continue
		}
		conn.SetDeadline(time.Now().Add(5 * time.Second))
		io.Copy(io.Discard, conn)
		conn.Close()
		if code := dockerExecExitCode(sockPath, execID); code == 0 {
			return shell
		}
	}
	return ""
}

// PTY（Linux）：/dev/ptmx + TIOCGPTN/TIOCSPTLCK/TIOCSWINSZ ioctl
type winsize struct{ Rows, Cols, X, Y uint16 }

func ioctl(fd uintptr, req uintptr, arg unsafe.Pointer) error {
	_, _, errno := syscall.Syscall(syscall.SYS_IOCTL, fd, req, uintptr(arg))
	if errno != 0 {
		return errno
	}
	return nil
}

func openPTY(cols, rows int) (*os.File, *os.File, error) {
	master, err := os.OpenFile("/dev/ptmx", os.O_RDWR, 0)
	if err != nil {
		return nil, nil, err
	}
	var ptn uint
	if err := ioctl(master.Fd(), 0x80045430 /* TIOCGPTN */, unsafe.Pointer(&ptn)); err != nil {
		master.Close()
		return nil, nil, err
	}
	unlock := 0
	if err := ioctl(master.Fd(), 0x40045431 /* TIOCSPTLCK */, unsafe.Pointer(&unlock)); err != nil {
		master.Close()
		return nil, nil, err
	}
	slave, err := os.OpenFile(fmt.Sprintf("/dev/pts/%d", ptn), os.O_RDWR|syscall.O_NOCTTY, 0)
	if err != nil {
		master.Close()
		return nil, nil, err
	}
	ws := winsize{uint16(rows), uint16(cols), 0, 0}
	ioctl(slave.Fd(), syscall.TIOCSWINSZ, unsafe.Pointer(&ws))
	return master, slave, nil
}

type termEntry struct {
	kind   string // container | host | opening
	conn   net.Conn
	execID string
	proc   *exec.Cmd
	master *os.File
}

func (e *termEntry) close() {
	if e == nil {
		return
	}
	if e.conn != nil {
		e.conn.Close()
	}
	if e.proc != nil && e.proc.Process != nil {
		syscall.Kill(-e.proc.Process.Pid, syscall.SIGKILL)
		e.proc.Process.Kill()
	}
	if e.master != nil {
		e.master.Close()
	}
}

// ---------------- 会话 ----------------

type session struct {
	cfg       *config
	ws        *wsClient
	cmdSem    chan struct{}
	termMu    sync.Mutex
	terminals map[string]*termEntry
	stop      chan struct{}
}

func newSession(cfg *config) *session {
	return &session{cfg: cfg, cmdSem: make(chan struct{}, 4),
		terminals: map[string]*termEntry{}, stop: make(chan struct{})}
}

func (s *session) hello() map[string]any {
	hn, _ := os.Hostname()
	return map[string]any{
		"type": "hello", "version": agentVersion, "hostname": truncate(hn, 128),
		"os": "Linux", "arch": runtime.GOARCH,
		"dockerAvailable": dockerAvailable(s.cfg.DockerSocket),
	}
}

func capText(msg map[string]any) string {
	caps := []string{}
	if msg["dockerRead"] == true {
		caps = append(caps, "Docker只读")
	}
	if msg["dockerWrite"] == true {
		caps = append(caps, "Docker写")
	}
	if msg["terminal"] == true {
		caps = append(caps, "终端")
	}
	if len(caps) == 0 {
		return "只监控（默认）"
	}
	return strings.Join(caps, "、")
}

func (s *session) verifyOnce() error {
	ws, err := dialWS(s.cfg.Server, s.cfg.Token)
	if err != nil {
		return err
	}
	defer ws.close()
	ws.sendJSON(s.hello())
	ws.sendJSON(map[string]any{"type": "metrics", "data": collectMetrics(s.cfg.DockerSocket)})
	ws.conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	for {
		payload, err := ws.recvMessage()
		if err != nil {
			return err
		}
		var msg map[string]any
		if json.Unmarshal(payload, &msg) != nil {
			continue
		}
		if msg["type"] == "hello-ack" {
			logf("验证成功：服务端已接受连接（能力：%s）", capText(msg))
			return nil
		}
	}
}

func (s *session) runOnce() error {
	ws, err := dialWS(s.cfg.Server, s.cfg.Token)
	if err != nil {
		return err
	}
	s.ws = ws
	logf("已连接 %s", s.cfg.Server)
	ws.sendJSON(s.hello())
	readerDone := make(chan error, 1)
	go func() { readerDone <- s.reader(ws) }()
	lastMetrics := time.Time{}
	lastPing := time.Now()
	ticker := time.NewTicker(500 * time.Millisecond)
	defer ticker.Stop()
	defer func() {
		s.closeAllTerms()
		ws.close()
		s.ws = nil
	}()
	for {
		select {
		case <-s.stop:
			return nil
		case err := <-readerDone:
			return err
		case now := <-ticker.C:
			if now.Sub(ws.lastRecvAt()) > 90*time.Second {
				return errors.New("超过 90s 未收到服务端消息，判定连接已死")
			}
			if now.Sub(lastMetrics) >= time.Duration(s.cfg.IntervalSec)*time.Second {
				if err := ws.sendJSON(map[string]any{"type": "metrics", "data": collectMetrics(s.cfg.DockerSocket)}); err != nil {
					return err
				}
				lastMetrics = now
			}
			if now.Sub(lastPing) >= 30*time.Second {
				ws.sendFrame(0x9, []byte("hn"))
				lastPing = now
			}
		}
	}
}

func (s *session) reader(ws *wsClient) error {
	for {
		payload, err := ws.recvMessage()
		if err != nil {
			logf("连接中断：%s", err)
			ws.close()
			return err
		}
		var msg map[string]any
		if json.Unmarshal(payload, &msg) != nil {
			continue
		}
		switch msg["type"] {
		case "hello-ack":
			logf("服务端确认能力：%s", capText(msg))
		case "ping":
			ws.sendJSON(map[string]any{"type": "pong"})
		case "cmd":
			cmdType, _ := msg["cmdType"].(string)
			switch cmdType {
			case "term.input", "term.resize", "term.close":
				s.termControl(ws, msg)
			case "term.open":
				go s.termOpen(ws, msg)
			default:
				select {
				case s.cmdSem <- struct{}{}:
					go func() {
						defer func() { <-s.cmdSem }()
						s.execCmd(ws, msg)
					}()
				default:
					s.reply(ws, msg["id"], false, nil, "命令并发已满", "AGENT_BUSY")
				}
			}
		}
	}
}

func (s *session) reply(ws *wsClient, id any, ok bool, data any, errMsg any, errCode any) {
	ws.sendJSON(map[string]any{"type": "result", "id": id, "ok": ok,
		"data": data, "error": errMsg, "errorCode": errCode})
}

func (s *session) execCmd(ws *wsClient, msg map[string]any) {
	id := msg["id"]
	cmdType, _ := msg["cmdType"].(string)
	params, _ := msg["params"].(map[string]any)
	if params == nil {
		params = map[string]any{}
	}
	sock := s.cfg.DockerSocket
	var data any
	var err error
	switch cmdType {
	case "docker.request":
		method := strings.ToUpper(strParam(params, "method"))
		if method == "" {
			method = "GET"
		}
		var status int
		var body []byte
		status, body, err = dockerRequest(sock, method, strParam(params, "path"))
		if err == nil {
			data = map[string]any{"status": status, "bodyB64": base64.StdEncoding.EncodeToString(body)}
		}
	case "compose.scan":
		data, err = composeScan(params["dirs"])
	case "compose.read":
		data, err = composeRead(params)
	case "compose.write":
		data, err = composeWrite(params)
	case "compose.create":
		data, err = composeCreate(params)
	case "compose.validate":
		data, err = composeValidate(params)
	case "compose.deploy":
		data, err = s.composeDeploy(ws, id, params)
	case "term.probe":
		cid := strParam(params, "containerId")
		if !containerIDRe.MatchString(cid) {
			err = &agentError{"BAD_CONTAINER_ID", "containerId 不合法"}
		} else {
			cands := toStringSlice(params["candidates"])
			if len(cands) == 0 {
				cands = terminalShells
			}
			shell := probeShell(sock, cid, cands)
			var shellVal any
			if shell != "" {
				shellVal = shell
			}
			data = map[string]any{"shell": shellVal}
		}
	default:
		err = &agentError{"UNSUPPORTED_CMD", "不支持的命令：" + truncate(cmdType, 64)}
	}
	if err != nil {
		code := "AGENT_CMD_FAILED"
		var ae *agentError
		if errors.As(err, &ae) {
			code = ae.code
		}
		s.reply(ws, id, false, nil, err.Error(), code)
		return
	}
	s.reply(ws, id, true, data, nil, nil)
}

func (s *session) composeDeploy(ws *wsClient, id any, params map[string]any) (map[string]any, error) {
	configFiles := toStringSlice(params["configFiles"])
	refs := []composeFileRef{}
	for _, f := range configFiles {
		refs = append(refs, composeFileRef{f, "compose"})
	}
	if _, _, err := validateComposePaths(strParam(params, "dir"), refs, params["scanDirs"]); err != nil {
		return nil, err
	}
	if st, err := os.Stat(strParam(params, "dir")); err != nil || !st.IsDir() {
		return nil, &agentError{"COMPOSE_DIR_NOT_FOUND", "栈目录不存在：" + strParam(params, "dir")}
	}
	cmd := composeCmd()
	if cmd == nil {
		return nil, &agentError{"COMPOSE_CLI_UNAVAILABLE", "被管机器未找到 docker compose 命令，无法部署（请安装 Docker Compose 插件）"}
	}
	base := append([]string{}, cmd...)
	for _, f := range configFiles {
		base = append(base, "-f", f)
	}
	steps := [][]string{}
	if params["pull"] == true {
		steps = append(steps, append(append([]string{}, base...), "pull"))
	}
	steps = append(steps, append(append([]string{}, base...), "up", "-d"))
	outputTail := ""
	streamed := 0
	sendLog := func(chunk string) {
		if streamed < 256*1024 {
			ws.sendJSON(map[string]any{"type": "log", "id": id, "chunk": chunk})
			streamed += len(chunk)
		}
	}
	for _, argv := range steps {
		sendLog("$ " + strings.Join(argv[1:], " ") + "\n")
		c := exec.Command(argv[0], argv[1:]...)
		c.Dir = strParam(params, "dir")
		c.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
		stdout, err := c.StdoutPipe()
		if err != nil {
			return nil, err
		}
		c.Stderr = c.Stdout
		if err := c.Start(); err != nil {
			return nil, err
		}
		timer := time.AfterFunc(600*time.Second, func() {
			syscall.Kill(-c.Process.Pid, syscall.SIGKILL)
		})
		scanner := bufio.NewScanner(stdout)
		scanner.Buffer(make([]byte, 65536), 1024*1024)
		for scanner.Scan() {
			line := scanner.Text() + "\n"
			outputTail += line
			if len(outputTail) > 16000 {
				outputTail = outputTail[len(outputTail)-16000:]
			}
			sendLog(line)
		}
		c.Wait()
		timer.Stop()
		if c.ProcessState.ExitCode() != 0 {
			return map[string]any{"exitCode": c.ProcessState.ExitCode(), "output": tailStr(outputTail, 4000)}, nil
		}
	}
	return map[string]any{"exitCode": 0, "output": tailStr(outputTail, 4000)}, nil
}

func tailStr(s string, n int) string {
	if len(s) > n {
		return s[len(s)-n:]
	}
	return s
}

// ---------------- 终端会话 ----------------

func (s *session) sendTerm(ws *wsClient, termID any, fields map[string]any) {
	m := map[string]any{"type": "term", "id": termID}
	for k, v := range fields {
		m[k] = v
	}
	ws.sendJSON(m)
}

func intParam(params map[string]any, k string, def, lo, hi int) int {
	v := def
	if f, ok := params[k].(float64); ok {
		v = int(f)
	}
	if v < lo {
		v = lo
	}
	if v > hi {
		v = hi
	}
	return v
}

func (s *session) termOpen(ws *wsClient, msg map[string]any) {
	params, _ := msg["params"].(map[string]any)
	if params == nil {
		params = map[string]any{}
	}
	termID := params["termId"]
	if termID == nil {
		termID = msg["id"]
	}
	termKey := fmt.Sprint(termID)
	cols := intParam(params, "cols", 120, 20, 500)
	rows := intParam(params, "rows", 32, 5, 200)
	s.termMu.Lock()
	if len(s.terminals) >= 4 {
		s.termMu.Unlock()
		s.sendTerm(ws, termID, map[string]any{"exit": true, "code": nil, "codeName": "AGENT_BUSY", "error": "终端会话已满"})
		return
	}
	s.terminals[termKey] = &termEntry{kind: "opening"}
	s.termMu.Unlock()

	var entry *termEntry
	var err error
	if cid := strParam(params, "containerId"); cid != "" {
		entry, err = s.openContainerTerm(cid, strParam(params, "shell"), cols, rows)
	} else {
		entry, err = s.openHostTerm(strParam(params, "shell"), cols, rows)
	}
	if err != nil {
		s.termMu.Lock()
		delete(s.terminals, termKey)
		s.termMu.Unlock()
		code := "AGENT_CMD_FAILED"
		var ae *agentError
		if errors.As(err, &ae) {
			code = ae.code
		}
		s.sendTerm(ws, termID, map[string]any{"exit": true, "code": nil, "codeName": code, "error": truncate(err.Error(), 300)})
		return
	}
	s.termMu.Lock()
	if _, ok := s.terminals[termKey]; !ok {
		s.termMu.Unlock()
		entry.close()
		return
	}
	s.terminals[termKey] = entry
	s.termMu.Unlock()
	go s.termPump(ws, termID, termKey, entry)
}

func (s *session) openContainerTerm(containerID, shell string, cols, rows int) (*termEntry, error) {
	if !containerIDRe.MatchString(containerID) {
		return nil, &agentError{"BAD_CONTAINER_ID", "containerId 不合法"}
	}
	sockPath := s.cfg.DockerSocket
	valid := false
	for _, sh := range terminalShells {
		if sh == shell {
			valid = true
		}
	}
	if !valid {
		shell = probeShell(sockPath, containerID, terminalShells)
		if shell == "" {
			return nil, &agentError{"NO_SHELL", "该容器无 shell（镜像里没有 sh/bash/ash/zsh）"}
		}
	}
	execID, err := dockerExecCreate(sockPath, containerID, terminalCmd(shell), true, terminalEnv)
	if err != nil {
		low := strings.ToLower(err.Error())
		if strings.Contains(low, "executable file not found") || strings.Contains(low, "no such file") {
			return nil, &agentError{"NO_SHELL", "该容器无 shell（镜像里没有 sh/bash/ash/zsh）"}
		}
		return nil, err
	}
	conn, err := dockerExecStart(sockPath, execID, true, cols, rows)
	if err != nil {
		low := strings.ToLower(err.Error())
		if strings.Contains(low, "executable file not found") || strings.Contains(low, "no such file") {
			return nil, &agentError{"NO_SHELL", "该容器无 shell（镜像里没有 sh/bash/ash/zsh）"}
		}
		return nil, err
	}
	return &termEntry{kind: "container", conn: conn, execID: execID}, nil
}

func (s *session) openHostTerm(shell string, cols, rows int) (*termEntry, error) {
	candidates := []string{}
	for _, sh := range terminalShells {
		if sh == shell {
			candidates = append(candidates, shell)
		}
	}
	candidates = append(candidates, terminalShells...)
	shellPath := ""
	for _, cand := range candidates {
		if p, err := exec.LookPath(cand); err == nil {
			shellPath = p
			break
		}
	}
	if shellPath == "" {
		return nil, &agentError{"NO_SHELL", "宿主无可用 shell（bash/sh/ash/zsh 均未找到）"}
	}
	master, slave, err := openPTY(cols, rows)
	if err != nil {
		return nil, err
	}
	home, _ := os.UserHomeDir()
	if home == "" {
		home = "/"
	}
	cmd := exec.Command(shellPath, "-i")
	cmd.Stdin = slave
	cmd.Stdout = slave
	cmd.Stderr = slave
	cmd.Dir = home
	env := os.Environ()
	// 覆盖终端相关环境变量
	filtered := env[:0]
	for _, kv := range env {
		k := strings.SplitN(kv, "=", 2)[0]
		skip := false
		for _, te := range terminalEnv {
			if strings.SplitN(te, "=", 2)[0] == k {
				skip = true
			}
		}
		if !skip {
			filtered = append(filtered, kv)
		}
	}
	cmd.Env = append(filtered, terminalEnv...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true, Setctty: true, Ctty: 0}
	if err := cmd.Start(); err != nil {
		master.Close()
		slave.Close()
		return nil, err
	}
	slave.Close()
	return &termEntry{kind: "host", proc: cmd, master: master}, nil
}

func (s *session) termPump(ws *wsClient, termID any, termKey string, entry *termEntry) {
	var code any
	buf := make([]byte, 65536)
	if entry.kind == "container" {
		for {
			n, err := entry.conn.Read(buf)
			if n > 0 {
				s.sendTerm(ws, termID, map[string]any{"dataB64": base64.StdEncoding.EncodeToString(buf[:n])})
			}
			if err != nil {
				break
			}
		}
		code = dockerExecExitCode(s.cfg.DockerSocket, entry.execID)
	} else {
		for {
			n, err := entry.master.Read(buf)
			if n > 0 {
				s.sendTerm(ws, termID, map[string]any{"dataB64": base64.StdEncoding.EncodeToString(buf[:n])})
			}
			if err != nil {
				break
			}
		}
		done := make(chan error, 1)
		go func() { done <- entry.proc.Wait() }()
		select {
		case <-done:
			if entry.proc.ProcessState != nil {
				code = entry.proc.ProcessState.ExitCode()
			}
		case <-time.After(5 * time.Second):
			if entry.proc.ProcessState != nil {
				code = entry.proc.ProcessState.ExitCode()
			}
		}
	}
	s.termMu.Lock()
	if s.terminals[termKey] == entry {
		delete(s.terminals, termKey)
	}
	s.termMu.Unlock()
	entry.close()
	s.sendTerm(ws, termID, map[string]any{"exit": true, "code": code})
}

func (s *session) closeAllTerms() {
	s.termMu.Lock()
	entries := []*termEntry{}
	for _, e := range s.terminals {
		entries = append(entries, e)
	}
	s.terminals = map[string]*termEntry{}
	s.termMu.Unlock()
	for _, e := range entries {
		e.close()
	}
}

func (s *session) termControl(ws *wsClient, msg map[string]any) {
	params, _ := msg["params"].(map[string]any)
	if params == nil {
		return
	}
	termKey := fmt.Sprint(params["termId"])
	s.termMu.Lock()
	entry := s.terminals[termKey]
	s.termMu.Unlock()
	if entry == nil || entry.kind == "opening" {
		return
	}
	switch msg["cmdType"] {
	case "term.input":
		data, err := base64.StdEncoding.DecodeString(strParam(params, "dataB64"))
		if err != nil || len(data) == 0 {
			return
		}
		if entry.kind == "container" {
			entry.conn.Write(data)
		} else {
			entry.master.Write(data)
		}
	case "term.resize":
		cols := intParam(params, "cols", 120, 20, 500)
		rows := intParam(params, "rows", 32, 5, 200)
		if entry.kind == "container" {
			go dockerHTTP(s.cfg.DockerSocket, "POST",
				fmt.Sprintf("/exec/%s/resize?h=%d&w=%d", entry.execID, rows, cols),
				map[string]any{}, 5*time.Second, false)
		} else {
			ws2 := winsize{uint16(rows), uint16(cols), 0, 0}
			ioctl(entry.master.Fd(), syscall.TIOCSWINSZ, unsafe.Pointer(&ws2))
		}
	case "term.close":
		s.termMu.Lock()
		delete(s.terminals, termKey)
		s.termMu.Unlock()
		entry.close()
	}
}

// ---------------- main ----------------

func main() {
	defaultCfg := os.Getenv("GEEKNAV_AGENT_CONFIG")
	if defaultCfg == "" {
		defaultCfg = os.Getenv("HN_AGENT_CONFIG")
	}
	if defaultCfg == "" {
		home, _ := os.UserHomeDir()
		defaultCfg = filepath.Join(home, ".config/geeknav-agent/config.json")
		if _, err := os.Stat(defaultCfg); err != nil {
			legacy := filepath.Join(home, ".config/hn-agent/config.json")
			if _, err := os.Stat(legacy); err == nil {
				defaultCfg = legacy
			}
		}
	}
	cfgPath := flag.String("config", defaultCfg, "配置文件路径")
	once := flag.Bool("once", false, "只验证连接+上报一次后退出（安装脚本用）")
	flag.Parse()
	cfg, err := loadConfig(*cfgPath)
	if err != nil {
		logf("配置错误：%s", err)
		os.Exit(2)
	}
	sess := newSession(cfg)
	if *once {
		if err := sess.verifyOnce(); err != nil {
			logf("验证失败：%s", err)
			os.Exit(1)
		}
		return
	}
	backoff := 2.0
	for {
		started := time.Now()
		err := sess.runOnce()
		if err != nil {
			var authErr *wsAuthError
			if errors.As(err, &authErr) {
				logf("%s（60 秒后重试）", err)
				time.Sleep(60 * time.Second)
				continue
			}
			logf("连接失败/断开：%s", err)
		}
		if time.Since(started) > 120*time.Second {
			backoff = 2.0
		}
		wait := math.Min(backoff, 60) + mrand.Float64()
		logf("%.0f 秒后重连…", wait)
		time.Sleep(time.Duration(wait * float64(time.Second)))
		backoff = math.Min(backoff*2, 60)
	}
}

var _ = bytes.MinRead
