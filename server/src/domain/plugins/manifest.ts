// 用途：插件清单（minihub-plugin.json）校验、压缩包解析、上传元信息合并（与桌面端插件格式校验同源）。
import { readZipRaw, type RawZipEntry } from './zip.js'

export const PLUGIN_MANIFEST_FILE = 'minihub-plugin.json'
export const MAX_PLUGIN_ZIP_BYTES = 3 * 1024 * 1024
export const MAX_PLUGIN_README_BYTES = 100 * 1024
export const MAX_PLUGIN_ICON_BYTES = 48 * 1024
export const MAX_PLUGIN_CHANGELOG_CHARS = 5000
export const PLUGIN_CATEGORIES = ['agent', 'pcb', 'library', 'drc', 'productivity', 'other'] as const
export const ID_RE = /^[a-z0-9][a-z0-9._-]{1,47}$/
export const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
export const PLUGIN_ICON_MIME: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp'
}

export interface PluginManifest {
  id: string
  name: string
  version: string
  description: string
  author: string
  category: string
  tags: string[]
  entry: string
  icon?: string
  minAppVersion?: string
  homepage?: string
}

export function normalizeZipPath(raw: unknown): string | null {
  const p = String(raw).replace(/\\/g, '/').replace(/^\.\/+/, '')
  if (!p || p.startsWith('/') || /^[A-Za-z]:/.test(p)) return null
  const parts = p.split('/')
  for (const seg of parts) if (!seg || seg === '.' || seg === '..') return null
  return parts.join('/')
}

export function validatePluginManifest(raw: unknown): { ok: true; manifest: PluginManifest } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: '插件清单必须是 JSON 对象' }
  const o = raw as Record<string, unknown>
  const id = typeof o.id === 'string' ? o.id.trim() : ''
  if (!ID_RE.test(id)) return { ok: false, error: 'id 不合法：需要 2~48 位小写字母/数字/._-，且以字母或数字开头' }
  const name = typeof o.name === 'string' ? o.name.trim() : ''
  if (!name || name.length > 60) return { ok: false, error: 'name 必填，且不超过 60 个字符' }
  const version = typeof o.version === 'string' ? o.version.trim() : ''
  if (!VERSION_RE.test(version)) return { ok: false, error: 'version 必须是 x.y.z 形式的版本号（如 1.0.0）' }
  const description = typeof o.description === 'string' ? o.description.trim() : ''
  if (description.length > 500) return { ok: false, error: 'description 不超过 500 个字符' }
  const author = typeof o.author === 'string' ? o.author.trim().slice(0, 60) : ''
  let category = 'other'
  if (typeof o.category === 'string' && o.category.trim()) {
    const c = o.category.trim()
    if (!(PLUGIN_CATEGORIES as readonly string[]).includes(c)) return { ok: false, error: 'category 只能是：' + PLUGIN_CATEGORIES.join(' / ') }
    category = c
  }
  let tags: string[] = []
  if (o.tags !== undefined) {
    if (!Array.isArray(o.tags) || o.tags.some((t) => typeof t !== 'string')) return { ok: false, error: 'tags 必须是字符串数组' }
    tags = [...new Set((o.tags as string[]).map((t) => t.trim()).filter(Boolean))]
    if (tags.length > 8) return { ok: false, error: 'tags 最多 8 个' }
    if (tags.some((t) => t.length > 20)) return { ok: false, error: '单个 tag 不超过 20 个字符' }
  }
  let entry = 'src/index.js'
  if (o.entry !== undefined) {
    if (typeof o.entry !== 'string' || !o.entry.trim()) return { ok: false, error: 'entry 必须是文件路径字符串' }
    const norm = normalizeZipPath(o.entry.trim())
    if (!norm) return { ok: false, error: 'entry 路径不合法' }
    entry = norm
  }
  if (!/\.(js|mjs|cjs)$/i.test(entry)) return { ok: false, error: 'entry 必须是 .js / .mjs / .cjs 文件' }
  const manifest: PluginManifest = { id, name, version, description, author, category, tags, entry }
  if (typeof o.icon === 'string' && o.icon.trim()) {
    const icon = normalizeZipPath(o.icon.trim())
    if (icon && PLUGIN_ICON_MIME[icon.split('.').pop()?.toLowerCase() ?? '']) manifest.icon = icon
  }
  if (typeof o.minAppVersion === 'string' && o.minAppVersion.trim()) manifest.minAppVersion = o.minAppVersion.trim().slice(0, 20)
  if (typeof o.homepage === 'string' && /^https?:\/\//i.test(o.homepage.trim())) manifest.homepage = o.homepage.trim().slice(0, 300)
  return { ok: true, manifest }
}

