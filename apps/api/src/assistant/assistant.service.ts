import { BadRequestException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { AiModelConfig, AiPendingAction, User } from '../entities';
import { decryptSecret, encryptSecret, MasterKeyError, sha256Hex } from '../common/crypto';
import { apiError } from '../common/errors';
import { ContentService, ContentKind } from '../content/content.service';
import { NavService } from '../nav/nav.service';
import { SnapshotsService, SnapshotResource } from '../snapshots/snapshots.service';
import * as D from './dto';

/**
 * 内置 AI 助手：用户自填 OpenAI 兼容模型 Key，服务端 tool calling 读写五类资源
 * （bookmarks/prompts/skills/todos/notes）。
 * - Key 用 MASTER_KEY 加密落库，接口只回掩码；MASTER_KEY 未配置明确 503，不明文落库。
 * - 读工具直接执行；写工具不直接执行，落 ai_pending_actions 返回确认卡，
 *   用户确认后走现有 service（强制私有）+ 写前快照 + 幂等执行。
 * - 工具集只有五类资源：服务器/Docker/终端/管理员/令牌/快照恢复无工具，
 *   模型编造的工具名一律拒绝并回错误给模型。
 * - 非流式：一次对话可能多轮工具调用，流式收益小；前端用加载状态等待。
 */

export interface AiPreset { id: string; label: string; baseUrl: string; model: string; hint: string }
/** 预设只预填公开已知的接口地址；模型名拿不准留空让用户按官网填，不编额度数字。 */
export const AI_PRESETS: AiPreset[] = [
  { id: 'doubao', label: '豆包（火山方舟）', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: '', hint: '模型填方舟控制台的推理接入点 ID 或模型名，以官网为准' },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', hint: '在 DeepSeek 开放平台创建 Key' },
  { id: 'siliconflow', label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: '', hint: '模型名以硅基流动官网模型列表为准' },
  { id: 'gemini', label: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: '', hint: '模型名以 Google AI Studio 为准' },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: '', hint: '模型名以 OpenRouter 官网为准' },
  { id: 'custom', label: '自定义', baseUrl: '', model: '', hint: '任何 OpenAI 兼容接口（需支持 tool calling）' },
];

const RESOURCES = ['bookmarks', 'prompts', 'skills', 'todos', 'notes'] as const;
type Resource = (typeof RESOURCES)[number];
const RESOURCE_LABEL: Record<Resource, string> = {
  bookmarks: '书签', prompts: '提示词', skills: 'Skill', todos: '待办', notes: '知识库',
};
const KIND: Record<Exclude<Resource, 'bookmarks'>, ContentKind> = {
  prompts: 'prompt', skills: 'skill', todos: 'todo', notes: 'note',
};

/** 各资源允许写入的字段白名单（visibility 不在内：助手写入一律私有） */
const WRITE_FIELDS: Record<Resource, string[]> = {
  bookmarks: ['title', 'url', 'lanUrl', 'description', 'iconUrl', 'group', 'folderPath'],
  prompts: ['title', 'content', 'category', 'tags'],
  skills: ['name', 'title', 'content', 'description', 'sourceUrl', 'version', 'tags'],
  todos: ['title', 'description', 'done', 'dueAt', 'priority'],
  notes: ['title', 'content', 'tags', 'categoryPath', 'pinned', 'sourcePath'],
};
const REQUIRED: Record<Resource, string[]> = {
  bookmarks: ['title', 'url'],
  prompts: ['title', 'content'],
  skills: ['title', 'content'],
  todos: ['title'],
  notes: ['title', 'content'],
};

const READ_TOOLS = ['search_resources', 'get_resource'];
const WRITE_TOOLS = ['import_resources', 'create_resource', 'update_resource', 'delete_resource'];

