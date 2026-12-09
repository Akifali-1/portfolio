import * as THREE from 'three'
import {
  createOpenFrame,
  evalClosedBandSurface,
  COMP_CX,
  COMP_CY,
  COMP_W,
  COMP,
  OPEN_CROSSES,
  OPEN_BEAD,
  OPEN_FACE_NU,
  OPEN_FACE_NV,
  type ClosedBandSurfaceSpec,
  type OpenFaceGrid,
  type PrimaryFaceId,
} from './ribbonOpenFrame'

/** Fraction of the canvas width the open frame fills. */
const OPEN_FIT = 0.9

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
  warmUp?: () => void
  renderFrame: (
    progress: number,
    elapsed: number,
    pointerX: number,
    pointerY: number,
    offsetX?: number,
    reducedMotion?: boolean,
    rayNdcX?: number,
    rayNdcY?: number,
    pointerOverCanvas?: boolean,
  ) => void
  dispose: () => void
}

const WIDTH = 0.90
const THICKNESS = 0.032
const R0 = 2.04

const BAND_FACES: readonly PrimaryFaceId[] = ['top', 'mid', 'low', 'right']
/** Ring u intervals onto which each primary open face lands so ink motifs match in place. */
const BAND_OPEN_RANGES: readonly [number, number][] = [
  [0.138, 0.491], // Band 0: top -> neural (@0.30) + mountain (@0.385)
  [0.02, 0.42],   // Band 1: mid -> terminal (@0.17) + shield (@0.255)
  [0.30, 0.76],   // Band 2: low -> waveform (@0.499) + gaussian dome (@0.58)
  [0.26, 0.64],   // Band 3: right -> peak (@0.393) + bar chart (@0.48) + cubes (@0.608)
]
const BAND_STAGGER = [0.0, 0.05, 0.1, 0.15]

