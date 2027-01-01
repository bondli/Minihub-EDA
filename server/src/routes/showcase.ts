// 用途：项目广场（发布/列表/详情/Gerber 读取/删除/关注用户/用户主页），字段与 Python 版一致。
import { Router } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { charLen, connQuery, execute, nowUtcSql, parseJsonSafe, query, sqlDateToMs, withTransaction } from '../db/pool.js'
import { ApiError } from '../errors.js'
import { requireUser, uidOf } from '../middleware/auth.js'
import { ensureAccount, ledgerApply } from '../services/pointsService.js'

// 激励：给项目作者打赏 —— 读者花 15 积分，平台手续费 6，作者到账 9
export const TIP_COST = 15
export const TIP_FEE = 6
export const TIP_NET = 9

const router = Router()
router.use(requireUser)

function splitTags(v: unknown): string[] {
  return String(v || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
}

function parseId(raw: string): number {
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(404, '项目不存在')
  return n
}

function parseUserId(raw: string): number {
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(404, '用户不存在')
  return n
}

function showcaseOut(r: RowDataPacket, uid: number): Record<string, unknown> {
  return {
    id: Number(r.id),
    authorId: Number(r.user_id),
    author: String(r.author),
    name: String(r.name),
    description: r.description ?? null,
    tags: splitTags(r.tags),
    preview: parseJsonSafe<unknown>(r.preview, null),
    gerberCount: Number(r.gerber_count || 0),
    allowDownload: Boolean(Number(r.allow_download ?? 1)),
    createdAt: sqlDateToMs(r.created_at),
    updatedAt: sqlDateToMs(r.updated_at),
    mine: Number(r.user_id) === uid,
    following: Boolean(Number(r.following || 0)),
    liked: Boolean(Number(r.liked || 0)),
    likeCount: Number(r.like_count || 0),
    tipCount: Number(r.tip_count || 0),
    tipTotal: Number(r.tip_total || 0),
    views: Number(r.views || 0)
  }
}

function authorOut(r: RowDataPacket, uid: number): Record<string, unknown> {
  return {
    id: Number(r.id),
    name: String(r.username),
    followers: Number(r.followers || 0),
    projectCount: Number(r.project_count || 0),
    following: Boolean(Number(r.is_following || 0)),
    mine: Number(r.id) === uid
  }
}

// 从板图 doc 生成广场预览（板框轮廓 + 元件中心点），坐标保留两位小数
function buildPreviewFromDoc(doc: Record<string, unknown>): { outline: number[][][]; parts: number[][] } {
  const round = (v: number): number => Math.round(v * 100) / 100
  const outline: number[][][] = []
  const rawOutline = Array.isArray(doc.outline) ? doc.outline : []
  for (const poly of rawOutline.slice(0, 20)) {
    if (!Array.isArray(poly)) continue
    const pts: number[][] = []
    for (const p of poly.slice(0, 400)) {
      if (!p || typeof p !== 'object') continue
      const q = p as Record<string, unknown>
      const x = Number(q.x)
      const y = Number(q.y)
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      pts.push([round(x), round(y)])
    }
    if (pts.length) outline.push(pts)
  }
  const parts: number[][] = []
  const fps = Array.isArray(doc.footprints) ? doc.footprints : []
  for (const f of fps.slice(0, 2000)) {
    if (!f || typeof f !== 'object') continue
    const q = f as Record<string, unknown>
    const x = Number(q.x)
    const y = Number(q.y)
    if (Number.isFinite(x) && Number.isFinite(y)) parts.push([round(x), round(y)])
  }
  return { outline, parts }
}

async function followersCount(userId: number): Promise<number> {
  const rows = await query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM mh_pub_follows WHERE followee_id = ?', [userId])
  return Number(rows[0]?.n || 0)
}

// 浏览量：作者本人查看不计；同一浏览者对同一项目每天只计 1 次（mh_pub_views 主键去重）。返回本次是否计数。
async function recordView(projectId: number, ownerId: number, viewerId: number): Promise<boolean> {
  if (ownerId === viewerId) return false
  const ins = await execute(
    'INSERT IGNORE INTO mh_pub_views (project_id, viewer_id, day, created_at) VALUES (?,?,UTC_DATE(),?)',
    [projectId, viewerId, nowUtcSql()]
  )
  if (Number(ins.affectedRows || 0) <= 0) return false
  await execute('UPDATE mh_pub_projects SET views = views + 1 WHERE id = ?', [projectId])
  return true
}

router.get('/', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const rows = await query<RowDataPacket[]>(
      `SELECT p.id, p.user_id, COALESCE(u.username, p.author) AS author, p.name, p.description, p.tags, p.preview, p.allow_download, p.created_at, p.updated_at, p.views,
        (SELECT COUNT(*) FROM mh_pub_gerbers g WHERE g.project_id = p.id) AS gerber_count,
        EXISTS(SELECT 1 FROM mh_pub_follows f WHERE f.follower_id = ? AND f.followee_id = p.user_id) AS following,
        (SELECT COUNT(*) FROM mh_pub_likes l WHERE l.project_id = p.id) AS like_count,
        EXISTS(SELECT 1 FROM mh_pub_likes l WHERE l.project_id = p.id AND l.user_id = ?) AS liked,
        (SELECT COUNT(*) FROM mh_pub_tips t WHERE t.project_id = p.id) AS tip_count,
        (SELECT COALESCE(SUM(t.net), 0) FROM mh_pub_tips t WHERE t.project_id = p.id) AS tip_total
       FROM mh_pub_projects p LEFT JOIN mh_users u ON u.id = p.user_id
       ORDER BY p.updated_at DESC LIMIT 100`,
      [uid, uid]
    )
    const kw = String(req.query.q || '').trim().toLowerCase()
    const out: Record<string, unknown>[] = []
    for (const r of rows) {
      const hay = `${r.name} ${r.description || ''} ${r.tags || ''} ${r.author}`.toLowerCase()
      if (kw && !hay.includes(kw)) continue
      out.push(showcaseOut(r, uid))
    }
    res.json({ projects: out })
  } catch (e) {
    next(e)
  }
})

