// 用途：MySQL 连接池（mysql2/promise）、事务封装与时间转换。
import { randomBytes } from 'node:crypto'
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise'
import { config } from '../config/env.js'
import { ApiError } from '../errors.js'

let pool: Pool | null = null

export function getPool(): Pool {
  if (!config.dbConfigured) {
    throw new ApiError(503, '账号服务未配置数据库')
  }
  if (!pool) {
    pool = mysql.createPool({
      host: config.dbHost,
      port: config.dbPort,
      user: config.dbUser,
      password: config.dbPassword,
      database: config.dbName,
      // MySQL 8 的 caching_sha2_password 账号在无 TLS 连接时需要取 RSA 公钥完成首次握手，
      // mysql2 默认禁止（PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED）；与本机/内网 MySQL 直连时显式允许。
      allowPublicKeyRetrieval: true,
      charset: 'utf8mb4',
      waitForConnections: true,
      connectionLimit: config.dbPoolLimit,
      connectTimeout: 8_000,
      timezone: 'Z',
      dateStrings: true,
      multipleStatements: false
    })
  }
  return pool
}

export async function closePool(): Promise<void> {
  if (pool) {
    const p = pool
    pool = null
    await p.end()
  }
}

/** 统一把 MySQL 驱动错误转换成友好的 503（连接问题）或向上抛。 */
export async function withPool<T>(fn: (p: Pool) => Promise<T>): Promise<T> {
  let p: Pool
  try {
    p = getPool()
  } catch (e) {
    throw e
  }
  try {
    return await fn(p)
  } catch (e) {
    const err = e as { code?: string; message?: string }
    if (err?.code && /ECONN|ETIMEDOUT|PROTOCOL_CONNECTION_LOST|ENOTFOUND|ER_ACCESS_DENIED_ERROR|ER_BAD_DB_ERROR/.test(err.code)) {
      throw new ApiError(503, '账号数据库连接失败: ' + String(err.message || err.code).slice(0, 120))
    }
    throw e
  }
}

export async function query<T extends RowDataPacket[] | RowDataPacket[][] = RowDataPacket[]>(
  sql: string,
  params: unknown[] = []
): Promise<T> {
  return withPool(async (p) => {
    const [rows] = await p.query<T>(sql, params)
    return rows
  })
}

export async function execute(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  return withPool(async (p) => {
    const [res] = await p.execute<ResultSetHeader>(sql, params as any)
    return res
  })
}

export async function withTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const p = getPool()
  let conn: PoolConnection
  try {
    conn = await p.getConnection()
  } catch (e) {
    const err = e as { message?: string }
    throw new ApiError(503, '账号数据库连接失败: ' + String(err.message || '').slice(0, 120))
  }
  try {
    await conn.beginTransaction()
    const result = await fn(conn)
    await conn.commit()
    return result
  } catch (e) {
    try {
      await conn.rollback()
    } catch {
      /* ignore rollback failure */
    }
    throw e
  } finally {
    conn.release()
  }
}

/** 统一查询入口（事务内使用）。 */
export async function connQuery<T extends RowDataPacket[] | RowDataPacket[][] = RowDataPacket[]>(
  conn: PoolConnection,
  sql: string,
  params: unknown[] = []
): Promise<T> {
  const [rows] = await conn.query<T>(sql, params)
  return rows
}

export async function connExecute(conn: PoolConnection, sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const [res] = await conn.execute<ResultSetHeader>(sql, params as any)
  return res
}

/** 当前 UTC 时间，格式与 Python datetime.utcnow() 写入 MySQL DATETIME 一致。 */
export function nowUtcSql(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ')
}

export function nowUtcDate(): Date {
  return new Date()
}

/** MySQL DATETIME/DATE（因 dateStrings=true 为字符串）→ 毫秒时间戳。 */
export function sqlDateToMs(v: unknown): number {
  if (!v) return 0
  if (v instanceof Date) return v.getTime()
  const s = String(v)
  // 'YYYY-MM-DD HH:mm:ss' / 'YYYY-MM-DD'
  const iso = s.includes('T') ? s : s.length === 10 ? s + 'T00:00:00Z' : s.replace(' ', 'T') + 'Z'
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

export function parseJsonSafe<T>(text: unknown, fallback: T): T {
  if (typeof text !== 'string' || !text) return fallback
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

/** Python len(str) 等价：按 Unicode 码点计数。 */
export function charLen(s: string): number {
  let n = 0
  for (const _ of s) n++
  return n
}

export function genId(prefix: string, bytes = 6): string {
  return prefix + randomBytes(bytes).toString('hex')
}
