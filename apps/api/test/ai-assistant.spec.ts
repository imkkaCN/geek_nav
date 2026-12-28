/**
 * 内置 AI 助手安全测试：本地 mock OpenAI 兼容服务返回 tool_calls（不用真实 Key/模型）。
 * 覆盖：Key 加密+掩码不回传、MASTER_KEY 未配置拒绝、他人配置/动作隔离、
 * 越权工具（服务器/Docker）不存在被拒、确认前不落库、确认后快照+写入+幂等、
 * 读工具直达、模型报错人话化、迁移幂等。
 */
import { createServer, Server } from 'http';
import { randomBytes } from 'crypto';
import { AssistantService } from '../src/assistant/assistant.service';
import { ContentService } from '../src/content/content.service';
import { NavService } from '../src/nav/nav.service';
import { SnapshotsService } from '../src/snapshots/snapshots.service';
import { AiAssistant1738100000000 } from '../src/database/migrations/1738100000000-AiAssistant';
import { resourceForPath } from '../src/common/api-scopes';
import {
  AiModelConfig, AiPendingAction, ApiSnapshot, Folder, FolderItem, IdempotencyRecord,
  NavGroup, NavItem, Note, NoteCategory, Prompt, Skill, Todo,
} from '../src/entities';
import { fakeCfg, fakeRepo } from './fake-repo';

const KEY = randomBytes(32).toString('base64');
const me: any = { id: 1, role: 'user' };
const other: any = { id: 2, role: 'user' };

function harness(env: Record<string, string> = { MASTER_KEY: KEY }) {
  const repos = new Map<any, any>();
  const get = (e: any) => {
    if (!repos.has(e)) repos.set(e, fakeRepo([]) as any);
    return repos.get(e);
  };
  const ds: any = {
    getRepository: get,
    transaction: async (fn: any) => fn({ getRepository: get }),
  };
  const content = new ContentService(
    get(Prompt), get(Skill), get(Note), get(Todo), fakeRepo([]) as any, get(NoteCategory), fakeRepo([]) as any, ds);
  const nav = new NavService(get(NavGroup), get(NavItem), get(Folder), get(FolderItem), fakeRepo([]) as any, ds);
  const snapshots = new SnapshotsService(ds);
  const svc = new AssistantService(
    get(AiModelConfig), get(AiPendingAction), content, nav, snapshots, fakeCfg(env));
  return { svc, get, content, nav, snapshots };
}

