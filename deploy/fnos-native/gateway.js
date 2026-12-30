// fnOS 统一网关入口：监听 ${TRIM_APPDEST}/app.sock，转发到本机端口（安装向导可改，默认 2027）。
// 桌面 HTTPS 下 iframe 嵌 http 端口会被浏览器混合内容拦截，故走网关同源路径。
const http = require('http');
const net = require('net');
const fs = require('fs');
const PREFIX = '/app/geeknav';
const SOCK = process.env.SOCKET_PATH;
const PORT = parseInt(process.env.GEEKNAV_PORT || '2027', 10);
const REWRITE = /(["'`])\/(assets\/|api\/|uploads\/|nav-icons\/|logo-|favicon|flags\/|manifest\.|theme-init|sw\.js|icon-|apple-touch|terms|privacy|disclaimer)/g;
function strip(url) {
  if (url === PREFIX) return '/';
  if (url.startsWith(PREFIX + '/')) return url.slice(PREFIX.length);
  if (url.startsWith(PREFIX + '?')) return '/' + url.slice(PREFIX.length);
  return url;
}
const server = http.createServer((req, res) => {
  const headers = { ...req.headers, host: `127.0.0.1:${PORT}` };
  delete headers['accept-encoding'];
  const up = http.request({ host: '127.0.0.1', port: PORT, path: strip(req.url), method: req.method, headers }, (ur) => {
    const h = { ...ur.headers };
    // fnOS 桌面以 iframe 嵌入：后端默认 X-Frame-Options DENY + frame-ancestors 'none'
    // 会被浏览器拒绝连接。网关同源，放行同源嵌入。
    delete h['x-frame-options'];
    if (h['content-security-policy']) h['content-security-policy'] = h['content-security-policy'].replace("frame-ancestors 'none'", "frame-ancestors 'self'");
    if (h.location && h.location.startsWith('/') && !h.location.startsWith(PREFIX)) h.location = PREFIX + h.location;
    const type = h['content-type'] || '';
    if (/text\/html|javascript|application\/json|text\/css|manifest/.test(type)) {
      const chunks = [];
      ur.on('data', (c) => chunks.push(c));
      ur.on('end', () => {
        let body = Buffer.concat(chunks).toString('utf8').replace(REWRITE, `$1${PREFIX}/$2`);
        delete h['content-length']; delete h.etag;
        res.writeHead(ur.statusCode, h); res.end(body);
      });
    } else { res.writeHead(ur.statusCode, h); ur.pipe(res); }
  });
  up.on('error', () => { res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }); res.end('GeekNav 服务启动中，请稍后刷新'); });
  req.pipe(up);
});
server.on('upgrade', (req, socket, head) => {
  const up = net.connect(PORT, '127.0.0.1', () => {
    const lines = [`${req.method} ${strip(req.url)} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const k = req.rawHeaders[i];
      lines.push(`${k}: ${k.toLowerCase() === 'host' ? `127.0.0.1:${PORT}` : req.rawHeaders[i + 1]}`);
    }
    up.write(lines.join('\r\n') + '\r\n\r\n');
    if (head && head.length) up.write(head);
    socket.pipe(up); up.pipe(socket);
  });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
});
try { fs.rmSync(SOCK, { force: true }); } catch {}
server.listen(SOCK, () => { try { fs.chmodSync(SOCK, 0o666); } catch {} console.log(`gateway on ${SOCK}`); });
