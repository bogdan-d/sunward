import type { Vector3 } from 'three'
import { lensRadius } from './accretion.ts'
import { isHole } from './experiment.ts'
import { LIGHT_SPEED as C } from './relativity.ts'
import type { State, World } from './world.ts'

/** Navigation keeps clear of the apparent lens. Actual collisions still use the event horizon. */
export const approachRadius = ({ body }: State) => isHole(body) ? Math.max(100 * body.radius, lensRadius(body.radius)) : body.radius

export function arrivalRange(s: State, multiple = 3.05) {
  const b = s.body
  if (b.kind === 'craft') return Math.max(0.035, b.radius * 8)
  const r = approachRadius(s)
  // Resolve compact remnant orbits even at 100× (at most 0.1 radian per ten-second step).
  const resolved = Math.cbrt((b.gm ?? 0) * 10000)
  return Math.max(resolved, r + 0.1, r * (b.id === 'saturn' ? 4.4 : multiple))
}

export const warpSpeed = (km: number) => km < C * 0.01 ? Math.round(km).toLocaleString('en') + ' km/s' : +(km / C).toPrecision(3) + ' c'

/** Warp translates the ship along its bow, separately from its Newtonian momentum.
 * The proximity cap limits how much of the remaining clearance one frame can consume. */
export class WarpDrive {
  active = false
  slowing = false
  level = 90
  speed = 0
  limitedBy: State | null = null
  droppedAt: State | null = null
  private notice = 0
  private remaining = 0

  get requested() {
    return 10 * (C * 100) ** (this.level / 100)
  }

  adjust(amount: number) {
    this.level = Math.max(0, Math.min(100, this.level + amount))
  }

  tick(dt: number) {
    if (this.droppedAt && (this.notice -= dt) <= 0) this.droppedAt = null
  }

  toggle() {
    if (this.active) {
      this.slowing = true
      this.remaining = 0.4
    } else {
      this.droppedAt = null
      this.active = true
    }
  }

  cut() {
    this.active = this.slowing = false
    this.speed = 0
    this.limitedBy = this.droppedAt = null
  }

  advance(world: World, at: Vector3, ahead: Vector3, dt: number, limit = Infinity) {
    if (!this.active) return 0
    let cap = limit
    this.limitedBy = null
    for (const s of world.states) {
      const { body, position } = s
      if (!s.exists || body.kind === 'craft') continue
      const range = at.distanceTo(position)
      const closing = (position.x - at.x) * ahead.x + (position.y - at.y) * ahead.y + (position.z - at.z) * ahead.z
      const radius = approachRadius(s)
      const gap = Math.max(0, range - radius)
      if (closing > 0 && gap < Math.max(2, 0.6 * radius)) {
        this.cut()
        this.droppedAt = s
        this.notice = 3
        return 0
      }
      // A ship already down in the gravity well can still warp outwards.
      const limit = Math.max(closing > 0 ? 0 : 1, gap * 1.25)
      if (limit < cap) {
        cap = limit
        this.limitedBy = s
      }
    }
    const before = this.speed, requested = this.requested
    if (requested <= cap) this.limitedBy = null
    if (this.slowing) {
      this.speed *= Math.max(0, 1 - dt / this.remaining)
      this.remaining -= dt
      if (this.remaining <= 0) this.cut()
    } else {
      this.speed += (Math.min(requested, cap) - this.speed) * (1 - Math.exp(-3.2 * dt))
    }
    // Throttle changes ease, but a newly encountered obstruction overrides the ramp.
    this.speed = Math.min(this.speed, cap)
    return Math.min(cap, (before + this.speed) / 2) * dt
  }
}
