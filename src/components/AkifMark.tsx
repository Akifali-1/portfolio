import { AKIF_MARK_PATHS } from './AkifMarkData'
import { AkifColorReveal } from './AkifColorReveal'

const REVEAL_STROKES = AKIF_MARK_PATHS.map((body, i) => ({ id: String(i), body }))

type AkifMarkProps = {
  uid?: string
  progress?: number
  seal?: number
  wash?: number
  brush?: boolean
  theme?: 'dark' | 'light'
}

const SPINES: readonly number[][] = [
  [196.0, 74.0, 156.0, 156.0, 106.0, 258.0, 32.0, 386.0],
  [260.0, 100.0, 246.0, 186.0, 230.0, 230.0, 388.0, 350.0],
  [392.0, 110.0, 374.0, 186.0, 354.0, 256.0, 360.0, 330.0],
  [416.0, 85.0, 474.0, 76.0, 500.0, 180.0, 554.0, 234.0],
]
const WEIGHTS = [0.28, 0.28, 0.16, 0.28]
const MASKW = [340, 340, 220, 430]

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const out = (x: number) => 1 - Math.pow(1 - x, 3)

const bez = (c: readonly number[], t: number): [number, number] => {
  const u = 1 - t
  return [
    u * u * u * c[0] + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t * t * t * c[6],
    u * u * u * c[1] + 3 * u * u * t * c[3] + 3 * u * t * t * c[5] + t * t * t * c[7],
  ]
}

const TABLES = SPINES.map((c) => {
  const pts: [number, number][] = [bez(c, 0)]
  const cum = [0]
  for (let k = 1; k <= 48; k++) {
    const p = bez(c, k / 48)
    const q = pts[k - 1]
    pts.push(p)
    cum.push(cum[k - 1] + Math.hypot(p[0] - q[0], p[1] - q[1]))
  }
  return { pts, cum }
})

const at = (i: number, f: number): [number, number] => {
  const T = TABLES[i]
  const L = T.cum[48] * clamp(f)
  let k = 1
  while (k < 48 && T.cum[k] < L) k++
  const a = T.cum[k - 1]
  const b = T.cum[k]
  const u = b > a ? (L - a) / (b - a) : 0
  return [
    T.pts[k - 1][0] + (T.pts[k][0] - T.pts[k - 1][0]) * u,
    T.pts[k - 1][1] + (T.pts[k][1] - T.pts[k - 1][1]) * u,
  ]
}

const dots = (list: number[][]) =>
  list
    .map(
      (d) =>
        `M ${(d[0] - d[2]).toFixed(1)} ${d[1].toFixed(1)} a ${d[2].toFixed(1)} ${d[2].toFixed(1)} 0 1 0 ${(d[2] * 2).toFixed(1)} 0 a ${d[2].toFixed(1)} ${d[2].toFixed(1)} 0 1 0 ${(-d[2] * 2).toFixed(1)} 0`,
    )
    .join(' ')

const FOAM_D = dots(
  (() => {
    let seed = 19
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    return Array.from({ length: 42 }, (_, i) => {
      const t = i / 41
      return [488 + t * 66 + (rand() - 0.5) * 8, 208 + t * 26 + (rand() - 0.5) * 14, 0.7 + rand() * 2.1]
    })
  })(),
)

const SPATTER_D = dots(
  (() => {
    let s = 11
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647
    return Array.from({ length: 36 }, () => {
      const a = r() * Math.PI * 2
      const d = 145 + r() * 140
      return [265 + Math.cos(a) * d * 1.32, 212 + Math.sin(a) * d * 0.78, 1.1 + r() * 3.4]
    })
  })(),
)

