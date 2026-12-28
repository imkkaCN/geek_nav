import {
  buildSkillMd, diffSummary, extractSkillFromZip, fetchSafeText, fetchSkillFromUrl,
  isPrivateIp, looksLikeSkillMd, parseGithubUrl, parseSkillMd, pinnedLookup, sha256, SkillFetchError,
} from '../src/content/skill-import';
import { makeZip } from '../src/common/zip';

const SKILL = `---
name: demo-skill
description: >
  当用户要做演示时使用，
  包含多行描述。
version: 1.2.0
---

# Demo

正文第一行，作者署名保留。
`;

describe('parseSkillMd', () => {
  it('解析 frontmatter name/description/version，正文原样保留', () => {
    const p = parseSkillMd(SKILL);
    expect(p.name).toBe('demo-skill');
    expect(p.title).toBe('demo-skill');
    expect(p.description).toContain('当用户要做演示时使用');
    expect(p.version).toBe('1.2.0');
    expect(p.content).toBe(SKILL);
  });
  it('无 frontmatter 时用首个标题，再无用文件名', () => {
    expect(parseSkillMd('# 我的技能\n\n正文').title).toBe('我的技能');
    expect(parseSkillMd('只有正文', 'cool-tool').title).toBe('cool-tool');
    expect(parseSkillMd('只有正文', 'SKILL.md').title).toBe('未命名 Skill');
  });
  it('looksLikeSkillMd 只认 name+description 齐全', () => {
    expect(looksLikeSkillMd(SKILL)).toBe(true);
    expect(looksLikeSkillMd('---\ntitle: 笔记\n---\n正文')).toBe(false);
    expect(looksLikeSkillMd('# 普通文档')).toBe(false);
  });
  it('导出：已有 frontmatter 原样；没有补头不编造', () => {
    expect(buildSkillMd({ name: 'x', title: 'x', content: SKILL })).toBe(SKILL);
    const out = buildSkillMd({ name: 'x', title: '标题', description: '描述', content: '# 正文' });
    expect(out).toContain('name: x');
    expect(out).toContain('# 正文');
  });
});

describe('哈希与 diff（更新检查核心）', () => {
  it('同内容同哈希，改一字哈希变', () => {
    expect(sha256(SKILL)).toBe(sha256(SKILL));
    expect(sha256(SKILL + 'x')).not.toBe(sha256(SKILL));
  });
  it('diff 增删行数', () => {
    expect(diffSummary('a\nb\nc', 'a\nb2\nc\nd')).toEqual({ addedLines: 2, removedLines: 1 });
    expect(diffSummary(SKILL, SKILL)).toEqual({ addedLines: 0, removedLines: 0 });
  });
});

describe('SSRF 防护', () => {
  it('内网/环回/保留地址判定', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.1.1',
      '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '224.0.0.1'])
      expect(isPrivateIp(ip)).toBe(true);
    for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])
      expect(isPrivateIp(ip)).toBe(false);
  });
  it('http / localhost / 内网 IP 直填被拒', async () => {
    await expect(fetchSafeText('http://example.com/SKILL.md')).rejects.toThrow('只支持 https');
    await expect(fetchSafeText('https://localhost/SKILL.md')).rejects.toThrow('内网');
    await expect(fetchSafeText('https://192.168.1.12/SKILL.md')).rejects.toThrow('内网');
    await expect(fetchSafeText('https://[::1]/SKILL.md')).rejects.toThrow('内网');
  });
  it('域名解析到内网被拒（DNS 重绑定防线）', async () => {
    const deps = { lookupFn: async () => [{ address: '10.1.2.3', family: 4 }] };
    await expect(fetchSafeText('https://evil.example.com/SKILL.md', deps)).rejects.toThrow('内网');
  });
  it('重定向到内网逐跳复检被拒', async () => {
    const deps = {
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      requestFn: async () => ({ status: 302, headers: { location: 'https://127.0.0.1/admin' }, body: Buffer.alloc(0) }),
    };
    await expect(fetchSafeText('https://example.com/x', deps)).rejects.toThrow('内网');
  });
  it('非文本 content-type 与超 1MB 被拒', async () => {
    const base = { lookupFn: async () => [{ address: '93.184.216.34', family: 4 }] };
    await expect(fetchSafeText('https://example.com/x', {
      ...base, requestFn: async () => ({ status: 200, headers: { 'content-type': 'image/png' }, body: Buffer.from('x') }),
    })).rejects.toThrow('不是文本');
    await expect(fetchSafeText('https://example.com/x', {
      ...base, requestFn: async () => ({ status: 200, headers: { 'content-type': 'text/plain' }, body: Buffer.alloc(1024 * 1024 + 1, 97) }),
    })).rejects.toThrow('1MB');
  });
});

