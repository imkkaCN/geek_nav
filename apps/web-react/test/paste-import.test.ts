// 粘贴导入解析器单测：node --test test/paste-import.test.ts（Node ≥22 类型剥离直接跑 TS）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parsePasteImport, annotateDuplicates, pasteDedupKey, PASTE_PROMPT_TEMPLATE, firstLevelAsGroup, hasLegacyFolderPath,
} from '../src/lib/paste-import.ts'

test('JSON 代码块：五类齐全，字段对齐导入接口', () => {
  const r = parsePasteImport('好的，这是整理结果：\n```json\n' + JSON.stringify({
    bookmarks: [{ title: '示例', url: 'https://example.com/', folderPath: '开发/文档', description: '说明' }],
    todos: [{ title: '续费域名', dueAt: '2027-01-15T18:00:00+08:00', priority: 'high' }],
    notes: [{ sourcePath: 'travel-japan', title: '日本清单', content: '## 证件', categoryPath: '生活/旅行', tags: ['旅行', '日本'] }],
    prompts: [{ title: '翻译', content: '翻译：[文本]', category: '翻译', tags: '翻译' }],
    skills: [{ name: 'weekly-report', title: '写周报', content: '## 步骤' }],
  }) + '\n```\n希望对你有帮助')
  assert.equal(r.ok, true)
  assert.equal(r.format, 'json')
  assert.equal(r.total, 5)
  assert.equal(r.data.bookmarks[0].folderPath, '开发/文档')
  assert.equal(r.data.todos[0].priority, 'high')
  assert.equal(r.data.notes[0].tags, '旅行,日本')
  assert.equal(r.data.skills[0].name, 'weekly-report')
})

test('裸 JSON：无代码块也能吃，notes 缺 sourcePath 按标题生成', () => {
  const r = parsePasteImport(JSON.stringify({
    notes: [{ title: '家庭服务器备忘', content: '正文' }],
    todos: [{ title: '买牛奶', priority: '高' }],
  }))
  assert.equal(r.ok, true)
  assert.equal(r.format, 'json')
  assert.equal(r.data.notes[0].sourcePath, 'paste-import/家庭服务器备忘')
  assert.equal(r.data.todos[0].priority, 'high')
})

test('裸 JSON 数组：按字段猜类别', () => {
  const r = parsePasteImport(JSON.stringify([
    { title: '站点', url: 'example.com/docs' },
    { title: '做件事' },
  ]))
  assert.equal(r.ok, true)
  assert.equal(r.data.bookmarks[0].url, 'https://example.com/docs')
  assert.equal(r.data.todos[0].title, '做件事')
})

test('Markdown 链接列表：标题层级变文件夹路径，描述保留', () => {
  const r = parsePasteImport([
    '# 开发',
    '## 文档',
    '- [示例站点](https://example.com/) — 一句话说明',
    '- [另一个](https://example.org/)',
    '# 生活',
    '- [菜谱](https://example.net/recipe)',
    '- [ ] 顺便买菜',
    '- [x] 已完成的不导',
  ].join('\n'))
  assert.equal(r.ok, true)
  assert.equal(r.format, 'markdown')
  assert.equal(r.data.bookmarks.length, 3)
  assert.equal(r.data.bookmarks[0].folderPath, '开发/文档')
  assert.equal(r.data.bookmarks[0].description, '一句话说明')
  assert.equal(r.data.bookmarks[2].folderPath, '生活')
  assert.deepEqual(r.data.todos.map((t) => t.title), ['顺便买菜'])
})

test('纯链接行：一行一个，链接前文字当标题', () => {
  const r = parsePasteImport('https://example.com/\n好用的工具 https://example.org/tool\n随便聊聊没有链接')
  assert.equal(r.ok, true)
  assert.equal(r.format, 'links')
  assert.equal(r.data.bookmarks.length, 2)
  assert.equal(r.data.bookmarks[0].title, 'example.com')
  assert.equal(r.data.bookmarks[1].title, '好用的工具')
})

