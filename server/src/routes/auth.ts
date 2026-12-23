// 用途：账号接口（注册/登录/当前用户/登出/改名/改密码），与 Python 版响应保持兼容。
import { Router } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { connQuery, nowUtcSql, query, withTransaction } from '../db/pool.js'
import { config } from '../config/env.js'
import { ApiError } from '../errors.js'
import { bearerToken, generateToken, hashPassword, hashToken, userOut, verifyPassword } from '../services/authCrypto.js'
import { requireUser, uidOf } from '../middleware/auth.js'
import { createRateLimiter } from '../middleware/rateLimit.js'

const router = Router()
const limiter = createRateLimiter(config.rateLimitPerMin).middleware

function sessionExpirySql(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 19).replace('T', ' ')
}

async function createSession(conn: PoolConnection, userId: number): Promise<string> {
  const token = generateToken()
  const now = nowUtcSql()
  await conn.query('INSERT INTO mh_sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)', [
    hashToken(token),
    userId,
    now,
    sessionExpirySql(config.sessionTtlDays)
  ])
  return token
}

function nameLen(s: string): number {
  return [...s].length
}

router.post('/register', limiter, async (req, res, next) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>
    const name = String(body.name || body.username || '').trim()
    const password = String(body.password || '')
    if (nameLen(name) < 2 || nameLen(name) > 24) throw new ApiError(400, '用户名长度需为 2-24 个字符')
    if (password.length < 6) throw new ApiError(400, '密码至少 6 位')
    const result = await withTransaction(async (conn) => {
      const found = await connQuery<RowDataPacket[]>(conn, 'SELECT id FROM mh_users WHERE username = ?', [name])
      if (found[0]) throw new ApiError(409, '用户名已存在')
      let uid: number
      try {
        const r = await conn.query('INSERT INTO mh_users (username, pass_hash, created_at) VALUES (?,?,?)', [
          name,
          hashPassword(password),
          nowUtcSql()
        ])
        uid = Number((r[0] as { insertId: number }).insertId)
      } catch (e) {
        if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new ApiError(409, '用户名已存在')
        throw e
      }
      const token = await createSession(conn, uid)
      const rows = await connQuery<RowDataPacket[]>(conn, 'SELECT id, username, created_at FROM mh_users WHERE id = ?', [uid])
      return { user: userOut(rows[0]), token }
    })
    res.json(result)
  } catch (e) {
    next(e)
  }
})

router.post('/login', limiter, async (req, res, next) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>
    const name = String(body.name || body.username || '').trim()
    const password = String(body.password || '')
    const result = await withTransaction(async (conn) => {
      const rows = await connQuery<RowDataPacket[]>(conn, 'SELECT id, username, pass_hash, created_at FROM mh_users WHERE username = ?', [name])
      const row = rows[0]
      if (!row || !verifyPassword(password, String(row.pass_hash))) throw new ApiError(401, '用户名或密码错误')
      const token = await createSession(conn, Number(row.id))
      return { user: userOut(row), token }
    })
    res.json(result)
  } catch (e) {
    next(e)
  }
})

router.get('/me', async (req, res, next) => {
  try {
    const token = bearerToken(req.headers.authorization)
    if (!token) throw new ApiError(401, 'missing token')
    const rows = await query<RowDataPacket[]>(
      'SELECT u.id, u.username, u.created_at FROM mh_sessions s JOIN mh_users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP()',
      [hashToken(token)]
    )
    const row = rows[0]
    if (!row) throw new ApiError(401, 'session expired or invalid')
    await query('UPDATE mh_sessions SET last_seen_at = UTC_TIMESTAMP() WHERE token_hash = ?', [hashToken(token)])
    res.json({ user: userOut(row) })
  } catch (e) {
    next(e)
  }
})

router.post('/logout', async (req, res, next) => {
  try {
    const token = bearerToken(req.headers.authorization)
    if (token) await query('DELETE FROM mh_sessions WHERE token_hash = ?', [hashToken(token)])
    res.json({ ok: true })
  } catch (e) {
    next(e)
  }
})

router.post('/change-name', requireUser, async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const name = String(body.name || '').trim()
    if (nameLen(name) < 2 || nameLen(name) > 24) throw new ApiError(400, '用户名长度需为 2-24 个字符')
    const result = await withTransaction(async (conn) => {
      const dup = await connQuery<RowDataPacket[]>(conn, 'SELECT id FROM mh_users WHERE username = ? AND id <> ?', [name, uid])
      if (dup[0]) throw new ApiError(409, '用户名已存在')
      try {
        await conn.query('UPDATE mh_users SET username = ? WHERE id = ?', [name, uid])
      } catch (e) {
        if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new ApiError(409, '用户名已存在')
        throw e
      }
      const rows = await connQuery<RowDataPacket[]>(conn, 'SELECT id, username, created_at FROM mh_users WHERE id = ?', [uid])
      return { user: userOut(rows[0]) }
    })
    res.json(result)
  } catch (e) {
    next(e)
  }
})

router.post('/change-password', requireUser, async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const token = bearerToken(req.headers.authorization)
    const body = (req.body || {}) as Record<string, unknown>
    const oldPw = String(body.oldPassword || '')
    const newPw = String(body.newPassword || '')
    if (newPw.length < 6) throw new ApiError(400, '新密码至少 6 位')
    await withTransaction(async (conn) => {
      const rows = await connQuery<RowDataPacket[]>(conn, 'SELECT pass_hash FROM mh_users WHERE id = ?', [uid])
      const row = rows[0]
      if (!row || !verifyPassword(oldPw, String(row.pass_hash))) throw new ApiError(403, '原密码不正确')
      await conn.query('UPDATE mh_users SET pass_hash = ? WHERE id = ?', [hashPassword(newPw), uid])
      if (token) {
        await conn.query('DELETE FROM mh_sessions WHERE user_id = ? AND token_hash <> ?', [uid, hashToken(token)])
      }
    })
    res.json({ ok: true })
  } catch (e) {
    next(e)
  }
})

export default router