const ARM_SEG_U = 44
const ARM_SEG_V = 13
const COMP_STEP_U = 2
const COMP_STEP_V = 2
const THREAD_SEG_U = 180
const THREAD_RADIAL = 10
const THREAD_RADIUS = 0.025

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
  // Band 2: Gaussian Dome at u=0.58 -> (0.86, -1.08) in CLOSED
  findClosedThetaForScreenTarget(2, 0.86, -1.08) - 0.58 * Math.PI * 2,
  // Band 3: Bar Chart at u=0.48 -> (0.86, 1.18) in CLOSED
  findClosedThetaForScreenTarget(3, 0.86, 1.18) - 0.48 * Math.PI * 2,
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
    baseGrad.addColorStop(0.0, '#94582C')
    baseGrad.addColorStop(0.5, '#7C4624')
    baseGrad.addColorStop(1.0, '#5E3216')
  } else {
    baseGrad.addColorStop(0.0, '#F6D2A3')
    baseGrad.addColorStop(0.5, '#EDC18D')
    baseGrad.addColorStop(1.0, '#DFAA76')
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

  const marginH = ch * 0.16
  const topBurn = ctx.createLinearGradient(0, 0, 0, marginH)
  topBurn.addColorStop(0, 'rgba(72, 38, 14, 0.32)')
  topBurn.addColorStop(1, 'rgba(72, 38, 14, 0)')
  ctx.fillStyle = topBurn
  ctx.fillRect(0, 0, cw, marginH)

  const botBurn = ctx.createLinearGradient(0, ch, 0, ch - marginH)
  botBurn.addColorStop(0, 'rgba(72, 38, 14, 0.34)')
  botBurn.addColorStop(1, 'rgba(72, 38, 14, 0)')
  ctx.fillStyle = botBurn
  ctx.fillRect(0, ch - marginH, cw, marginH)

  const gridAlpha = isInner ? 0.06 : 0.175
  const padY = isInner ? 14 : 26
  ctx.strokeStyle = `rgba(42, 24, 11, ${gridAlpha})`
  ctx.lineWidth = isInner ? 0.8 : 1.15
  ctx.beginPath()
  ctx.moveTo(0, padY)
  ctx.lineTo(cw, padY)
  ctx.moveTo(0, ch - padY)
  ctx.lineTo(cw, ch - padY)
  ctx.stroke()

  ctx.strokeStyle = `rgba(42, 24, 11, ${gridAlpha * 0.72})`
  ctx.lineWidth = isInner ? 0.6 : 0.9
  ctx.beginPath()
  const rowStep = (ch - padY * 2) / 5
  for (let y = padY + rowStep; y < ch - padY - 2; y += rowStep) {
    ctx.moveTo(0, y)
    ctx.lineTo(cw, y)
  }
  const stepX = isInner ? 56 : 72
  for (let x = 0; x < cw; x += stepX) {
    ctx.moveTo(x, padY)
    ctx.lineTo(x, ch - padY)
  }
  ctx.stroke()

  if (!isInner) {
    ctx.fillStyle = 'rgba(34, 19, 8, 0.34)'
    for (let x = 0; x < cw; x += stepX) {
      for (let y = padY + rowStep; y < ch - padY - 2; y += rowStep) {
        ctx.fillRect(x - 1.5, y - 1.5, 3, 3)
      }
    }
    ctx.strokeStyle = 'rgba(38, 22, 10, 0.28)'
    ctx.lineWidth = 1.0
    for (let x = 0; x < cw; x += 36) {
      const tick = x % 144 === 0 ? 12 : 6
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

const INK = '#261408'
const INK_MID = '#3C2312'
const INK_FAINT = 'rgba(38, 20, 8, 0.28)'
const RED_INK = '#E21620'

function motifNeuralNetwork(ctx: CanvasRenderingContext2D) {
  const rOut = 0.43
  const rIn = 0.19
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

  inner.forEach((p) => {
    ctx.beginPath()
    ctx.arc(p[0], p[1], 0.025, 0, Math.PI * 2)
    ctx.fillStyle = '#E4BE8E'
    ctx.fill()
    ctx.strokeStyle = INK
    ctx.lineWidth = 0.007
    ctx.stroke()
  })
}

function motifWireframeMountain(ctx: CanvasRenderingContext2D, scaleX = 1.0, faint = false) {
  ctx.save()
  if (faint) ctx.globalAlpha = 0.34
  const cols = 30
  const rows = 20
  const pts: [number, number][][] = []

  for (let r = 0; r <= rows; r++) {
    const rowPts: [number, number][] = []
    const v = (r / rows) * 2 - 1
    for (let c = 0; c <= cols; c++) {
      const u = (c / cols) * 2 - 1
      // Asymmetric 3-ridge jagged mountain silhouette matching Reference (tall left-center peak + stepped right shoulders!)
      const dMain = (u + 0.14) ** 2 * 5.2 + (v + 0.05) ** 2 * 4.8
      const dMid = (u - 0.26) ** 2 * 8.5 + (v - 0.08) ** 2 * 6.5
      const dRight = (u - 0.54) ** 2 * 11.0 + (v - 0.14) ** 2 * 7.2
      const z = Math.exp(-dMain) * 1.0 + Math.exp(-dMid) * 0.56 + Math.exp(-dRight) * 0.34
      const hScale = faint ? 0.36 : 0.50
      const px = (u * 0.62 - v * 0.13) * scaleX
      const py = 0.22 + v * 0.16 - z * hScale
      rowPts.push([px, py])
    }
    pts.push(rowPts)
  }

  ctx.lineWidth = faint ? 0.0040 : 0.0052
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
  ctx.restore()
}

function motifBarChart(ctx: CanvasRenderingContext2D) {
  ctx.save()
  ctx.translate(-0.48, 0.24)
  const cw = 0.96
  const ch = 0.52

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

  const vals = [0.20, 0.36, 0.30, 0.54, 0.44, 0.68, 0.88, 0.96]
  const gap = 0.022
  const bw = (cw - gap * (vals.length + 1)) / vals.length

  vals.forEach((v, i) => {
    const bx = gap + i * (bw + gap)
    const bh = v * ch
    ctx.fillStyle = i === 6 ? 'rgba(26, 17, 11, 0.84)' : 'rgba(26, 17, 11, 0.16)'
    ctx.fillRect(bx, -bh, bw, bh)

    if (i !== 6) {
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
      const px = u * 0.86 - v * 0.14
      const py = 0.20 + v * 0.14 - bell * 0.38
      rowPts.push([px, py])
    }
    pts.push(rowPts)
  }

  ctx.lineWidth = 0.0052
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

const BAND_RING_EVAL_GLSL = /* glsl */ `
uniform vec3 uRingU;
uniform vec3 uRingV;
uniform float uRingPhase;
uniform float uRingR0;
uniform float uBandWidth;
uniform float uBandThickness;
uniform vec4 uRingBumps[8];

vec3 evalClosedRingPoint(float u, out vec3 outRadN) {
  float theta = u * 6.28318530718 + uRingPhase;
  vec3 radN = normalize(cos(theta) * uRingU + sin(theta) * uRingV);
  float r = uRingR0;
  for (int bi = 0; bi < 8; bi++) {
    if (uRingBumps[bi].z > 0.5) {
      float diff = mod(theta - uRingBumps[bi].x + 3.14159265359, 6.28318530718) - 3.14159265359;
      r += uRingBumps[bi].y * exp(-(diff * diff) / 0.34);
    }
  }
  outRadN = radN;
  return radN * r;
}

void evalClosedRingBasis(
  float u,
  out vec3 outCenter,
  out vec3 outTan,
  out vec3 outBin,
  out vec3 outNorm
) {
  float eps = 0.002;
  vec3 rn0;
  vec3 rn1;
  vec3 rnC;
  vec3 p0 = evalClosedRingPoint(u - eps, rn0);
  vec3 p1 = evalClosedRingPoint(u + eps, rn1);
  vec3 pC = evalClosedRingPoint(u, rnC);
  outCenter = pC;
  outTan = normalize(p1 - p0);
  outBin = cross(rnC, outTan);
  if (dot(outBin, outBin) < 1e-6) outBin = vec3(0.0, 1.0, 0.0);
  outBin = normalize(outBin);
  outNorm = normalize(cross(outTan, outBin));
}
`

function makeRingBumpsUniform(bandIndex: number): THREE.Vector4[] {
  const bumps = RING_BUMPS[bandIndex]
  const out: THREE.Vector4[] = []
  for (let i = 0; i < 8; i++) {
    if (i < bumps.length) {
      out.push(new THREE.Vector4(bumps[i].angle, bumps[i].delta, 1, 0))
    } else {
      out.push(new THREE.Vector4(0, 0, 0, 0))
    }
  }
  return out
}

function createPrimaryCompletionGeometry(band: ClosedBandSurfaceSpec, grid: OpenFaceGrid) {
  const nu = OPEN_FACE_NU / COMP_STEP_U
  const nv = OPEN_FACE_NV / COMP_STEP_V
  const pos: number[] = []
  const norms: number[] = []
  const uvs: number[] = []
  const openCenter: number[] = []
  const targetWorld: number[] = []
  const targetCenterWorld: number[] = []
  const targetNorm: number[] = []
  const openNorm: number[] = []
  const arcAmp: number[] = []
  const arcNormal: number[] = []

  const _tp = new THREE.Vector3()
  const _tc = new THREE.Vector3()
  const _tn = new THREE.Vector3()
  const _tcn = new THREE.Vector3()
  const _tVec = new THREE.Vector3()
  const _bVec = new THREE.Vector3()

  const pushVertex = (
    io: number,
    ox: number,
    oy: number,
    oz: number,
    nxOpen: number,
    nyOpen: number,
    nzOpen: number,
    uRing: number,
    bFrac: number,
    thickFrac: number,
    nSign: number,
    bSign: number,
    lift: number,
    uUv: number,
    vUv: number,
  ) => {
    const uOpen = io / OPEN_FACE_NU
    const cxOpen = (grid.T[io][0] + grid.B[io][0]) * 0.5
    const cyOpen = (grid.T[io][1] + grid.B[io][1]) * 0.5
    const czOpen = grid.z[0] + (grid.z[1] - grid.z[0]) * uOpen

    pos.push(ox, oy, oz)
    norms.push(0, 0, nSign < 0 ? -1 : 1)
    openNorm.push(nxOpen, nyOpen, nzOpen)
    openCenter.push(cxOpen, cyOpen, czOpen)
    arcAmp.push(lift)
    uvs.push(uUv, vUv)

    evalClosedBandSurface(band, uRing, 0, 0, _tc, _tcn)
    evalClosedBandSurface(band, uRing, bFrac, thickFrac, _tp, _tn, _tVec, _bVec)
    targetWorld.push(_tp.x, _tp.y, _tp.z)
    targetCenterWorld.push(_tc.x, _tc.y, _tc.z)
    arcNormal.push(_tn.x, _tn.y, _tn.z)
    if (nSign !== 0) {
      targetNorm.push(_tn.x * nSign, _tn.y * nSign, _tn.z * nSign)
    } else {
      targetNorm.push(_bVec.x * bSign, _bVec.y * bSign, _bVec.z * bSign)
    }
  }

  // Group 0: inner surface across [uStart, uEnd]
  const innerStartVert = 0
  for (let i = 0; i <= nu; i++) {
    const io = i * COMP_STEP_U
    const uOpen = io / OPEN_FACE_NU
    const uRing = band.uStart + (band.uEnd - band.uStart) * uOpen
    const lift = 0.18 * Math.sin(uOpen * Math.PI) ** 2
    for (let j = 0; j <= nv; j++) {
      const jo = j * COMP_STEP_V
      const vOpen = jo / OPEN_FACE_NV
      const ox = grid.T[io][0] + (grid.B[io][0] - grid.T[io][0]) * vOpen
      const oy = grid.T[io][1] + (grid.B[io][1] - grid.T[io][1]) * vOpen
      const oz = grid.z[0] + (grid.z[1] - grid.z[0]) * uOpen + Math.sin(Math.PI * vOpen) * Math.sin(Math.PI * uOpen) * 8 - 0.5
      pushVertex(io, ox, oy, oz, 0, 0, -1, uRing, 0.5 - vOpen, -0.5, -1, 0, lift, uRing, 1 - vOpen)
    }
  }

  const innerIndices: number[] = []
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = innerStartVert + i * (nv + 1) + j
      const b = a + nv + 1
      // -N = (+T) x (-B)
      innerIndices.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }

  // Group 1: top & bottom thick rims connecting open/closed outer edges to inner edges
  const topRimStart = pos.length / 3
  for (let i = 0; i <= nu; i++) {
    const io = i * COMP_STEP_U
    const uOpen = io / OPEN_FACE_NU
    const uRing = band.uStart + (band.uEnd - band.uStart) * uOpen
    const lift = 0.18 * Math.sin(uOpen * Math.PI) ** 2
    const ox = grid.T[io][0]
    const oy = grid.T[io][1]
    const oz = grid.z[0] + (grid.z[1] - grid.z[0]) * uOpen
    pushVertex(io, ox, oy, oz, 0, 1, 0, uRing, 0.5, 0.5, 0, 1, lift, uRing, 0)
    pushVertex(io, ox, oy, oz - 0.5, 0, 1, 0, uRing, 0.5, -0.5, 0, 1, lift, uRing, 1)
  }

  const botRimStart = pos.length / 3
  for (let i = 0; i <= nu; i++) {
    const io = i * COMP_STEP_U
    const uOpen = io / OPEN_FACE_NU
    const uRing = band.uStart + (band.uEnd - band.uStart) * uOpen
    const lift = 0.18 * Math.sin(uOpen * Math.PI) ** 2
    const ox = grid.B[io][0]
    const oy = grid.B[io][1]
    const oz = grid.z[0] + (grid.z[1] - grid.z[0]) * uOpen
    pushVertex(io, ox, oy, oz, 0, -1, 0, uRing, -0.5, 0.5, 0, -1, lift, uRing, 0)
    pushVertex(io, ox, oy, oz - 0.5, 0, -1, 0, uRing, -0.5, -0.5, 0, -1, lift, uRing, 1)
  }

  const edgeIndices: number[] = []
  for (let i = 0; i < nu; i++) {
    const t0 = topRimStart + i * 2
    const t1 = t0 + 2
    // +B = (+T) x (-N)
    edgeIndices.push(t0, t1, t0 + 1, t1, t1 + 1, t0 + 1)

    const b0 = botRimStart + i * 2
    const b1 = b0 + 2
    // -B = (-N) x (+T)
    edgeIndices.push(b0, b0 + 1, b1, b0 + 1, b1 + 1, b1)
  }

  const allIndices = new Uint32Array(innerIndices.length + edgeIndices.length)
  allIndices.set(innerIndices, 0)
  allIndices.set(edgeIndices, innerIndices.length)

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setAttribute('aOpenCenter', new THREE.Float32BufferAttribute(openCenter, 3))
  geom.setAttribute('aTargetWorld', new THREE.Float32BufferAttribute(targetWorld, 3))
  geom.setAttribute('aTargetCenterWorld', new THREE.Float32BufferAttribute(targetCenterWorld, 3))
  geom.setAttribute('aTargetNorm', new THREE.Float32BufferAttribute(targetNorm, 3))
  geom.setAttribute('aOpenNorm', new THREE.Float32BufferAttribute(openNorm, 3))
  geom.setAttribute('aArcAmp', new THREE.Float32BufferAttribute(arcAmp, 1))
  geom.setAttribute('aArcNormal', new THREE.Float32BufferAttribute(arcNormal, 3))
  geom.setIndex(new THREE.BufferAttribute(allIndices, 1))
  geom.clearGroups()
  geom.addGroup(0, innerIndices.length, 0)
  geom.addGroup(innerIndices.length, edgeIndices.length, 1)
  return geom
}

function createExtensionArmGeometry(
  band: ClosedBandSurfaceSpec,
  openEdgePx: THREE.Vector3[],
  uAnchor: number,
  uArmTarget: number,
  side: 'leading' | 'trailing',
) {
  const su = ARM_SEG_U
  const sv = ARM_SEG_V
  const pos: number[] = []
  const norms: number[] = []
  const uvs: number[] = []
  const anchorOpenPx: number[] = []
  const openCenterPxAttr: number[] = []
  const armParams: number[] = []
  const armSpan: number[] = []
  const faceMask: number[] = []
  const openNorm: number[] = []

  const edgeTopPx = openEdgePx[0]
  const edgeBotPx = openEdgePx[OPEN_FACE_NV]
  const edgeCenterPx = new THREE.Vector3().addVectors(edgeTopPx, edgeBotPx).multiplyScalar(0.5)
  const edgeSpanPx = edgeTopPx.distanceTo(edgeBotPx)

  const _tp = new THREE.Vector3()
  const _tn = new THREE.Vector3()
  const _tVec = new THREE.Vector3()
  const _bVec = new THREE.Vector3()

  const flipLeading = side === 'leading'
  const capSign = flipLeading ? -1 : 1

  const pushVert = (
    edgeIdx: number,
    s: number,
    bFrac: number,
    thickFrac: number,
    mN: number,
    mB: number,
    mT: number,
    onx: number,
    ony: number,
    onz: number,
    uvY: number,
  ) => {
    const uStatic = uAnchor + (uArmTarget - uAnchor) * s
    evalClosedBandSurface(band, uStatic, bFrac, thickFrac, _tp, _tn, _tVec, _bVec)
    pos.push(_tp.x, _tp.y, _tp.z)
    norms.push(
      _tn.x * mN + _bVec.x * mB + _tVec.x * mT,
      _tn.y * mN + _bVec.y * mB + _tVec.y * mT,
      _tn.z * mN + _bVec.z * mB + _tVec.z * mT,
    )
    uvs.push(uStatic, uvY)
    const ep = openEdgePx[edgeIdx]
    anchorOpenPx.push(ep.x, ep.y, ep.z)
    openCenterPxAttr.push(edgeCenterPx.x, edgeCenterPx.y, edgeCenterPx.z)
    armParams.push(s, bFrac, thickFrac, edgeSpanPx)
    armSpan.push(uAnchor, uArmTarget)
    faceMask.push(mN, mB, mT)
    openNorm.push(onx, ony, onz)
  }

  const pushArmQuad = (out: number[], v00: number, v10: number, v01: number, v11: number, flip: boolean) => {
    if (!flip) out.push(v00, v01, v10, v01, v11, v10)
    else out.push(v00, v10, v01, v10, v11, v01)
  }

  // Group 0: outer face (+N)
  const outerStart = 0
  for (let i = 0; i <= su; i++) {
    const s = i / su
    for (let j = 0; j <= sv; j++) {
      const vOpen = j / sv
      pushVert(j * 2, s, 0.5 - vOpen, 0.5, 1, 0, 0, 0, 0, 1, 1 - vOpen)
    }
  }
  const outerIdx: number[] = []
  for (let i = 0; i < su; i++) {
    for (let j = 0; j < sv; j++) {
      const a = outerStart + i * (sv + 1) + j
      pushArmQuad(outerIdx, a, a + sv + 1, a + 1, a + sv + 2, flipLeading)
    }
  }

  // Group 1: inner face (-N)
  const innerStart = pos.length / 3
  for (let i = 0; i <= su; i++) {
    const s = i / su
    for (let j = 0; j <= sv; j++) {
      const vOpen = j / sv
      pushVert(j * 2, s, 0.5 - vOpen, -0.5, -1, 0, 0, 0, 0, -1, 1 - vOpen)
    }
  }
  const innerIdx: number[] = []
  for (let i = 0; i < su; i++) {
    for (let j = 0; j < sv; j++) {
      const a = innerStart + i * (sv + 1) + j
      pushArmQuad(innerIdx, a, a + sv + 1, a + 1, a + sv + 2, !flipLeading)
    }
  }

  // Group 2: top rim (+B), bot rim (-B), and tip cap (+/-T)
  const topRimStart = pos.length / 3
  for (let i = 0; i <= su; i++) {
    const s = i / su
    pushVert(0, s, 0.5, 0.5, 0, 1, 0, 0, 1, 0, 0)
    pushVert(0, s, 0.5, -0.5, 0, 1, 0, 0, 1, 0, 1)
  }
  const botRimStart = pos.length / 3
  for (let i = 0; i <= su; i++) {
    const s = i / su
    pushVert(OPEN_FACE_NV, s, -0.5, 0.5, 0, -1, 0, 0, -1, 0, 0)
    pushVert(OPEN_FACE_NV, s, -0.5, -0.5, 0, -1, 0, 0, -1, 0, 1)
  }
  const capStart = pos.length / 3
  for (let j = 0; j <= sv; j++) {
    const vOpen = j / sv
    pushVert(j * 2, 1, 0.5 - vOpen, 0.5, 0, 0, capSign, 0, 0, capSign, 0)
    pushVert(j * 2, 1, 0.5 - vOpen, -0.5, 0, 0, capSign, 0, 0, capSign, 1)
  }

  const edgeIdx: number[] = []
  for (let i = 0; i < su; i++) {
    const t0 = topRimStart + i * 2
    pushArmQuad(edgeIdx, t0, t0 + 2, t0 + 1, t0 + 3, !flipLeading)
    const b0 = botRimStart + i * 2
    pushArmQuad(edgeIdx, b0, b0 + 2, b0 + 1, b0 + 3, flipLeading)
  }
  for (let j = 0; j < sv; j++) {
    const c0 = capStart + j * 2
    pushArmQuad(edgeIdx, c0, c0 + 1, c0 + 2, c0 + 3, flipLeading)
  }

  const allIdx = new Uint32Array(outerIdx.length + innerIdx.length + edgeIdx.length)
  allIdx.set(outerIdx, 0)
  allIdx.set(innerIdx, outerIdx.length)
  allIdx.set(edgeIdx, outerIdx.length + innerIdx.length)

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setAttribute('aAnchorOpenPx', new THREE.Float32BufferAttribute(anchorOpenPx, 3))
  geom.setAttribute('aOpenCenterPx', new THREE.Float32BufferAttribute(openCenterPxAttr, 3))
  geom.setAttribute('aArmParams', new THREE.Float32BufferAttribute(armParams, 4))
  geom.setAttribute('aArmSpan', new THREE.Float32BufferAttribute(armSpan, 2))
  geom.setAttribute('aFaceMask', new THREE.Float32BufferAttribute(faceMask, 3))
  geom.setAttribute('aOpenNorm', new THREE.Float32BufferAttribute(openNorm, 3))
  geom.setIndex(new THREE.BufferAttribute(allIdx, 1))
  geom.clearGroups()
  geom.addGroup(0, outerIdx.length, 0)
  geom.addGroup(outerIdx.length, innerIdx.length, 1)
  geom.addGroup(outerIdx.length + innerIdx.length, edgeIdx.length, 2)
  return geom
}

function buildMinimalTwistFrames(centers: THREE.Vector3[]) {
  const count = centers.length - 1
  const tangents: THREE.Vector3[] = []
  const normals: THREE.Vector3[] = []
  const binormals: THREE.Vector3[] = []

  for (let i = 0; i <= count; i++) {
    const prev = centers[(i - 1 + count) % count]
    const next = centers[(i + 1) % count]
    tangents.push(new THREE.Vector3().subVectors(next, prev).normalize())
  }

  // Initial normal oriented stably toward +Z / up
  const ref = new THREE.Vector3(0, 0, 1)
  const n0 = ref.clone().addScaledVector(tangents[0], -ref.dot(tangents[0]))
  if (n0.lengthSq() < 1e-4) n0.set(0, 1, 0).addScaledVector(tangents[0], -tangents[0].y)
  n0.normalize()
  normals.push(n0)
  binormals.push(new THREE.Vector3().crossVectors(n0, tangents[0]).normalize())

  const qRot = new THREE.Quaternion()
  for (let i = 1; i <= count; i++) {
    qRot.setFromUnitVectors(tangents[i - 1], tangents[i])
    const nNext = normals[i - 1].clone().applyQuaternion(qRot)
    nNext.addScaledVector(tangents[i], -nNext.dot(tangents[i])).normalize()
    normals.push(nNext)
    binormals.push(new THREE.Vector3().crossVectors(nNext, tangents[i]).normalize())
  }

  // Close parallel-transport holonomy cleanly across the loop
  const cosGap = THREE.MathUtils.clamp(normals[count].dot(normals[0]), -1, 1)
  const sinGap = normals[0].dot(binormals[count])
  const totalTwist = Math.atan2(sinGap, cosGap)
  for (let i = 0; i <= count; i++) {
    const corr = totalTwist * (i / count)
    const c = Math.cos(corr)
    const s = Math.sin(corr)
    const nOrig = normals[i].clone()
    const bOrig = binormals[i].clone()
    normals[i].copy(nOrig).multiplyScalar(c).addScaledVector(bOrig, s).normalize()
    binormals[i].copy(bOrig).multiplyScalar(c).addScaledVector(nOrig, -s).normalize()
  }
  return { tangents, normals, binormals }
}

function createGpuRedThreadGeometry(
  evalOpen: (u: number, out: THREE.Vector3) => void,
  evalClosed: (u: number, out: THREE.Vector3) => void,
) {
  const openCenters: THREE.Vector3[] = []
  const closedCenters: THREE.Vector3[] = []
  for (let i = 0; i <= THREAD_SEG_U; i++) {
    const u = i / THREAD_SEG_U
    const po = new THREE.Vector3()
    const pc = new THREE.Vector3()
    evalOpen(u % 1, po)
    evalClosed(u % 1, pc)
    openCenters.push(po)
    closedCenters.push(pc)
  }

  const openFrames = buildMinimalTwistFrames(openCenters)
  const closedFrames = buildMinimalTwistFrames(closedCenters)

  // Roll open cross-section at i = 0 so its reference normal closely aligns with closed normal
  const nOpen0 = openFrames.normals[0]
  const nClosed0 = closedFrames.normals[0]
  const bOpen0 = openFrames.binormals[0]
  const alignRoll = Math.atan2(nClosed0.dot(bOpen0), nClosed0.dot(nOpen0))
  const cR = Math.cos(alignRoll)
  const sR = Math.sin(alignRoll)
  for (let i = 0; i <= THREAD_SEG_U; i++) {
    const nO = openFrames.normals[i].clone()
    const bO = openFrames.binormals[i].clone()
    openFrames.normals[i].copy(nO).multiplyScalar(cR).addScaledVector(bO, sR).normalize()
    openFrames.binormals[i].copy(bO).multiplyScalar(cR).addScaledVector(nO, -sR).normalize()
  }

  const pos: number[] = []
  const norm: number[] = []
  const uv: number[] = []
  const openCenterAttr: number[] = []
  const openDirAttr: number[] = []
  const closedCenterAttr: number[] = []
  const closedDirAttr: number[] = []
  const idx: number[] = []

  const radial = THREAD_RADIAL
  for (let i = 0; i <= THREAD_SEG_U; i++) {
    const u = i / THREAD_SEG_U
    const po = openCenters[i]
    const pc = closedCenters[i]
    const no = openFrames.normals[i]
    const bo = openFrames.binormals[i]
    const nc = closedFrames.normals[i]
    const bc = closedFrames.binormals[i]

    for (let j = 0; j <= radial; j++) {
      const phi = (j / radial) * Math.PI * 2
      const cp = Math.cos(phi)
      const sp = Math.sin(phi)

      const odx = no.x * cp + bo.x * sp
      const ody = no.y * cp + bo.y * sp
      const odz = no.z * cp + bo.z * sp

      const cdx = nc.x * cp + bc.x * sp
      const cdy = nc.y * cp + bc.y * sp
      const cdz = nc.z * cp + bc.z * sp

      pos.push(pc.x + cdx * THREAD_RADIUS, pc.y + cdy * THREAD_RADIUS, pc.z + cdz * THREAD_RADIUS)
      norm.push(cdx, cdy, cdz)
      uv.push(u, j / radial)
      openCenterAttr.push(po.x, po.y, po.z)
      openDirAttr.push(odx, ody, odz)
      closedCenterAttr.push(pc.x, pc.y, pc.z)
      closedDirAttr.push(cdx, cdy, cdz)
    }
  }

  for (let i = 0; i < THREAD_SEG_U; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j
      const b = (i + 1) * (radial + 1) + j
      const c = (i + 1) * (radial + 1) + (j + 1)
      const d = i * (radial + 1) + (j + 1)
      // (+T) x (+B) = +N outward
      idx.push(a, b, d, b, c, d)
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geom.setAttribute('aOpenCenterPx', new THREE.Float32BufferAttribute(openCenterAttr, 3))
  geom.setAttribute('aOpenDir', new THREE.Float32BufferAttribute(openDirAttr, 3))
  geom.setAttribute('aClosedCenter', new THREE.Float32BufferAttribute(closedCenterAttr, 3))
  geom.setAttribute('aClosedDir', new THREE.Float32BufferAttribute(closedDirAttr, 3))
  geom.setIndex(idx)

  return {
    geom,
    openSamples: openCenters.slice(0, THREAD_SEG_U),
    closedSamples: closedCenters.slice(0, THREAD_SEG_U),
  }
}

const _stcA = new THREE.Vector3()
const _stcB = new THREE.Vector3()
function sampleThreadCenter(
  openSamples: THREE.Vector3[],
  closedSamples: THREE.Vector3[],
  u: number,
  threadT: number,
  openScale: number,
  out: THREE.Vector3,
) {
  const n = openSamples.length
  const wrapped = (((u % 1) + 1) % 1) * n
  const i0 = Math.floor(wrapped) % n
  const i1 = (i0 + 1) % n
  const f = wrapped - Math.floor(wrapped)
  _stcA.lerpVectors(openSamples[i0], openSamples[i1], f).multiplyScalar(openScale)
  _stcB.lerpVectors(closedSamples[i0], closedSamples[i1], f)
  out.lerpVectors(_stcA, _stcB, threadT)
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

function createCompletionDepthMaterial(morphU: { value: number }, openScaleU: { value: number }, id: string) {
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  depthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uMorphT = morphU
    shader.uniforms.uOpenScale = openScaleU
    shader.vertexShader =
      `attribute vec3 aOpenCenter;
attribute vec3 aTargetWorld;
attribute vec3 aTargetCenterWorld;
attribute float aArcAmp;
attribute vec3 aArcNormal;
uniform float uMorphT;
uniform float uOpenScale;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  float cmT = clamp(uMorphT, 0.0, 1.0);
  float cmW = smoothstep(0.0, 0.55, cmT);
  vec3 cNowD = mix(aOpenCenter * uOpenScale, aTargetCenterWorld, cmT);
  vec3 oNowD = mix((position - aOpenCenter) * uOpenScale, aTargetWorld - aTargetCenterWorld, cmW);
  float arcLift = sin(cmT * 3.14159265) * aArcAmp;
  transformed = cNowD + oNowD + aArcNormal * arcLift;`,
      )
  }
  depthMat.customProgramCacheKey = () => `comp-depth-${id}`
  return depthMat
}

function patchCompletionMaterial(
  mat: THREE.MeshStandardMaterial,
  cacheKey: string,
  morphU: { value: number },
  litBlendU: { value: number },
  openScaleU: { value: number },
  hoverU: { value: number },
  lightModeU: { value: number },
  isInner: boolean,
) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMorphT = morphU
    shader.uniforms.uLitBlend = litBlendU
    shader.uniforms.uOpenScale = openScaleU
    shader.uniforms.uHoverBand = hoverU
    shader.uniforms.uLightMode = lightModeU
    shader.vertexShader =
      `attribute vec3 aOpenCenter;
attribute vec3 aTargetWorld;
attribute vec3 aTargetCenterWorld;
attribute vec3 aTargetNorm;
attribute vec3 aOpenNorm;
attribute float aArcAmp;
attribute vec3 aArcNormal;
uniform float uMorphT;
uniform float uOpenScale;
varying float vBandV;
varying vec3 vHoverN;
varying vec3 vHoverPos;\n` +
      shader.vertexShader
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
  float cmpN = clamp(uMorphT, 0.0, 1.0);
  objectNormal = normalize(mix(aOpenNorm, aTargetNorm, smoothstep(0.0, 0.85, cmpN)));`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  float cmpV = clamp(uMorphT, 0.0, 1.0);
  float cmpW = smoothstep(0.0, 0.55, cmpV);
  vec3 cNowV = mix(aOpenCenter * uOpenScale, aTargetCenterWorld, cmpV);
  vec3 oNowV = mix((position - aOpenCenter) * uOpenScale, aTargetWorld - aTargetCenterWorld, cmpW);
  float arcLift = sin(cmpV * 3.14159265) * aArcAmp;
  transformed = cNowV + oNowV + aArcNormal * arcLift;
  vBandV = uv.y;
  vHoverN = normalMatrix * objectNormal;
  vHoverPos = (modelViewMatrix * vec4(transformed, 1.0)).xyz;`,
        )

    const lightLiftExpr = isInner
      ? `vec3 lightLifted = clamp(max(gl_FragColor.rgb * 1.28 + vec3(0.16, 0.14, 0.11), vec3(0.46, 0.38, 0.30)), 0.0, 1.0);`
      : `vec3 lightLifted = clamp(max(gl_FragColor.rgb * 1.12 + vec3(0.06, 0.045, 0.03), vec3(0.42, 0.31, 0.22)), 0.0, 1.0);`
    shader.fragmentShader =
      `uniform float uLitBlend;
uniform float uHoverBand;
uniform float uLightMode;
varying float vBandV;
varying vec3 vHoverN;
varying vec3 vHoverPos;\n` +
      shader.fragmentShader.replace(
        '#include <colorspace_fragment>',
        `#include <colorspace_fragment>
  vec3 compUnlit = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
  ${lightLiftExpr}
  vec3 litFinal = mix(gl_FragColor.rgb, lightLifted, uLightMode * ${isInner ? '0.82' : '0.62'});
  gl_FragColor.rgb = mix(compUnlit, litFinal, uLitBlend);
  if (uHoverBand > 0.002) {
    float edgeD = min(vBandV, 1.0 - vBandV);
    float edgeCore = smoothstep(0.068, 0.004, edgeD);
    float edgeHalo = exp(-edgeD * 10.5) * 0.35;
    float fres = pow(1.0 - abs(dot(normalize(vHoverN), normalize(-vHoverPos))), 2.3) * 0.45;
    float hAmt = uHoverBand * mix(1.0, 0.52, uLightMode);
    vec3 goldRim = mix(vec3(1.0, 0.72, 0.34), vec3(0.95, 0.56, 0.20), uLightMode);
    gl_FragColor.rgb = clamp(gl_FragColor.rgb * (1.0 + 0.10 * hAmt) + goldRim * hAmt * (${isInner ? '0.35 * (edgeCore + fres)' : '(edgeCore * 0.85 + edgeHalo + fres * 0.45)'}), 0.0, 1.0);
  }`,
      )
  }
  mat.customProgramCacheKey = () => cacheKey
}

function applyRingUniforms(
  uniforms: Record<string, THREE.IUniform>,
  bandIndex: number,
  bumpsVec: THREE.Vector4[],
) {
  const b = CLOSED_RING_BASES[bandIndex]
  uniforms.uRingU = { value: b.U }
  uniforms.uRingV = { value: b.V }
  uniforms.uRingPhase = { value: CLOSED_PHASES[bandIndex] }
  uniforms.uRingR0 = { value: R0 }
  uniforms.uBandWidth = { value: WIDTH }
  uniforms.uBandThickness = { value: THICKNESS }
  uniforms.uRingBumps = { value: bumpsVec }
}

const ARM_VERTEX_PREAMBLE = /* glsl */ `
attribute vec3 aAnchorOpenPx;
attribute vec3 aOpenCenterPx;
attribute vec4 aArmParams;
attribute vec2 aArmSpan;
attribute vec3 aFaceMask;
attribute vec3 aOpenNorm;
uniform float uMorphT;
uniform float uOpenScale;
${BAND_RING_EVAL_GLSL}
vec3 evalArmVertexPos(
  float uCurr,
  float amT,
  out vec3 outTanC,
  out vec3 outBinC,
  out vec3 outNormC
) {
  vec3 cA; vec3 tA; vec3 bA; vec3 nA;
  evalClosedRingBasis(aArmSpan.x, cA, tA, bA, nA);
  vec3 cC;
  evalClosedRingBasis(uCurr, cC, outTanC, outBinC, outNormC);

  vec3 openCenterW = aOpenCenterPx * uOpenScale;
  vec3 armCenter = mix(openCenterW, cA, amT) + (cC - cA);

  vec3 openOffA = (aAnchorOpenPx - aOpenCenterPx) * uOpenScale;
  if (aArmParams.z < 0.0) openOffA.z -= 0.5 * uOpenScale;
  vec3 closedOffA = bA * (aArmParams.y * uBandWidth) + nA * (aArmParams.z * uBandThickness);
  vec3 closedOffC = outBinC * (aArmParams.y * uBandWidth) + outNormC * (aArmParams.z * uBandThickness);

  float tW = smoothstep(0.0, 0.55, amT);
  vec3 offAtAnchor = mix(openOffA, closedOffA, tW);
  float widthScale = mix(clamp((aArmParams.w * uOpenScale) / uBandWidth, 0.02, 1.0), 1.0, tW);
  vec3 armOffset = mix(offAtAnchor, closedOffC * widthScale, smoothstep(0.0, 0.28, aArmParams.x));
  return armCenter + armOffset;
}
`

function createArmDepthMaterial(
  bandIndex: number,
  bumpsVec: THREE.Vector4[],
  morphU: { value: number },
  openScaleU: { value: number },
) {
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  depthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uMorphT = morphU
    shader.uniforms.uOpenScale = openScaleU
    applyRingUniforms(shader.uniforms, bandIndex, bumpsVec)
    shader.vertexShader =
      ARM_VERTEX_PREAMBLE +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  float amTD = clamp(uMorphT, 0.0, 1.0);
  float amExtD = smoothstep(0.24, 0.95, amTD);
  float uCurrD = mix(aArmSpan.x, aArmSpan.y, aArmParams.x * amExtD);
  vec3 tCD; vec3 bCD; vec3 nCD;
  transformed = evalArmVertexPos(uCurrD, amTD, tCD, bCD, nCD);`,
      )
  }
  depthMat.customProgramCacheKey = () => `arm-depth-${bandIndex}`
  return depthMat
}

function patchExtensionArmMaterial(
  mat: THREE.MeshStandardMaterial,
  cacheKey: string,
  bandIndex: number,
  bumpsVec: THREE.Vector4[],
  morphU: { value: number },
  litBlendU: { value: number },
  texMorphU: { value: number },
  openScaleU: { value: number },
  closedTex: THREE.Texture | null,
  hoverU: { value: number },
  lightModeU: { value: number },
  isInner: boolean,
) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMorphT = morphU
    shader.uniforms.uLitBlend = litBlendU
    shader.uniforms.uTexMorph = texMorphU
    shader.uniforms.uOpenScale = openScaleU
    shader.uniforms.uHoverBand = hoverU
    shader.uniforms.uLightMode = lightModeU
    if (closedTex) shader.uniforms.uClosedMap = { value: closedTex }
    applyRingUniforms(shader.uniforms, bandIndex, bumpsVec)

    shader.vertexShader =
      ARM_VERTEX_PREAMBLE +
      `varying float vBandV;\nvarying vec3 vHoverN;\nvarying vec3 vHoverPos;\n` +
      shader.vertexShader
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
  float amTN = clamp(uMorphT, 0.0, 1.0);
  float amExtN = smoothstep(0.24, 0.95, amTN);
  float uCurrN = mix(aArmSpan.x, aArmSpan.y, aArmParams.x * amExtN);
  vec2 extUv = vec2(uCurrN, uv.y);
#ifdef USE_MAP
  vMapUv = ( mapTransform * vec3( extUv, 1.0 ) ).xy;
#endif
#ifdef USE_NORMALMAP
  vNormalMapUv = ( normalMapTransform * vec3( extUv, 1.0 ) ).xy;
#endif
#ifdef USE_ROUGHNESSMAP
  vRoughnessMapUv = ( roughnessMapTransform * vec3( extUv, 1.0 ) ).xy;
#endif`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
  vec3 tCN; vec3 bCN; vec3 nCN;
  vec3 morphedArmPos = evalArmVertexPos(uCurrN, amTN, tCN, bCN, nCN);
  vec3 closedNormA = aFaceMask.x * nCN + aFaceMask.y * bCN + aFaceMask.z * tCN;
  objectNormal = normalize(mix(aOpenNorm, closedNormA, smoothstep(0.0, 0.65, amTN)));`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  transformed = morphedArmPos;
  vBandV = uv.y;
  vHoverN = normalMatrix * objectNormal;
  vHoverPos = (modelViewMatrix * vec4(transformed, 1.0)).xyz;`,
        )

    const lightLiftExpr = isInner
      ? `vec3 lightLifted = clamp(max(gl_FragColor.rgb * 1.28 + vec3(0.16, 0.14, 0.11), vec3(0.46, 0.38, 0.30)), 0.0, 1.0);`
      : `vec3 lightLifted = clamp(max(gl_FragColor.rgb * 1.08 + vec3(0.045, 0.032, 0.020), vec3(0.32, 0.23, 0.16)), 0.0, 1.0);`
    let fs = `uniform float uLitBlend;\nuniform float uTexMorph;\nuniform float uHoverBand;\nuniform float uLightMode;\nvarying float vBandV;\nvarying vec3 vHoverN;\nvarying vec3 vHoverPos;\n`
    if (closedTex) fs += `uniform sampler2D uClosedMap;\n`
    fs += shader.fragmentShader
    if (closedTex) {
      fs = fs.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec4 sampledBase = texture2D( map, vMapUv );
  vec4 sampledClosed = texture2D( uClosedMap, vMapUv );
  diffuseColor *= mix( sampledBase, sampledClosed, uTexMorph );
#endif`,
      )
    }
    fs = fs.replace(
      '#include <colorspace_fragment>',
      `#include <colorspace_fragment>
  vec3 armUnlit = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
  ${lightLiftExpr}
  vec3 litFinal = mix(gl_FragColor.rgb, lightLifted, uLightMode * ${isInner ? '0.82' : '0.55'});
  gl_FragColor.rgb = mix(armUnlit, litFinal, uLitBlend);
  if (uHoverBand > 0.002) {
    float edgeD = min(vBandV, 1.0 - vBandV);
    float edgeCore = smoothstep(0.068, 0.004, edgeD);
    float edgeHalo = exp(-edgeD * 10.5) * 0.42;
    float fres = pow(1.0 - abs(dot(normalize(vHoverN), normalize(-vHoverPos))), 2.3) * 0.55;
    float hAmt = uHoverBand * mix(1.0, 0.52, uLightMode);
    vec3 goldRim = mix(vec3(1.0, 0.72, 0.34), vec3(0.95, 0.56, 0.20), uLightMode);
    gl_FragColor.rgb = clamp(gl_FragColor.rgb * (1.0 + 0.12 * hAmt) + goldRim * hAmt * (${isInner ? '0.35 * (edgeCore + fres)' : '(edgeCore * 0.88 + edgeHalo + fres * 0.45)'}), 0.0, 1.0);
  }`,
    )
    shader.fragmentShader = fs
  }
  mat.customProgramCacheKey = () => cacheKey
}

