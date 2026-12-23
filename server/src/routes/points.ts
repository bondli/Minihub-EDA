// 用途：积分接口（我的积分/签到/流水/套餐/兑换码）。
import { Router, type Request } from 'express'
import { config } from '../config/env.js'
import { requireUser, uidOf } from '../middleware/auth.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import { doCheckin, getLedger, getPackages, getPointsMe, redeemCode } from '../services/pointsService.js'
import { createPayOrder, getPayOrder, payBaseFromRequest } from '../services/payService.js'

const router = Router()
const limiter = createRateLimiter(config.rateLimitPerMin).middleware

router.use(limiter, requireUser)

function requestBase(req: Request): string {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim()
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim()
  return payBaseFromRequest(proto, host)
}

router.get('/me', async (req, res, next) => {
  try {
    res.json(await getPointsMe(uidOf(req)))
  } catch (e) {
    next(e)
  }
})

router.post('/checkin', async (req, res, next) => {
  try {
    res.json(await doCheckin(uidOf(req)))
  } catch (e) {
    next(e)
  }
})

router.get('/ledger', async (req, res, next) => {
  try {
    const limit = Number.parseInt(String(req.query.limit ?? '50'), 10) || 50
    const beforeId = Number.parseInt(String(req.query.before_id ?? '0'), 10) || 0
    const kind = String(req.query.kind ?? '')
    res.json(await getLedger(uidOf(req), limit, beforeId, kind === 'consume' || kind === 'earn' ? kind : ''))
  } catch (e) {
    next(e)
  }
})

router.get('/packages', async (_req, res, next) => {
  try {
    res.json(getPackages())
  } catch (e) {
    next(e)
  }
})

router.post('/redeem', async (req, res, next) => {
  try {
    const body = (req.body || {}) as { code?: unknown }
    res.json(await redeemCode(uidOf(req), String(body.code || '')))
  } catch (e) {
    next(e)
  }
})

// 创建充值订单（生成收款二维码链接）
router.post('/orders', async (req, res, next) => {
  try {
    const body = (req.body || {}) as { packageId?: unknown }
    res.json(await createPayOrder(uidOf(req), String(body.packageId || '').trim(), requestBase(req)))
  } catch (e) {
    next(e)
  }
})

// 轮询订单状态（付款成功后 status=paid）
router.get('/orders/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    if (!Number.isInteger(id) || id <= 0) {
      res.status(404).json({ detail: '订单不存在' })
      return
    }
    res.json(await getPayOrder(uidOf(req), id, requestBase(req)))
  } catch (e) {
    next(e)
  }
})

export default router