/** mock OpenAI 兼容服务：按脚本逐次回响应，记录请求 */
function mockModel(script: Array<{ status?: number; body: any }>) {
  const requests: any[] = [];
  let i = 0;
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      requests.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(raw || '{}') });
      const step = script[Math.min(i++, script.length - 1)];
      res.writeHead(step.status ?? 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(step.body));
    });
  });
  return new Promise<{ baseUrl: string; requests: any[]; close: () => Promise<void> }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as any).port;
      resolve({
        baseUrl: `http://127.0.0.1:${port}/v1`, requests,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

const toolReply = (name: string, args: any) => ({
  body: {
    choices: [{
      message: {
        role: 'assistant', content: null,
        tool_calls: [{ id: 'call_1', type: 'function', function: { name, arguments: JSON.stringify(args) } }],
      },
    }],
  },
});
const textReply = (content: string) => ({ body: { choices: [{ message: { role: 'assistant', content } }] } });

async function saveMockConfig(svc: AssistantService, baseUrl: string, user = me) {
  return svc.saveConfig(user, {
    provider: 'custom', baseUrl, model: 'mock-model', apiKey: 'sk-test-secret-abcd',
  } as any);
}

describe('AI 助手模型配置', () => {
  it('保存后只回掩码，库里是密文，响应不含明文/密文', async () => {
    const { svc, get } = harness();
    const view: any = await saveMockConfig(svc, 'https://example.com/v1');
    expect(view.configured).toBe(true);
    expect(view.keyMask).toBe('sk-…abcd');
    expect(JSON.stringify(view)).not.toContain('sk-test-secret');
    const row = get(AiModelConfig).rows[0];
    expect(row.apiKeyEnc).toMatch(/^v1:/);
    expect(row.apiKeyEnc).not.toContain('sk-test-secret');
    const again: any = await svc.getConfig(me);
    expect(JSON.stringify(again)).not.toContain('sk-test-secret');
    expect(JSON.stringify(again)).not.toContain(row.apiKeyEnc);
  });

  it('MASTER_KEY 未配置：明确 503，不落库', async () => {
    const { svc, get } = harness({});
    await expect(saveMockConfig(svc, 'https://example.com/v1'))
      .rejects.toMatchObject({ status: 503, response: { code: 'MASTER_KEY_NOT_CONFIGURED' } });
    expect(get(AiModelConfig).rows.length).toBe(0);
  });

  it('他人配置隔离：看不到、删不掉别人的', async () => {
    const { svc } = harness();
    await saveMockConfig(svc, 'https://example.com/v1');
    expect((await svc.getConfig(other) as any).configured).toBe(false);
    await svc.deleteConfig(other);
    expect((await svc.getConfig(me) as any).configured).toBe(true);
    await svc.deleteConfig(me);
    expect((await svc.getConfig(me) as any).configured).toBe(false);
  });

  it('改配置不传 Key 沿用旧 Key；预设齐全', async () => {
    const { svc } = harness();
    await saveMockConfig(svc, 'https://example.com/v1');
    const view: any = await svc.saveConfig(me, {
      provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat',
    } as any);
    expect(view.keyMask).toBe('sk-…abcd');
    expect(view.presets.map((p: any) => p.id))
      .toEqual(['doubao', 'deepseek', 'siliconflow', 'gemini', 'openrouter', 'custom']);
  });

  it('API token 路径不在五类 scope 内（守卫自动拒绝助手接口）', () => {
    expect(resourceForPath('/ai-assistant/chat')).toBeNull();
    expect(resourceForPath('/ai-assistant/config')).toBeNull();
  });
});

describe('AI 助手对话全流程（mock 模型）', () => {
  it('批量导入：对话生成确认卡→确认前不落库→确认后写入+快照→读回；重复确认幂等', async () => {
    const mock = await mockModel([
      toolReply('import_resources', {
        resource: 'todos',
        entries: [
          { title: '买牛奶', priority: 'high' },
          { title: '交电费' },
        ],
      }),
      toolReply('search_resources', { resource: 'todos', query: '牛奶' }),
      textReply('找到了 1 条相关待办。'),
    ]);
    try {
      const { svc, get } = harness();
      await saveMockConfig(svc, mock.baseUrl);
      const chat: any = await svc.chat(me, { messages: [{ role: 'user', content: '帮我记两个待办' }] } as any);
      expect(chat.pendingAction).toBeTruthy();
      expect(chat.pendingAction.summary).toContain('批量导入待办 2 条');
      // 确认前不落库、无快照
      expect(get(Todo).rows.length).toBe(0);
      expect(get(ApiSnapshot).rows.length).toBe(0);
      // 他人不能确认我的动作
      await expect(svc.confirmAction(other, chat.pendingAction.id)).rejects.toThrow('不存在');
      expect(get(Todo).rows.length).toBe(0);

      const done: any = await svc.confirmAction(me, chat.pendingAction.id);
      expect(done.ok).toBe(true);
      expect(get(Todo).rows.map((r: any) => r.title).sort()).toEqual(['买牛奶', '交电费'].sort());
      expect(get(Todo).rows.every((r: any) => r.visibility === 'private' && r.ownerId === 1)).toBe(true);
      // 写前快照已生成
      expect(get(ApiSnapshot).rows.length).toBe(1);
      expect(get(ApiSnapshot).rows[0].resource).toBe('todos');
      // 重复确认幂等：不重复创建、不再快照
      const again: any = await svc.confirmAction(me, chat.pendingAction.id);
      expect(again.ok).toBe(true);
      expect(get(Todo).rows.length).toBe(2);
      expect(get(ApiSnapshot).rows.length).toBe(1);

      // 读回：模型调 search 工具，服务端直达后模型总结
      const read: any = await svc.chat(me, { messages: [{ role: 'user', content: '我有哪些牛奶相关待办' }] } as any);
      expect(read.reply).toContain('1 条');
      expect(read.pendingAction).toBeNull();
      // 工具结果确实喂回了模型（第二轮请求带 tool 消息且含待办标题）
      const toolMsg = mock.requests[2].body.messages.find((m: any) => m.role === 'tool');
      expect(toolMsg.content).toContain('买牛奶');
      // 请求带了工具定义且只有五类资源工具
      const toolNames = mock.requests[0].body.tools.map((t: any) => t.function.name);
      expect(toolNames).toEqual([
        'search_resources', 'get_resource', 'import_resources',
        'create_resource', 'update_resource', 'delete_resource',
      ]);
      expect(mock.requests[0].auth).toBe('Bearer sk-test-secret-abcd');
    } finally { await mock.close(); }
  });

  it('书签批量导入确认后落私有分组；取消后不写入', async () => {
    const mock = await mockModel([
      toolReply('import_resources', {
        resource: 'bookmarks',
        entries: [{ title: '示例站', url: 'https://example.com', group: '工具', folderPath: '开发/文档' }],
      }),
    ]);
    try {
      const { svc, get } = harness();
      await saveMockConfig(svc, mock.baseUrl);
      const chat: any = await svc.chat(me, { messages: [{ role: 'user', content: '收藏这个站' }] } as any);
      await svc.cancelAction(me, chat.pendingAction.id);
      await expect(svc.confirmAction(me, chat.pendingAction.id)).rejects.toThrow('已取消');
      expect(get(NavItem).rows.length).toBe(0);
    } finally { await mock.close(); }
  });

  it('越权工具（服务器/Docker）不存在：拒绝执行并回错误给模型', async () => {
    const mock = await mockModel([
      toolReply('list_servers', {}),
      toolReply('docker_restart_container', { id: 'x' }),
      textReply('服务器和 Docker 我碰不到，只能帮你整理五类内容。'),
    ]);
    try {
      const { svc, get } = harness();
      await saveMockConfig(svc, mock.baseUrl);
      const chat: any = await svc.chat(me, { messages: [{ role: 'user', content: '重启我的服务器容器' }] } as any);
      expect(chat.pendingAction).toBeNull();
      expect(chat.reply).toContain('碰不到');
      expect(get(AiPendingAction).rows.length).toBe(0);
      const toolMsgs = mock.requests.flatMap((r) => r.body.messages.filter((m: any) => m.role === 'tool'));
      expect(toolMsgs.length).toBe(3); // 两轮拒绝结果累积在后续请求里（1+2）
      expect(toolMsgs[0].content).toContain('不存在');
    } finally { await mock.close(); }
  });

  it('写操作字段白名单：visibility 被剥离，强制私有', async () => {
    const mock = await mockModel([
      toolReply('create_resource', {
        resource: 'prompts',
        entry: { title: '公开提示词', content: '正文', visibility: 'public', ownerId: 999 },
      }),
    ]);
    try {
      const { svc, get } = harness();
      await saveMockConfig(svc, mock.baseUrl);
      const chat: any = await svc.chat(me, { messages: [{ role: 'user', content: '存个提示词并公开' }] } as any);
      await svc.confirmAction(me, chat.pendingAction.id);
      expect(get(Prompt).rows.length).toBe(1);
      expect(get(Prompt).rows[0].visibility).toBe('private');
      expect(get(Prompt).rows[0].ownerId).toBe(1);
    } finally { await mock.close(); }
  });

  it('模型报错人话化：401 Key 错 / 429 额度 / 不支持工具降级提示', async () => {
    const mock401 = await mockModel([{ status: 401, body: { error: { message: 'invalid api key' } } }]);
    const mock429 = await mockModel([{ status: 429, body: { error: { message: 'rate limit' } } }]);
    const mockNoTools = await mockModel([
      { status: 400, body: { error: { message: 'tools are not supported by this model' } } },
      textReply('pong'),
    ]);
    try {
      const { svc } = harness();
      await expect(svc.testConfig(me, { baseUrl: mock401.baseUrl, model: 'm', apiKey: 'sk-x' } as any))
        .rejects.toThrow(/Key 不对/);
      await expect(svc.testConfig(me, { baseUrl: mock429.baseUrl, model: 'm', apiKey: 'sk-x' } as any))
        .rejects.toThrow(/额度/);
      const degraded: any = await svc.testConfig(me, { baseUrl: mockNoTools.baseUrl, model: 'm', apiKey: 'sk-x' } as any);
      expect(degraded.ok).toBe(true);
      expect(degraded.toolCalling).toBe(false);
      expect(degraded.message).toContain('粘贴导入');
    } finally {
      await mock401.close(); await mock429.close(); await mockNoTools.close();
    }
  });

  it('测试连接成功且支持工具', async () => {
    const mock = await mockModel([textReply('pong')]);
    try {
      const { svc } = harness();
      const r: any = await svc.testConfig(me, { baseUrl: mock.baseUrl, model: 'm', apiKey: 'sk-x' } as any);
      expect(r).toMatchObject({ ok: true, toolCalling: true });
    } finally { await mock.close(); }
  });
});

describe('AI 助手迁移', () => {
  it('up 建两表且幂等（已存在跳过），MySQL 5.7 兼容', async () => {
    const run = async (existing: boolean) => {
      const sql: string[] = [];
      const runner: any = {
        query: async (q: string) => {
          if (q.includes('information_schema')) return [{ c: existing ? 1 : 0 }];
          sql.push(q); return [];
        },
      };
      await new AiAssistant1738100000000().up(runner);
      return sql.join('\n');
    };
    const fresh = await run(false);
    expect(fresh).toContain('CREATE TABLE ai_model_configs');
    expect(fresh).toContain('CREATE TABLE ai_pending_actions');
    expect(fresh).not.toMatch(/JSON_TABLE|OVER\s*\(|WITH\s+RECURSIVE|ROW_NUMBER|CHECK\s*\(/i);
    expect(await run(true)).toBe('');
  });
});

describe('AI 助手直接干活（100 个游戏官网）', () => {
  it('系统提示词要求直接做/禁连环提问/可生成URL标待核实；mock 一次出确认卡含分组文件夹条数', async () => {
    const kinds = ['开放世界', 'MOBA', 'FPS', '二次元', '休闲'];
    const entries = Array.from({ length: 100 }, (_, i) => ({
      title: `游戏${i + 1}`, url: `https://example.com/game-${i + 1}`,
      group: '游戏', folderPath: kinds[i % kinds.length],
      description: i % 10 === 0 ? '官网 待核实' : '官网',
    }));
    const mock = await mockModel([toolReply('import_resources', { resource: 'bookmarks', entries })]);
    try {
      const { svc } = harness();
      await saveMockConfig(svc, mock.baseUrl);
      const r: any = await svc.chat(me, { messages: [{ role: 'user', content: '帮我整理常见的100个游戏的官网，按游戏种类' }] } as any);
      const sys = mock.requests[0].body.messages[0].content as string;
      expect(sys).toContain('禁止');
      expect(sys).toContain('连环提问');
      expect(sys).toContain('待核实');
      expect(sys).toContain('确认卡');
      expect(sys).toContain('group:"游戏"');
      expect(r.pendingAction).toBeTruthy();
      expect(r.pendingAction.summary).toContain('100 条');
      expect(r.pendingAction.summary).toContain('分组「游戏」');
      expect(r.pendingAction.summary).toContain('开放世界');
      expect(r.reply).not.toMatch(/请问|方案A|补.*网址/);
    } finally { await mock.close(); }
  });
});