function patchRedThreadMaterial(
  mat: THREE.MeshStandardMaterial,
  threadMorphU: { value: number },
  openScaleU: { value: number },
) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uThreadMorph = threadMorphU
    shader.uniforms.uOpenScale = openScaleU
    shader.uniforms.uTubeRadius = { value: THREAD_RADIUS }
    shader.vertexShader =
      `attribute vec3 aOpenCenterPx;
attribute vec3 aOpenDir;
attribute vec3 aClosedCenter;
attribute vec3 aClosedDir;
uniform float uThreadMorph;
uniform float uOpenScale;
uniform float uTubeRadius;\n` +
      shader.vertexShader
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
  float thTN = clamp(uThreadMorph, 0.0, 1.0);
  vec3 dNowN = normalize(mix(aOpenDir, aClosedDir, thTN));
  objectNormal = dNowN;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  vec3 cNowV = mix(aOpenCenterPx * uOpenScale, aClosedCenter, thTN);
  transformed = cNowV + dNowN * uTubeRadius;`,
        )
  }
  mat.customProgramCacheKey = () => 'gpu-red-thread'

  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  depthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uThreadMorph = threadMorphU
    shader.uniforms.uOpenScale = openScaleU
    shader.uniforms.uTubeRadius = { value: THREAD_RADIUS }
    shader.vertexShader =
      `attribute vec3 aOpenCenterPx;
