// 用途：加载 skills/<name>/SKILL.md（frontmatter + Markdown 正文），提供索引与按需查询。
import fs from 'node:fs'
import path from 'node:path'
import { config } from '../config/env.js'

export interface Skill {
  name: string
  description: string
  version: string
  tools: string[]
  body: string
}

let cache: Skill[] | null = null

function parseSkill(file: string): Skill | null {
  try {
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    const m = /^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/.exec(raw)
    if (!m) return null
    const meta: Record<string, string> = {}
    for (const line of m[1].split(/\r?\n/)) {
      const idx = line.indexOf(':')
      if (idx <= 0) continue
      meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim()
    }
    const name = meta.name
    const description = meta.description
    if (!name || !description) return null
    const tools = (meta.tools || '')
      .replace(/^\[|\]$/g, '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    return {
      name,
      description,
      version: meta.version || '1',
      tools,
      body: (m[2] || '').trim()
    }
  } catch {
    return null
  }
}

export function getSkills(): Skill[] {
  if (cache) return cache
  const out: Skill[] = []
  try {
    for (const entry of fs.readdirSync(config.skillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const file = path.join(config.skillsDir, entry.name, 'SKILL.md')
      if (!fs.existsSync(file)) continue
      const skill = parseSkill(file)
      if (skill) out.push(skill)
    }
  } catch {
    // skills 目录缺失时允许空列表启动
  }
  out.sort((a, b) => a.name.localeCompare(b.name))
  cache = out
  return out
}

export function findSkill(name: string): Skill | undefined {
  const key = String(name || '').trim().toLowerCase()
  return getSkills().find((s) => s.name.toLowerCase() === key)
}

export function skillsIndexText(): string {
  const list = getSkills()
  if (!list.length) return ''
  return list.map((s) => `- ${s.name}：${s.description}`).join('\n')
}

export function skillsListOut(): Record<string, unknown> {
  return {
    skills: getSkills().map((s) => ({
      name: s.name,
      description: s.description,
      version: s.version,
      tools: s.tools
    }))
  }
}
