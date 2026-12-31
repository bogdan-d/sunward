import { Vector3 } from 'three'
import type { Interior } from './interior.ts'
import { HATCH } from './plating.ts'

export const collar = new Vector3(0, .32, HATCH)

const radius = .64
const normal = new Vector3(), along = new Vector3(), sample = new Vector3()
const centred = (p: Vector3) => Math.abs(p.x) <= .64 && Math.abs(p.y) <= .81

/** The collar is the one open passage through the plating. */
function doorway(p: Vector3) {
  return p.z < HATCH + 1.5 && p.z > HATCH - 1.05 && centred(p)
}

function clear(a: Vector3, b: Vector3, v: Interior) {
  const size = a.distanceTo(b)
  if (size < .24) return true
  along.subVectors(b, a).divideScalar(size)
  // Leave enough clearance for the returning pilot, not just the cable.
  for (let d = .12; d < size - .06;) {
    sample.copy(a).addScaledVector(along, d)
    const gap = v.clearance(sample) - .51
    if (gap < 0) return false
    d += Math.max(.12, gap * .8)
  }
  return true
}

/** Bend the line at the last clear position. Remove a bend as soon as the
 * previous guide has line of sight again, including while winching home. */
export class Tether {
  constructor(private readonly cabin: Interior) {}
  readonly guide = new Vector3(0, .32, HATCH - 1.4)
  readonly path = [this.guide]
  private used = 1.4
  get last() { return this.path[this.path.length - 1]! }

  reset() {
    this.path.length = 1
    this.used = 1.4
  }

  span(p: Vector3) {
    return doorway(p) ? p.distanceTo(collar) : this.used + this.last.distanceTo(p)
  }

  resolve(p: Vector3, from: Vector3, velocity: Vector3, length: number, rate: number, returning: boolean) {
    if (doorway(from) && p.z > HATCH - 1.05) {
      if (Math.abs(p.x) > .64) { p.x = Math.sign(p.x) * .64; velocity.x = 0 }
      if (Math.abs(p.y) > .81) { p.y = Math.sign(p.y) * .81; velocity.y = 0 }
    }
    if (doorway(p)) { this.reset(); return p.z >= HATCH - .001 && velocity.z > 0 }

    // Drifting ice can overtake a guide point while the line is wrapped around it.
    if (this.cabin.ship.ice && this.path.length > 1) {
      this.used = 1.4
      for (let i = 1; i < this.path.length; i++) {
        const bend = this.path[i]!
        const gap = this.cabin.clearance(bend, normal)
        if (gap < radius) bend.addScaledVector(normal, radius - gap)
        this.used += this.path[i - 1]!.distanceTo(bend)
      }
    }
    for (let i = 0; i < 4; i++) {
      const gap = this.cabin.clearance(p, normal)
      if (gap >= radius - .0001) break
      p.addScaledVector(normal, radius - gap)
      velocity.addScaledVector(normal, -Math.min(0, normal.dot(velocity)))
    }
    while (this.path.length > 1) {
      const prev = this.path[this.path.length - 2]!
      if (!clear(prev, p, this.cabin)) break
      this.used -= prev.distanceTo(this.path.pop()!)
    }
    // On recall the winch must make progress along the established route.
    // Replacing a bend at a grazing contact can otherwise pin the suit there.
    if (!returning && !clear(this.last, p, this.cabin) && this.last.distanceTo(from) > .1 && !doorway(from)) {
      this.used += this.last.distanceTo(from)
      this.path.push(from.clone())
    }
    const base = this.last
    const free = Math.max(0, length - this.used)
    along.subVectors(p, base)
    if (along.lengthSq() > free * free) {
      along.normalize()
      p.copy(base).addScaledVector(along, free)
      velocity.addScaledVector(along, Math.min(0, rate - velocity.dot(along)))
    }
    return false
  }
}
