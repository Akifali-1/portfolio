import { useEffect, useRef, useState } from 'react'
import { sound } from '../sound'

type BootScreenProps = {
  onReveal: () => void
  onComplete: () => void
  reducedMotion: boolean
}

const BUBBLE_SPECS: readonly [number, number, number, number][] = [
  [-430, -190, 38, 250],
  [390, -220, 30, 330],
  [-300, 210, 46, 420],
  [470, 130, 42, 500],
  [30, -280, 26, 580],
  [-520, 40, 24, 660],
  [180, 220, 34, 740],
  [-130, -150, 20, 820],
  [290, -30, 22, 900],
]

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
const back = (x: number) => 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2)

function organicRadius(t: number, i: number): string {
  const w = (k: number) => Math.round(50 + 10 * Math.sin(t / 360 + i * 2.3 + k))
  const a = w(0)
  const b = w(2)
  const c = w(4)
  const d = w(1)
  return `${a}% ${100 - a}% ${b}% ${100 - b}% / ${c}% ${d}% ${100 - d}% ${100 - c}%`
}

function organicPoints(r: number, cx: number, cy: number, t: number): string {
  const pts: string[] = []
  for (let k = 0; k <= 36; k++) {
    const a = (k / 36) * Math.PI * 2
    const m = 1 + 0.05 * Math.sin(2 * a + t / 340) + 0.03 * Math.sin(3 * a - t / 270 + 1.4)
    pts.push(`${(cx + Math.cos(a) * r * m).toFixed(1)}px ${(cy + Math.sin(a) * r * m).toFixed(1)}px`)
  }
  return pts.join(', ')
}

export function BootScreen({ onReveal, onComplete, reducedMotion }: BootScreenProps) {
  const [frame, setFrame] = useState({ t: 0, bt: 0, vw: 1280, vh: 720 })
  const callbacks = useRef({ onReveal, onComplete })
  callbacks.current = { onReveal, onComplete }
  const revealedRef = useRef(false)
  const completedRef = useRef(false)
  const lastTickRef = useRef(0)

  useEffect(() => {
    if (reducedMotion) {
      callbacks.current.onReveal()
      callbacks.current.onComplete()
      return
    }

    let raf = 0
    let prevNow: number | null = null
    let bt = 0

    const tick = (now: number) => {
      if (prevNow === null) prevNow = now
      const dtMs = Math.min(55, Math.max(0, now - prevNow))
      prevNow = now
      bt += dtMs * 1.35
      const animT = bt / 1.35
      const vw = window.innerWidth || 1280
      const vh = window.innerHeight || 720
      setFrame({ t: animT, bt, vw, vh })

      const clock = clamp(bt / 2150)
      const load = clock < 0.5 ? 2 * clock * clock : 1 - Math.pow(-2 * clock + 2, 2) / 2
      const milestone = Math.floor(load * 4)
      if (milestone > lastTickRef.current && milestone <= 4) {
        lastTickRef.current = milestone
        sound.playClick(420 + milestone * 90, 0.012)
      }

      if (bt >= 3350 && !revealedRef.current) {
        revealedRef.current = true
        sound.playCurtainReveal()
        callbacks.current.onReveal()
      }

      if (bt >= 4200) {
        if (!completedRef.current) {
          completedRef.current = true
          callbacks.current.onComplete()
        }
        return
      }

      raf = window.requestAnimationFrame(tick)
    }

    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [reducedMotion])

  if (reducedMotion) return null

  const { t, bt, vw, vh } = frame
  const cx = vw / 2
  const cy = vh / 2
  const scale = Math.max(0.55, Math.min(vw / 1280, vh / 720))
  const coverR = Math.hypot(cx, cy) + 120

  const clock = clamp(bt / 2150)
  const load = clock < 0.5 ? 2 * clock * clock : 1 - Math.pow(-2 * clock + 2, 2) / 2

  let absorbed = 0
  const bubbles = BUBBLE_SPECS.map((s, i) => {
    const born = back(clamp((bt - i * 45) / 420))
    const p = inOut(clamp((bt - s[3]) / 1150))
    absorbed += clamp((p - 0.75) / 0.25)
    const swirl = Math.sin(p * Math.PI) * (i % 2 ? 70 : -70)
    const sx = s[0] * scale
    const sy = s[1] * scale
    const len = Math.hypot(sx, sy) || 1
    const x = sx * (1 - p) - (sy / len) * swirl * scale
    const by = sy * (1 - p) + (sx / len) * swirl * scale
    const r = Math.max(0, s[2] * scale * born * (1 - 0.35 * clamp((p - 0.8) / 0.2)))
    return {
      left: cx + x - r,
      top: cy + by - r,
      size: 2 * r,
      borderRadius: organicRadius(t, i),
    }
  })

  const core = Math.max(0, (40 * back(clamp(bt / 500)) + 105 * (0.6 * (absorbed / 9) + 0.4 * load)) * scale)
  const gooing = bt < 2650
  const grow = inOut(clamp((bt - 2650) / 650))
  const open = inOut(clamp((bt - 3350) / 850))
  const paperR = core + (coverR - core) * grow
  const paperClip =
    open > 0
      ? `polygon(evenodd, 0px 0px, ${vw}px 0px, ${vw}px ${vh}px, 0px ${vh}px, 0px 0px, ${organicPoints(coverR * open, cx, cy, t)}, 0px 0px)`
      : `polygon(${organicPoints(paperR, cx, cy, t)})`

  const loaderOpacity = 1 - clamp((bt - 2450) / 250)
  const percent = String(Math.round(load * 100)).padStart(3, '0')

  return (
    <div
      className="boot-curtain-stage"
      aria-label="Loading portfolio"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 105,
        background: open > 0 ? 'transparent' : '#14161B',
        pointerEvents: 'all',
      }}
    >
      <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
        <filter id="boot-goo" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="13" result="b" />
          <feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -11" />
        </filter>
      </svg>

      {gooing && (
        <div style={{ position: 'absolute', inset: 0, filter: 'url(#boot-goo)' }} aria-hidden="true">
          {bubbles.map((b, i) => (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: `${b.left}px`,
                top: `${b.top}px`,
                width: `${b.size}px`,
                height: `${b.size}px`,
                background: '#E8E1D3',
                borderRadius: b.borderRadius,
              }}
            />
          ))}
          <div
            style={{
              position: 'absolute',
              left: `${cx - core}px`,
              top: `${cy - core}px`,
              width: `${core * 2}px`,
              height: `${core * 2}px`,
              background: '#E8E1D3',
              borderRadius: organicRadius(t, 9),
            }}
          />
        </div>
      )}

      {!gooing && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            background: '#E8E1D3',
            clipPath: paperClip,
          }}
        />
      )}

      <div
        className="boot-minimal-loader"
        style={{
          position: 'fixed',
          zIndex: 2,
          left: '50%',
          bottom: '48px',
          transform: 'translateX(-50%)',
          width: 'min(340px, calc(100vw - 56px))',
          display: 'grid',
          gap: '12px',
          opacity: loaderOpacity,
          pointerEvents: 'none',
        }}
      >
        <div className="boot-minimal-header">
          <span className="boot-minimal-tag">SYS.LOAD</span>
          <span className="boot-minimal-percent">{percent}%</span>
        </div>
        <div className="boot-minimal-track">
          <span className="boot-minimal-fill" style={{ transform: `scaleX(${load.toFixed(4)})` }} />
        </div>
      </div>
    </div>
  )
}
