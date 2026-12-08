import * as THREE from 'three'

export type OrbitalSculptureOptions = {
  canvas?: HTMLCanvasElement
  transparent?: boolean
  lightMode?: boolean
  smallScreen?: boolean
}

export type OrbitalSculptureHandle = {
  domElement: HTMLCanvasElement
  resize: (width: number, height: number) => void
  setLightMode: (light: boolean) => void
  renderFrame: (
    progress: number,
    elapsed: number,
    pointerX: number,
    pointerY: number,
    offsetX?: number,
    reducedMotion?: boolean,
  ) => void
  dispose: () => void
}

const SEG_U = 180
const SEG_V = 10
const WIDTH = 1.02
const THICKNESS = 0.034
const R0 = 2.04

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function mulberry32(seed: number) {
  let s = seed
  return function () {
    let t = (s += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* ============================================================================
 * 02 / CLOSED — 4 Interlocking Woven Bands matching Reference Image 2
 * ============================================================================ */
function makeRingBasis(nx: number, ny: number, nz: number, refX: number, refY: number, refZ: number) {
  const n = new THREE.Vector3(nx, ny, nz).normalize()
  const ref = new THREE.Vector3(refX, refY, refZ)
  const U = new THREE.Vector3().crossVectors(ref, n).normalize()
  const V = new THREE.Vector3().crossVectors(n, U).normalize()
  return { n, U, V }
}

const CLOSED_RING_BASES = [
  // Band 0: Upper-left-to-center diagonal arch (Neural + Mountain); negated n_ring so +T runs RIGHT & +B runs UP (upright in BOTH Open & Closed!)
  makeRingBasis(-0.20, 0.70, -0.68, 1, 0, 0),
  // Band 1: Tall left-front vertical ring (ref (0,-1,0) so increasing u goes DOWN from Terminal -> Shield -> bottom)
  makeRingBasis(0.84, 0.24, 0.49, 0, -1, 0),
  // Band 2: Lower sweeping arc (Anomaly Waveform + Gaussian Dome)
  makeRingBasis(-0.22, 0.84, 0.50, 1, 0, 0),
  // Band 3: Right sweeping arch + top 12:30 peak; slightly gentler slope at 1:15 so Bar Chart aligns upright
  makeRingBasis(0.48, 0.56, -0.67, 0, -1, 0),
]

const WEAVE_OVERRIDES: readonly [number, number][] = [
  [0, 1], // Upper-left: Band 0 OVER Band 1
  [3, 0], // Upper-right: Band 3 OVER Band 0
  [2, 3], // Lower-right: Band 2 OVER Band 3
  [1, 2], // Lower-left: Band 1 OVER Band 2
  [0, 2],
  [1, 3],
]

type WeaveBump = { angle: number; delta: number }
const RING_BUMPS: WeaveBump[][] = [[], [], [], []]

;(() => {
  const crossDir = new THREE.Vector3()
  for (const [overIdx, underIdx] of WEAVE_OVERRIDES) {
    const nA = CLOSED_RING_BASES[overIdx].n
    const nB = CLOSED_RING_BASES[underIdx].n
    crossDir.crossVectors(nA, nB)
    if (crossDir.lengthSq() < 1e-5) continue
    crossDir.normalize()

    for (const sgn of [1, -1]) {
      const p = crossDir.clone().multiplyScalar(sgn)
      const isFront = p.z >= 0
      const delta = isFront ? 0.24 : -0.22
      const addBump = (bandIdx: number, d: number) => {
        const b = CLOSED_RING_BASES[bandIdx]
        const ang = Math.atan2(p.dot(b.V), p.dot(b.U))
        RING_BUMPS[bandIdx].push({ angle: ang, delta: d })
      }
      addBump(overIdx, delta)
      addBump(underIdx, -delta)
    }
  }
})()

function findClosedThetaForScreenTarget(k: number, tx: number, ty: number): number {
  const b = CLOSED_RING_BASES[k]
  const p = new THREE.Vector3()
  let bestTheta = 0
  let bestScore = -1e9
  for (let i = 0; i < 720; i++) {
    const theta = (i / 720) * Math.PI * 2
    p.set(
      Math.cos(theta) * b.U.x + Math.sin(theta) * b.V.x,
      Math.cos(theta) * b.U.y + Math.sin(theta) * b.V.y,
      Math.cos(theta) * b.U.z + Math.sin(theta) * b.V.z,
    )
    if (p.z < 0.05) continue
    const d = Math.hypot(p.x * R0 - tx, p.y * R0 - ty)
    const score = -d + p.z * 0.35
    if (score > bestScore) {
      bestScore = score
      bestTheta = theta
    }
  }
  return bestTheta
}

function findClosedUForScreenTarget(k: number, phase: number, tx: number, ty: number): number {
  const targetTheta = findClosedThetaForScreenTarget(k, tx, ty)
  let u = ((targetTheta - phase) / (Math.PI * 2)) % 1
  if (u < 0) u += 1
  return u
}

// Calibrate each ring's phase so:
// 1. Every visible CLOSED motif lands at its exact Image 2 spot, AND
// 2. Every ring's u=0/1 seam lands strictly in the BACK (z < 0)!
const CLOSED_PHASES = [
  // Band 0: Neural Network at u=0.30 in OPEN -> (-1.22, 0.86) in CLOSED
  findClosedThetaForScreenTarget(0, -1.22, 0.86) - 0.30 * Math.PI * 2,
  // Band 1: Terminal at u=0.17 -> (-1.04, 0.08); Shield below at ~(-0.78, -0.96); u=0/1 seam hidden in back!
  findClosedThetaForScreenTarget(1, -1.04, 0.08) - 0.17 * Math.PI * 2,
  // Band 2: Gaussian Dome at u=0.55 -> (0.86, -1.08) in CLOSED
  findClosedThetaForScreenTarget(2, 0.86, -1.08) - 0.55 * Math.PI * 2,
  // Band 3: Bar Chart at u=0.46 -> (0.86, 1.18) in CLOSED
  findClosedThetaForScreenTarget(3, 0.86, 1.18) - 0.46 * Math.PI * 2,
]

function evalClosedBand(k: number, u: number, outPos: THREE.Vector3, outNorm: THREE.Vector3) {
  const b = CLOSED_RING_BASES[k]
  const theta = u * Math.PI * 2 + CLOSED_PHASES[k]
  const cosT = Math.cos(theta)
  const sinT = Math.sin(theta)

  outNorm
    .set(
      cosT * b.U.x + sinT * b.V.x,
      cosT * b.U.y + sinT * b.V.y,
      cosT * b.U.z + sinT * b.V.z,
    )
    .normalize()

  let r = R0
  const bumps = RING_BUMPS[k]
  for (let i = 0; i < bumps.length; i++) {
    let diff = theta - bumps[i].angle
    while (diff > Math.PI) diff -= Math.PI * 2
    while (diff < -Math.PI) diff += Math.PI * 2
    r += bumps[i].delta * Math.exp(-(diff * diff) / 0.34)
  }

  outPos.copy(outNorm).multiplyScalar(r)
}

/**
 * Exact screen-upright canvas rotation angle at (k, u) in CLOSED pose.
 * Canvas +X maps to +T, Canvas -Y (Up) maps to +B.
 * ctx.rotate(a): drawing +X -> cos(a)*T - sin(a)*B, drawing -Y -> sin(a)*T + cos(a)*B.
 */
function computeClosedUprightAngle(k: number, u: number): number {
  const eps = 0.002
  const p0 = new THREE.Vector3()
  const p1 = new THREE.Vector3()
  const n0 = new THREE.Vector3()
  evalClosedBand(k, (u - eps + 1) % 1, p0, n0)
  evalClosedBand(k, (u + eps) % 1, p1, n0)
  evalClosedBand(k, u, new THREE.Vector3(), n0)

  const T = p1.sub(p0).normalize()
  const B = new THREE.Vector3().crossVectors(n0, T).normalize()

  let bestA = 0
  let bestScore = -1e9
  for (let i = 0; i < 360; i++) {
    const a = (i / 360) * Math.PI * 2
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    const rx = ca * T.x - sa * B.x
    const uy = sa * T.y + ca * B.y
    const score = rx + uy
    if (score > bestScore) {
      bestScore = score
      bestA = a
    }
  }
  return bestA
}

/* ============================================================================
 * 01 / OPEN — Sculptural Unfolded 3D Ribbon Curves matching Reference Image 1
 * Every tucked end is hidden strictly behind the overlapping ribbon in front!
 * ============================================================================ */
const OPEN_CURVES = [
  // Band 0 — Upper-left arch (Neural u=0.30, small Mountain u0Mtn), soft sculpted bottom-left curl, tucks behind Band 1
  new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-3.72, -0.62, 0.28),
      new THREE.Vector3(-3.84, 0.14, 0.78),
      new THREE.Vector3(-2.74, 0.78, 1.18),
      new THREE.Vector3(-1.38, 0.88, 0.86),
      new THREE.Vector3(-0.14, 0.44, 0.08),
      new THREE.Vector3(0.56, -0.08, -0.78),
      new THREE.Vector3(1.02, -0.42, -1.25),
    ],
    false,
    'centripetal',
  ),
  // Band 1 — Center-front dominant S-wave (Hero Mountain u=0.49); left tail loops horizontally behind Band 0 so Terminal & Shield hide cleanly!
  new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.62, 0.66, -0.82),
      new THREE.Vector3(-1.42, 0.38, -0.22),
      new THREE.Vector3(-1.58, 0.24, 0.62),
      new THREE.Vector3(-0.92, 0.58, 1.38),
      new THREE.Vector3(0.16, 0.38, 1.72),
      new THREE.Vector3(1.14, -0.28, 0.88),
      new THREE.Vector3(2.04, -0.44, -0.34),
      new THREE.Vector3(2.56, -0.24, -0.86),
    ],
    false,
    'centripetal',
  ),
  // Band 2 — Lower-center sweeping belly (Gaussian Dome u=0.55 centered at bottom); starts strictly behind Band 1 crest!
  new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-1.52, 0.28, -0.42),
      new THREE.Vector3(-0.55, -0.28, 0.02),
      new THREE.Vector3(0.32, -1.04, 1.08),
      new THREE.Vector3(1.38, -1.16, 1.14),
      new THREE.Vector3(2.38, -0.62, 0.24),
      new THREE.Vector3(2.96, -0.18, -0.76),
    ],
    false,
    'centripetal',
  ),
  // Band 3 — Right C-loop: left tail tucks u<=0.40 under Band 1, Bar Chart u=0.46 horizontal front, smooth C-loop up-left
  new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.52, 0.24, -0.88),
      new THREE.Vector3(0.88, -0.22, -0.42),
      new THREE.Vector3(2.22, -0.34, 1.14),
      new THREE.Vector3(3.48, -0.20, 1.30),
      new THREE.Vector3(4.18, 0.50, 0.84),
      new THREE.Vector3(4.12, 1.28, 0.44),
      new THREE.Vector3(3.38, 1.76, 0.26),
    ],
    false,
    'centripetal',
  ),
]

