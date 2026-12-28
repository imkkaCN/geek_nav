'use client'
// AI 接入使用指南：教用户怎么和 AI 工具说话，不假设用户懂 API。
// 快速开始三步 + 场景话术库（一键复制）+ 说话技巧 + 安全恢复 + 常见问题。
// 内容与 docs/ai-guide.md 同步维护。
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/common/CopyButton'

export type AiSection = 'guide' | 'tokens' | 'docs' | 'skill' | 'snapshots'

const EXAMPLES: Array<{ title: string; when: string; text: string }> = [
  {
    title: '整理我的全部书签',
    when: '收藏夹乱了，想让 AI 整体重新归类时。',
    text: '请用 GeekNav 帮我整理全部书签。先把我现有的分组、文件夹和书签都读一遍，列一个整理计划给我看：打算建哪些文件夹、每类书签放哪、哪些是重复的、哪些标题看不懂需要改名。我确认计划后再执行，不要直接动手。整理完汇报：建了几个文件夹、移动了多少条、删了哪些重复。',
  },
  {
    title: '把一堆链接导入并分类',
    when: '手头有一批链接（聊天记录、文档、浏览器里攒的），想一次存进导航时。',
    text: '请把下面这些链接导入我的 GeekNav 书签，并按主题分类放进合适的文件夹（没有合适的文件夹就新建）。导入前先查一下有没有已经收藏过的，重复的跳过。每个书签标题用站点或文章的名字，备注写一句它是干什么的。导入完告诉我：新增多少条、跳过多少重复、分别放进了哪些文件夹。\n\n链接如下：\n[把链接粘贴在这里，一行一个，或者整段聊天记录都可以]',
  },
  {
    title: '清理重复书签',
    when: '怀疑收藏里有很多重复，想清一清时。',
    text: '请检查我 GeekNav 里的全部书签，找出重复收藏的（同一个网址存了多次，或者明显是同一个网站的不同页面）。先列清单给我看：每组重复保留哪一条、删哪几条、理由是什么。我确认后再删除，删完汇报删了多少条。不要动不重复的书签。',
  },
  {
    title: '从聊天/会议记录提取待办',
    when: '有一段聊天或会议记录，里面藏着要做的事时。',
    text: '请从下面这段记录里提取待办事项，写进我的 GeekNav 待办。每条待办写清：要做什么、谁负责（如果是我就不用写）、截止时间（记录里提到的日期换算成具体日期，没提就留空不要编）。如果记录里还有值得长期保存的结论或资料，顺便整理成知识库条目。写完把提取到的待办列给我确认。\n\n记录如下：\n[把聊天记录或会议记录粘贴在这里]',
  },
  {
    title: '把文档整理进知识库',
    when: '有一篇文章、笔记或资料，想长期保存、以后能搜到时。',
    text: '请把下面这篇文档整理进我的 GeekNav 知识库。要求：1）整理成结构清晰的 Markdown，保留关键信息和步骤，删掉废话和广告；2）按主题放进合适的分类，没有就新建；3）打上几个关键词标签；4）标题起得以后好搜。存之前先搜一下知识库有没有同一主题的旧条目，有就更新旧的，不要新建重复的。存完告诉我放在哪个分类、标题是什么。\n\n文档如下：\n[把文档内容粘贴在这里，或者发文件/链接给 AI]',
  },
  {
    title: '存一个好用的提示词',
    when: '刚调出一个好用的提示词，想存下来下次直接用时。',
    text: '请把下面这个提示词存进我的 GeekNav 提示词库。标题起得一看就知道用途，按用途分类，打上标签。如果提示词里有需要每次替换的部分（如要翻译的文本、要改写的段落），用 [占位符] 标出来并在备注里说明。存之前先搜一下有没有同名的，有就更新它。\n\n提示词如下：\n[把提示词粘贴在这里]',
  },
  {
    title: '存一个 Skill / 操作手册',
    when: '有一套固定流程或操作步骤，想让 AI 以后照着做时。',
    text: '请把下面这套流程整理成 Skill 存进我的 GeekNav。要求：英文标识名简短好记，标题中文说明用途，正文用 Markdown 写清：什么时候用、具体步骤、注意事项、常见坑。打上标签。存之前先搜一下有没有同名的 Skill，有就更新它并说明改了什么。\n\n流程如下：\n[把流程或操作步骤粘贴在这里]',
  },
  {
    title: '找我收藏过的网站',
    when: '记得收藏过某个网站，但想不起名字或放在哪时。',
    text: '请在我的 GeekNav 书签里帮我找一个网站：[描述你记得的特征，如：之前收藏过一个免费查 IP 的网站 / 一个能在线压缩图片的工具 / 名字里带 XX 的文档站]。把找到的候选都列出来：标题、网址、放在哪个文件夹、备注。如果没找到，告诉我你搜了哪些关键词，我再补充线索。',
  },
  {
    title: '把某类书签导出成清单',
    when: '想把某一类收藏整理成清单发给别人或自己看时。',
    text: '请把我 GeekNav 里「[分类或文件夹名，如：开发工具]」相关的书签全部找出来，整理成一份清单：按小类分组，每条写标题 + 网址 + 一句用途说明。用 Markdown 表格或列表输出，我可以直接复制。不要修改我的书签，只读整理即可。',
  },
  {
    title: '定期复盘待办',
    when: '想看看待办完成情况、清理过期事项时。',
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
    a: '粘贴到你用的 AI 工具的对话框里，作为一条消息发给它就行（网页版、桌面版、手机版都可以）。发完再发你的需求，如「把这些链接整理进 nav」。刚创建令牌时复制的版本已经带好令牌，发过去就能直接用；其他时候复制的版本里令牌是占位符，要换成你自己的令牌再发。',
  },
  {
    q: '装 Skill 的一句话发给谁？',
    a: '发给能操作你电脑文件的本地 AI 工具（如装在电脑上的 AI 编程/办公助手）。它会自己下载 Skill、配好环境变量。纯网页版 AI 没法装文件，用「一键复制 API 文档」的方式即可，效果一样。',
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {children}
    </section>
  )
}

