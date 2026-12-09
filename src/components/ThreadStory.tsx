import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { AkifMark } from './AkifMark'
import { clientProjects, projects, siteConfig, type Project } from '../data'
import { PaperPlaneGlyph, TravellerGlyph, sampleCubicBezier, samplePathPose, type StoryPose } from './StoryActors'
import { runInkThemeTransition } from '../lib/inkThemeTransition'
import { createOrbitalSculpture, type OrbitalSculptureHandle } from '../lib/orbitalSculpture'
import type { CollapseAnimationState } from '../types/collapse'

type ThreadStoryProps = {
  booted: boolean
  reducedMotion: boolean
  onSelectProject: (project: Project) => void
  onOpenCommand: () => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  collapseState?: CollapseAnimationState
  onCollapse?: () => void
  collapseTargetRef?: RefObject<HTMLSpanElement | null>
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

const TA = [499, 424, 540, 508, 618, 508, 678, 456]
const TB = [499, 424, 538, 504, 616, 512, 665, 470]
const tailPath = (e: number) => {
  const q = TA.map((a, i) => lerp(a, TB[i], e))
  return `M${q[0]} ${q[1]} C${q[2]} ${q[3]} ${q[4]} ${q[5]} ${q[6]} ${q[7]}`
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
  isCompact?: boolean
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
  isCompact = false,
  backgroundStyle,
  color,
  zIndex = 1,
  keepMounted = false,
  children,
}: SectionBandProps) {
  const stageMap = (v: number) => {
    if (isCompact) return (v / 720) * vh
    if (offsetY <= 0.5) return v * scale
    if (v <= 0) return offsetY + v * scale
    if (v >= 720) return vh + (v - 720) * scale
    return offsetY + (v / 720) * (vh - offsetY)
  }
  const secTopPx = stageMap(screenTop)
  const secBotPx = stageMap(screenTop + height)
  const visible = secBotPx > -40 && secTopPx < vh - 0.5
  if (!visible && !keepMounted) return null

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
        style={
          isCompact
            ? {
                position: 'absolute',
                left: 0,
                right: 0,
                top: `${secTopPx - bgTop}px`,
                height: `${Math.round((height / 720) * vh)}px`,
                overflow: 'hidden',
              }
            : {
                position: 'absolute',
                left: '50%',
                top: `${secTopPx - bgTop}px`,
                width: `${designW}px`,
                height: `${height}px`,
                transformOrigin: '50% 0',
                transform: `translateX(-50%) scale(${scale})`,
              }
        }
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
  collapseState = 'idle',
  onCollapse,
  collapseTargetRef,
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
    vw: typeof window !== 'undefined' ? window.innerWidth : 1280,
    vh: typeof window !== 'undefined' ? window.innerHeight : 720,
  })

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const glRef = useRef<OrbitalSculptureHandle | null>(null)
  const glFailedRef = useRef(false)
  const lastCanvasSizeRef = useRef({ w: 0, h: 0 })
  const lastRafTRef = useRef<number | null>(null)
  const ySmoothRef = useRef(0)
  const clockCacheRef = useRef({ sec: -1, text: '' })
  const heroURef = useRef(0)
  const autoRef = useRef<number | null>(null)
  const nowRef = useRef(0)
  const targetRef = useRef(0)
  const startRef = useRef<number | null>(null)
  const btAccRef = useRef(0)
  const bootedRef = useRef(booted)
  bootedRef.current = booted
  const initFramesRef = useRef(0)
  const initialRenderedRef = useRef(false)
  const warmedRef = useRef(false)
  const spSmoothRef = useRef(0)
  const mxRef = useRef(640)
  const myRef = useRef(360)
  const clientXRef = useRef(-9999)
  const clientYRef = useRef(-9999)
  const cxRef = useRef(640)
  const cyRef = useRef(360)
  const seenRef = useRef(false)
  const isLightRef = useRef(isLight)
  isLightRef.current = isLight
  const reducedMotionRef = useRef(reducedMotion)
  reducedMotionRef.current = reducedMotion

  const isShortLandscape = state.vh < 540 && state.vw >= 560 && state.vw > state.vh
  const isCompact = state.vw < 960 && !isShortLandscape
  const isPhone = state.vw < 640 && !isShortLandscape
  const isCompactRef = useRef(isCompact)
  isCompactRef.current = isCompact
  const scale = isCompact ? 1 : Math.min(state.vw / 1280, state.vh / 720)
  const designW = isCompact ? state.vw : Math.max(1280, state.vw / (scale || 1))
  const designWRef = useRef(designW)
  designWRef.current = designW
  const extraX = isCompact ? 0 : (designW - 1280) / 2
  const offsetY = isCompact ? 0 : Math.max(0, (state.vh - 720 * scale) / 2)
  const viewMetricsRef = useRef({ scale, offsetY })
  viewMetricsRef.current = { scale, offsetY }

  // Dynamic paths anchored to designW edges & centered content (eliminates side gaps & cutoffs)
  const paths = useMemo(() => {
    const dw = Math.round(designW)
    const ex = (dw - 1280) / 2
    const R = dw - 44
    const L = 84
    const P1 = mkPath(687.5 + ex, 513.5, [
      [696 + ex, 548, 704 + ex, 608, 728 + ex, 660],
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
    const underlinePath = mkPath(R, 0, [
      [R, 150, R, 250, R - 66, 322],
      [1050 + ex, 376, 880 + ex, 336, 620 + ex, 352],
      [420 + ex, 364, 240 + ex, 338, 107 + ex, 358],
    ])
    return { P1, P2, P5, P6, J1, J2, J3, underlineD: underlinePath.d, underlinePath, R, ex }
  }, [designW])

  // Compact mobile Hero layout sizing (AKIF up -> seal thread -> sculpture -> copy/CTAs -> hero footer)
  const cPadX = isPhone ? 18 : 36
  const cTopPad = isPhone ? 70 : 80
  const cBotPad = isPhone ? 16 : 24
  const compactBottomReserve = isPhone ? (state.vh < 700 ? 202 : 186) : 156
  const heroAvailV = Math.max(240, state.vh - cTopPad - cBotPad - compactBottomReserve)
  const compactMarkMaxW = isPhone
    ? Math.min(state.vw - cPadX * 2, Math.max(210, Math.round(heroAvailV * 0.78)))
    : Math.min(460, Math.round(heroAvailV * 0.85))
  const compactMarkScale = Math.max(0.28, Math.min(isPhone ? 0.43 : 0.62, compactMarkMaxW / 805))
  const compactMarkW = Math.round(805 * compactMarkScale)
  const compactMarkH = Math.round(452 * compactMarkScale)
  const compactCanvasTop = cTopPad + compactMarkH + (isPhone ? 3 : 2)
  const compactCanvasH = Math.max(
    isPhone ? 156 : 220,
    Math.min(isPhone ? 258 : 346, heroAvailV - compactMarkH - (isPhone ? 2 : 0)),
  )

  const mobilePaths = useMemo(() => {
    const mvw = state.vw
    const mvh = state.vh
    const sy = (d: number) => (d / 720) * mvh
    const Rx = mvw - (isPhone ? 12 : 22)
    const Lx = cPadX + 8
    const heroOutX = Math.round(mvw * 0.44)
    const heroOutY = compactCanvasTop + compactCanvasH * 0.84
    const kOff = isPhone ? 12 : 22
    const kr = isPhone ? 24 : 36
    const kx = Rx - kOff
    const ky = sy(1185)
    const km = kr * 0.552
    const MP1 = mkPath(heroOutX, heroOutY, [
      [Rx - 42, sy(610), Rx, sy(680), Rx, sy(780)],
      [Rx, sy(920), Rx, sy(1000), Rx, sy(1045)],
      [Rx, sy(1095), kx + kr * 0.28, ky - kr * 0.9, kx, ky],
      [kx, ky + km, kx - kr + km, ky + kr, kx - kr, ky + kr],
      [kx - kr - km, ky + kr, kx - 2 * kr, ky + km, kx - 2 * kr, ky],
      [kx - 2 * kr, ky - km, kx - kr - km, ky - kr, kx - kr, ky - kr],
      [kx - kr + km, ky - kr, kx, ky - km, kx, ky],
      [kx, ky + sy(65), Rx, sy(1300), Rx, sy(1410)],
      [Rx + 6, sy(1560), Rx - 6, sy(1720), Rx - 24, sy(1820)],
      [mvw * 0.65, sy(1930), mvw * 0.3, sy(1940), Lx, sy(2005)],
    ])
    const MP2 = mkPath(Lx, sy(3960), [
      [mvw * 0.32, sy(4015), Rx - 30, sy(4010), Rx, sy(4060)],
      [Rx + 6, sy(4480), Rx - 6, sy(5040), Rx, sy(5600)],
      [Rx, sy(5820), Rx, sy(5960), Rx, sy(6040)],
    ])
    const mTrailDotCenter = cTopPad + (isPhone ? 147 : 186)
    const trailEntryY = sy(7440) + mTrailDotCenter
    const Ltrail = isPhone ? 8 : 14
    const MP5 = mkPath(Rx, sy(6040), [
      [Rx, sy(6280), Rx - 10, sy(6520), Rx, sy(6720)],
      [Rx, sy(7120), Rx, sy(7300), Rx - 24, sy(7356)],
      [mvw * 0.62, sy(7404), mvw * 0.24, sy(7392), Ltrail, sy(7424)],
      [Ltrail, sy(7444), Ltrail, trailEntryY - 22, Ltrail, trailEntryY],
      [Ltrail + 2, trailEntryY, cPadX, trailEntryY, cPadX + 6, trailEntryY],
    ])
    const MP6 = mkPath(mvw - cPadX - 6, trailEntryY, [
      [mvw - 8, trailEntryY, mvw - 8, trailEntryY + sy(48), Rx, sy(7840)],
      [Rx, sy(7960), Rx, sy(8060), Rx, sy(8160)],
    ])
    const mUnderW = Math.min(276, mvw - cPadX * 2)
    const mUnderlinePath = mkPath(mUnderW - 4, 16, [[mUnderW * 0.68, 24, mUnderW * 0.4, 14, 42, 22]])
    return { MP1, MP2, MP5, MP6, mUnderlinePath, mUnderW }
  }, [cPadX, cTopPad, compactCanvasH, compactCanvasTop, isPhone, state.vh, state.vw])

  const mobileJourney = useMemo(() => {
    const trackW = Math.max(220, state.vw - cPadX * 2)
    const trackH = Math.max(320, state.vh - cTopPad - cBotPad - (isPhone ? 124 : 162))
    const nxL = isPhone ? 10 : 20
    const nxR = trackW - nxL
    const ny0 = Math.round(trackH * 0.05)
    const ny1 = Math.round(trackH * 0.30)
    const ny2 = Math.round(trackH * 0.55)
    const ny3 = Math.round(trackH * 0.79)
    const dropFor = (yA: number, yB: number) => Math.min(yB - 22, yA + Math.round((yB - yA) * 0.54))
    const d0 = dropFor(ny0, ny1)
    const d1 = dropFor(ny1, ny2)
    const d2 = dropFor(ny2, ny3)
    const d3 = Math.min(trackH - 12, ny3 + Math.round((trackH - ny3) * 0.66))
    const mJ1 = mkPath(nxL, 4, [
      [nxL, 4 + (ny0 - 4) * 0.35, nxL, 4 + (ny0 - 4) * 0.72, nxL, ny0],
      [nxL, ny0 + (d0 - ny0) * 0.35, nxL, ny0 + (d0 - ny0) * 0.72, nxL, d0],
      [nxL, d0 + (ny1 - d0) * 0.65, nxR, d0 + (ny1 - d0) * 0.35, nxR, ny1],
      [nxR, ny1 + (d1 - ny1) * 0.35, nxR, ny1 + (d1 - ny1) * 0.72, nxR, d1],
      [nxR, d1 + (ny2 - d1) * 0.65, nxL, d1 + (ny2 - d1) * 0.35, nxL, ny2],
    ])
    const mJ2 = mkPath(nxL, ny2, [
      [nxL, ny2 + (d2 - ny2) * 0.35, nxL, ny2 + (d2 - ny2) * 0.72, nxL, d2],
      [nxL, d2 + (ny3 - d2) * 0.65, nxR, d2 + (ny3 - d2) * 0.35, nxR, ny3],
    ])
    const mJ3 = mkPath(nxR, ny3, [
      [nxR, ny3 + (d3 - ny3) * 0.35, nxR, ny3 + (d3 - ny3) * 0.72, nxR, d3],
      [nxR, d3 + (trackH - d3) * 0.6, nxL, d3 + (trackH - d3) * 0.35, nxL - 2, trackH],
    ])
    const mNodeAt = [mJ1.cum[24] / mJ1.len, mJ1.cum[72] / mJ1.len, 1] as const
    const mNodes = [
      { x: nxL, y: ny0, side: 'left' as const },
      { x: nxR, y: ny1, side: 'right' as const },
      { x: nxL, y: ny2, side: 'left' as const },
      { x: nxR, y: ny3, side: 'right' as const },
    ]
    return { trackW, trackH, mJ1, mJ2, mJ3, mNodeAt, mNodes }
  }, [cBotPad, cPadX, cTopPad, isPhone, state.vh, state.vw])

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
      clientXRef.current = e.clientX
      clientYRef.current = e.clientY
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
    btAccRef.current = 0
  }, [booted])

  useEffect(() => {
    glFailedRef.current = false
    lastCanvasSizeRef.current = { w: 0, h: 0 }
    lastRafTRef.current = null
    initFramesRef.current = 0
    let raf = 0
    const tick = (t: number) => {
      if (startRef.current === null) startRef.current = t
      const prevT = lastRafTRef.current ?? t
      lastRafTRef.current = t
      const dt = Math.min(0.05, Math.max(0.001, (t - prevT) / 1000))
      const ptrAlpha = 1 - Math.exp(-14 * dt)
      const yAlpha = 1 - Math.exp(-10.5 * dt)
      const spAlpha = 1 - Math.exp(-6.5 * dt)

      if (bootedRef.current) {
        btAccRef.current += Math.min(55, dt * 1000) * 1.35
      }
      const nextBt = bootedRef.current ? btAccRef.current : 0

      const ptrMoving =
        seenRef.current &&
        (Math.abs(mxRef.current - cxRef.current) > 0.45 || Math.abs(myRef.current - cyRef.current) > 0.45)
      cxRef.current += (mxRef.current - cxRef.current) * ptrAlpha
      cyRef.current += (myRef.current - cyRef.current) * ptrAlpha
      nowRef.current = t

      if (autoRef.current !== null) {
        const a = clamp((t - autoRef.current - 900) / 4200)
        window.scrollTo(0, a * UNFOLD)
        if (a >= 1) autoRef.current = null
      }

      const nextYSmooth =
        Math.abs(targetRef.current - ySmoothRef.current) < 0.6
          ? targetRef.current
          : ySmoothRef.current + (targetRef.current - ySmoothRef.current) * yAlpha
      const yChanged = nextYSmooth !== ySmoothRef.current
      ySmoothRef.current = nextYSmooth

      setState((s) => {
        const nextY = nextYSmooth

        // Dedicated smooth damping for Chapter 04 Six Scrolls
        const scrollY = Math.max(0, nextY - HOLD)
        const wpos = ramp(scrollY, 4040, 5240) * 5
        const wfl = Math.min(5, Math.floor(wpos))
        const wfr = wpos - wfl
        const spTarget = wfl + inOut(ramp(wfr, 0.06, 0.94))
        spSmoothRef.current += (spTarget - spSmoothRef.current) * spAlpha
        if (Math.abs(spTarget - spSmoothRef.current) < 0.0008) spSmoothRef.current = spTarget

        const spChanged = Math.abs(spSmoothRef.current - s.sp) > 0.0002
        const needsTimeLoop =
          (bootedRef.current && nextBt < 4700) ||
          autoRef.current !== null ||
          (scrollY >= 3280 && scrollY < 6000) ||
          scrollY >= 6000

        if (!yChanged && s.v === 0 && !spChanged && !ptrMoving && !needsTimeLoop) {
          return s
        }
        return { ...s, y: nextY, v: targetRef.current - nextY, t, bt: nextBt, sp: spSmoothRef.current }
      })

      initFramesRef.current += 1
      if (!glRef.current && !glFailedRef.current && canvasRef.current && (bootedRef.current || initFramesRef.current >= 3)) {
        try {
          const handle = createOrbitalSculpture({
            canvas: canvasRef.current,
            transparent: true,
            lightMode: isLightRef.current,
            smallScreen: (window.innerWidth || 1280) < 720,
          })
          glRef.current = handle
          lastCanvasSizeRef.current = { w: 0, h: 0 }
        } catch {
          glFailedRef.current = true
        }
      }

      if (
        glRef.current &&
        !glFailedRef.current &&
        (bootedRef.current || !initialRenderedRef.current) &&
        (targetRef.current < HOLD + 760 || nextYSmooth < HOLD + 760) &&
        canvasRef.current
      ) {
        if (!warmedRef.current && bootedRef.current && nextBt >= 3550) {
          warmedRef.current = true
          glRef.current.warmUp?.()
        }
        const cw = Math.max(1, Math.round(canvasRef.current.clientWidth || (isCompactRef.current ? 360 : 782)))
        const ch = Math.max(1, Math.round(canvasRef.current.clientHeight || (isCompactRef.current ? 260 : 610)))
        if (cw !== lastCanvasSizeRef.current.w || ch !== lastCanvasSizeRef.current.h) {
          glRef.current.resize(cw, ch)
          lastCanvasSizeRef.current = { w: cw, h: ch }
        }
        const halfW = designWRef.current / 2 || 640
        const px = seenRef.current ? Math.max(-1, Math.min(1, (cxRef.current - halfW) / halfW)) : 0
        const py = seenRef.current ? Math.max(-1, Math.min(1, -(cyRef.current - 360) / 360)) : 0
        const curU = reducedMotionRef.current ? 1 : clamp(nextYSmooth / UNFOLD)
        heroURef.current = curU
        let rayNdcX = 0
        let rayNdcY = 0
        let overCanvas = false
        if (seenRef.current && nextYSmooth < HOLD + 120) {
          const rect = canvasRef.current.getBoundingClientRect()
          if (rect.width > 1 && rect.height > 1) {
            const rx = (clientXRef.current - rect.left) / rect.width
            const ry = (clientYRef.current - rect.top) / rect.height
            if (rx >= -0.05 && rx <= 1.05 && ry >= -0.05 && ry <= 1.05) {
              rayNdcX = rx * 2 - 1
              rayNdcY = -(ry * 2 - 1)
              overCanvas = true
            }
          }
        }
        glRef.current.renderFrame(curU, t / 1000, px, py, 0, reducedMotionRef.current, rayNdcX, rayNdcY, overCanvas)
        initialRenderedRef.current = true
      }

      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      glRef.current?.dispose()
      glRef.current = null
    }
  }, [])

  useEffect(() => {
    glRef.current?.setLightMode(isLight)
  }, [isLight])

  const go = useCallback(
    (to: number) => () => {
      autoRef.current = null
      const top = to ? to + HOLD : 0
      window.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' })
    },
    [reducedMotion],
  )

  const playIntro = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    targetRef.current = 0
    ySmoothRef.current = 0
    startRef.current = nowRef.current - 200
    btAccRef.current = 200
    autoRef.current = nowRef.current
    setState((s) => ({ ...s, y: 0, bt: 200 }))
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

  const { v, t, bt, sp, hover, fh, vw, vh } = state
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
  const fy = ((cyRef.current - 360) / 360) * 5

  // Continuous red thread across page
  const f1 = ramp(y + 514, 514, 1990)
  const f2 = ramp(y, 3500, 5700)
  const f5 = ramp(y, 5800, 7376)
  const f6 = ramp(y, 7690, 7960)
  const threadStyle = (f: number): CSSProperties => ({
    strokeDasharray: '1 3',
    strokeDashoffset: 1 - f,
    opacity: f > 0.002 ? 1 : 0,
  })
  let act: [number, number] | null = null
  const activeThreadPaths = isCompact
    ? ([
        [mobilePaths.MP1, f1],
        [mobilePaths.MP2, f2],
        [mobilePaths.MP5, f5],
        [mobilePaths.MP6, f6],
      ] as [PathData, number][])
    : ([
        [paths.P1, f1],
        [paths.P2, f2],
        [paths.P5, f5],
        [paths.P6, f6],
      ] as [PathData, number][])
  activeThreadPaths.forEach(([path, f]) => {
    if (f > 0.002 && f < 0.998) act = pointAt(path, f)
  })
  const hd: [number, number] = act || [0, 0]
  const headR = 19 + Math.min(14, Math.abs(v) * 0.25)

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
  const jhead = isCompact
    ? jp < 0.6
      ? pointAt(mobileJourney.mJ1, jf1)
      : jp < 0.82
        ? pointAt(mobileJourney.mJ2, jf2)
        : pointAt(mobileJourney.mJ3, jf3)
    : jp < 0.6
      ? pointAt(paths.J1, jf1)
      : jp < 0.82
        ? pointAt(paths.J2, jf2)
        : pointAt(paths.J3, jf3)
  const nodeAt = [paths.J1.cum[24] / paths.J1.len, paths.J1.cum[48] / paths.J1.len, 1]
  const activeNodeAt = isCompact ? mobileJourney.mNodeAt : nodeAt
  const lit = [jf1 >= activeNodeAt[0] - 0.01, jf1 >= activeNodeAt[1] - 0.01, jf1 >= 0.999, jf2 >= 0.999]

  const sampleJourneyPose = (uJ: number): StoryPose => {
    const c = clamp(uJ)
    if (isCompact) {
      if (c < 0.6) return samplePathPose(mobileJourney.mJ1, c / 0.6)
      if (c < 0.82) return samplePathPose(mobileJourney.mJ2, (c - 0.6) / 0.22)
      return samplePathPose(mobileJourney.mJ3, (c - 0.82) / 0.18)
    }
    if (c < 0.6) return samplePathPose(paths.J1, c / 0.6)
    if (c < 0.82) return samplePathPose(paths.J2, (c - 0.6) / 0.22)
    return samplePathPose(paths.J3, (c - 0.82) / 0.18)
  }

  // Story companion 1b/2: Paper plane flies left along Manifesto thread bottom sweep
  const manPlaneF = lerp(0.7, 1.0, ramp(y, 880, 1490))
  const manPlanePose = samplePathPose(isCompact ? mobilePaths.MP1 : paths.P1, manPlaneF)
  const manPlaneOpacity = ramp(y, 880, 1020) * (1 - ramp(y, 1410, 1510))

  // Story companion 3: Plane leads ahead, Traveller follows behind in The Line
  const uJPlane = clamp(ramp(y, 1940, 3220))
  const jPlanePose = sampleJourneyPose(uJPlane)
  const jPlaneOpacity = ramp(y, 1930, 2060) * (1 - ramp(y, 3220, 3360))
  const uJTrav = lerp(0.03, 0.9, clamp(ramp(y, 2040, 3290)))
  const jTravPose = sampleJourneyPose(uJTrav)
  const jTravOpacity = ramp(y, 2030, 2150) * (1 - ramp(y, 3240, 3380))
  const jTravFacing: 1 | -1 = jTravPose.dx < -0.05 ? -1 : 1
  const jTravStride = reducedMotion ? 0.35 : uJTrav * 52
  const stopData = [
    ['01 / EDUCATION', 'Computer science', 'KMIT, Hyderabad. The base layer.', 132 + extraX, 479, 107 + extraX, 530],
    ['02 / FIRST PROJECTS', 'Real clients', 'Food brands, clinics and businesses. Real deadlines.', 460 + extraX, 348, 435 + extraX, 210],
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
  const clockSec = Math.floor(Date.now() / 1000)
  if (clockCacheRef.current.sec !== clockSec) {
    clockCacheRef.current = {
      sec: clockSec,
      text: new Date(clockSec * 1000).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false }),
    }
  }
  const istClock = clockCacheRef.current.text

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
            ? '04 / ORBITING'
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

  // Compact field active index (drives interactive category viewer on < 960px)
  const compactFieldIdx = fh !== null ? fh : Math.floor(clamp((y - 6400) / 880) * 3.99)

  const compactShellStyle: CSSProperties = {
    position: 'relative',
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    padding: `${cTopPad}px ${cPadX}px ${cBotPad}px`,
    display: 'flex',
    flexDirection: 'column',
  }

  const compactHead = (num: string, title: string, rightLabel: string, color: string) => (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        fontFamily: MONO,
        fontSize: '10.5px',
        letterSpacing: '2.2px',
        color,
        paddingBottom: '12px',
        borderBottom: `1px solid ${color === pal.paperMuted ? pal.paperLine : 'rgba(237,231,217,0.14)'}`,
        flexShrink: 0,
      }}
    >
      <span>
        <span style={{ color: pal.thread }}>{num}</span> &nbsp; {title}
      </span>
      <span style={{ fontSize: '9.5px', letterSpacing: '1.5px', opacity: 0.85 }}>{rightLabel}</span>
    </div>
  )

  const compactFoot = (chapter: string, count: string, color: string) => (
    <div
      style={{
        marginTop: 'auto',
        paddingTop: '12px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        fontFamily: MONO,
        fontSize: '9.5px',
        letterSpacing: '1.6px',
        color,
        flexShrink: 0,
      }}
    >
      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', paddingRight: '10px' }}>
        <span style={{ display: 'inline-block', width: '14px', height: '1.5px', marginRight: '8px', verticalAlign: 'middle', background: pal.thread }} />
        {chapter}
      </span>
      <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
        <span style={{ color: pal.thread }}>{count}</span>
      </span>
    </div>
  )

  const desktopCanvasBoxStyle: CSSProperties = {
    position: 'absolute',
    left: `${extraX + 524}px`,
    top: '44px',
    width: '782px',
    height: '610px',
    transform: `translate(${fx.toFixed(1)}px, ${fy.toFixed(1)}px)`,
    pointerEvents: 'none',
  }

  const compactCanvasBoxStyle: CSSProperties = {
    position: 'absolute',
    left: '50%',
    top: `${compactCanvasTop}px`,
    width: `${Math.min(state.vw - (isPhone ? 20 : 56), isPhone ? 460 : 660)}px`,
    height: `${compactCanvasH}px`,
    transform: 'translateX(-50%)',
    pointerEvents: 'none',
    zIndex: 2,
  }

  const compactCordW = Math.max(0, (state.vw - cPadX * 2) * (sp / 5))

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
      <div data-collapse-stage="true" style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: pal.darkBg, zIndex: 10 }}>
        {/* CHAPTER 01: HERO */}
        <SectionBand
          screenTop={topHero}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          isCompact={isCompact}
          backgroundStyle={{ background: pal.heroBg }}
          color={pal.heroInk}
          keepMounted
        >
          {/* Full-bleed edge-to-edge mountains */}
          {isCompact ? (
            (() => {
              const mW = state.vw
              const mH = vh
              const ridgeSpan = isPhone ? mH * 0.29 : mH * 0.31
              const py = (f: number) => (mH - ridgeSpan * f).toFixed(1)
              const px = (f: number) => (mW * f).toFixed(1)
              return (
                <svg
                  width={mW}
                  height={mH}
                  viewBox={`0 0 ${mW} ${mH}`}
                  aria-hidden="true"
                  style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', zIndex: 0 }}
                >
                  <path
                    d={`M0 ${py(0.86)} L${px(0.10)} ${py(0.96)} ${px(0.20)} ${py(0.76)} ${px(0.30)} ${py(0.68)} ${px(0.42)} ${py(0.42)} ${px(0.56)} ${py(0.22)} ${px(0.70)} ${mH} 0 ${mH}Z`}
                    fill={pal.heroMt1}
                  />
                  <path
                    d={`M0 ${py(0.54)} L${px(0.14)} ${py(0.62)} ${px(0.28)} ${py(0.40)} ${px(0.40)} ${py(0.20)} ${px(0.50)} ${mH} 0 ${mH}Z`}
                    fill={pal.heroMt2}
                  />
                  <path
                    d={`M${mW} ${py(1.06)} L${px(0.89)} ${py(0.84)} ${px(0.78)} ${py(0.74)} ${px(0.66)} ${py(0.46)} ${px(0.54)} ${py(0.32)} ${px(0.40)} ${py(0.12)} ${px(0.32)} ${mH} ${mW} ${mH}Z`}
                    fill={pal.heroMt1}
                  />
                  <path
                    d={`M${mW} ${py(0.66)} L${px(0.85)} ${py(0.50)} ${px(0.73)} ${py(0.42)} ${px(0.61)} ${py(0.18)} ${px(0.52)} ${mH} ${mW} ${mH}Z`}
                    fill={pal.heroMt2}
                  />
                </svg>
              )
            })()
          ) : (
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
          )}

          {/* Red thread tail linking AKIF seal into the orbital ring */}
          {isCompact ? (
            <svg
              width={state.vw}
              height={vh}
              viewBox={`0 0 ${state.vw} ${vh}`}
              aria-hidden="true"
              style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none', zIndex: 1 }}
            >
              {(() => {
                const sx = cPadX + 707 * compactMarkScale
                const sy = cTopPad + 440 * compactMarkScale
                const e = inOut(ramp(u, 0.15, 0.85))
                const tx = lerp(state.vw * 0.72, state.vw * 0.765, e)
                const ty = lerp(compactCanvasTop + compactCanvasH * 0.32, compactCanvasTop + compactCanvasH * 0.195, e)
                const dy = Math.max(12, ty - sy)
                const cx1 = sx + lerp(4, 3, e)
                const cy1 = sy + dy * 0.45
                const cx2 = tx + lerp(10, 6, e)
                const cy2 = ty - dy * 0.35
                return (
                  <>
                    <path
                      d={`M${sx.toFixed(1)} ${sy.toFixed(1)} C${cx1.toFixed(1)} ${cy1.toFixed(1)} ${cx2.toFixed(1)} ${cy2.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`}
                      fill="none"
                      stroke={isLight ? '#c82820' : '#b4140f'}
                      strokeWidth="3"
                      strokeLinecap="round"
                      style={{ opacity: ramp(sealAmt, 0.6, 1) }}
                    />
                    {(() => {
                      const travOp = ramp(sealAmt, 0.5, 0.9) * (1 - ramp(u, 0.76, 0.94))
                      if (travOp <= 0.01) return null
                      const fHero = lerp(0.36, 1.0, inOut(ramp(u, 0.02, 0.88)))
                      const hp = sampleCubicBezier(sx, sy, cx1, cy1, cx2, cy2, tx, ty, fHero)
                      const sink = ramp(u, 0.76, 0.94)
                      const sc = 1.18 * (1 - 0.52 * sink)
                      const facing: 1 | -1 = hp.dx < -0.04 ? -1 : 1
                      return (
                        <TravellerGlyph
                          x={hp.x}
                          y={hp.y}
                          facing={facing}
                          stride={reducedMotion ? 0.35 : t * 0.0075 + raw * 0.06}
                          walkAmt={reducedMotion ? 0 : 1}
                          scale={sc}
                          opacity={travOp}
                          color={pal.heroInk}
                        />
                      )
                    })()}
                  </>
                )
              })()}
            </svg>
          ) : (
            <svg
              width={designW}
              height="720"
              viewBox={`0 0 ${designW} 720`}
              aria-hidden="true"
              style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}
            >
              <g transform={`translate(${extraX}, 0)`}>
                <path
                  d={tailPath(inOut(ramp(u, 0.15, 0.85)))}
                  fill="none"
                  stroke={isLight ? '#c82820' : '#b4140f'}
                  strokeWidth="3.6"
                  strokeLinecap="round"
                  style={{ opacity: ramp(sealAmt, 0.6, 1) }}
                />
                {(() => {
                  const travOp = ramp(sealAmt, 0.5, 0.9) * (1 - ramp(u, 0.76, 0.94))
                  if (travOp <= 0.01) return null
                  const e = inOut(ramp(u, 0.15, 0.85))
                  const q = TA.map((a, i) => lerp(a, TB[i], e))
                  const fHero = lerp(0.4, 1.0, inOut(ramp(u, 0.02, 0.88)))
                  const hp = sampleCubicBezier(q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7], fHero)
                  const sink = ramp(u, 0.76, 0.94)
                  const gx = lerp(0, 18, sink)
                  const gy = lerp(0, -14, sink)
                  const sc = 1.76 * (1 - 0.52 * sink)
                  return (
                    <TravellerGlyph
                      x={hp.x + gx}
                      y={hp.y + gy}
                      facing={1}
                      stride={reducedMotion ? 0.35 : t * 0.0075 + raw * 0.06}
                      walkAmt={reducedMotion ? 0 : 1}
                      scale={sc}
                      opacity={travOp}
                      color={pal.heroInk}
                    />
                  )
                })()}
              </g>
            </svg>
          )}

          {/* Single shared 3D Orbital Parchment Sculpture canvas node across breakpoints */}
          <div style={isCompact ? compactCanvasBoxStyle : desktopCanvasBoxStyle}>
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              style={{
                width: '100%',
                height: '100%',
                display: 'block',
              }}
            />
          </div>

          {isCompact ? (
            <div style={compactShellStyle}>
              <div style={{ position: 'relative', width: `${compactMarkW}px`, height: `${compactMarkH}px`, overflow: 'visible', pointerEvents: 'none', flexShrink: 0, zIndex: 3 }}>
                <div style={{ width: '900px', height: '569px', transformOrigin: '0 0', transform: `scale(${compactMarkScale.toFixed(4)})` }}>
                  <AkifMark uid="t" progress={write} seal={sealAmt} wash={isLight ? 0.28 : 0} brush theme={theme} />
                </div>
              </div>
              <div style={{ height: `${Math.max(118, compactCanvasH - (isPhone ? 0 : 2))}px`, flexShrink: 0 }} aria-hidden="true" />
              <div style={{ marginTop: 'auto', position: 'relative', zIndex: 3 }}>
                <div style={{ fontFamily: MONO, fontSize: isPhone ? '10px' : '10.5px', fontWeight: 500, letterSpacing: '1.8px', whiteSpace: 'nowrap', marginBottom: '5px' }}>
                  <span style={{ display: 'inline-block', width: '16px', height: '2px', marginRight: '8px', verticalAlign: 'middle', background: pal.thread }} />
                  ENGINEER / RESEARCHER / BUILDER
                </div>
                <p style={{ margin: '0 0 10px', fontFamily: MONO, fontSize: isPhone ? '11px' : '12px', lineHeight: 1.48, color: pal.heroMuted, maxWidth: '460px' }}>
                  Building intelligent systems at the intersection of machine learning, security and real-world impact.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: isPhone ? '8px 10px' : '10px 14px' }}>
                  <button
                    type="button"
                    onClick={go(4000)}
                    style={{
                      minHeight: isPhone ? '40px' : '44px',
                      padding: isPhone ? '0 14px' : '0 18px',
                      background: isLight ? pal.accent : 'none',
                      border: `1px solid ${isLight ? pal.accent : pal.heroBtnBorder}`,
                      color: isLight ? '#F7F5F1' : pal.heroInk,
                      fontFamily: MONO,
                      fontSize: isPhone ? '10px' : '10.5px',
                      fontWeight: 500,
                      letterSpacing: '1px',
                      cursor: 'pointer',
                    }}
                  >
                    [ EXPLORE MY WORK ↗ ]
                  </button>
                  <button
                    type="button"
                    onClick={() => onCollapse?.()}
                    disabled={!onCollapse || collapseState !== 'idle'}
                    data-cursor="COLLAPSE"
                    aria-label="Initiate collapse"
                    style={{
                      position: 'relative',
                      minHeight: isPhone ? '40px' : '44px',
                      padding: isPhone ? '0 12px' : '0 16px',
                      background: isLight ? 'rgba(16,28,53,0.06)' : 'rgba(229,83,61,0.08)',
                      border: `1px solid ${isLight ? 'rgba(16,28,53,0.34)' : 'rgba(229,83,61,0.45)'}`,
                      color: isLight ? pal.heroInk : '#F3C7BA',
                      fontFamily: MONO,
                      fontSize: isPhone ? '9.5px' : '10px',
                      fontWeight: 500,
                      letterSpacing: '1.1px',
                      cursor: onCollapse && collapseState === 'idle' ? 'pointer' : 'default',
                      opacity: collapseState === 'idle' ? 1 : 0.45,
                    }}
                  >
                    <span ref={isCompact ? collapseTargetRef : undefined} className="hero-collapse-target" aria-hidden="true" />
                    [ INITIATE COLLAPSE ]
                  </button>
                  <button
                    type="button"
                    onClick={playIntro}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      minHeight: isPhone ? '40px' : '44px',
                      padding: '0 4px',
                      background: 'none',
                      border: 0,
                      color: pal.heroInk,
                      fontFamily: MONO,
                      fontSize: isPhone ? '10px' : '10.5px',
                      letterSpacing: '1.4px',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', border: `1px solid ${pal.heroMuted}`, borderRadius: '50%' }}>
                      <svg width="8" height="9" viewBox="0 0 9 10" aria-hidden="true">
                        <path d="M1 1 L8 5 L1 9 Z" fill="none" stroke={pal.heroInk} strokeWidth="1.2" />
                      </svg>
                    </span>
                    PLAY INTRO
                  </button>
                </div>
              </div>
              {compactFoot('CHAPTER ONE: A NAME', '01 / 08 · INTRO', pal.heroMuted)}
            </div>
          ) : (
            <>
              <div style={{ position: 'absolute', left: `${42 + extraX}px`, top: '138px', width: '900px', height: '569px', transformOrigin: '0 0', transform: 'scale(0.646)', pointerEvents: 'none' }}>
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

              <div
                style={{
                  position: 'absolute',
                  left: `${141 + extraX}px`,
                  top: '554px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '16px',
                  zIndex: 4,
                }}
              >
                <button
                  type="button"
                  onClick={go(4000)}
                  style={{
                    height: '44px',
                    padding: '0 18px',
                    background: isLight ? pal.accent : 'none',
                    border: `1px solid ${isLight ? pal.accent : pal.heroBtnBorder}`,
                    color: isLight ? '#F7F5F1' : pal.heroInk,
                    fontFamily: MONO,
                    fontSize: '10px',
                    fontWeight: 500,
                    letterSpacing: '1px',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  [ EXPLORE MY WORK ↗ ]
                </button>

                <button
                  type="button"
                  onClick={() => onCollapse?.()}
                  disabled={!onCollapse || collapseState !== 'idle'}
                  data-cursor="COLLAPSE"
                  aria-label="Initiate collapse"
                  style={{
                    position: 'relative',
                    height: '44px',
                    padding: '0 16px',
                    background: isLight ? 'rgba(16,28,53,0.06)' : 'rgba(229,83,61,0.08)',
                    border: `1px solid ${isLight ? 'rgba(16,28,53,0.34)' : 'rgba(229,83,61,0.45)'}`,
                    color: isLight ? pal.heroInk : '#F3C7BA',
                    fontFamily: MONO,
                    fontSize: '10px',
                    fontWeight: 500,
                    letterSpacing: '1.1px',
                    cursor: onCollapse && collapseState === 'idle' ? 'pointer' : 'default',
                    opacity: collapseState === 'idle' ? 1 : 0.45,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span ref={!isCompact ? collapseTargetRef : undefined} className="hero-collapse-target" aria-hidden="true" />
                  [ INITIATE COLLAPSE ]
                </button>

                <button
                  type="button"
                  onClick={playIntro}
                  style={{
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
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '30px', height: '30px', border: `1px solid ${pal.heroMuted}`, borderRadius: '50%' }}>
                    <svg width="9" height="10" viewBox="0 0 9 10" aria-hidden="true">
                      <path d="M1 1 L8 5 L1 9 Z" fill="none" stroke={pal.heroInk} strokeWidth="1.2" />
                    </svg>
                  </span>
                  PLAY INTRO
                </button>
              </div>

              <div style={{ position: 'absolute', left: `${designW / 2 - 8}px`, bottom: '48px', width: '16px', height: '26px', boxSizing: 'border-box', border: `1.5px solid ${pal.heroInk}`, borderRadius: '9px' }}>
                <div style={{ width: '2px', height: '7px', margin: '4px auto 0', background: pal.heroInk, animation: reducedMotion ? 'none' : 'scroll-dot 2.2s ease-in-out infinite' }} />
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
            </>
          )}
        </SectionBand>

        {/* CHAPTER 02: THE LANGUAGE / MANIFESTO */}
        <SectionBand
          screenTop={topManifesto}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          isCompact={isCompact}
          backgroundStyle={manifestoBgStyle}
          color={pal.paperInk}
        >
          {isCompact ? (
            <div style={compactShellStyle}>
              {compactHead('02', 'THE LANGUAGE', 'MANIFESTO', pal.paperMuted)}
              <h2
                style={{
                  margin: 'auto 0',
                  fontSize: isPhone ? 'clamp(34px, 10.5vw, 48px)' : 'clamp(50px, 8.5vw, 72px)',
                  fontWeight: 500,
                  lineHeight: 1.08,
                  letterSpacing: '-0.03em',
                }}
              >
                {words.map((w) => (
                  <span key={w[1]} style={wStyle(w[1])}>
                    {w[0]}{' '}
                  </span>
                ))}
              </h2>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  marginBottom: '12px',
                  opacity: manFootAmt,
                  transform: `translateY(${(1 - manFootAmt) * 24}px)`,
                }}
              >
                <div style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontSize: isPhone ? '28px' : '36px', lineHeight: 1.08 }}>
                  Ideas are only the beginning.
                </div>
                <p style={{ margin: 0, maxWidth: '400px', fontFamily: MONO, fontSize: '11.5px', lineHeight: 1.65, color: pal.paperMuted }}>
                  The degree is the base layer: data structures, systems, and the habit of asking how things actually work.
                </p>
              </div>
              {compactFoot('CHAPTER TWO: WHAT I BELIEVE', '02 / 08 · LANGUAGE', pal.paperMuted)}
            </div>
          ) : (
            <>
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
            </>
          )}
        </SectionBand>

        {/* CHAPTER 03: THE LINE / JOURNEY */}
        <SectionBand
          screenTop={topJourney}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          isCompact={isCompact}
          backgroundStyle={{ background: pal.darkBg }}
          color={pal.darkInk}
        >
          {isCompact ? (
            <div style={compactShellStyle}>
              {compactHead('03', 'THE LINE', 'FOUR STOPS', pal.darkMuted)}
              <h2 style={{ margin: isPhone ? '10px 0 8px' : '14px 0 14px', fontSize: isPhone ? '25px' : '40px', fontWeight: 500, lineHeight: 1.06, letterSpacing: '-0.03em' }}>
                One line through the <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400 }}>journey.</span>
              </h2>
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  height: `${mobileJourney.trackH}px`,
                  flexShrink: 0,
                }}
              >
                <svg
                  width={mobileJourney.trackW}
                  height={mobileJourney.trackH}
                  viewBox={`0 0 ${mobileJourney.trackW} ${mobileJourney.trackH}`}
                  aria-hidden="true"
                  style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}
                >
                  <defs>
                    <mask id="mjmask" maskUnits="userSpaceOnUse" x="-40" y="0" width={mobileJourney.trackW + 80} height={mobileJourney.trackH}>
                      <path
                        d={mobileJourney.mJ2.d}
                        pathLength="1"
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="10"
                        style={{ strokeDasharray: '1 3', strokeDashoffset: 1 - jf2 }}
                      />
                    </mask>
                  </defs>
                  <path d={mobileJourney.mJ1.d} fill="none" stroke="rgba(237,231,217,0.14)" strokeWidth="3" strokeLinecap="round" />
                  <path d={mobileJourney.mJ2.d} fill="none" stroke="rgba(237,231,217,0.12)" strokeWidth="2.5" strokeDasharray="3 9" strokeLinecap="round" />
                  <path d={mobileJourney.mJ1.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3.5" strokeLinecap="round" style={threadStyle(jf1)} />
                  <path d={mobileJourney.mJ2.d} fill="none" stroke={pal.thread} strokeWidth="3" strokeDasharray="3 9" strokeLinecap="round" mask="url(#mjmask)" />
                  <path d={mobileJourney.mJ3.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3.5" strokeLinecap="round" style={threadStyle(jf3)} />
                  <circle cx={jhead[0]} cy={jhead[1]} r="14" fill={pal.thread} fillOpacity="0.22" style={{ opacity: jp > 0.002 && jp < 0.998 ? 1 : 0 }} />
                  <circle cx={jhead[0]} cy={jhead[1]} r="5" fill={pal.thread} style={{ opacity: jp > 0.002 && jp < 0.998 ? 1 : 0 }} />
                  <TravellerGlyph
                    x={jTravPose.x}
                    y={jTravPose.y}
                    facing={jTravFacing}
                    stride={jTravStride}
                    walkAmt={reducedMotion ? 0 : 1}
                    scale={1.18}
                    opacity={jTravOpacity}
                    color={pal.darkInk}
                  />
                  <PaperPlaneGlyph
                    x={jPlanePose.x}
                    y={jPlanePose.y - 11}
                    dx={jPlanePose.dx}
                    dy={jPlanePose.dy}
                    scale={1.6}
                    opacity={jPlaneOpacity}
                  />
                </svg>
                {stopData.map((s, i) => {
                  const node = mobileJourney.mNodes[i]
                  const isRight = node.side === 'right'
                  const cardMaxW = Math.min(isPhone ? 248 : 340, Math.round(mobileJourney.trackW * (isPhone ? 0.74 : 0.62)))
                  return (
                    <div key={s[0]}>
                      <div
                        style={{
                          position: 'absolute',
                          left: `${node.x - 7}px`,
                          top: `${node.y - 7}px`,
                          width: '14px',
                          height: '14px',
                          borderRadius: '50%',
                          boxSizing: 'border-box',
                          border: `2px ${i === 3 ? 'dashed ' : 'solid '}${pal.thread}`,
                          background: lit[i] && i < 3 ? pal.thread : pal.darkBg,
                          boxShadow: lit[i] ? '0 0 18px rgba(229,83,61,0.78)' : 'none',
                          transition: 'background .3s, box-shadow .3s',
                        }}
                      />
                      <div
                        style={{
                          position: 'absolute',
                          ...(isRight
                            ? { right: `${mobileJourney.trackW - node.x + 18}px`, textAlign: 'right' as const }
                            : { left: `${node.x + 18}px`, textAlign: 'left' as const }),
                          top: `${node.y - 6}px`,
                          width: `${cardMaxW}px`,
                          opacity: lit[i] ? 1 : 0.36,
                          transform: `translateY(${lit[i] ? 0 : 8}px)`,
                          transition: 'opacity .42s, transform .42s',
                        }}
                      >
                        <div style={{ fontFamily: MONO, fontSize: '9.5px', letterSpacing: '1.7px', color: pal.thread }}>{s[0]}</div>
                        <div style={{ fontFamily: "'Instrument Serif', serif", fontSize: isPhone ? (state.vh < 700 ? '19px' : '21px') : '30px', lineHeight: 1.06, margin: '1px 0' }}>{s[1]}</div>
                        <div style={{ fontFamily: MONO, fontSize: isPhone ? (state.vh < 700 ? '9.5px' : '10.5px') : '11.5px', lineHeight: 1.32, color: pal.darkMuted }}>{s[2]}</div>
                      </div>
                    </div>
                  )
                })}
              </div>
              {compactFoot('CHAPTER THREE: HOW I GOT HERE', '03 / 08 · THE LINE', pal.darkMuted)}
            </div>
          ) : (
            <>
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
                    <path d={paths.J2.d} pathLength="1" fill="none" stroke="#ffffff" strokeWidth="11" style={{ strokeDasharray: '1 3', strokeDashoffset: 1 - jf2 }} />
                  </mask>
                </defs>
                <path d={paths.J1.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="5" strokeLinecap="round" style={threadStyle(jf1)} />
                <path d={paths.J2.d} fill="none" stroke={pal.thread} strokeWidth="4" strokeDasharray="3 11" strokeLinecap="round" mask="url(#jmask)" />
                <path d={paths.J3.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="5" strokeLinecap="round" style={threadStyle(jf3)} />
                <circle cx={jhead[0]} cy={jhead[1]} r="19" fill={pal.thread} fillOpacity="0.22" style={{ opacity: jp > 0.002 && jp < 0.998 ? 1 : 0 }} />
                <circle cx={jhead[0]} cy={jhead[1]} r="6.5" fill={pal.thread} style={{ opacity: jp > 0.002 && jp < 0.998 ? 1 : 0 }} />
                <TravellerGlyph
                  x={jTravPose.x}
                  y={jTravPose.y}
                  facing={jTravFacing}
                  stride={jTravStride}
                  walkAmt={reducedMotion ? 0 : 1}
                  scale={1.44}
                  opacity={jTravOpacity}
                  color={pal.darkInk}
                />
                <PaperPlaneGlyph
                  x={jPlanePose.x}
                  y={jPlanePose.y - 16}
                  dx={jPlanePose.dx}
                  dy={jPlanePose.dy}
                  scale={1.9}
                  opacity={jPlaneOpacity}
                />
              </svg>
              {stopData.map((s, i) => (
                <div key={s[0]}>
                  <div
                    style={{
                      position: 'absolute',
                      left: `${s[3] - 9}px`,
                      top: `${s[4] - 9}px`,
                      width: '18px',
                      height: '18px',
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
            </>
          )}
        </SectionBand>

        {/* CHAPTER 04: SIX SCROLLS / WORK */}
        <SectionBand
          screenTop={topWork}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          isCompact={isCompact}
          backgroundStyle={{ background: pal.workBg }}
          color={pal.workInk}
        >
          {isCompact ? (
            <div style={compactShellStyle}>
              {compactHead('04', 'SIX SCROLLS', 'TAP OR SCROLL', pal.workMuted)}
              <h2 style={{ margin: '10px 0 10px', fontSize: isPhone ? '28px' : '40px', fontWeight: 500, letterSpacing: '-0.03em' }}>
                Unroll a <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400 }}>world.</span>
              </h2>
              <div style={{ position: 'relative', height: '10px', marginBottom: '12px', flexShrink: 0 }}>
                <div style={{ position: 'absolute', left: 0, right: 0, top: '2px', height: '6px', borderRadius: '4px', background: '#6b4a30' }} />
                <div style={{ position: 'absolute', left: 0, top: '3px', height: '4px', width: `${compactCordW}px`, background: pal.thread }} />
                <div style={{ position: 'absolute', left: `${Math.max(0, compactCordW - 6)}px`, top: '-1px', width: '12px', height: '12px', borderRadius: '50%', background: pal.thread, opacity: sp > 0.02 ? 1 : 0 }} />
              </div>
              <div style={{ display: 'flex', gap: '6px', marginBottom: '10px', flexShrink: 0 }}>
                {PROJ_ITEMS.map((p, i) => {
                  const activeTab = i === drumNo
                  return (
                    <button
                      key={p[0]}
                      type="button"
                      onClick={() => window.scrollTo({ top: HOLD + 4040 + (i / 5) * 1200, behavior: reducedMotion ? 'auto' : 'smooth' })}
                      style={{
                        flex: 1,
                        minHeight: '34px',
                        padding: 0,
                        border: activeTab ? `1px solid ${pal.thread}` : '1px solid rgba(16,28,53,0.18)',
                        background: activeTab ? pal.thread : pal.scrollFolded,
                        color: activeTab ? '#F7F5F1' : '#101C35',
                        fontFamily: MONO,
                        fontSize: '10px',
                        fontWeight: 600,
                        borderRadius: '4px',
                        cursor: 'pointer',
                      }}
                    >
                      {p[0]}
                    </button>
                  )
                })}
              </div>
              {(() => {
                const p = PROJ_ITEMS[drumNo]
                return (
                  <div
                    role="button"
                    data-project-card="true"
                    tabIndex={0}
                    onClick={() => openProjectById(p[6])}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        openProjectById(p[6])
                      }
                    }}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      padding: isPhone ? '14px' : '20px',
                      background: pal.scrollOpen,
                      color: '#101C35',
                      border: pal.scrollBorder,
                      borderRadius: '4px 4px 16px 16px',
                      boxShadow: isLight ? '0 12px 32px rgba(16,28,53,0.08)' : 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: MONO, fontSize: '10px', letterSpacing: '1.6px' }}>
                      <span style={{ color: pal.thread }}>{p[0]} / {p[2]}</span>
                      <span style={{ color: '#6f6b60' }}>{p[3]}</span>
                    </div>
                    <div style={{ margin: '6px 0 4px', fontSize: isPhone ? '24px' : '34px', fontWeight: 500, letterSpacing: '-0.02em', lineHeight: 1.05 }}>{p[1]}</div>
                    <p style={{ margin: '0 0 10px', fontFamily: MONO, fontSize: '11px', lineHeight: 1.45, color: '#4b5260' }}>{p[4]}</p>
                    <div style={{ flex: 1, minHeight: '90px', overflow: 'hidden', background: '#0B0C10', padding: '6px', boxSizing: 'border-box', borderRadius: '4px', border: '1px solid rgba(16,28,53,0.12)' }}>
                      <img src={`/previews/${p[5]}`} alt={`${p[1]} preview`} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                    </div>
                    <div style={{ marginTop: '10px', fontFamily: MONO, fontSize: '10.5px', fontWeight: 600, letterSpacing: '1.8px', color: pal.thread }}>
                      UNROLLS: OPEN THE CASE →
                    </div>
                  </div>
                )
              })()}
              {compactFoot(drumCount, '04 / 08 · WORK', pal.workMuted)}
            </div>
          ) : (
            <>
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
            </>
          )}
        </SectionBand>

        {/* CHAPTER 05: CLIENT WORK */}
        <SectionBand
          screenTop={topClients}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          isCompact={isCompact}
          backgroundStyle={{ background: pal.darkBg }}
          color={pal.darkInk}
        >
          {isCompact ? (
            <div style={compactShellStyle}>
              {compactHead('05', 'CLIENT WORK', 'FOUR SITES', pal.darkMuted)}
              <div style={{ margin: '12px 0 14px', flexShrink: 0 }}>
                <h2 style={{ margin: '0 0 6px', fontSize: isPhone ? '28px' : '42px', fontWeight: 500, lineHeight: 1.06, letterSpacing: '-0.03em' }}>
                  Real clients, <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400 }}>real</span> deadlines.
                </h2>
                <p style={{ margin: 0, fontFamily: MONO, fontSize: '11px', lineHeight: 1.55, color: pal.darkMuted, maxWidth: '460px' }}>
                  Web experiences for food brands, clinics and businesses.
                </p>
              </div>
              <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: isPhone ? '12px' : '20px', alignContent: 'center' }}>
                {CLIENT_ITEMS.map((c) => (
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
                    style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column' }}
                  >
                    <div style={{ width: '100%', aspectRatio: '16 / 10', overflow: 'hidden', background: '#0E0F13', borderRadius: '3px', border: '1px solid rgba(237,231,217,0.08)' }}>
                      <img src={`/previews/${c[4]}`} alt={`${c[0]} preview`} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '8px' }}>
                      <span style={{ fontSize: isPhone ? '16px' : '20px', fontWeight: 500 }}>{c[0]}</span>
                      <span style={{ fontFamily: MONO, fontSize: '10px', color: pal.thread }}>{c[1]}</span>
                    </div>
                    <div style={{ marginTop: '2px', fontFamily: MONO, fontSize: '10px', color: pal.darkMuted }}>{c[2]}</div>
                  </div>
                ))}
              </div>
              {compactFoot('CHAPTER FIVE: WHO IT WAS FOR', '05 / 08 · CLIENTS', pal.darkMuted)}
            </div>
          ) : (
            <>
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
            </>
          )}
        </SectionBand>

        {/* CHAPTER 06: THE FIELD / RESEARCH */}
        <SectionBand
          screenTop={topField}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          isCompact={isCompact}
          backgroundStyle={fieldBgStyle}
          color={pal.paperInk}
        >
          {isCompact ? (
            <div style={compactShellStyle}>
              <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', opacity: 0.2 }}>
                {FIELD.map((f, i) => {
                  const dir = i % 2 ? -1 : 1
                  const shift = dir * ((y - 6720) * 0.25) + Math.sin(t / 5000 + i) * 35
                  return (
                    <div
                      key={f.title}
                      style={{
                        position: 'absolute',
                        left: '50%',
                        top: `${96 + i * 130}px`,
                        whiteSpace: 'nowrap',
                        fontFamily: "'Instrument Serif', serif",
                        fontSize: isPhone ? '58px' : '84px',
                        lineHeight: 1.05,
                        transform: `translateX(-50%) translateX(${shift.toFixed(1)}px)`,
                        color: pal.paperFaded,
                      }}
                    >
                      {(f.w.join('  ::  ') + '  ::  ').repeat(2)}
                    </div>
                  )
                })}
              </div>
              {compactHead('06', 'THE FIELD', 'TAP TOPIC', pal.paperMuted)}
              <div style={{ position: 'relative', zIndex: 2, margin: 'auto 0', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {FIELD.map((f, i) => {
                    const active = i === compactFieldIdx
                    return (
                      <button
                        key={f.title}
                        type="button"
                        onClick={() => setState((s) => ({ ...s, fh: i }))}
                        style={{
                          minHeight: '36px',
                          padding: '6px 12px',
                          border: `1px solid ${active ? pal.thread : pal.paperLine}`,
                          background: active ? pal.thread : 'rgba(255,255,255,0.65)',
                          color: active ? '#F7F5F1' : pal.paperInk,
                          fontFamily: MONO,
                          fontSize: '10.5px',
                          fontWeight: 600,
                          letterSpacing: '1px',
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                        }}
                      >
                        {f.title}
                      </button>
                    )
                  })}
                </div>
                {(() => {
                  const activeF = FIELD[compactFieldIdx]
                  return (
                    <div
                      style={{
                        padding: isPhone ? '18px' : '24px',
                        background: pal.tipBg,
                        color: pal.paperInk,
                        fontFamily: MONO,
                        fontSize: '11.5px',
                        lineHeight: 1.55,
                        textTransform: 'uppercase',
                        border: `1px solid ${pal.paperLine}`,
                      }}
                    >
                      <div style={{ paddingBottom: '10px', marginBottom: '12px', borderBottom: `1px dotted ${pal.paperLine}`, fontWeight: 600 }}>
                        ::{activeF.title.toUpperCase()}::
                      </div>
                      {activeF.pts.map((q, n) => (
                        <div key={n} style={{ display: 'flex', gap: '12px', marginBottom: n < 2 ? '10px' : 0 }}>
                          <span style={{ fontWeight: 600, color: pal.thread }}>[{n + 1}]</span>
                          <span>{q}</span>
                        </div>
                      ))}
                    </div>
                  )
                })()}
              </div>
              {compactFoot('CHAPTER SIX: WHERE I FOCUS', '06 / 08 · FIELD', pal.paperMuted)}
            </div>
          ) : (
            <>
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
            </>
          )}
        </SectionBand>

        {/* CHAPTER 07: THE TRAIL / SIGNALS */}
        <SectionBand
          screenTop={topTrail}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          isCompact={isCompact}
          backgroundStyle={{ background: pal.darkBg }}
          color={pal.darkInk}
        >
          {isCompact ? (
            <div style={compactShellStyle}>
              {compactHead('07', 'THE TRAIL', 'SIGNALS', pal.darkMuted)}
              <h2 style={{ margin: isPhone ? '12px 0 18px' : '14px 0 22px', fontSize: isPhone ? '34px' : '50px', fontWeight: 500, lineHeight: 1.04, letterSpacing: '-0.03em' }}>
                Proof lives
                <br />
                in the <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400 }}>trail.</span>
              </h2>
              <svg
                width={mobileJourney.trackW}
                height="28"
                viewBox={`0 0 ${mobileJourney.trackW} 28`}
                aria-hidden="true"
                style={{ display: 'block', overflow: 'visible', marginBottom: isPhone ? '16px' : '22px', flexShrink: 0 }}
              >
                <line x1="6" y1="20" x2={mobileJourney.trackW - 6} y2="20" stroke="rgba(237,231,217,0.22)" strokeWidth="1.5" />
                <line
                  x1="6"
                  y1="20"
                  x2={6 + (mobileJourney.trackW - 12) * tp}
                  y2="20"
                  stroke={pal.thread}
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                {pipeLabels.map((label, i) => {
                  const cx = 6 + (mobileJourney.trackW - 12) * (i / 3)
                  const on = tp >= i / 3 - 0.01
                  return (
                    <circle
                      key={label}
                      cx={cx}
                      cy="20"
                      r="5.5"
                      fill={on ? pal.thread : pal.darkBg}
                      stroke={pal.thread}
                      strokeWidth="2"
                    />
                  )
                })}
                <TravellerGlyph
                  x={6 + (mobileJourney.trackW - 12) * clamp(tp)}
                  y={20}
                  facing={1}
                  stride={reducedMotion ? 0.35 : tp * 32}
                  walkAmt={reducedMotion || tp >= 0.995 ? 0 : 1}
                  scale={1.18}
                  opacity={ramp(tp, 0.01, 0.12)}
                  color={pal.darkInk}
                />
              </svg>
              <div style={{ display: 'flex', flexDirection: 'column', gap: isPhone ? '10px' : '14px', margin: '4px 0 auto' }}>
                {pipeLabels.map((label, i) => {
                  const on = tp >= i / 3 - 0.01
                  const alignRight = i % 2 === 1
                  return (
                    <div
                      key={label}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: alignRight ? 'flex-end' : 'flex-start',
                        textAlign: alignRight ? 'right' : 'left',
                        paddingBottom: isPhone ? '8px' : '10px',
                        borderBottom: i < 3 ? '1px solid rgba(237,231,217,0.1)' : 'none',
                        opacity: on ? 1 : 0.45,
                        transition: 'opacity .3s',
                      }}
                    >
                      <div style={{ fontFamily: MONO, fontSize: '9.5px', letterSpacing: '1.8px', color: pal.thread }}>
                        0{i + 1} / STAGE
                      </div>
                      <div style={{ fontFamily: MONO, fontSize: isPhone ? '11.5px' : '13px', fontWeight: 500, letterSpacing: '1.2px', color: pal.darkInk, marginTop: '2px' }}>
                        {label}
                      </div>
                    </div>
                  )
                })}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: isPhone ? '10px' : '14px', borderTop: '1px solid rgba(237,231,217,0.14)', marginTop: '10px' }}>
                <div style={{ fontFamily: MONO, fontSize: '10px', letterSpacing: '2.5px', color: pal.thread }}>HOW I WORK</div>
                <div style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontSize: isPhone ? '21px' : '26px', lineHeight: 1.12 }}>
                  Make information easy to understand and interact with.
                </div>
                <p style={{ margin: 0, fontFamily: MONO, fontSize: isPhone ? '10.5px' : '11px', lineHeight: 1.5, color: pal.darkMuted }}>
                  The habit of asking how things actually work, and showing the evidence instead of claiming it.
                </p>
              </div>
              {compactFoot('CHAPTER SEVEN: HOW I PROVE IT', '07 / 08 · SIGNALS', pal.darkMuted)}
            </div>
          ) : (
            <>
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
              <div style={{ position: 'absolute', left: `${107 + extraX}px`, width: '1066px', top: '360px', height: '72px' }}>
                <svg width="1066" height="32" viewBox="0 0 1066 32" aria-hidden="true" style={{ position: 'absolute', left: 0, top: '-14px', overflow: 'visible' }}>
                  <line x1="6" y1="20" x2="1060" y2="20" stroke="rgba(237,231,217,0.22)" strokeWidth="1.5" />
                  <line x1="6" y1="20" x2={6 + 1054 * tp} y2="20" stroke={pal.thread} strokeWidth="2.5" strokeLinecap="round" />
                  {pipeLabels.map((label, i) => {
                    const cx = 6 + i * (1054 / 3)
                    const on = tp >= i / 3 - 0.01
                    return <circle key={label} cx={cx} cy="20" r="6" fill={on ? pal.thread : pal.darkBg} stroke={pal.thread} strokeWidth="2" />
                  })}
                  <TravellerGlyph
                    x={6 + 1054 * clamp(tp)}
                    y={20}
                    facing={1}
                    stride={reducedMotion ? 0.35 : tp * 38}
                    walkAmt={reducedMotion || tp >= 0.995 ? 0 : 1}
                    scale={1.44}
                    opacity={ramp(tp, 0.01, 0.12)}
                    color={pal.darkInk}
                  />
                </svg>
                {pipeLabels.map((label, i) => {
                  const x = i * (1054 / 3)
                  const on = tp >= i / 3 - 0.01
                  return (
                    <div
                      key={label}
                      style={{
                        position: 'absolute',
                        left: `${Math.min(x, 1054 - 165)}px`,
                        top: '26px',
                        width: '185px',
                        fontFamily: MONO,
                        fontSize: '10.5px',
                        letterSpacing: '1.5px',
                        color: on ? pal.darkInk : pal.darkDim,
                        transition: 'color .3s',
                      }}
                    >
                      <div style={{ fontSize: '9px', letterSpacing: '2px', color: pal.thread, marginBottom: '4px' }}>0{i + 1}</div>
                      {label}
                    </div>
                  )
                })}
              </div>
              <div
                style={{
                  position: 'absolute',
                  left: `${107 + extraX}px`,
                  width: '1066px',
                  top: '496px',
                  paddingTop: '24px',
                  borderTop: '1px solid rgba(237,231,217,0.14)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-end',
                  gap: '64px',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '580px' }}>
                  <div style={{ fontFamily: MONO, fontSize: '10px', letterSpacing: '3px', color: pal.thread }}>HOW I WORK</div>
                  <div style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontSize: '34px', lineHeight: 1.12 }}>
                    Make information easy to understand and interact with.
                  </div>
                </div>
                <p style={{ margin: 0, maxWidth: '340px', fontFamily: MONO, fontSize: '11px', lineHeight: 1.75, color: pal.darkMuted }}>
                  The habit of asking how things actually work, and showing the evidence instead of claiming it.
                </p>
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
            </>
          )}
        </SectionBand>

        {/* CHAPTER 08: THE RETURN / CONTACT */}
        <SectionBand
          screenTop={topReturn}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          isCompact={isCompact}
          backgroundStyle={{ background: pal.returnBg }}
          color={pal.returnInk}
        >
          {isCompact ? (
            <div style={compactShellStyle}>
              <div style={{ fontFamily: MONO, fontSize: '10.5px', letterSpacing: '2.5px', color: pal.returnSub }}>08 &nbsp; THE RETURN</div>
              <h2 style={{ margin: 'auto 0 18px', fontSize: isPhone ? 'clamp(42px, 13vw, 56px)' : '72px', fontWeight: 500, lineHeight: 0.98, letterSpacing: '-0.04em' }}>
                Let&apos;s build
                <br />
                <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400, fontSize: isPhone ? 'clamp(48px, 15vw, 66px)' : '84px' }}>
                  something.
                </span>
              </h2>
              <svg width={mobilePaths.mUnderW} height="34" viewBox={`0 0 ${mobilePaths.mUnderW} 34`} aria-hidden="true" style={{ marginBottom: '16px', flexShrink: 0, overflow: 'visible' }}>
                <path
                  d={mobilePaths.mUnderlinePath.d}
                  pathLength="1"
                  fill="none"
                  stroke={pal.returnBrush}
                  strokeWidth="6"
                  strokeLinecap="round"
                  style={threadStyle(u7)}
                />
                {(() => {
                  const planeOp = ramp(y, 7920, 8040)
                  if (planeOp <= 0.01) return null
                  const uFlight = out(ramp(y, 7900, 8165))
                  const pose = samplePathPose(mobilePaths.mUnderlinePath, lerp(0.06, 1.0, uFlight))
                  const settle = inOut(ramp(uFlight, 0.78, 1.0))
                  const px = pose.x - 24 * settle
                  const py = pose.y - 10
                  const pdx = lerp(pose.dx, -1, settle)
                  const pdy = lerp(pose.dy, 0, settle)
                  return (
                    <PaperPlaneGlyph
                      x={px}
                      y={py}
                      dx={pdx}
                      dy={pdy}
                      scale={1.6}
                      opacity={planeOp}
                      bodyColor="#F7F5F1"
                      foldColor="#C5BA9F"
                      wingColor="#EDE7D9"
                    />
                  )
                })()}
              </svg>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '16px 24px', marginBottom: 'auto' }}>
                <a
                  href={`mailto:${siteConfig.email}`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minHeight: '48px', padding: '0 20px', background: pal.returnBtnBg, color: pal.returnBtnInk, fontFamily: MONO, fontSize: '11.5px', letterSpacing: '0.8px', textDecoration: 'none' }}
                >
                  {siteConfig.email} ↗
                </a>
                <div style={{ display: 'flex', gap: '20px' }}>
                  <a href={siteConfig.linkedin} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', minHeight: '44px', fontFamily: MONO, fontSize: '11px', letterSpacing: '2px', borderBottom: `1px solid ${pal.returnInk}`, color: pal.returnInk, textDecoration: 'none' }}>
                    LINKEDIN
                  </a>
                  <a href={siteConfig.github} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', minHeight: '44px', fontFamily: MONO, fontSize: '11px', letterSpacing: '2px', borderBottom: `1px solid ${pal.returnInk}`, color: pal.returnInk, textDecoration: 'none' }}>
                    GITHUB
                  </a>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: MONO, fontWeight: 500, fontSize: '10.5px', letterSpacing: '1.8px', color: pal.returnInk }}>
                <button type="button" onClick={go(0)} style={{ minHeight: '44px', padding: 0, background: 'none', border: 0, color: 'inherit', font: 'inherit', letterSpacing: 'inherit', cursor: 'pointer' }}>
                  BACK TO THE START ↑
                </button>
                <span>08 / 08 RETURN</span>
              </div>
            </div>
          ) : (
            <>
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
                {(() => {
                  const planeOp = ramp(y, 7920, 8040)
                  if (planeOp <= 0.01) return null
                  const uFlight = out(ramp(y, 7900, 8165))
                  const pose = samplePathPose(paths.underlinePath, lerp(0.32, 1.0, uFlight))
                  const settle = inOut(ramp(uFlight, 0.78, 1.0))
                  const px = pose.x - 32 * settle
                  const py = pose.y - 16
                  const pdx = lerp(pose.dx, -1, settle)
                  const pdy = lerp(pose.dy, 0, settle)
                  return (
                    <PaperPlaneGlyph
                      x={px}
                      y={py}
                      dx={pdx}
                      dy={pdy}
                      scale={1.9}
                      opacity={planeOp}
                      bodyColor="#F7F5F1"
                      foldColor="#C5BA9F"
                      wingColor="#EDE7D9"
                    />
                  )
                })()}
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
            </>
          )}
        </SectionBand>

        {/* FOOTER */}
        <SectionBand
          screenTop={topFooter}
          height={600}
          designW={designW}
          scale={scale}
          offsetY={offsetY}
          vh={vh}
          isCompact={isCompact}
          backgroundStyle={{ background: pal.footerBg }}
          color={pal.darkInk}
        >
          {isCompact ? (
            <div style={{ position: 'relative', width: '100%', height: '100%', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
              <div style={{ position: 'relative', height: '36px', overflow: 'hidden', borderBottom: '1px solid rgba(237,231,217,0.14)', flexShrink: 0 }}>
                <div
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: 0,
                    lineHeight: '36px',
                    whiteSpace: 'nowrap',
                    fontFamily: MONO,
                    fontSize: '10px',
                    letterSpacing: '2.4px',
                    color: pal.darkMuted,
                    transform: `translateX(-50%) translateX(${(-(y - 8160) * 0.5 + Math.sin(t / 4000) * 30).toFixed(1)}px)`,
                  }}
                >
                  {marqueeText}
                </div>
              </div>
              <div style={{ padding: isPhone ? '16px 18px 8px' : '24px 36px 12px', display: 'flex', flexDirection: 'column', gap: isPhone ? '12px' : '16px', flexShrink: 0, zIndex: 2 }}>
                <h2 style={{ margin: 0, fontFamily: "'Instrument Serif', serif", fontStyle: 'italic', fontWeight: 400, fontSize: isPhone ? '32px' : '44px', lineHeight: 0.98 }}>
                  Thanks for following the thread.
                </h2>
                <a href={`mailto:${siteConfig.email}`} style={{ alignSelf: 'flex-start', paddingBottom: '4px', borderBottom: `1px solid ${pal.footerSunGlow}`, fontFamily: MONO, fontSize: isPhone ? '12.5px' : '15px', color: pal.darkInk, textDecoration: 'none' }}>
                  {siteConfig.email} ↗
                </a>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', paddingTop: '8px', borderTop: '1px solid rgba(237,231,217,0.16)', fontFamily: MONO, fontSize: '11.5px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <div style={{ fontSize: '9.5px', letterSpacing: '2px', color: pal.footerSunGlow }}>ELSEWHERE</div>
                    <a href={siteConfig.github} target="_blank" rel="noreferrer" style={{ color: pal.darkInk, textDecoration: 'none' }}>GitHub ↗</a>
                    <a href={siteConfig.linkedin} target="_blank" rel="noreferrer" style={{ color: pal.darkInk, textDecoration: 'none' }}>LinkedIn ↗</a>
                  </div>
                  <div style={{ fontSize: '11px', lineHeight: 1.45 }}>
                    <div style={{ fontSize: '9.5px', letterSpacing: '2px', color: pal.footerSunGlow, marginBottom: '5px' }}>STATUS</div>
                    <div>Open to AI engineering roles &amp; internships</div>
                    <div style={{ marginTop: '4px', color: pal.darkMuted }}>{istClock} IST</div>
                  </div>
                </div>
              </div>
              <div style={{ position: 'relative', flex: 1, minHeight: isPhone ? '100px' : '150px', overflow: 'hidden' }} aria-hidden="true">
                {(() => {
                  const mw = Math.max(360, state.vw)
                  return (
                    <svg width="100%" height="100%" viewBox={`0 175 ${mw} 165`} preserveAspectRatio="xMidYMax meet" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', height: '100%' }}>
                      <defs>
                        <linearGradient id="ftxtMob" gradientUnits="userSpaceOnUse" x1="0" y1="190" x2="0" y2="338">
                          <stop offset="0" stopColor={pal.darkInk} stopOpacity="0" />
                          <stop offset="0.32" stopColor={pal.darkInk} stopOpacity="0.16" />
                          <stop offset="0.88" stopColor={pal.darkInk} stopOpacity="0.48" />
                          <stop offset="1" stopColor={pal.darkInk} stopOpacity="0.48" />
                        </linearGradient>
                        <radialGradient id="fsunMob" cx="50%" cy="50%" r="50%">
                          <stop offset="0" stopColor={pal.footerSunGlow} stopOpacity="0.95" />
                          <stop offset="0.45" stopColor={pal.footerSunGlow} stopOpacity="0.35" />
                          <stop offset="1" stopColor={pal.footerSunGlow} stopOpacity="0" />
                        </radialGradient>
                        <linearGradient id="fmtMob" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0" stopColor={pal.footerMtTop} />
                          <stop offset="1" stopColor={pal.footerBg} />
                        </linearGradient>
                      </defs>
                      <g style={{ transform: `translateY(${(1 - ft) * 42}px)`, opacity: 0.35 + 0.65 * ft }}>
                        <text x={mw * 0.05} y="344" textLength={mw * 0.64} lengthAdjust="spacingAndGlyphs" fontFamily="'Space Grotesk', sans-serif" fontWeight="700" fontSize="165" fill="url(#ftxtMob)">
                          AKIF
                        </text>
                      </g>
                      <circle cx={mw * 0.84} cy="288" r="52" fill="url(#fsunMob)" />
                      <circle cx={mw * 0.84} cy="288" r="28" fill={pal.footerSun} />
                      <path d={`M0 322 L${mw * 0.08} 308 ${mw * 0.17} 296 ${mw * 0.27} 316 ${mw * 0.39} 322 ${mw * 0.52} 308 ${mw * 0.65} 328 ${mw * 0.77} 314 ${mw * 0.86} 290 ${mw} 318 L${mw} 340 L0 340 Z`} fill="url(#fmtMob)" />
                      <path d={`M0 322 L${mw * 0.08} 308 ${mw * 0.17} 296 ${mw * 0.27} 316 ${mw * 0.39} 322 ${mw * 0.52} 308 ${mw * 0.65} 328 ${mw * 0.77} 314 ${mw * 0.86} 290 ${mw} 318`} fill="none" stroke={pal.footerMtRidge} strokeOpacity="0.5" strokeWidth="1" />
                      <path d={`M0 333 L${mw * 0.2} 329 ${mw * 0.44} 336 ${mw * 0.7} 328 ${mw * 0.84} 318 ${mw} 331 L${mw} 340 L0 340 Z`} fill={pal.footerMtFront} />
                    </svg>
                  )
                })()}
              </div>
              <div style={{ padding: `10px ${cPadX}px calc(14px + env(safe-area-inset-bottom, 0px))`, borderTop: '1px solid rgba(237,231,217,0.18)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: MONO, fontSize: '9.5px', letterSpacing: '1.2px', color: '#a7a49d', flexShrink: 0, zIndex: 2, background: pal.footerBg }}>
                <span>v2.0.0 · DEC 2026</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: pal.footerSunGlow }} />
                  AVAILABLE
                </span>
              </div>
            </div>
          ) : (
            <>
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
            </>
          )}
        </SectionBand>

        {/* CONTINUOUS RED THREAD OVERLAY (desktop side-by-side & mobile thread story) */}
        {isCompact ? (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              overflow: 'hidden',
              pointerEvents: 'none',
              zIndex: 14,
            }}
          >
            {(() => {
              const totalH = Math.max(1, Math.round((9480 / 720) * vh))
              return (
                <svg
                  width={state.vw}
                  height={totalH}
                  viewBox={`0 0 ${state.vw} ${totalH}`}
                  style={{ position: 'absolute', left: 0, top: `${-((y / 720) * vh)}px`, overflow: 'visible' }}
                >
                  <path d={mobilePaths.MP1.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3.5" strokeLinecap="round" style={threadStyle(f1)} />
                  <path d={mobilePaths.MP2.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3.5" strokeLinecap="round" style={threadStyle(f2)} />
                  <path d={mobilePaths.MP5.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3.5" strokeLinecap="round" style={threadStyle(f5)} />
                  <path d={mobilePaths.MP6.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="3.5" strokeLinecap="round" style={threadStyle(f6)} />
                  <circle cx={hd[0]} cy={hd[1]} r={12 + Math.min(8, Math.abs(v) * 0.16)} fill={pal.thread} fillOpacity="0.24" style={{ opacity: act ? 1 : 0 }} />
                  <circle cx={hd[0]} cy={hd[1]} r="4.8" fill={pal.thread} style={{ opacity: act ? 1 : 0 }} />
                  <PaperPlaneGlyph x={manPlanePose.x} y={manPlanePose.y} dx={manPlanePose.dx} dy={manPlanePose.dy} scale={1.6} opacity={manPlaneOpacity} />
                </svg>
              )
            })()}
          </div>
        ) : (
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
              <path d={paths.P1.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="5" strokeLinecap="round" style={threadStyle(f1)} />
              <path d={paths.P2.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="5" strokeLinecap="round" style={threadStyle(f2)} />
              <path d={paths.P5.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="5" strokeLinecap="round" style={threadStyle(f5)} />
              <path d={paths.P6.d} pathLength="1" fill="none" stroke={pal.thread} strokeWidth="5" strokeLinecap="round" style={threadStyle(f6)} />
              <circle cx={hd[0]} cy={hd[1]} r={headR} fill={pal.thread} fillOpacity="0.22" style={{ opacity: act ? 1 : 0 }} />
              <circle cx={hd[0]} cy={hd[1]} r="6.5" fill={pal.thread} style={{ opacity: act ? 1 : 0 }} />
              <PaperPlaneGlyph x={manPlanePose.x} y={manPlanePose.y} dx={manPlanePose.dx} dy={manPlanePose.dy} scale={1.9} opacity={manPlaneOpacity} />
            </svg>
          </div>
        )}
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
            height: `${isShortLandscape ? 42 : isCompact ? 54 : 56 * Math.max(0.84, scale)}px`,
            padding: `0 ${isCompact ? cPadX : Math.max(24, 54 * scale)}px`,
            boxSizing: 'border-box',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontFamily: MONO,
            fontSize: `${isCompact ? 10.5 : Math.max(9.5, 11 * scale)}px`,
            letterSpacing: `${isCompact ? 1.4 : 2.4 * scale}px`,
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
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
                fontSize: `${isCompact ? 16 : Math.max(14, 17 * scale)}px`,
                fontWeight: 700,
                letterSpacing: 0,
                cursor: 'pointer',
              }}
            >
              AKIF
              <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: isLight ? pal.accent : pal.thread }} />
            </button>
            {!isPhone && <span style={{ width: '1px', height: '22px', background: 'currentColor', opacity: 0.25 }} />}
          </div>

          {!isPhone && (
            <div style={{ display: 'flex', alignItems: 'center', gap: `${isCompact ? 16 : 26 * scale}px` }}>
              {(
                [
                  ['JOURNEY', 2000],
                  ['WORK', 4000],
                  ['CLIENT', 6000],
                  ['ABOUT', 720],
                  ...(isCompact ? [] : [['RESEARCH', 6720]] as const),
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
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: `${isCompact ? 10 : 14 * scale}px`, letterSpacing: `${isCompact ? 1 : 2 * scale}px` }}>
            {!isCompact && (
              <>
                <a href={siteConfig.github} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>
                  <span style={{ opacity: 0.6 }}>[</span> GITHUB <span style={{ opacity: 0.6 }}>]</span>
                </a>
                <a href={siteConfig.linkedin} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>
                  <span style={{ opacity: 0.6 }}>[</span> LINKEDIN <span style={{ opacity: 0.6 }}>]</span>
                </a>
                <a href={`mailto:${siteConfig.email}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                  <span style={{ opacity: 0.6 }}>[</span> EMAIL <span style={{ opacity: 0.6 }}>]</span>
                </a>
              </>
            )}
            {isPhone && (
              <button
                type="button"
                onClick={go(4000)}
                style={{ minHeight: '34px', padding: '0 6px', background: 'none', border: 0, color: 'inherit', font: 'inherit', letterSpacing: 'inherit', cursor: 'pointer' }}
              >
                WORK
              </button>
            )}
            <button
              type="button"
              className="command-trigger"
              onClick={onOpenCommand}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                minHeight: '34px',
                padding: isPhone ? '0 11px' : '0 16px',
                background: 'none',
                border: '1px solid currentColor',
                borderRadius: '17px',
                color: 'inherit',
                font: 'inherit',
                fontWeight: 600,
                letterSpacing: '0.5px',
                cursor: 'pointer',
                opacity: 0.9,
              }}
            >
              {isPhone ? '⌘ Menu' : '⌘ Command K'}
            </button>
            <button
              type="button"
              aria-label={`Switch to ${isLight ? 'dark' : 'light'} mode`}
              onClick={handleThemeToggle}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '34px',
                height: '34px',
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
              top: '14px',
              right: isCompact ? `${cPadX}px` : '20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '36px',
              height: '36px',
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
            left: `${isCompact ? cPadX : Math.max(24, 58 * scale)}px`,
            right: `${isCompact ? cPadX : Math.max(24, 58 * scale)}px`,
            top: `${isCompact ? 60 : isShortLandscape ? 46 : 64 * Math.max(0.84, scale)}px`,
            display: state.vh < 430 ? 'none' : 'flex',
            justifyContent: 'space-between',
            fontFamily: MONO,
            fontSize: `${isCompact ? 9.5 : Math.max(8.5, 9.5 * scale)}px`,
            letterSpacing: '2px',
            color: pal.heroInk,
            opacity: 0.65 * (1 - ramp(y, 150, 450)) * railIn * navVis,
          }}
        >
          <span>X-BR34D V.2026</span>
          <span>[ {stateLabel} ]</span>
        </div>

        {/* Left chapter tick rail (hidden on phones so copy never overlaps) */}
        {!isPhone && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              zIndex: 6,
              left: `${isCompact ? 10 : Math.max(18, 58 * scale)}px`,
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
        )}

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
              left: `${cxRef.current * scale - (hover !== null ? 32 : 8)}px`,
              top: `${offsetY + cyRef.current * scale - (hover !== null ? 32 : 8)}px`,
              width: `${hover !== null ? 64 : 16}px`,
              height: `${hover !== null ? 64 : 16}px`,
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
            {hover !== null ? 'VIEW' : ''}
          </div>
        )}
      </div>
    </div>
  )
}
