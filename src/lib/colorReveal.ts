// src/lib/colorReveal.ts
// Soft circular "lens" that follows the mouse over a host element.
// It only sets three CSS variables (--rx, --ry, --rr) on the layer; the CSS mask does the rest.
// The loop runs only while something is moving, so idle cost is zero.

export type ColorRevealOptions = {
  radius?: number // lens radius in px when the mouse is inside
  follow?: number // 0..1, how quickly the lens catches up with the mouse
}

let lastMouseX = -9999
let lastMouseY = -9999
let mouseTrackingBound = false

function ensureGlobalPointerTracking() {
  if (mouseTrackingBound || typeof window === 'undefined') return
  mouseTrackingBound = true
  window.addEventListener(
    'pointermove',
    (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      lastMouseX = e.clientX
      lastMouseY = e.clientY
    },
    { passive: true },
  )
}

ensureGlobalPointerTracking()

export function createColorReveal(host: HTMLElement, layer: HTMLElement, opts: ColorRevealOptions = {}): () => void {
  const R = opts.radius ?? 145
  const follow = opts.follow ?? 0.22
  let tx = -9999
  let ty = -9999
  let x = -9999
  let y = -9999
  let r = 0
  let tr = 0
  let raf = 0

  const apply = () => {
    layer.style.setProperty('--rx', `${x.toFixed(1)}px`)
    layer.style.setProperty('--ry', `${y.toFixed(1)}px`)
    layer.style.setProperty('--rr', `${r.toFixed(1)}px`)
  }

  const frame = () => {
    raf = 0
    x += (tx - x) * follow
    y += (ty - y) * follow
    r += (tr - r) * 0.14
    if (r < 0.4 && tr === 0) r = 0
    apply()
    if (Math.abs(tx - x) > 0.3 || Math.abs(ty - y) > 0.3 || Math.abs(tr - r) > 0.3) raf = requestAnimationFrame(frame)
  }
  const kick = () => {
    if (!raf) raf = requestAnimationFrame(frame)
  }

  const updateFromClient = (clientX: number, clientY: number, snap: boolean) => {
    const b = host.getBoundingClientRect()
    const scaleX = b.width > 1 && host.offsetWidth > 1 ? host.offsetWidth / b.width : 1
    const scaleY = b.height > 1 && host.offsetHeight > 1 ? host.offsetHeight / b.height : 1
    const lx = (clientX - b.left) * scaleX
    const ly = (clientY - b.top) * scaleY
    const inside = lx >= -24 && ly >= -24 && lx <= (host.offsetWidth || b.width) + 24 && ly <= (host.offsetHeight || b.height) + 24
    if (inside) {
      if (snap || x < -9000) {
        x = lx
        y = ly
      }
      tx = lx
      ty = ly
      tr = R * scaleX
      if (snap) {
        r = tr
        apply()
        return
      }
    } else {
      tr = 0
      if (snap) return
    }
    kick()
  }

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    lastMouseX = e.clientX
    lastMouseY = e.clientY
    updateFromClient(e.clientX, e.clientY, false)
  }
  const onLeave = () => {
    tr = 0
    kick()
  }

  if (lastMouseX > -9000) {
    updateFromClient(lastMouseX, lastMouseY, true)
  }

  window.addEventListener('pointermove', onMove, { passive: true })
  document.addEventListener('pointerleave', onLeave)
  return () => {
    window.removeEventListener('pointermove', onMove)
    document.removeEventListener('pointerleave', onLeave)
    if (raf) cancelAnimationFrame(raf)
    layer.style.removeProperty('--rx')
    layer.style.removeProperty('--ry')
    layer.style.removeProperty('--rr')
  }
}
