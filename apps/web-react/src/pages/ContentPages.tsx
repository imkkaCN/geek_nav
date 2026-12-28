'use client'
// base: shadcn/ui + animate-ui motion（页面壳在 components/content/ContentPage）
import ContentPage from '@/components/content/ContentPage'
import ContentDetail from '@/components/content/ContentDetail'
import KnowledgeBase from '@/components/content/KnowledgeBase'

/** 内容四件套路由页（对齐 Vue Prompts/Skills/Notes/TodosView 薄壳） */
export function PromptsPage() { return <ContentPage kind="prompts" /> }
export function SkillsPage() { return <ContentPage kind="skills" /> }
export function NotesPage() { return <KnowledgeBase /> }
export function TodosPage() { return <ContentPage kind="todos" /> }
/** Skill / 提示词详情页（待办卡片展开查看、知识库已有详情页，均不另建） */
export function SkillDetailPage() { return <ContentDetail kind="skills" /> }
export function PromptDetailPage() { return <ContentDetail kind="prompts" /> }