attribute vec3 aOpenDir;
attribute vec3 aClosedCenter;
attribute vec3 aClosedDir;
uniform float uThreadMorph;
uniform float uOpenScale;
uniform float uTubeRadius;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  float thTD = clamp(uThreadMorph, 0.0, 1.0);
  vec3 cNowD = mix(aOpenCenterPx * uOpenScale, aClosedCenter, thTD);
  vec3 dNowD = normalize(mix(aOpenDir, aClosedDir, thTD));
  transformed = cNowD + dNowD * uTubeRadius;`,
      )
  }
  depthMat.customProgramCacheKey = () => 'gpu-red-thread-depth'
  return depthMat
}

export function createOrbitalSculpture(options: OrbitalSculptureOptions = {}): OrbitalSculptureHandle {
  const { canvas, transparent = true, lightMode = false, smallScreen = false } = options

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: transparent,
    preserveDrawingBuffer: true,
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, smallScreen ? 1.5 : 1.75))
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

  const hemiLight = new THREE.HemisphereLight(0xffe4c2, 0x090502, 0.14)
  scene.add(hemiLight)

  const keyLight = new THREE.DirectionalLight(0xfff0dc, 3.4)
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

  const rimLight = new THREE.DirectionalLight(0xffe0b5, 1.45)
  rimLight.position.set(5.4, 4.6, -4.0)
  scene.add(rimLight)

  const bounceLight = new THREE.PointLight(0xc95f20, 0.85, 10.0, 1.6)
  bounceLight.position.set(0.5, -1.8, 1.2)
  scene.add(bounceLight)

  const contourLight = new THREE.DirectionalLight(0xffd9b0, 0.22)
  contourLight.position.set(-5.5, 1.2, 2.5)
  scene.add(contourLight)

  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy()
  const TEX_W = smallScreen ? 1536 : 2048
  const TEX_H = smallScreen ? 320 : 512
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

  // Shared GPU morph uniforms
  const openScaleU = { value: 1 }
  const invOpenScaleU = { value: 1 }
  const rimFadeU = { value: 1 }
  const threadMorphU = { value: 0 }
  const threadFadeU = { value: 1 }
  const beadMorphU = { value: 0 }
  const beadFadeU = { value: 1 }
  const dashFadeU = { value: 1 }
  const beadTargetWorld = new THREE.Vector3()

  const bandMorphT = [0, 0, 0, 0].map(() => ({ value: 0 }))
  const bandLitBlend = [0, 0, 0, 0].map(() => ({ value: 0 }))
  const bandTexMorph = [0, 0, 0, 0].map(() => ({ value: 0 }))
  const bandSecFade = [0, 0, 0, 0].map(() => ({ value: 1 }))
  const bandCompAlpha = [0, 0, 0, 0].map(() => ({ value: 0 }))
  const bandArmAlpha = [0, 0, 0, 0].map(() => ({ value: 0 }))
  const bandHover = [0, 1, 2, 3].map(() => ({ value: 0 }))
  const lightModeU = { value: lightMode ? 1 : 0 }

  type MotifSpec = { u: number; rot: number; fn: (c: CanvasRenderingContext2D) => void }
  const buildBandTextures = (seed: number, closedMotifs: MotifSpec[]) => {
    const baseCanvas = createParchmentCanvas(seed, TEX_W, TEX_H, false)
    const closedCanvas = document.createElement('canvas')
    closedCanvas.width = TEX_W
    closedCanvas.height = TEX_H
    const closedCtx = closedCanvas.getContext('2d')!
    closedCtx.drawImage(baseCanvas, 0, 0)
    closedMotifs.forEach(({ u, rot, fn }) => drawMotifAtU(closedCtx, u, rot, fn))

    const innerCanvas = createParchmentCanvas(seed + 77, TEX_W, TEX_H, true)
    const { normalMap, roughnessMap } = createSubtlePaperMaps(seed + 150, maxAnisotropy)

    const baseTex = new THREE.CanvasTexture(baseCanvas)
    baseTex.colorSpace = THREE.SRGBColorSpace
    baseTex.anisotropy = maxAnisotropy
    baseTex.wrapS = THREE.RepeatWrapping
    baseTex.wrapT = THREE.ClampToEdgeWrapping

    const closedTex = new THREE.CanvasTexture(closedCanvas)
    closedTex.colorSpace = THREE.SRGBColorSpace
    closedTex.anisotropy = maxAnisotropy
    closedTex.wrapS = THREE.RepeatWrapping
    closedTex.wrapT = THREE.ClampToEdgeWrapping

    const innerTex = new THREE.CanvasTexture(innerCanvas)
    innerTex.colorSpace = THREE.SRGBColorSpace
    innerTex.anisotropy = maxAnisotropy
    innerTex.wrapS = THREE.RepeatWrapping
    innerTex.wrapT = THREE.ClampToEdgeWrapping

    texturesToDispose.push(baseTex, closedTex, innerTex, normalMap, roughnessMap)
    return { baseTex, closedTex, innerTex, normalMap, roughnessMap }
  }

  // Exact computed u positions for CLOSED motif targets
  const u0Mtn = findClosedUForScreenTarget(0, CLOSED_PHASES[0], -0.24, 1.12)
  const u1Shield = findClosedUForScreenTarget(1, CLOSED_PHASES[1], -0.78, -0.96)
  const u2Wave = findClosedUForScreenTarget(2, CLOSED_PHASES[2], -0.22, -1.24)
  const u3Cubes = findClosedUForScreenTarget(3, CLOSED_PHASES[3], 1.22, -0.35)
  const u3Peak = findClosedUForScreenTarget(3, CLOSED_PHASES[3], -0.10, 1.82)

  let barRot = computeClosedUprightAngle(3, 0.48)
  if (barRot > Math.PI) barRot -= Math.PI * 2

  const bandTextures = [
    buildBandTextures(101, [
      { u: 0.30, rot: 0, fn: motifNeuralNetwork },
      { u: u0Mtn, rot: 0, fn: (ctx) => motifWireframeMountain(ctx, 0.72, false) },
    ]),
    buildBandTextures(202, [
      { u: 0.17, rot: computeClosedUprightAngle(1, 0.17), fn: motifTerminalCode },
      { u: u1Shield, rot: computeClosedUprightAngle(1, u1Shield), fn: motifSecurityShield },
    ]),
    buildBandTextures(303, [
      { u: u2Wave, rot: 0, fn: motifAnomalyWaveform },
      { u: 0.58, rot: 0, fn: motifGaussianDome },
    ]),
    buildBandTextures(404, [
      { u: 0.48, rot: barRot * 0.55, fn: motifBarChart },
      { u: u3Cubes, rot: computeClosedUprightAngle(3, u3Cubes), fn: motifIsometricCubes },
      { u: u3Peak, rot: 0, fn: (ctx) => motifWireframeMountain(ctx, 0.60, true) },
    ]),
  ]

  // Temporary Scratch vectors for evalPoint closure
  const _epCenter = new THREE.Vector3()
  const _epNorm = new THREE.Vector3()

  const bandSurfaceSpecs: ClosedBandSurfaceSpec[] = BAND_FACES.map((_, k) => ({
    uStart: BAND_OPEN_RANGES[k][0],
    uEnd: BAND_OPEN_RANGES[k][1],
    evalPoint: (u, outPos, outNorm) => {
      evalClosedBand(k, u, _epCenter, _epNorm)
      outPos.copy(_epCenter)
      outNorm.copy(_epNorm)
    },
    baseMap: bandTextures[k].baseTex,
    closedMap: bandTextures[k].closedTex,
    normalMap: bandTextures[k].normalMap,
    roughnessMap: bandTextures[k].roughnessMap,
    width: WIDTH,
    thickness: THICKNESS,
    morphT: bandMorphT[k],
    litBlend: bandLitBlend[k],
    texMorph: bandTexMorph[k],
    hoverGlow: bandHover[k],
  }))

  let aspect = 16 / 9
  const cameraZFor = (me: number) => {
    const baseZ = THREE.MathUtils.lerp(9.5, 8.92, me)
    const refAspect = THREE.MathUtils.lerp(1.72, 1.32, me)
    return aspect < refAspect ? baseZ * (refAspect / Math.max(0.55, aspect)) : baseZ
  }
  const computeOpenScale = () => {
    const z0 = cameraZFor(0)
    const visH = 2 * z0 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    return Math.min((OPEN_FIT * visH * aspect) / COMP_W, (OPEN_FIT * visH) / (COMP.y1 - COMP.y0))
  }
  let openScale = computeOpenScale()
  openScaleU.value = openScale
  invOpenScaleU.value = 1 / Math.max(1e-6, openScale)

  const sculptureRoot = new THREE.Group()
  scene.add(sculptureRoot)

  // Open thread loop in reference pixels (joins run behind the ribbons)
  const THREAD_OPEN_PX: [number, number, number][] = [
    [530, 537, -120], [460, 566, -120], [390, 615, -120], [352, 665, -120], [340, 700, -120], [355, 731, -120],
    [420, 756, -120], [530, 757, -120], [660, 728, -120], [740, 692, -130], [800, 645, -160], [840, 612, -160],
    [880, 520, -160], [906, 411, -130], [960, 359, -120], [1050, 294, -120], [1130, 262, -120], [1225, 248, -120],
    [1305, 257, -120], [1380, 285, -130], [1420, 340, -160], [1380, 430, -160], [1250, 480, -160], [1100, 480, -160],
    [950, 480, -160], [800, 470, -160], [650, 490, -160], [560, 520, -140],
  ]
  const threadOpenCurve = new THREE.CatmullRomCurve3(
    THREAD_OPEN_PX.map(([x, y, z]) => new THREE.Vector3(x - COMP_CX, COMP_CY - y, z)),
    true,
    'centripetal',
  )
  const threadClosedQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.34, -0.18, 0.24))
  const evalThreadClosed = (u: number, outPos: THREE.Vector3) => {
    const a = u * Math.PI * 2 + 3.45
    outPos
      .set(Math.cos(a) * 2.62, Math.sin(a) * 2.24, Math.sin(a * 2.0) * 0.22)
      .applyQuaternion(threadClosedQuat)
  }

  const openFrame = createOpenFrame(
    {
      bands: {
        top: bandSurfaceSpecs[0],
        mid: bandSurfaceSpecs[1],
        low: bandSurfaceSpecs[2],
        right: bandSurfaceSpecs[3],
      },
      openScale: openScaleU,
      invOpenScale: invOpenScaleU,
      secFade: bandSecFade,
      rimFade: rimFadeU,
      threadMorph: threadMorphU,
      threadFade: threadFadeU,
      evalThreadOpen: (u, out) => {
        threadOpenCurve.getPointAt(((u % 1) + 1) % 1, out)
      },
      evalThreadClosed,
      beadMorph: beadMorphU,
      beadFade: beadFadeU,
      beadTargetWorld,
      dashFade: dashFadeU,
      lightMode: lightModeU,
    },
    maxAnisotropy,
    smallScreen ? 1.25 : 2,
  )
  openFrame.setLightMode(lightMode)
  sculptureRoot.add(openFrame.group)

  // Band completion meshes ([uStart, uEnd] inner + rims) & GPU extension arms ([uMid-1..uStart] & [uEnd..uMid])
  type BandMeshesEntry = {
    compMesh: THREE.Mesh
    compInnerMat: THREE.MeshStandardMaterial
    compEdgeMat: THREE.MeshStandardMaterial
    leadArmMesh: THREE.Mesh
    trailArmMesh: THREE.Mesh
    armOuterMat: THREE.MeshStandardMaterial
    armInnerMat: THREE.MeshStandardMaterial
    armEdgeMat: THREE.MeshStandardMaterial
  }

  const bandMeshEntries: BandMeshesEntry[] = BAND_FACES.map((faceId, k) => {
    const spec = bandSurfaceSpecs[k]
    const texSet = bandTextures[k]
    const bumpsVec = makeRingBumpsUniform(k)

    const compGeo = createPrimaryCompletionGeometry(spec, openFrame.getFaceGrid(faceId))
    geometriesToDispose.push(compGeo)

    const compInnerMat = new THREE.MeshStandardMaterial({
      map: texSet.innerTex,
      normalMap: texSet.normalMap,
      normalScale: new THREE.Vector2(0.065, 0.065),
      roughnessMap: texSet.roughnessMap,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.FrontSide,
      transparent: true,
      opacity: 0,
    })
    patchCompletionMaterial(compInnerMat, `comp-inner-${k}`, bandMorphT[k], bandLitBlend[k], openScaleU, bandHover[k], lightModeU, true)

    const compEdgeMat = new THREE.MeshStandardMaterial({
      color: 0xeebd8a,
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.FrontSide,
      transparent: true,
      opacity: 0,
    })
    patchCompletionMaterial(compEdgeMat, `comp-edge-${k}`, bandMorphT[k], bandLitBlend[k], openScaleU, bandHover[k], lightModeU, false)

    const compDepthMat = createCompletionDepthMaterial(bandMorphT[k], openScaleU, `${k}`)
    materialsToDispose.push(compInnerMat, compEdgeMat, compDepthMat)

    const compMesh = new THREE.Mesh(compGeo, [compInnerMat, compEdgeMat])
    compMesh.customDepthMaterial = compDepthMat
    compMesh.receiveShadow = true
    compMesh.visible = false
    sculptureRoot.add(compMesh)

    const uCenter = 0.5 * (spec.uStart + spec.uEnd)
    const uBack = uCenter + 0.5
    const leadGeo = createExtensionArmGeometry(
      spec,
      openFrame.getFaceOpenEdge(faceId, 'start'),
      spec.uStart,
      uBack - 1.0,
      'leading',
    )
    const trailGeo = createExtensionArmGeometry(
      spec,
      openFrame.getFaceOpenEdge(faceId, 'end'),
      spec.uEnd,
      uBack,
      'trailing',
    )
    geometriesToDispose.push(leadGeo, trailGeo)

    const armOuterMat = new THREE.MeshStandardMaterial({
      map: texSet.baseTex,
      normalMap: texSet.normalMap,
      normalScale: new THREE.Vector2(0.075, 0.075),
      roughnessMap: texSet.roughnessMap,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.FrontSide,
      transparent: true,
      opacity: 0,
    })
    patchExtensionArmMaterial(
      armOuterMat,
      `arm-outer-${k}`,
      k,
      bumpsVec,
      bandMorphT[k],
      bandLitBlend[k],
      bandTexMorph[k],
      openScaleU,
      texSet.closedTex,
      bandHover[k],
      lightModeU,
      false,
    )

    const armInnerMat = new THREE.MeshStandardMaterial({
      map: texSet.innerTex,
      normalMap: texSet.normalMap,
      normalScale: new THREE.Vector2(0.065, 0.065),
      roughnessMap: texSet.roughnessMap,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.FrontSide,
      transparent: true,
      opacity: 0,
    })
    patchExtensionArmMaterial(
      armInnerMat,
      `arm-inner-${k}`,
      k,
      bumpsVec,
      bandMorphT[k],
      bandLitBlend[k],
      bandTexMorph[k],
      openScaleU,
      null,
      bandHover[k],
      lightModeU,
      true,
    )

    const armEdgeMat = new THREE.MeshStandardMaterial({
      color: 0xeebd8a,
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.FrontSide,
      transparent: true,
      opacity: 0,
    })
    patchExtensionArmMaterial(
      armEdgeMat,
      `arm-edge-${k}`,
      k,
      bumpsVec,
      bandMorphT[k],
      bandLitBlend[k],
      bandTexMorph[k],
      openScaleU,
      null,
      bandHover[k],
      lightModeU,
      false,
    )

    const armDepthMat = createArmDepthMaterial(k, bumpsVec, bandMorphT[k], openScaleU)
    materialsToDispose.push(armOuterMat, armInnerMat, armEdgeMat, armDepthMat)

    const armMats = [armOuterMat, armInnerMat, armEdgeMat]
    const leadArmMesh = new THREE.Mesh(leadGeo, armMats)
    leadArmMesh.customDepthMaterial = armDepthMat
    leadArmMesh.receiveShadow = true
    leadArmMesh.visible = false

    const trailArmMesh = new THREE.Mesh(trailGeo, armMats)
    trailArmMesh.customDepthMaterial = armDepthMat
    trailArmMesh.receiveShadow = true
    trailArmMesh.visible = false

    sculptureRoot.add(leadArmMesh, trailArmMesh)

    return {
      compMesh,
      compInnerMat,
      compEdgeMat,
      leadArmMesh,
      trailArmMesh,
      armOuterMat,
      armInnerMat,
      armEdgeMat,
    }
  })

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

  // GPU-morphed Vermilion Orbital Thread & Warm Ivory Pearls
  const { geom: threadGeo, openSamples: threadOpenSamples, closedSamples: threadClosedSamples } =
    createGpuRedThreadGeometry(
      (u, out) => threadOpenCurve.getPointAt(u, out),
      evalThreadClosed,
    )
  const threadMat = new THREE.MeshStandardMaterial({
    color: 0xe2161f,
    emissive: 0x4a0408,
    emissiveIntensity: 1.0,
    roughness: 0.28,
    metalness: 0.1,
    transparent: true,
    opacity: 0,
  })
  const threadDepthMat = patchRedThreadMaterial(threadMat, threadMorphU, openScaleU)
  const threadMesh = new THREE.Mesh(threadGeo, threadMat)
  threadMesh.customDepthMaterial = threadDepthMat
  threadMesh.visible = false
  sculptureRoot.add(threadMesh)
  geometriesToDispose.push(threadGeo)
  materialsToDispose.push(threadMat, threadDepthMat)

  const pearlGeo = new THREE.SphereGeometry(0.12, 24, 24)
  geometriesToDispose.push(pearlGeo)
  const pearlBaseOffsets = [0.0, 0.38]
  const pearls = pearlBaseOffsets.map(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf0dcbc,
      emissive: 0x2a1e14,
      emissiveIntensity: 1.0,
      roughness: 0.24,
      metalness: 0.05,
      transparent: true,
      opacity: 0,
    })
    materialsToDispose.push(mat)
    const m = new THREE.Mesh(pearlGeo, mat)
    m.visible = false
    sculptureRoot.add(m)
    return m
  })

  const draftingGroup = new THREE.Group()
  sculptureRoot.add(draftingGroup)

  const dashedMat = new THREE.LineDashedMaterial({
    color: lightMode ? 0x101c35 : 0xffffff,
    transparent: true,
    opacity: 0,
    dashSize: 0.04,
    gapSize: 0.08,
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

  const guideArc1 = createDashedArc(1.72, 1.16, 0.32, 2.75, new THREE.Euler(0.06, -0.06, 0.02))
  guideArc1.position.set(0.32, 0.72, -0.10)
  const guideArc2 = createDashedArc(2.50, 1.68, -1.35, 0.20, new THREE.Euler(-0.10, 0.10, -0.04))
  guideArc2.position.set(1.94, -0.04, 0.05)
  draftingGroup.add(guideArc1, guideArc2)

  const crossMat = new THREE.LineBasicMaterial({
    color: lightMode ? 0x101c35 : 0xe8decc,
    transparent: true,
    opacity: 0.85,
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

  let lightBase = lightMode

  // Soft elliptical contact shadow under sculpture in Light Mode only (never visible in Dark Mode)
  const contactCanvas = document.createElement('canvas')
  contactCanvas.width = 256
  contactCanvas.height = 128
  const cCtx = contactCanvas.getContext('2d')!
  const cGrad = cCtx.createRadialGradient(128, 64, 6, 128, 64, 124)
  cGrad.addColorStop(0, 'rgba(58, 42, 28, 0.22)')
  cGrad.addColorStop(0.55, 'rgba(68, 48, 32, 0.09)')
  cGrad.addColorStop(1, 'rgba(68, 48, 32, 0)')
  cCtx.fillStyle = cGrad
  cCtx.fillRect(0, 0, 256, 128)
  const contactTex = new THREE.CanvasTexture(contactCanvas)
  texturesToDispose.push(contactTex)
  const contactGeo = new THREE.PlaneGeometry(7.2, 3.2)
  const contactMat = new THREE.MeshBasicMaterial({
    map: contactTex,
    transparent: true,
    opacity: lightMode ? 1 : 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  geometriesToDispose.push(contactGeo)
  materialsToDispose.push(contactMat)
  const contactShadowMesh = new THREE.Mesh(contactGeo, contactMat)
  contactShadowMesh.rotation.x = -Math.PI * 0.44
  contactShadowMesh.position.set(0.15, -1.58, -0.45)
  contactShadowMesh.visible = lightMode
  scene.add(contactShadowMesh)

  // Precomputed open face centerlines (in open px space) for accurate CPU hover projection across all poses
  const openCenterLines: THREE.Vector3[][] = BAND_FACES.map((fid) => {
    const g = openFrame.getFaceGrid(fid)
    const pts: THREE.Vector3[] = []
    const steps = 20
    for (let s = 0; s <= steps; s++) {
      const idx = Math.round((s / steps) * (g.T.length - 1))
      const [tx, ty] = g.T[idx]
      const [bx, by] = g.B[idx]
      const uz = g.z[0] + (g.z[1] - g.z[0]) * (s / steps)
      pts.push(new THREE.Vector3((tx + bx) * 0.5, (ty + by) * 0.5, uz))
    }
    return pts
  })
  const _hoverOpenPt = new THREE.Vector3()
  const _hoverClosedPt = new THREE.Vector3()
  const _hoverNormTmp = new THREE.Vector3()
  const _hoverProj = new THREE.Vector3()
  let lastHoverElapsed = 0

  const applyLightModeSettings = (light: boolean) => {
    lightModeU.value = light ? 1 : 0
    if (light) {
      hemiLight.color.setHex(0xfffaf2)
      hemiLight.groundColor.setHex(0xe5ceb5)
      hemiLight.intensity = 1.05
      keyLight.color.setHex(0xfff5e8)
      keyLight.intensity = 2.15
      rimLight.color.setHex(0xffe9ce)
      rimLight.intensity = 1.15
      bounceLight.color.setHex(0xf2c69c)
      bounceLight.intensity = 1.28
      contourLight.color.setHex(0xfff2e0)
      contourLight.intensity = 0.55
      threadMat.color.setHex(0xd8221e)
      threadMat.emissive.setHex(0x55100c)
    } else {
      hemiLight.color.setHex(0xffe4c2)
      hemiLight.groundColor.setHex(0x090502)
      hemiLight.intensity = 0.14
      keyLight.color.setHex(0xfff0dc)
      keyLight.intensity = 3.4
      rimLight.color.setHex(0xffe0b5)
      rimLight.intensity = 1.45
      bounceLight.color.setHex(0xc95f20)
      bounceLight.intensity = 0.85
      contourLight.color.setHex(0xffd9b0)
      contourLight.intensity = 0.22
      threadMat.color.setHex(0xe2161f)
      threadMat.emissive.setHex(0x4a0408)
    }
    contactShadowMesh.visible = light
  }
  applyLightModeSettings(lightMode)
  const crosshairSpecs = [
    { openPos: [-1.06, 1.48, 0.10], closedPos: [-2.85, 1.65, 0.15], size: 0.13 },
    { openPos: [-2.82, -0.36, 0.10], closedPos: [-2.95, -0.35, -0.15], size: 0.11 },
    { openPos: [4.68, 0.36, 0.15], closedPos: [3.05, 0.42, -0.20], size: 0.13 },
    { openPos: [2.45, -1.65, 0.20], closedPos: [2.75, -1.65, 0.20], size: 0.11 },
  ]

  const crosshairs = crosshairSpecs.map((spec) => {
    const c = createCrosshair(spec.size)
    c.userData.openPos = new THREE.Vector3(...spec.openPos)
    c.userData.closedPos = new THREE.Vector3(...spec.closedPos)
    c.position.copy(c.userData.openPos)
    draftingGroup.add(c)
    return c
  })

  const _beadOpenWorld = new THREE.Vector3()
  const _pearlOnThread = new THREE.Vector3()

  const resize = (width: number, height: number) => {
    const w = Math.max(1, width)
    const h = Math.max(1, height)
    aspect = w / h
    openScale = computeOpenScale()
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
  }

  const setLightMode = (light: boolean) => {
    dashedMat.color.setHex(light ? 0x101c35 : 0xffffff)
    dashedMat.opacity = light ? 0.34 : 0.38
    crossMat.color.setHex(light ? 0x101c35 : 0xe8decc)
    openFrame.setLightMode(light)
    lightBase = light
    applyLightModeSettings(light)
    if (!transparent) {
      scene.background = new THREE.Color(light ? 0xf7f5f1 : 0x000000)
    }
  }

  const setMatAlpha = (mat: THREE.Material, alpha: number) => {
    mat.opacity = alpha
    const needAlpha = alpha < 0.995
    mat.transparent = needAlpha
    mat.depthWrite = !needAlpha
  }

  const renderFrame = (
    progress: number,
    elapsed: number,
    pointerX: number,
    pointerY: number,
    offsetX = 0,
    reducedMotion = false,
    rayNdcX?: number,
    rayNdcY?: number,
    pointerOverCanvas = false,
  ) => {
    const p = Math.max(0, Math.min(1, progress))
    if (p > 0.001 && !warmedUp) {
      warmUp()
    }
    const morphEase = smoothstep(0.0, 1.0, p)

    const zNow = cameraZFor(morphEase)
    const sNow = openScale * (zNow / cameraZFor(0))
    openFrame.group.scale.setScalar(sNow)
    openScaleU.value = sNow
    invOpenScaleU.value = 1 / Math.max(1e-6, sNow)

    // Per-band stagger, shading blend, motif crossfade, inner/rim & arm growth
    for (let k = 0; k < 4; k++) {
      const stagger = BAND_STAGGER[k]
      const t = smoothstep(stagger, stagger + 0.85, p)
      bandMorphT[k].value = t
      bandLitBlend[k].value = smoothstep(0.05, 0.42, t)
      bandTexMorph[k].value = smoothstep(0.22, 0.72, t)
      bandSecFade[k].value = 1.0 - smoothstep(0.14, 0.44, t)

      const cAlpha = smoothstep(0.06, 0.36, t)
      bandCompAlpha[k].value = cAlpha
      const aAlpha = smoothstep(0.24, 0.40, t)
      bandArmAlpha[k].value = aAlpha

      const entry = bandMeshEntries[k]
      entry.compMesh.visible = cAlpha > 0.004
      if (entry.compMesh.visible) {
        setMatAlpha(entry.compInnerMat, cAlpha)
        setMatAlpha(entry.compEdgeMat, cAlpha)
        entry.compMesh.castShadow = cAlpha > 0.3
      }

      const armVisible = t > 0.23 && aAlpha > 0.004
      entry.leadArmMesh.visible = armVisible
      entry.trailArmMesh.visible = armVisible
      if (armVisible) {
        setMatAlpha(entry.armOuterMat, aAlpha)
        setMatAlpha(entry.armInnerMat, aAlpha)
        setMatAlpha(entry.armEdgeMat, aAlpha)
        const armCast = aAlpha > 0.3
        entry.leadArmMesh.castShadow = armCast
        entry.trailArmMesh.castShadow = armCast
      }
    }

    rimFadeU.value = 1.0 - smoothstep(0.02, 0.16, p)

    const threadT = smoothstep(0.0, 1.0, p)
    threadMorphU.value = threadT
    const threadHandoff = smoothstep(0.02, 0.20, p)
    threadFadeU.value = 1.0 - smoothstep(0.10, 0.24, p)
    threadMesh.visible = threadHandoff > 0.004
    if (threadMesh.visible) {
      setMatAlpha(threadMat, threadHandoff)
      threadMesh.castShadow = threadHandoff > 0.3
    }

    const dashHandoff = smoothstep(0.02, 0.25, p)
    dashFadeU.value = 1.0 - dashHandoff
    const closedDashAlpha = (lightBase ? 0.34 : 0.38) * dashHandoff
    dashedMat.opacity = closedDashAlpha
    guideArc1.visible = closedDashAlpha > 0.002
    guideArc2.visible = closedDashAlpha > 0.002

    const coreEase = smoothstep(0.42, 0.92, p)
    coreGroup.visible = coreEase > 0.004
    coreGroup.scale.setScalar(THREE.MathUtils.lerp(0.01, 1.0, coreEase))
    coreOrbMat.opacity = coreEase * 0.98
    coreWireMat.opacity = coreEase * 0.58
    coreWire.rotation.y = elapsed * 0.12
    coreWire.rotation.x = 0.16

    const safeElapsed = Math.max(0, elapsed)
    const pearlSpeed = 0.03 * morphEase
    const beadHandoff = smoothstep(0.02, 0.22, p)
    const pearl0Blend = smoothstep(0.0, 0.55, p)
    const extraPearlScale = smoothstep(0.25, 0.85, p)

    const u0 = (((pearlBaseOffsets[0] + safeElapsed * pearlSpeed) % 1) + 1) % 1
    sampleThreadCenter(threadOpenSamples, threadClosedSamples, u0, threadT, sNow, _pearlOnThread)
    const [bx, by] = openFrame.toLocal(OPEN_BEAD[0], OPEN_BEAD[1])
    _beadOpenWorld.set(bx * sNow, by * sNow, 20 * sNow)
    beadTargetWorld.copy(_pearlOnThread)

    beadMorphU.value = pearl0Blend
    beadFadeU.value = beadHandoff < 0.999 ? 1.0 : 0.0

    pearls[0].position.lerpVectors(_beadOpenWorld, _pearlOnThread, pearl0Blend)
    pearls[0].scale.setScalar(THREE.MathUtils.lerp((15.6 * sNow) / 0.12, 1.0, pearl0Blend))
    pearls[0].visible = beadHandoff > 0.004
    if (pearls[0].visible) {
      setMatAlpha(pearls[0].material, beadHandoff)
      pearls[0].castShadow = beadHandoff > 0.3
    }

    const u1 = (((pearlBaseOffsets[1] + safeElapsed * pearlSpeed) % 1) + 1) % 1
    sampleThreadCenter(threadOpenSamples, threadClosedSamples, u1, threadT, sNow, pearls[1].position)
    pearls[1].visible = extraPearlScale > 0.01
    pearls[1].scale.setScalar(THREE.MathUtils.lerp(0.01, 0.86, extraPearlScale))
    if (pearls[1].visible) {
      setMatAlpha(pearls[1].material, extraPearlScale)
      pearls[1].castShadow = extraPearlScale > 0.3
    }

    openFrame.syncStates()

    sculptureRoot.position.x = offsetX
    sculptureRoot.position.y = reducedMotion ? 0 : Math.sin(safeElapsed * 0.72) * 0.045

    if (lightBase) {
      contactShadowMesh.position.set(offsetX + 0.12, THREE.MathUtils.lerp(-1.56, -2.28, morphEase), -0.45)
      contactShadowMesh.scale.setScalar(THREE.MathUtils.lerp(1.06, 0.88, morphEase))
      contactMat.opacity = THREE.MathUtils.lerp(0.85, 0.96, morphEase)
    }

    camera.position.set(0, 0.02, zNow)
    camera.lookAt(0, 0, 0)

    const maxTilt = THREE.MathUtils.degToRad(5.0)
    sculptureRoot.rotation.y = reducedMotion ? 0 : pointerX * maxTilt + Math.sin(elapsed * 0.22) * 0.022
    sculptureRoot.rotation.x = reducedMotion ? 0 : pointerY * maxTilt + Math.cos(elapsed * 0.18) * 0.016

    // Hover golden rim-light hit detection across open, morphing, and closed ribbons
    const hDt = Math.min(0.05, Math.max(0.001, elapsed - lastHoverElapsed))
    lastHoverElapsed = elapsed
    const hAlpha = 1 - Math.exp(-11 * hDt)
    let bestHoverBand = -1
    if (pointerOverCanvas && !reducedMotion && rayNdcX !== undefined && rayNdcY !== undefined) {
      sculptureRoot.updateMatrixWorld(true)
      camera.updateMatrixWorld()
      let bestZ = Infinity
      for (let k = 0; k < 4; k++) {
        const t = bandMorphT[k].value
        const spec = bandSurfaceSpecs[k]
        const pts = openCenterLines[k]
        for (let i = 0; i < pts.length; i++) {
          const uf = i / (pts.length - 1)
          const uRing = spec.uStart + (spec.uEnd - spec.uStart) * uf
          _hoverOpenPt.copy(pts[i]).multiplyScalar(sNow)
          spec.evalPoint(uRing, _hoverClosedPt, _hoverNormTmp)
          _hoverProj.lerpVectors(_hoverOpenPt, _hoverClosedPt, t)
          _hoverProj.applyMatrix4(sculptureRoot.matrixWorld)
          _hoverProj.project(camera)
          const dSq = (_hoverProj.x - rayNdcX) ** 2 + ((_hoverProj.y - rayNdcY) * (1 / aspect)) ** 2
          if (dSq < 0.024 && _hoverProj.z < bestZ) {
            bestZ = _hoverProj.z
            bestHoverBand = k
          }
        }
        if (t > 0.28) {
          for (let j = 0; j < 20; j++) {
            const uArm = (j / 20 + spec.uEnd) % 1
            spec.evalPoint(uArm, _hoverClosedPt, _hoverNormTmp)
            _hoverProj.copy(_hoverClosedPt).applyMatrix4(sculptureRoot.matrixWorld).project(camera)
            const dSq = (_hoverProj.x - rayNdcX) ** 2 + ((_hoverProj.y - rayNdcY) * (1 / aspect)) ** 2
            if (dSq < 0.022 && _hoverProj.z < bestZ) {
              bestZ = _hoverProj.z
              bestHoverBand = k
            }
          }
        }
      }
    }
    for (let k = 0; k < 4; k++) {
      const targetH = k === bestHoverBand ? 1 : 0
      bandHover[k].value += (targetH - bandHover[k].value) * hAlpha
      if (Math.abs(targetH - bandHover[k].value) < 0.002) bandHover[k].value = targetH
    }

    guideArc1.position.set(
      THREE.MathUtils.lerp(0.32, 0, morphEase),
      THREE.MathUtils.lerp(0.72, 0, morphEase),
      THREE.MathUtils.lerp(-0.10, 0, morphEase),
    )
    guideArc1.scale.setScalar(THREE.MathUtils.lerp(1.0, 1.85, morphEase))
    guideArc2.position.set(
      THREE.MathUtils.lerp(1.94, 0, morphEase),
      THREE.MathUtils.lerp(-0.04, 0, morphEase),
      THREE.MathUtils.lerp(0.05, 0, morphEase),
    )
    guideArc2.scale.setScalar(THREE.MathUtils.lerp(1.0, 1.40, morphEase))
    if (!reducedMotion) {
      guideArc1.rotation.z = 0.02 + elapsed * 0.01
      guideArc2.rotation.z = -0.04 - elapsed * 0.008
    }

    crosshairs.forEach((c, idx) => {
      const depth = (idx % 2 === 0 ? 1 : -1) * 0.08
      if (idx < OPEN_CROSSES.length) {
        const [lx, ly] = openFrame.toLocal(OPEN_CROSSES[idx][0], OPEN_CROSSES[idx][1])
        c.userData.openPos.set(lx * sNow, ly * sNow, 0.3)
      }
      c.position.lerpVectors(c.userData.openPos, c.userData.closedPos, morphEase)
      c.position.x += pointerX * depth
      c.position.y -= pointerY * depth
      if (idx === 3) {
        c.visible = morphEase > 0.25
      }
    })

    renderer.render(scene, camera)
  }

  let warmedUp = false
  const warmUp = () => {
    if (warmedUp) return
    warmedUp = true
    bandMeshEntries.forEach((e) => {
      e.compMesh.visible = true
      e.leadArmMesh.visible = true
      e.trailArmMesh.visible = true
    })
    threadMesh.visible = true
    pearls.forEach((p) => (p.visible = true))
    coreGroup.visible = true
    renderer.compile(scene, camera)
    bandMeshEntries.forEach((e) => {
      e.compMesh.visible = false
      e.leadArmMesh.visible = false
      e.trailArmMesh.visible = false
    })
    threadMesh.visible = false
    pearls.forEach((p) => (p.visible = false))
    coreGroup.visible = false
  }

  return {
    domElement: renderer.domElement,
    resize,
    setLightMode,
    warmUp,
    renderFrame,
    dispose() {
      sculptureRoot.remove(openFrame.group)
      openFrame.dispose()
      geometriesToDispose.forEach((g) => g.dispose())
      texturesToDispose.forEach((t) => t.dispose())
      materialsToDispose.forEach((m) => m.dispose())
      renderer.dispose()
    },
  }
}