'use client'
// AI 接入使用指南：教用户怎么和 AI 工具说话，不假设用户懂 API。
// 精简版：默认只露三种方式卡片 + 话术卡片网格，技巧/安全/FAQ 手风琴折叠。
// 内容与 docs/ai-guide.md 同步维护。
import { useState, type ReactNode } from 'react'
import { ChevronDown, ClipboardPaste, KeyRound, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { CopyButton } from '@/components/common/CopyButton'
import { cn } from '@/lib/utils'

export type AiSection = 'guide' | 'assistant' | 'paste' | 'tokens' | 'docs' | 'skill' | 'snapshots'

const EXAMPLES: Array<{ title: string; when: string; text: string }> = [
  {
    title: '整理我的全部书签',
    when: '收藏夹乱了，整体重新归类。',
    text: '请用 GeekNav 帮我整理全部书签。先把我现有的分组、文件夹和书签都读一遍，列一个整理计划给我看：打算建哪些文件夹、每类书签放哪、哪些是重复的、哪些标题看不懂需要改名。我确认计划后再执行，不要直接动手。整理完汇报：建了几个文件夹、移动了多少条、删了哪些重复。',
  },
  {
    title: '把一堆链接导入并分类',
    when: '有一批链接，想一次存进来。',
    text: '请把下面这些链接导入我的 GeekNav 书签，并按主题分类：第一层大分类建成「分组」（如 游戏、开发、生活），分组内细分再建文件夹，不要把大分类建成普通文件夹。导入前先查一下有没有已经收藏过的，重复的跳过。每个书签标题用站点或文章的名字，备注写一句它是干什么的。导入完告诉我：新增多少条、跳过多少重复、分别放进了哪些文件夹。\n\n链接如下：\n[把链接粘贴在这里，一行一个，或者整段聊天记录都可以]',
  },
  {
    title: '清理重复书签',
    when: '清掉重复收藏。',
    text: '请检查我 GeekNav 里的全部书签，找出重复收藏的（同一个网址存了多次，或者明显是同一个网站的不同页面）。先列清单给我看：每组重复保留哪一条、删哪几条、理由是什么。我确认后再删除，删完汇报删了多少条。不要动不重复的书签。',
  },
  {
    title: '从聊天/会议记录提取待办',
    when: '从记录里挑出要做的事。',
    text: '请从下面这段记录里提取待办事项，写进我的 GeekNav 待办。每条待办写清：要做什么、谁负责（如果是我就不用写）、截止时间（记录里提到的日期换算成具体日期，没提就留空不要编）。如果记录里还有值得长期保存的结论或资料，顺便整理成知识库条目。写完把提取到的待办列给我确认。\n\n记录如下：\n[把聊天记录或会议记录粘贴在这里]',
  },
  {
    title: '把文档整理进知识库',
    when: '文章笔记长期保存、以后好搜。',
    text: '请把下面这篇文档整理进我的 GeekNav 知识库。要求：1）整理成结构清晰的 Markdown，保留关键信息和步骤，删掉废话和广告；2）按主题放进合适的分类，没有就新建；3）打上几个关键词标签；4）标题起得以后好搜。存之前先搜一下知识库有没有同一主题的旧条目，有就更新旧的，不要新建重复的。存完告诉我放在哪个分类、标题是什么。\n\n文档如下：\n[把文档内容粘贴在这里，或者发文件/链接给 AI]',
  },
  {
    title: '存一个好用的提示词',
    when: '好提示词存下来下次用。',
    text: '请把下面这个提示词存进我的 GeekNav 提示词库。标题起得一看就知道用途，按用途分类，打上标签。如果提示词里有需要每次替换的部分（如要翻译的文本、要改写的段落），用 [占位符] 标出来并在备注里说明。存之前先搜一下有没有同名的，有就更新它。\n\n提示词如下：\n[把提示词粘贴在这里]',
  },
  {
    title: '存一个 Skill / 操作手册',
    when: '固定流程存成手册。',
    text: '请把下面这套流程整理成 Skill 存进我的 GeekNav。要求：英文标识名简短好记，标题中文说明用途，正文用 Markdown 写清：什么时候用、具体步骤、注意事项、常见坑。打上标签。存之前先搜一下有没有同名的 Skill，有就更新它并说明改了什么。\n\n流程如下：\n[把流程或操作步骤粘贴在这里]',
  },
  {
    title: '找我收藏过的网站',
    when: '想不起收藏放哪了。',
    text: '请在我的 GeekNav 书签里帮我找一个网站：[描述你记得的特征，如：之前收藏过一个免费查 IP 的网站 / 一个能在线压缩图片的工具 / 名字里带 XX 的文档站]。把找到的候选都列出来：标题、网址、放在哪个文件夹、备注。如果没找到，告诉我你搜了哪些关键词，我再补充线索。',
  },
  {
    title: '把某类书签导出成清单',
    when: '某类收藏整理成清单。',
    text: '请把我 GeekNav 里「[分类或文件夹名，如：开发工具]」相关的书签全部找出来，整理成一份清单：按小类分组，每条写标题 + 网址 + 一句用途说明。用 Markdown 表格或列表输出，我可以直接复制。不要修改我的书签，只读整理即可。',
  },
  {
    title: '把我已装的 Skill 同步到 GeekNav（含代码）',
    when: 'Trae 等工具里装的 Skill 整包收藏。',
    text: '请把我本地已经装好的 Skill 同步到 GeekNav。扫描我的 Skill 目录（如 ~/.trae/skills、~/.muse/skills 或项目里的 .trae/skills，找不到就问我路径），每个 Skill 把 SKILL.md 连同 scripts、references 等全部源码文件一起整包同步，不要只传 SKILL.md。同步完汇报：同步了几个 Skill、每个带了多少个文件、有没有超限跳过的文件。重复同步同名的更新即可，不要重复创建。',
  },
  {
    title: '导入这个开源 Skill 仓库',
    when: 'GitHub 上的 Skill 仓库整包收藏。',
    text: '请把这个开源 Skill 仓库导入我的 GeekNav：[粘贴 GitHub 仓库或目录链接]。要求整包导入：SKILL.md 连同 scripts、references、assets 等全部源码文件一起带上，不要只存 MD；仓库里有多个 Skill 就都导入并分别汇报。导入完告诉我：导入了几个 Skill、每个带了多少个文件、有没有跳过的文件。也可以提醒我在 GeekNav 的 Skill 页用「导入」粘贴链接，同样是整包。',
  },
  {
    title: '定期复盘待办',
    when: '看看待办、清过期事项。',
    text: '请帮我复盘 GeekNav 里的待办：1）列出已过期还没做的，逐条问我还要不要做；2）列出未来 7 天到期的，按紧急程度排序；3）已完成但还没标记的，提醒我确认后帮我标记完成；4）明显重复或已经没意义的，列出来让我确认删除。先汇报情况，我确认后再修改，不要直接删。',
  },
]

const TIPS: Array<{ title: string; body: string }> = [
  { title: '整理类先列计划', body: '凡是批量移动、删除、重新归类，先让 AI 列计划给你看，你确认它再执行。计划不对当场改，比整理完再返工省事得多。' },
  { title: '一次别丢太多', body: '链接一次给几十条没问题，几百条建议分批，每批一个主题，AI 分类更准，你检查也轻松。' },
  { title: '说清分类偏好', body: '告诉 AI 你习惯怎么分，如「按用途分，不要按网站名字分」「文件夹最多两层」「工作和生活分开」。说一次，它这次就照办。' },
  { title: '不满意就指着改', body: '结果不对不用重来，直接说哪部分不对：「这个文件夹不该单独建，合并到开发里」「这几条标题改成中文」。AI 会只改那部分。' },
  { title: '让它汇报结果', body: '话术里带一句「做完汇报新增/跳过/删除各多少」，你一眼就能核对有没有漏、有没有多。' },
  { title: '拿不准就先问', body: '不确定 AI 能不能做某件事，直接问它：「你能帮我把这些链接存进 GeekNav 吗？」它会告诉你缺什么。' },
]

const FAQ: Array<{ q: string; a: ReactNode }> = [
  {
    q: 'AI 说连不上 / 401 / 403，怎么办？',
    a: '401 是令牌不对：可能复制时漏了字符、令牌已过期或已被吊销，重新创建一枚再发给它。403 是权限不够：创建令牌时那一类没勾选（如只勾了书签读，AI 就写不进去），重新创建并勾全需要的范围。服务器、监控、终端这些令牌永远没权限，AI 说碰不到是正常的。',
  },
  {
    q: '令牌过期了怎么办？',
    a: '过期令牌会自动失效，AI 会报 401。在「API 令牌」页重新创建一枚，把新令牌（或一键复制的文档/一句话）重新发给 AI 工具即可，旧的可以吊销掉。建议给长期用的工具设 90 天，到期换一枚，顺便检查一下还在用哪些工具。',
  },
  {
    q: '复制的 API 文档粘贴到哪？',
    a: '粘贴到能干活的 AI 工具对话框里发过去，再发你的需求。刚创建令牌时复制的版本带好令牌，其他时候是占位符，要换成自己的。注意：豆包等聊天 AI 用不了这个，别把令牌发给它，走「粘贴导入」。',
  },
  {
    q: '豆包等聊天 AI 能直接整理吗？',
    a: '不能直接写。聊天 AI 装不了 Skill、也调不了 API，给它令牌和 API 文档都没用。用「粘贴导入」：复制话术给它，它把内容整理成固定格式，你复制回来粘贴，预览确认后写入。免费，不用建令牌。',
  },
  {
    q: '装 Skill 的一句话发给谁？',
    a: '发给能操作你电脑文件的本地 AI 工具（如装在电脑上的 AI 编程/办公助手），它会自己下载 Skill、配好环境变量。豆包等聊天 AI 装不了，走「粘贴导入」；不想来回复制的，用内置助手填自己的模型 Key。',
  },
  {
    q: '整理结果不对怎么办？',
    a: '先别慌，两种办法：一是直接告诉 AI 哪不对，让它改回去；二是去「快照与恢复」页，AI 批量整理前系统自动存了快照，选整理前那份一键恢复，恢复前的状态也会自动保存。删除的内容同样能靠删除前的快照找回来。',
  },
  {
    q: '网络中断了，会不会重复导入？',
    a: '不会。批量导入带幂等保护，断网后 AI 用同一批重试，系统认得出是同一批，不会重复创建；导入本身是事务的，要么全部成功，要么全部回滚，不会出现整理一半的乱状态。',
  },
  {
    q: 'AI 能看到我的服务器和密码吗？',
    a: '不能。令牌只有书签、知识库、提示词、Skill、待办五类个人内容的权限，服务器、监控、Docker、终端、管理员、备份恢复一律拒绝。AI 写进去的内容默认只有你自己能看，不会变成公开。',
  },
]


// 三类人三种路，先对号入座再动手
const WAYS = [
  { icon: ClipboardPaste, title: '聊天 AI · 粘贴导入', fit: '适合：只用豆包等聊天 App', desc: '装不了 Skill、调不了 API。复制话术给它整理，复制回来粘贴确认。免费，不用令牌。', action: '去粘贴导入', to: 'paste' as AiSection },
  { icon: Sparkles, title: '内置助手 · 填模型 Key', fit: '适合：想站内直接对话', desc: '不想来回复制：在站内填自己的模型 Key，助手直接帮你整理。', action: '去用助手', to: 'assistant' as AiSection },
  { icon: KeyRound, title: 'AI 工具 · 令牌 / Skill', fit: '适合：用 Muse / Trae 等工具', desc: '能操作电脑、调 API 的工具：建令牌，复制文档或装 Skill，它直接读写。', action: '去建令牌', to: 'tokens' as AiSection },
]

function ExampleCard({ title, when, text }: { title: string; when: string; text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-surface px-4 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium">{title}</p>
        <CopyButton variant="outline" size="sm" label="复制" text={text}
          okMsg="话术已复制，粘贴给 AI 即可" fallbackTitle={`复制话术：${title}`} />
      </div>
      <p className="text-[12.5px] text-muted-foreground">{when}</p>
      <Button type="button" variant="ghost" size="sm" aria-expanded={open}
        className="h-6 self-start px-1 text-[12.5px] text-muted-foreground"
        onClick={() => setOpen((v) => !v)}>
        {open ? '收起全文' : '看全文'}
        <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
      </Button>
      {open && (
        <p className="text-[12.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">{text}</p>
      )}
    </div>
  )
}

export default function AiGuide({ onNavigate }: { onNavigate: (s: AiSection) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-8 text-[13.5px]">
      {/* 三种并列方式，选一种 */}
      <section className="flex flex-col gap-3">
        <p className="font-medium">三种方式，选一种适合你的<span className="ml-2 text-[12.5px] font-normal text-muted-foreground">不是步骤，不用都做</span></p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {WAYS.map((s) => (
          <div key={s.title} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4">
            <div className="flex items-center gap-2.5">
              <s.icon className="size-4 text-muted-foreground" />
              <p className="font-semibold">{s.title}</p>
            </div>
            <p className="text-[12.5px] font-medium">{s.fit}</p>
            <p className="text-[12.5px] leading-relaxed text-muted-foreground">{s.desc}</p>
            {s.to && (
              <Button variant="outline" size="sm" className="mt-auto self-start" onClick={() => onNavigate(s.to!)}>
                {s.action}
              </Button>
            )}
          </div>
        ))}
        </div>
      </section>

      {/* 话术卡片：默认只露标题+一句场景，全文点开看 */}
      <section className="flex flex-col gap-3">
        <div>
          <h3 className="text-[15px] font-semibold">不知道怎么说？复制现成的</h3>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">发给能干活的 AI 工具；聊天 AI 用「粘贴导入」的话术。</p>
        </div>
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {EXAMPLES.map((e) => <ExampleCard key={e.title} {...e} />)}
        </div>
      </section>

      {/* 技巧/安全/FAQ 默认折叠 */}
      <Accordion type="single" collapsible className="rounded-lg border border-border bg-surface px-4">
        <AccordionItem value="tips">
          <AccordionTrigger>怎么说效果好</AccordionTrigger>
          <AccordionContent>
            <ul className="flex flex-col gap-2.5 text-[13px] leading-relaxed">
              {TIPS.map((t) => (
                <li key={t.title}>
                  <span className="font-medium">{t.title}：</span>
                  <span className="text-muted-foreground">{t.body}</span>
                </li>
              ))}
            </ul>
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="safety">
          <AccordionTrigger>安全与恢复</AccordionTrigger>
          <AccordionContent>
            <ul className="flex list-disc flex-col gap-2 pl-5 text-[13px] leading-relaxed text-muted-foreground">
              <li><span className="text-foreground">令牌是钥匙</span>，别发给别人。每个工具单独建一枚。</li>
              <li><span className="text-foreground">有效期选 90 天</span>就好，临时试用选 7 天。</li>
              <li><span className="text-foreground">怀疑泄露</span>：去「API 令牌」页吊销，立刻失效。</li>
              <li>
                <span className="text-foreground">整理错了能恢复</span>：AI 大改前自动存快照。
                <Button variant="outline" size="sm" className="ml-2" onClick={() => onNavigate('snapshots')}>去恢复</Button>
              </li>
              <li><span className="text-foreground">AI 碰不到服务器</span>，写的内容只有你能看。</li>
            </ul>
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="faq">
          <AccordionTrigger>常见问题</AccordionTrigger>
          <AccordionContent>
            <div className="flex flex-col gap-3 text-[13px] leading-relaxed">
              {FAQ.map((f) => (
                <div key={f.q}>
                  <p className="font-medium">{f.q}</p>
                  <p className="mt-0.5 text-muted-foreground">{f.a}</p>
                </div>
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      <p className="text-[12.5px] text-muted-foreground">
        想看完整版指南？仓库 docs/ai-guide.md 里有全文。
      </p>
    </div>
  )
}
