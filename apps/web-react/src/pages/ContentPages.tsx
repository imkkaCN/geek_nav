'use client'
// base: shadcn/ui + animate-ui motion（页面壳在 components/content/ContentPage）
import ContentPage from '@/components/content/ContentPage'
import KnowledgeBase from '@/components/content/KnowledgeBase'

/** 内容四件套路由页（对齐 Vue Prompts/Skills/Notes/TodosView 薄壳） */
export function PromptsPage() { return <ContentPage kind="prompts" /> }
export function SkillsPage() { return <ContentPage kind="skills" /> }
export function NotesPage() { return <KnowledgeBase /> }
export function TodosPage() { return <ContentPage kind="todos" /> }
