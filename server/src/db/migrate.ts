// 用途：版本化 SQL 迁移执行器（GET_LOCK 防并发；忽略重复列/索引错误以支持幂等重跑）。
import fs from 'node:fs/promises'
import path from 'node:path'
import type { PoolConnection } from 'mysql2/promise'
import { config } from '../config/env.js'
import { getPool } from './pool.js'

const IGNORABLE = new Set(['ER_DUP_FIELDNAME', 'ER_DUP_KEYNAME', 'ER_DUP_INDEX'])

export async function runMigrations(log: (msg: string) => void = console.log): Promise<void> {
  const pool = getPool()
  const conn = await pool.getConnection()
  try {
    const [lockRows] = await conn.query("SELECT GET_LOCK('minihub_eda_migrate', 10) AS ok")
    const locked = Array.isArray(lockRows) && (lockRows[0] as { ok?: number })?.ok === 1
    if (!locked) throw new Error('无法获取迁移锁（可能已有其他实例在迁移）')
    try {
      await conn.query(
        'CREATE TABLE IF NOT EXISTS mh_schema_migrations (version VARCHAR(128) NOT NULL PRIMARY KEY, applied_at DATETIME NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
      )
      const [appliedRows] = await conn.query('SELECT version FROM mh_schema_migrations')
      const applied = new Set((appliedRows as { version: string }[]).map((r) => r.version))
      const files = (await fs.readdir(config.migrationsDir)).filter((f) => f.endsWith('.sql')).sort()
      for (const file of files) {
        if (applied.has(file)) continue
        log(`[migrate] applying ${file}`)
        const sql = await fs.readFile(path.join(config.migrationsDir, file), 'utf8')
        await applySql(conn, sql, file)
        await conn.query('INSERT INTO mh_schema_migrations (version, applied_at) VALUES (?, UTC_TIMESTAMP())', [file])
      }
    } finally {
      await conn.query("SELECT RELEASE_LOCK('minihub_eda_migrate')")
    }
  } finally {
    conn.release()
  }
}

async function applySql(conn: PoolConnection, sql: string, file: string): Promise<void> {
  const cleaned = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
  const statements = cleaned
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
  for (const stmt of statements) {
    try {
      await conn.query(stmt)
    } catch (e) {
      const code = (e as { code?: string }).code || ''
      if (IGNORABLE.has(code)) {
        // ALTER 重复列/索引：幂等重跑允许跳过
        continue
      }
      throw new Error(`迁移 ${file} 执行失败: ${(e as Error).message}`)
    }
  }
}
