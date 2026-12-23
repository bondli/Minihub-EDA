// 用途：用户登录 token 鉴权中间件与查询辅助。
import type { NextFunction, Request, Response } from 'express'
import type { RowDataPacket } from 'mysql2/promise'
import { query } from '../db/pool.js'
import { ApiError } from '../errors.js'
import { bearerToken, hashToken } from '../services/authCrypto.js'

export interface AuthedRequest extends Request {
  userId?: number
  userToken?: string
}

export async function findUserByToken(token: string): Promise<RowDataPacket | null> {
  const rows = await query<RowDataPacket[]>(
    'SELECT u.id, u.username, u.created_at FROM mh_sessions s JOIN mh_users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP()',
    [hashToken(token)]
  )
  return rows[0] || null
}

/** 要求 Authorization: Bearer <user token>；失败抛 401。 */
export async function requireUser(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = bearerToken(req.headers.authorization)
    if (!token) throw new ApiError(401, '请先登录（缺少用户 token）')
    const row = await findUserByToken(token)
    if (!row) throw new ApiError(401, '登录已过期，请重新登录')
    const r = req as AuthedRequest
    r.userId = Number(row.id)
    r.userToken = token
    next()
  } catch (e) {
    next(e)
  }
}

export function uidOf(req: Request): number {
  const uid = (req as AuthedRequest).userId
  if (!uid) throw new ApiError(401, '请先登录（缺少用户 token）')
  return uid
}
