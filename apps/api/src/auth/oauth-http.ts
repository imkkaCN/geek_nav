import * as http from 'http';
import * as https from 'https';
import * as tls from 'tls';
import type { Socket } from 'net';

/**
 * OAuth 出站请求：家里直连 Google 超时（实测 15s+），回调挂住会被
 * CDN 重试、state 一次性删除后报 STATE_INVALID。
 * 配 OAUTH_PROXY_URL（http://user:pass@host:port，CONNECT 隧道）走代理，
 * 未配则直连；统一 8s 超时，失败快速返回而不是挂到网关重试。
 */
export interface OAuthResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}
export type OAuthFetch = (url: string, init?: {
  method?: string;
  headers?: Record<string, string>;
  body?: string | URLSearchParams;
}) => Promise<OAuthResponse>;

const TIMEOUT_MS = 8000;

export function makeOAuthFetch(proxyUrl?: string): OAuthFetch {
  return async (url, init = {}) => {
    const body = init.body instanceof URLSearchParams ? init.body.toString() : init.body;
    if (!proxyUrl) {
      const res = await fetch(url, {
        method: init.method ?? 'GET',
        headers: init.headers,
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return res;
    }
    return proxyRequest(url, init.method ?? 'GET', init.headers ?? {}, body, proxyUrl);
  };
}

function proxyRequest(
  urlStr: string, method: string, headers: Record<string, string>,
  body: string | undefined, proxyUrl: string,
): Promise<OAuthResponse> {
  const target = new URL(urlStr);
  const proxy = new URL(proxyUrl);
  const targetPort = target.port ? parseInt(target.port, 10) : 443;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('oauth proxy timeout')), TIMEOUT_MS);
    const fail = (e: Error) => { clearTimeout(timer); reject(e); };
    const connectReq = http.request({
      host: proxy.hostname,
      port: proxy.port ? parseInt(proxy.port, 10) : 80,
      method: 'CONNECT',
      path: `${target.hostname}:${targetPort}`,
      headers: proxy.username
        ? { 'Proxy-Authorization': 'Basic ' + Buffer.from(
            `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64') }
        : {},
      timeout: TIMEOUT_MS,
    });
    connectReq.on('connect', (_res, socket: Socket) => {
      const agent = new https.Agent({ keepAlive: false });
      // CONNECT 隧道上先 TLS，再交给 https Agent（直接 createConnection 返回裸 socket 会挂住）
      (agent as unknown as { createConnection: unknown }).createConnection =
        (_opts: unknown, cb: (err: Error | null, s?: Socket) => void) => {
          const tlsSocket = tls.connect({ socket, servername: target.hostname }, () => cb(null, tlsSocket));
          tlsSocket.on('error', (e) => cb(e));
        };
      const req = https.request({
        host: target.hostname,
        port: targetPort,
        path: target.pathname + target.search,
        method,
        headers: { ...headers, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}) },
        agent,
        timeout: TIMEOUT_MS,
      }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c as Buffer));
        res.on('end', () => {
          clearTimeout(timer);
          const text = Buffer.concat(chunks).toString('utf8');
          const status = res.statusCode ?? 0;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            json: async () => JSON.parse(text),
          });
        });
      });
      req.on('timeout', () => req.destroy(new Error('oauth request timeout')));
      req.on('error', fail);
      if (body) req.write(body);
      req.end();
    });
    connectReq.on('timeout', () => connectReq.destroy(new Error('oauth connect timeout')));
    connectReq.on('error', fail);
    connectReq.end();
  });
}