describe('GitHub 链接解析与拉取（注入假上游）', () => {
  it('blob/raw/仓库链接解析', () => {
    expect(parseGithubUrl('https://github.com/anthropics/skills/blob/main/skills/pdf/SKILL.md'))
      .toEqual({ owner: 'anthropics', repo: 'skills', branch: 'main', path: 'skills/pdf/SKILL.md' });
    expect(parseGithubUrl('https://github.com/anthropics/skills'))
      .toEqual({ owner: 'anthropics', repo: 'skills' });
    expect(parseGithubUrl('https://example.com/x')).toBeNull();
  });

  const deps = (routes: Record<string, { status?: number; body: string | Buffer; ct?: string; headers?: Record<string, string> }>) => ({
    lookupFn: async () => [{ address: '140.82.112.4', family: 4 }],
    requestFn: async (url: URL) => {
      const key = url.hostname + url.pathname + url.search;
      const hit = Object.entries(routes).find(([k]) => key.startsWith(k));
      if (!hit) return { status: 404, headers: { 'content-type': 'text/plain' }, body: Buffer.from('not found') };
      return {
        status: hit[1].status ?? 200,
        headers: { 'content-type': hit[1].ct ?? 'text/plain', ...(hit[1].headers ?? {}) },
        body: Buffer.isBuffer(hit[1].body) ? hit[1].body : Buffer.from(hit[1].body),
      };
    },
  });

  it('blob 链接转 raw 拉取，记录来源/许可证/commit/哈希', async () => {
    const f = await fetchSkillFromUrl('https://github.com/o/r/blob/main/skills/demo/SKILL.md', deps({
      'raw.githubusercontent.com/o/r/main/skills/demo/SKILL.md': { body: SKILL },
      'api.github.com/repos/o/r/contents': { body: JSON.stringify([{ type: 'file', name: 'LICENSE' }]), ct: 'application/json' },
      'api.github.com/repos/o/r/commits': { body: JSON.stringify([{ sha: 'a'.repeat(40) }]), ct: 'application/json' },
    }));
    expect(f.parsed.name).toBe('demo-skill');
    expect(f.sourceUrl).toBe('https://github.com/o/r/blob/main/skills/demo/SKILL.md');
    expect(f.licenseUrl).toBe('https://github.com/o/r/blob/main/skills/demo/LICENSE');
    expect(f.commit).toBe('a'.repeat(40));
    expect(f.hash).toBe(sha256(SKILL));
  });

  it('仓库链接多个 Skill 回候选；找不到给人话提示', async () => {
    const multi = await fetchSkillFromUrl('https://github.com/o/r', deps({
      'api.github.com/repos/o/r/contents/skills': {
        body: JSON.stringify([{ type: 'dir', name: 'a', path: 'skills/a' }, { type: 'dir', name: 'b', path: 'skills/b' }]),
        ct: 'application/json',
      },
      'api.github.com/repos/o/r/contents': {
        body: JSON.stringify([{ type: 'dir', name: 'skills' }]), ct: 'application/json',
      },
      'api.github.com/repos/o/r': { body: JSON.stringify({ default_branch: 'main' }), ct: 'application/json' },
    }));
    expect(multi.candidates?.map((c) => c.name)).toEqual(['a', 'b']);
    await expect(fetchSkillFromUrl('https://github.com/o/empty', deps({
      'api.github.com/repos/o/empty/contents': { body: '[]', ct: 'application/json' },
      'api.github.com/repos/o/empty': { body: JSON.stringify({ default_branch: 'main' }), ct: 'application/json' },
    }))).rejects.toThrow('请填具体的 SKILL.md 文件链接');
  });

  it('pinnedLookup 兼容 Node autoSelectFamily 的 all:true 回调（nav-test 导入失败根因）', async () => {
    const fn = pinnedLookup(['140.82.112.4', '2606:50c0::1']) as unknown as
      (h: string, o: unknown, cb: (e: Error | null, a: unknown, f?: number) => void) => void;
    const all = await new Promise((res) => fn('api.github.com', { all: true }, (_e, a) => res(a)));
    expect(all).toEqual([{ address: '140.82.112.4', family: 4 }, { address: '2606:50c0::1', family: 6 }]);
    const single = await new Promise((res) => fn('api.github.com', {}, (_e, a, f) => res([a, f])));
    expect(single).toEqual(['140.82.112.4', 4]);
  });

  const repoZip = () => makeZip([
    { name: 'skills-main/skills/pdf/SKILL.md', data: Buffer.from(SKILL) },
    { name: 'skills-main/skills/pdf/scripts/run.py', data: Buffer.from('print(1)') },
    { name: 'skills-main/skills/pdf/LICENSE.txt', data: Buffer.from('MIT') },
    { name: 'skills-main/skills/docx/SKILL.md', data: Buffer.from(SKILL.replace('demo-skill', 'docx-skill')) },
  ]);

  it('API 限流时回退 codeload 整仓 zip 出候选，不误报仓库不存在', async () => {
    const f = await fetchSkillFromUrl('https://github.com/anthropics/skills', deps({
      'api.github.com/repos/anthropics/skills': {
        status: 403, body: '{"message":"API rate limit exceeded"}', ct: 'application/json',
        headers: { 'x-ratelimit-remaining': '0' },
      },
      'codeload.github.com/anthropics/skills/zip/refs/heads/main': { body: repoZip(), ct: 'application/zip' },
    }));
    expect(f.candidates?.map((c) => c.name)).toEqual(['docx', 'pdf']);
    expect(f.warnings.join()).toContain('整仓下载');
  });

  it('API 断网时回退 codeload 单 Skill 整包导入', async () => {
    const zip = makeZip([
      { name: 'r-main/skills/demo/SKILL.md', data: Buffer.from(SKILL) },
      { name: 'r-main/skills/demo/scripts/run.py', data: Buffer.from('print(1)') },
    ]);
    const f = await fetchSkillFromUrl('https://github.com/o/r', {
      lookupFn: async () => [{ address: '140.82.112.4', family: 4 }],
      requestFn: async (url: URL) => {
        if (url.hostname === 'api.github.com') throw new SkillFetchError('网络拉取失败：connect timeout');
        return { status: 200, headers: { 'content-type': 'application/zip' }, body: zip };
      },
    });
    expect(f.parsed.name).toBe('demo-skill');
    expect(f.files.map((x) => x.path)).toContain('scripts/run.py');
    expect(f.sourceUrl).toBe('https://github.com/o/r/blob/main/skills/demo/SKILL.md');
  });


  it('blob 链接 raw 直连超时时回退整仓下载取该文件整包', async () => {
    const f = await fetchSkillFromUrl('https://github.com/anthropics/skills/blob/main/skills/pdf/SKILL.md', {
      lookupFn: async () => [{ address: '140.82.112.4', family: 4 }],
      requestFn: async (url: URL) => {
        if (url.hostname === 'raw.githubusercontent.com')
          throw new SkillFetchError('拉取超时（10 秒）：网络不通或太慢');
        return { status: 200, headers: { 'content-type': 'application/zip' }, body: repoZip() };
      },
    });
    expect(f.parsed.name).toBe('demo-skill');
    expect(f.files.map((x) => x.path)).toContain('scripts/run.py');
    expect(f.licenseUrl).toContain('LICENSE.txt');
  });

  it('仓库真不存在报不存在；API 与整仓都连不上报网络问题', async () => {
    await expect(fetchSkillFromUrl('https://github.com/o/nope', deps({
      'api.github.com/repos/o/nope': { status: 404, body: '{}', ct: 'application/json' },
    }))).rejects.toThrow('没找到这个仓库');
    await expect(fetchSkillFromUrl('https://github.com/o/r', {
      lookupFn: async () => [{ address: '140.82.112.4', family: 4 }],
      requestFn: async () => { throw new SkillFetchError('网络拉取失败：connect timeout'); },
    })).rejects.toThrow('连不上 GitHub');
  });
});