function getOpenNormalHint(k: number, u: number, _p: THREE.Vector3) {
  const n = new THREE.Vector3()
  if (k === 0) {
    const curlLeft = 1.0 - smoothstep(0.0, 0.28, u)
    n.set(-0.30 * curlLeft, 0.72 * (1 - curlLeft * 0.55) - 0.15 * curlLeft, 0.72).normalize()
  } else if (k === 1) {
    const curlLeft = 1.0 - smoothstep(0.0, 0.22, u)
    n.set(-0.22 * curlLeft, 0.48 - 0.12 * curlLeft, 0.88 * (1 - curlLeft * 0.45)).normalize()
  } else if (k === 2) {
    const rightCurl = smoothstep(0.72, 1.0, u)
    n.set(0.28 * rightCurl, 0.44 - 0.25 * rightCurl, 0.90 * (1 - rightCurl * 0.42)).normalize()
  } else {
    // Keep front-facing normal smooth across the upper C-loop so no pinch/twist forms
    const loopT = smoothstep(0.50, 0.98, u)
    const frontHint = new THREE.Vector3(0.04, 0.36, 0.93).normalize()
    const curlOut = new THREE.Vector3(-0.18, 0.34, 0.92).normalize()
    n.lerpVectors(frontHint, curlOut, loopT).normalize()
  }
  return n
}

const OPEN_SAMPLES = OPEN_CURVES.map((curve, k) => {
  const pts: THREE.Vector3[] = []
  const norms: THREE.Vector3[] = []
  for (let i = 0; i <= SEG_U; i++) {
    const u = i / SEG_U
    const p = curve.getPointAt(u)
    const t = curve.getTangentAt(u).normalize()
    const hint = getOpenNormalHint(k, u, p)
    const n = hint.addScaledVector(t, -hint.dot(t))
    if (n.lengthSq() < 1e-5) n.set(0, 0, 1)
    n.normalize()
    pts.push(p)
    norms.push(n)
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < SEG_U; i++) {
      norms[i].add(norms[i - 1]).add(norms[i + 1]).normalize()
    }
  }
  return { pts, norms }
})

/* ============================================================================
 * Parchment Canvas & Technical Ink Motifs
 * ============================================================================ */
