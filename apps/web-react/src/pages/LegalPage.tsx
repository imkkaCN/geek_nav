'use client'
// 合规页面：隐私政策 / 用户协议 / 免责声明（公开可读，页脚与登录卡入口）。
// 本站为自托管部署，运营者是部署本站的管理员；联系方式由管理员在站点设置配置，
// 未配置时页面明示，不编造。中文与英文全文，其余语言显示英文版（data-no-i18n 防 DOM 翻译层改写法律文本）。
import { Link } from 'react-router'
import { useLocale } from '@/lib/i18n'
import { useSettingsStore } from '@/stores/settings'
import { cn } from '@/lib/utils'

export type LegalKind = 'privacy' | 'terms' | 'disclaimer'

const UPDATED = '2026-12-25'

interface Section { h: string; p: string[] }
interface Doc { title: string; intro: string; sections: Section[] }

const DOCS: Record<'zh' | 'en', Record<LegalKind, Doc>> = {
  zh: {
    privacy: {
      title: '隐私政策',
      intro: '本站是自托管的导航与运维面板，由部署本站的管理员运营。本政策说明本站收集哪些信息、如何使用与保存，以及你如何行使相关权利。',
      sections: [
        { h: '我们收集的信息', p: [
          '账号信息：注册时填写的用户名、邮箱（可选）、昵称与头像；密码只保存不可逆的哈希值，本站无法查看你的明文密码。',
          '你主动保存的内容：导航分组与链接、文件夹、提示词、Skill、备忘、待办、壁纸与个人偏好（主题、布局、语言等）。',
          '服务器与监控数据：你添加的服务器配置、Agent 上报的性能指标、Docker 容器与服务监控的检查结果、告警通道与绑定规则。SSH 凭据、Agent 密钥等敏感信息加密保存，不会明文展示或随备份导出。',
          '运行日志：登录与关键写操作（启停、部署、终端开关等）的审计记录，以及为保障安全与排障所需的技术日志（如 IP 地址、访问时间、浏览器信息）。',
          '本地存储：浏览器 localStorage 保存主题、语言、布局等偏好；登录状态通过必要的 Cookie 维持。本站不使用广告或跨站追踪 Cookie。',
        ] },
        { h: '信息如何使用', p: [
          '仅用于提供本站功能：登录与身份识别、展示你的导航与内容、服务器监控与告警通知、安全防护与故障排查。',
          '我们不会出售你的个人信息，也不会将其用于广告投放。',
        ] },
        { h: '第三方服务', p: [
          '本站可能调用以下第三方服务，调用时对方会收到必要的请求信息（如你的 IP 地址）：邮箱验证码发送服务、Google 登录（仅当你选择使用时）、天气与每日一言接口、链接图标获取服务，以及你自行配置的告警通道（Bark、Telegram、Webhook、邮件）。',
          '这些服务由其各自的隐私政策约束；你可以不使用相关功能，或在设置中关闭（如每日一言）。',
        ] },
        { h: '数据保存与安全', p: [
          '数据保存在部署者自有的服务器与数据库中；监控历史按保留策略定期清理或降采样。',
          '我们采取加密存储凭据、访问隔离（私有数据仅本人可见，管理员亦无特权查看你的服务器与个人内容）等措施，但任何系统都无法保证绝对安全，请妥善保管账号与服务器凭据。',
        ] },
        { h: '你的权利', p: [
          '你可以在个人中心查看、修改资料与偏好，导出自己的数据（不含凭据），删除自己保存的内容与服务器配置。',
          '如需注销账号、删除全部个人数据，或对本政策有疑问，请通过下方联系方式联系本站管理员；管理员核实身份后会及时处理。',
        ] },
        { h: '未成年人', p: ['本站主要面向具备完全民事行为能力的用户。未成年人应在监护人指导下使用，并避免提交不必要的个人信息。'] },
        { h: '政策更新', p: ['本政策可能随功能变化更新，更新后在本页公布并标注日期；重大变更会以站内可见方式提示。继续使用本站即视为接受更新后的政策。'] },
      ],
    },
    terms: {
      title: '用户协议',
      intro: '欢迎使用本站。本站为自托管的导航与运维面板，注册、登录或继续使用本站，即表示你已阅读并同意本协议与《隐私政策》。',
      sections: [
        { h: '账号', p: [
          '请使用真实、有效的信息注册，并妥善保管账号与密码；账号下的操作视为你本人的行为。',
          '第一个注册的用户自动成为管理员；管理员可管理公共内容与用户账号。',
          '发现账号被盗用或异常，请立即修改密码并联系管理员。',
        ] },
        { h: '使用规范', p: [
          '不得利用本站从事违法违规活动，不得保存、传播违法、侵权或危害他人权益的内容与链接。',
          '不得攻击、干扰本站或其他用户的正常使用，不得绕过权限访问他人的私有数据与服务器。',
          '公共资源由管理员维护，普通用户不可修改或删除，但可选择对自己隐藏。',
          '你只能添加与管理自己有权管理的服务器；通过本站对服务器执行的启停、部署、终端等操作，后果由你自行承担。',
        ] },
        { h: '你的内容与数据', p: [
          '你保存的导航、提示词、备忘等内容归你所有；你授权本站为提供服务所必需的存储与展示。',
          '请自行备份重要数据；因设备故障、误操作等原因导致的数据丢失，本站不承担赔偿责任，但会尽力协助恢复。',
        ] },
        { h: '服务变更与中断', p: [
          '本站按「现状」提供，管理员可调整、暂停或终止部分功能；计划内维护会尽量提前提示。',
          '因不可抗力、网络或第三方服务原因造成的中断，本站不承担责任。',
        ] },
        { h: '违规处理', p: ['违反本协议的，管理员可视情节采取提醒、限制功能、删除违规内容、封禁或删除账号等措施；涉嫌违法的，依法配合有关部门处理。'] },
        { h: '协议更新', p: ['本协议可能更新，更新后在本页公布并标注日期。继续使用本站即视为接受更新后的协议；如不同意，请停止使用并联系管理员注销账号。'] },
      ],
    },
    disclaimer: {
      title: '免责声明',
      intro: '使用本站前请阅读以下声明。',
      sections: [
        { h: '外部链接', p: [
          '本站导航中收录的外部网站链接仅为方便访问，其内容、可用性与安全性由目标网站负责，本站不对其作任何保证。访问外部网站时请自行判断风险，并遵守其规则。',
          '如发现链接指向违法、侵权或有害内容，请通过下方联系方式告知管理员，我们会及时核查处理。',
        ] },
        { h: '运维操作风险', p: [
          'Docker 启停、Compose 部署、终端命令、服务器配置等操作可能影响你的服务可用性与数据安全。执行前请确认目标与命令无误并做好备份；因操作失误造成的损失由操作者自行承担。',
          'Agent 与 SSH 连接仅用于你授权范围内的监控与管理；请勿将 Agent 密钥、SSH 凭据泄露给他人，泄露后请立即在个人中心轮换密钥或删除服务器配置使旧密钥失效。',
        ] },
        { h: '数据与可用性', p: [
          '监控数据、服务状态、天气、一言等信息来自你的服务器上报或第三方接口，可能存在延迟或误差，仅供参考，不构成任何承诺。',
          '本站不保证服务不间断、无错误；请勿将本站作为唯一的数据备份或关键业务的唯一监控手段。',
        ] },
        { h: '知识产权', p: [
          '本站软件本身的权利归其作者所有，按其开源许可（如有）使用；页脚的 GeekNav 与作者主页链接为署名，请勿移除。',
          '你保存的内容与链接如涉及第三方权利，请确保已获授权；侵权责任由提交者承担。',
        ] },
      ],
    },
  },
  en: {
    privacy: {
      title: 'Privacy Policy',
      intro: 'This site is a self-hosted navigation and ops panel operated by the administrator who deployed it. This policy explains what information is collected, how it is used and stored, and your rights.',
      sections: [
        { h: 'Information we collect', p: [
          'Account information: username, optional email, nickname and avatar provided at registration. Passwords are stored only as irreversible hashes.',
          'Content you save: navigation groups and links, folders, prompts, skills, notes, todos, wallpapers and preferences (theme, layout, language, etc.).',
          'Server and monitoring data: servers you add, metrics reported by the agent, Docker and service-monitor results, alert channels and bindings. Sensitive credentials (SSH secrets, agent keys) are stored encrypted and are never shown in plain text or included in backups.',
          'Operational logs: audit records of sign-ins and key write actions (start/stop, deploys, terminal sessions) and technical logs needed for security and troubleshooting (such as IP address, access time, browser info).',
          'Local storage: your browser localStorage keeps theme, language and layout preferences; a strictly necessary cookie maintains your session. No advertising or cross-site tracking cookies are used.',
        ] },
        { h: 'How information is used', p: [
          'Only to provide the service: authentication, showing your navigation and content, monitoring and alerts, security and troubleshooting.',
          'We do not sell your personal information or use it for advertising.',
        ] },
        { h: 'Third-party services', p: [
          'The site may call third-party services, which receive necessary request data (such as your IP address): email-code delivery, Google sign-in (only if you choose it), weather and daily-quote APIs, link-icon fetching, and alert channels you configure (Bark, Telegram, webhooks, email).',
          'Those services are governed by their own privacy policies. You may avoid the related features or turn them off in settings (e.g. the daily quote).',
        ] },
        { h: 'Storage and security', p: [
          'Data is stored on the operator’s own server and database; monitoring history is cleaned up or downsampled per retention settings.',
          'Credentials are encrypted and private data is visible only to you (administrators have no privilege over your servers or personal content). No system is absolutely secure, so please protect your account and server credentials.',
        ] },
        { h: 'Your rights', p: [
          'You can view and edit your profile and preferences, export your data (excluding credentials), and delete your content and server configurations in the profile center.',
          'To close your account, delete all personal data, or ask about this policy, contact the site administrator below; requests are handled after identity verification.',
        ] },
        { h: 'Minors', p: ['This site is intended for users with full civil capacity. Minors should use it under guardian guidance and avoid submitting unnecessary personal information.'] },
        { h: 'Policy updates', p: ['This policy may change with the product. Updates are posted here with a date; material changes are announced visibly on the site. Continued use means acceptance of the updated policy.'] },
      ],
    },
    terms: {
      title: 'Terms of Service',
      intro: 'Welcome. This site is a self-hosted navigation and ops panel. By registering, signing in, or continuing to use it, you agree to these terms and the Privacy Policy.',
      sections: [
        { h: 'Accounts', p: [
          'Register with accurate information and keep your credentials safe; actions under your account are deemed yours.',
          'The first registered user becomes the administrator, who may manage public content and user accounts.',
          'If your account is compromised, change your password immediately and contact the administrator.',
        ] },
        { h: 'Acceptable use', p: [
          'Do not use this site for unlawful activities, or store or distribute unlawful, infringing, or harmful content or links.',
          'Do not attack or disrupt the site or other users, or bypass permissions to access others’ private data or servers.',
          'Public resources are maintained by administrators; regular users cannot edit or delete them, but may hide them for themselves.',
          'Only add and manage servers you are authorized to manage. You bear the consequences of start/stop, deploy, and terminal operations performed through this site.',
        ] },
        { h: 'Your content and data', p: [
          'Content you save (navigation, prompts, notes, etc.) remains yours; you grant the site the storage and display rights needed to provide the service.',
          'Back up important data yourself. The site is not liable for data loss caused by device failure or user error, but will assist recovery where possible.',
        ] },
        { h: 'Changes and interruptions', p: [
          'The service is provided “as is”. The administrator may adjust, suspend, or discontinue features, with notice where practical.',
          'The site is not liable for interruptions caused by force majeure, networks, or third-party services.',
        ] },
        { h: 'Enforcement', p: ['Violations may result in warnings, feature restrictions, content removal, or account suspension/deletion. Suspected illegal activity will be handled with the competent authorities as required by law.'] },
        { h: 'Term updates', p: ['These terms may change; updates are posted here with a date. Continued use means acceptance. If you disagree, stop using the site and contact the administrator to close your account.'] },
      ],
    },
    disclaimer: {
      title: 'Disclaimer',
      intro: 'Please read the following before using this site.',
      sections: [
        { h: 'External links', p: [
          'External links in the navigation are provided for convenience only. Their content, availability, and safety are the responsibility of the target sites, and no guarantee is made. Judge risks yourself and follow their rules.',
          'If a link points to unlawful, infringing, or harmful content, notify the administrator below and we will review it promptly.',
        ] },
        { h: 'Ops risks', p: [
          'Docker start/stop, Compose deploys, terminal commands, and server configuration can affect availability and data safety. Verify targets and commands and keep backups first; losses from operator error are borne by the operator.',
          'Agent and SSH connections are used only for monitoring and management within your authorization. Never share agent keys or SSH credentials; if leaked, rotate the key or delete the server configuration immediately to invalidate the old key.',
        ] },
        { h: 'Data and availability', p: [
          'Monitoring data, service status, weather, and daily quotes come from your servers or third-party APIs and may be delayed or inaccurate. They are for reference only and constitute no commitment.',
          'Uninterrupted, error-free service is not guaranteed. Do not rely on this site as your only backup or sole monitoring for critical workloads.',
        ] },
        { h: 'Intellectual property', p: [
          'Rights in the GeekNav software belong to its author and are governed by its open-source license (if any). The GeekNav and author-homepage footer links are attribution and must not be removed.',
          'Ensure you are authorized for content and links you save that involve third-party rights; infringing submissions are the submitter’s responsibility.',
        ] },
      ],
    },
  },
}

