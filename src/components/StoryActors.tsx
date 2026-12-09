export type StoryPose = {
  x: number
  y: number
  dx: number
  dy: number
}

export type PathSampleSource = {
  pts: [number, number][]
  cum: number[]
  len: number
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** Evaluate position and unit forward tangent along a cubic Bezier segment. */
export function sampleCubicBezier(
  x0: number,
  y0: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x1: number,
  y1: number,
  tIn: number,
): StoryPose {
  const t = clamp01(tIn)
  const u = 1 - t
  const x = u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1
  const y = u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1
  const rawDx = 3 * u * u * (c1x - x0) + 6 * u * t * (c2x - c1x) + 3 * t * t * (x1 - c2x)
  const rawDy = 3 * u * u * (c1y - y0) + 6 * u * t * (c2y - c1y) + 3 * t * t * (y1 - c2y)
  const mag = Math.hypot(rawDx, rawDy)
  return {
    x,
    y,
    dx: mag > 1e-4 ? rawDx / mag : 1,
    dy: mag > 1e-4 ? rawDy / mag : 0,
  }
}

/** Sample position and smooth unit tangent along pre-sampled polyline path data. */
export function samplePathPose(path: PathSampleSource, fIn: number): StoryPose {
  const f = clamp01(fIn)
  const pointAtFrac = (frac: number): [number, number] => {
    const L = path.len * clamp01(frac)
    let k = 1
    while (k < path.pts.length - 1 && path.cum[k] < L) k++
    const a = path.cum[k - 1]
    const b = path.cum[k]
    const u = b > a ? (L - a) / (b - a) : 0
    return [
      path.pts[k - 1][0] + (path.pts[k][0] - path.pts[k - 1][0]) * u,
      path.pts[k - 1][1] + (path.pts[k][1] - path.pts[k - 1][1]) * u,
    ]
  }
  const [x, y] = pointAtFrac(f)
  const eps = 0.005
  const [ax, ay] = pointAtFrac(Math.max(0, f - eps))
  const [bx, by] = pointAtFrac(Math.min(1, f + eps))
  const rawDx = bx - ax
  const rawDy = by - ay
  const mag = Math.hypot(rawDx, rawDy)
  return {
    x,
    y,
    dx: mag > 1e-4 ? rawDx / mag : 1,
    dy: mag > 1e-4 ? rawDy / mag : 0,
  }
}

type TravellerGlyphProps = {
  x: number
  y: number
  facing?: 1 | -1
  stride?: number
  walkAmt?: number
  scale?: number
  opacity?: number
  color: string
}

function buildLegPath(hx: number, hy: number, kx: number, ky: number, fx: number, fy: number): string {
  const nPerp = (dx: number, dy: number, w: number): [number, number] => {
    const m = Math.hypot(dx, dy) || 1
    return [(-dy / m) * w, (dx / m) * w]
  }
  const [tx, ty] = nPerp(kx - hx, ky - hy, 1.45)
  const [mkx, mky] = nPerp(kx - hx, ky - hy, 1.05)
  const [ax, ay] = nPerp(fx - kx, fy - ky, 0.72)

  // Clean boot toe & heel anchored around foot point (fx, fy)
  const toeX = fx + 2.35
  const toeY = fy - 0.55
  const soleFrontX = fx + 2.1
  const soleY = fy + 0.35
  const heelX = fx - 0.85

  return [
    `M ${(hx + tx).toFixed(2)} ${(hy + ty).toFixed(2)}`,
    `L ${(kx + mkx).toFixed(2)} ${(ky + mky).toFixed(2)}`,
    `L ${(fx + ax).toFixed(2)} ${(fy + ay).toFixed(2)}`,
    `L ${toeX.toFixed(2)} ${toeY.toFixed(2)}`,
    `L ${soleFrontX.toFixed(2)} ${soleY.toFixed(2)}`,
    `L ${heelX.toFixed(2)} ${soleY.toFixed(2)}`,
    `L ${(fx - ax).toFixed(2)} ${(fy - ay).toFixed(2)}`,
    `L ${(kx - mkx).toFixed(2)} ${(ky - mky).toFixed(2)}`,
    `L ${(hx - tx).toFixed(2)} ${(hy - ty).toFixed(2)} Z`,
  ].join(' ')
}

/** Crisp sculpted explorer silhouette (~23.7px base height) grounded cleanly at feet (x, y). */
export function TravellerGlyph({
  x,
  y,
  facing = 1,
  stride = 0,
  walkAmt = 1,
  scale = 1,
  opacity = 1,
  color,
}: TravellerGlyphProps) {
  if (opacity <= 0.005 || scale <= 0.01) return null

  const hx = 0.1
  const hy = -10.5
  const thighLen = 5.35
  const shinLen = 5.35

  const solveLeg = (phaseOffset: number) => {
    const a = Math.sin(stride + phaseOffset) * 0.55 * walkAmt
    const cosP = Math.cos(stride + phaseOffset)
    const kneeBend = (a > 0 ? Math.max(0, -cosP) * 0.34 : 0.24 * -a + Math.max(0, cosP) * 0.52) * walkAmt
    const kx = hx + Math.sin(a) * thighLen
    const ky = hy + Math.cos(a) * thighLen
    const fx = kx + Math.sin(a - kneeBend) * shinLen
    const fy = ky + Math.cos(a - kneeBend) * shinLen
    return { kx, ky, fx, fy }
  }

  const front = solveLeg(0)
  const back = solveLeg(Math.PI)
  const lowestFoot = Math.max(front.fy, back.fy) + 0.35
  const groundLift = Math.min(0, -lowestFoot)
  const backLegD = buildLegPath(hx - 0.15, hy, back.kx, back.ky + groundLift * 0.35, back.fx, back.fy + groundLift)
  const frontLegD = buildLegPath(hx + 0.15, hy, front.kx, front.ky + groundLift * 0.35, front.fx, front.fy + groundLift)

  const armA = -Math.sin(stride) * 0.48 * walkAmt
  const sx = 0.7
  const sy = -17.4
  const ex = sx + Math.sin(armA) * 3.55
  const ey = sy + Math.cos(armA) * 3.55
  const handX = ex + Math.sin(armA + 0.58) * 3.35
  const handY = ey + Math.cos(armA + 0.58) * 3.35

  const backArmA = Math.sin(stride) * 0.42 * walkAmt
  const bx = 0.2
  const by = -17.1
  const bex = bx + Math.sin(backArmA) * 3.2
  const bey = by + Math.cos(backArmA) * 3.2
  const bhandX = bex + Math.sin(backArmA + 0.45) * 3.0
  const bhandY = bey + Math.cos(backArmA + 0.45) * 3.0

  return (
    <g
      transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${(facing * scale).toFixed(3)}, ${scale.toFixed(3)})`}
      style={{ opacity }}
      aria-hidden="true"
    >
      {/* Back arm & back leg slightly toned down for depth */}
      <path
        d={`M ${bx} ${by} L ${bex.toFixed(2)} ${bey.toFixed(2)} L ${bhandX.toFixed(2)} ${bhandY.toFixed(2)}`}
        fill="none"
        stroke={color}
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.62"
      />
      <path d={backLegD} fill={color} opacity="0.72" />

      {/* Explorer backpack behind torso */}
      <path
        d="M -1.3 -18.2 C -4.6 -18.3 -5.3 -15.4 -4.8 -11.9 C -4.5 -10.5 -2.5 -10.3 -1.2 -10.7 Z"
        fill={color}
        opacity="0.92"
      />

      {/* Sculpted leaned torso & neck */}
      <path
        d="M -1.55 -10.3 L -1.1 -17.8 C -0.95 -18.9 0.2 -19.2 1.2 -19.1 C 2.15 -18.8 2.45 -17.6 2.25 -15.6 L 1.7 -10.2 Z"
        fill={color}
      />
      <path d="M 0.2 -18.7 L 0.95 -20.1" stroke={color} strokeWidth="1.5" strokeLinecap="round" />

      {/* Front stride leg */}
      <path d={frontLegD} fill={color} />

      {/* Front natural bent arm */}
      <path
        d={`M ${sx} ${sy} L ${ex.toFixed(2)} ${ey.toFixed(2)} L ${handX.toFixed(2)} ${handY.toFixed(2)}`}
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Rounded head */}
      <circle cx="1.15" cy="-21.5" r="2.2" fill={color} />
    </g>
  )
}

type PaperPlaneGlyphProps = {
  x: number
  y: number
  dx: number
  dy: number
  scale?: number
  opacity?: number
  bodyColor?: string
  foldColor?: string
  wingColor?: string
}

/** Crisp plain origami paper plane aligned along velocity vector (dx, dy) without reversing or flying upside down. */
export function PaperPlaneGlyph({
  x,
  y,
  dx,
  dy,
  scale = 1,
  opacity = 1,
  bodyColor = '#E5533D',
  foldColor = '#A92F1D',
  wingColor = '#F1725B',
}: PaperPlaneGlyphProps) {
  if (opacity <= 0.005 || scale <= 0.01) return null
  const dir = dx < -0.005 ? -1 : 1
  const rx = Math.max(1e-4, Math.abs(dx))
  const angleDeg = (Math.atan2(dy, rx) * 180) / Math.PI

  return (
    <g
      transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${(dir * scale).toFixed(3)}, ${scale.toFixed(3)}) rotate(${angleDeg.toFixed(1)})`}
      style={{ opacity }}
      aria-hidden="true"
    >
      <polygon points="8.8,0 -8.0,-5.0 -4.6,0.2" fill={bodyColor} />
      <polygon points="8.8,0 -4.6,0.2 -5.5,4.1" fill={foldColor} />
      <polygon points="8.8,0 -5.5,4.1 -7.6,1.9 -4.6,0.2" fill={wingColor} />
    </g>
  )
}
