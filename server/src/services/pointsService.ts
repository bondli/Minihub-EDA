// 用途：积分账户、签到、流水、兑换码与 token 计费核心逻辑（事务内行锁）。
import { randomUUID } from 'node:crypto'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { connQuery, nowUtcSql, parseJsonSafe, sqlDateToMs, withTransaction } from '../db/pool.js'
import { config, POINT_PACKAGES } from '../config/env.js'
import { ApiError } from '../errors.js'
import { sha256Hex } from './authCrypto.js'

export interface AccountRow extends RowDataPacket {
  balance: number
  total_earned: number
  total_spent: number
}

export function cnToday(): string {
  // 固定 Asia/Shanghai（UTC+8）
  const ms = Date.now() + 8 * 3600 * 1000
  return new Date(ms).toISOString().slice(0, 10)
}

export function dateDiffDays(a: string, b: string): number {
  // a, b 为 YYYY-MM-DD；返回 (a - b) 的天数
  const ta = Date.parse(a + 'T00:00:00Z')
  const tb = Date.parse(b + 'T00:00:00Z')
  return Math.round((ta - tb) / 86_400_000)
}

export async function ledgerApply(
  conn: PoolConnection,
  uid: number,
  delta: number,
  type: string,
  note: string,
  refId?: string | null
): Promise<number> {
  const now = nowUtcSql()
  await conn.query(
    'UPDATE mh_points_accounts SET balance = balance + ?, total_earned = total_earned + GREATEST(?, 0), total_spent = total_spent + GREATEST(-?, 0), updated_at = ? WHERE user_id = ?',
    [delta, delta, delta, now, uid]
  )
  const rows = await connQuery<RowDataPacket[]>(conn, 'SELECT balance FROM mh_points_accounts WHERE user_id = ?', [uid])
  const bal = Number(rows[0]?.balance || 0)
  await conn.query(
    'INSERT INTO mh_points_ledger (user_id, delta, balance_after, type, ref_id, note, created_at) VALUES (?,?,?,?,?,?,?)',
    [uid, delta, bal, type, refId ?? null, note ? [...note].slice(0, 255).join('') : null, now]
  )
  return bal
}

export async function ensureAccount(conn: PoolConnection, uid: number): Promise<{ balance: number; total_earned: number; total_spent: number }> {
  const rows = await connQuery<AccountRow[]>(
    conn,
    'SELECT balance, total_earned, total_spent FROM mh_points_accounts WHERE user_id = ? FOR UPDATE',
    [uid]
  )
  let acc = rows[0]
  if (!acc) {
    const now = nowUtcSql()
    await conn.query(
      'INSERT INTO mh_points_accounts (user_id, balance, total_earned, total_spent, created_at, updated_at) VALUES (?,0,0,0,?,?)',
      [uid, now, now]
    )
    if (config.signupBonus > 0) {
      await ledgerApply(conn, uid, config.signupBonus, 'signup', '新用户注册赠送')
    }
    const again = await connQuery<AccountRow[]>(
      conn,
      'SELECT balance, total_earned, total_spent FROM mh_points_accounts WHERE user_id = ?',
      [uid]
    )
    acc = again[0] as AccountRow
  }
  return { balance: Number(acc.balance), total_earned: Number(acc.total_earned), total_spent: Number(acc.total_spent) }
}

export function ledgerOut(r: RowDataPacket): {
  id: number
  delta: number
  balanceAfter: number
  type: string
  note: string
  createdAt: number
} {
  return {
    id: Number(r.id),
    delta: Number(r.delta),
    balanceAfter: Number(r.balance_after),
    type: String(r.type),
    note: String(r.note || ''),
    createdAt: sqlDateToMs(r.created_at)
  }
}

export function estimateTokensChars(chars: number): number {
  return chars > 0 ? Math.max(1, Math.floor(chars / 3.2)) : 0
}

export function estimatePromptTokens(messages: unknown): number {
  let chars = 0
  if (Array.isArray(messages)) {
    for (const m of messages) {
      if (!m || typeof m !== 'object') continue
      const obj = m as Record<string, unknown>
      const c = obj.content
      if (typeof c === 'string') chars += [...c].length
      else if (c !== null && c !== undefined) {
        try {
          chars += [...JSON.stringify(c)].length
        } catch {
          /* ignore */
        }
      }
      if (obj.tool_calls) {
        try {
          chars += [...JSON.stringify(obj.tool_calls)].length
        } catch {
          /* ignore */
        }
      }
    }
  }
  return Math.max(1, estimateTokensChars(chars))
}

export function pointsCost(promptTokens: number, completionTokens: number): { total: number; cost: number } {
  const total = Math.max(0, Math.trunc(promptTokens || 0)) + Math.max(0, Math.trunc(completionTokens || 0))
  if (total <= 0) return { total: 0, cost: 0 }
  const cost = Math.max(1, Math.ceil(total / config.tokensPerPoint))
  return { total, cost }
}

