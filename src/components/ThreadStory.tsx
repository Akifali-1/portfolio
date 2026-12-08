import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { AkifMark } from './AkifMark'
import { clientProjects, projects, siteConfig, type Project } from '../data'
import { runInkThemeTransition } from '../lib/inkThemeTransition'
import {
  HERO_H,
  HERO_SHEETS,
  HERO_W,
  SHEET_ORIGIN,
  createThreadHeroGL,
  type ThreadHeroGL,
} from '../lib/threadHeroGL'

type ThreadStoryProps = {
  booted: boolean
  reducedMotion: boolean
  onSelectProject: (project: Project) => void
  onOpenCommand: () => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
}

type PathData = {
  d: string
  pts: [number, number][]
  cum: number[]
  len: number
}

const MONO = "'IBM Plex Mono', monospace"

const HOLD = 1300
const UNFOLD = 1150
const K = 0.5
const SCROLL_MAX = 8760 + HOLD

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const ramp = (x: number, a: number, b: number) => clamp((x - a) / (b - a))
const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
const out = (x: number) => 1 - Math.pow(1 - x, 3)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function mkPath(x0: number, y0: number, segs: number[][]): PathData {
  let d = `M ${x0} ${y0}`
  const pts: [number, number][] = [[x0, y0]]
  const cum = [0]
  let cx = x0
  let cy = y0
  segs.forEach((s) => {
    d += ` C ${s.join(' ')}`
    for (let k = 1; k <= 24; k++) {
      const t = k / 24
      const u = 1 - t
      const x = u * u * u * cx + 3 * u * u * t * s[0] + 3 * u * t * t * s[2] + t * t * t * s[4]
      const y = u * u * u * cy + 3 * u * u * t * s[1] + 3 * u * t * t * s[3] + t * t * t * s[5]
      const q = pts[pts.length - 1]
      pts.push([x, y])
      cum.push(cum[cum.length - 1] + Math.hypot(x - q[0], y - q[1]))
    }
    cx = s[4]
    cy = s[5]
  })
  return { d, pts, cum, len: cum[cum.length - 1] }
}

function pointAt(T: PathData, f: number): [number, number] {
  const L = T.len * clamp(f)
  let k = 1
  while (k < T.pts.length - 1 && T.cum[k] < L) k++
  const a = T.cum[k - 1]
  const b = T.cum[k]
  const u = b > a ? (L - a) / (b - a) : 0
  return [
    T.pts[k - 1][0] + (T.pts[k][0] - T.pts[k - 1][0]) * u,
    T.pts[k - 1][1] + (T.pts[k][1] - T.pts[k - 1][1]) * u,
  ]
}

const TA = [579, 397, 614, 488, 704, 504, 804, 448, 876, 398, 924, 326, 1000, 306]
const TB = [579, 397, 614, 488, 690, 542, 780, 555, 868, 562, 940, 545, 1010, 505]
const tailPath = (e: number) => {
  const q = TA.map((a, i) => lerp(a, TB[i], e))
  return `M${q[0]} ${q[1]} C${q.slice(2, 8).join(' ')} S${q[10]} ${q[11]} ${q[12]} ${q[13]}`
}

const FIELD = [
  {
    w: ['AI Systems', 'Agents', 'Retrieval', 'Evaluation'],
    title: 'AI systems',
    pts: [
      'A multi-agent system that screens UPI transactions with several complementary signals.',
      'SpanTrace: failure, reproduction, regression test, verified fix.',
      'AI as a context layer on top of deterministic analysis.',
    ],
  },
  {
    w: ['Cybersecurity', 'Threat Emulation', 'Detection', 'Red and Blue Agents'],
    title: 'Cybersecurity',
    pts: [
      'An autonomous attack and defense testbed.',
      'An LLM Red Agent attacks while a Blue Agent adapts the defenses.',
      'Built around real tooling, Caldera and Wazuh.',
    ],
  },
  {
    w: ['Graph Learning', 'Forecasting', 'Clinical Signals', 'Research'],
    title: 'Graph learning',
    pts: [
      'Adaptive STGT: spatio-temporal graph forecasting for supply chains.',
      'MedGraph: clinical entities and temporal signals for patient risk analysis.',
      'Structure and time together, not either alone.',
    ],
  },
  {
    w: ['Developer Tools', 'Observability', 'Full-stack Systems', 'Landing Pages'],
    title: 'Developer tools',
    pts: [
      'TraceMint turns real developer activity into a verified profile.',
      'SpanTrace makes multi-agent executions inspectable and local-first.',
      'Client sites for food brands, clinics and businesses.',
    ],
  },
]

const PROJ_ITEMS = [
  ['001', 'TraceMint', 'PRODUCT', 'OPEN SOURCE', 'A proof-of-work platform that turns real developer activity into a verified, interpretable profile.', 'tracemint_hover.jpeg', 'tracemint'],
  ['002', 'Adaptive STGT', 'RESEARCH', 'RESEARCH', 'Spatio-temporal graph forecasting for supply-chain demand, combining temporal patterns with relationships between entities.', 'adaptivestgt_hover.jpeg', 'adaptive-stgt'],
  ['003', 'MedGraph', 'RESEARCH', 'RESEARCH', 'Graph-based healthcare modeling that connects clinical entities and temporal signals to support patient risk analysis.', 'medgraph_hober.jpeg', 'medgraph'],
  ['004', 'Multi-Agent Fraud Detection', 'PROTOTYPE', 'PROTOTYPE', 'An agent-based system for detecting suspicious UPI transactions using multiple complementary signals.', 'figment_hover.jpeg', 'multi-agent-fraud'],
  ['005', 'Threat Emulation', 'RESEARCH', 'RESEARCH', 'An autonomous attack-and-defense testbed: an LLM Red Agent attacks, a Blue Agent adapts the defenses.', 'threatemulation_hover.jpeg', 'threat-emulation'],
  ['006', 'SpanTrace', 'PRODUCT', 'OPEN SOURCE', 'A local-first platform for understanding multi-agent executions, policy incidents, and evidence-backed instrumentation.', 'spantrace_hover.jpeg', 'spantrace'],
] as const

const CLIENT_ITEMS = [
  ['BuildCraft', 'C01', 'Construction website', '#2b2f36', 'buildcraft_hover.png', '#8c8f95', 'buildcraft'],
  ['Bright Clinic', 'C02', 'Healthcare website', '#bcd3cf', 'clinic_hover.png', '#4b6662', 'bright-clinic'],
  ['Demo Waffles', 'C03', 'Artisanal food brand', '#d9922f', 'waffle_hover.jpeg', '#6a4510', 'demo-waffles'],
  ['Demo Cafe', 'C04', 'Specialty cafe and roastery', '#4a3524', 'cafe_hover.jpeg', '#b79c80', 'demo-cafe'],
] as const

type SectionBandProps = {
  screenTop: number
  height?: number
  designW: number
  scale: number
  offsetY: number
  vh: number
  backgroundStyle: CSSProperties
  color: string
  zIndex?: number
  keepMounted?: boolean
  children: ReactNode
}

function SectionBand({
  screenTop,
  height = 720,
  designW,
  scale,
  offsetY,
  vh,
  backgroundStyle,
  color,
  zIndex = 1,
  keepMounted = false,
  children,
}: SectionBandProps) {
  const visible = screenTop + height > -40 && screenTop < 760
  if (!visible && !keepMounted) return null

  const secTopPx = offsetY + screenTop * scale
  const secBotPx = offsetY + (screenTop + height) * scale
  const bgTop = screenTop <= 0 ? Math.min(0, secTopPx) : secTopPx
  const bgBot = screenTop + height >= 720 ? Math.max(vh, secBotPx) : secBotPx

  return (
    <section
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: `${bgTop}px`,
        height: `${Math.max(0, bgBot - bgTop)}px`,
        overflow: 'hidden',
        color,
        zIndex,
        visibility: visible ? 'visible' : 'hidden',
        pointerEvents: visible ? 'auto' : 'none',
        ...backgroundStyle,
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: `${secTopPx - bgTop}px`,
          width: `${designW}px`,
          height: `${height}px`,
          transformOrigin: '50% 0',
          transform: `translateX(-50%) scale(${scale})`,
        }}
      >
        {children}
      </div>
    </section>
  )
}