const entrySchema = {
  type: 'object',
  description: '条目字段。bookmarks: title/url/group(第一层大分类分组名,如游戏)/folderPath(分组内文件夹路径,如开放世界)/description(不确定的官网在末尾标待核实)；prompts: title/content/category/tags；skills: name/title/content/description/tags；todos: title/description/dueAt(ISO时间)/priority(low|normal|high)/done；notes: title/content(Markdown)/tags/categoryPath(分类路径)。写入一律私有。',
  additionalProperties: true,
};
const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'search_resources',
      description: '搜索/列出五类资源（bookmarks 书签、prompts 提示词、skills、todos 待办、notes 知识库）。query 为空则列出全部（截断）。改/删前先搜到 id。',
      parameters: {
        type: 'object',
        properties: {
          resource: { type: 'string', enum: [...RESOURCES] },
          query: { type: 'string', description: '关键词，可空' },
        },
        required: ['resource'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_resource',
      description: '按 id 看一条资源的完整内容。',
      parameters: {
        type: 'object',
        properties: {
          resource: { type: 'string', enum: [...RESOURCES] },
          id: { type: 'integer' },
        },
        required: ['resource', 'id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'import_resources',
      description: '批量导入（去重更新，强制私有）。用户确认后才真正写入。',
      parameters: {
        type: 'object',
        properties: {
          resource: { type: 'string', enum: [...RESOURCES] },
          entries: { type: 'array', items: entrySchema, maxItems: 200 },
        },
        required: ['resource', 'entries'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_resource',
      description: '新建一条。用户确认后才真正写入。',
      parameters: {
        type: 'object',
        properties: {
          resource: { type: 'string', enum: [...RESOURCES] },
          entry: entrySchema,
        },
        required: ['resource', 'entry'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_resource',
      description: '按 id 修改一条（只传要改的字段）。用户确认后才真正写入。',
      parameters: {
        type: 'object',
        properties: {
          resource: { type: 'string', enum: [...RESOURCES] },
          id: { type: 'integer' },
          entry: entrySchema,
        },
        required: ['resource', 'id', 'entry'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_resource',
      description: '按 id 删除一条。用户确认后才真正删除。',
      parameters: {
        type: 'object',
        properties: {
          resource: { type: 'string', enum: [...RESOURCES] },
          id: { type: 'integer' },
        },
        required: ['resource', 'id'],
      },
    },
  },
];

interface ToolCall { name: string; args: Record<string, any> }
interface ModelConfig { provider: string; baseUrl: string; model: string; apiKey: string }

const MAX_ROUNDS = 6;
const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AssistantService {
  constructor(
    @InjectRepository(AiModelConfig) private configs: Repository<AiModelConfig>,
    @InjectRepository(AiPendingAction) private pending: Repository<AiPendingAction>,
    private content: ContentService,
    private nav: NavService,
    private snapshots: SnapshotsService,
    private cfg: ConfigService,
  ) {}

  /* ================= 模型配置 ================= */

  private mask(last4: string) { return `sk-…${last4}`; }

  private async ownConfig(user: User) {
    return this.configs.findOne({ where: { ownerId: user.id } });
  }
  /** 带密文读取（select:false 需显式 select；内存仓储单测直接回行） */
  private async ownConfigWithKey(user: User): Promise<AiModelConfig | null> {
    const rows = await this.configs.find({
      where: { ownerId: user.id },
      select: ['id', 'ownerId', 'provider', 'baseUrl', 'model', 'apiKeyEnc', 'keyLast4', 'createdAt', 'updatedAt'] as never,
    });
    return rows[0] ?? null;
  }

  async getConfig(user: User) {
    const row = await this.ownConfig(user);
    if (!row) return { configured: false, presets: AI_PRESETS };
    return {
      configured: true, provider: row.provider, baseUrl: row.baseUrl, model: row.model,
      keyMask: this.mask(row.keyLast4), presets: AI_PRESETS,
    };
  }

  private cleanBaseUrl(raw: string): string {
    let u: URL;
    try { u = new URL(raw.trim()); } catch { throw new BadRequestException('接口地址格式不正确'); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:')
      throw new BadRequestException('接口地址只支持 http/https');
    if (u.username || u.password) throw new BadRequestException('接口地址不要带账号密码，Key 填在 Key 框里');
    // 云元数据地址永不放行（防服务端请求被带去打元数据服务）；自建模型在局域网/localhost 仍可用
    const host = u.hostname.toLowerCase();
    if (host === '169.254.169.254' || host === 'metadata.google.internal' || host === 'metadata')
      throw new BadRequestException('接口地址不合法');
    return u.toString().replace(/\/+$/, '');
  }

  async saveConfig(user: User, dto: D.SaveAiConfigDto) {
    const baseUrl = this.cleanBaseUrl(dto.baseUrl);
    const existing = await this.ownConfigWithKey(user);
    const apiKey = dto.apiKey?.trim();
    if (!existing && !apiKey) throw new BadRequestException('请填写模型 Key');
    let apiKeyEnc = existing?.apiKeyEnc;
    let keyLast4 = existing?.keyLast4;
    if (apiKey) {
      try {
        apiKeyEnc = encryptSecret(apiKey, this.cfg.get<string>('MASTER_KEY'));
      } catch (e) {
        if (e instanceof MasterKeyError)
          throw apiError(HttpStatus.SERVICE_UNAVAILABLE, 'MASTER_KEY_NOT_CONFIGURED',
            '服务器未配置 MASTER_KEY，无法加密保存 Key（不会明文落库）。请管理员先配置 MASTER_KEY 再保存。');
        throw e;
      }
      keyLast4 = apiKey.slice(-4);
    }
    const row = existing ?? this.configs.create({ ownerId: user.id });
    Object.assign(row, {
      provider: dto.provider, baseUrl, model: dto.model.trim(), apiKeyEnc, keyLast4,
    });
    await this.configs.save(row);
    return this.getConfig(user);
  }

  async deleteConfig(user: User) {
    const row = await this.ownConfig(user);
    if (row) await this.configs.remove(row);
    return { ok: true, configured: false };
  }

  /** 解密出可用配置；没配/解密失败给人话错误 */
  private async resolveConfig(user: User, override?: D.TestAiConfigDto): Promise<ModelConfig> {
    const saved = await this.ownConfigWithKey(user);
    const provider = override?.provider ?? saved?.provider ?? 'custom';
    const baseUrlRaw = override?.baseUrl?.trim() || saved?.baseUrl;
    const model = override?.model?.trim() || saved?.model;
    if (!baseUrlRaw || !model)
      throw apiError(HttpStatus.BAD_REQUEST, 'AI_NOT_CONFIGURED', '还没配置模型：先选服务商、填接口地址和模型名。');
    let apiKey = override?.apiKey?.trim() || '';
    if (!apiKey) {
      if (!saved) throw apiError(HttpStatus.BAD_REQUEST, 'AI_NOT_CONFIGURED', '还没填模型 Key，先填好再用。');
      try {
        apiKey = decryptSecret(saved.apiKeyEnc, this.cfg.get<string>('MASTER_KEY'));
      } catch {
        throw apiError(HttpStatus.SERVICE_UNAVAILABLE, 'AI_KEY_DECRYPT_FAILED',
          '已存的 Key 无法解密（MASTER_KEY 可能已更换），请重新填写 Key。');
      }
    }
    return { provider, baseUrl: this.cleanBaseUrl(baseUrlRaw), model, apiKey };
  }

  async testConfig(user: User, dto: D.TestAiConfigDto) {
    const conf = await this.resolveConfig(user, dto);
    // 先带工具测：能过说明支持 tool calling；工具被拒则降级无工具再测一次
    try {
      await this.callModel(conf, [{ role: 'user', content: 'ping' }], true, 20000);
      return { ok: true, toolCalling: true, message: '连接成功，模型支持工具调用，可以直接对话整理。' };
    } catch (e) {
      if (e instanceof ModelError && e.kind === 'tools') {
        await this.callModel(conf, [{ role: 'user', content: 'ping' }], false, 20000);
        return {
          ok: true, toolCalling: false,
          message: '能连通，但这个模型不支持工具调用，助手只能聊天、不能读写你的内容。建议换支持 tool calling 的模型，或改用粘贴导入。',
        };
      }
      throw e;
    }
  }

  /* ================= 模型调用 ================= */

  private async callModel(conf: ModelConfig, messages: any[], withTools: boolean, timeoutMs = 60000): Promise<any> {
    const url = `${conf.baseUrl}/chat/completions`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${conf.apiKey}` },
        body: JSON.stringify({
          model: conf.model, messages, stream: false,
          ...(withTools ? { tools: TOOLS, tool_choice: 'auto' } : {}),
        }),
      });
    } catch (e: any) {
      if (e?.name === 'AbortError')
        throw new ModelError('timeout', '模型响应超时，请稍后再试，或换一个更快的模型。');
      throw new ModelError('network', '连不上模型接口，请检查接口地址和服务器网络。');
    } finally {
      clearTimeout(timer);
    }
    const data: any = await res.json().catch(() => null);
    if (!res.ok) throw this.humanizeModelError(res.status, data);
    const msg = data?.choices?.[0]?.message;
    if (!msg) throw new ModelError('bad_response', '模型返回格式异常（不是 OpenAI 兼容格式），请检查接口地址/模型名。');
    return msg;
  }

  private humanizeModelError(status: number, data: any): ModelError {
    const raw = String(data?.error?.message ?? data?.message ?? '');
    const toolish = /tool|function.?call/i.test(raw);
    if (status === 401 || status === 403)
      return new ModelError('auth', 'Key 不对或无权限（模型接口返回 ' + status + '），请核对 Key 是否填错、是否已开通该模型。');
    if (status === 402 || status === 429)
      return new ModelError('quota', '额度不足或请求太频繁（模型接口返回 ' + status + '），请到服务商控制台看余额/限流，稍后再试。');
    if (status === 404)
      return new ModelError('not_found', '接口或模型不存在（404），请核对接口地址和模型名，以服务商官网为准。');
    if (toolish)
      return new ModelError('tools', '这个模型不支持工具调用，助手没法读写你的内容。建议换支持 tool calling 的模型，或改用粘贴导入。');
    if (status >= 500)
      return new ModelError('upstream', `模型服务暂时不可用（${status}），稍后再试。`);
    return new ModelError('bad_request', `模型接口拒绝了请求（${status}）${raw ? '：' + raw.slice(0, 200) : ''}`);
  }

  /* ================= 对话 ================= */

  private systemPrompt(): string {
    const today = new Date().toISOString().slice(0, 10);
    return [
      '你是 GeekNav 内置 AI 助手，帮用户整理他的五类个人内容：书签(bookmarks)、提示词(prompts)、Skill(skills)、待办(todos)、知识库(notes)。你是个干活的，不是顾问：默认直接做，出确认卡让用户勾选，不要先访谈。',
      `今天是 ${today}。用中文，回复简短：先说做了什么、确认卡里有什么，不写长篇解释、免责声明和方案对比。`,
      '【直接做】信息不全就用合理默认自己定：如「常见的100个游戏官网，按游戏种类」= 主流手游+PC+主机混合，自己定分类（开放世界/MOBA/FPS/二次元/休闲等），直接生成名单写入确认卡。最多问 1 个问题，且问的同时先把能做的那批做出来，不阻塞。',
      '【禁止】连环提问；给 A/B/C 方案让用户选；让用户补 URL、补名单、补分类；因为怕不准确就拒绝生成。用户给了指令就执行，细节你拍板，汇报时一句话说明你的默认选择即可。',
      '【可以生成 URL】知名站点/游戏/工具的官网地址可以用你的知识直接写（如原神、英雄联盟这类）。拿不准的条目在 description 末尾标「待核实」照样放进确认卡，用户勾选时自己决定，不要因为不确定就整批不做。日期同理：没提到的截止时间留空即可，不要编具体日期卡住流程。',
      '【安全阀已就位，放手做】所有写入都先进确认卡，用户确认后才落库，落库前系统自动存写前快照可恢复。所以你不需要为「写错了怎么办」保守——大胆生成、整批提交，用户在确认卡上筛。',
      '【大批量分批】一次 import_resources 最多 200 条。100 条左右一次工具调用全给；更多就分 2-3 次 import_resources 调用（同一轮多调用会汇总成一张确认卡），不要一条条 create。',
      '【书签分类两层】group = 第一层大分类分组名（如 游戏、开发、生活），folderPath = 分组内文件夹路径（如 开放世界、文档/教程）。不要把第一层塞进 folderPath（group:"游戏", folderPath:"开放世界" 才对）。',
      '只能通过工具读写这五类内容。服务器、Docker、终端、监控、管理员、令牌、快照恢复你都碰不到，用户问到就直说做不了。',
      '读（search_resources/get_resource）直接用；改/删前先搜到 id，不要编 id。整理已有内容前先搜去重；生成新名单（如 100 个游戏官网）不用先搜，直接导入，服务端同组同 URL 自动跳过。',
      '写（import/create/update/delete）不会立即生效：系统会生成确认卡。所以提出写操作后不要说「已完成」，一句话说明确认卡里准备了什么（几条、放哪个分组/文件夹）。',
      '写入一律私有，不要尝试设为公共。',
    ].join('\n');
  }

  async chat(user: User, dto: D.AiChatDto) {
    const conf = await this.resolveConfig(user);
    const messages: any[] = [
      { role: 'system', content: this.systemPrompt() },
      ...dto.messages.map((m) => ({ role: m.role, content: m.content })),
    ];
    for (let round = 0; round < MAX_ROUNDS; round++) {
      let msg: any;
      try {
        msg = await this.callModel(conf, messages, true);
      } catch (e) {
        if (e instanceof ModelError)
          throw apiError(e.kind === 'auth' || e.kind === 'quota' ? HttpStatus.BAD_REQUEST : HttpStatus.BAD_GATEWAY,
            'AI_MODEL_ERROR', e.message);
        throw e;
      }
      const calls = this.parseToolCalls(msg);
      if (!calls.length)
        return { reply: String(msg.content ?? '').trim() || '（模型没有返回内容）', pendingAction: null };

      const writes: ToolCall[] = [];
      const toolResults: any[] = [];
      for (const call of calls) {
        if (READ_TOOLS.includes(call.name)) {
          toolResults.push({ call, result: await this.execRead(user, call) });
        } else if (WRITE_TOOLS.includes(call.name)) {
          writes.push(this.sanitizeWrite(call)); // 校验不过直接 400 人话报错，不落待确认
        } else {
          // 模型编造/越权工具（服务器、Docker 等）：拒绝并回错误给模型，绝不执行
          toolResults.push({
            call,
            result: { error: `工具 ${call.name} 不存在。助手只能读写书签/提示词/Skill/待办/知识库五类内容，服务器/Docker/终端/管理员/令牌/快照恢复都做不了。` },
          });
        }
      }
      if (writes.length) {
        const action = await this.createPending(user, writes);
        const lead = String(msg.content ?? '').trim();
        return {
          reply: lead || `我准备好了下面的操作，确认后才会写入：`,
          pendingAction: action,
        };
      }
      // 纯读/拒绝：把结果喂回模型继续
      messages.push({ role: 'assistant', content: msg.content ?? null, tool_calls: msg.tool_calls });
      for (const { call, result } of toolResults)
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result).slice(0, 12000) });
    }
    return { reply: '查了几轮还没整理出结果，请把需求说具体一点再试。', pendingAction: null };
  }

  private parseToolCalls(msg: any): Array<ToolCall & { id: string }> {
    const raw = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];
    return raw.map((tc: any, i: number) => {
      let args: Record<string, any> = {};
      try { args = JSON.parse(tc?.function?.arguments ?? '{}'); } catch { args = {}; }
      return { id: String(tc?.id ?? `call_${i}`), name: String(tc?.function?.name ?? ''), args };
    }).filter((c: ToolCall & { id: string }) => c.name);
  }

  /* ================= 读工具 ================= */

  private assertResource(v: any): Resource {
    if (!RESOURCES.includes(v))
      throw new BadRequestException(`资源类型不合法：${String(v)}（只支持 ${RESOURCES.join('/')}）`);
    return v;
  }

  private trimRow(row: any) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(row ?? {})) {
      if (k === 'owner' || k === 'ownerId') continue;
      out[k] = typeof v === 'string' && v.length > 2000 ? v.slice(0, 2000) + '…' : v;
    }
    return out;
  }

  private async execRead(user: User, call: ToolCall): Promise<any> {
    try {
      const resource = this.assertResource(call.args.resource);
      if (call.name === 'search_resources') {
        const q = typeof call.args.query === 'string' ? call.args.query : undefined;
        let rows: any[];
        if (resource === 'bookmarks') rows = (await this.nav.searchItems(user, q)).items;
        else if (resource === 'notes') rows = await this.content.listNotes(user, { q });
        else rows = await this.content.list(KIND[resource], user, q);
        return { resource, total: rows.length, items: rows.slice(0, 50).map((r) => this.trimRow(r)) };
      }
      const id = Number(call.args.id);
      if (!Number.isInteger(id) || id <= 0) return { error: 'id 不合法' };
      const row = resource === 'bookmarks'
        ? await this.nav.getItemDetail(user, id)
        : await this.content.get(KIND[resource], user, id);
      return { resource, item: this.trimRow(row) };
    } catch (e: any) {
      return { error: e?.message ?? '读取失败' };
    }
  }

  /* ================= 写工具：清洗 + 待确认 ================= */

  private cleanEntry(resource: Resource, raw: any, partial: boolean): Record<string, any> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new BadRequestException('条目格式不正确');
    const out: Record<string, any> = {};
    for (const f of WRITE_FIELDS[resource]) {
      if (raw[f] === undefined) continue;
      const v = raw[f];
      if (f === 'done' || f === 'pinned') out[f] = !!v;
      else if (typeof v === 'string') out[f] = v.slice(0, f === 'content' ? 100000 : 2048);
      else if (v === null) out[f] = null;
    }
    if (!partial) {
      for (const f of REQUIRED[resource])
        if (!String(out[f] ?? '').trim())
          throw new BadRequestException(`${RESOURCE_LABEL[resource]}缺少必填字段 ${f}，请让助手补全再试`);
    }
    if (resource === 'bookmarks' && out.url && !/^https?:\/\//i.test(out.url) && !/^ftp:\/\//i.test(out.url))
      throw new BadRequestException('书签网址必须是 http/https 链接');
    return out;
  }

  private sanitizeWrite(call: ToolCall): ToolCall {
    const resource = this.assertResource(call.args.resource);
    if (call.name === 'import_resources') {
      const entries = Array.isArray(call.args.entries) ? call.args.entries : [];
      if (!entries.length) throw new BadRequestException('批量导入没有条目');
      if (entries.length > 200) throw new BadRequestException('一次最多导入 200 条，请分批');
      return { name: call.name, args: { resource, entries: entries.map((e: any) => this.cleanEntry(resource, e, false)) } };
    }
    if (call.name === 'create_resource')
      return { name: call.name, args: { resource, entry: this.cleanEntry(resource, call.args.entry, false) } };
    const id = Number(call.args.id);
    if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('要修改/删除的 id 不合法，先搜索确认');
    if (call.name === 'update_resource') {
      const entry = this.cleanEntry(resource, call.args.entry, true);
      if (!Object.keys(entry).length) throw new BadRequestException('没有要修改的字段');
      return { name: call.name, args: { resource, id, entry } };
    }
    return { name: call.name, args: { resource, id } };
  }

  private summarize(calls: ToolCall[]): { summary: string; items: Array<{ tool: string; text: string }> } {
    const items = calls.map((c) => {
      const r = RESOURCE_LABEL[c.args.resource as Resource];
      if (c.name === 'import_resources') {
        const titles = c.args.entries.slice(0, 3).map((e: any) => e.title).join('、');
        let where = '';
        if (c.args.resource === 'bookmarks') {
          const groups = [...new Set(c.args.entries.map((e: any) => e.group).filter(Boolean))];
          const folders = [...new Set(c.args.entries.map((e: any) => e.folderPath).filter(Boolean))];
          if (groups.length) where += `，分组「${groups.slice(0, 3).join('、')}」`;
          if (folders.length) where += `，文件夹 ${folders.slice(0, 6).join('、')}${folders.length > 6 ? ` 等 ${folders.length} 个` : ''}`;
          const unsure = c.args.entries.filter((e: any) => String(e.description ?? '').includes('待核实')).length;
          if (unsure) where += `，含待核实 ${unsure} 条`;
        }
        return { tool: c.name, text: `批量导入${r} ${c.args.entries.length} 条${where}${titles ? `（${titles}${c.args.entries.length > 3 ? ' 等' : ''}）` : ''}` };
      }
      if (c.name === 'create_resource') return { tool: c.name, text: `新建${r}「${c.args.entry.title ?? ''}」` };
      if (c.name === 'update_resource') return { tool: c.name, text: `修改${r} #${c.args.id}（${Object.keys(c.args.entry).join('、')}）` };
      return { tool: c.name, text: `删除${r} #${c.args.id}` };
    });
    const total = calls.reduce((n, c) => n + (c.name === 'import_resources' ? c.args.entries.length : 1), 0);
    return { summary: items.map((i) => i.text).join('；').slice(0, 255), items: [...items, ...(total > 1 ? [] : [])] };
  }

  /** 助手生成 URL 可达性抽查：最多 15 条 HEAD，超时/失败只标注疑似失效，不阻塞确认卡 */
  private async checkUrls(writes: ToolCall[]): Promise<string | null> {
    const urls: string[] = [];
    for (const c of writes) {
      if (c.args.resource !== 'bookmarks') continue;
      const entries = c.name === 'import_resources' ? c.args.entries : c.args.entry ? [c.args.entry] : [];
      for (const e of entries) if (e.url) urls.push(String(e.url));
    }
    const sample = [...new Set(urls)].filter((u) => {
      try {
        const h = new URL(u).hostname.toLowerCase();
        return !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|example\.|.*\.example$)/.test(h);
      } catch { return false; }
    }).slice(0, 15);
    if (!sample.length) return null;
    const bad = await Promise.all(sample.map(async (u) => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 2500);
        const r = await fetch(u, { method: 'HEAD', redirect: 'manual', signal: ctrl.signal });
        clearTimeout(t);
        return r.status >= 400 && r.status !== 405 && r.status !== 403 ? u : null;
      } catch { return u; }
    }));
    const n = bad.filter(Boolean).length;
    return n ? `抽查 ${sample.length} 个网址，${n} 个疑似失效（确认前可留意）` : null;
  }

  private async createPending(user: User, writes: ToolCall[]) {
    const { summary, items } = this.summarize(writes);
    const urlNote = await this.checkUrls(writes).catch(() => null);
    if (urlNote) items.push({ tool: 'url_check', text: urlNote });
    const row = await this.pending.save(this.pending.create({
      id: randomUUID(), ownerId: user.id, status: 'pending', summary,
      payload: JSON.stringify(writes),
    }));
    return { id: row.id, summary, items };
  }

  private async ownPending(user: User, id: string) {
    const row = await this.pending.findOne({ where: { id } });
    if (!row || row.ownerId !== user.id) throw new NotFoundException('待确认动作不存在');
    return row;
  }

  async cancelAction(user: User, id: string) {
    const row = await this.ownPending(user, id);
    if (row.status === 'pending') { row.status = 'cancelled'; await this.pending.save(row); }
    return { ok: true, status: row.status };
  }

  /** 确认执行：写前快照（按资源各一份）+ 幂等（同动作重复确认只执行一次）+ 现有 service 强制私有 */
  async confirmAction(user: User, id: string) {
    const row = await this.ownPending(user, id);
    if (row.status === 'cancelled') throw new BadRequestException('这个动作已取消，请重新对话生成');
    if (row.status === 'pending' && Date.now() - new Date(row.createdAt).getTime() > PENDING_TTL_MS)
      throw new BadRequestException('确认已过期（超过 24 小时），请重新对话生成');
    const calls: ToolCall[] = JSON.parse(row.payload);
    const result = await this.snapshots.runIdempotent(user, `ai-assistant:${id}`, '/ai-assistant/confirm', async () => {
      const resources = [...new Set(calls.map((c) => c.args.resource as Resource))];
      for (const r of resources)
        await this.snapshots.capture(user, r as SnapshotResource, `AI 助手写入前快照（${RESOURCE_LABEL[r]}）`, 'AI 助手');
      const done: string[] = [];
      for (const call of calls) done.push(await this.execWrite(user, call));
      return { ok: true, summary: row.summary, results: done };
    });
    if (row.status !== 'done') { row.status = 'done'; await this.pending.save(row); }
    return result;
  }

  private async execWrite(user: User, call: ToolCall): Promise<string> {
    const resource = call.args.resource as Resource;
    const label = RESOURCE_LABEL[resource];
    // viaToken=true 复用「AI 写入强制私有、不能碰公共内容」的既有收紧
    if (call.name === 'import_resources') {
      const entries = call.args.entries;
      if (resource === 'bookmarks') {
        const r: any = await this.nav.importBookmarks(user, entries);
        return `书签导入完成：新增 ${r.created}、跳过 ${r.skipped}、失败 ${r.failed}`;
      }
      if (resource === 'notes') {
        const withPath = entries.map((e: any) => ({
          ...e, sourcePath: e.sourcePath || `ai-assistant/${sha256Hex(String(e.title)).slice(0, 16)}`,
        }));
        const r: any = await this.content.importNotes(user, withPath);
        return `知识库导入完成：新增 ${r.created}、更新 ${r.updated}`;
      }
      const r: any = await this.content.importContent(KIND[resource] as 'prompt' | 'skill' | 'todo', user, entries);
      return `${label}导入完成：新增 ${r.created}、更新 ${r.updated}`;
    }
    if (call.name === 'create_resource') {
      const e = call.args.entry;
      if (resource === 'bookmarks') {
        const r: any = await this.nav.importBookmarks(user, [e]);
        return r.created ? `已新建书签「${e.title}」` : `书签「${e.title}」已存在，跳过`;
      }
      if (resource === 'notes' && e.categoryPath && !e.sourcePath) {
        await this.content.importNotes(user, [{ ...e, sourcePath: `ai-assistant/${sha256Hex(String(e.title)).slice(0, 16)}` }]);
        return `已新建知识库条目「${e.title}」`;
      }
      const { categoryPath: _cp, ...rest } = e;
      await this.content.create(KIND[resource], user, rest, true);
      return `已新建${label}「${e.title}」`;
    }
    if (call.name === 'update_resource') {
      const { group: _g, folderPath: _f, categoryPath: _c, ...entry } = call.args.entry;
      if (resource === 'bookmarks') await this.nav.updateItem(user, call.args.id, entry, true);
      else await this.content.update(KIND[resource], user, call.args.id, entry, true);
      return `已修改${label} #${call.args.id}`;
    }
    if (resource === 'bookmarks') await this.nav.deleteItem(user, call.args.id, true);
    else await this.content.remove(KIND[resource], user, call.args.id, true);
    return `已删除${label} #${call.args.id}`;
  }
}

class ModelError extends Error {
  constructor(public kind: string, message: string) { super(message); }
}