// 我关注的用户列表（推荐页头像条）
router.get('/following', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const rows = await query<RowDataPacket[]>(
      `SELECT u.id, u.username,
        (SELECT COUNT(*) FROM mh_pub_follows x WHERE x.followee_id = u.id) AS followers,
        (SELECT COUNT(*) FROM mh_pub_projects p WHERE p.user_id = u.id) AS project_count,
        1 AS is_following
       FROM mh_pub_follows f JOIN mh_users u ON u.id = f.followee_id
       WHERE f.follower_id = ?
       ORDER BY f.created_at DESC`,
      [uid]
    )
    res.json({ users: rows.map((r) => authorOut(r, uid)) })
  } catch (e) {
    next(e)
  }
})

// 个人项目管理：当前用户发布到广场的全部项目（含浏览数 / 点赞数 / 激励数 / 激励到账积分）
router.get('/mine', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const rows = await query<RowDataPacket[]>(
      `SELECT p.id, p.user_id, COALESCE(u.username, p.author) AS author, p.name, p.description, p.tags, p.preview, p.allow_download, p.created_at, p.updated_at, p.views,
        (SELECT COUNT(*) FROM mh_pub_gerbers g WHERE g.project_id = p.id) AS gerber_count,
        (SELECT COUNT(*) FROM mh_pub_likes l WHERE l.project_id = p.id) AS like_count,
        EXISTS(SELECT 1 FROM mh_pub_likes l WHERE l.project_id = p.id AND l.user_id = ?) AS liked,
        (SELECT COUNT(*) FROM mh_pub_tips t WHERE t.project_id = p.id) AS tip_count,
        (SELECT COALESCE(SUM(t.net), 0) FROM mh_pub_tips t WHERE t.project_id = p.id) AS tip_total
       FROM mh_pub_projects p LEFT JOIN mh_users u ON u.id = p.user_id
       WHERE p.user_id = ? ORDER BY p.updated_at DESC`,
      [uid, uid]
    )
    res.json({ projects: rows.map((r) => showcaseOut(r, uid)) })
  } catch (e) {
    next(e)
  }
})

