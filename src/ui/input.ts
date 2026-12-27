import type { App } from '../app.ts'
import type { BodyId } from '../data/bodies.ts'
import { DRAG } from '../view/camera.ts'
import type { Drawn } from '../view/stage.ts'

/** Mouse, touch and trackpad on the picture itself. */
export function pointer(app: App, canvas: HTMLCanvasElement, nameAt: (x: number, y: number) => BodyId | null) {
  const { stage } = app
  const { rig } = stage
  const down = new Map<number, { x: number; y: number }>()
  const under = (x: number, y: number, near: number) => nameAt(x, y) ?? worldAt(app, { near, large: 40, close: 5 }, (d) => ({ away: Math.hypot(d.x - x, d.y - y), radius: d.pixels }))
  let moved = 0, spread = 0
  let trail: { t: number; dx: number; dy: number }[] = []
  /** radians per pixel */
  const grip = () => DRAG / stage.height

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId)
    down.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (down.size === 1) moved = 0
    trail = []
    spread = 0
    rig.hold(true)
  })
  canvas.addEventListener('pointermove', (e) => {
    const p = down.get(e.pointerId)
    if (!p) {
      if (e.pointerType === 'mouse') stage.hovered = under(e.clientX, e.clientY, 10)
      canvas.style.cursor = stage.hovered ? 'pointer' : 'grab'
      return
    }
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y]
    p.x = e.clientX
    p.y = e.clientY
    if (down.size === 1) {
      moved += Math.hypot(dx, dy)
      if (moved > 5) canvas.style.cursor = 'grabbing'
      rig.turn(dx * grip(), dy * grip())
      trail.push({ t: e.timeStamp, dx, dy })
      if (trail.length > 12) trail.shift()
    } else {
      moved = 99
      const [a, b] = [...down.values()]
      const now = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      if (spread) rig.zoom(spread / now)
      spread = now
    }
  })
  const up = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return
    spread = 0
    if (down.size) return
    const recent = trail.filter((s) => e.timeStamp - s.t < 90)
    const span = recent.length > 1 ? Math.max(16, e.timeStamp - recent[0]!.t) / 1000 : 0
    const sum = (k: 'dx' | 'dy') => recent.reduce((total, s) => total + s[k], 0)
    rig.release(span ? (sum('dx') / span) * grip() : 0, span ? (sum('dy') / span) * grip() : 0)
    canvas.style.cursor = ''
    if (moved <= 5 && e.type === 'pointerup') {
      const id = under(e.clientX, e.clientY, e.pointerType === 'mouse' ? 10 : 22)
      if (id && (id !== app.focus || app.wide)) void app.visit(id)
    }
  }
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('pointerleave', () => (stage.hovered = null))
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault()
    const pixels = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1)
    rig.zoom(Math.exp(Math.max(-240, Math.min(240, pixels)) * (e.ctrlKey ? 0.009 : 0.0016)))
  }, { passive: false })
}

/**
 * The world being pointed at: `aim` says by how much one points past its middle, and its radius in the same measure. One may
 * be `near` it, but only `close` if there is a `large` one behind it.
 */
export function worldAt(app: App, slack: { near: number; large: number; close: number }, aim: (d: Drawn) => { away: number; radius: number }): BodyId | null {
  const { stage } = app
  let under: { id: BodyId; radius: number } | null = null
  let near: { id: BodyId; past: number } | null = null
  for (const d of stage.drawn) {
    if (!d.visible || (d.body.parent && !stage.isOpen(d.body.parent))) continue
    const { away, radius } = aim(d), past = away - radius
    if (past <= 0) {
      if (!under || radius < under.radius) under = { id: d.body.id, radius }
    } else if (past < slack.near && (!near || past < near.past)) near = { id: d.body.id, past }
  }
  // a tiny moon in front of a large planet can still be picked, by pointing right at it
  return near && (!under || (under.radius > slack.large && near.past < slack.close)) ? near.id : (under?.id ?? null)
}

const NUMBERS: BodyId[] = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']

export interface KeyHooks {
  find: () => void
  quiet: () => void
  menuKey: (key: string) => boolean
}

export function keyboard(app: App, hooks: KeyHooks) {
  const { rig } = app.stage
  // someone who clicks with a mouse expects the space bar to pause, not to press that button again
  document.addEventListener('click', (e) => {
    if (e.detail > 0) (e.target as HTMLElement).closest<HTMLElement>('button, input[type=range]')?.blur()
  })
  document.addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || el.matches('input[type=search], input[type=datetime-local]')) return
    const key = e.key.toLowerCase()
    if (el.matches('input[type=range]') && /^(arrow|home|end|page)/.test(key)) return // sliders have their own use for these
    if (key === ' ' && !el.matches('button, input[type=checkbox]')) app.pause()
    else if (key === ',' || key === '.') app.shift(key === '.' ? 1 : -1)
    else if (key === '[' || key === ']') app.neighbour(key === ']' ? 1 : -1)
    else if (/^[0-9]$/.test(key)) void app.visit(NUMBERS[Number(key)]!)
    else if (key === '/') hooks.find()
    else if (key === 'h') hooks.quiet()
    else if (key === 't') app.tour(!app.touring)
    else if (key === 'escape' && document.body.hasAttribute('data-quiet')) hooks.quiet()
    else if (key === 'escape' && app.aiming) void app.aim(null)
    else if (key === 'enter' && app.aiming && !el.matches('button')) app.toss()
    else if (key === 'home' || (key === 'escape' && !document.querySelector(':popover-open'))) void (app.telescope ? app.visit(app.focus) : app.overview(app.wide ? app.clock.gear : undefined))
    else if (key === '+' || key === '=') rig.zoom(0.85)
    else if (key === '-') rig.zoom(1.18)
    else if (key.startsWith('arrow')) rig.turn(key === 'arrowleft' ? 0.09 : key === 'arrowright' ? -0.09 : 0, key === 'arrowup' ? 0.07 : key === 'arrowdown' ? -0.07 : 0)
    else if (!hooks.menuKey(key)) return
    e.preventDefault()
  })
}