export function ThreadStory({
  booted,
  reducedMotion,
  onSelectProject,
  onOpenCommand,
  theme,
  onToggleTheme,
}: ThreadStoryProps) {
  const isLight = theme === 'light'

  // Cohesive palette adapting prev light mode (Ivory / Navy / Electric Cobalt + Vermilion)
  const pal = isLight
    ? {
        heroBg: '#F7F5F1',
        heroInk: '#101C35',
        heroMuted: '#52607A',
        heroBtnBorder: '#8E9BB5',
        heroMt1: '#EAE5DA',
        heroMt2: '#DFD9CC',
        darkBg: '#101C35',
        darkInk: '#F7F5F1',
        darkMuted: '#9AA7BF',
        darkDim: '#6B7C99',
        paperBg: '#ECE8E0',
        fieldBg: '#F7F5F1',
        paperInk: '#101C35',
        paperMuted: '#52607A',
        paperLine: 'rgba(16,28,53,0.14)',
        paperDot: 'rgba(16,28,53,0.16)',
        paperFaded: 'rgba(16,28,53,0.34)',
        scrollFolded: '#E4DFD4',
        scrollOpen: '#FFFFFF',
        scrollBorder: '1px solid rgba(16,28,53,0.12)',
        workBg: '#F7F5F1',
        workInk: '#101C35',
        workMuted: '#52607A',
        thread: '#C8432C',
        accent: '#3978E8',
        tipBg: 'linear-gradient(135deg, #E8EFFA, #C9DCF6)',
        returnBg: '#F4573F',
        returnInk: '#16181d',
        returnBtnBg: '#16181d',
        returnBtnInk: '#EDE7D9',
        returnBrush: '#16181d',
        returnSub: 'rgba(22,24,29,0.7)',
        returnOrb:
          'radial-gradient(circle at 36% 32%, #2a2f45 0%, #16181d 45%, rgba(22,24,29,0) 72%), radial-gradient(circle at 70% 72%, rgba(237,231,217,0.5) 0%, rgba(237,231,217,0) 36%)',
        footerBg: '#0B1324',
        footerSun: '#a83426',
        footerSunGlow: '#F4573F',
        footerMtTop: '#24365A',
        footerMtRidge: '#6A82AB',
        footerMtFront: '#09101E',
        navBgHero: 'rgba(247, 245, 241, 0.86)',
        navBorderHero: 'rgba(16, 28, 53, 0.14)',
      }
    : {
        heroBg: '#050404',
        heroInk: '#EDE7D9',
        heroMuted: '#b9b2a8',
        heroBtnBorder: '#6b655e',
        heroMt1: '#0f0d0c',
        heroMt2: '#0a0908',
        darkBg: '#14161B',
        darkInk: '#EDE7D9',
        darkMuted: '#8c8f95',
        darkDim: '#5b5e66',
        paperBg: '#E8E1D3',
        fieldBg: '#E8E1D3',
        paperInk: '#16181d',
        paperMuted: '#6f6b60',
        paperLine: 'rgba(22,24,29,0.15)',
        paperDot: 'rgba(22,24,29,0.2)',
        paperFaded: 'rgba(22,24,29,0.4)',
        scrollFolded: '#D6CBB0',
        scrollOpen: '#E8E1D3',
        scrollBorder: 'none',
        workBg: '#14161B',
        workInk: '#EDE7D9',
        workMuted: '#8c8f95',
        thread: '#E5533D',
        accent: '#E5533D',
        tipBg: 'linear-gradient(135deg, #F2D9CB, #E7A99B)',
        returnBg: '#F4573F',
        returnInk: '#16181d',
        returnBtnBg: '#16181d',
        returnBtnInk: '#EDE7D9',
        returnBrush: '#16181d',
        returnSub: 'rgba(22,24,29,0.7)',
        returnOrb:
          'radial-gradient(circle at 36% 32%, #2a2f45 0%, #16181d 45%, rgba(22,24,29,0) 72%), radial-gradient(circle at 70% 72%, rgba(237,231,217,0.5) 0%, rgba(237,231,217,0) 36%)',
        footerBg: '#0b0b0c',
        footerSun: '#a83426',
        footerSunGlow: '#F4573F',
        footerMtTop: '#3a312a',
        footerMtRidge: '#8a7a6c',
        footerMtFront: '#100e0d',
        navBgHero: 'rgba(8,9,11,0.72)',
        navBorderHero: 'rgba(237,231,217,0.12)',
      }

  const [state, setState] = useState({
    y: 0,
    v: 0,
    t: 0,
    bt: 0,
    sp: 0,
    hover: null as number | null,
    fh: null as number | null,
    sh: null as number | null,
    vw: typeof window !== 'undefined' ? window.innerWidth : 1280,
    vh: typeof window !== 'undefined' ? window.innerHeight : 720,
  })

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const glRef = useRef<ThreadHeroGL | null>(null)
  const glFailedRef = useRef(false)
  const heroURef = useRef(0)
  const hvRef = useRef<[number, number, number, number]>([0, 0, 0, 0])
  const autoRef = useRef<number | null>(null)
  const nowRef = useRef(0)
  const targetRef = useRef(0)
  const startRef = useRef<number | null>(null)
  const spSmoothRef = useRef(0)
  const mxRef = useRef(640)
  const myRef = useRef(360)
  const cxRef = useRef(640)
  const cyRef = useRef(360)
  const seenRef = useRef(false)
  const shRef = useRef<number | null>(null)
  shRef.current = state.sh
  const isLightRef = useRef(isLight)
  isLightRef.current = isLight

  const scale = Math.min(state.vw / 1280, state.vh / 720)
  const designW = Math.max(1280, state.vw / (scale || 1))
  const extraX = (designW - 1280) / 2
  const offsetY = Math.max(0, (state.vh - 720 * scale) / 2)
  const viewMetricsRef = useRef({ scale, offsetY })
  viewMetricsRef.current = { scale, offsetY }

  // Dynamic paths anchored to designW edges & centered content (eliminates side gaps & cutoffs)
  const paths = useMemo(() => {
    const dw = Math.round(designW)
    const ex = (dw - 1280) / 2
    const R = dw - 44
    const L = 84
    const P1 = mkPath(687 + ex, 543, [
      [708 + ex, 590, 702 + ex, 625, 728 + ex, 660],
      [780 + ex, 740, R - 136, 780, R, 920],
      [R, 940, R, 980, R, 1010],
      [R, 1070, R - 26, 1110, R - 36, 1150],
      [R - 36, 1177.6, R - 58.4, 1200, R - 86, 1200],
      [R - 113.6, 1200, R - 136, 1177.6, R - 136, 1150],
      [R - 136, 1122.4, R - 113.6, 1100, R - 86, 1100],
      [R - 58.4, 1100, R - 36, 1122.4, R - 36, 1150],
      [R - 36, 1250, R, 1300, R, 1400],
      [R + 14, 1560, R, 1700, R, 1760],
      [R, 1850, R - 16, 1900, R - 136, 1930],
      [900 + ex, 1962, 400 + ex, 1925, -40, 1950],
    ])
    const P2 = mkPath(R, 4000, [
      [R + 14, 4400, R - 12, 4800, R, 5200],
      [R + 14, 5500, R, 5800, R, 6040],
    ])
    const P5 = mkPath(R, 6040, [
      [R, 6120, R, 6180, R, 6230],
      [R, 6262, R - 86, 6272, 900 + ex, 6274],
      [600 + ex, 6276, 300 + ex, 6262, L, 6300],
      [L - 14, 6330, L, 6360, L, 6390],
      [L, 6700, L, 7500, L, 7806],
      [L, 7806, 100, 7806, 113 + ex, 7806],
    ])
    const P6 = mkPath(1167 + ex, 7806, [
      [R, 7806, R, 7830, R, 7900],
      [R, 8000, R, 8100, R, 8160],
    ])
    const J1 = mkPath(-40, 120, [
      [20 + ex * 0.4, 230, 40 + ex * 0.7, 380, 132 + ex, 479],
      [300 + ex, 479, 300 + ex, 348, 460 + ex, 348],
      [620 + ex, 348, 620 + ex, 479, 758 + ex, 479],
    ])
    const J2 = mkPath(758 + ex, 479, [[890 + ex, 479, 870 + ex, 352, 1000 + ex, 352]])
    const J3 = mkPath(1000 + ex, 352, [
      [1120 + ex, 352, R, 320, R, 420],
      [R, 520, R, 620, R, 720],
    ])
    const underlineD = `M ${R} 0 C ${R} 150 ${R} 250 ${R - 66} 322 C ${1050 + ex} 376 ${880 + ex} 336 ${620 + ex} 352 C ${420 + ex} 364 ${240 + ex} 338 ${107 + ex} 358`
    return { P1, P2, P5, P6, J1, J2, J3, underlineD, R, ex }
  }, [designW])

  useEffect(() => {
    const onResize = () => {
      setState((s) => ({ ...s, vw: window.innerWidth || 1280, vh: window.innerHeight || 720 }))
    }
    const onScroll = () => {
      targetRef.current = clamp(window.scrollY / SCROLL_MAX) * SCROLL_MAX
    }
    const onWheel = () => {
      autoRef.current = null
    }
    const onTouch = () => {
      autoRef.current = null
    }
    const onMouseMove = (e: MouseEvent) => {
      const m = viewMetricsRef.current
      mxRef.current = e.clientX / (m.scale || 1)
      myRef.current = (e.clientY - m.offsetY) / (m.scale || 1)
      seenRef.current = true
    }

    onResize()
    onScroll()
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('wheel', onWheel, { passive: true })
    window.addEventListener('touchstart', onTouch, { passive: true })
    window.addEventListener('mousemove', onMouseMove, { passive: true })
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('touchstart', onTouch)
      window.removeEventListener('mousemove', onMouseMove)
    }
  }, [])

  useEffect(() => {
    if (!booted) return
    startRef.current = null
  }, [booted])

  useEffect(() => {
    let raf = 0
    const tick = (t: number) => {
      if (startRef.current === null) startRef.current = t
      cxRef.current += (mxRef.current - cxRef.current) * 0.22
      cyRef.current += (myRef.current - cyRef.current) * 0.22
      nowRef.current = t

      if (autoRef.current !== null) {
        const a = clamp((t - autoRef.current - 900) / 4200)
        window.scrollTo(0, a * UNFOLD)
        if (a >= 1) autoRef.current = null
      }

      setState((s) => {
        let y = s.y + (targetRef.current - s.y) * 0.14
        if (Math.abs(targetRef.current - y) < 0.8) y = targetRef.current

        // Dedicated smooth damping for Chapter 04 Six Scrolls
        const scrollY = Math.max(0, y - HOLD)
        const wpos = ramp(scrollY, 4040, 5240) * 5
        const wfl = Math.min(5, Math.floor(wpos))
        const wfr = wpos - wfl
        const spTarget = wfl + inOut(ramp(wfr, 0.06, 0.94))
        spSmoothRef.current += (spTarget - spSmoothRef.current) * 0.085
        if (Math.abs(spTarget - spSmoothRef.current) < 0.0008) spSmoothRef.current = spTarget

        const bt = booted ? (t - startRef.current!) * 1.35 : 0
        return { ...s, y, v: targetRef.current - y, t, bt, sp: spSmoothRef.current }
      })

      if (!glRef.current && !glFailedRef.current && canvasRef.current) {
        try {
          glRef.current = createThreadHeroGL(canvasRef.current, () => {
            glFailedRef.current = true
          })
        } catch {
          glFailedRef.current = true
        }
      }

      for (let i = 0; i < 4; i++) {
        hvRef.current[i] += ((shRef.current === i && heroURef.current >= 1 ? 1 : 0) - hvRef.current[i]) * 0.14
      }

      if (glRef.current && !glFailedRef.current && targetRef.current < HOLD + 760) {
        glRef.current.draw(heroURef.current, hvRef.current, t / 1000, isLightRef.current)
      }

      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      glRef.current?.dispose()
      glRef.current = null
    }
  }, [booted])

  const go = useCallback(
    (to: number) => () => {
      autoRef.current = null
      const top = to ? to + HOLD : 0
      window.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' })
    },
    [reducedMotion],
  )

  const playIntro = useCallback(() => {
    window.scrollTo(0, 0)
    targetRef.current = 0
    startRef.current = nowRef.current - 200
    autoRef.current = nowRef.current
    setState((s) => ({ ...s, y: 0, bt: 200, sh: null }))
  }, [])

  const handleThemeToggle = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      const r = e.currentTarget.getBoundingClientRect()
      runInkThemeTransition(
        () => {
          const nextTheme = theme === 'light' ? 'dark' : 'light'
          document.documentElement.dataset.theme = nextTheme
          document.documentElement.style.colorScheme = nextTheme
          flushSync(() => onToggleTheme())
        },
        { x: r.left + r.width / 2, y: r.top + r.height / 2 },
      )
    },
    [onToggleTheme, theme],
  )

  const openProjectById = useCallback(
    (id: string) => {
      const found = [...projects, ...clientProjects].find((p) => p.id === id)
      if (found) onSelectProject(found)
    },
    [onSelectProject],
  )

  const { v, t, bt, sp, hover, fh, sh, vw, vh } = state
  const raw = state.y
  const y = Math.max(0, raw - HOLD)

  // Virtual screenTop (0..720) for every chapter
  const topHero = raw <= HOLD ? 0 : -(raw - HOLD)
  const topManifesto = y < 720 ? 720 - y : y <= 1280 ? 0 : -(y - 1280)
  const topJourney = y < 2000 ? 2000 - y : y <= 3280 ? 0 : -(y - 3280)
  const topWork = y < 4000 ? 4000 - y : y <= 5280 ? 0 : -(y - 5280)
  const topClients = 6000 - y
  const topField = 6720 - y
  const topTrail = 7440 - y
  const topReturn = 8160 - y
  const topFooter = 8880 - y

  // Hero calligraphy + seal + 3D unfold
  const wAuto = reducedMotion ? 1 : ramp(bt, 100, 3300)
  const write = Math.max(clamp(wAuto / 0.88), ramp(raw, 0, 300))
  const sealAmt = Math.max(ramp(wAuto, 0.88, 1), ramp(raw, 300, 380))
  let u = glFailedRef.current ? 1 : ramp(raw, 0, UNFOLD)
  if (u > 0.995) u = 1
  heroURef.current = u
  const fx = ((cxRef.current - designW / 2) / (designW / 2)) * 7
  const fy = ((cyRef.current - 360) / 360) * 5 + Math.sin(t / 1300) * 3

  // Continuous red thread across page
  const f1 = ramp(y + 543, 543, 1990)
  const f2 = ramp(y, 3500, 5700)
  const f5 = ramp(y, 5800, 7376)
  const f6 = ramp(y, 7690, 7960)
  const threadStyle = (f: number): CSSProperties => ({
    strokeDasharray: '1 3',
    strokeDashoffset: 1 - f,
    opacity: f > 0.002 ? 1 : 0,
  })
  let act: [number, number] | null = null
  ;(
    [
      [paths.P1, f1],
      [paths.P2, f2],
      [paths.P5, f5],
      [paths.P6, f6],
    ] as [PathData, number][]
  ).forEach(([path, f]) => {
    if (f > 0.002 && f < 0.998) act = pointAt(path, f)
  })
  const hd: [number, number] = act || [0, 0]
  const headR = 16 + Math.min(14, Math.abs(v) * 0.25)

  const appear = (top: number, off = 0, span = 260) => {
    const e = out(ramp(y + 720 - top - off, 0, span))
    return { opacity: e, transform: `translateY(${(1 - e) * 48}px)` }
  }

  // Chapter 2: Manifesto
  const mp = ramp(y, 720, 1240)
  const words: [string, number][] = [
    ['I', 0],
    ['like', 1],
    ['building', 2],
    ['things', 3],
    ['I', 4],
    ["don't", 5],
    ['fully', 6],
    ['understand', 7],
    ['yet.', 8],
  ]
  const baseRgb = isLight ? '16,28,53' : '22,24,29'
  const yetRgb = isLight ? '57,120,232' : '229,83,61'
  const wStyle = (i: number): CSSProperties => {
    const a = clamp(mp * 10 - i)
    const base = i === 7 ? 0.55 : 1
    const al = 0.22 + (base - 0.22) * a
    return i === 8
      ? {
          fontFamily: "'Instrument Serif', serif",
          fontStyle: 'italic',
          fontWeight: 400,
          color: `rgba(${yetRgb},${0.22 + 0.78 * a})`,
          display: 'inline-block',
          paddingBottom: '6px',
          backgroundImage: `linear-gradient(${isLight ? pal.accent : pal.thread}, ${isLight ? pal.accent : pal.thread})`,
          backgroundRepeat: 'no-repeat',
          backgroundPosition: '0 100%',
          backgroundSize: `${a * 100}% 5px`,
        }
      : { color: `rgba(${baseRgb},${al})` }
  }
  const manFootAmt = out(ramp(mp, 0.75, 1))

  // Chapter 3: Journey
  const jp = ramp(y, 2000, 3280)
  const jf1 = ramp(jp, 0, 0.6)
  const jf2 = ramp(jp, 0.6, 0.82)
  const jf3 = ramp(jp, 0.82, 1)
  const jhead = jp < 0.6 ? pointAt(paths.J1, jf1) : jp < 0.82 ? pointAt(paths.J2, jf2) : pointAt(paths.J3, jf3)
  const nodeAt = [paths.J1.cum[24] / paths.J1.len, paths.J1.cum[48] / paths.J1.len, 1]
  const lit = [jf1 >= nodeAt[0] - 0.01, jf1 >= nodeAt[1] - 0.01, jf1 >= 0.999, jf2 >= 0.999]
  const stopData = [
    ['01 / EDUCATION', 'Computer science', 'KMIT, Hyderabad. The base layer.', 132 + extraX, 479, 107 + extraX, 530],
    ['02 / FIRST PROJECTS', 'Real clients', 'Food brands, clinics and businesses. Real deadlines.', 460 + extraX, 348, 435 + extraX, 236],
    ['03 / CURRENT WORK', 'Products & research', 'TraceMint and SpanTrace, graph models, security.', 758 + extraX, 479, 735 + extraX, 530],
    ['04 / NEXT', 'AI engineering', 'Roles and internships. Not written yet.', 1000 + extraX, 352, 930 + extraX, 246],
  ] as const

  // Chapter 4: Six Scrolls
  const drumNo = Math.min(5, Math.max(0, Math.round(sp)))
  const drumCount = `${String(drumNo + 1).padStart(3, '0')} / 006  ${PROJ_ITEMS[drumNo][1].toUpperCase()}`
  const rodW = designW - 120
  const cordW = (rodW * sp) / 5

  // Chapter 6: The Field
  const lx = cxRef.current
  const ly = cyRef.current - topField
  const inField = seenRef.current && ly > -160 && ly < 880
  const FF = FIELD[fh === null ? 0 : fh]
  const tipOn = fh !== null && inField

  // Chapter 7: The Trail
  const tp = ramp(y, 7376, 7720)
  const pipeLabels = ['GITHUB / EVIDENCE', 'DETERMINISTIC ANALYSIS', 'AI / CONTEXT', 'PROOF-OF-WORK PROFILE']

  // Chapter 8: The Return & Footer
  const rp = ramp(y, 7800, 8150)
  const u7 = ramp(y, 7950, 8150)
  const lineIn = (a: number): CSSProperties => ({
    display: 'block',
    transform: `translateY(${(1 - out(ramp(rp, a, a + 0.5))) * 120}%)`,
  })
  const marqueeText =
    'AI SYSTEMS  /  AGENTIC WORKFLOWS  /  CYBERSECURITY  /  GRAPH LEARNING  /  DEVELOPER TOOLS  /  OBSERVABILITY  /  '.repeat(
      5,
    )
  const ft = out(ramp(y, 8300, 8760))
  const istClock = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false })

  // Chrome: Nav only in Hero!
  const navVis = 1 - ramp(y, 0, 140)
  const railIn = booted ? (reducedMotion ? 1 : ramp(bt, 100, 500)) : 0
  const starts = [0, 720, 2000, 4000, 6000, 6720, 7440, 8160]
  let cur = 0
  starts.forEach((s, i) => {
    if (y + 360 >= s) cur = i
  })
  const bgAt = (yy: number) => {
    if (isLight) {
      return yy >= 8880
        ? 'navy'
        : yy >= 8160
          ? 'red'
          : yy >= 7440
            ? 'navy'
            : yy >= 6720
              ? 'ivory'
              : yy >= 6000
                ? 'navy'
                : yy >= 4000
                  ? 'ivory'
                  : yy >= 2000
                    ? 'navy'
                    : 'ivory'
    }
    return yy >= 8880
      ? 'dark'
      : yy >= 8160
        ? 'red'
        : yy >= 7440
          ? 'dark'
          : yy >= 6720
            ? 'paper'
            : yy >= 6000
              ? 'dark'
              : yy >= 4000
                ? 'paper'
                : yy >= 2000
                  ? 'dark'
                  : yy >= 720
                    ? 'paper'
                    : 'dark'
  }
  const curBg = bgAt(y + 40)
  const railInk = curBg === 'dark' || curBg === 'navy' ? '#EDE7D9' : '#101C35'
  const stateLabel =
    u < 0.18
      ? '01 / OPENING'
      : u < 0.45
        ? '02 / UNFOLDING'
        : u < 0.8
          ? '03 / REVEALING'
          : u < 1
            ? '04 / CONTENT HINTS'
            : sh !== null
              ? '05 / INTERACTIVE STATE'
              : '06 / SETTLED'

  const manifestoBgStyle: CSSProperties = {
    backgroundColor: pal.paperBg,
    backgroundImage: `radial-gradient(${pal.paperDot} 1.2px, transparent 1.7px)`,
    backgroundSize: `${66 * scale}px ${66 * scale}px`,
    backgroundPosition: '50% 0',
  }
  const fieldBgStyle: CSSProperties = {
    backgroundColor: pal.fieldBg,
    backgroundImage: `radial-gradient(${pal.paperDot} 1.2px, transparent 1.7px)`,
    backgroundSize: `${66 * scale}px ${66 * scale}px`,
    backgroundPosition: '50% 0',
  }

  return (
    <div style={{ position: 'relative', width: '100%', fontFamily: "'Space Grotesk', sans-serif" }}>
      {/* Shared SVG filters */}
      <svg width="0" height="0" aria-hidden="true" style={{ position: 'fixed' }}>
        <filter id="smoke" x="-40%" y="-40%" width="180%" height="180%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012 0.016" numOctaves="4" seed="7" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="90" xChannelSelector="R" yChannelSelector="G" result="d" />
          <feGaussianBlur in="d" stdDeviation="1.6" />
        </filter>
        <filter id="inkrough" x="-5%" y="-40%" width="110%" height="180%">
          <feTurbulence type="fractalNoise" baseFrequency="0.05 0.2" numOctaves="3" seed="5" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>

      {/* Native document scroll spacer */}
      <div aria-hidden="true" style={{ width: '100%', height: `${SCROLL_MAX + vh}px` }} />

      {/* Fixed full-viewport stage */}
      <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: pal.darkBg, zIndex: 10 }}>
        {/* CHAPTER 01: HERO */}
        <SectionBand
          screenTop={topHero}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          backgroundStyle={{ background: pal.heroBg }}
          color={pal.heroInk}
          keepMounted
        >
          {/* Full-bleed edge-to-edge mountains */}
          <svg
            width={designW}
            height="720"
            viewBox={`0 0 ${designW} 720`}
            aria-hidden="true"
            style={{ position: 'absolute', left: 0, top: 0 }}
          >
            <path d={`M0 500 L${54 + extraX * 0.4} 480 ${100 + extraX * 0.5} 519 ${146 + extraX * 0.6} 531 ${199 + extraX * 0.7} 584 ${322 + extraX * 0.8} 630 ${420 + extraX} 720 0 720Z`} fill={pal.heroMt1} />
            <path d={`M0 569 L${84 + extraX * 0.4} 553 ${168 + extraX * 0.6} 599 ${253 + extraX * 0.8} 650 ${300 + extraX} 720 0 720Z`} fill={pal.heroMt2} />
            <path d={`M${designW} 423 L${designW - 63 - extraX * 0.4} 469 ${designW - 116 - extraX * 0.5} 492 ${designW - 170 - extraX * 0.6} 553 ${designW - 239 - extraX * 0.7} 584 ${designW - 323 - extraX * 0.8} 650 ${designW - 380 - extraX} 720 ${designW} 720Z`} fill={pal.heroMt1} />
            <path d={`M${designW} 530 L${designW - 86 - extraX * 0.4} 569 ${designW - 155 - extraX * 0.6} 584 ${designW - 216 - extraX * 0.8} 650 ${designW - 240 - extraX} 720 ${designW} 720Z`} fill={pal.heroMt2} />
          </svg>

          {/* 3D WebGL scroll & interactive sheets (shifted right to clear AKIF & bio) */}
          <div style={{ position: 'absolute', left: `${extraX + 96}px`, top: '120px', width: `${HERO_W}px`, height: `${HERO_H}px`, transformOrigin: '0 0', transform: 'scale(0.76555)' }}>
            <svg width={HERO_W} height={HERO_H} viewBox={`0 0 ${HERO_W} ${HERO_H}`} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
              <path
                d={tailPath(inOut(ramp(u, 0.2, 0.75)))}
                fill="none"
                stroke="#b4140f"
                strokeWidth="3.4"
                strokeLinecap="round"
                style={{ opacity: ramp(sealAmt, 0.6, 1) }}
              />
            </svg>

            <div style={{ position: 'absolute', left: 0, top: 0, width: `${HERO_W}px`, height: `${HERO_H}px`, transform: `translate(${fx.toFixed(1)}px, ${fy.toFixed(1)}px)` }}>
              <img
                src="/thread/sheets-fallback.webp"
                alt="Four unrolled paper sheets with ink paintings"
                style={{ position: 'absolute', left: `${SHEET_ORIGIN.x}px`, top: `${SHEET_ORIGIN.y}px`, width: `${SHEET_ORIGIN.w}px`, display: glFailedRef.current ? 'block' : 'none' }}
              />
              <canvas
                ref={canvasRef}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: `${HERO_W}px`,
                  height: `${HERO_H}px`,
                  pointerEvents: 'none',
                  filter: isLight ? 'drop-shadow(0 18px 34px rgba(16,28,53,0.14))' : 'none',
                }}
              />
              <svg width={HERO_W} height={HERO_H} viewBox={`0 0 ${HERO_W} ${HERO_H}`} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
                {[3, 2, 1, 0].map((i) => {
                  const sheet = HERO_SHEETS[i]
                  const pts = sheet.pts.map((q) => `${SHEET_ORIGIN.x + q[0] * K},${SHEET_ORIGIN.y + q[1] * K}`).join(' ')
                  return (
                    <polygon
                      key={sheet.name}
                      points={pts}
                      fill="transparent"
                      style={{ pointerEvents: u >= 1 ? 'auto' : 'none', cursor: 'pointer' }}
                      onMouseEnter={() => {
                        if (heroURef.current >= 1) setState((s) => ({ ...s, sh: i }))
                      }}
                      onMouseLeave={() => setState((s) => ({ ...s, sh: null }))}
                      onClick={go(sheet.to)}
                    />
                  )
                })}
              </svg>
              {HERO_SHEETS.map((p, i) => {
                const a = ramp(u, 0.84 + i * 0.035, 0.9 + i * 0.035)
                return (
                  <button
                    key={p.name}
                    type="button"
                    onClick={go(p.to)}
                    onMouseEnter={() => {
                      if (heroURef.current >= 1) setState((s) => ({ ...s, sh: i }))
                    }}
                    onMouseLeave={() => setState((s) => ({ ...s, sh: null }))}
                    style={{
                      position: 'absolute',
                      left: `${SHEET_ORIGIN.x + p.lab[0] * K - 6}px`,
                      top: `${SHEET_ORIGIN.y + p.lab[1] * K - 6}px`,
                      padding: '6px',
                      background: 'none',
                      border: 0,
                      color: '#1d1815',
                      fontFamily: MONO,
                      fontSize: '16px',
                      fontWeight: 500,
                      letterSpacing: '1px',
                      lineHeight: '20px',
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                      opacity: a,
                      visibility: a > 0 ? 'visible' : 'hidden',
                      transform: `translateY(${(1 - a) * 8 - hvRef.current[i] * 3}px)`,
                    }}
                  >
                    <span style={{ color: '#a8140d' }}>0{i + 1}</span> / {p.name}
                  </button>
                )
              })}
            </div>
          </div>

          <div style={{ position: 'absolute', left: `${82 + extraX}px`, top: '138px', width: '900px', height: '569px', transformOrigin: '0 0', transform: 'scale(0.646)', pointerEvents: 'none' }}>
            <AkifMark uid="t" progress={write} seal={sealAmt} wash={isLight ? 0.28 : 0} brush theme={theme} />
          </div>

          <div style={{ position: 'absolute', left: `${141 + extraX}px`, top: '478px', fontFamily: MONO, fontSize: '11px', fontWeight: 500, letterSpacing: '2.4px', whiteSpace: 'nowrap' }}>
            <span style={{ display: 'inline-block', width: '18px', height: '2px', marginRight: '10px', verticalAlign: 'middle', background: pal.thread }} />
            ENGINEER / RESEARCHER / BUILDER
          </div>
          <p style={{ position: 'absolute', left: `${141 + extraX}px`, top: '504px', margin: 0, fontFamily: MONO, fontSize: '11px', lineHeight: '17px', color: pal.heroMuted }}>
            Building intelligent systems at the intersection
            <br />
            of machine learning, security and real-world impact.
          </p>

          <button
            type="button"
            onClick={go(4000)}
            style={{
              position: 'absolute',
              left: `${141 + extraX}px`,
              top: '554px',
              width: '158px',
              height: '44px',
              padding: 0,
              background: isLight ? pal.accent : 'none',
              border: `1px solid ${isLight ? pal.accent : pal.heroBtnBorder}`,
              color: isLight ? '#F7F5F1' : pal.heroInk,
              fontFamily: MONO,
              fontSize: '10px',
              fontWeight: 500,
              letterSpacing: '1px',
              cursor: 'pointer',
            }}
          >
            [ EXPLORE MY WORK ↗ ]
          </button>

          <button
            type="button"
            onClick={playIntro}
            style={{
              position: 'absolute',
              left: `${314 + extraX}px`,
              top: '554px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              height: '44px',
              padding: 0,
              background: 'none',
              border: 0,
              color: pal.heroInk,
              fontFamily: MONO,
              fontSize: '10px',
              letterSpacing: '1.5px',
              cursor: 'pointer',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '30px', height: '30px', border: `1px solid ${pal.heroMuted}`, borderRadius: '50%' }}>
              <svg width="9" height="10" viewBox="0 0 9 10" aria-hidden="true">
                <path d="M1 1 L8 5 L1 9 Z" fill="none" stroke={pal.heroInk} strokeWidth="1.2" />
              </svg>
            </span>
            PLAY INTRO
          </button>

          <div style={{ position: 'absolute', left: `${designW / 2 - 8}px`, bottom: '48px', width: '16px', height: '26px', boxSizing: 'border-box', border: `1.5px solid ${pal.heroInk}`, borderRadius: '9px' }}>
            <div style={{ width: '2px', height: '7px', margin: '4px auto 0', background: pal.heroInk, transform: `translateY(${((Math.sin(t / 380) + 1) * 3).toFixed(1)}px)` }} />
          </div>
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: '26px', textAlign: 'center', fontFamily: MONO, fontSize: '9px', letterSpacing: '2px' }}>
            SCROLL TO EXPLORE
          </div>
          <div style={{ position: 'absolute', left: '58px', right: '58px', bottom: '28px', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '10px', letterSpacing: '2px' }}>
            <span>
              <span style={{ display: 'inline-block', width: '18px', height: '2px', marginRight: '10px', verticalAlign: 'middle', background: pal.thread }} />
              CHAPTER ONE: A NAME, WRITTEN IN TIME
            </span>
            <span>
              <span style={{ color: pal.thread }}>01 / 08</span> &nbsp; &nbsp; [ INTRO ]
            </span>
          </div>
        </SectionBand>

        {/* CHAPTER 02: THE LANGUAGE / MANIFESTO */}
        <SectionBand
          screenTop={topManifesto}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          backgroundStyle={manifestoBgStyle}
          color={pal.paperInk}
        >
          <div style={{ position: 'absolute', left: '107px', right: '107px', top: '64px', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '11px', letterSpacing: '3px', color: pal.paperMuted }}>
            <span>
              <span style={{ color: pal.thread }}>02</span> &nbsp; THE LANGUAGE
            </span>
            <span>MANIFESTO</span>
          </div>
          <div style={{ position: 'absolute', left: '107px', right: '107px', top: '92px', height: '1px', background: pal.paperLine }} />
          <h2 style={{ position: 'absolute', left: `${107 + extraX}px`, top: '146px', margin: 0, fontSize: '84px', fontWeight: 500, lineHeight: 1.08, letterSpacing: '-3px' }}>
            <div>
              {words.slice(0, 3).map((w) => (
                <span key={w[1]} style={wStyle(w[1])}>
                  {w[0]}{' '}
                </span>
              ))}
            </div>
            <div>
              {words.slice(3, 7).map((w) => (
                <span key={w[1]} style={wStyle(w[1])}>
                  {w[0]}{' '}
                </span>
              ))}
            </div>
            <div>
              {words.slice(7, 9).map((w) => (
                <span key={w[1]} style={wStyle(w[1])}>
                  {w[0]}{' '}
                </span>
              ))}
            </div>
          </h2>
          <div
            style={{
              position: 'absolute',
              left: '107px',
              right: '107px',
              bottom: '84px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              opacity: manFootAmt,
              transform: `translateY(${(1 - manFootAmt) * 30}px)`,
            }}
          >
            <div style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontSize: '40px' }}>
              Ideas are only the beginning.
            </div>
            <p style={{ margin: 0, maxWidth: '320px', fontFamily: MONO, fontSize: '11px', lineHeight: 1.7, color: pal.paperMuted }}>
              The degree is the base layer: data structures, systems, and the habit of asking how things actually work.
            </p>
          </div>
          <div style={{ position: 'absolute', left: '107px', right: '107px', bottom: '28px', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '10px', letterSpacing: '2px', color: pal.paperMuted }}>
            <span>
              <span style={{ display: 'inline-block', width: '18px', height: '1px', marginRight: '10px', verticalAlign: 'middle', background: pal.thread }} />
              CHAPTER TWO: WHAT I BELIEVE
            </span>
            <span>
              <span style={{ color: pal.thread }}>02 / 08</span> &nbsp; LANGUAGE
            </span>
          </div>
        </SectionBand>

        {/* CHAPTER 03: THE LINE / JOURNEY */}
        <SectionBand
          screenTop={topJourney}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          backgroundStyle={{ background: pal.darkBg }}
          color={pal.darkInk}
        >
          <div style={{ position: 'absolute', left: '107px', top: '64px', fontFamily: MONO, fontSize: '11px', letterSpacing: '3px', color: pal.darkMuted }}>
            <span style={{ color: pal.thread }}>03</span> &nbsp; THE LINE
          </div>
          <h2 style={{ position: 'absolute', left: '107px', top: '104px', margin: 0, fontSize: '56px', fontWeight: 500, lineHeight: 1.08, letterSpacing: '-1.5px' }}>
            One line through
            <br />
            the <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400 }}>journey.</span>
          </h2>
          <svg width={designW} height="720" viewBox={`0 0 ${designW} 720`} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
            <defs>
              <mask id="jmask" maskUnits="userSpaceOnUse" x="-100" y="0" width={designW + 200} height="720">
                <path d={paths.J2.d} pathLength="1" fill="none" stroke="#ffffff" strokeWidth="8" style={{ strokeDasharray: '1 3', strokeDashoffset: 1 - jf2 }} />
              </mask>
            </defs>
            <path d={paths.J1.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3" strokeLinecap="round" style={threadStyle(jf1)} />
            <path d={paths.J2.d} fill="none" stroke={pal.thread} strokeWidth="2.5" strokeDasharray="2 9" strokeLinecap="round" mask="url(#jmask)" />
            <path d={paths.J3.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3" strokeLinecap="round" style={threadStyle(jf3)} />
            <circle cx={jhead[0]} cy={jhead[1]} r="16" fill={pal.thread} fillOpacity="0.22" style={{ opacity: jp > 0.002 && jp < 0.998 ? 1 : 0 }} />
            <circle cx={jhead[0]} cy={jhead[1]} r="5" fill={pal.thread} style={{ opacity: jp > 0.002 && jp < 0.998 ? 1 : 0 }} />
          </svg>
          {stopData.map((s, i) => (
            <div key={s[0]}>
              <div
                style={{
                  position: 'absolute',
                  left: `${s[3] - 8}px`,
                  top: `${s[4] - 8}px`,
                  width: '16px',
                  height: '16px',
                  boxSizing: 'border-box',
                  borderRadius: '50%',
                  border: `2px ${i === 3 ? 'dashed ' : 'solid '}${pal.thread}`,
                  background: lit[i] && i < 3 ? pal.thread : pal.darkBg,
                  boxShadow: lit[i] ? '0 0 22px rgba(229,83,61,0.7)' : 'none',
                  transition: 'background .35s, box-shadow .35s',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: `${s[5]}px`,
                  top: `${s[6]}px`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  opacity: lit[i] ? 1 : 0.15,
                  transform: `translateY(${lit[i] ? 0 : 14}px)`,
                  transition: 'opacity .5s, transform .5s',
                }}
              >
                <div style={{ fontFamily: MONO, fontSize: '11px', letterSpacing: '2px', color: pal.thread }}>{s[0]}</div>
                <div style={{ fontFamily: "'Instrument Serif', serif", fontSize: '38px', lineHeight: 1.1 }}>{s[1]}</div>
                <div style={{ maxWidth: '250px', fontFamily: MONO, fontSize: '11px', lineHeight: 1.6, color: pal.darkMuted }}>{s[2]}</div>
              </div>
            </div>
          ))}
          <div style={{ position: 'absolute', left: '107px', right: '107px', bottom: '28px', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '10px', letterSpacing: '2px', color: pal.darkMuted }}>
            <span>
              <span style={{ display: 'inline-block', width: '18px', height: '1px', marginRight: '10px', verticalAlign: 'middle', background: pal.thread }} />
              CHAPTER THREE: HOW I GOT HERE
            </span>
            <span>
              <span style={{ color: pal.thread }}>03 / 08</span> &nbsp; THE LINE
            </span>
          </div>
        </SectionBand>

        {/* CHAPTER 04: SIX SCROLLS / WORK (bigger preview image + ultra-smooth scroll) */}
        <SectionBand
          screenTop={topWork}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          backgroundStyle={{ background: pal.workBg }}
          color={pal.workInk}
        >
          <div style={{ position: 'absolute', left: '107px', right: '107px', top: '48px', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '11px', letterSpacing: '3px', color: pal.workMuted }}>
            <span>
              <span style={{ color: pal.thread }}>04</span> &nbsp; WHAT I BUILT, SIX SCROLLS
            </span>
            <span style={{ maxWidth: '300px', textAlign: 'right', letterSpacing: '1px', lineHeight: 1.6 }}>
              Scroll to unroll each one, in order.
            </span>
          </div>
          <h2 style={{ position: 'absolute', left: '107px', top: '76px', margin: 0, fontSize: '52px', fontWeight: 500, letterSpacing: '-1.5px' }}>
            Unroll a <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400 }}>world.</span>
          </h2>
          {/* Full-width wooden rod + progress cord */}
          <div style={{ position: 'absolute', left: '60px', right: '60px', top: '154px', height: '10px', borderRadius: '5px', background: '#6b4a30' }} />
          <div style={{ position: 'absolute', left: '60px', top: '157px', height: '4px', width: `${cordW}px`, background: pal.thread }} />
          <div
            style={{
              position: 'absolute',
              left: `${60 + cordW - 7}px`,
              top: '153px',
              width: '14px',
              height: '14px',
              borderRadius: '50%',
              background: pal.thread,
              boxShadow: '0 0 18px rgba(229,83,61,0.9)',
              opacity: sp > 0.02 ? 1 : 0,
            }}
          />
          <div style={{ position: 'absolute', left: '50%', top: '176px', width: '1110px', transform: 'translateX(-50%)', display: 'flex', gap: '8px' }}>
            {PROJ_ITEMS.map((p, i) => {
              const a = Math.max(0, 1 - Math.abs(i - sp))
              const isOpen = a > 0.45
              const openCardWidth = 90 + 498 * a
              return (
                <div
                  key={p[0]}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (isOpen) {
                      openProjectById(p[6])
                    } else {
                      const targetScroll = HOLD + 4040 + (i / 5) * 1200
                      window.scrollTo({ top: targetScroll, behavior: reducedMotion ? 'auto' : 'smooth' })
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      openProjectById(p[6])
                    }
                  }}
                  onMouseEnter={() => setState((s) => ({ ...s, hover: i }))}
                  onMouseLeave={() => setState((s) => ({ ...s, hover: null }))}
                  style={{
                    position: 'relative',
                    flex: 'none',
                    width: `${openCardWidth}px`,
                    height: '466px',
                    overflow: 'hidden',
                    background: a > 0.35 ? pal.scrollOpen : pal.scrollFolded,
                    color: '#101C35',
                    border: pal.scrollBorder,
                    boxShadow: isLight && a > 0.35 ? '0 14px 36px rgba(16,28,53,0.10)' : 'none',
                    borderRadius: '2px 2px 18px 18px',
                    transformOrigin: '50% 0',
                    transform: `rotate(${(Math.sin(t / 950 + i * 1.3) * (0.35 + a * 0.25)).toFixed(2)}deg)`,
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ position: 'absolute', inset: 0, opacity: 1 - a, pointerEvents: isOpen ? 'none' : 'auto' }}>
                    <div style={{ position: 'absolute', left: 0, right: 0, top: '16px', textAlign: 'center', fontFamily: MONO, fontSize: '10px', color: '#6f6b60' }}>{p[0]}</div>
                    <div style={{ position: 'absolute', left: '20px', top: '52px', writingMode: 'vertical-rl', fontSize: '21px', fontWeight: 500, letterSpacing: '-0.5px' }}>{p[1]}</div>
                    <div style={{ position: 'absolute', left: '58px', top: '52px', writingMode: 'vertical-rl', fontFamily: MONO, fontSize: '10px', letterSpacing: '2px', color: '#8b867b' }}>{p[2]}</div>
                    <div style={{ position: 'absolute', left: '39px', bottom: '20px', width: '12px', height: '12px', background: pal.thread }} />
                  </div>
                  <div style={{ position: 'absolute', left: '24px', top: '20px', width: '540px', opacity: a }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '10px', letterSpacing: '2px' }}>
                      <span style={{ color: pal.thread }}>
                        {p[0]} / {p[2]}
                      </span>
                      <span style={{ color: '#8b867b' }}>{p[3]}</span>
                    </div>
                    <div style={{ margin: '10px 0 6px', fontSize: '42px', fontWeight: 500, letterSpacing: '-1.5px', lineHeight: 1.02 }}>{p[1]}</div>
                    <p style={{ margin: '0 0 14px', fontFamily: MONO, fontSize: '11px', lineHeight: 1.55, color: '#5b6270' }}>{p[4]}</p>
                    <div style={{ height: '234px', position: 'relative', overflow: 'hidden', background: '#14161B', borderRadius: '4px', border: '1px solid rgba(16,28,53,0.12)' }}>
                      <img
                        src={`/previews/${p[5]}`}
                        alt={`${p[1]} preview`}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    </div>
                    <div style={{ marginTop: '14px', fontFamily: MONO, fontSize: '10px', letterSpacing: '2px', color: pal.thread }}>
                      UNROLLS: OPEN THE CASE →
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
          <div style={{ position: 'absolute', left: '107px', right: '107px', bottom: '26px', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '10px', letterSpacing: '2px', color: pal.workMuted }}>
            <span>{drumCount}</span>
            <span>
              <span style={{ color: pal.thread }}>04 / 08</span> &nbsp; WORK
            </span>
          </div>
        </SectionBand>

        {/* CHAPTER 05: CLIENT WORK */}
        <SectionBand
          screenTop={topClients}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          backgroundStyle={{ background: pal.darkBg }}
          color={pal.darkInk}
        >
          <div style={{ position: 'absolute', left: '107px', right: '107px', top: '64px', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '11px', letterSpacing: '3px', color: pal.darkMuted }}>
            <span>
              <span style={{ color: pal.thread }}>05</span> &nbsp; CLIENT WORK
            </span>
            <span>FOUR SITES</span>
          </div>
          <h2 style={{ position: 'absolute', left: '107px', top: '112px', margin: 0, fontSize: '54px', fontWeight: 500, lineHeight: 1.05, letterSpacing: '-1.5px', color: pal.darkInk, ...appear(6000, 100, 240) }}>
            Real clients,
            <br />
            <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400 }}>real</span> deadlines.
          </h2>
          <p style={{ position: 'absolute', right: '107px', top: '136px', width: '320px', margin: 0, fontFamily: MONO, fontSize: '11px', lineHeight: 1.7, color: pal.darkMuted, ...appear(6000, 140, 240) }}>
            Web experiences for food brands, clinics and businesses. A lesson in storytelling, motion and clarity.
          </p>
          {CLIENT_ITEMS.map((c, i) => {
            const par = (i % 2 ? 1 : -1) * clamp((y - 5400) / 1000) * 36
            const ap = appear(6000, 260 + i * 70, 240)
            return (
              <div
                key={c[1]}
                role="button"
                tabIndex={0}
                onClick={() => openProjectById(c[6])}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    openProjectById(c[6])
                  }
                }}
                onMouseEnter={() => setState((s) => ({ ...s, hover: 10 + i }))}
                onMouseLeave={() => setState((s) => ({ ...s, hover: null }))}
                style={{
                  position: 'absolute',
                  left: `${107 + extraX + i * 271}px`,
                  top: `${320 + (i % 2) * 36}px`,
                  width: '250px',
                  opacity: ap.opacity,
                  transform: `translateY(${(1 - ap.opacity) * 60 + par}px)`,
                  cursor: 'pointer',
                }}
              >
                <div style={{ height: '200px', overflow: 'hidden', background: c[3], position: 'relative', borderRadius: '2px' }}>
                  <img
                    src={`/previews/${c[4]}`}
                    alt={`${c[0]} preview`}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '12px' }}>
                  <span style={{ fontSize: '22px', fontWeight: 500 }}>{c[0]}</span>
                  <span style={{ fontFamily: MONO, fontSize: '10px', color: pal.thread }}>{c[1]}</span>
                </div>
                <div style={{ marginTop: '4px', fontFamily: MONO, fontSize: '10px', color: pal.darkMuted }}>{c[2]}</div>
              </div>
            )
          })}
          <div style={{ position: 'absolute', left: '107px', right: '107px', bottom: '28px', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '10px', letterSpacing: '2px', color: pal.darkMuted }}>
            <span>
              <span style={{ display: 'inline-block', width: '18px', height: '1px', marginRight: '10px', verticalAlign: 'middle', background: pal.thread }} />
              CHAPTER FIVE: WHO IT WAS FOR
            </span>
            <span>
              <span style={{ color: pal.thread }}>05 / 08</span> &nbsp; CLIENTS
            </span>
          </div>
        </SectionBand>

        {/* CHAPTER 06: THE FIELD / RESEARCH */}
        <SectionBand
          screenTop={topField}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          backgroundStyle={fieldBgStyle}
          color={pal.paperInk}
        >
          <div onMouseLeave={() => setState((s) => ({ ...s, fh: null }))} style={{ position: 'absolute', left: 0, top: 0, width: `${designW}px`, height: '720px' }}>
            {FIELD.map((f, i) => {
              const dir = i % 2 ? -1 : 1
              const shift = dir * ((y - 6720) * 0.3) + Math.sin(t / 5000 + i) * 50
              return (
                <div
                  key={f.title}
                  onMouseEnter={() => setState((s) => ({ ...s, fh: i }))}
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: `${112 + i * 146}px`,
                    whiteSpace: 'nowrap',
                    fontFamily: "'Instrument Serif', serif",
                    fontSize: '120px',
                    lineHeight: '130px',
                    letterSpacing: '-2px',
                    transform: `translateX(-50%) translateX(${shift.toFixed(1)}px)`,
                    color: pal.paperFaded,
                    filter: 'blur(6px)',
                  }}
                >
                  {(f.w.join('  ::  ') + '  ::  ').repeat(2)}
                </div>
              )
            })}
          </div>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              clipPath: `circle(${inField ? 150 : 0}px at ${lx.toFixed(1)}px ${ly.toFixed(1)}px)`,
            }}
          >
            {FIELD.map((f, i) => {
              const dir = i % 2 ? -1 : 1
              const shift = dir * ((y - 6720) * 0.3) + Math.sin(t / 5000 + i) * 50
              return (
                <div
                  key={f.title}
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: `${112 + i * 146}px`,
                    whiteSpace: 'nowrap',
                    fontFamily: "'Instrument Serif', serif",
                    fontSize: '120px',
                    lineHeight: '130px',
                    letterSpacing: '-2px',
                    transform: `translateX(-50%) translateX(${shift.toFixed(1)}px)`,
                    color: pal.paperInk,
                  }}
                >
                  {(f.w.join('  ::  ') + '  ::  ').repeat(2)}
                </div>
              )
            })}
          </div>
          <div
            style={{
              position: 'absolute',
              zIndex: 3,
              pointerEvents: 'none',
              left: `${Math.max(20, Math.min(designW - 350, lx + 28))}px`,
              top: `${Math.max(100, Math.min(420, ly + 28))}px`,
              width: '300px',
              boxSizing: 'border-box',
              padding: '18px 20px',
              background: pal.tipBg,
              color: pal.paperInk,
              fontFamily: MONO,
              fontSize: '11px',
              lineHeight: 1.5,
              textTransform: 'uppercase',
              opacity: tipOn ? 1 : 0,
              transform: `translateY(${tipOn ? 0 : 10}px)`,
              transition: 'opacity .2s, transform .2s',
            }}
          >
            <div style={{ paddingBottom: '12px', marginBottom: '14px', borderBottom: `1px dotted ${pal.paperLine}`, fontWeight: 500 }}>
              ::{FF.title.toUpperCase()}::
            </div>
            {FF.pts.map((q, n) => (
              <div key={n} style={{ display: 'flex', gap: '14px', marginBottom: '12px' }}>
                <span style={{ fontWeight: 500 }}>[{n + 1}]</span>
                <span>{q}</span>
              </div>
            ))}
          </div>
          <div style={{ position: 'absolute', zIndex: 2, left: '107px', right: '107px', top: '64px', pointerEvents: 'none', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '11px', letterSpacing: '3px', color: pal.paperMuted }}>
            <span>
              <span style={{ color: pal.thread }}>06</span> &nbsp; THE FIELD
            </span>
            <span>MOVE TO FOCUS, HOVER A LINE</span>
          </div>
          <div style={{ position: 'absolute', zIndex: 2, pointerEvents: 'none', left: '107px', right: '107px', bottom: '28px', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '10px', letterSpacing: '2px', color: pal.paperMuted }}>
            <span>
              <span style={{ display: 'inline-block', width: '18px', height: '1px', marginRight: '10px', verticalAlign: 'middle', background: pal.thread }} />
              CHAPTER SIX: WHERE I FOCUS
            </span>
            <span>
              <span style={{ color: pal.thread }}>06 / 08</span> &nbsp; FIELD
            </span>
          </div>
        </SectionBand>

        {/* CHAPTER 07: THE TRAIL / SIGNALS */}
        <SectionBand
          screenTop={topTrail}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          backgroundStyle={{ background: pal.darkBg }}
          color={pal.darkInk}
        >
          <div style={{ position: 'absolute', left: '107px', right: '107px', top: '64px', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '11px', letterSpacing: '3px', color: pal.darkMuted }}>
            <span>
              <span style={{ color: pal.thread }}>07</span> &nbsp; THE TRAIL
            </span>
            <span>SIGNALS</span>
          </div>
          <h2 style={{ position: 'absolute', left: `${107 + extraX}px`, top: '112px', margin: 0, fontSize: '84px', fontWeight: 500, lineHeight: 1.05, letterSpacing: '-3px', ...appear(7440, 60, 260) }}>
            Proof lives
            <br />
            in the <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400 }}>trail.</span>
          </h2>
          <div style={{ position: 'absolute', left: `${107 + extraX}px`, width: '1066px', top: '360px', height: '60px' }}>
            <div style={{ position: 'absolute', left: '6px', right: '6px', top: '6px', height: '1px', background: 'rgba(237,231,217,0.2)' }} />
            <div style={{ position: 'absolute', left: '6px', top: '6px', height: '1px', width: `${1054 * tp}px`, background: pal.thread }} />
            <div
              style={{
                position: 'absolute',
                left: `${1054 * tp}px`,
                top: '1px',
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                background: pal.thread,
                boxShadow: '0 0 16px rgba(229,83,61,0.9)',
                opacity: tp > 0.01 && tp < 0.99 ? 1 : 0,
              }}
            />
            {pipeLabels.map((label, i) => {
              const x = i * (1054 / 3)
              const on = tp >= i / 3 - 0.01
              return (
                <div key={label}>
                  <div
                    style={{
                      position: 'absolute',
                      left: `${x}px`,
                      top: 0,
                      width: '12px',
                      height: '12px',
                      borderRadius: '50%',
                      boxSizing: 'border-box',
                      border: `2px solid ${pal.thread}`,
                      background: on ? pal.thread : pal.darkBg,
                      transition: 'background .3s',
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      left: `${Math.min(x, 1054 - 150)}px`,
                      top: '24px',
                      width: '170px',
                      fontFamily: MONO,
                      fontSize: '10px',
                      letterSpacing: '1.5px',
                      color: on ? pal.darkInk : pal.darkDim,
                      transition: 'color .3s',
                    }}
                  >
                    {label}
                  </div>
                </div>
              )
            })}
          </div>
          <div style={{ position: 'absolute', left: `${107 + extraX}px`, width: '1066px', top: '470px', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '96px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ fontFamily: MONO, fontSize: '10px', letterSpacing: '3px', color: pal.thread }}>IN THE TRAIL</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', maxWidth: '300px' }}>
                {['React', 'FastAPI', 'PostgreSQL', 'OpenTelemetry', 'Next.js 15', 'GSAP', 'Python SDK', 'Vite'].map((name, i) => {
                  const ap = appear(7440, 340 + i * 30, 160)
                  return (
                    <span key={name} style={{ padding: '6px 12px', border: '1px solid rgba(237,231,217,0.3)', fontFamily: MONO, fontSize: '11px', opacity: ap.opacity, transform: ap.transform }}>
                      {name}
                    </span>
                  )
                })}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ fontFamily: MONO, fontSize: '10px', letterSpacing: '3px', color: pal.thread }}>HOW I WORK</div>
              <div style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontSize: '30px', lineHeight: 1.15 }}>
                Make information easy to understand and interact with.
              </div>
              <p style={{ margin: 0, maxWidth: '300px', fontFamily: MONO, fontSize: '11px', lineHeight: 1.7, color: pal.darkMuted }}>
                The habit of asking how things actually work, and showing the evidence instead of claiming it.
              </p>
            </div>
          </div>
          <div style={{ position: 'absolute', left: '107px', right: '107px', bottom: '28px', display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '10px', letterSpacing: '2px', color: pal.darkMuted }}>
            <span>
              <span style={{ display: 'inline-block', width: '18px', height: '1px', marginRight: '10px', verticalAlign: 'middle', background: pal.thread }} />
              CHAPTER SEVEN: HOW I PROVE IT
            </span>
            <span>
              <span style={{ color: pal.thread }}>07 / 08</span> &nbsp; SIGNALS
            </span>
          </div>
        </SectionBand>

        {/* CHAPTER 08: THE RETURN / CONTACT */}
        <SectionBand
          screenTop={topReturn}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          backgroundStyle={{ background: pal.returnBg }}
          color={pal.returnInk}
        >
          <div style={{ position: 'absolute', left: '107px', top: '64px', fontFamily: MONO, fontSize: '11px', letterSpacing: '3px', color: pal.returnSub }}>
            08 &nbsp; THE RETURN
          </div>
          <div
            style={{
              position: 'absolute',
              left: `${900 + extraX}px`,
              top: '300px',
              width: '270px',
              height: '270px',
              borderRadius: '50%',
              filter: 'url(#smoke)',
              opacity: ramp(rp, 0, 0.6),
              transform: `translateY(${(1 - ramp(rp, 0, 0.8)) * 80}px) rotate(${-t / 110}deg)`,
              background: pal.returnOrb,
            }}
          />
          <h2 style={{ position: 'absolute', left: `${107 + extraX}px`, top: '112px', margin: 0, fontSize: '100px', fontWeight: 500, lineHeight: 1, letterSpacing: '-4px' }}>
            <span style={{ display: 'block', overflow: 'hidden', paddingBottom: '6px' }}>
              <span style={lineIn(0)}>Let&apos;s build</span>
            </span>
            <span style={{ display: 'block', overflow: 'hidden', paddingBottom: '12px' }}>
              <span style={lineIn(0.2)}>
                <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400, fontSize: '118px' }}>
                  something.
                </span>
              </span>
            </span>
          </h2>
          <svg width={designW} height="720" viewBox={`0 0 ${designW} 720`} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', overflow: 'visible' }}>
            <path
              d={paths.underlineD}
              pathLength="1"
              fill="none"
              stroke={pal.returnBrush}
              strokeWidth="9"
              strokeLinecap="round"
              filter="url(#inkrough)"
              style={threadStyle(u7)}
            />
          </svg>
          <div
            style={{
              position: 'absolute',
              left: `${107 + extraX}px`,
              top: '420px',
              display: 'flex',
              alignItems: 'center',
              gap: '32px',
              opacity: ramp(rp, 0.8, 1),
              transform: `translateY(${(1 - ramp(rp, 0.8, 1)) * 24}px)`,
            }}
          >
            <a
              href={`mailto:${siteConfig.email}`}
              style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '54px', padding: '0 24px', background: pal.returnBtnBg, color: pal.returnBtnInk, fontFamily: MONO, fontSize: '12px', letterSpacing: '1px', textDecoration: 'none' }}
            >
              {siteConfig.email} ↗
            </a>
            <a href={siteConfig.linkedin} target="_blank" rel="noreferrer" style={{ fontFamily: MONO, fontSize: '11px', letterSpacing: '2px', borderBottom: `1px solid ${pal.returnInk}`, paddingBottom: '3px', color: pal.returnInk, textDecoration: 'none' }}>
              LINKEDIN
            </a>
            <a href={siteConfig.github} target="_blank" rel="noreferrer" style={{ fontFamily: MONO, fontSize: '11px', letterSpacing: '2px', borderBottom: `1px solid ${pal.returnInk}`, paddingBottom: '3px', color: pal.returnInk, textDecoration: 'none' }}>
              GITHUB
            </a>
          </div>
          <div style={{ position: 'absolute', left: '107px', right: '107px', bottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: MONO, fontWeight: 500, fontSize: '11px', letterSpacing: '2px', color: pal.returnInk }}>
            <button type="button" onClick={go(0)} style={{ minHeight: '44px', padding: 0, background: 'none', border: 0, color: 'inherit', font: 'inherit', letterSpacing: 'inherit', cursor: 'pointer' }}>
              BACK TO THE START ↑
            </button>
            <span style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
              akifali.dev
              <span style={{ width: '1px', height: '14px', background: 'rgba(22,24,29,0.3)' }} />
              <span style={{ width: '10px', height: '10px', background: pal.returnInk }} />
              <span style={{ width: '1px', height: '14px', background: 'rgba(22,24,29,0.3)' }} />
              08 / 08 RETURN
            </span>
          </div>
        </SectionBand>

        {/* FOOTER */}
        <SectionBand
          screenTop={topFooter}
          height={600}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          backgroundStyle={{ background: pal.footerBg }}
          color={pal.darkInk}
        >
          <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '40px', overflow: 'hidden', borderBottom: '1px solid rgba(237,231,217,0.14)' }}>
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: 0,
                lineHeight: '40px',
                whiteSpace: 'nowrap',
                fontFamily: MONO,
                fontSize: '11px',
                letterSpacing: '3px',
                color: pal.darkMuted,
                transform: `translateX(-50%) translateX(${(-(y - 8160) * 0.6 + Math.sin(t / 4000) * 40).toFixed(1)}px)`,
              }}
            >
              {marqueeText}
            </div>
          </div>
          <h2 style={{ position: 'absolute', left: '107px', top: '82px', width: '560px', margin: 0, fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400, fontSize: '50px', lineHeight: 0.98 }}>
            Thanks for following the
            <br />
            thread.
          </h2>
          <div style={{ position: 'absolute', left: '47px', top: '196px', width: '17px', height: '2px', background: pal.footerSunGlow }} />
          <a href={`mailto:${siteConfig.email}`} style={{ position: 'absolute', left: '107px', top: '204px', paddingBottom: '5px', borderBottom: `1px solid ${pal.footerSunGlow}`, fontFamily: MONO, fontSize: '16px', color: pal.darkInk, textDecoration: 'none' }}>
            {siteConfig.email} ↗
          </a>
          <div style={{ position: 'absolute', right: '340px', top: '84px', display: 'flex', flexDirection: 'column', gap: '9px', fontFamily: MONO, fontSize: '13px' }}>
            <div style={{ fontSize: '11px', letterSpacing: '2px', color: pal.footerSunGlow, marginBottom: '8px' }}>ELSEWHERE</div>
            <a href={siteConfig.github} target="_blank" rel="noreferrer" style={{ color: pal.darkInk, textDecoration: 'none' }}>GitHub ↗</a>
            <a href={siteConfig.linkedin} target="_blank" rel="noreferrer" style={{ color: pal.darkInk, textDecoration: 'none' }}>LinkedIn ↗</a>
            <a href={`mailto:${siteConfig.email}`} style={{ color: pal.darkInk, textDecoration: 'none' }}>Email ↗</a>
          </div>
          <div style={{ position: 'absolute', right: '300px', top: '86px', width: '1px', height: '128px', background: 'rgba(237,231,217,0.2)' }} />
          <div style={{ position: 'absolute', right: '60px', top: '84px', width: '210px', fontFamily: MONO, fontSize: '13px', lineHeight: '19px' }}>
            <div style={{ fontSize: '11px', letterSpacing: '2px', color: pal.footerSunGlow, marginBottom: '13px' }}>STATUS</div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <span style={{ flex: 'none', width: '9px', height: '9px', marginTop: '5px', borderRadius: '50%', background: pal.footerSunGlow, boxShadow: `0 0 12px ${pal.footerSunGlow}` }} />
              <span>Open to AI engineering roles and internships</span>
            </div>
            <div style={{ marginTop: '14px', color: pal.darkMuted }}>
              Hyderabad, IN
              <br />
              {istClock} IST
            </div>
          </div>
          <div style={{ position: 'absolute', left: '43px', right: '43px', top: '272px', height: '1px', background: 'rgba(237,231,217,0.22)' }} />
          <svg width={designW} height="276" viewBox={`0 273 ${designW} 276`} preserveAspectRatio="none" aria-hidden="true" style={{ position: 'absolute', left: 0, top: '273px' }}>
            <defs>
              <linearGradient id="ftxt" gradientUnits="userSpaceOnUse" x1="0" y1="330" x2="0" y2="545">
                <stop offset="0" stopColor={pal.darkInk} stopOpacity="0" />
                <stop offset="0.55" stopColor={pal.darkInk} stopOpacity="0.12" />
                <stop offset="1" stopColor={pal.darkInk} stopOpacity="0.07" />
              </linearGradient>
              <radialGradient id="fsun" cx="50%" cy="50%" r="50%">
                <stop offset="0.45" stopColor={pal.footerSunGlow} stopOpacity="0.35" />
                <stop offset="1" stopColor={pal.footerSunGlow} stopOpacity="0" />
              </radialGradient>
              <linearGradient id="fmt" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={pal.footerMtTop} />
                <stop offset="1" stopColor={pal.footerBg} />
              </linearGradient>
            </defs>
            <g transform={`translate(${extraX}, 0)`}>
              <g style={{ transform: `translateY(${(1 - ft) * 70}px)`, opacity: 0.35 + 0.65 * ft }}>
                <text x="212" y="566" textLength="790" lengthAdjust="spacingAndGlyphs" fontFamily="'Space Grotesk', sans-serif" fontWeight="700" fontSize="310" fill="url(#ftxt)">
                  AKIF
                </text>
              </g>
              <circle cx="1060" cy="484" r="86" fill="url(#fsun)" />
              <circle cx="1060" cy="484" r="47" fill={pal.footerSun} />
            </g>
            <path d={`M0 524 L${50 + extraX * 0.2} 505 ${78 + extraX * 0.3} 496 ${107 + extraX * 0.4} 479 ${150 + extraX * 0.5} 497 ${232 + extraX * 0.7} 520 ${340 + extraX * 0.8} 524 ${432 + extraX} 508 ${538 + extraX} 534 ${692 + extraX} 541 ${846 + extraX} 524 ${988 + extraX} 480 ${1148 + extraX * 1.4} 499 ${designW} 530 L${designW} 549 L0 549 Z`} fill="url(#fmt)" />
            <path d={`M0 524 L${50 + extraX * 0.2} 505 ${78 + extraX * 0.3} 496 ${107 + extraX * 0.4} 479 ${150 + extraX * 0.5} 497 ${232 + extraX * 0.7} 520 ${340 + extraX * 0.8} 524 ${432 + extraX} 508 ${538 + extraX} 534 ${692 + extraX} 541 ${846 + extraX} 524 ${988 + extraX} 480 ${1148 + extraX * 1.4} 499 ${designW} 530`} fill="none" stroke={pal.footerMtRidge} strokeOpacity="0.5" strokeWidth="1" />
            <path d={`M0 540 L${170 + extraX * 0.5} 536 ${360 + extraX * 0.8} 537 ${590 + extraX} 549 ${850 + extraX} 539 ${1010 + extraX} 522 ${1140 + extraX * 1.4} 524 ${designW} 543 L${designW} 549 L0 549 Z`} fill={pal.footerMtFront} />
          </svg>
          <div style={{ position: 'absolute', left: '43px', right: '43px', top: '549px', height: '1px', background: 'rgba(237,231,217,0.22)' }} />
          <div style={{ position: 'absolute', left: '43px', right: '43px', top: '557px', height: '30px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: MONO, fontSize: '10px', letterSpacing: '1.5px', color: '#a7a49d' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              v2.0.0<span style={{ width: '1px', height: '12px', background: '#4a4845' }} />LAST UPDATED: DEC 08, 2026
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: pal.footerSunGlow }} />
                AVAILABLE FOR OPPORTUNITIES
              </span>
              <span style={{ width: '1px', height: '12px', background: '#4a4845' }} />
              <svg width="26" height="14" viewBox="0 0 26 14" aria-hidden="true">
                <path d="M1 6v2M4 5v4M7 4v6M10 2v10M13 4v6M16 1v12M19 3v8M22 0v14M25 5v4" stroke="#a7a49d" strokeWidth="1.2" fill="none" />
              </svg>
            </span>
          </div>
        </SectionBand>

        {/* CONTINUOUS RED THREAD OVERLAY */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '50%',
            top: `${offsetY}px`,
            width: `${designW}px`,
            height: '720px',
            transformOrigin: '50% 0',
            transform: `translateX(-50%) scale(${scale})`,
            pointerEvents: 'none',
            zIndex: 14,
          }}
        >
          <svg
            width={designW}
            height="9480"
            viewBox={`0 0 ${designW} 9480`}
            style={{ position: 'absolute', left: 0, top: `${-y}px`, overflow: 'visible' }}
          >
            <path d={paths.P1.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3" strokeLinecap="round" style={threadStyle(f1)} />
            <path d={paths.P2.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3" strokeLinecap="round" style={threadStyle(f2)} />
            <path d={paths.P5.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3" strokeLinecap="round" style={threadStyle(f5)} />
            <path d={paths.P6.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3" strokeLinecap="round" style={threadStyle(f6)} />
            <circle cx={hd[0]} cy={hd[1]} r={headR} fill={pal.thread} fillOpacity="0.22" style={{ opacity: act ? 1 : 0 }} />
            <circle cx={hd[0]} cy={hd[1]} r="5" fill={pal.thread} style={{ opacity: act ? 1 : 0 }} />
          </svg>
        </div>
      </div>

      {/* FIXED CHROME */}
      <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 20 }}>
        {/* Hero-only adaptive nav (hidden in all other sections) */}
        <nav
          aria-label="Main"
          style={{
            position: 'absolute',
            zIndex: 6,
            left: 0,
            right: 0,
            top: 0,
            height: `${56 * Math.max(0.84, scale)}px`,
            padding: `0 ${Math.max(24, 54 * scale)}px`,
            boxSizing: 'border-box',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontFamily: MONO,
            fontSize: `${Math.max(9.5, 11 * scale)}px`,
            letterSpacing: `${2.4 * scale}px`,
            color: pal.heroInk,
            background: pal.navBgHero,
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            borderBottom: `1px solid ${pal.navBorderHero}`,
            opacity: railIn * navVis,
            transform: `translateY(${-(1 - navVis) * 64}px)`,
            visibility: navVis > 0.02 ? 'visible' : 'hidden',
            pointerEvents: railIn * navVis > 0.1 ? 'auto' : 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <button
              type="button"
              onClick={go(0)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                minHeight: '40px',
                padding: 0,
                background: 'none',
                border: 0,
                color: 'inherit',
                fontFamily: "'Space Grotesk', sans-serif",
                fontSize: `${Math.max(14, 17 * scale)}px`,
                fontWeight: 700,
                letterSpacing: 0,
                cursor: 'pointer',
              }}
            >
              AKIF
              <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: isLight ? pal.accent : pal.thread }} />
            </button>
            <span style={{ width: '1px', height: '22px', background: 'currentColor', opacity: 0.25 }} />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: `${26 * scale}px` }}>
            {(
              [
                ['JOURNEY', 2000],
                ['WORK', 4000],
                ['CLIENT', 6000],
                ['ABOUT', 720],
                ['RESEARCH', 6720],
              ] as const
            ).map(([name, to]) => (
              <button
                key={name}
                type="button"
                onClick={go(to)}
                style={{ minHeight: '40px', padding: 0, background: 'none', border: 0, color: 'inherit', font: 'inherit', letterSpacing: 'inherit', cursor: 'pointer' }}
              >
                {name}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: `${14 * scale}px`, letterSpacing: `${2 * scale}px` }}>
            <a href={siteConfig.github} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>
              <span style={{ opacity: 0.6 }}>[</span> GITHUB <span style={{ opacity: 0.6 }}>]</span>
            </a>
            <a href={siteConfig.linkedin} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>
              <span style={{ opacity: 0.6 }}>[</span> LINKEDIN <span style={{ opacity: 0.6 }}>]</span>
            </a>
            <a href={`mailto:${siteConfig.email}`} style={{ color: 'inherit', textDecoration: 'none' }}>
              <span style={{ opacity: 0.6 }}>[</span> EMAIL <span style={{ opacity: 0.6 }}>]</span>
            </a>
            <button
              type="button"
              onClick={onOpenCommand}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                minHeight: '32px',
                padding: '0 16px',
                background: 'none',
                border: '1px solid currentColor',
                borderRadius: '16px',
                color: 'inherit',
                font: 'inherit',
                fontWeight: 600,
                letterSpacing: '0.5px',
                cursor: 'pointer',
                opacity: 0.9,
              }}
            >
              ⌘ Command K
            </button>
            <button
              type="button"
              aria-label={`Switch to ${isLight ? 'dark' : 'light'} mode`}
              onClick={handleThemeToggle}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '32px',
                height: '32px',
                padding: 0,
                background: 'none',
                border: '1px solid currentColor',
                borderRadius: '50%',
                color: 'inherit',
                cursor: 'pointer',
                opacity: 0.9,
              }}
            >
              {isLight ? (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" />
                </svg>
              )}
            </button>
          </div>
        </nav>

        {/* Minimal floating theme switch when navbar is hidden on lower sections */}
        {navVis <= 0.1 && (
          <button
            type="button"
            aria-label={`Switch to ${isLight ? 'dark' : 'light'} mode`}
            onClick={handleThemeToggle}
            style={{
              position: 'absolute',
              zIndex: 8,
              top: '16px',
              right: '20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '34px',
              height: '34px',
              padding: 0,
              background: curBg === 'dark' || curBg === 'navy' ? 'rgba(16,28,53,0.55)' : 'rgba(247,245,241,0.75)',
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)',
              border: `1px solid ${railInk}`,
              borderRadius: '50%',
              color: railInk,
              cursor: 'pointer',
              opacity: 0.85,
              pointerEvents: 'auto',
            }}
          >
            {isLight ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" />
              </svg>
            )}
          </button>
        )}

        {/* Sub-nav status bar (Hero only) */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            zIndex: 6,
            left: `${Math.max(24, 58 * scale)}px`,
            right: `${Math.max(24, 58 * scale)}px`,
            top: `${64 * Math.max(0.84, scale)}px`,
            display: 'flex',
            justifyContent: 'space-between',
            fontFamily: MONO,
            fontSize: `${Math.max(8.5, 9.5 * scale)}px`,
            letterSpacing: '2px',
            color: pal.heroInk,
            opacity: 0.65 * (1 - ramp(y, 150, 450)) * railIn * navVis,
          }}
        >
          <span>X-BR34D V.2026</span>
          <span>[ {stateLabel} ]</span>
        </div>

        {/* Left chapter tick rail */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            zIndex: 6,
            left: `${Math.max(18, 58 * scale)}px`,
            top: `${offsetY + 232 * scale}px`,
            width: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            opacity: railIn * (1 - ramp(y, 8400, 8600)),
          }}
        >
          {starts.map((s, i) => (
            <div
              key={s}
              style={{
                height: '2px',
                width: `${i === cur ? 16 : 8}px`,
                background: i === cur ? pal.thread : railInk,
                opacity: i === cur ? 1 : 0.4,
                transition: 'width .3s, background .3s, color .3s',
              }}
            />
          ))}
        </div>

        {/* Top 3px red scroll progress bar */}
        <div
          style={{
            position: 'absolute',
            zIndex: 30,
            left: 0,
            top: 0,
            height: '3px',
            width: `${vw * clamp(raw / SCROLL_MAX)}px`,
            background: pal.thread,
          }}
        />

        {/* Custom circular cursor */}
        {!reducedMotion && vw >= 900 && (
          <div
            style={{
              position: 'absolute',
              zIndex: 12,
              pointerEvents: 'none',
              left: `${cxRef.current * scale - (hover !== null || sh !== null ? 32 : 8)}px`,
              top: `${offsetY + cyRef.current * scale - (hover !== null || sh !== null ? 32 : 8)}px`,
              width: `${hover !== null || sh !== null ? 64 : 16}px`,
              height: `${hover !== null || sh !== null ? 64 : 16}px`,
              boxSizing: 'border-box',
              borderRadius: '50%',
              border: '1.5px solid #EDE7D9',
              background: hover !== null ? '#EDE7D9' : 'transparent',
              color: '#16181d',
              mixBlendMode: 'difference',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: MONO,
              fontSize: '10px',
              letterSpacing: '1px',
              transition: 'width .25s, height .25s, background .25s',
              opacity: seenRef.current ? 1 : 0,
            }}
          >
            {hover !== null ? 'VIEW' : sh !== null ? 'OPEN' : ''}
          </div>
        )}
      </div>
    </div>
  )
}
