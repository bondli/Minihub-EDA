// 用途：积分充值订单（内置扫码收款页）：创建订单、查询订单、收款页信息、确认支付入账。
import { randomBytes } from 'node:crypto'
import type { RowDataPacket } from 'mysql2/promise'
import { config, POINT_PACKAGES } from '../config/env.js'
import { connQuery, nowUtcSql, query, sqlDateToMs, withTransaction } from '../db/pool.js'
import { ApiError } from '../errors.js'
import { ensureAccount, ledgerApply } from './pointsService.js'

interface PayOrderRow extends RowDataPacket {
  id: number
  order_no: string
  user_id: number
  package_id: string
  package_name: string
  amount_cents: number
  points: number
  status: string
  qr_token: string
  paid_at: string | null
  expires_at: string
  created_at: string
}

function addMinutesSql(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString().slice(0, 19).replace('T', ' ')
}

function orderOut(r: PayOrderRow, baseUrl: string): Record<string, unknown> {
  return {
    id: Number(r.id),
    orderNo: String(r.order_no),
    packageId: String(r.package_id),
    packageName: String(r.package_name),
    priceCents: Number(r.amount_cents),
    price: Number(r.amount_cents) / 100,
    points: Number(r.points),
    status: String(r.status),
    qrUrl: baseUrl.replace(/\/+$/, '') + '/pay/' + String(r.qr_token),
    createdAt: sqlDateToMs(r.created_at),
    expiresAt: sqlDateToMs(r.expires_at),
    paidAt: r.paid_at ? sqlDateToMs(r.paid_at) : null
  }
}

async function balanceOf(uid: number): Promise<number> {
  const rows = await query<RowDataPacket[]>('SELECT balance FROM mh_points_accounts WHERE user_id = ?', [uid])
  return Number(rows[0]?.balance || 0)
}

/** 收款页基地址：优先 PAY_BASE_URL，否则按当前请求的协议 + Host 推导 */
export function payBaseFromRequest(proto: string, host: string): string {
  if (config.payBaseUrl) return config.payBaseUrl
  return proto + '://' + host
}

export async function createPayOrder(uid: number, packageId: string, baseUrl: string): Promise<Record<string, unknown>> {
  const pkg = POINT_PACKAGES.find((p) => p.id === packageId)
  if (!pkg) throw new ApiError(400, '积分套餐不存在')
  const now = nowUtcSql()
  const orderNo = 'MH' + Date.now() + randomBytes(3).toString('hex').toUpperCase()
  const qrToken = randomBytes(24).toString('hex')
  const expiresAt = addMinutesSql(config.payOrderTtlMinutes)
  const totalPoints = pkg.points + pkg.bonus
  const result = await withTransaction(async (conn) => {
    await conn.query(
      'INSERT INTO mh_pay_orders (order_no, user_id, package_id, package_name, amount_cents, points, status, qr_token, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [orderNo, uid, pkg.id, pkg.name, pkg.priceCents, totalPoints, 'pending', qrToken, expiresAt, now]
    )
    const rows = await connQuery<PayOrderRow[]>(
      conn,
      'SELECT * FROM mh_pay_orders WHERE order_no = ?',
      [orderNo]
    )
    return rows[0] as PayOrderRow
  })
  return { order: orderOut(result, baseUrl), balance: await balanceOf(uid) }
}

export async function getPayOrder(uid: number, orderId: number, baseUrl: string): Promise<Record<string, unknown>> {
  const rows = await query<PayOrderRow[]>('SELECT * FROM mh_pay_orders WHERE id = ? AND user_id = ?', [orderId, uid])
  let row = rows[0]
  if (!row) throw new ApiError(404, '订单不存在')
  if (row.status === 'pending' && String(row.expires_at) < nowUtcSql()) {
    await query('UPDATE mh_pay_orders SET status = ? WHERE id = ? AND status = ?', ['expired', orderId, 'pending'])
    row = { ...row, status: 'expired' }
  }
  return { order: orderOut(row, baseUrl), balance: await balanceOf(uid) }
}

/** 收款页按 qr_token 查询订单（公开，供手机扫码页展示） */
export async function getPayOrderByToken(token: string, baseUrl: string): Promise<Record<string, unknown> | null> {
  const rows = await query<PayOrderRow[]>('SELECT * FROM mh_pay_orders WHERE qr_token = ? LIMIT 1', [token])
  let row = rows[0]
  if (!row) return null
  if (row.status === 'pending' && String(row.expires_at) < nowUtcSql()) {
    await query('UPDATE mh_pay_orders SET status = ? WHERE id = ? AND status = ?', ['expired', Number(row.id), 'pending'])
    row = { ...row, status: 'expired' }
  }
  return orderOut(row, baseUrl)
}

/** 内置收款页点击「确认支付」：事务内标记已支付并给用户入账（幂等） */
export async function confirmPayOrderByToken(token: string, baseUrl: string): Promise<Record<string, unknown>> {
  return withTransaction(async (conn) => {
    const rows = await connQuery<PayOrderRow[]>(conn, 'SELECT * FROM mh_pay_orders WHERE qr_token = ? FOR UPDATE', [token])
    const row = rows[0]
    if (!row) throw new ApiError(404, '收款单不存在')
    if (row.status === 'paid') {
      const balRows = await connQuery<RowDataPacket[]>(conn, 'SELECT balance FROM mh_points_accounts WHERE user_id = ?', [Number(row.user_id)])
      return { order: orderOut(row, baseUrl), balance: Number(balRows[0]?.balance || 0), alreadyPaid: true }
    }
    if (row.status !== 'pending') throw new ApiError(409, '收款单已失效，请回到应用重新获取二维码')
    if (String(row.expires_at) < nowUtcSql()) {
      await conn.query('UPDATE mh_pay_orders SET status = ? WHERE id = ?', ['expired', Number(row.id)])
      throw new ApiError(410, '收款单已过期，请回到应用重新获取二维码')
    }
    const now = nowUtcSql()
    await conn.query('UPDATE mh_pay_orders SET status = ?, paid_at = ? WHERE id = ?', ['paid', now, Number(row.id)])
    await ensureAccount(conn, Number(row.user_id))
    const bal = await ledgerApply(
      conn,
      Number(row.user_id),
      Number(row.points),
      'recharge',
      '扫码充值 · ' + String(row.package_name) + '（' + String(row.order_no) + '）',
      String(row.order_no)
    )
    const paid: PayOrderRow = { ...row, status: 'paid', paid_at: now }
    return { order: orderOut(paid, baseUrl), balance: bal, alreadyPaid: false }
  })
}


