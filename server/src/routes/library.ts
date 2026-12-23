// 用途：云端元件库接口（每账号一份自定义元件，≤1MB）。
import { Router } from 'express'
import type { RowDataPacket } from 'mysql2/promise'
import { charLen, execute, nowUtcSql, parseJsonSafe, query } from '../db/pool.js'
import { ApiError } from '../errors.js'
import { requireUser, uidOf } from '../middleware/auth.js'

const router = Router()
router.use(requireUser)

router.get('/', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const rows = await query<RowDataPacket[]>('SELECT data FROM mh_library WHERE user_id = ?', [uid])
    const items = rows[0] ? parseJsonSafe<unknown>(rows[0].data, []) : []
    res.json({ components: Array.isArray(items) ? items : [] })
  } catch (e) {
    next(e)
  }
})

router.put('/', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const comps = body.components
    if (!Array.isArray(comps)) throw new ApiError(400, 'components 必须是数组')
    const txt = JSON.stringify(comps)
    if (charLen(txt) > 1024 * 1024) throw new ApiError(413, '元件库数据超过 1MB')
    const now = nowUtcSql()
    await execute(
      'INSERT INTO mh_library (user_id, data, updated_at) VALUES (?,?,?) ON DUPLICATE KEY UPDATE data=VALUES(data), updated_at=VALUES(updated_at)',
      [uid, txt, now]
    )
    res.json({ ok: true })
  } catch (e) {
    next(e)
  }
})

export default router