describe('zip 解析', () => {
  it('多层目录找第一个 SKILL.md，附带文件列出', () => {
    const zip = makeZip([
      { name: 'pkg/scripts/run.py', data: Buffer.from('print(1)') },
      { name: 'pkg/SKILL.md', data: Buffer.from(SKILL) },
      { name: 'pkg/LICENSE', data: Buffer.from('MIT') },
    ]);
    const z = extractSkillFromZip(zip);
    expect(z.parsed.name).toBe('demo-skill');
    expect(z.filePath).toBe('pkg/SKILL.md');
    expect(z.hasLicense).toBe(true);
    expect(z.extraFiles).toContain('pkg/scripts/run.py');
  });
  it('路径穿越条目被拒；无 SKILL.md 报错；条目超 200 被拒', () => {
    const evil = makeZip([
      { name: '../evil.txt', data: Buffer.from('x') },
      { name: 'SKILL.md', data: Buffer.from(SKILL) },
    ]);
    expect(() => extractSkillFromZip(evil)).toThrow('不安全');
    expect(() => extractSkillFromZip(makeZip([{ name: 'a.txt', data: Buffer.from('x') }])))
      .toThrow('没找到 SKILL.md');
    const many = makeZip(Array.from({ length: 201 }, (_, i) => ({ name: `f${i}.txt`, data: Buffer.from('x') })));
    expect(() => extractSkillFromZip(many)).toThrow('200');
    expect(() => extractSkillFromZip(Buffer.from('not zip'))).toThrow(SkillFetchError);
  });
});