export function checkEntrySyntax(source: string): string | null {
  try {
    // 与服务端路由无关：只编译不执行，用于提前拦截入口文件的语法错误
    new Function('module', 'exports', 'ctx', 'console', source)
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

export interface ParsedPluginZip {
  manifest: PluginManifest
  files: Record<string, Buffer>
  fileNames: string[]
  fileCount: number
  totalSize: number
  readme: string
  iconDataUrl: string | null
  entrySource: string
}

export function parsePluginZip(buf: Buffer): ParsedPluginZip {
  if (buf.length > MAX_PLUGIN_ZIP_BYTES) throw new Error('插件压缩包不能超过 3MB')
  const entries = readZipRaw(buf)
  const manifestEntries = entries
    .filter((e) => e.name === PLUGIN_MANIFEST_FILE || e.name.endsWith('/' + PLUGIN_MANIFEST_FILE))
    .sort((a, b) => a.name.split('/').length - b.name.split('/').length)
  if (manifestEntries.length === 0) throw new Error('压缩包里没有 ' + PLUGIN_MANIFEST_FILE + '（插件清单）')
  const manifestPath = manifestEntries[0].name
  const prefix = manifestPath.slice(0, manifestPath.length - PLUGIN_MANIFEST_FILE.length)
  const files: Record<string, Buffer> = {}
  let totalSize = 0
  for (const e of entries) {
    if (prefix && !e.name.startsWith(prefix)) continue
    const rel = e.name.slice(prefix.length)
    if (!rel || rel === PLUGIN_MANIFEST_FILE) continue
    files[rel] = e.data
    totalSize += e.data.length
  }
  let rawManifest: unknown
  try {
    rawManifest = JSON.parse(manifestEntries[0].data.toString('utf8'))
  } catch {
    throw new Error(PLUGIN_MANIFEST_FILE + ' 不是合法的 JSON')
  }
  const checked = validatePluginManifest(rawManifest)
  if (!checked.ok) throw new Error('插件清单有误：' + checked.error)
  const manifest = checked.manifest
  const entryBuf = files[manifest.entry]
  if (!entryBuf) throw new Error('入口文件不存在：' + manifest.entry)
  const entrySource = entryBuf.toString('utf8')
  const syn = checkEntrySyntax(entrySource)
  if (syn) throw new Error('入口文件语法错误：' + syn)
  let readme = ''
  const readmeKey = Object.keys(files).find((k) => k.toLowerCase() === 'readme.md')
  if (readmeKey) readme = files[readmeKey].toString('utf8').slice(0, MAX_PLUGIN_README_BYTES)
  let iconDataUrl: string | null = null
  const iconKey = manifest.icon && files[manifest.icon] ? manifest.icon : undefined
  if (iconKey) {
    const mime = PLUGIN_ICON_MIME[iconKey.split('.').pop()?.toLowerCase() ?? '']
    const data = files[iconKey]
    if (mime && data.length <= MAX_PLUGIN_ICON_BYTES) iconDataUrl = 'data:' + mime + ';base64,' + data.toString('base64')
  }
  return { manifest, files, fileNames: Object.keys(files).sort(), fileCount: Object.keys(files).length, totalSize, readme, iconDataUrl, entrySource }
}

/** 比较两个 x.y.z(-pre) 版本号：a>b 返回 1，a<b 返回 -1，相等 0。 */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string): { nums: number[]; pre: string } => {
    const [core, pre = ''] = v.split('-', 2)
    const nums = core.split('.').map((x) => Number(x) || 0)
    while (nums.length < 3) nums.push(0)
    return { nums, pre }
  }
  const x = parse(a)
  const y = parse(b)
  for (let i = 0; i < 3; i++) {
    if (x.nums[i] !== y.nums[i]) return x.nums[i] > y.nums[i] ? 1 : -1
  }
  if (x.pre === y.pre) return 0
  if (!x.pre) return 1
  if (!y.pre) return -1
  return x.pre > y.pre ? 1 : -1
}

export { type RawZipEntry }