// 某个用户的公开主页：资料 + 他发布的全部项目
router.get('/users/:userId', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const targetId = parseUserId(String(req.params.userId))
    const users = await query<RowDataPacket[]>(
      `SELECT u.id, u.username,
        (SELECT COUNT(*) FROM mh_pub_follows x WHERE x.followee_id = u.id) AS followers,
        (SELECT COUNT(*) FROM mh_pub_projects p WHERE p.user_id = u.id) AS project_count,
        EXISTS(SELECT 1 FROM mh_pub_follows x WHERE x.follower_id = ? AND x.followee_id = u.id) AS is_following
       FROM mh_users u WHERE u.id = ?`,
      [uid, targetId]
    )
    if (!users[0]) throw new ApiError(404, '用户不存在')
    const rows = await query<RowDataPacket[]>(
      `SELECT p.id, p.user_id, COALESCE(u.username, p.author) AS author, p.name, p.description, p.tags, p.preview, p.allow_download, p.created_at, p.updated_at, p.views,
        (SELECT COUNT(*) FROM mh_pub_gerbers g WHERE g.project_id = p.id) AS gerber_count,
        EXISTS(SELECT 1 FROM mh_pub_follows f WHERE f.follower_id = ? AND f.followee_id = p.user_id) AS following,
        (SELECT COUNT(*) FROM mh_pub_likes l WHERE l.project_id = p.id) AS like_count,
        EXISTS(SELECT 1 FROM mh_pub_likes l WHERE l.project_id = p.id AND l.user_id = ?) AS liked,
        (SELECT COUNT(*) FROM mh_pub_tips t WHERE t.project_id = p.id) AS tip_count,
        (SELECT COALESCE(SUM(t.net), 0) FROM mh_pub_tips t WHERE t.project_id = p.id) AS tip_total
       FROM mh_pub_projects p LEFT JOIN mh_users u ON u.id = p.user_id
       WHERE p.user_id = ? ORDER BY p.updated_at DESC`,
      [uid, uid, targetId]
    )
    res.json({ user: authorOut(users[0], uid), projects: rows.map((r) => showcaseOut(r, uid)) })
  } catch (e) {
    next(e)
  }
})

router.post('/users/:userId/follow', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const targetId = parseUserId(String(req.params.userId))
    if (uid === targetId) throw new ApiError(400, '不能关注自己')
    const users = await query<RowDataPacket[]>('SELECT id FROM mh_users WHERE id = ?', [targetId])
    if (!users[0]) throw new ApiError(404, '用户不存在')
    await execute('INSERT IGNORE INTO mh_pub_follows (follower_id, followee_id, created_at) VALUES (?,?,?)', [
      uid,
      targetId,
      nowUtcSql()
    ])
    res.json({ following: true, followers: await followersCount(targetId) })
  } catch (e) {
    next(e)
  }
})

router.delete('/users/:userId/follow', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const targetId = parseUserId(String(req.params.userId))
    await execute('DELETE FROM mh_pub_follows WHERE follower_id = ? AND followee_id = ?', [uid, targetId])
    res.json({ following: false, followers: await followersCount(targetId) })
  } catch (e) {
    next(e)
  }
})

