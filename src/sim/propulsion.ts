import { Vector3 } from 'three'
import { hierarchical, orbitFactor, orbitSpeed, type Gravity } from './relativity.ts'
import type { State, World } from './world.ts'

export const G = 0.00980665, IMPULSE = 2 // km/s²
export type Assist = 'coast' | 'damp' | 'hold' | 'orbit'

// Fictional high exhaust speed (km/s). Dry mass and loaded propellant are in tonnes.
const EXHAUST = 120

export class Tank {
  limited = false
  rockets = false
  readonly capacity: number
  fuel: number

  constructor(readonly dry: number) {
    this.fuel = this.capacity = dry * 1.5
  }

  get fraction() { return this.fuel / this.capacity }
  get empty() { return this.limited && !this.fuel }
  get budget() { return this.limited ? EXHAUST * Math.log1p(this.fuel / this.dry) : Infinity }
  // Constant maximum force, sized for three g with a full load.
  get acceleration() { return this.rockets ? 3 * G * (this.dry + this.capacity) / (this.dry + this.fuel) : IMPULSE }

  /** Charge the magnitude of the powered change in velocity, before drag or gravity. */
  spend(dv: number) {
    if (!this.limited || !dv) return
    this.fuel = dv >= this.budget - 1e-10 ? 0 : this.fuel + (this.dry + this.fuel) * Math.expm1(-dv / EXHAUST)
  }

  fill(from?: Tank) {
    const amount = Math.min(this.capacity - this.fuel, from?.fuel ?? Infinity)
    if (from) from.fuel -= amount
    this.fuel += amount
  }
}

/** One quarter of the dial is one g. Most of the travel is logarithmic so trim burns stay possible. */
export function accelerationAt(power: number, ceiling = IMPULSE) {
  return power <= 25 ? G * power / 25 : G * (ceiling / G) ** ((power - 25) / 75)
}

const delta = new Vector3(), radial = new Vector3()
const origin = new Vector3(), source = new Vector3()

/** Rank local orbital frames by gravity gradient. A moon and its orbiter share the planet's bulk acceleration. */
export const influence = (s: State, range: number) => (s.body.gm ?? 0) / (range * range * range)

export const canOrbit = ({ exists, body }: State) => exists && !!body.gm && body.radius > 0

/** The ephemeris is Sun-relative. In experiments we integrate inertially and subtract the actual motion of the origin. */
export function gravityAt(world: World, target: State | { position: Vector3; velocity: Vector3 }, out: Vector3) {
  const relativistic = world.sandbox?.gravity === 'Relativistic'
  const motion = !relativistic ? null : 'body' in target ? world.motion(target.body.id, origin) : target.velocity
  const gm = 'body' in target ? target.body.gm ?? 0 : 0
  out.setScalar(0)
  for (const { body, exists, position } of world.states) {
    if (!exists || !body.gm) continue
    const r2 = delta.subVectors(position, target.position).lengthSq()
    if (r2) {
      const factor = motion && hierarchical(gm, body.gm) ? orbitFactor(delta.x, delta.y, delta.z, r2, motion, world.motion(body.id, source)) : 1
      out.addScaledVector(delta, factor * body.gm / (r2 * Math.sqrt(r2)))
    }
    if (!world.sandbox) {
      const d2 = position.lengthSq()
      if (d2) out.addScaledVector(position, -body.gm / (d2 * Math.sqrt(d2)))
    }
  }
  return out
}

/** Preserve the pilot's orbit plane and sense of motion. Choose a plane if starting from rest. */
export function circularVelocity(host: State, at: Vector3, relative: Vector3, out: Vector3, model?: Gravity) {
  const r = radial.subVectors(at, host.position).length()
  radial.normalize()
  out.copy(relative).addScaledVector(radial, -relative.dot(radial))
  if (out.lengthSq() < 1e-12) {
    if (Math.abs(radial.y) > 0.95) out.set(1, 0, 0)
    else out.set(0, 1, 0)
    out.cross(radial)
  }
  return out.setLength(orbitSpeed(host.body.gm ?? 0, r, model))
}
