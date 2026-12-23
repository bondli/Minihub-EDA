// 用途：内置扫码收款页（公开页面，手机扫码打开）：展示订单金额与积分，点击确认支付后回调入账。
import { Router, type Request, type Response, type NextFunction } from 'express'
import { ApiError } from '../errors.js'
import { confirmPayOrderByToken, getPayOrderByToken, payBaseFromRequest } from '../services/payService.js'

const router = Router()

function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}

function baseOf(req: Request): string {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim()
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim()
  return payBaseFromRequest(proto, host)
}

function pageHtml(order: Record<string, unknown> | null, token: string): string {
  if (!order) {
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>收款单不存在</title><style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f3f6f9;margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;color:#0f172a}.box{background:#fff;border-radius:16px;padding:28px 24px;box-shadow:0 10px 30px rgba(15,23,42,.08);text-align:center;max-width:320px}</style></head><body><div class="box"><h2>收款单不存在</h2><p style="color:#64748b;font-size:14px">请回到 Minihub EDA 重新获取二维码。</p></div></body></html>`
  }
  const status = String(order.status || 'pending')
  const price = Number(order.price || 0).toFixed(2)
  const points = Number(order.points || 0)
  const pkgName = esc(order.packageName)
  const orderNo = esc(order.orderNo)
  const paidBox = status === 'paid' ? 'block' : 'none'
  const pendingBox = status === 'pending' ? 'block' : 'none'
  const expiredBox = status === 'expired' ? 'block' : 'none'
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Minihub 扫码收款</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;background:linear-gradient(160deg,#e8fff9 0%,#f3f6f9 45%,#eef4ff 100%);font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#0f172a}
  .card{width:100%;max-width:360px;background:#fff;border-radius:20px;padding:26px 22px 22px;box-shadow:0 18px 50px rgba(15,23,42,.12);border:1px solid #e2e8f0}
  .brand{display:flex;align-items:center;justify-content:center;gap:8px;font-size:13px;color:#0f766e;font-weight:600;letter-spacing:.04em}
  .dot{width:8px;height:8px;border-radius:50%;background:#40f0d0;box-shadow:0 0 0 4px rgba(64,240,208,.18)}
  .name{text-align:center;margin:18px 0 4px;font-size:18px;font-weight:700}
  .amount{text-align:center;font-size:38px;font-weight:800;letter-spacing:-.02em;margin:6px 0 2px}
  .amount small{font-size:20px;font-weight:700;margin-right:2px}
  .sub{text-align:center;color:#64748b;font-size:13px;margin-bottom:18px}
  .info{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:10px 14px;font-size:12.5px;color:#475569;display:grid;gap:6px;margin-bottom:18px}
  .info div{display:flex;justify-content:space-between;gap:10px}
  .info b{color:#0f172a;font-weight:600;word-break:break-all;text-align:right}
  .btn{width:100%;height:46px;border:0;border-radius:12px;background:#0f766e;color:#fff;font-size:15px;font-weight:600;cursor:pointer;transition:filter .15s}
  .btn:hover{filter:brightness(1.08)}
  .btn:disabled{opacity:.6;cursor:default}
  .ok{background:#ecfdf5;border:1px solid #a7f3d0;color:#047857;border-radius:12px;padding:16px;text-align:center}
  .ok .big{font-size:24px;font-weight:800;margin-bottom:4px}
  .exp{background:#fff7ed;border:1px solid #fed7aa;color:#c2410c;border-radius:12px;padding:16px;text-align:center;font-size:14px}
  .err{display:none;margin-top:12px;color:#dc2626;font-size:13px;text-align:center}
  .note{margin-top:14px;color:#94a3b8;font-size:11.5px;text-align:center;line-height:1.6}
</style>
</head>
<body>
  <div class="card">
    <div class="brand"><span class="dot"></span>MINIHUB 扫码收款</div>
    <div class="name" id="pkg-name">${pkgName}</div>
    <div class="amount"><small>¥</small>${price}</div>
    <div class="sub">支付后到账 <b id="pkg-points">${points.toLocaleString()}</b> 积分</div>
    <div class="info">
      <div><span>订单号</span><b>${orderNo}</b></div>
      <div><span>收款商品</span><b>Minihub 积分 · ${pkgName}</b></div>
    </div>
    <div id="pending-box" style="display:${pendingBox}">
      <button class="btn" id="pay-btn">确认支付 ¥${price}</button>
      <div class="err" id="pay-err"></div>
      <div class="note">内置扫码收款页 · 点击「确认支付」后桌面端会自动到账</div>
    </div>
    <div id="paid-box" style="display:${paidBox}">
      <div class="ok">
        <div class="big" id="paid-points">支付成功</div>
        <div id="paid-balance">积分已到账，桌面端将自动更新余额</div>
      </div>
      <div class="note">可以关闭本页面</div>
    </div>
    <div id="expired-box" style="display:${expiredBox}">
      <div class="exp">二维码已过期，请回到 Minihub EDA 重新选择积分卡获取新的二维码。</div>
    </div>
  </div>
<script>
(function () {
  var token = ${JSON.stringify(token)};
  var price = ${JSON.stringify(price)};
  var btn = document.getElementById('pay-btn');
  if (!btn) return;
  btn.addEventListener('click', function () {
    btn.disabled = true;
    btn.textContent = '支付处理中…';
    fetch('/pay/' + encodeURIComponent(token) + '/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.detail || '支付失败，请重试');
        return j;
      });
    }).then(function (j) {
      document.getElementById('pending-box').style.display = 'none';
      document.getElementById('paid-box').style.display = 'block';
      var pts = (j.order && j.order.points) || 0;
      document.getElementById('paid-points').textContent = '+' + Number(pts).toLocaleString() + ' 积分';
      document.getElementById('paid-balance').textContent = '当前余额 ' + Number(j.balance || 0).toLocaleString() + ' 积分';
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = '重新支付 ¥' + price;
      var el = document.getElementById('pay-err');
      el.textContent = e.message || '支付失败';
      el.style.display = 'block';
    });
  });
})();
</script>
</body>
</html>`
}

router.get('/pay/:token', async (req, res, next) => {
  try {
    const token = String(req.params.token || '')
    let order: Record<string, unknown> | null = null
    if (/^[a-f0-9]{48}$/.test(token)) {
      order = await getPayOrderByToken(token, baseOf(req))
    }
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'")
    res.setHeader('Cache-Control', 'no-store')
    res.status(order ? 200 : 404).type('html').send(pageHtml(order, token))
  } catch (e) {
    next(e)
  }
})

router.post('/pay/:token/confirm', async (req, res, next) => {
  try {
    const token = String(req.params.token || '')
    if (!/^[a-f0-9]{48}$/.test(token)) throw new ApiError(404, '收款单不存在')
    res.setHeader('Cache-Control', 'no-store')
    res.json(await confirmPayOrderByToken(token, baseOf(req)))
  } catch (e) {
    next(e)
  }
})

export default router