router.post('/', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const name = String(body.name || '').trim()
    const desc = String(body.description || '').trim()
    let tagsRaw: unknown = body.tags || ''
    if (Array.isArray(tagsRaw)) tagsRaw = tagsRaw.map((x) => String(x)).join(',')
    const tags = [...String(tagsRaw).trim()].slice(0, 200).join('')
    if (!name || [...name].length > 100) throw new ApiError(400, '项目名称需为 1-100 个字符')
    if ([...desc].length > 5000) throw new ApiError(400, '说明最多 5000 字')
    const doc = body.doc
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new ApiError(400, '缺少项目数据（doc）')
    const dtxt = JSON.stringify(doc)
    if (charLen(dtxt) > 1024 * 1024) throw new ApiError(413, '项目数据超过 1MB')
    const schv = body.sch
    let stxt: string | null = null
    if (schv && typeof schv === 'object' && !Array.isArray(schv)) {
      stxt = JSON.stringify(schv)
      if (charLen(stxt) > 2 * 1024 * 1024) throw new ApiError(413, '原理图数据超过 2MB')
    }
    if (!stxt) {
      // 兜底：老客户端发布时没带 sch —— 按同用户同名项目从 mh_projects 取原理图
      try {
        const pr = await query<RowDataPacket[]>('SELECT sch FROM mh_projects WHERE user_id = ? AND name = ? LIMIT 1', [uid, name])
        const rawSch = pr[0]?.sch
        if (typeof rawSch === 'string' && rawSch.trim()) stxt = rawSch
      } catch {
        /* 忽略兜底失败 */
      }
    }
    const previewVal = body.preview
    const pv = previewVal && typeof previewVal === 'object' && !Array.isArray(previewVal) ? JSON.stringify(previewVal) : null
    const allowDownload = body.allowDownload === undefined ? 1 : body.allowDownload ? 1 : 0
    const rawGerbers = body.gerbers || []
    if (!Array.isArray(rawGerbers)) throw new ApiError(400, 'gerbers 必须是数组')
    const clean: [string, string][] = []
    let total = 0
    for (const g of rawGerbers.slice(0, 40)) {
      if (!g || typeof g !== 'object') continue
      const go = g as Record<string, unknown>
      const base = String(go.name || 'gerber.txt').replace(/\\/g, '/').split('/').pop() || 'gerber.txt'
      const gn = [...base].slice(0, 150).join('') || 'gerber.txt'
      const gc = String(go.content || '')
      if (charLen(gc) > 4 * 1024 * 1024) throw new ApiError(413, '单个 Gerber 文件超过 4MB')
      total += charLen(gc)
      clean.push([gn, gc])
    }
    if (total > 8 * 1024 * 1024) throw new ApiError(413, 'Gerber 总大小超过 8MB')
    const sourcePidRaw = String(body.projectId || body.pid || '').trim()
    let sourcePid: string | null = null
    if (sourcePidRaw && charLen(sourcePidRaw) <= 64) {
      try {
        const own = await query<RowDataPacket[]>('SELECT 1 FROM mh_projects WHERE user_id = ? AND pid = ? LIMIT 1', [uid, sourcePidRaw])
        if (own[0]) sourcePid = sourcePidRaw
      } catch {
        /* 记录源项目失败不影响发布 */
      }
    }
    const now = nowUtcSql()
    const result = await withTransaction(async (conn) => {
      const dup = await connQuery<RowDataPacket[]>(
        conn,
        'SELECT 1 FROM mh_pub_projects WHERE user_id = ? AND name = ? LIMIT 1',
        [uid, name]
      )
      if (dup[0]) throw new ApiError(409, `你已经发布过同名项目「${name}」`)
      const users = await connQuery<RowDataPacket[]>(conn, 'SELECT username FROM mh_users WHERE id = ?', [uid])
      const author = users[0] ? String(users[0].username) : 'unknown'
      let pid: number
      try {
        const r = await conn.query(
          'INSERT INTO mh_pub_projects (user_id, author, name, description, tags, doc, preview, allow_download, created_at, updated_at, sch, source_pid) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
          [uid, author, name, desc, tags, dtxt, pv, allowDownload, now, now, stxt, sourcePid]
        )
        pid = Number((r[0] as { insertId: number }).insertId)
      } catch (e) {
        if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new ApiError(409, `你已经发布过同名项目「${name}」`)
        throw e
      }
      for (const [gn, gc] of clean) {
        await conn.query('INSERT INTO mh_pub_gerbers (project_id, name, size, content) VALUES (?,?,?,?)', [
          pid,
          gn,
          Buffer.byteLength(gc, 'utf8'),
          gc
        ])
      }
      return { id: pid, createdAt: sqlDateToMs(now) }
    })
    res.json(result)
  } catch (e) {
    next(e)
  }
})