export default function AiGuide({ onNavigate }: { onNavigate: (s: AiSection) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-7 text-[13.5px] leading-relaxed">
      <Section title="快速开始（三步）">
        <ol className="flex flex-col gap-3">
          <li className="flex gap-3">
            <span className="grid size-6 shrink-0 place-items-center rounded-md bg-primary text-[13px] font-semibold text-primary-foreground">1</span>
            <div className="min-w-0">
              <p className="font-medium">创建一枚令牌</p>
              <p className="text-muted-foreground">
                令牌就是给 AI 的一把钥匙，只能读写你的书签、知识库、提示词、Skill、待办，碰不到服务器。
                起个名字（如「AI 工具」）、选个有效期（推荐 90 天），权限默认全选即可。
                明文只显示一次，创建后立刻复制保存。
              </p>
              <Button variant="outline" size="sm" className="mt-1.5" onClick={() => onNavigate('tokens')}>去创建令牌</Button>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="grid size-6 shrink-0 place-items-center rounded-md bg-primary text-[13px] font-semibold text-primary-foreground">2</span>
            <div className="min-w-0">
              <p className="font-medium">选一种方式把钥匙给 AI</p>
              <ul className="list-disc pl-5 text-muted-foreground">
                <li><span className="text-foreground">一键复制 API 文档</span>：适合临时用、网页版 AI。复制出来就是完整说明书加令牌，粘贴到 AI 对话框发过去，它就能直接干活，用完关掉对话即可。</li>
                <li><span className="text-foreground">装 Skill</span>：适合长期用、装在电脑上的 AI 工具。复制一句话发给它，它自己下载安装、配好钥匙，以后每次打开都能直接整理，不用再粘贴文档。</li>
              </ul>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => onNavigate('docs')}>一键复制文档</Button>
                <Button variant="outline" size="sm" onClick={() => onNavigate('skill')}>装 Skill</Button>
              </div>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="grid size-6 shrink-0 place-items-center rounded-md bg-primary text-[13px] font-semibold text-primary-foreground">3</span>
            <div className="min-w-0">
              <p className="font-medium">把内容丢给 AI，说清要它干什么</p>
              <p className="text-muted-foreground">
                链接、聊天记录、文档、提示词，直接发给 AI，再补一句要求，如「整理放进 nav」。
                不知道怎么说就用下面现成的话术，复制改一改就能发。
              </p>
            </div>
          </li>
        </ol>
      </Section>

      <Section title="场景话术库（复制改一改就能发）">
        <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-2">
          {EXAMPLES.map((e) => (
            <div key={e.title} className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border bg-surface px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{e.title}</p>
                <CopyButton variant="outline" size="sm" label="复制话术" text={e.text}
                  okMsg="话术已复制，粘贴给 AI 工具即可" fallbackTitle={`复制话术：${e.title}`} />
              </div>
              <p className="text-[12.5px] text-muted-foreground">{e.when}</p>
              <p className="line-clamp-3 text-[12.5px] whitespace-pre-wrap text-muted-foreground">{e.text}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="怎么说效果好">
        <ul className="flex flex-col gap-2">
          {TIPS.map((t) => (
            <li key={t.title} className="rounded-md border border-border bg-surface px-3.5 py-2.5">
              <span className="font-medium">{t.title}：</span>
              <span className="text-muted-foreground">{t.body}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="安全与恢复">
        <ul className="list-disc flex flex-col gap-1.5 pl-5 text-muted-foreground">
          <li><span className="text-foreground">令牌相当于钥匙</span>，不要发给别人、不要贴到公开地方。每个 AI 工具单独建一枚，名字写清是给谁的，方便管理。</li>
          <li><span className="text-foreground">有效期建议 90 天</span>，到期换一枚；临时试用选 7 天。永不过期只给完全信任的本地工具。</li>
          <li><span className="text-foreground">怀疑泄露立即吊销</span>：在「API 令牌」页点吊销，立刻失效，再建一枚新的给工具换上。</li>
          <li>
            <span className="text-foreground">整理错了能恢复</span>：AI 批量整理、导入、删除前，系统自动保存快照（保留最近 20 份）。
            恢复步骤：打开本框「快照与恢复」→ 找到整理前那份（看时间和令牌名）→ 点恢复 → 确认。恢复前的状态也会自动保存，恢复错了还能再回来。
            <Button variant="outline" size="sm" className="ml-2" onClick={() => onNavigate('snapshots')}>去快照与恢复</Button>
          </li>
          <li><span className="text-foreground">AI 碰不到服务器</span>：监控、Docker、终端、管理员、备份恢复，令牌一律无权限；AI 写的内容默认私有，只有你能看。</li>
        </ul>
      </Section>

      <Section title="常见问题">
        <div className="flex flex-col gap-2">
          {FAQ.map((f) => (
            <details key={f.q} className="rounded-md border border-border bg-surface px-3.5 py-2.5">
              <summary className="cursor-pointer font-medium">{f.q}</summary>
              <p className="mt-1.5 text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
      </Section>
    </div>
  )
}
