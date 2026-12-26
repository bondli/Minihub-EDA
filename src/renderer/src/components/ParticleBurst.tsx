// 用途：广场「点赞 / 激励」的粒子动效（纯 CSS 动画：点赞=爱心扩散上浮，激励=金币迸发 + 光环 + 光晕），播完自动消失。
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'

interface Particle { dx: number; dy: number; rot: number; dur: number; delay: number; size: number; coin: boolean }

export default function ParticleBurst({ kind, onDone }: { kind: 'like' | 'tip'; onDone?: () => void }): JSX.Element | null {
  const [gone, setGone] = useState(false)
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  const parts = useMemo<Particle[]>(() => {
    const n = kind === 'tip' ? 44 : 22
    return Array.from({ length: n }, (_, i) => {
      const angle = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.9
      const dist = (kind === 'tip' ? 110 : 70) + Math.random() * (kind === 'tip' ? 230 : 130)
      const coin = Math.random() < 0.55
      return {
        dx: Math.cos(angle) * dist,
        dy: Math.sin(angle) * dist - (kind === 'tip' ? 40 : 70),
        rot: (Math.random() - 0.5) * 540,
        dur: (kind === 'tip' ? 1.1 : 0.95) + Math.random() * 0.45,
        delay: Math.random() * 0.12,
        size: kind === 'tip' ? (coin ? 16 + Math.random() * 16 : 8 + Math.random() * 8) : 14 + Math.random() * 14,
        coin
      }
    })
  }, [kind])
  useEffect(() => {
    const t = window.setTimeout(() => {
      setGone(true)
      doneRef.current?.()
    }, kind === 'tip' ? 2200 : 1700)
    return () => window.clearTimeout(t)
  }, [kind])
  if (gone) return null
  return (
    <div className='pb-layer' aria-hidden='true'>
      {kind === 'tip' && <span className='pb-glow' />}
      {kind === 'tip' && <span className='pb-ring' />}
      {parts.map((p, i) => (
        <span
          key={i}
          className={'pb-part ' + (kind === 'like' ? 'pb-heart' : p.coin ? 'pb-coin' : 'pb-spark')}
          style={{ '--dx': p.dx + 'px', '--dy': p.dy + 'px', '--rot': p.rot + 'deg', '--dur': p.dur + 's', '--delay': p.delay + 's', width: p.size + 'px', height: p.size + 'px' } as CSSProperties}
        >
          {kind === 'like' ? '❤' : p.coin ? '¥' : ''}
        </span>
      ))}
    </div>
  )
}