// 读取发布记录对应的云端项目最新内容（板图 / 原理图 / 预览）。发布记录记录了源项目 id 时按 id 找；旧发布没有记录时按同用户同名项目匹配。
async function loadProjectSnapshot(uid: number, pub: RowDataPacket): Promise<{ sourceName: string; dtxt: string; stxt: string | null; preview: string }> {
  const sourcePid = pub.source_pid ? String(pub.source_pid) : ''
  let proj: RowDataPacket | undefined
  if (sourcePid) {
    const pr = await query<RowDataPacket[]>('SELECT name, board, sch FROM mh_projects WHERE user_id = ? AND pid = ? LIMIT 1', [uid, sourcePid])
    proj = pr[0]
    if (!proj) throw new ApiError(404, '原项目已不存在（可能已被删除），无法更新')
  } else {
    const pr = await query<RowDataPacket[]>('SELECT name, board, sch FROM mh_projects WHERE user_id = ? AND name = ? LIMIT 1', [uid, String(pub.name)])
    proj = pr[0]
    if (!proj) throw new ApiError(404, `找不到原项目「${String(pub.name)}」（可能已被删除或改名），无法更新`)
  }
  const dtxt = typeof proj.board === 'string' ? proj.board : ''
  if (!dtxt.trim()) throw new ApiError(400, '原项目内容为空，无法更新')
  if (charLen(dtxt) > 1024 * 1024) throw new ApiError(413, '原项目数据超过 1MB，无法更新')
  let doc: Record<string, unknown>
  try {
    const v = JSON.parse(dtxt) as unknown
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('bad')
    doc = v as Record<string, unknown>
  } catch {
    throw new ApiError(400, '原项目数据已损坏，无法更新')
  }
  let stxt: string | null = null
  if (typeof proj.sch === 'string' && proj.sch.trim()) {
    try {
      const sv = JSON.parse(proj.sch) as unknown
      if (sv && typeof sv === 'object' && !Array.isArray(sv)) stxt = JSON.stringify(sv)
    } catch {
      stxt = null
    }
  }
  if (stxt && charLen(stxt) > 2 * 1024 * 1024) throw new ApiError(413, '原理图数据超过 2MB，无法更新')
  return { sourceName: String(proj.name || ''), dtxt, stxt, preview: JSON.stringify(buildPreviewFromDoc(doc)) }
}

// 更新到目前项目：把广场发布的内容（板图 / 原理图 / 预览）刷新为该用户云端项目的最新版本。
// 找不到原项目 → 404（客户端弹失败提示）。
router.post('/:itemId/refresh', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const itemId = parseId(req.params.itemId)
    const rows = await query<RowDataPacket[]>('SELECT id, user_id, name, source_pid FROM mh_pub_projects WHERE id = ? LIMIT 1', [itemId])
    const pub = rows[0]
    if (!pub) throw new ApiError(404, '发布项目不存在')
    if (Number(pub.user_id) !== uid) throw new ApiError(403, '只能更新自己发布的项目')
    const snap = await loadProjectSnapshot(uid, pub)
    const now = nowUtcSql()
    await execute('UPDATE mh_pub_projects SET doc = ?, sch = ?, preview = ?, updated_at = ? WHERE id = ? AND user_id = ?', [snap.dtxt, snap.stxt, snap.preview, now, itemId, uid])
    res.json({ ok: true, id: itemId, sourceName: snap.sourceName, updatedAt: sqlDateToMs(now) })
  } catch (e) {
    next(e)
  }
})

