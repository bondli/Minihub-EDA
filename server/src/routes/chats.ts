// 用途：云端聊天记录接口（每用户每项目一条，data JSON{ui,api}）。
import { Router } from 'express'
import type { RowDataPacket } from 'mysql2/promise'
import { charLen, execute, nowUtcSql, parseJsonSafe, query, sqlDateToMs } from '../db/pool.js'
import { ApiError } from '../errors.js'
import { requireUser, uidOf } from '../middleware/auth.js'

const router = Router()
router.use(requireUser)

router.get('/', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const rows = await query<RowDataPacket[]>(
      'SELECT project_id, updated_at, CHAR_LENGTH(data) AS size FROM mh_chats WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200',
      [uid]
    )
    res.json({
      projects: rows.map((r) => ({
        projectId: String(r.project_id),
        updatedAt: sqlDateToMs(r.updated_at),
        size: Number(r.size || 0)
      }))
    })
  } catch (e) {
    next(e)
  }
})

router.get('/:projectId', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const rows = await query<RowDataPacket[]>(
      'SELECT data, updated_at FROM mh_chats WHERE user_id = ? AND project_id = ?',
      [uid, req.params.projectId]
    )
    const row = rows[0]
    if (!row) {
      res.json({ projectId: req.params.projectId, data: null, updatedAt: null })
      return
    }
    res.json({
      projectId: req.params.projectId,
      data: parseJsonSafe<unknown>(row.data, null),
      updatedAt: sqlDateToMs(row.updated_at)
    })
  } catch (e) {
    next(e)
  }
})

router.put('/:projectId', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const projectId = req.params.projectId
    if (!projectId || projectId.length > 128) throw new ApiError(400, 'invalid project id')
    const body = (req.body || {}) as Record<string, unknown>
    const data = body.data
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ApiError(400, 'data must be an object {ui, api}')
    const text = JSON.stringify(data)
    if (charLen(text) > 512 * 1024) throw new ApiError(413, 'chat too large')
    const now = nowUtcSql()
    await execute(
      'INSERT INTO mh_chats (user_id, project_id, data, created_at, updated_at) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE data=VALUES(data), updated_at=VALUES(updated_at)',
      [uid, projectId, text, now, now]
    )
    res.json({ ok: true, updatedAt: sqlDateToMs(now) })
  } catch (e) {
    next(e)
  }
})

router.delete('/:projectId', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const r = await execute('DELETE FROM mh_chats WHERE user_id = ? AND project_id = ?', [uid, req.params.projectId])
    res.json({ ok: true, deleted: Number(r.affectedRows || 0) })
  } catch (e) {
    next(e)
  }
})

export default router
