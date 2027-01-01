// 用途：插件仓库数据层：市场/我的/详情/下载计数，上传（同用户同 plugin_key 覆盖更新）、修改介绍、发布新版本、删除。
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { connExecute, connQuery, execute, nowUtcSql, parseJsonSafe, query, sqlDateToMs, withTransaction } from '../../db/pool.js'
import { ApiError } from '../../errors.js'
import {
  MAX_PLUGIN_CHANGELOG_CHARS,
  MAX_PLUGIN_ICON_BYTES,
  MAX_PLUGIN_README_BYTES,
  MAX_PLUGIN_ZIP_BYTES,
  PLUGIN_CATEGORIES,
  VERSION_RE,
  compareVersions,
  parsePluginZip,
  validatePluginManifest,
  type PluginManifest
} from './manifest.js'

const SUMMARY_COLS =
  'id, user_id, plugin_key, name, version, description, author, category, tags, homepage, icon_data_url, downloads, visibility, zip_size, created_at, updated_at'

export interface PluginUploadInput {
  zip: Buffer
  visibility?: unknown
  name?: unknown
  version?: unknown
  description?: unknown
  category?: unknown
  tags?: unknown
  readme?: unknown
  homepage?: unknown
  changelog?: unknown
}

export interface PluginPatchInput {
  name?: unknown
  description?: unknown
  category?: unknown
  tags?: unknown
  readme?: unknown
  homepage?: unknown
  visibility?: unknown
}

export function decodePluginZip(raw: unknown): Buffer {
  if (typeof raw !== 'string' || !raw.trim()) throw new ApiError(400, '缺少插件压缩包（zip，base64）', 'PLUGIN_ZIP_MISSING')
  let buf: Buffer
  try {
    buf = Buffer.from(raw, 'base64')
  } catch {
    throw new ApiError(400, '插件压缩包不是合法的 base64', 'PLUGIN_ZIP_INVALID')
  }
  if (!buf.length) throw new ApiError(400, '插件压缩包为空', 'PLUGIN_ZIP_INVALID')
  if (buf.length > MAX_PLUGIN_ZIP_BYTES) throw new ApiError(413, '插件压缩包不能超过 3MB', 'PLUGIN_ZIP_TOO_LARGE')
  return buf
}