// 修改发布：重新编辑名称 / 说明 / 标签 / 是否允许下载 Gerber / Gerber 文件；refresh=true 时同时把板图与原理图刷新为云端项目最新内容
router.patch('/:itemId', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const itemId = parseId(String(req.params.itemId))
    const body = (req.body || {}) as Record<string, unknown>
    const rows = await query<RowDataPacket[]>('SELECT id, user_id, name, description, tags, allow_download, source_pid FROM mh_pub_projects WHERE id = ? LIMIT 1', [itemId])
    const pub = rows[0]
    if (!pub) throw new ApiError(404, '发布项目不存在')
    if (Number(pub.user_id) !== uid) throw new ApiError(403, '只能修改自己发布的项目')

    const sets: string[] = []
    const params: unknown[] = []
    let name = String(pub.name)
    if (body.name !== undefined) {
      name = String(body.name || '').trim()
      if (!name || [...name].length > 100) throw new ApiError(400, '项目名称需为 1-100 个字符')
      if (name !== String(pub.name)) {
        const dup = await query<RowDataPacket[]>('SELECT id FROM mh_pub_projects WHERE user_id = ? AND name = ? AND id <> ? LIMIT 1', [uid, name, itemId])
        if (dup[0]) throw new ApiError(409, `你已经发布过同名项目「${name}」`)
        sets.push('name = ?')
        params.push(name)
      }
    }
    if (body.description !== undefined) {
      const desc = String(body.description || '').trim()
      if ([...desc].length > 5000) throw new ApiError(400, '说明最多 5000 字')
      sets.push('description = ?')
      params.push(desc)
    }
    if (body.tags !== undefined) {
      let tagsRaw: unknown = body.tags || ''
      if (Array.isArray(tagsRaw)) tagsRaw = tagsRaw.map((x) => String(x)).join(',')
      sets.push('tags = ?')
      params.push([...String(tagsRaw).trim()].slice(0, 200).join(''))
    }
    if (body.allowDownload !== undefined) {
      sets.push('allow_download = ?')
      params.push(body.allowDownload ? 1 : 0)
    }
    if (body.gerbers !== undefined) {
      const rawGerbers = body.gerbers
      if (!Array.isArray(rawGerbers)) throw new ApiError(400, 'gerbers 必须是数组')
      const clean: [string, string][] = []
      let total = 0
      for (const g of rawGerbers.slice(0, 40)) {
        if (!g || typeof g !== 'object') continue
        const go = g as Record<string, unknown>
        const base = String(go.name || 'gerber.txt').replace(/\\/g, '/').split('/').pop() || 'gerber.txt'
        const gn = [...base].slice(0, 150).join('') || 'gerber.txt'
        const gc = String(go.content || '')
        if (charLen(gc) > 4 * 1024 * 1024) throw new ApiError(413, '单个 Gerber 文件超过 4MB')
        total += charLen(gc)
        clean.push([gn, gc])
      }
      if (total > 8 * 1024 * 1024) throw new ApiError(413, 'Gerber 总大小超过 8MB')
      await withTransaction(async (conn) => {
        await conn.query('DELETE FROM mh_pub_gerbers WHERE project_id = ?', [itemId])
        for (const [gn, gc] of clean) {
          await conn.query('INSERT INTO mh_pub_gerbers (project_id, name, size, content) VALUES (?,?,?,?)', [itemId, gn, Buffer.byteLength(gc, 'utf8'), gc])
        }
      })
    }
    if (body.refresh) {
      const snap = await loadProjectSnapshot(uid, pub)
      sets.push('doc = ?', 'sch = ?', 'preview = ?')
      params.push(snap.dtxt, snap.stxt, snap.preview)
    }
    const now = nowUtcSql()
    sets.push('updated_at = ?')
    params.push(now, itemId, uid)
    await execute('UPDATE mh_pub_projects SET ' + sets.join(', ') + ' WHERE id = ? AND user_id = ?', params)
    res.json({ ok: true, id: itemId, name, updatedAt: sqlDateToMs(now) })
  } catch (e) {
    next(e)
  }
})

