/**
 * 浏览器内生成 SSH 密钥对（对齐现网「授权命令自动公钥」体验）：
 * WebCrypto 生成 RSA-3072，私钥 PKCS8 PEM 填入表单（加密存储、永不回显，
 * ssh2 可直接解析），公钥拼成 OpenSSH 格式并生成 authorized_keys 授权命令。
 * 私钥只在本机生成、经表单提交到自己账号，不经过第三方。
 */
function b64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(bin)
}
function b64urlToBytes(s: string): Uint8Array {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : ''
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}
/** OpenSSH wire format: uint32 长度 + 内容；mpint 高位为 1 时补 0x00 */
function sshField(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.length)
  new DataView(out.buffer).setUint32(0, bytes.length)
  out.set(bytes, 4)
  return out
}
function sshMpint(bytes: Uint8Array): Uint8Array {
  let b = bytes
  while (b.length > 1 && b[0] === 0) b = b.subarray(1)
  if (b[0] & 0x80) b = Uint8Array.from([0, ...b])
  return sshField(b)
}
function pem(label: string, der: ArrayBuffer): string {
  const body = b64(new Uint8Array(der)).replace(/(.{64})/g, '$1\n').trimEnd()
  return `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----`
}

export interface GeneratedSshKey { privateKeyPem: string; publicKey: string; authCommand: string }

export async function generateSshKey(comment = 'geeknav'): Promise<GeneratedSshKey> {
  if (!window.crypto?.subtle)
    throw new Error(window.isSecureContext
      ? '当前浏览器不支持 WebCrypto，请改用密码登录或手动粘贴私钥'
      : '当前是 http 地址，浏览器不允许生成密钥对（WebCrypto 需要 https 或 localhost）；请改用 https 地址打开本站，或改用密码登录 / 手动粘贴私钥')
  const pair = await window.crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify'],
  )
  const pkcs8 = await window.crypto.subtle.exportKey('pkcs8', pair.privateKey)
  const jwk = await window.crypto.subtle.exportKey('jwk', pair.publicKey)
  if (!jwk.n || !jwk.e) throw new Error('公钥导出失败，请重试或改用密码登录')
  const parts = [
    sshField(new TextEncoder().encode('ssh-rsa')),
    sshMpint(b64urlToBytes(jwk.e)),
    sshMpint(b64urlToBytes(jwk.n)),
  ]
  const blob = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let off = 0
  for (const p of parts) { blob.set(p, off); off += p.length }
  const publicKey = `ssh-rsa ${b64(blob)} ${comment}`
  const authCommand = `mkdir -p ~/.ssh && echo '${publicKey}' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys`
  return { privateKeyPem: pem('PRIVATE KEY', pkcs8), publicKey, authCommand }
}