function splitTags(v: unknown): string[] {
  return String(v || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
}

function normalizeTags(v: unknown): string[] {
  let list: unknown[]
  if (Array.isArray(v)) list = v
  else if (typeof v === 'string') list = v.split(',')
  else throw new ApiError(400, 'tags 必须是字符串数组', 'PLUGIN_TAGS_INVALID')
  const tags = [...new Set(list.map((t) => (typeof t === 'string' ? t.trim() : '')).filter(Boolean))]
  if (tags.some((t) => t.length > 20)) throw new ApiError(400, '单个 tag 不超过 20 个字符', 'PLUGIN_TAGS_INVALID')
  if (tags.length > 8) throw new ApiError(400, 'tags 最多 8 个', 'PLUGIN_TAGS_INVALID')
  if (tags.join(',').length > 255) throw new ApiError(400, 'tags 总长度过长', 'PLUGIN_TAGS_INVALID')
  return tags
}

function normalizeVisibility(v: unknown, fallback: 'public' | 'private'): 'public' | 'private' {
  if (v === 'public') return 'public'
  if (v === 'private') return 'private'
  if (v === undefined || v === null || v === '') return fallback
  throw new ApiError(400, 'visibility 只能是 public 或 private', 'PLUGIN_VISIBILITY_INVALID')
}

function normalizeHomepage(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) return ''
  if (!/^https?:\/\//i.test(s)) throw new ApiError(400, 'homepage 必须是以 http:// 或 https:// 开头的链接', 'PLUGIN_HOMEPAGE_INVALID')
  if (s.length > 300) throw new ApiError(400, 'homepage 不超过 300 个字符', 'PLUGIN_HOMEPAGE_INVALID')
  return s
}

function normalizeCategory(v: unknown, fallback = 'other'): string {
  if (v === undefined || v === null || v === '') return fallback
  const c = String(v).trim()
  if (!(PLUGIN_CATEGORIES as readonly string[]).includes(c)) {
    throw new ApiError(400, 'category 只能是：' + PLUGIN_CATEGORIES.join(' / '), 'PLUGIN_CATEGORY_INVALID')
  }
  return c
}

function normalizeChangelog(v: unknown): string {
  return typeof v === 'string' ? v.trim().slice(0, MAX_PLUGIN_CHANGELOG_CHARS) : ''
}

export function pluginSummaryOut(r: RowDataPacket, uid: number): Record<string, unknown> {
  return {
    id: Number(r.id),
    pluginKey: String(r.plugin_key),
    name: String(r.name),
    version: String(r.version),
    description: String(r.description || ''),
    author: String(r.author || ''),
    category: String(r.category || 'other'),
    tags: splitTags(r.tags),
    iconDataUrl: r.icon_data_url ? String(r.icon_data_url) : null,
    downloads: Number(r.downloads || 0),
    visibility: String(r.visibility || 'private'),
    mine: Number(r.user_id) === uid,
    createdAt: sqlDateToMs(r.created_at),
    updatedAt: sqlDateToMs(r.updated_at),
    zipSize: Number(r.zip_size || 0)
  }
}

function versionOut(r: RowDataPacket): Record<string, unknown> {
  return {
    id: Number(r.id),
    version: String(r.version),
    changelog: r.changelog ? String(r.changelog) : '',
    zipSize: Number(r.zip_size || 0),
    createdAt: sqlDateToMs(r.created_at)
  }
}

function parseId(raw: unknown): number {
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(404, '插件不存在')
  return n
}

async function userName(uid: number): Promise<string> {
  const rows = await query<RowDataPacket[]>('SELECT username FROM mh_users WHERE id = ? LIMIT 1', [uid])
  return rows.length ? String(rows[0].username || '') : ''
}

/** 插件市场：公开插件列表，可按关键字 / 分类过滤，按最近更新 / 下载量 / 名称排序。 */
export async function listMarketPlugins(uid: number, q: string, category: string, sort: string): Promise<Record<string, unknown>[]> {
  const where: string[] = ["visibility = 'public'"]
  const params: unknown[] = []
  if (category && category !== 'all' && (PLUGIN_CATEGORIES as readonly string[]).includes(category)) {
    where.push('category = ?')
    params.push(category)
  }
  const kw = q.trim().toLowerCase()
  if (kw) {
    where.push('(LOWER(name) LIKE ? OR LOWER(description) LIKE ? OR LOWER(author) LIKE ? OR LOWER(tags) LIKE ? OR LOWER(plugin_key) LIKE ?)')
    const like = '%' + kw.replace(/[\\%_]/g, (m) => '\\' + m) + '%'
    params.push(like, like, like, like, like)
  }
  const order = sort === 'downloads' ? 'downloads DESC, updated_at DESC, id DESC' : sort === 'name' ? 'name ASC, id ASC' : 'updated_at DESC, id DESC'
  const rows = await query<RowDataPacket[]>('SELECT ' + SUMMARY_COLS + ' FROM mh_plugins WHERE ' + where.join(' AND ') + ' ORDER BY ' + order + ' LIMIT 300', params)
  return rows.map((r) => pluginSummaryOut(r, uid))
}

/** 我的云端插件（含私有）。 */
export async function listMyPlugins(uid: number): Promise<Record<string, unknown>[]> {
  const rows = await query<RowDataPacket[]>('SELECT ' + SUMMARY_COLS + ' FROM mh_plugins WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 300', [uid])
  return rows.map((r) => pluginSummaryOut(r, uid))
}

async function detailFromRow(row: RowDataPacket, uid: number): Promise<Record<string, unknown>> {
  const versions = await query<RowDataPacket[]>('SELECT id, version, zip_size, changelog, created_at FROM mh_plugin_versions WHERE plugin_id = ? ORDER BY created_at DESC, id DESC', [row.id])
  const manifest = parseJsonSafe<Record<string, unknown>>(row.manifest_json, {})
  return {
    ...pluginSummaryOut(row, uid),
    homepage: row.homepage ? String(row.homepage) : '',
    manifest,
    readme: row.readme ? String(row.readme) : '',
    versions: versions.map(versionOut)
  }
}

/** 插件详情：公开插件所有人可见；私有插件只对作者可见。 */
export async function getPluginDetail(uid: number, rawId: unknown): Promise<Record<string, unknown>> {
  const id = parseId(rawId)
  const rows = await query<RowDataPacket[]>('SELECT * FROM mh_plugins WHERE id = ? LIMIT 1', [id])
  if (!rows.length) throw new ApiError(404, '插件不存在', 'PLUGIN_NOT_FOUND')
  const row = rows[0]
  if (row.visibility !== 'public' && Number(row.user_id) !== uid) throw new ApiError(404, '插件不存在', 'PLUGIN_NOT_FOUND')
  return detailFromRow(row, uid)
}

/** 下载插件：返回 zip（base64）、清单与可见性，并把下载计数 +1（作者本人下载也计）。 */
export async function downloadPlugin(uid: number, rawId: unknown): Promise<Record<string, unknown>> {
  const id = parseId(rawId)
  const rows = await query<RowDataPacket[]>('SELECT id, user_id, visibility, manifest_json, zip FROM mh_plugins WHERE id = ? LIMIT 1', [id])
  if (!rows.length) throw new ApiError(404, '插件不存在', 'PLUGIN_NOT_FOUND')
  const row = rows[0]
  if (row.visibility !== 'public' && Number(row.user_id) !== uid) throw new ApiError(404, '插件不存在', 'PLUGIN_NOT_FOUND')
  await execute('UPDATE mh_plugins SET downloads = downloads + 1 WHERE id = ?', [id])
  const zip = Buffer.isBuffer(row.zip) ? row.zip : Buffer.from(row.zip || '')
  return {
    zip: zip.toString('base64'),
    manifest: parseJsonSafe<Record<string, unknown>>(row.manifest_json, {}),
    visibility: String(row.visibility || 'private')
  }
}

/** 合并上传时附带的展示字段（覆盖清单里的同名字段），并校验最终清单。 */
function mergeUploadManifest(parsed: ReturnType<typeof parsePluginZip>, input: PluginUploadInput, fallbackAuthor: string): PluginManifest {
  const m: PluginManifest = { ...parsed.manifest }
  if (!m.author && fallbackAuthor) m.author = fallbackAuthor.slice(0, 60)
  if (input.name !== undefined) {
    const name = String(input.name).trim()
    if (!name || name.length > 60) throw new ApiError(400, 'name 必填，且不超过 60 个字符', 'PLUGIN_NAME_INVALID')
    m.name = name
  }
  if (input.version !== undefined && String(input.version).trim()) {
    const v = String(input.version).trim()
    if (!VERSION_RE.test(v)) throw new ApiError(400, 'version 必须是 x.y.z 形式的版本号（如 1.0.0）', 'PLUGIN_VERSION_INVALID')
    m.version = v
  }
  if (input.description !== undefined) {
    const d = String(input.description).trim()
    if (d.length > 500) throw new ApiError(400, 'description 不超过 500 个字符', 'PLUGIN_DESC_INVALID')
    m.description = d
  }
  if (input.category !== undefined) m.category = normalizeCategory(input.category, m.category)
  if (input.tags !== undefined) m.tags = normalizeTags(input.tags)
  if (input.homepage !== undefined) {
    const hp = normalizeHomepage(input.homepage)
    if (hp) m.homepage = hp
    else delete m.homepage
  }
  const checked = validatePluginManifest(m)
  if (!checked.ok) throw new ApiError(400, '插件清单有误：' + checked.error, 'PLUGIN_MANIFEST_INVALID')
  return checked.manifest
}

async function assertPublicKeyFree(conn: PoolConnection, pluginKey: string, uid: number, excludeId = 0): Promise<void> {
  const rows = await connQuery<RowDataPacket[]>(
    conn,
    "SELECT id FROM mh_plugins WHERE plugin_key = ? AND visibility = 'public' AND user_id <> ? AND id <> ? LIMIT 1",
    [pluginKey, uid, excludeId]
  )
  if (rows.length) throw new ApiError(409, '该插件 ID 已被其他作者发布到插件市场：' + pluginKey, 'PLUGIN_KEY_TAKEN')
}

/** 上传插件：同一用户同一 plugin_key 覆盖更新（保留下载量与创作时间），并记录版本历史。 */
export async function uploadPlugin(uid: number, input: PluginUploadInput): Promise<Record<string, unknown>> {
  const buf = input.zip
  let parsed: ReturnType<typeof parsePluginZip>
  try {
    parsed = parsePluginZip(buf)
  } catch (e) {
    throw new ApiError(400, e instanceof Error ? e.message : String(e), 'PLUGIN_ZIP_INVALID')
  }
  const visibility = normalizeVisibility(input.visibility, 'private')
  const uname = await userName(uid)
  const manifest = mergeUploadManifest(parsed, input, uname)
  const author = manifest.author || uname
  const readme = input.readme !== undefined ? String(input.readme).slice(0, MAX_PLUGIN_README_BYTES) : parsed.readme
  const changelog = normalizeChangelog(input.changelog)
  const homepage = manifest.homepage || ''
  const tagsText = manifest.tags.join(',')
  const manifestJson = JSON.stringify(manifest)
  const result = await withTransaction(async (conn) => {
    const existing = await connQuery<RowDataPacket[]>(conn, 'SELECT * FROM mh_plugins WHERE user_id = ? AND plugin_key = ? FOR UPDATE', [uid, manifest.id])
    if (visibility === 'public') await assertPublicKeyFree(conn, manifest.id, uid)
    const now = nowUtcSql()
    let id: number
    let updated: boolean
    if (!existing.length) {
      const res = await connExecute(
        conn,
        'INSERT INTO mh_plugins (user_id, plugin_key, name, version, description, author, category, tags, homepage, manifest_json, readme, icon_data_url, visibility, downloads, zip, zip_size, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?)',
        [uid, manifest.id, manifest.name, manifest.version, manifest.description, author, manifest.category, tagsText, homepage, manifestJson, readme, parsed.iconDataUrl, visibility, buf, buf.length, now, now]
      )
      id = Number(res.insertId)
      updated = false
    } else {
      id = Number(existing[0].id)
      updated = true
      await connExecute(
        conn,
        'UPDATE mh_plugins SET name = ?, version = ?, description = ?, author = ?, category = ?, tags = ?, homepage = ?, manifest_json = ?, readme = ?, icon_data_url = ?, visibility = ?, zip = ?, zip_size = ?, updated_at = ? WHERE id = ?',
        [manifest.name, manifest.version, manifest.description, author, manifest.category, tagsText, homepage, manifestJson, readme, parsed.iconDataUrl, visibility, buf, buf.length, now, id]
      )
    }
    // 版本历史：版本号相同→覆盖当前版本记录；版本号不同→新增一条
    const ver = await connQuery<RowDataPacket[]>(conn, 'SELECT id FROM mh_plugin_versions WHERE plugin_id = ? AND version = ? ORDER BY id DESC LIMIT 1', [id, manifest.version])
    if (ver.length) {
      await connExecute(conn, 'UPDATE mh_plugin_versions SET zip = ?, zip_size = ?, changelog = COALESCE(NULLIF(?, \'\'), changelog), created_at = ? WHERE id = ?', [buf, buf.length, changelog, now, ver[0].id])
    } else {
      await connExecute(conn, 'INSERT INTO mh_plugin_versions (plugin_id, version, zip, zip_size, changelog, created_at) VALUES (?,?,?,?,?,?)', [id, manifest.version, buf, buf.length, changelog, now])
    }
    return { id, updated }
  })
  const rows = await query<RowDataPacket[]>('SELECT * FROM mh_plugins WHERE id = ? LIMIT 1', [result.id])
  return { plugin: await detailFromRow(rows[0], uid), updated: result.updated }
}

/** 修改插件展示信息与可见性（仅作者本人）。 */
export async function patchPlugin(uid: number, rawId: unknown, patch: PluginPatchInput): Promise<Record<string, unknown>> {
  const id = parseId(rawId)
  await withTransaction(async (conn) => {
    const rows = await connQuery<RowDataPacket[]>(conn, 'SELECT * FROM mh_plugins WHERE id = ? FOR UPDATE', [id])
    if (!rows.length) throw new ApiError(404, '插件不存在', 'PLUGIN_NOT_FOUND')
    const row = rows[0]
    if (Number(row.user_id) !== uid) throw new ApiError(403, '只有插件作者可以修改这个插件', 'PLUGIN_NOT_OWNER')
    const manifest = parseJsonSafe<PluginManifest>(row.manifest_json, {} as PluginManifest)
    const nextManifest: PluginManifest = { ...manifest }
    let name = String(row.name)
    let description = String(row.description || '')
    let category = String(row.category || 'other')
    let tags = splitTags(row.tags)
    let homepage = String(row.homepage || '')
    let readme = String(row.readme || '')
    let visibility = String(row.visibility || 'private')
    if (patch.name !== undefined) {
      const s = String(patch.name).trim()
      if (!s || s.length > 60) throw new ApiError(400, 'name 必填，且不超过 60 个字符', 'PLUGIN_NAME_INVALID')
      name = s
    }
    if (patch.description !== undefined) {
      const s = String(patch.description).trim()
      if (s.length > 500) throw new ApiError(400, 'description 不超过 500 个字符', 'PLUGIN_DESC_INVALID')
      description = s
    }
    if (patch.category !== undefined) category = normalizeCategory(patch.category, category)
    if (patch.tags !== undefined) tags = normalizeTags(patch.tags)
    if (patch.homepage !== undefined) homepage = normalizeHomepage(patch.homepage)
    if (patch.readme !== undefined) readme = String(patch.readme).slice(0, MAX_PLUGIN_README_BYTES)
    if (patch.visibility !== undefined) {
      visibility = normalizeVisibility(patch.visibility, visibility as 'public' | 'private')
      if (visibility === 'public') await assertPublicKeyFree(conn, String(row.plugin_key), uid, id)
    }
    nextManifest.name = name
    nextManifest.description = description
    nextManifest.category = category
    nextManifest.tags = tags
    if (homepage) nextManifest.homepage = homepage
    else delete nextManifest.homepage
    const now = nowUtcSql()
    await connExecute(
      conn,
      'UPDATE mh_plugins SET name = ?, description = ?, category = ?, tags = ?, homepage = ?, readme = ?, visibility = ?, manifest_json = ?, updated_at = ? WHERE id = ?',
      [name, description, category, tags.join(','), homepage, readme, visibility, JSON.stringify(nextManifest), now, id]
    )
  })
  const rows = await query<RowDataPacket[]>('SELECT * FROM mh_plugins WHERE id = ? LIMIT 1', [id])
  return { plugin: await detailFromRow(rows[0], uid) }
}

/** 发布新版本：仅作者本人；插件 ID 必须一致；版本号必须严格大于当前版本；保留已编辑的名称/简介/分类/标签/README。 */
export async function publishPluginVersion(
  uid: number,
  rawId: unknown,
  input: { zip: Buffer; changelog?: unknown; version?: unknown }
): Promise<Record<string, unknown>> {
  const id = parseId(rawId)
  let parsed: ReturnType<typeof parsePluginZip>
  try {
    parsed = parsePluginZip(input.zip)
  } catch (e) {
    throw new ApiError(400, e instanceof Error ? e.message : String(e), 'PLUGIN_ZIP_INVALID')
  }
  const newVersion = typeof input.version === 'string' && input.version.trim() ? input.version.trim() : parsed.manifest.version
  if (!VERSION_RE.test(newVersion)) throw new ApiError(400, 'version 必须是 x.y.z 形式的版本号（如 1.0.0）', 'PLUGIN_VERSION_INVALID')
  const changelog = normalizeChangelog(input.changelog)
  const buf = input.zip
  await withTransaction(async (conn) => {
    const rows = await connQuery<RowDataPacket[]>(conn, 'SELECT * FROM mh_plugins WHERE id = ? FOR UPDATE', [id])
    if (!rows.length) throw new ApiError(404, '插件不存在', 'PLUGIN_NOT_FOUND')
    const row = rows[0]
    if (Number(row.user_id) !== uid) throw new ApiError(403, '只有插件作者可以发布新版本', 'PLUGIN_NOT_OWNER')
    if (parsed.manifest.id !== String(row.plugin_key)) {
      throw new ApiError(400, '新版本压缩包里的插件 ID（' + parsed.manifest.id + '）与已发布插件的 ID（' + row.plugin_key + '）不一致', 'PLUGIN_KEY_MISMATCH')
    }
    const current = String(row.version)
    if (compareVersions(newVersion, current) <= 0) {
      throw new ApiError(409, '新版本号必须大于当前版本（当前 ' + current + '）', 'PLUGIN_VERSION_NOT_GREATER')
    }
    const oldManifest = parseJsonSafe<PluginManifest>(row.manifest_json, {} as PluginManifest)
    const nextManifest: PluginManifest = {
      ...oldManifest,
      id: String(row.plugin_key),
      name: String(row.name),
      version: newVersion,
      description: String(row.description || ''),
      author: String(row.author || ''),
      category: String(row.category || 'other'),
      tags: splitTags(row.tags),
      entry: parsed.manifest.entry,
      homepage: row.homepage ? String(row.homepage) : undefined
    }
    if (!nextManifest.homepage) delete nextManifest.homepage
    if (parsed.manifest.icon) nextManifest.icon = parsed.manifest.icon
    if (parsed.manifest.minAppVersion) nextManifest.minAppVersion = parsed.manifest.minAppVersion
    const iconDataUrl = parsed.iconDataUrl ?? (row.icon_data_url ? String(row.icon_data_url) : null)
    const now = nowUtcSql()
    await connExecute(
      conn,
      'UPDATE mh_plugins SET version = ?, manifest_json = ?, icon_data_url = ?, zip = ?, zip_size = ?, updated_at = ? WHERE id = ?',
      [newVersion, JSON.stringify(nextManifest), iconDataUrl, buf, buf.length, now, id]
    )
    await connExecute(conn, 'INSERT INTO mh_plugin_versions (plugin_id, version, zip, zip_size, changelog, created_at) VALUES (?,?,?,?,?,?)', [id, newVersion, buf, buf.length, changelog, now])
  })
  const rows = await query<RowDataPacket[]>('SELECT * FROM mh_plugins WHERE id = ? LIMIT 1', [id])
  return { ok: true, updated: true, version: newVersion, plugin: await detailFromRow(rows[0], uid) }
}

/** 删除云端插件（仅作者本人）：连带删除版本历史；本机已安装副本不受影响。 */
export async function removePlugin(uid: number, rawId: unknown): Promise<void> {
  const id = parseId(rawId)
  await withTransaction(async (conn) => {
    const rows = await connQuery<RowDataPacket[]>(conn, 'SELECT id, user_id FROM mh_plugins WHERE id = ? FOR UPDATE', [id])
    if (!rows.length) throw new ApiError(404, '插件不存在', 'PLUGIN_NOT_FOUND')
    if (Number(rows[0].user_id) !== uid) throw new ApiError(403, '只有插件作者可以删除这个插件', 'PLUGIN_NOT_OWNER')
    await connExecute(conn, 'DELETE FROM mh_plugin_versions WHERE plugin_id = ?', [id])
    await connExecute(conn, 'DELETE FROM mh_plugins WHERE id = ?', [id])
  })
}