router.get('/:itemId', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const itemId = parseId(String(req.params.itemId))
    const rows = await query<RowDataPacket[]>(
      `SELECT p.*, COALESCE(u.username, p.author) AS author,
        EXISTS(SELECT 1 FROM mh_pub_follows f WHERE f.follower_id = ? AND f.followee_id = p.user_id) AS following,
        (SELECT COUNT(*) FROM mh_pub_likes l WHERE l.project_id = p.id) AS like_count,
        EXISTS(SELECT 1 FROM mh_pub_likes l WHERE l.project_id = p.id AND l.user_id = ?) AS liked,
        (SELECT COUNT(*) FROM mh_pub_tips t WHERE t.project_id = p.id) AS tip_count,
        (SELECT COALESCE(SUM(t.net), 0) FROM mh_pub_tips t WHERE t.project_id = p.id) AS tip_total
       FROM mh_pub_projects p LEFT JOIN mh_users u ON u.id = p.user_id WHERE p.id = ?`,
      [uid, uid, itemId]
    )
    const r = rows[0]
    if (!r) throw new ApiError(404, '项目不存在')
    let counted = false
    try {
      counted = await recordView(itemId, Number(r.user_id), uid)
    } catch {
      /* 浏览量统计失败不影响查看项目 */
    }
    const gs = await query<RowDataPacket[]>('SELECT id, name, size FROM mh_pub_gerbers WHERE project_id = ? ORDER BY id', [itemId])
    res.json({
      id: Number(r.id),
      authorId: Number(r.user_id),
      author: String(r.author),
      name: String(r.name),
      description: r.description ?? null,
      tags: splitTags(r.tags),
      preview: parseJsonSafe<unknown>(r.preview, null),
      doc: parseJsonSafe<unknown>(r.doc, null),
      sch: r.sch ? parseJsonSafe<unknown>(r.sch, null) : null,
      gerbers: gs.map((g) => ({ id: Number(g.id), name: String(g.name), size: Number(g.size || 0) })),
      allowDownload: Boolean(Number(r.allow_download ?? 1)),
      createdAt: sqlDateToMs(r.created_at),
      updatedAt: sqlDateToMs(r.updated_at),
      mine: Number(r.user_id) === uid,
      following: Boolean(Number(r.following || 0)),
      liked: Boolean(Number(r.liked || 0)),
      likeCount: Number(r.like_count || 0),
      tipCount: Number(r.tip_count || 0),
      tipTotal: Number(r.tip_total || 0),
      views: Number(r.views || 0) + (counted ? 1 : 0)
    })
  } catch (e) {
    next(e)
  }
})

// 点赞 / 取消点赞（切换）
router.post('/:itemId/like', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const itemId = parseId(String(req.params.itemId))
    const rows = await query<RowDataPacket[]>('SELECT id FROM mh_pub_projects WHERE id = ?', [itemId])
    if (!rows[0]) throw new ApiError(404, '项目不存在')
    const ex = await query<RowDataPacket[]>('SELECT 1 FROM mh_pub_likes WHERE project_id = ? AND user_id = ?', [itemId, uid])
    if (ex[0]) {
      await execute('DELETE FROM mh_pub_likes WHERE project_id = ? AND user_id = ?', [itemId, uid])
    } else {
      await execute('INSERT IGNORE INTO mh_pub_likes (project_id, user_id, created_at) VALUES (?,?,?)', [itemId, uid, nowUtcSql()])
    }
    const c = await query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM mh_pub_likes WHERE project_id = ?', [itemId])
    res.json({ liked: !ex[0], likeCount: Number(c[0]?.n || 0) })
  } catch (e) {
    next(e)
  }
})