export interface ChargeInput {
  uid: number
  model: string
  promptTokens: number
  completionTokens: number
  /** 幂等键：服务端 Agent 用 runId + turnIndex；旧接口/其他地方用随机 ID */
  runId?: string
  turnIndex?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  costUsd?: number
  /** 可覆盖记账备注里的模型标签 */
  notePrefix?: string
}

export interface ChargeResult {
  totalTokens: number
  cost: number
  charged: number
  balanceAfter: number
  duplicate?: boolean
}

/** 按 tokens 扣积分（1 积分 / TOKENS_PER_POINT tokens，向上取整）；余额不足最多扣到 0。 */
export async function chargeTokens(input: ChargeInput): Promise<ChargeResult> {
  const uid = input.uid
  const model = (input.model || 'minihub-agent').slice(0, 64)
  const { total, cost } = pointsCost(input.promptTokens, input.completionTokens)
  if (total <= 0) {
    return { totalTokens: 0, cost: 0, charged: 0, balanceAfter: 0 }
  }
  const runId = input.runId || 'legacy:' + randomUUID()
  const turnIndex = input.turnIndex ?? 0

  return withTransaction(async (conn) => {
    await ensureAccount(conn, uid)
    // 幂等：同一 run/turn 已扣过费则直接返回
    const existing = await connQuery<RowDataPacket[]>(
      conn,
      'SELECT id, points, prompt_tokens, completion_tokens FROM mh_ai_usage WHERE user_id = ? AND run_id = ? AND turn_index = ? FOR UPDATE',
      [uid, runId, turnIndex]
    )
    if (existing[0]) {
      const balRows = await connQuery<RowDataPacket[]>(conn, 'SELECT balance FROM mh_points_accounts WHERE user_id = ?', [uid])
      return {
        totalTokens: Number(existing[0].prompt_tokens || 0) + Number(existing[0].completion_tokens || 0),
        cost: Number(existing[0].points || 0),
        charged: 0,
        balanceAfter: Number(balRows[0]?.balance || 0),
        duplicate: true
      }
    }
    const balRows = await connQuery<RowDataPacket[]>(
      conn,
      'SELECT balance FROM mh_points_accounts WHERE user_id = ? FOR UPDATE',
      [uid]
    )
    const bal = Number(balRows[0]?.balance || 0)
    const charged = Math.min(cost, Math.max(0, bal))
    let balanceAfter = bal
    if (charged > 0) {
      const prefix = input.notePrefix || '内置模型'
      let note = `${prefix} ${model} · ${total} tokens`
      if (charged < cost) note += `（应付 ${cost} 积分，余额不足，实扣 ${charged}）`
      balanceAfter = await ledgerApply(conn, uid, -charged, 'consume', note, `run:${runId}:${turnIndex}`)
    }
    const now = nowUtcSql()
    await conn.query(
      'INSERT INTO mh_ai_usage (user_id, model, prompt_tokens, completion_tokens, points, created_at, run_id, turn_index, cache_read_tokens, cache_write_tokens, cost_usd) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [
        uid,
        model,
        Math.max(0, Math.trunc(input.promptTokens || 0)),
        Math.max(0, Math.trunc(input.completionTokens || 0)),
        cost,
        now,
        runId,
        turnIndex,
        Math.max(0, Math.trunc(input.cacheReadTokens || 0)),
        Math.max(0, Math.trunc(input.cacheWriteTokens || 0)),
        input.costUsd ?? 0
      ]
    )
    return { totalTokens: total, cost, charged, balanceAfter }
  })
}

export async function getPointsMe(uid: number): Promise<Record<string, unknown>> {
  return withTransaction(async (conn) => {
    const acc = await ensureAccount(conn, uid)
    const today = cnToday()
    const rows = await connQuery<RowDataPacket[]>(
      conn,
      "SELECT DATE_FORMAT(checkin_date, '%Y-%m-%d') AS checkin_date, streak, reward FROM mh_checkins WHERE user_id = ? ORDER BY checkin_date DESC LIMIT 1",
      [uid]
    )
    const last = rows[0]
    let checkedToday = false
    let streak = 0
    let todayReward = 0
    if (last) {
      const diff = dateDiffDays(today, String(last.checkin_date))
      if (diff === 0) {
        checkedToday = true
        streak = Number(last.streak)
        todayReward = Number(last.reward)
      } else if (diff === 1) {
        streak = Number(last.streak)
      }
    }
    const nextStreak = streak + 1
    const nextReward = nextStreak % 7 === 0 ? config.checkinDay7 : config.checkinBase
    return {
      balance: acc.balance,
      totalEarned: acc.total_earned,
      totalSpent: acc.total_spent,
      checkedInToday: checkedToday,
      streak,
      todayReward: checkedToday ? todayReward : 0,
      nextReward,
      tokensPerPoint: config.tokensPerPoint,
      signupBonus: config.signupBonus,
      checkinBase: config.checkinBase,
      checkinDay7: config.checkinDay7
    }
  })
}