function createParchmentCanvas(seed: number, texW: number, texH: number, isInner = false) {
  const rand = mulberry32(seed)
  const cw = isInner ? Math.round(texW / 2) : texW
  const ch = isInner ? Math.round(texH / 2) : texH

  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')!

  const baseGrad = ctx.createLinearGradient(0, 0, cw, ch)
  if (isInner) {
    baseGrad.addColorStop(0.0, '#A8754A')
    baseGrad.addColorStop(0.5, '#99673E')
    baseGrad.addColorStop(1.0, '#855631')
  } else {
    baseGrad.addColorStop(0.0, '#ECCB9E')
    baseGrad.addColorStop(0.5, '#E4BE8E')
    baseGrad.addColorStop(1.0, '#D7AD7D')
  }
  ctx.fillStyle = baseGrad
  ctx.fillRect(0, 0, cw, ch)

  const cloudCount = isInner ? 70 : 170
  for (let i = 0; i < cloudCount; i++) {
    const x = rand() * cw
    const y = rand() * ch
    const rad = (0.1 + rand() * 0.3) * ch
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    const warmLight = rand() > 0.46
    const alpha = 0.025 + rand() * 0.04
    g.addColorStop(0, warmLight ? `rgba(248, 224, 192, ${alpha})` : `rgba(164, 114, 66, ${alpha})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, rad, 0, Math.PI * 2)
    ctx.fill()
  }

  const speckCount = isInner ? 1200 : 3400
  for (let i = 0; i < speckCount; i++) {
    const x = rand() * cw
    const y = rand() * ch
    const s = 0.7 + rand() * 1.3
    ctx.fillStyle =
      rand() > 0.35 ? `rgba(104, 68, 36, ${0.03 + rand() * 0.048})` : `rgba(255, 240, 218, ${0.03 + rand() * 0.045})`
    ctx.fillRect(x, y, s, s)
  }

  const marginH = ch * 0.14
  const topBurn = ctx.createLinearGradient(0, 0, 0, marginH)
  topBurn.addColorStop(0, 'rgba(98, 56, 24, 0.24)')
  topBurn.addColorStop(1, 'rgba(98, 56, 24, 0)')
  ctx.fillStyle = topBurn
  ctx.fillRect(0, 0, cw, marginH)

  const botBurn = ctx.createLinearGradient(0, ch, 0, ch - marginH)
  botBurn.addColorStop(0, 'rgba(98, 56, 24, 0.26)')
  botBurn.addColorStop(1, 'rgba(98, 56, 24, 0)')
  ctx.fillStyle = botBurn
  ctx.fillRect(0, ch - marginH, cw, marginH)

  const gridAlpha = isInner ? 0.045 : 0.075
  const padY = isInner ? 14 : 26
  ctx.strokeStyle = `rgba(46, 28, 14, ${gridAlpha})`
  ctx.lineWidth = isInner ? 0.8 : 1.0
  ctx.beginPath()
  ctx.moveTo(0, padY)
  ctx.lineTo(cw, padY)
  ctx.moveTo(0, ch - padY)
  ctx.lineTo(cw, ch - padY)
  ctx.stroke()

  ctx.strokeStyle = `rgba(46, 28, 14, ${gridAlpha * 0.55})`
  ctx.beginPath()
  for (let y = padY + (ch - padY * 2) / 4; y < ch - padY - 2; y += (ch - padY * 2) / 4) {
    ctx.moveTo(0, y)
    ctx.lineTo(cw, y)
  }
  const stepX = isInner ? 64 : 96
  for (let x = 0; x < cw; x += stepX) {
    ctx.moveTo(x, padY)
    ctx.lineTo(x, ch - padY)
  }
  ctx.stroke()

  if (!isInner) {
    ctx.strokeStyle = 'rgba(38, 22, 10, 0.22)'
    ctx.lineWidth = 1.0
    for (let x = 0; x < cw; x += 48) {
      const tick = x % 192 === 0 ? 11 : 5
      ctx.beginPath()
      ctx.moveTo(x, padY)
      ctx.lineTo(x, padY + tick)
      ctx.moveTo(x, ch - padY)
      ctx.lineTo(x, ch - padY - tick)
      ctx.stroke()
    }
  }

  return canvas
}

function createSubtlePaperMaps(seed: number, maxAnisotropy: number) {
  const rand = mulberry32(seed)
  const W_M = 512
  const H_M = 128

  const hCanvas = document.createElement('canvas')
  hCanvas.width = W_M
  hCanvas.height = H_M
  const hctx = hCanvas.getContext('2d')!
  const hImg = hctx.createImageData(W_M, H_M)

  for (let i = 0; i < W_M * H_M; i++) {
    const v = Math.floor(118 + rand() * 20)
    const idx = i * 4
    hImg.data[idx] = v
    hImg.data[idx + 1] = v
    hImg.data[idx + 2] = v
    hImg.data[idx + 3] = 255
  }
  hctx.putImageData(hImg, 0, 0)
  const hData = hctx.getImageData(0, 0, W_M, H_M).data

  const nCanvas = document.createElement('canvas')
  nCanvas.width = W_M
  nCanvas.height = H_M
  const nctx = nCanvas.getContext('2d')!
  const nImg = nctx.createImageData(W_M, H_M)

  const rCanvas = document.createElement('canvas')
  rCanvas.width = W_M
  rCanvas.height = H_M
  const rctx = rCanvas.getContext('2d')!
  const rImg = rctx.createImageData(W_M, H_M)

  const sampleH = (x: number, y: number) => {
    const wx = ((x % W_M) + W_M) % W_M
    const wy = ((y % H_M) + H_M) % H_M
    return hData[(wy * W_M + wx) * 4] / 255.0
  }

  const strength = 0.7
  for (let y = 0; y < H_M; y++) {
    for (let x = 0; x < W_M; x++) {
      const l = sampleH(x - 1, y)
      const r = sampleH(x + 1, y)
      const t = sampleH(x, y - 1)
      const b = sampleH(x, y + 1)
      const c = sampleH(x, y)

      const dx = (r - l) * strength
      const dy = (b - t) * strength
      const inv = 1.0 / Math.sqrt(dx * dx + dy * dy + 1.0)
      const idx = (y * W_M + x) * 4

      nImg.data[idx] = Math.floor((-dx * inv * 0.5 + 0.5) * 255)
      nImg.data[idx + 1] = Math.floor((-dy * inv * 0.5 + 0.5) * 255)
      nImg.data[idx + 2] = Math.floor((1.0 * inv * 0.5 + 0.5) * 255)
      nImg.data[idx + 3] = 255

      const rv = Math.floor(214 + c * 26)
      rImg.data[idx] = rv
      rImg.data[idx + 1] = rv
      rImg.data[idx + 2] = rv
      rImg.data[idx + 3] = 255
    }
  }

  nctx.putImageData(nImg, 0, 0)
  rctx.putImageData(rImg, 0, 0)

  const normalMap = new THREE.CanvasTexture(nCanvas)
  normalMap.wrapS = THREE.RepeatWrapping
  normalMap.wrapT = THREE.RepeatWrapping
  normalMap.repeat.set(8, 2)
  normalMap.anisotropy = maxAnisotropy

  const roughnessMap = new THREE.CanvasTexture(rCanvas)
  roughnessMap.wrapS = THREE.RepeatWrapping
  roughnessMap.wrapT = THREE.RepeatWrapping
  roughnessMap.repeat.set(8, 2)
  roughnessMap.anisotropy = maxAnisotropy

  return { normalMap, roughnessMap }
}

const INK = '#1A110B'
const INK_MID = '#322014'
const INK_FAINT = 'rgba(26, 17, 11, 0.28)'
const RED_INK = '#CC2419'

function motifNeuralNetwork(ctx: CanvasRenderingContext2D) {
  const rOut = 0.36
  const rIn = 0.16
  const outer: [number, number][] = []
  const inner: [number, number][] = []

  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 - 0.35
    outer.push([Math.cos(a) * rOut * 1.18, Math.sin(a) * rOut * 0.90])
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3
    inner.push([Math.cos(a) * rIn * 1.12, Math.sin(a) * rIn * 0.88])
  }

  ctx.strokeStyle = INK_FAINT
  ctx.lineWidth = 0.005
  ctx.setLineDash([0.018, 0.02])
  ctx.beginPath()
  ctx.ellipse(0, 0, rOut * 1.18, rOut * 0.9, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])

  ctx.strokeStyle = INK_MID
  ctx.lineWidth = 0.006
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i]
    const b = outer[(i + 1) % outer.length]
    ctx.beginPath()
    ctx.moveTo(a[0], a[1])
    ctx.lineTo(b[0], b[1])
    ctx.stroke()
    for (let j = 0; j < inner.length; j++) {
      ctx.beginPath()
      ctx.moveTo(a[0], a[1])
      ctx.lineTo(inner[j][0], inner[j][1])
      ctx.stroke()
    }
  }
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i]
    const b = inner[(i + 1) % inner.length]
    ctx.beginPath()
    ctx.moveTo(a[0], a[1])
    ctx.lineTo(b[0], b[1])
    ctx.stroke()
  }

  outer.forEach((p, idx) => {
    ctx.beginPath()
    ctx.arc(p[0], p[1], idx % 2 === 0 ? 0.028 : 0.021, 0, Math.PI * 2)
    ctx.fillStyle = INK
    ctx.fill()
    if (idx % 2 === 0) {
      ctx.beginPath()
      ctx.arc(p[0], p[1], 0.045, 0, Math.PI * 2)
      ctx.strokeStyle = INK
      ctx.lineWidth = 0.0055
      ctx.stroke()
    }
  })

  inner.forEach((p, idx) => {
    ctx.beginPath()
    ctx.arc(p[0], p[1], 0.025, 0, Math.PI * 2)
    ctx.fillStyle = idx === 0 ? RED_INK : '#E4BE8E'
    ctx.fill()
    ctx.strokeStyle = INK
    ctx.lineWidth = 0.007
    ctx.stroke()
  })
}

function motifWireframeMountain(ctx: CanvasRenderingContext2D, scaleX = 1.0) {
  const cols = 26
  const rows = 20
  const pts: [number, number][][] = []

  for (let r = 0; r <= rows; r++) {
    const rowPts: [number, number][] = []
    const v = (r / rows) * 2 - 1
    for (let c = 0; c <= cols; c++) {
      const u = (c / cols) * 2 - 1
      const d1 = (u + 0.1) ** 2 * 4.0 + (v + 0.04) ** 2 * 4.4
      const d2 = (u - 0.36) ** 2 * 6.8 + (v - 0.12) ** 2 * 6.2
      const z = Math.exp(-d1) * 1.0 + Math.exp(-d2) * 0.54
      const px = (u * 0.56 - v * 0.13) * scaleX
      const py = 0.21 + v * 0.17 - z * 0.54
      rowPts.push([px, py])
    }
    pts.push(rowPts)
  }

  ctx.lineWidth = 0.0046
  for (let r = 0; r <= rows; r++) {
    ctx.strokeStyle = r % 2 === 0 ? INK : INK_MID
    ctx.beginPath()
    for (let c = 0; c <= cols; c++) {
      const [px, py] = pts[r][c]
      if (c === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()
  }
  for (let c = 0; c <= cols; c++) {
    ctx.strokeStyle = c % 2 === 0 ? INK : INK_MID
    ctx.beginPath()
    for (let r = 0; r <= rows; r++) {
      const [px, py] = pts[r][c]
      if (r === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()
  }
}

function motifBarChart(ctx: CanvasRenderingContext2D) {
  ctx.save()
  ctx.translate(-0.36, 0.22)
  const cw = 0.72
  const ch = 0.44

  ctx.strokeStyle = INK
  ctx.lineWidth = 0.0085
  ctx.beginPath()
  ctx.moveTo(0, -ch)
  ctx.lineTo(0, 0)
  ctx.lineTo(cw, 0)
  ctx.stroke()

  ctx.lineWidth = 0.0055
  for (let i = 1; i <= 4; i++) {
    const y = -(ch * i) / 4
    ctx.beginPath()
    ctx.moveTo(-0.028, y)
    ctx.lineTo(0.018, y)
    ctx.stroke()
  }

  const vals = [0.24, 0.46, 0.35, 0.72, 0.96, 0.82, 0.58, 0.4]
  const gap = 0.022
  const bw = (cw - gap * (vals.length + 1)) / vals.length

  vals.forEach((v, i) => {
    const bx = gap + i * (bw + gap)
    const bh = v * ch
    ctx.fillStyle = i === 4 ? 'rgba(26, 17, 11, 0.92)' : 'rgba(26, 17, 11, 0.16)'
    ctx.fillRect(bx, -bh, bw, bh)

    if (i !== 4) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(bx, -bh, bw, bh)
      ctx.clip()
      ctx.strokeStyle = INK_MID
      ctx.lineWidth = 0.0046
      for (let k = -bh; k < bw + bh; k += 0.024) {
        ctx.beginPath()
        ctx.moveTo(bx + k, 0)
        ctx.lineTo(bx + k + bh, -bh)
        ctx.stroke()
      }
      ctx.restore()
    }

    ctx.strokeStyle = INK
    ctx.lineWidth = 0.0068
    ctx.strokeRect(bx, -bh, bw, bh)
  })
  ctx.restore()
}

function motifIsometricCubes(ctx: CanvasRenderingContext2D) {
  const size = 0.12
  const cos30 = Math.cos(Math.PI / 6)
  const sin30 = 0.5

  function drawIsoCube(gx: number, gy: number, gz: number, isRed: boolean) {
    const px = (gx - gy) * size * cos30
    const py = (gx + gy) * size * sin30 - gz * size + 0.018

    const top: [number, number][] = [
      [px, py - size],
      [px + size * cos30, py - size * 0.5],
      [px, py],
      [px - size * cos30, py - size * 0.5],
    ]
    const left: [number, number][] = [
      [px - size * cos30, py - size * 0.5],
      [px, py],
      [px, py + size],
      [px - size * cos30, py + size * 0.5],
    ]
    const right: [number, number][] = [
      [px + size * cos30, py - size * 0.5],
      [px, py],
      [px, py + size],
      [px + size * cos30, py + size * 0.5],
    ]

    const poly = (pts: [number, number][], fill: string, stroke: string) => {
      ctx.beginPath()
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])))
      ctx.closePath()
      if (fill) {
        ctx.fillStyle = fill
        ctx.fill()
      }
      ctx.strokeStyle = stroke
      ctx.lineWidth = isRed ? 0.008 : 0.0052
      ctx.stroke()
    }

    if (isRed) {
      poly(top, '#F04E40', INK)
      poly(left, '#D9261C', INK)
      poly(right, '#9E140E', INK)
    } else {
      poly(top, 'rgba(238, 208, 168, 0.10)', INK_MID)
      poly(left, 'rgba(31, 20, 12, 0.05)', INK_MID)
      poly(right, 'rgba(31, 20, 12, 0.10)', INK_MID)
    }
  }

  for (let gx = -1; gx <= 1; gx++) {
    for (let gy = -1; gy <= 1; gy++) {
      for (let gz = -1; gz <= 1; gz++) {
        const isCenter = gx === 0 && gy === 0 && gz === 0
        if (isCenter || Math.abs(gx) + Math.abs(gy) + Math.abs(gz) <= 2) {
          drawIsoCube(gx, gy, gz, isCenter)
        }
      }
    }
  }
}

function motifAnomalyWaveform(ctx: CanvasRenderingContext2D) {
  ctx.save()
  ctx.translate(-0.44, 0)
  const gw = 0.88
  const gh = 0.54

  ctx.strokeStyle = INK_FAINT
  ctx.lineWidth = 0.004
  for (let i = 0; i <= 8; i++) {
    const x = (gw * i) / 8
    ctx.beginPath()
    ctx.moveTo(x, -gh * 0.5)
    ctx.lineTo(x, gh * 0.5)
    ctx.stroke()
  }
  for (let j = -2; j <= 2; j++) {
    const y = (gh * j) / 4
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(gw, y)
    ctx.stroke()
  }

  ctx.strokeStyle = INK
  ctx.lineWidth = 0.008
  ctx.beginPath()
  const samples = 56
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const x = t * gw
    const spike = Math.abs(t - 0.58) < 0.055 ? -0.44 : 0
    const y = (Math.sin(t * 28) * 0.21 + Math.cos(t * 62) * 0.13 + spike) * gh
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.stroke()

  ctx.strokeStyle = RED_INK
  ctx.lineWidth = 0.011
  ctx.beginPath()
  ctx.moveTo(0, -gh * 0.12)
  ctx.lineTo(gw * 0.45, -gh * 0.15)
  ctx.lineTo(gw * 0.58, -gh * 0.38)
  ctx.lineTo(gw, -gh * 0.18)
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(gw * 0.58, -gh * 0.38, 0.034, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

function motifGaussianDome(ctx: CanvasRenderingContext2D) {
  const cols = 22
  const rows = 16
  const pts: [number, number][][] = []

  for (let r = 0; r <= rows; r++) {
    const rowPts: [number, number][] = []
    const v = (r / rows) * 2 - 1
    for (let c = 0; c <= cols; c++) {
      const u = (c / cols) * 2 - 1
      const bell = Math.exp(-(u * u * 3.0 + v * v * 3.0))
      const px = u * 0.52 - v * 0.14
      const py = 0.21 + v * 0.16 - bell * 0.48
      rowPts.push([px, py])
    }
    pts.push(rowPts)
  }

  ctx.lineWidth = 0.0046
  for (let r = 0; r <= rows; r++) {
    ctx.strokeStyle = r % 2 === 0 ? INK : INK_MID
    ctx.beginPath()
    for (let c = 0; c <= cols; c++) {
      const [px, py] = pts[r][c]
      if (c === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()
  }
  for (let c = 0; c <= cols; c++) {
    ctx.strokeStyle = c % 2 === 0 ? INK : INK_MID
    ctx.beginPath()
    for (let r = 0; r <= rows; r++) {
      const [px, py] = pts[r][c]
      if (r === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()
  }
}

function motifTerminalCode(ctx: CanvasRenderingContext2D) {
  ctx.save()
  ctx.translate(-0.36, -0.14)
  ctx.textBaseline = 'middle'
  ctx.font = '600 0.118px "JetBrains Mono", "IBM Plex Mono", monospace'
  ctx.fillStyle = INK
  ctx.fillText('> train()', 0, 0)
  ctx.fillText('> evaluate()', 0, 0.145)
  ctx.fillStyle = RED_INK
  ctx.fillText('> deploy()', 0, 0.29)
  ctx.restore()
}

function motifSecurityShield(ctx: CanvasRenderingContext2D) {
  const s = 0.31
  const traceShield = (sc: number) => {
    ctx.beginPath()
    ctx.moveTo(0, -s * sc)
    ctx.lineTo(s * 0.8 * sc, -s * 0.68 * sc)
    ctx.lineTo(s * 0.76 * sc, s * 0.12 * sc)
    ctx.quadraticCurveTo(s * 0.54 * sc, s * 0.72 * sc, 0, s * 1.04 * sc)
    ctx.quadraticCurveTo(-s * 0.54 * sc, s * 0.72 * sc, -s * 0.76 * sc, s * 0.12 * sc)
    ctx.lineTo(-s * 0.8 * sc, -s * 0.68 * sc)
    ctx.closePath()
  }

  ctx.save()
  traceShield(0.88)
  ctx.clip()
  ctx.strokeStyle = INK_FAINT
  ctx.lineWidth = 0.0052
  for (let x = -s; x < s; x += 0.03) {
    ctx.beginPath()
    ctx.moveTo(x, -s)
    ctx.lineTo(x + s * 0.6, s * 1.1)
    ctx.stroke()
  }
  ctx.restore()

  traceShield(1.0)
  ctx.strokeStyle = INK
  ctx.lineWidth = 0.011
  ctx.stroke()

  traceShield(0.85)
  ctx.strokeStyle = INK_MID
  ctx.lineWidth = 0.006
  ctx.stroke()

  const lw = s * 0.56
  const lh = s * 0.48
  ctx.fillStyle = INK
  ctx.fillRect(-lw * 0.5, -lh * 0.14, lw, lh)

  ctx.strokeStyle = INK
  ctx.lineWidth = 0.028
  ctx.beginPath()
  ctx.arc(0, -lh * 0.14, lw * 0.28, Math.PI, 0, false)
  ctx.stroke()

  ctx.fillStyle = '#E4BE8E'
  ctx.beginPath()
  ctx.arc(0, lh * 0.22, 0.022, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillRect(-0.01, lh * 0.24, 0.02, 0.06)
}

function createThickRibbonGeometry() {
  const cols = SEG_U + 1
  const rows = SEG_V + 1
  const faceVerts = cols * rows
  const rimVerts = cols * 2
  const capVerts = rows * 2
  const totalVerts = faceVerts * 2 + rimVerts * 2 + capVerts * 2

  const positions = new Float32Array(totalVerts * 3)
  const normals = new Float32Array(totalVerts * 3)
  const uvs = new Float32Array(totalVerts * 2)

  const backOffset = faceVerts
  const topRimOffset = faceVerts * 2
  const botRimOffset = topRimOffset + rimVerts
  const startCapOffset = botRimOffset + rimVerts
  const endCapOffset = startCapOffset + capVerts

  for (let i = 0; i < cols; i++) {
    const u = i / SEG_U
    for (let j = 0; j < rows; j++) {
      const v = j / SEG_V
      const idxF = i * rows + j
      const idxB = backOffset + idxF
      uvs[idxF * 2] = u
      uvs[idxF * 2 + 1] = v
      uvs[idxB * 2] = u
      uvs[idxB * 2 + 1] = v
    }
    const tr0 = topRimOffset + i * 2
    const br0 = botRimOffset + i * 2
    uvs[tr0 * 2] = u
    uvs[tr0 * 2 + 1] = 0
    uvs[(tr0 + 1) * 2] = u
    uvs[(tr0 + 1) * 2 + 1] = 1
    uvs[br0 * 2] = u
    uvs[br0 * 2 + 1] = 0
    uvs[(br0 + 1) * 2] = u
    uvs[(br0 + 1) * 2 + 1] = 1
  }

  for (let j = 0; j < rows; j++) {
    const v = j / SEG_V
    const sc0 = startCapOffset + j * 2
    const ec0 = endCapOffset + j * 2
    uvs[sc0 * 2] = 0
    uvs[sc0 * 2 + 1] = v
    uvs[(sc0 + 1) * 2] = 1
    uvs[(sc0 + 1) * 2 + 1] = v
    uvs[ec0 * 2] = 0
    uvs[ec0 * 2 + 1] = v
    uvs[(ec0 + 1) * 2] = 1
    uvs[(ec0 + 1) * 2 + 1] = v
  }

  const frontIndices: number[] = []
  const backIndices: number[] = []
  const edgeIndices: number[] = []

  for (let i = 0; i < SEG_U; i++) {
    for (let j = 0; j < SEG_V; j++) {
      const a = i * rows + j
      const b = (i + 1) * rows + j
      const c = (i + 1) * rows + (j + 1)
      const d = i * rows + (j + 1)
      frontIndices.push(a, b, d, b, c, d)
    }
  }

  for (let i = 0; i < SEG_U; i++) {
    for (let j = 0; j < SEG_V; j++) {
      const a = backOffset + i * rows + j
      const b = backOffset + (i + 1) * rows + j
      const c = backOffset + (i + 1) * rows + (j + 1)
      const d = backOffset + i * rows + (j + 1)
      backIndices.push(a, d, b, b, d, c)
    }
  }

  for (let i = 0; i < SEG_U; i++) {
    const t0 = topRimOffset + i * 2
    const t1 = topRimOffset + (i + 1) * 2
    edgeIndices.push(t0, t1, t0 + 1, t1, t1 + 1, t0 + 1)

    const b0 = botRimOffset + i * 2
    const b1 = botRimOffset + (i + 1) * 2
    edgeIndices.push(b0, b0 + 1, b1, b1, b0 + 1, b1 + 1)
  }

  for (let j = 0; j < SEG_V; j++) {
    const s0 = startCapOffset + j * 2
    const s1 = startCapOffset + (j + 1) * 2
    edgeIndices.push(s0, s1, s0 + 1, s1, s1 + 1, s0 + 1)

    const e0 = endCapOffset + j * 2
    const e1 = endCapOffset + (j + 1) * 2
    edgeIndices.push(e0, e0 + 1, e1, e1, e0 + 1, e1 + 1)
  }

  const allIndices = new Uint32Array(frontIndices.length + backIndices.length + edgeIndices.length)
  allIndices.set(frontIndices, 0)
  allIndices.set(backIndices, frontIndices.length)
  allIndices.set(edgeIndices, frontIndices.length + backIndices.length)

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geom.setIndex(new THREE.BufferAttribute(allIndices, 1))
  geom.clearGroups()
  geom.addGroup(0, frontIndices.length, 0)
  geom.addGroup(frontIndices.length, backIndices.length, 1)
  geom.addGroup(frontIndices.length + backIndices.length, edgeIndices.length, 2)

  return geom
}

function createCoreWireSegments(radius: number, mat: THREE.LineBasicMaterial) {
  const positions: number[] = []
  const segs = 64

  const latDegs = [-66, -44, -22, 0, 22, 44, 66]
  latDegs.forEach((deg) => {
    const phi = THREE.MathUtils.degToRad(90 - deg)
    const rLat = radius * Math.sin(phi)
    const y = radius * Math.cos(phi)
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2
      const a1 = ((i + 1) / segs) * Math.PI * 2
      positions.push(
        Math.cos(a0) * rLat,
        y,
        Math.sin(a0) * rLat,
        Math.cos(a1) * rLat,
        y,
        Math.sin(a1) * rLat,
      )
    }
  })

  for (let m = 0; m < 12; m++) {
    const lon = (m / 12) * Math.PI * 2
    const cosL = Math.cos(lon)
    const sinL = Math.sin(lon)
    for (let i = 0; i < segs; i++) {
      const p0 = (i / segs) * Math.PI
      const p1 = ((i + 1) / segs) * Math.PI
      positions.push(
        Math.sin(p0) * radius * cosL,
        Math.cos(p0) * radius,
        Math.sin(p0) * radius * sinL,
        Math.sin(p1) * radius * cosL,
        Math.cos(p1) * radius,
        Math.sin(p1) * radius * sinL,
      )
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  return new THREE.LineSegments(geo, mat)
}

export function createOrbitalSculpture(options: OrbitalSculptureOptions = {}): OrbitalSculptureHandle {
  const { canvas, transparent = true, lightMode = false, smallScreen = false } = options

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: transparent,
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, smallScreen ? 1.35 : 1.75))
  renderer.setClearColor(0x000000, transparent ? 0 : 1)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  if (!transparent) {
    scene.background = new THREE.Color(lightMode ? 0xf7f5f1 : 0x000000)
  }

  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 100)
  camera.position.set(0, 0.02, 9.8)

  const hemiLight = new THREE.HemisphereLight(0xffe8cb, 0x0c0704, 0.28)
  scene.add(hemiLight)

  const keyLight = new THREE.DirectionalLight(0xfff0dc, 3.25)
  keyLight.position.set(-4.6, 6.4, 5.6)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.width = smallScreen ? 1024 : 2048
  keyLight.shadow.mapSize.height = smallScreen ? 1024 : 2048
  keyLight.shadow.camera.near = 1.0
  keyLight.shadow.camera.far = 26.0
  keyLight.shadow.camera.left = -6.2
  keyLight.shadow.camera.right = 6.2
  keyLight.shadow.camera.top = 6.2
  keyLight.shadow.camera.bottom = -6.2
  keyLight.shadow.bias = -0.0004
  keyLight.shadow.normalBias = 0.025
  keyLight.shadow.radius = 3.5
  scene.add(keyLight)

  const rimLight = new THREE.DirectionalLight(0xffe2be, 1.8)
  rimLight.position.set(5.4, 4.6, -4.0)
  scene.add(rimLight)

  const bounceLight = new THREE.PointLight(0xd97834, 0.8, 10.0, 1.6)
  bounceLight.position.set(0.5, -1.8, 1.2)
  scene.add(bounceLight)

  const contourLight = new THREE.DirectionalLight(0xffd9b0, 0.5)
  contourLight.position.set(-5.5, 1.2, 2.5)
  scene.add(contourLight)

  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy()
  const TEX_W = smallScreen ? 2048 : 4096
  const TEX_H = smallScreen ? 384 : 640
  const PX_PER_UNIT_U = TEX_W / (2 * Math.PI * R0)
  const PX_PER_UNIT_V = TEX_H / WIDTH

  const drawMotifAtU = (
    ctx: CanvasRenderingContext2D,
    u: number,
    rotAngle: number,
    drawFn: (c: CanvasRenderingContext2D) => void,
  ) => {
    const cx = (((u % 1) + 1) % 1) * TEX_W
    const cy = TEX_H * 0.5
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(PX_PER_UNIT_U, PX_PER_UNIT_V)
    ctx.rotate(rotAngle)
    drawFn(ctx)
    ctx.restore()
  }

  const texturesToDispose: THREE.Texture[] = []
  const materialsToDispose: THREE.Material[] = []
  const geometriesToDispose: THREE.BufferGeometry[] = []

  const buildBandMaterials = (
    seed: number,
    motifs: { u: number; rot: number; fn: (c: CanvasRenderingContext2D) => void }[],
  ) => {
    const outerCanvas = createParchmentCanvas(seed, TEX_W, TEX_H, false)
    const octx = outerCanvas.getContext('2d')!
    motifs.forEach(({ u, rot, fn }) => drawMotifAtU(octx, u, rot, fn))

    const innerCanvas = createParchmentCanvas(seed + 77, TEX_W, TEX_H, true)
    const { normalMap, roughnessMap } = createSubtlePaperMaps(seed + 150, maxAnisotropy)

    const outerTex = new THREE.CanvasTexture(outerCanvas)
    outerTex.colorSpace = THREE.SRGBColorSpace
    outerTex.anisotropy = maxAnisotropy
    outerTex.wrapS = THREE.RepeatWrapping
    outerTex.wrapT = THREE.ClampToEdgeWrapping

    const innerTex = new THREE.CanvasTexture(innerCanvas)
    innerTex.colorSpace = THREE.SRGBColorSpace
    innerTex.anisotropy = maxAnisotropy
    innerTex.wrapS = THREE.RepeatWrapping
    innerTex.wrapT = THREE.ClampToEdgeWrapping

    const outerMat = new THREE.MeshStandardMaterial({
      map: outerTex,
      normalMap,
      normalScale: new THREE.Vector2(0.075, 0.075),
      roughnessMap,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.FrontSide,
    })

    const innerMat = new THREE.MeshStandardMaterial({
      map: innerTex,
      normalMap,
      normalScale: new THREE.Vector2(0.065, 0.065),
      roughnessMap,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.FrontSide,
    })

    const edgeMat = new THREE.MeshStandardMaterial({
      color: 0xf2dab8,
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.FrontSide,
    })

    texturesToDispose.push(outerTex, innerTex, normalMap, roughnessMap)
    materialsToDispose.push(outerMat, innerMat, edgeMat)
    return [outerMat, innerMat, edgeMat]
  }

  // Exact computed u positions for CLOSED targets!
  const u0Mtn = findClosedUForScreenTarget(0, CLOSED_PHASES[0], -0.24, 1.12)
  const u1Shield = findClosedUForScreenTarget(1, CLOSED_PHASES[1], -0.78, -0.96)
  const u2Wave = findClosedUForScreenTarget(2, CLOSED_PHASES[2], -0.06, -1.24)
  const u3Cubes = findClosedUForScreenTarget(3, CLOSED_PHASES[3], 1.28, 0.08)
  const u3Peak = findClosedUForScreenTarget(3, CLOSED_PHASES[3], -0.10, 1.82)

  let barRot = computeClosedUprightAngle(3, 0.46)
  if (barRot > Math.PI) barRot -= Math.PI * 2

  const ribbonMaterials = [
    // Band 0: Neural Network (u=0.30) + small subtle Mountain (u0Mtn -> 11:30 CLOSED & right of Neural in OPEN!)
    buildBandMaterials(101, [
      { u: 0.30, rot: 0, fn: motifNeuralNetwork },
      { u: u0Mtn, rot: 0, fn: (ctx) => motifWireframeMountain(ctx, 0.72) },
    ]),
    // Band 1: Hero Mountain (u=0.49 OPEN crest); Terminal (u=0.17) + Shield (u1Shield) stacked on front-left CLOSED!
    buildBandMaterials(202, [
      { u: 0.54, rot: 0, fn: (ctx) => motifWireframeMountain(ctx, 1.18) },
      { u: 0.17, rot: computeClosedUprightAngle(1, 0.17), fn: motifTerminalCode },
      { u: u1Shield, rot: computeClosedUprightAngle(1, u1Shield), fn: motifSecurityShield },
    ]),
    // Band 2: Gaussian Dome (u=0.55) + Anomaly Waveform (u2Wave -> 6:00 CLOSED, tucked behind Band 1 in OPEN!)
    buildBandMaterials(303, [
      { u: u2Wave, rot: 0, fn: motifAnomalyWaveform },
      { u: 0.55, rot: 0, fn: motifGaussianDome },
    ]),
    // Band 3: Bar Chart (u=0.46, wrapped partial upright so bars point UP in both Open & Closed!) + Iso Red Cubes (u3Cubes) + top peak (u3Peak)
    buildBandMaterials(404, [
      { u: 0.46, rot: barRot * 0.65, fn: motifBarChart },
      { u: u3Cubes, rot: computeClosedUprightAngle(3, u3Cubes), fn: motifIsometricCubes },
      { u: u3Peak, rot: 0, fn: (ctx) => motifWireframeMountain(ctx, 0.62) },
    ]),
  ]

  const sculptureRoot = new THREE.Group()
  scene.add(sculptureRoot)

  const ribbonMeshes: THREE.Mesh[] = []
  for (let k = 0; k < 4; k++) {
    const geom = createThickRibbonGeometry()
    geometriesToDispose.push(geom)
    const mesh = new THREE.Mesh(geom, ribbonMaterials[k])
    mesh.castShadow = true
    mesh.receiveShadow = true
    sculptureRoot.add(mesh)
    ribbonMeshes.push(mesh)
  }

  // Central Matte Obsidian Wireframe Sphere
  const coreGroup = new THREE.Group()
  sculptureRoot.add(coreGroup)

  const coreOrbMat = new THREE.MeshStandardMaterial({
    color: 0x020203,
    roughness: 0.92,
    metalness: 0.04,
    transparent: true,
    opacity: 0,
  })
  const coreOrbGeo = new THREE.SphereGeometry(0.88, 56, 40)
  const coreOrb = new THREE.Mesh(coreOrbGeo, coreOrbMat)
  coreGroup.add(coreOrb)

  const coreWireMat = new THREE.LineBasicMaterial({
    color: 0xf0eee9,
    transparent: true,
    opacity: 0,
  })
  const coreWire = createCoreWireSegments(0.886, coreWireMat)
  coreGroup.add(coreWire)
  geometriesToDispose.push(coreOrbGeo, coreWire.geometry)
  materialsToDispose.push(coreOrbMat, coreWireMat)

  // Smooth Vermilion Orbital Thread & Warm Ivory Pearls
  const THREAD_SAMPLES = 96
  const threadPts = Array.from({ length: THREAD_SAMPLES }, () => new THREE.Vector3())

  const threadOpenCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-2.55, -1.18, 1.38),
      new THREE.Vector3(-1.12, -1.56, 0.98),
      new THREE.Vector3(0.15, -0.35, -0.35),
      new THREE.Vector3(1.18, 0.72, 0.25),
      new THREE.Vector3(2.45, 0.86, -0.58),
      new THREE.Vector3(1.55, -0.52, -1.16),
      new THREE.Vector3(-1.25, -0.28, -0.68),
      new THREE.Vector3(-2.88, -0.78, 0.62),
    ],
    true,
    'centripetal',
  )

  const threadMat = new THREE.MeshStandardMaterial({
    color: 0xc81d16,
    emissive: 0x350503,
    emissiveIntensity: 1.0,
    roughness: 0.28,
    metalness: 0.1,
  })
  let threadCurve = new THREE.CatmullRomCurve3(threadPts, true, 'centripetal')
  const threadMesh = new THREE.Mesh(new THREE.TubeGeometry(threadCurve, 120, 0.028, 10, true), threadMat)
  threadMesh.castShadow = true
  sculptureRoot.add(threadMesh)
  materialsToDispose.push(threadMat)

  const pearlGeo = new THREE.SphereGeometry(0.12, 24, 24)
  geometriesToDispose.push(pearlGeo)
  // Offsets tuned so pearl 0 sits at 8 o'clock in OPEN & ~7:45 front in CLOSED, pearl 1 sits at ~3:15 right in CLOSED!
  const pearlBaseOffsets = [0.0, 0.38]
  const pearls = pearlBaseOffsets.map(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf6eedd,
      emissive: 0x2a1e14,
      emissiveIntensity: 1.0,
      roughness: 0.24,
      metalness: 0.05,
      transparent: true,
      opacity: 1.0,
    })
    materialsToDispose.push(mat)
    const m = new THREE.Mesh(pearlGeo, mat)
    m.castShadow = true
    sculptureRoot.add(m)
    return m
  })

  const threadClosedQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.34, -0.18, 0.24))

  const draftingGroup = new THREE.Group()
  sculptureRoot.add(draftingGroup)

  const dashedMat = new THREE.LineDashedMaterial({
    color: lightMode ? 0x101c35 : 0xffffff,
    transparent: true,
    opacity: lightMode ? 0.28 : 0.24,
    dashSize: 0.09,
    gapSize: 0.14,
  })
  materialsToDispose.push(dashedMat)

  const createDashedArc = (rx: number, ry: number, startAngle: number, endAngle: number, euler: THREE.Euler) => {
    const pts: THREE.Vector3[] = []
    const segs = 96
    for (let i = 0; i <= segs; i++) {
      const a = startAngle + (i / segs) * (endAngle - startAngle)
      pts.push(new THREE.Vector3(Math.cos(a) * rx, Math.sin(a) * ry, 0))
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts)
    geometriesToDispose.push(geo)
    const line = new THREE.Line(geo, dashedMat)
    line.computeLineDistances()
    line.rotation.copy(euler)
    return line
  }

  const guideArc1 = createDashedArc(3.35, 2.55, 0.45, 2.65, new THREE.Euler(0.16, -0.14, 0.12))
  const guideArc2 = createDashedArc(3.45, 2.50, -1.65, 0.35, new THREE.Euler(-0.2, 0.18, -0.16))
  draftingGroup.add(guideArc1, guideArc2)

  const crossMat = new THREE.LineBasicMaterial({
    color: lightMode ? 0x101c35 : 0xf4ede0,
    transparent: true,
    opacity: 0.55,
  })
  materialsToDispose.push(crossMat)

  const createCrosshair = (size: number) => {
    const pts = [
      new THREE.Vector3(-size, 0, 0),
      new THREE.Vector3(size, 0, 0),
      new THREE.Vector3(0, -size, 0),
      new THREE.Vector3(0, size, 0),
    ]
    const geo = new THREE.BufferGeometry().setFromPoints(pts)
    geometriesToDispose.push(geo)
    return new THREE.LineSegments(geo, crossMat)
  }

  const crosshairSpecs = [
    { openPos: [-1.25, 1.55, 0.10], closedPos: [-2.85, 1.65, 0.15], size: 0.11 },
    { openPos: [-3.15, -0.38, -0.15], closedPos: [-2.95, -0.35, -0.15], size: 0.09 },
    { openPos: [4.42, 0.25, 0.15], closedPos: [3.05, 0.42, -0.20], size: 0.11 },
    { openPos: [2.45, -1.65, 0.20], closedPos: [2.75, -1.65, 0.20], size: 0.10 },
  ]

  const crosshairs = crosshairSpecs.map((spec) => {
    const c = createCrosshair(spec.size)
    c.userData.openPos = new THREE.Vector3(...spec.openPos)
    c.userData.closedPos = new THREE.Vector3(...spec.closedPos)
    c.position.copy(c.userData.openPos)
    draftingGroup.add(c)
    return c
  })

  const BAND_STAGGER = [0.0, 0.05, 0.1, 0.15]
  const _pClosed = new THREE.Vector3()
  const _nClosed = new THREE.Vector3()
  const _pCurr = new THREE.Vector3()
  const _T = new THREE.Vector3()
  const _N = new THREE.Vector3()
  const _B = new THREE.Vector3()
  const _vPos = new THREE.Vector3()
  const _perpAxis = new THREE.Vector3()
  const _worldUp = new THREE.Vector3(0, 1, 0)
  const _openPt = new THREE.Vector3()

  const morphPts = Array.from({ length: SEG_U + 1 }, () => new THREE.Vector3())
  const morphNorms = Array.from({ length: SEG_U + 1 }, () => new THREE.Vector3())

  const updateRibbonGeometry = (geom: THREE.BufferGeometry, k: number, rawProgress: number) => {
    const stagger = BAND_STAGGER[k]
    const localT = smoothstep(stagger, stagger + 0.85, rawProgress)
    const midArc = Math.sin(localT * Math.PI)
    const openData = OPEN_SAMPLES[k]

    for (let i = 0; i <= SEG_U; i++) {
      const u = i / SEG_U
      evalClosedBand(k, u, _pClosed, _nClosed)
      morphPts[i].lerpVectors(openData.pts[i], _pClosed, localT)

      const nOpen = openData.norms[i]
      const dotN = nOpen.dot(_nClosed)
      if (dotN < -0.5) {
        _perpAxis.crossVectors(nOpen, _worldUp)
        if (_perpAxis.lengthSq() < 1e-4) _perpAxis.set(1, 0, 0)
        _perpAxis.normalize()
        morphNorms[i]
          .copy(nOpen)
          .multiplyScalar(1 - localT)
          .addScaledVector(_nClosed, localT)
          .addScaledVector(_perpAxis, midArc * 0.85)
          .normalize()
      } else {
        morphNorms[i].lerpVectors(nOpen, _nClosed, localT).normalize()
      }

      if (midArc > 0.0001) {
        const breathe = midArc * 0.34 * (0.6 + 0.4 * Math.sin(u * Math.PI))
        morphPts[i].addScaledVector(morphNorms[i], breathe)
      }
    }

    const posAttr = geom.attributes.position as THREE.BufferAttribute
    const normAttr = geom.attributes.normal as THREE.BufferAttribute
    const posArr = posAttr.array as Float32Array
    const normArr = normAttr.array as Float32Array

    const cols = SEG_U + 1
    const rows = SEG_V + 1
    const faceVerts = cols * rows
    const backOffset = faceVerts
    const topRimOffset = faceVerts * 2
    const botRimOffset = topRimOffset + cols * 2
    const startCapOffset = botRimOffset + cols * 2
    const endCapOffset = startCapOffset + rows * 2

    const halfW = WIDTH * 0.5
    const halfT = THICKNESS * 0.5

    for (let i = 0; i <= SEG_U; i++) {
      _pCurr.copy(morphPts[i])
      if (i === 0) _T.subVectors(morphPts[1], morphPts[0]).normalize()
      else if (i === SEG_U) _T.subVectors(morphPts[SEG_U], morphPts[SEG_U - 1]).normalize()
      else _T.subVectors(morphPts[i + 1], morphPts[i - 1]).normalize()

      _B.crossVectors(morphNorms[i], _T)
      if (_B.lengthSq() < 1e-6) _B.set(0, 1, 0)
      _B.normalize()
      _N.crossVectors(_T, _B).normalize()

      for (let j = 0; j < rows; j++) {
        const v = j / SEG_V
        const bOffset = (v - 0.5) * WIDTH
        const idxF = (i * rows + j) * 3
        const idxB = (backOffset + i * rows + j) * 3

        _vPos.copy(_pCurr).addScaledVector(_B, bOffset).addScaledVector(_N, halfT)
        posArr[idxF] = _vPos.x
        posArr[idxF + 1] = _vPos.y
        posArr[idxF + 2] = _vPos.z
        normArr[idxF] = _N.x
        normArr[idxF + 1] = _N.y
        normArr[idxF + 2] = _N.z

        _vPos.copy(_pCurr).addScaledVector(_B, bOffset).addScaledVector(_N, -halfT)
        posArr[idxB] = _vPos.x
        posArr[idxB + 1] = _vPos.y
        posArr[idxB + 2] = _vPos.z
        normArr[idxB] = -_N.x
        normArr[idxB + 1] = -_N.y
        normArr[idxB + 2] = -_N.z

        if (i === 0) {
          const scF = (startCapOffset + j * 2) * 3
          const scB = (startCapOffset + j * 2 + 1) * 3
          posArr[scF] = posArr[idxF]
          posArr[scF + 1] = posArr[idxF + 1]
          posArr[scF + 2] = posArr[idxF + 2]
          normArr[scF] = -_T.x
          normArr[scF + 1] = -_T.y
          normArr[scF + 2] = -_T.z
          posArr[scB] = posArr[idxB]
          posArr[scB + 1] = posArr[idxB + 1]
          posArr[scB + 2] = posArr[idxB + 2]
          normArr[scB] = -_T.x
          normArr[scB + 1] = -_T.y
          normArr[scB + 2] = -_T.z
        }
        if (i === SEG_U) {
          const ecF = (endCapOffset + j * 2) * 3
          const ecB = (endCapOffset + j * 2 + 1) * 3
          posArr[ecF] = posArr[idxF]
          posArr[ecF + 1] = posArr[idxF + 1]
          posArr[ecF + 2] = posArr[idxF + 2]
          normArr[ecF] = _T.x
          normArr[ecF + 1] = _T.y
          normArr[ecF + 2] = _T.z
          posArr[ecB] = posArr[idxB]
          posArr[ecB + 1] = posArr[idxB + 1]
          posArr[ecB + 2] = posArr[idxB + 2]
          normArr[ecB] = _T.x
          normArr[ecB + 1] = _T.y
          normArr[ecB + 2] = _T.z
        }
      }

      const trF = (topRimOffset + i * 2) * 3
      const trB = (topRimOffset + i * 2 + 1) * 3
      _vPos.copy(_pCurr).addScaledVector(_B, halfW).addScaledVector(_N, halfT)
      posArr[trF] = _vPos.x
      posArr[trF + 1] = _vPos.y
      posArr[trF + 2] = _vPos.z
      normArr[trF] = _B.x
      normArr[trF + 1] = _B.y
      normArr[trF + 2] = _B.z

      _vPos.copy(_pCurr).addScaledVector(_B, halfW).addScaledVector(_N, -halfT)
      posArr[trB] = _vPos.x
      posArr[trB + 1] = _vPos.y
      posArr[trB + 2] = _vPos.z
      normArr[trB] = _B.x
      normArr[trB + 1] = _B.y
      normArr[trB + 2] = _B.z

      const brF = (botRimOffset + i * 2) * 3
      const brB = (botRimOffset + i * 2 + 1) * 3
      _vPos.copy(_pCurr).addScaledVector(_B, -halfW).addScaledVector(_N, halfT)
      posArr[brF] = _vPos.x
      posArr[brF + 1] = _vPos.y
      posArr[brF + 2] = _vPos.z
      normArr[brF] = -_B.x
      normArr[brF + 1] = -_B.y
      normArr[brF + 2] = -_B.z

      _vPos.copy(_pCurr).addScaledVector(_B, -halfW).addScaledVector(_N, -halfT)
      posArr[brB] = _vPos.x
      posArr[brB + 1] = _vPos.y
      posArr[brB + 2] = _vPos.z
      normArr[brB] = -_B.x
      normArr[brB + 1] = -_B.y
      normArr[brB + 2] = -_B.z
    }

    posAttr.needsUpdate = true
    normAttr.needsUpdate = true
    geom.computeBoundingSphere()
  }

  let lastBuiltProgress = -1
  let lastThreadProgress = -1

  const updateRedThread = (rawProgress: number) => {
    const t = smoothstep(0.0, 1.0, rawProgress)
    for (let i = 0; i < THREAD_SAMPLES; i++) {
      const u = i / THREAD_SAMPLES
      const a = u * Math.PI * 2 + 3.45 // starts near 8 o'clock (-2.2, -1.1) in front of Band 1!
      threadOpenCurve.getPoint(u, _openPt)
      _pClosed
        .set(Math.cos(a) * 2.62, Math.sin(a) * 2.24, Math.sin(a * 2.0) * 0.22)
        .applyQuaternion(threadClosedQuat)
      threadPts[i].lerpVectors(_openPt, _pClosed, t)
    }
    threadCurve = new THREE.CatmullRomCurve3(threadPts, true, 'centripetal')
    const newGeo = new THREE.TubeGeometry(threadCurve, 112, 0.025, 8, true)
    const oldGeo = threadMesh.geometry
    threadMesh.geometry = newGeo
    oldGeo.dispose()
    lastThreadProgress = rawProgress
  }

  let aspect = 16 / 9
  const resize = (width: number, height: number) => {
    const w = Math.max(1, width)
    const h = Math.max(1, height)
    aspect = w / h
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
  }

  const setLightMode = (light: boolean) => {
    dashedMat.color.setHex(light ? 0x101c35 : 0xffffff)
    dashedMat.opacity = light ? 0.28 : 0.24
    crossMat.color.setHex(light ? 0x101c35 : 0xf4ede0)
    if (!transparent) {
      scene.background = new THREE.Color(light ? 0xf7f5f1 : 0x000000)
    }
  }

  const renderFrame = (
    progress: number,
    elapsed: number,
    pointerX: number,
    pointerY: number,
    offsetX = 0,
    reducedMotion = false,
  ) => {
    const p = Math.max(0, Math.min(1, progress))
    const morphEase = smoothstep(0.0, 1.0, p)

    if (Math.abs(p - lastBuiltProgress) > 0.0001 || lastBuiltProgress < 0) {
      for (let k = 0; k < 4; k++) {
        updateRibbonGeometry(ribbonMeshes[k].geometry, k, p)
      }
      if (lastThreadProgress < 0 || Math.abs(p - lastThreadProgress) > 0.0025 || p === 0 || p === 1) {
        updateRedThread(p)
      }
      lastBuiltProgress = p
    }

    const coreEase = smoothstep(0.42, 0.92, p)
    coreGroup.visible = coreEase > 0.004
    coreGroup.scale.setScalar(THREE.MathUtils.lerp(0.01, 1.0, coreEase))
    coreOrbMat.opacity = coreEase * 0.98
    coreWireMat.opacity = coreEase * 0.58
    coreWire.rotation.y = elapsed * 0.12
    coreWire.rotation.x = 0.16

    const safeElapsed = Math.max(0, elapsed)
    const pearlSpeed = 0.03 * morphEase
    const extraPearlScale = smoothstep(0.25, 0.85, p)
    for (let i = 0; i < pearls.length; i++) {
      const u = (((pearlBaseOffsets[i] + safeElapsed * pearlSpeed) % 1) + 1) % 1
      threadCurve.getPointAt(u, pearls[i].position)
      if (i === 0) {
        pearls[i].visible = true
        pearls[i].scale.setScalar(1.0)
        pearls[i].material.opacity = 1.0
      } else {
        pearls[i].visible = extraPearlScale > 0.01
        pearls[i].scale.setScalar(THREE.MathUtils.lerp(0.01, 0.86, extraPearlScale))
        pearls[i].material.opacity = extraPearlScale
      }
    }

    sculptureRoot.position.x = offsetX
    sculptureRoot.position.y = reducedMotion ? 0 : Math.sin(safeElapsed * 0.72) * 0.045

    const baseZ = THREE.MathUtils.lerp(9.5, 8.45, morphEase)
    const refAspect = THREE.MathUtils.lerp(1.72, 1.35, morphEase)
    const targetZ = aspect < refAspect ? baseZ * (refAspect / Math.max(0.55, aspect)) : baseZ
    camera.position.set(0, 0.02, targetZ)
    camera.lookAt(0, 0, 0)

    const maxTilt = THREE.MathUtils.degToRad(5.0)
    sculptureRoot.rotation.y = reducedMotion ? 0 : pointerX * maxTilt + Math.sin(elapsed * 0.22) * 0.022
    sculptureRoot.rotation.x = reducedMotion ? 0 : pointerY * maxTilt + Math.cos(elapsed * 0.18) * 0.016

    if (!reducedMotion) {
      guideArc1.rotation.z = 0.12 + elapsed * 0.01
      guideArc2.rotation.z = -0.16 - elapsed * 0.008
    }

    crosshairs.forEach((c, idx) => {
      const depth = (idx % 2 === 0 ? 1 : -1) * 0.08
      c.position.lerpVectors(c.userData.openPos, c.userData.closedPos, morphEase)
      c.position.x += pointerX * depth
      c.position.y -= pointerY * depth
      if (idx === 3) {
        c.visible = morphEase > 0.25
      }
    })

    renderer.render(scene, camera)
  }

  return {
    domElement: renderer.domElement,
    resize,
    setLightMode,
    renderFrame,
    dispose() {
      threadMesh.geometry.dispose()
      geometriesToDispose.forEach((g) => g.dispose())
      texturesToDispose.forEach((t) => t.dispose())
      materialsToDispose.forEach((m) => m.dispose())
      renderer.dispose()
    },
  }
}
