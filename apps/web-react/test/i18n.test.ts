import { test } from 'node:test'
import assert from 'node:assert'
import dict from '../src/lib/i18n-dict.json' with { type: 'json' }

const LANGS = ['en', 'ja', 'ko', 'es', 'fr', 'de', 'pt', 'ru']

test('i18n 字典 8 语言键集一致且非空', () => {
  const entries = Object.entries(dict as Record<string, Record<string, string>>)
  assert.ok(entries.length > 1000)
  for (const [zh, v] of entries) {
    assert.deepEqual(Object.keys(v).sort(), [...LANGS].sort(), `键集不一致: ${zh}`)
    for (const l of LANGS) assert.ok(v[l]?.trim(), `${zh} 缺 ${l}`)
  }
})