export function AkifMark({
  uid = 't',
  progress = 1,
  seal = 1,
  wash = 0,
  brush = true,
  theme = 'dark',
}: AkifMarkProps) {
  const dark = theme === 'dark'
  const p = clamp(progress)
  const sealVal = clamp(seal)
  const gap = (1 - WEIGHTS.reduce((a, b) => a + b, 0)) / 3
  const starts: number[] = []
  let acc = 0
  WEIGHTS.forEach((w) => {
    starts.push(acc)
    acc += w + gap
  })
  const local = (i: number) => clamp((p - starts[i]) / WEIGHTS[i])
  const ink = dark ? '#EDE7D9' : '#2A416C'

  let tip: [number, number] = [196, 74]
  let lift = 0
  let tilt = 0
  if (p >= 0.995) {
    tip = [554, 234]
  } else if (p > 0.001) {
    let found = false
    for (let i = 0; i < 4 && !found; i++) {
      if (p >= starts[i] && p <= starts[i] + WEIGHTS[i]) {
        tip = at(i, local(i))
        tilt = 7 * Math.sin(p * 90)
        found = true
      } else if (i < 3 && p > starts[i] + WEIGHTS[i] && p < starts[i + 1]) {
        const f = (p - starts[i] - WEIGHTS[i]) / gap
        const a = at(i, 1)
        const b = at(i + 1, 0)
        tip = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
        lift = 22 * Math.sin(Math.PI * f)
        found = true
      }
    }
  }

  const sc = 1 + 0.55 * (1 - out(sealVal))
  const maskStyle = (i: number) => ({
    fill: 'none',
    strokeWidth: MASKW[i],
    strokeDasharray: '1.5 5',
    strokeDashoffset: 1.7 - 1.22 * local(i),
  })

  const washOpacity = clamp(wash) * Math.min(1, p * 1.15)
  const sealC = dark ? '#E0583E' : '#C8432C'
  const sealText = dark ? '#F5EFE2' : '#FAF6EE'
  const bristle = dark ? '#F3EDE0' : '#DFC8A8'
  const shaft = dark ? '#2B2D33' : '#141821'
  const shaftHi = dark ? '#9EA4B0' : '#687285'
  const cord = dark ? '#8C929E' : '#3A4358'

  return (
    <div style={{ position: 'relative', width: '900px', height: '569px' }}>
      <svg
        width="900"
        height="569"
        viewBox="0 0 680 430"
        fill="none"
        role="img"
        aria-label="AKIF brush calligraphy"
        style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}
      >
        <defs>
          <filter id={`rough${uid}`} x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="3" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="1.5" xChannelSelector="R" yChannelSelector="G" result="d" />
            <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 5.6" result="holes" />
            <feComposite in="d" in2="holes" operator="in" />
          </filter>
          <filter id={`edge${uid}`} x="-5%" y="-5%" width="110%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency="0.04 0.16" numOctaves="3" seed="11" result="bn" />
            <feDisplacementMap in="SourceGraphic" in2="bn" scale="2.0" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          <filter id={`cloud${uid}`} x="-35%" y="-35%" width="170%" height="170%">
            <feTurbulence type="fractalNoise" baseFrequency="0.028 0.036" numOctaves="4" seed="17" result="cn" />
            <feDisplacementMap in="SourceGraphic" in2="cn" scale="82" xChannelSelector="R" yChannelSelector="G" result="w" />
            <feGaussianBlur in="w" stdDeviation="2.2" />
          </filter>
          <filter id={`fine${uid}`} x="-25%" y="-25%" width="150%" height="150%">
            <feTurbulence type="fractalNoise" baseFrequency="0.042" numOctaves="3" seed="29" result="fn" />
            <feDisplacementMap in="SourceGraphic" in2="fn" scale="44" result="w2" />
            <feGaussianBlur in="w2" stdDeviation="1.8" />
          </filter>
          <radialGradient id={`core${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={dark ? '#9BA7BC' : '#96B0DC'} stopOpacity={dark ? 0.46 : 0.58} />
            <stop offset="54%" stopColor={dark ? '#545F73' : '#B8CAE6'} stopOpacity={dark ? 0.32 : 0.42} />
            <stop offset="85%" stopColor={dark ? '#2A303C' : '#D5E0F2'} stopOpacity={dark ? 0.16 : 0.22} />
            <stop offset="100%" stopColor={dark ? '#000000' : '#F4F2EC'} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`hi${uid}`} cx="48%" cy="44%" r="48%">
            <stop offset="0%" stopColor={dark ? '#CDD6E6' : '#88A6D8'} stopOpacity={dark ? 0.32 : 0.48} />
            <stop offset="62%" stopColor={dark ? '#6D798E' : '#B4C6E4'} stopOpacity={dark ? 0.18 : 0.28} />
            <stop offset="100%" stopColor={dark ? '#000000' : '#F4F2EC'} stopOpacity="0" />
          </radialGradient>
          <mask id={`mk${uid}0`} maskUnits="userSpaceOnUse" x="0" y="0" width="680" height="430">
            <path d="M 196 74 C 156 156 106 258 32 386" pathLength="1" stroke="#ffffff" strokeLinecap="round" strokeLinejoin="round" style={maskStyle(0)} />
          </mask>
          <mask id={`mk${uid}1`} maskUnits="userSpaceOnUse" x="0" y="0" width="680" height="430">
            <path d="M 260 100 C 246 186 230 230 388 350" pathLength="1" stroke="#ffffff" strokeLinecap="round" strokeLinejoin="round" style={maskStyle(1)} />
          </mask>
          <mask id={`mk${uid}2`} maskUnits="userSpaceOnUse" x="0" y="0" width="680" height="430">
            <path d="M 392 110 C 374 186 354 256 360 330" pathLength="1" stroke="#ffffff" strokeLinecap="round" strokeLinejoin="round" style={maskStyle(2)} />
          </mask>
          <mask id={`mk${uid}3`} maskUnits="userSpaceOnUse" x="0" y="0" width="680" height="430">
            <path d="M 416 85 C 474 76 500 180 554 234" pathLength="1" stroke="#ffffff" strokeLinecap="round" strokeLinejoin="round" style={maskStyle(3)} />
          </mask>
        </defs>

        {washOpacity > 0 && (
          <g style={{ opacity: washOpacity }}>
            <g filter={`url(#cloud${uid})`}>
              <ellipse cx="262" cy="210" rx="242" ry="158" fill={`url(#core${uid})`} />
              <ellipse cx="192" cy="182" rx="170" ry="134" fill={`url(#hi${uid})`} />
              <ellipse cx="358" cy="218" rx="175" ry="130" fill={`url(#core${uid})`} />
            </g>
            <g filter={`url(#fine${uid})`}>
              <ellipse cx="242" cy="196" rx="152" ry="102" fill={`url(#hi${uid})`} />
              <path d={SPATTER_D} fill={dark ? '#6D788C' : '#9EB4DC'} fillOpacity="0.3" />
            </g>
          </g>
        )}

        <g filter={`url(#edge${uid})`}>
          {AKIF_MARK_PATHS.map((d, i) => (
            <g key={i} mask={`url(#mk${uid}${i})`}>
              <path d={d} fill={ink} fillRule="evenodd" />
            </g>
          ))}
          <path
            d={FOAM_D}
            fill={ink}
            fillOpacity="0.7"
            style={{ opacity: p > 0.9 ? Math.min(1, (p - 0.9) / 0.1) : 0 }}
          />
        </g>

        <g transform={`translate(534, 295) rotate(-5) scale(${sc.toFixed(3)})`} style={{ opacity: out(sealVal) }}>
          <g filter={`url(#rough${uid})`}>
            <rect x="-39" y="-39" width="78" height="78" rx="7" fill={sealC} />
            <rect x="-34.5" y="-34.5" width="69" height="69" rx="4.5" fill="none" stroke={sealText} strokeWidth="1.75" strokeOpacity="0.88" />
            <text x="0" y="-4" textAnchor="middle" fill={sealText} fontFamily="Georgia, 'Times New Roman', serif" fontWeight="700" fontSize="27" letterSpacing="2.5">
              AK
            </text>
            <text x="0" y="26" textAnchor="middle" fill={sealText} fontFamily="Georgia, 'Times New Roman', serif" fontWeight="700" fontSize="27" letterSpacing="3.8">
              IF
            </text>
          </g>
        </g>

        <g
          transform={`translate(${tip[0].toFixed(1)}, ${(tip[1] - lift).toFixed(1)}) rotate(${tilt.toFixed(1)})`}
          style={{ opacity: brush ? 1 : 0 }}
        >
          <ellipse cx="10" cy="-12" rx="16" ry="6" transform="rotate(-58 10 -12)" fill="#000000" fillOpacity={dark ? 0.45 : 0.18} />
          <path d="M -4 3 C 2 3 10 -1 16 -12 C 19 -17 18 -24 13 -27 C 8 -29 2 -23 -2 -14 C -5 -7 -6 1 -4 3 Z" fill={bristle} />
          <path d="M -4 3 C 0 3 6 0 11 -7 C 7 -9 2 -8 -2 -3 C -4 0 -5 2 -4 3 Z" fill={ink} />
          <path d="M 8 -24 L 18 -18 L 26 -33 L 16 -39 Z" fill="#B87346" />
          <path d="M 9 -25 L 13 -23 L 21 -36 L 17 -38 Z" fill="#E5A575" fillOpacity="0.85" />
          <path d="M 16 -39 L 26 -33 L 28 -36 L 18 -42 Z" fill="#3A2214" />
          <path d="M 18 -41 L 26 -36 L 64 -112 L 60 -114 Z" fill={shaft} />
          <path d="M 19 -41 L 22 -39 L 62 -113 L 60 -114 Z" fill={shaftHi} fillOpacity="0.75" />
          <path d="M 52 -88 C 56 -76 48 -62 39 -52" fill="none" stroke={cord} strokeWidth="1.35" strokeLinecap="round" strokeOpacity="0.82" />
        </g>
      </svg>
      <AkifColorReveal strokes={REVEAL_STROKES} enabled={p >= 0.96} theme={theme} uid={uid} />
    </div>
  )
}
