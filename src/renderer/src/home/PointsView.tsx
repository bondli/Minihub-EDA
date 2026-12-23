// 用途：积分页面（左侧导航「积分」）：我的积分、每日签到、积分消耗/积分获取明细 Tab、充值积分卡浮层与扫码收款二维码。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointLedgerEntry, PointPackage, PointsMe, PointsPayOrder } from '@/types/ipc'
import { encodeQr } from '@/lib/qr'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Alert } from '@/components/ui/alert'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Coins, RefreshCw, CalendarCheck, CreditCard, Loader2, CheckCircle2, AlertCircle, ArrowLeft, Clock, ChevronLeft, ChevronRight, QrCode as QrCodeIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 20

const LEDGER_LABEL: Record<string, string> = {
  signup: '注册赠送',
  checkin: '每日签到',
  recharge: '充值 / 兑换',
  consume: '内置模型消耗',
  refund: '退款',
  admin_adjust: '管理员调整'
}

function fmtDate(ts: number): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

function fmtTime(ts: number): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return pad(d.getHours()) + ':' + pad(d.getMinutes())
}

function cleanErr(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** 零依赖 SVG 二维码（含 4 模块静区，白底黑码保证深色主题下也能扫） */
function QrCode({ value, size = 220 }: { value: string; size?: number }): JSX.Element {
  const matrix = useMemo(() => encodeQr(value), [value])
  const quiet = 4
  const full = matrix.size + quiet * 2
  let d = ''
  for (let r = 0; r < matrix.size; r++) {
    for (let c = 0; c < matrix.size; c++) {
      if (matrix.modules[r][c]) d += 'M' + (c + quiet) + ' ' + (r + quiet) + 'h1v1h-1z'
    }
  }
  return (
    <svg width={size} height={size} viewBox={'0 0 ' + full + ' ' + full} shapeRendering='crispEdges' role='img' aria-label='收款二维码'>
      <rect width={full} height={full} fill='#ffffff' />
      <path d={d} fill='#0b1220' />
    </svg>
  )
}

export default function PointsView(): JSX.Element {
  const [me, setMe] = useState<PointsMe | null>(null)
  const [packages, setPackages] = useState<PointPackage[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [tab, setTab] = useState<'consume' | 'earn'>('consume')
  const [ledgerEntries, setLedgerEntries] = useState<PointLedgerEntry[]>([])
  const [ledgerTotal, setLedgerTotal] = useState(0)
  const [ledgerHasMore, setLedgerHasMore] = useState(false)
  const [ledgerLoading, setLedgerLoading] = useState(false)
  const [pageIndex, setPageIndex] = useState(0)
  const cursorsRef = useRef<number[]>([0])
  const ledgerReqRef = useRef(0)
  const [checkinBusy, setCheckinBusy] = useState(false)
  const [checkinMsg, setCheckinMsg] = useState('')
  const [rechargeOpen, setRechargeOpen] = useState(false)
  const [stage, setStage] = useState<'cards' | 'pay'>('cards')
  const [creatingId, setCreatingId] = useState<string | null>(null)
  const [order, setOrder] = useState<PointsPayOrder | null>(null)
  const [orderBalance, setOrderBalance] = useState<number | null>(null)
  const [payErr, setPayErr] = useState('')

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setErr('')
    try {
      const [m, p] = await Promise.all([window.minihub.points.me(), window.minihub.points.packages()])
      setMe(m)
      setPackages(p.packages || [])
    } catch (e) {
      setErr(cleanErr(e))
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchLedger = useCallback(async (kind: 'consume' | 'earn', index: number): Promise<void> => {
    const reqId = ++ledgerReqRef.current
    const cursor = cursorsRef.current[index] ?? 0
    setLedgerLoading(true)
    try {
      const r = await window.minihub.points.ledger(PAGE_SIZE, cursor, kind)
      if (reqId !== ledgerReqRef.current) return
      setLedgerEntries(r.entries || [])
      setLedgerTotal(r.total || 0)
      setLedgerHasMore(!!r.hasMore)
      setPageIndex(index)
    } catch (e) {
      if (reqId !== ledgerReqRef.current) return
      setErr(cleanErr(e))
      setLedgerEntries([])
      setLedgerTotal(0)
      setLedgerHasMore(false)
    } finally {
      if (reqId === ledgerReqRef.current) setLedgerLoading(false)
    }
  }, [])

  const reloadLedger = useCallback(async (): Promise<void> => {
    cursorsRef.current = [0]
    await fetchLedger(tab, 0)
  }, [fetchLedger, tab])

  useEffect(() => {
    void load()
  }, [load])

  // 首次进入或切换 Tab 时，重置分页并加载对应类型的明细第一页
  useEffect(() => {
    cursorsRef.current = [0]
    void fetchLedger(tab, 0)
  }, [tab, fetchLedger])

  const doCheckin = async (): Promise<void> => {
    setCheckinBusy(true)
    setCheckinMsg('')
    setErr('')
    try {
      const r = await window.minihub.points.checkin()
      setCheckinMsg(r.alreadyCheckedIn ? '今天已经签过到啦' : '签到成功，获得 ' + r.reward + ' 积分')
      await Promise.all([load(), reloadLedger()])
    } catch (e) {
      setErr(cleanErr(e))
    } finally {
      setCheckinBusy(false)
    }
  }

  const openRecharge = (): void => {
    setStage('cards')
    setOrder(null)
    setOrderBalance(null)
    setPayErr('')
    setRechargeOpen(true)
  }

  const closeRecharge = (open: boolean): void => {
    setRechargeOpen(open)
    if (!open) {
      setStage('cards')
      setOrder(null)
      setOrderBalance(null)
      setPayErr('')
      setCreatingId(null)
    }
  }

  const startPay = async (pkg: PointPackage): Promise<void> => {
    setCreatingId(pkg.id)
    setPayErr('')
    try {
      const r = await window.minihub.points.createOrder(pkg.id)
      setOrder(r.order)
      setOrderBalance(r.balance)
      setStage('pay')
    } catch (e) {
      setPayErr(cleanErr(e))
    } finally {
      setCreatingId(null)
    }
  }

  // 收款浮层打开期间轮询订单状态，扫码页确认支付后自动到账并刷新积分/明细
  useEffect(() => {
    if (!rechargeOpen || !order || order.status !== 'pending') return
    let stopped = false
    const orderId = order.id
    const timer = window.setInterval(() => {
      window.minihub.points
        .getOrder(orderId)
        .then((r) => {
          if (stopped) return
          if (r.order.status !== 'pending') {
            setOrder(r.order)
            setOrderBalance(r.balance)
            if (r.order.status === 'paid') {
              void load()
              void reloadLedger()
            }
          }
        })
        .catch(() => {
          /* 轮询失败忽略，下一轮继续 */
        })
    }, 1500)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [rechargeOpen, order?.id, order?.status, load, reloadLedger])

  const totalPages = Math.max(1, Math.ceil(ledgerTotal / PAGE_SIZE))
  const refreshAll = async (): Promise<void> => {
    await Promise.all([load(), reloadLedger()])
  }
  const goPage = async (next: number): Promise<void> => {
    if (ledgerLoading || next < 0 || next >= totalPages) return
    if (next > pageIndex) {
      if (!ledgerHasMore) return
      const last = ledgerEntries[ledgerEntries.length - 1]
      if (!last) return
      cursorsRef.current[next] = last.id
    }
    await fetchLedger(tab, next)
  }
  return (
    <div>
      <div className='mb-4 flex flex-wrap items-center gap-3'>
        <div>
          <div className='flex items-center gap-2 text-base font-semibold'><Coins className='h-4 w-4 text-primary' />积分</div>
          <div className='mt-0.5 text-[12px] text-muted-foreground'>使用内置模型按 token 消耗积分；自定义模型不扣积分</div>
        </div>
        <div className='flex-1' />
        <Button variant='outline' size='sm' disabled={loading || ledgerLoading} onClick={() => void refreshAll()}>
          <RefreshCw className={cn('h-3.5 w-3.5', (loading || ledgerLoading) && 'animate-spin')} />
          刷新
        </Button>
      </div>

      {err && (
        <Alert variant='destructive' className='mb-3 cursor-pointer' onClick={() => setErr('')}>
          <AlertCircle />
          <span>{err}</span>
        </Alert>
      )}

      {!me && loading && <div className='py-10 text-center text-xs text-muted-foreground'>正在加载积分…</div>}

      {me && (
        <>
          <Card className='mb-5 overflow-hidden p-0'>
            <div className='flex flex-wrap items-start justify-between gap-4 bg-[color:var(--accent-soft)] px-5 py-4'>
              <div className='min-w-0'>
                <div className='text-[12px] text-muted-foreground'>我的积分</div>
                <div className='mt-0.5 text-[34px] font-bold leading-tight tracking-tight text-foreground'>{me.balance.toLocaleString()}</div>
                <div className='mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted-foreground'>
                  <span>1 积分 = {me.tokensPerPoint.toLocaleString()} tokens</span>
                  <span>累计获得 {me.totalEarned.toLocaleString()}</span>
                  <span>已消耗 {me.totalSpent.toLocaleString()}</span>
                </div>
              </div>
              <div className='flex shrink-0 flex-col items-end gap-1.5'>
                <Button size='sm' disabled={checkinBusy || me.checkedInToday} onClick={() => void doCheckin()}>
                  {checkinBusy ? <Loader2 className='animate-spin' /> : <CalendarCheck />}
                  {me.checkedInToday ? '今日已签到' : '每日签到 +' + me.nextReward}
                </Button>
                <span className='text-right text-[11px] text-muted-foreground'>
                  {me.checkedInToday
                    ? '已连续签到 ' + me.streak + ' 天 · 下次签到 +' + me.nextReward
                    : me.streak > 0
                      ? '已连续签到 ' + me.streak + ' 天 · 第 7 天 +' + me.checkinDay7
                      : '每日 +' + me.checkinBase + ' · 连签第 7 天 +' + me.checkinDay7}
                </span>
              </div>
            </div>
            {checkinMsg && (
              <div className='border-t border-border px-5 py-2.5'>
                <Alert variant='success'><CheckCircle2 /><span>{checkinMsg}</span></Alert>
              </div>
            )}
          </Card>

          <Tabs value={tab} onValueChange={(v) => setTab(v as 'consume' | 'earn')}>
            <div className='mb-3 flex flex-wrap items-center gap-3'>
              <TabsList>
                <TabsTrigger value='consume'>积分消耗</TabsTrigger>
                <TabsTrigger value='earn'>积分获取</TabsTrigger>
              </TabsList>
              <div className='flex-1' />
              <Button size='sm' onClick={openRecharge}><CreditCard className='h-3.5 w-3.5' />充值</Button>
            </div>

            <Card className='p-0'>
              {ledgerLoading && ledgerEntries.length === 0 ? (
                <div className='flex items-center justify-center gap-1.5 px-4 py-10 text-xs text-muted-foreground'>
                  <Loader2 className='h-3.5 w-3.5 animate-spin' />正在加载明细…
                </div>
              ) : ledgerEntries.length === 0 ? (
                <div className='px-4 py-10 text-center text-xs text-muted-foreground'>
                  {tab === 'consume' ? '暂无积分消耗记录' : '暂无积分获取记录'}
                </div>
              ) : (
                <>
                  <div className={cn(ledgerLoading && 'opacity-60 transition-opacity')}>
                    {ledgerEntries.map((entry) => (
                      <div key={entry.id} className='flex items-center justify-between gap-3 border-b border-border px-4 py-3 text-xs last:border-b-0'>
                        <div className='min-w-0'>
                          <div className='truncate text-[13px] text-foreground'>{entry.note || LEDGER_LABEL[entry.type] || entry.type}</div>
                          <div className='mt-0.5 text-[11px] text-muted-foreground'>
                            {fmtDate(entry.createdAt)} · {LEDGER_LABEL[entry.type] || entry.type} · 余额 {entry.balanceAfter.toLocaleString()}
                          </div>
                        </div>
                        <span className={cn('shrink-0 text-[14px] font-semibold tabular-nums', entry.delta >= 0 ? 'text-[color:var(--ok)]' : 'text-destructive')}>
                          {entry.delta > 0 ? '+' : ''}{entry.delta.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className='flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-[11.5px] text-muted-foreground'>
                    <span>共 {ledgerTotal.toLocaleString()} 条 · 每页 {PAGE_SIZE} 条</span>
                    <div className='flex items-center gap-2'>
                      <Button variant='outline' size='sm' disabled={ledgerLoading || pageIndex === 0} onClick={() => void goPage(pageIndex - 1)}>
                        <ChevronLeft className='h-3.5 w-3.5' />上一页
                      </Button>
                      <span className='tabular-nums'>第 {pageIndex + 1} / {totalPages} 页</span>
                      <Button variant='outline' size='sm' disabled={ledgerLoading || !ledgerHasMore} onClick={() => void goPage(pageIndex + 1)}>
                        下一页<ChevronRight className='h-3.5 w-3.5' />
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </Card>
          </Tabs>
        </>
      )}

      <Dialog open={rechargeOpen} onOpenChange={closeRecharge}>
        <DialogContent className='w-[640px] max-w-[calc(100vw-64px)] sm:max-w-[640px]'>
          <DialogHeader>
            <DialogTitle>
              {stage === 'cards' ? '充值积分' : order?.status === 'paid' ? '充值成功' : order?.status === 'expired' ? '二维码已过期' : '扫码支付'}
            </DialogTitle>
            <DialogDescription>
              {stage === 'cards'
                ? '选择一张积分卡，生成收款二维码；扫码支付成功后积分自动到账。'
                : order?.status === 'paid'
                  ? '积分已自动充值到账，可以继续使用内置模型。'
                  : order?.status === 'expired'
                    ? '收款二维码已过期，请重新选择积分卡生成新的二维码。'
                    : '请使用手机扫码完成支付，支付成功后本页面会自动更新余额。'}
            </DialogDescription>
          </DialogHeader>

          {stage === 'cards' && (
            <>
              {payErr && <Alert variant='destructive'><AlertCircle /><span>{payErr}</span></Alert>}
              <div className='grid gap-3 sm:grid-cols-2'>
                {packages.map((p) => (
                  <button
                    key={p.id}
                    type='button'
                    disabled={creatingId !== null}
                    onClick={() => void startPay(p)}
                    className='group relative cursor-pointer rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-primary hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60'
                  >
                    <div className='flex items-center justify-between gap-2'>
                      <span className='text-[13px] font-semibold'>{p.name}</span>
                      <span className='text-[12px] font-medium text-muted-foreground'>¥{p.price}</span>
                    </div>
                    <div className='mt-2.5 flex items-baseline gap-1.5'>
                      <span className='text-[24px] font-bold leading-none tracking-tight text-foreground'>{(p.points + p.bonus).toLocaleString()}</span>
                      <span className='text-[11.5px] text-muted-foreground'>积分</span>
                    </div>
                    <div className='mt-2 flex items-center gap-1.5 text-[11.5px] text-muted-foreground'>
                      <span>{p.points.toLocaleString()} 基础</span>
                      {p.bonus > 0 && <Badge className='px-1.5 py-0 text-[10px]'>送 {p.bonus.toLocaleString()}</Badge>}
                    </div>
                    {creatingId === p.id && (
                      <div className='absolute inset-0 grid place-items-center rounded-xl bg-card/80 text-[12px] text-primary'>
                        <span className='flex items-center gap-1.5'><Loader2 className='h-3.5 w-3.5 animate-spin' />正在生成收款码…</span>
                      </div>
                    )}
                  </button>
                ))}
              </div>
              <div className='text-[11px] leading-relaxed text-muted-foreground'>1 元 = 100 积分。点击积分卡后将生成专属收款二维码，扫码付款成功后积分自动到账。</div>
            </>
          )}

          {stage === 'pay' && order && (
            <div className='flex flex-col items-center gap-3'>
              {order.status === 'pending' && (
                <>
                  <div className='flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-[color:var(--accent-soft)] px-4 py-3'>
                    <div className='min-w-0'>
                      <div className='text-[13px] font-semibold'>{order.packageName}</div>
                      <div className='mt-0.5 text-[11.5px] text-muted-foreground'>到账 {order.points.toLocaleString()} 积分 · 订单号 {order.orderNo}</div>
                    </div>
                    <div className='shrink-0 text-right'>
                      <div className='text-[20px] font-bold leading-none'>¥{order.price}</div>
                      <div className='mt-1 flex items-center justify-end gap-1 text-[11px] text-muted-foreground'><Clock className='h-3 w-3' />有效至 {fmtTime(order.expiresAt)}</div>
                    </div>
                  </div>
                  <div className='rounded-2xl border border-border bg-white p-3 shadow-sm'>
                    <QrCode value={order.qrUrl} size={216} />
                  </div>
                  <div className='flex items-center gap-1.5 text-[12px] text-muted-foreground'><QrCodeIcon className='h-3.5 w-3.5' />请使用手机扫码支付，支付成功后积分自动到账</div>
                  {payErr && <Alert variant='destructive' className='w-full'><AlertCircle /><span>{payErr}</span></Alert>}
                  <div className='flex w-full flex-wrap items-center gap-2 pt-1'>
                    <Button variant='ghost' size='sm' onClick={() => { setStage('cards'); setOrder(null); setPayErr('') }}>
                      <ArrowLeft className='h-3.5 w-3.5' />选择其他积分卡
                    </Button>
                  </div>
                  <div className='text-[11px] text-muted-foreground'>正在等待支付结果…</div>
                </>
              )}

              {order.status === 'paid' && (
                <>
                  <div className='grid h-14 w-14 place-items-center rounded-full bg-[rgba(16,185,129,0.14)] text-[color:var(--ok)]'>
                    <CheckCircle2 className='h-8 w-8' />
                  </div>
                  <div className='text-[26px] font-bold leading-none text-[color:var(--ok)]'>+{order.points.toLocaleString()} 积分</div>
                  <div className='text-[12.5px] text-muted-foreground'>
                    {order.packageName} · 实付 ¥{order.price} · 当前余额 {(orderBalance ?? order.points).toLocaleString()} 积分
                  </div>
                  <div className='flex w-full justify-center gap-2 pt-2'>
                    <Button size='sm' onClick={() => closeRecharge(false)}>完成</Button>
                  </div>
                </>
              )}

              {order.status === 'expired' && (
                <>
                  <Alert variant='destructive' className='w-full'>
                    <AlertCircle /><span>收款二维码已过期（订单 {order.orderNo}），请重新下单。</span>
                  </Alert>
                  <div className='flex w-full justify-center gap-2 pt-1'>
                    <Button variant='outline' size='sm' onClick={() => { setStage('cards'); setOrder(null); setPayErr('') }}>重新选择积分卡</Button>
                  </div>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