test('坏格式：人话报错带示例，不抛异常', () => {
  for (const bad of ['', '   ', '你好，我是豆包', '{"bookmarks": [坏掉的', '```json\n{bad}\n```']) {
    const r = parsePasteImport(bad)
    assert.equal(r.ok, false, JSON.stringify(bad))
    assert.ok(r.error && r.error.length > 5)
    assert.equal(r.total, 0)
  }
  assert.match(parsePasteImport('你好').error!, /Markdown 链接列表/)
})

test('坏条目跳过并提醒，好条目照常导入', () => {
  const r = parsePasteImport(JSON.stringify({
    bookmarks: [{ title: '没网址' }, { title: '好的', url: 'https://example.com/' }],
    prompts: [{ title: '缺正文' }],
  }))
  assert.equal(r.ok, true)
  assert.equal(r.data.bookmarks.length, 1)
  assert.equal(r.data.prompts.length, 0)
  assert.equal(r.warnings.length, 2)
})

test('重复标记：内部重复与已有重复分开', () => {
  const r = parsePasteImport(JSON.stringify({
    bookmarks: [
      { title: 'A', url: 'https://example.com/' },
      { title: 'A 又来', url: 'https://example.com' },
      { title: '已有的', url: 'https://example.org/' },
      { title: '新的', url: 'https://example.net/' },
    ],
    todos: [{ title: '买牛奶' }, { title: '买牛奶' }],
  }))
  const existing = { bookmarks: new Set([pasteDedupKey('bookmarks', { title: 'x', url: 'https://example.org/' })]) }
  const a = annotateDuplicates(r.data, existing)
  assert.deepEqual(a.bookmarks.map((x) => x.dup), [null, 'internal', 'existing', null])
  assert.deepEqual(a.todos.map((x) => x.dup), [null, 'internal'])
})

test('话术模板：含占位提示、只输出 JSON、五类字段示例', () => {
  assert.match(PASTE_PROMPT_TEMPLATE, /只输出一个 JSON 代码块/)
  assert.match(PASTE_PROMPT_TEMPLATE, /【把你的内容粘贴在这里】/)
  for (const k of ['bookmarks', 'todos', 'notes', 'prompts', 'skills', 'folderPath', 'categoryPath', 'sourcePath']) {
    assert.ok(PASTE_PROMPT_TEMPLATE.includes(k), k)
  }
  // 模板里的示例 JSON 本身能被解析器吃下
  const r = parsePasteImport(PASTE_PROMPT_TEMPLATE)
  assert.equal(r.ok, true)
  assert.equal(r.total, 5)
})

test('SKILL.md 全文粘贴：识别为一个 Skill，正文原样', () => {
  const md = '---\nname: demo-skill\ndescription: 演示用 Skill\n---\n\n# Demo\n\n- [链接](https://example.com/)\n'
  const r = parsePasteImport(md)
  assert.equal(r.ok, true)
  assert.equal(r.total, 1)
  assert.equal(r.data.skills[0].name, 'demo-skill')
  assert.equal(r.data.skills[0].description, '演示用 Skill')
  assert.equal(r.data.skills[0].content, md.trim())
  assert.equal(r.data.bookmarks.length, 0)
})

test('旧格式 folderPath 第一层当分组（游戏/开放世界）', () => {
  const r = parsePasteImport('```json\n' + JSON.stringify({ bookmarks: [
    { title: '原神', url: 'https://example.com/g', folderPath: '游戏/开放世界' },
    { title: '文档', url: 'https://example.com/d', group: '开发', folderPath: '文档' },
    { title: '单层', url: 'https://example.com/s', folderPath: '生活' },
  ] }) + '\n```')
  assert.equal(hasLegacyFolderPath(r.data.bookmarks), true)
  const out = firstLevelAsGroup(r.data.bookmarks)
  assert.deepEqual([out[0].group, out[0].folderPath], ['游戏', '开放世界'])
  assert.deepEqual([out[1].group, out[1].folderPath], ['开发', '文档'])
  assert.deepEqual([out[2].group, out[2].folderPath], ['生活', undefined])
  assert.match(PASTE_PROMPT_TEMPLATE, /"group": "开发"/)
})
