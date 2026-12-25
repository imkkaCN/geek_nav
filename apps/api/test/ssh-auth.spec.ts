import { Server } from 'ssh2';
import { sshExec } from '../src/ops/ssh';
import { encryptSecret } from '../src/common/crypto';

/** 模拟 sshd（password / keyboard-interactive 两种）+ 特殊字符密码回归。 */
const PASS = 'p@ss w0rd!$#%^&*()_+-=[]{}|;:,.<>?/~`\'"\\';
import { randomBytes } from 'crypto';
const KEY = randomBytes(32).toString('base64');
const cfg: any = { get: (k: string, d?: string) => (k === 'MASTER_KEY' ? KEY : d) };

async function withSshd(mode: 'password' | 'keyboard', fn: (port: number) => Promise<void>) {
  const { utils } = require('ssh2');
  const hostKey: string = await new Promise((res, rej) =>
    utils.generateKeyPair('ed25519', (e: any, k: any) => (e ? rej(e) : res(k.private))));
  const srv = new Server({ hostKeys: [hostKey] }, (c: any) => {
    c.on('authentication', (ctx: any) => {
      if (mode === 'password' && ctx.method === 'password')
        return ctx.password === PASS && ctx.username === 'root' ? ctx.accept() : ctx.reject(['password']);
      if (mode === 'keyboard' && ctx.method === 'keyboard-interactive')
        return ctx.prompt([{ prompt: 'Password: ', echo: false }], (a: string[]) =>
          a[0] === PASS ? ctx.accept() : ctx.reject());
      return ctx.reject(mode === 'password' ? ['password'] : ['keyboard-interactive']);
    });
    c.on('ready', () => c.on('session', (accept: any) => {
      const s = accept();
      s.on('exec', (a2: any) => { const st = a2(); st.write('geeknav-ok\n'); st.exit(0); st.end(); });
    }));
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  try { await fn((srv.address() as any).port); } finally { srv.close(); }
}

const serverRow = (port: number): any => ({
  host: '127.0.0.1', port, connType: 'ssh', sshUser: 'root', sshPort: 22,
  authType: 'password', secretEncrypted: encryptSecret(PASS, cfg.get('MASTER_KEY')), sshHostKey: null,
});

describe('ssh auth regression', () => {
  it('password 认证 + 特殊字符密码 + 非22端口', async () => {
    await withSshd('password', async (port) => {
      const r = await sshExec(serverRow(port), cfg, 'echo geeknav-ok');
      expect(r.stdout).toContain('geeknav-ok');
    });
  });
  it('keyboard-interactive 认证 + 特殊字符密码', async () => {
    await withSshd('keyboard', async (port) => {
      const r = await sshExec(serverRow(port), cfg, 'echo geeknav-ok');
      expect(r.stdout).toContain('geeknav-ok');
    });
  });
});
