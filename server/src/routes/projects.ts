// 用途：云端项目接口（项目列表/新建/board/sch/重命名/删除）。
import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { charLen, connQuery, execute, nowUtcSql, parseJsonSafe, query, sqlDateToMs, withTransaction } from '../db/pool.js'
import { config } from '../config/env.js'
import { ApiError } from '../errors.js'
import { requireUser, uidOf } from '../middleware/auth.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import { defaultPcb, defaultSch } from '../domain/pcb/geo.js'

const router = Router()
const limiter = createRateLimiter(config.rateLimitPerMin).middleware
router.use(requireUser)

function sliceChars(s: string, max: number): string {
  return [...s].slice(0, max).join('')
}

function projectOut(r: RowDataPacket): Record<string, unknown> {
  const stats = parseJsonSafe<Record<string, unknown> | null>(r.stats, null)
  const preview = parseJsonSafe<Record<string, unknown> | null>(r.preview, null)
  return {
    id: String(r.pid),
    name: String(r.name),
    updatedAt: sqlDateToMs(r.updated_at),
    stats: stats || { footprints: 0, traces: 0, vias: 0, copper: 0, outline: 0 },
    preview: preview || { outline: [], parts: [] }
  }
}

async function getProject(conn: PoolConnection, uid: number, pid: string): Promise<RowDataPacket | null> {
  const rows = await connQuery<RowDataPacket[]>(conn, 'SELECT * FROM mh_projects WHERE user_id = ? AND pid = ?', [uid, pid])
  return rows[0] || null
}

router.get('/', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const rows = await query<RowDataPacket[]>(
      'SELECT pid, name, stats, preview, updated_at FROM mh_projects WHERE user_id = ? ORDER BY updated_at DESC LIMIT 500',
      [uid]
    )
    res.json({ projects: rows.map(projectOut) })
  } catch (e) {
    next(e)
  }
})

router.post('/', limiter, async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const rawName = String(body.name || '未命名项目').trim() || '未命名项目'
    const name = sliceChars(rawName, 120)
    const pid = 'p-' + randomBytes(6).toString('hex')
    const now = nowUtcSql()
    await withTransaction(async (conn) => {
      const dup = await connQuery<RowDataPacket[]>(conn, 'SELECT 1 FROM mh_projects WHERE user_id = ? AND name = ? LIMIT 1', [uid, name])
      if (dup[0]) throw new ApiError(409, `已有同名项目「${name}」，请换个名字`)
      try {
        await conn.query(
          'INSERT INTO mh_projects (user_id, pid, name, board, sch, stats, preview, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
          [uid, pid, name, JSON.stringify(defaultPcb(name)), JSON.stringify(defaultSch(name)), null, null, now, now]
        )
      } catch (e) {
        if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new ApiError(409, `已有同名项目「${name}」，请换个名字`)
        throw e
      }
    })
    res.json({ id: pid })
  } catch (e) {
    next(e)
  }
})

router.get('/:pid/board', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const rows = await query<RowDataPacket[]>('SELECT board FROM mh_projects WHERE user_id = ? AND pid = ?', [uid, req.params.pid])
    if (!rows[0]) throw new ApiError(404, '项目不存在')
    res.json({ doc: JSON.parse(String(rows[0].board || '{}')) })
  } catch (e) {
    next(e)
  }
})

router.get('/:pid/sch', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const rows = await query<RowDataPacket[]>('SELECT sch FROM mh_projects WHERE user_id = ? AND pid = ?', [uid, req.params.pid])
    if (!rows[0]) throw new ApiError(404, '项目不存在')
    res.json({ doc: JSON.parse(String(rows[0].sch || '{}')) })
  } catch (e) {
    next(e)
  }
})

router.put('/:pid/board', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const doc = body.doc
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new ApiError(400, 'doc 必须是项目数据对象')
    const txt = JSON.stringify(doc)
    if (charLen(txt) > 4 * 1024 * 1024) throw new ApiError(413, '项目数据超过 4MB')
    const now = nowUtcSql()
    const docObj = doc as Record<string, unknown>
    const rawName = String(docObj.name || '未命名项目') || '未命名项目'
    const name = sliceChars(rawName, 120)
    const statsObj = body.stats
    const previewObj = body.preview
    const stats = statsObj && typeof statsObj === 'object' && !Array.isArray(statsObj) ? JSON.stringify(statsObj) : null
    const preview = previewObj && typeof previewObj === 'object' && !Array.isArray(previewObj) ? JSON.stringify(previewObj) : null
    await withTransaction(async (conn) => {
      const r = await getProject(conn, uid, String(req.params.pid))
      if (!r) throw new ApiError(404, '项目不存在')
      await conn.query(
        'UPDATE mh_projects SET board = ?, name = ?, stats = COALESCE(?, stats), preview = COALESCE(?, preview), updated_at = ? WHERE user_id = ? AND pid = ?',
        [txt, name, stats, preview, now, uid, req.params.pid]
      )
    })
    res.json({ ok: true, updatedAt: sqlDateToMs(now) })
  } catch (e) {
    next(e)
  }
})

router.put('/:pid/sch', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const doc = body.doc
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new ApiError(400, 'doc 必须是原理图数据对象')
    const txt = JSON.stringify(doc)
    if (charLen(txt) > 4 * 1024 * 1024) throw new ApiError(413, '原理图数据超过 4MB')
    const r = await execute('UPDATE mh_projects SET sch = ?, updated_at = ? WHERE user_id = ? AND pid = ?', [
      txt,
      nowUtcSql(),
      uid,
      req.params.pid
    ])
    if (!r.affectedRows) throw new ApiError(404, '项目不存在')
    res.json({ ok: true })
  } catch (e) {
    next(e)
  }
})

router.post('/:pid/rename', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const rawName = String(body.name || '').trim() || '未命名项目'
    const name = sliceChars(rawName, 120)
    const now = nowUtcSql()
    await withTransaction(async (conn) => {
      const r = await getProject(conn, uid, String(req.params.pid))
      if (!r) throw new ApiError(404, '项目不存在')
      const dup = await connQuery<RowDataPacket[]>(
        conn,
        'SELECT 1 FROM mh_projects WHERE user_id = ? AND name = ? AND pid <> ? LIMIT 1',
        [uid, name, req.params.pid]
      )
      if (dup[0]) throw new ApiError(409, `已有同名项目「${name}」，请换个名字`)
      const doc = parseJsonSafe<Record<string, unknown>>(r.board, {})
      doc.name = name
      doc.updatedAt = Date.now()
      await conn.query('UPDATE mh_projects SET name = ?, board = ?, updated_at = ? WHERE user_id = ? AND pid = ?', [
        name,
        JSON.stringify(doc),
        now,
        uid,
        req.params.pid
      ])
    })
    res.json({ ok: true })
  } catch (e) {
    next(e)
  }
})

router.delete('/:pid', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const r = await execute('DELETE FROM mh_projects WHERE user_id = ? AND pid = ?', [uid, req.params.pid])
    res.json({ ok: true, deleted: Number(r.affectedRows || 0) })
  } catch (e) {
    next(e)
  }
})

export default router