// 激励项目作者：读者 -15 积分，平台手续费 6，作者 +9
router.post('/:itemId/tip', async (req, res, next) => {
  try {
    // 积分系统封存中：入口保留，直接提示开发中，不读写账本（恢复时删掉下面这行）
    throw new ApiError(403, '积分系统正在开发中，敬请期待', 'POINTS_UNDER_DEVELOPMENT')
    const uid = uidOf(req)
    const itemId = parseId(String(req.params.itemId))
    const rows = await query<RowDataPacket[]>('SELECT id, user_id, name FROM mh_pub_projects WHERE id = ?', [itemId])
    const p = rows[0]
    if (!p) throw new ApiError(404, '项目不存在')
    const toUid = Number(p.user_id)
    if (toUid === uid) throw new ApiError(400, '不能激励自己发布的项目')
    const out = await withTransaction(async (conn) => {
      const acc = await ensureAccount(conn, uid)
      if (acc.balance < TIP_COST) {
        throw new ApiError(402, `积分不足：激励需要 ${TIP_COST} 积分（当前 ${acc.balance}，签到/兑换后可继续）`, 'INSUFFICIENT_POINTS', { balance: acc.balance, need: TIP_COST })
      }
      await ensureAccount(conn, toUid)
      const ins = await conn.query(
        'INSERT INTO mh_pub_tips (project_id, from_user_id, to_user_id, amount, fee, net, created_at) VALUES (?,?,?,?,?,?,?)',
        [itemId, uid, toUid, TIP_COST, TIP_FEE, TIP_NET, nowUtcSql()]
      )
      const tipId = Number((ins[0] as { insertId: number }).insertId)
      const refId = 'tip:' + tipId
      const projectName = String(p.name || '').slice(0, 60)
      const balance = await ledgerApply(conn, uid, -TIP_COST, 'tip', `激励广场项目「${projectName}」（平台手续费 ${TIP_FEE}，作者到账 ${TIP_NET}）`, refId)
      await ledgerApply(conn, toUid, TIP_NET, 'tip_income', `收到广场项目「${projectName}」的激励（对方花费 ${TIP_COST}，平台手续费 ${TIP_FEE}）`, refId)
      return { balance, tipId }
    })
    const stat = await query<RowDataPacket[]>('SELECT COUNT(*) AS n, COALESCE(SUM(net), 0) AS s FROM mh_pub_tips WHERE project_id = ?', [itemId])
    res.json({ ok: true, tipId: out.tipId, cost: TIP_COST, fee: TIP_FEE, net: TIP_NET, balance: out.balance, tipCount: Number(stat[0]?.n || 0), tipTotal: Number(stat[0]?.s || 0) })
  } catch (e) {
    next(e)
  }
})

router.get('/:itemId/gerbers/:gid', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const itemId = parseId(String(req.params.itemId))
    const gid = parseId(String(req.params.gid))
    const rows = await query<RowDataPacket[]>(
      'SELECT g.id, g.name, g.size, g.content, p.allow_download, p.user_id FROM mh_pub_gerbers g JOIN mh_pub_projects p ON p.id = g.project_id WHERE g.id = ? AND g.project_id = ?',
      [gid, itemId]
    )
    const g = rows[0]
    if (!g) throw new ApiError(404, 'Gerber 文件不存在')
    if (!Number(g.allow_download ?? 1) && Number(g.user_id) !== uid) throw new ApiError(403, '作者未允许下载该项目的 Gerber')
    res.json({ id: Number(g.id), name: String(g.name), size: Number(g.size || 0), content: String(g.content || '') })
  } catch (e) {
    next(e)
  }
})

router.delete('/:itemId', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const itemId = parseId(String(req.params.itemId))
    const r = await execute('DELETE FROM mh_pub_projects WHERE id = ? AND user_id = ?', [itemId, uid])
    const affected = Number(r.affectedRows || 0)
    if (!affected) throw new ApiError(404, '项目不存在或不是你的')
    res.json({ ok: true, deleted: Number(affected) })
  } catch (e) {
    next(e)
  }
})

export default router