export async function doCheckin(uid: number): Promise<Record<string, unknown>> {
  const today = cnToday()
  return withTransaction(async (conn) => {
    await ensureAccount(conn, uid)
    const existingRows = await connQuery<RowDataPacket[]>(
      conn,
      'SELECT streak, reward FROM mh_checkins WHERE user_id = ? AND checkin_date = ?',
      [uid, today]
    )
    const existing = existingRows[0]
    if (existing) {
      const accRows = await connQuery<RowDataPacket[]>(conn, 'SELECT balance FROM mh_points_accounts WHERE user_id = ?', [uid])
      return {
        ok: true,
        alreadyCheckedIn: true,
        reward: Number(existing.reward),
        streak: Number(existing.streak),
        balance: Number(accRows[0]?.balance || 0)
      }
    }
    const lastRows = await connQuery<RowDataPacket[]>(
      conn,
      "SELECT DATE_FORMAT(checkin_date, '%Y-%m-%d') AS checkin_date, streak FROM mh_checkins WHERE user_id = ? ORDER BY checkin_date DESC LIMIT 1",
      [uid]
    )
    const last = lastRows[0]
    const streak = last && dateDiffDays(today, String(last.checkin_date)) === 1 ? Number(last.streak) + 1 : 1
    const reward = streak % 7 === 0 ? config.checkinDay7 : config.checkinBase
    try {
      await conn.query(
        'INSERT INTO mh_checkins (user_id, checkin_date, streak, reward, created_at) VALUES (?,?,?,?,?)',
        [uid, today, streak, reward, nowUtcSql()]
      )
      const bal = await ledgerApply(conn, uid, reward, 'checkin', `每日签到 · 连续 ${streak} 天`)
      return { ok: true, alreadyCheckedIn: false, reward, streak, balance: bal }
    } catch (e) {
      const err = e as { code?: string }
      if (err?.code === 'ER_DUP_ENTRY') {
        const accRows = await connQuery<RowDataPacket[]>(conn, 'SELECT balance FROM mh_points_accounts WHERE user_id = ?', [uid])
        return { ok: true, alreadyCheckedIn: true, reward: 0, streak, balance: Number(accRows[0]?.balance || 0) }
      }
      throw e
    }
  })
}

export async function getLedger(uid: number, limit = 50, beforeId = 0, kind = ''): Promise<Record<string, unknown>> {
  const lim = Math.max(1, Math.min(100, Math.trunc(limit || 50)))
  const kindSql = kind === 'consume' ? ' AND delta < 0' : kind === 'earn' ? ' AND delta > 0' : ''
  return withTransaction(async (conn) => {
    await ensureAccount(conn, uid)
    const countRows = await connQuery<RowDataPacket[]>(
      conn,
      'SELECT COUNT(*) AS n FROM mh_points_ledger WHERE user_id = ?' + kindSql,
      [uid]
    )
    const total = Number(countRows[0]?.n || 0)
    const rows =
      beforeId && beforeId > 0
        ? await connQuery<RowDataPacket[]>(
            conn,
            'SELECT * FROM mh_points_ledger WHERE user_id = ? AND id < ?' + kindSql + ' ORDER BY id DESC LIMIT ?',
            [uid, beforeId, lim + 1]
          )
        : await connQuery<RowDataPacket[]>(
            conn,
            'SELECT * FROM mh_points_ledger WHERE user_id = ?' + kindSql + ' ORDER BY id DESC LIMIT ?',
            [uid, lim + 1]
          )
    const hasMore = rows.length > lim
    return { entries: rows.slice(0, lim).map(ledgerOut), total, hasMore }
  })
}

export function getPackages(): Record<string, unknown> {
  return { packages: POINT_PACKAGES, redeemEnabled: true, tokensPerPoint: config.tokensPerPoint }
}

export async function redeemCode(uid: number, rawCode: string): Promise<Record<string, unknown>> {
  const code = String(rawCode || '').replace(/\s+/g, '').toUpperCase()
  if (!code) throw new ApiError(400, '请输入兑换码')
  const h = sha256Hex(code)
  return withTransaction(async (conn) => {
    await ensureAccount(conn, uid)
    const rows = await connQuery<RowDataPacket[]>(conn, 'SELECT * FROM mh_redeem_codes WHERE code_hash = ? FOR UPDATE', [h])
    const c = rows[0]
    if (!c) throw new ApiError(404, '兑换码不存在或已被使用')
    if (c.status !== 'unused') throw new ApiError(409, '兑换码已被使用或已停用')
    if (c.expires_at && String(c.expires_at) < nowUtcSql()) throw new ApiError(410, '兑换码已过期')
    await conn.query("UPDATE mh_redeem_codes SET status='used', used_by=?, used_at=? WHERE code_hash=? AND status='unused'", [
      uid,
      nowUtcSql(),
      h
    ])
    const pts = Number(c.points)
    const bal = await ledgerApply(conn, uid, pts, 'recharge', '兑换码充值', String(c.code_hint || ''))
    return { ok: true, points: pts, balance: bal }
  })
}

export function isInsufficientPointsError(e: unknown): boolean {
  return e instanceof ApiError && e.status === 402
}

export { parseJsonSafe }