const NAV: Array<{ kind: LegalKind; zh: string; en: string; path: string }> = [
  { kind: 'privacy', zh: '隐私政策', en: 'Privacy Policy', path: '/privacy' },
  { kind: 'terms', zh: '用户协议', en: 'Terms of Service', path: '/terms' },
  { kind: 'disclaimer', zh: '免责声明', en: 'Disclaimer', path: '/disclaimer' },
]

export default function LegalPage({ kind }: { kind: LegalKind }) {
  const locale = useLocale()
  const lang = locale === 'zh' ? 'zh' : 'en'
  const doc = DOCS[lang][kind]
  const contactEmail = useSettingsStore((s) => s.contactEmail)
  const contactUrl = useSettingsStore((s) => s.contactUrl)
  const hasContact = !!(contactEmail || contactUrl)
  return (
    <main className="page mx-auto flex max-w-[1220px] flex-col gap-3" data-no-i18n>
      <header>
        <h1 className="text-[26px] font-bold tracking-[-0.01em]">{lang === 'zh' ? '法律与隐私' : 'Legal & Privacy'}</h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">
          {lang === 'zh' ? `更新于 ${UPDATED}` : `Last updated: ${UPDATED}`}
        </p>
      </header>
      <nav aria-label={lang === 'zh' ? '合规页面' : 'Legal pages'}
        className="mx-auto flex w-fit max-w-full flex-wrap justify-center gap-1 rounded-md border border-border bg-card p-1">
        {NAV.map((n) => (
          <Link key={n.kind} to={n.path} aria-current={n.kind === kind ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-10 items-center rounded-md px-4 text-[13.5px] whitespace-nowrap transition-colors',
              n.kind === kind
                ? 'bg-foreground font-semibold text-background'
                : 'text-muted-foreground hover:text-foreground',
            )}>
            {lang === 'zh' ? n.zh : n.en}
          </Link>
        ))}
      </nav>
      <article className="mx-auto flex w-full max-w-[760px] flex-col gap-5 py-2">
        <header>
          <h2 className="text-[20px] font-bold tracking-[-0.01em]">{doc.title}</h2>
          <p className="mt-1 text-[12.5px] text-faint">
            {lang === 'zh' ? `更新日期：${UPDATED}` : `Last updated: ${UPDATED}`}
          </p>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">{doc.intro}</p>
        </header>
        {doc.sections.map((s) => (
          <section key={s.h}>
            <h2 className="text-[15px] font-semibold">{s.h}</h2>
            {s.p.map((p, i) => (
              <p key={i} className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">{p}</p>
            ))}
          </section>
        ))}
        <section>
          <h2 className="text-[15px] font-semibold">{lang === 'zh' ? '联系我们' : 'Contact us'}</h2>
          {hasContact ? (
            <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] leading-relaxed text-muted-foreground">
              {contactEmail && (
                <a href={`mailto:${contactEmail}`} className="text-foreground underline underline-offset-4">{contactEmail}</a>
              )}
              {contactUrl && (
                <a href={contactUrl} target="_blank" rel="noopener" className="break-all text-foreground underline underline-offset-4">{contactUrl}</a>
              )}
            </p>
          ) : (
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">
              {lang === 'zh'
                ? '本站管理员尚未配置联系方式。如需联系，请通过页脚链接或你已知的管理员联系渠道反馈。'
                : 'The site administrator has not configured contact details yet. Please reach out via the footer links or a channel you already know.'}
            </p>
          )}
        </section>
      </article>
    </main>
  )
}
