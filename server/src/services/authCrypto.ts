// 用途：密码哈希（与 Python 版 scrypt$salt$hash 完全兼容）、token 生成与用户输出格式。
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { RowDataPacket } from 'mysql2/promise'
import { sqlDateToMs } from '../db/pool.js'

export function hashPassword(password: string, saltHex?: string): string {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : randomBytes(16)
  const dk = scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
  return 'scrypt$' + salt.toString('hex') + '$' + dk.toString('hex')
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const parts = String(stored || '').split('$')
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false
    const saltHex = parts[1]
    const expected = Buffer.from(parts[2], 'hex')
    const actual = Buffer.from(hashPassword(password, saltHex).split('$')[2], 'hex')
    return expected.length === actual.length && timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function generateToken(): string {
  return randomBytes(32).toString('base64url')
}

export interface AuthUserOut {
  id: string
  name: string
  createdAt: number
}

export function userOut(row: RowDataPacket | Record<string, unknown>): AuthUserOut {
  return {
    id: String(row.id),
    name: String(row.username),
    createdAt: sqlDateToMs(row.created_at)
  }
}

export function bearerToken(authorization: string | undefined): string {
  const auth = authorization || ''
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim()
  return ''
}
