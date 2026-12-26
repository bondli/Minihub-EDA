// 用途：积分管理 CLI（替代 server/admin_points.py）：生成兑换码、手动加减积分、查询用户。
// 用法：
//   npm run admin -- gen-codes --points 600 --count 10 --batch test [--expires 2027-01-01]
//   npm run admin -- add-points --user alice --points 200 --note "活动赠送"
//   npm run admin -- user --user alice
//   npm run admin -- reset-password --user admin --password 新密码
import { randomInt } from 'node:crypto'
import { closePool, connQuery, nowUtcSql, sqlDateToMs, withTransaction } from '../db/pool.js'
import { runMigrations } from '../db/migrate.js'
import { ensureAccount, ledgerApply } from '../services/pointsService.js'
import { hashPassword, sha256Hex } from '../services/authCrypto.js'
import type { RowDataPacket } from 'mysql2/promise'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function randomCode(): string {
  const groups: string[] = []
  for (let g = 0; g < 3; g++) {
    let s = ''
    for (let i = 0; i < 4; i++) s += ALPHABET[randomInt(0, ALPHABET.length)]
    groups.push(s)
  }
  return 'MH-' + groups.join('-')
}

interface Parsed {
  cmd: string
  flags: Record<string, string>
}

function parseArgs(argv: string[]): Parsed {
  const cmd = argv[0] || ''
  const flags: Record<string, string> = {}
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const key = a.slice(2)
    const eq = key.indexOf('=')
    if (eq >= 0) {
      flags[key.slice(0, eq)] = key.slice(eq + 1)
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      flags[key] = argv[++i]
    } else {
      flags[key] = 'true'
    }
  }
  return { cmd, flags }
}

function intFlag(flags: Record<string, string>, name: string, required = false): number {
  const raw = flags[name]
  if (raw === undefined) {
    if (required) throw new Error(`缺少 --${name}`)
    return 0
  }
  const n = Number.parseInt(raw, 10)
  if (!Number.isFinite(n)) throw new Error(`--${name} 必须是整数`)
  return n
}

async function cmdGenCodes(flags: Record<string, string>): Promise<void> {
  const points = intFlag(flags, 'points', true)
  if (points <= 0) throw new Error('--points 必须大于 0')
  const count = Math.max(1, Math.min(1000, intFlag(flags, 'count') || 1))
  const batch = (flags.batch || '').trim() || null
  const expiresRaw = (flags.expires || '').trim()
  let expiresAt: string | null = null
  if (expiresRaw) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(expiresRaw)) throw new Error('--expires 格式应为 YYYY-MM-DD 或 YYYY-MM-DD HH:mm:ss')
    expiresAt = expiresRaw.length === 10 ? expiresRaw + ' 23:59:59' : expiresRaw.replace('T', ' ').slice(0, 19)
  }
  const codes: string[] = []
  await withTransaction(async (conn) => {
    for (let i = 0; i < count; i++) {
      let code = ''
      for (let attempt = 0; attempt < 10; attempt++) {
        const candidate = randomCode()
        const h = sha256Hex(candidate)
        try {
          await conn.query(
            'INSERT INTO mh_redeem_codes (code_hash, code_hint, points, status, batch, expires_at, created_at) VALUES (?,?,?,?,?,?,?)',
            [h, '****' + candidate.slice(-4), points, 'unused', batch, expiresAt, nowUtcSql()]
          )
          code = candidate
          break
        } catch (e) {
          if ((e as { code?: string }).code !== 'ER_DUP_ENTRY') throw e
        }
      }
      if (!code) throw new Error('生成兑换码冲突次数过多，请重试')
      codes.push(code)
    }
  })
  console.log(JSON.stringify({ ok: true, points, count: codes.length, batch, expiresAt, codes }))
}

async function findUser(conn: any, username: string): Promise<RowDataPacket> {
  const rows = await connQuery<RowDataPacket[]>(conn, 'SELECT id, username, created_at FROM mh_users WHERE username = ?', [username])
  if (!rows[0]) throw new Error(`用户不存在: ${username}`)
  return rows[0]
}

async function cmdAddPoints(flags: Record<string, string>): Promise<void> {
  const username = (flags.user || '').trim()
  if (!username) throw new Error('缺少 --user')
  const points = intFlag(flags, 'points', true)
  if (points === 0) throw new Error('--points 不能为 0')
  const note = (flags.note || '管理员调整').slice(0, 200)
  const result = await withTransaction(async (conn) => {
    const user = await findUser(conn, username)
    const uid = Number(user.id)
    await ensureAccount(conn, uid)
    const balance = await ledgerApply(conn, uid, points, 'admin', note, 'admin-cli')
    return { ok: true, user: username, userId: uid, delta: points, balance }
  })
  console.log(JSON.stringify(result))
}

