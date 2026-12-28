// SKILL.md 前端解析（与后端 apps/api/src/content/skill-import.ts 同规则的轻量版）：
// 粘贴导入识别用；正式导入预览走后端接口（拉取/zip/哈希都在后端）。
export interface ParsedSkillMd {
  name: string | null
  title: string
  description: string | null
  version: string | null
  content: string
}

function frontmatter(text: string): Record<string, string> {
  const m = text.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/)
  if (!m) return {}
  const out: Record<string, string> = {}
  const lines = m[1].split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z][\w-]*)\s*:\s*(.*)$/)
    if (!kv) continue
    let val = kv[2].trim()
    if (val === '>' || val === '|' || val === '>-' || val === '|-') {
      const block: string[] = []
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) block.push(lines[++i].trim())
      val = block.join(val.startsWith('>') ? ' ' : '\n')
    } else if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (val) out[kv[1].toLowerCase()] = val
  }
  return out
}

/** frontmatter 同时有 name + description 才认定是 SKILL.md（避免把普通笔记误判） */
export function looksLikeSkillMd(text: string): boolean {
  const fm = frontmatter(String(text ?? ''))
  return !!(fm.name && fm.description)
}

export function parseSkillMd(text: string, fallbackName?: string | null): ParsedSkillMd {
  const content = String(text ?? '')
  const fm = frontmatter(content)
  const body = content.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/, '')
  const heading = body.match(/^#\s+(.+)$/m)?.[1]?.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim()
  const name = (fm.name || '').trim().slice(0, 100) || null
  const fallback = (fallbackName || '').replace(/\.md$/i, '').trim()
  const title = (name || heading || (fallback && fallback.toLowerCase() !== 'skill' ? fallback : '') || '未命名 Skill').slice(0, 255)
  return {
    name, title,
    description: fm.description ? fm.description.trim().slice(0, 1000) : null,
    version: fm.version ? fm.version.trim().slice(0, 32) : null,
    content,
  }
}