async function cmdUser(flags: Record<string, string>): Promise<void> {
  const username = (flags.user || '').trim()
  if (!username) throw new Error('缺少 --user')
  const result = await withTransaction(async (conn) => {
    const user = await findUser(conn, username)
    const uid = Number(user.id)
    const acc = await ensureAccount(conn, uid)
    const lastCheckin = await connQuery<RowDataPacket[]>(
      conn,
      "SELECT DATE_FORMAT(checkin_date, '%Y-%m-%d') AS checkin_date, streak, reward FROM mh_checkins WHERE user_id = ? ORDER BY checkin_date DESC LIMIT 1",
      [uid]
    )
    const recent = await connQuery<RowDataPacket[]>(
      conn,
      'SELECT id, delta, balance_after, type, note, created_at FROM mh_points_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 10',
      [uid]
    )
    return {
      user: { id: String(uid), name: String(user.username), createdAt: sqlDateToMs(user.created_at) },
      balance: acc.balance,
      totalEarned: acc.total_earned,
      totalSpent: acc.total_spent,
      lastCheckin: lastCheckin[0] ? { date: String(lastCheckin[0].checkin_date), streak: Number(lastCheckin[0].streak), reward: Number(lastCheckin[0].reward) } : null,
      recentLedger: recent.map((r) => ({
        id: Number(r.id),
        delta: Number(r.delta),
        balanceAfter: Number(r.balance_after),
        type: String(r.type),
        note: String(r.note || ''),
        createdAt: sqlDateToMs(r.created_at)
      }))
    }
  })
  console.log(JSON.stringify(result, null, 2))
}

// 管理员重置用户密码（直接写入新的 scrypt 哈希，旧密码作废；默认清掉该用户现有会话强制重新登录）
async function cmdResetPassword(flags: Record<string, string>): Promise<void> {
  const username = (flags.user || '').trim()
  const password = flags.password || flags['new-password'] || ''
  if (!username) throw new Error('缺少 --user')
  if (!password) throw new Error('缺少 --password')
  if (password.length < 6) throw new Error('密码至少 6 位')
  if (password.length > 128) throw new Error('密码最多 128 位')
  const keepSessions = flags['keep-sessions'] === 'true'
  const result = await withTransaction(async (conn) => {
    const user = await findUser(conn, username)
    const uid = Number(user.id)
    await conn.query('UPDATE mh_users SET pass_hash = ? WHERE id = ?', [hashPassword(password), uid])
    let sessionsCleared = 0
    if (!keepSessions) {
      const r = await conn.query('DELETE FROM mh_sessions WHERE user_id = ?', [uid])
      sessionsCleared = Number((r[0] as { affectedRows?: number }).affectedRows || 0)
    }
    return { ok: true, user: username, userId: uid, sessionsCleared }
  })
  console.log(JSON.stringify(result))
}

async function main(): Promise<void> {
  const { cmd, flags } = parseArgs(process.argv.slice(2))
  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log('用法: npm run admin -- <gen-codes|add-points|user|reset-password> [options]')
    console.log('  gen-codes  --points 600 --count 10 [--batch test] [--expires 2027-01-01]')
    console.log('  add-points --user alice --points 200 [--note "说明"]')
    console.log('  user       --user alice')
    console.log('  reset-password --user alice --password 新密码 [--keep-sessions true]')
    return
  }
  if (cmd !== 'gen-codes' && cmd !== 'add-points' && cmd !== 'user' && cmd !== 'reset-password') {
    throw new Error(`未知命令: ${cmd}`)
  }
  // 管理命令前确保表结构存在
  await runMigrations((m) => console.error(m))
  if (cmd === 'gen-codes') await cmdGenCodes(flags)
  else if (cmd === 'add-points') await cmdAddPoints(flags)
  else if (cmd === 'user') await cmdUser(flags)
  else await cmdResetPassword(flags)
}

main()
  .then(async () => {
    await closePool()
    process.exit(0)
  })
  .catch(async (e) => {
    console.error('[admin] 失败:', e instanceof Error ? e.message : e)
    await closePool().catch(() => undefined)
    process.exit(1)
  })
