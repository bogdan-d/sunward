import { Vector3 } from 'three'
import { FRAGMENTS, type Body, type BodyId } from '../data/bodies.ts'
import { DENSITY, isHole, templateOf } from './experiment.ts'
import type { Particle } from './gravity.ts'

export interface Mass extends Body {
  gm: number
  /** Inertial position and velocity in km and km/s. */
  p: Vector3
  v: Vector3
}

/** A cloud of test particles can be reconstructed at any date from one launch in its host's frame. */
export interface Stream {
  ut: number
  direction: number
  host: BodyId
  mu: number
  position: number[]
  velocity: number[]
  radius: number
  speed: number
  hot: boolean
  /** Fraction of the disruption threshold reached in an impact, capped at one. */
  plume?: number
  /** Impact direction in the rotating frame of the surviving surface. */
  site?: number[]
}

export const STREAM_LIMIT = 12

export interface Disk {
  ut: number
  direction: number
  host: BodyId
  gm: number
  radial: number[]
  pole: number[]
  spin: number
}

/** Effective binding frequency squared. The cohesion term matters most for small solid objects.
 * For massless tracers, estimate binding from bulk density without giving them a gravitational pull. */
export function binding(b: Body) {
  if (b.kind === 'craft' || isHole(b)) return 0
  const source = templateOf(b)
  const ice = /ice/i.test(b.material ?? '') || b.kind === 'comet' || source === 'straycomet'
  const gas = /plasma|hydrogen/i.test(b.material ?? '') || ['sun', 'reddwarf', 'jupiter', 'saturn', 'neptune', 'uranus'].includes(source)
  const self = b.gm ? b.gm / b.radius ** 3 : (ice ? 0.5 : 2.5) / DENSITY
  const cohesion = gas ? 0 : ice ? 0.0001 : /iron/i.test(b.material ?? '') ? 0.035 : 0.012
  return self * (ice ? 0.72 : gas ? 0.85 : 1) + (cohesion / b.radius) ** 2
}

export function particle(b: Body, p: Vector3, v: Vector3): Particle {
  return { p, v, radius: b.radius, gm: b.gm ?? 0, hole: isHole(b), solar: b.id === 'sun', binding: binding(b), remnant: b.remnant }
}

export function stream(m: Mass, host: Mass, ut: number, direction: number): Stream {
  return {
    ut, direction, host: host.id, mu: host.gm, position: m.p.clone().sub(host.p).toArray(),
    velocity: m.v.clone().sub(host.v).toArray(), radius: m.radius,
    speed: Math.sqrt(binding(m)) * m.radius, hot: isHole(host),
  }
}

/** Two clumps share the parent centre of mass and momentum. Separate them along the stretching
 * axis with equal and opposite impulses. Unresolved dust is included in their masses. */
export function split(m: Mass, all: Mass[], axis: Vector3, relativeSpeed: number, fraction: number, full: boolean): Mass[] {
  const free = FRAGMENTS.filter((slot) => !all.some((b) => b.id === slot.id))
  const piece = (index: number, share: number): Mass => ({
    ...free[index]!, template: 'vesta', name: m.name + ' fragment ' + (index + (m.remnant === 'core' ? 2 : 1)),
    gm: m.gm * share, radius: m.radius * Math.cbrt(share), material: m.material, temperature: m.temperature, remnant: 'fragment',
    p: m.p.clone(), v: m.v.clone(), day: m.day ?? 0.35,
  })
  // When the pool fills, carry the remaining debris as one gravitational aggregate.
  if (!free.length) return [{ ...m, remnant: 'fragment', name: m.name + ' debris' }]
  if (full && free.length === 1) return [piece(0, 1)]
  const a: Mass = full ? piece(0, 1 - fraction) : {
    ...m, remnant: 'core', gm: m.gm * (1 - fraction), radius: m.radius * Math.cbrt(1 - fraction),
    p: m.p.clone(), v: m.v.clone(),
  }
  const b = piece(full ? 1 : 0, fraction)
  // Leave room for the core to split again as the encounter deepens.
  const separation = (full ? 1.08 : 1.55) * (a.radius + b.radius)
  a.p.addScaledVector(axis, -fraction * separation)
  b.p.addScaledVector(axis, (1 - fraction) * separation)
  a.v.addScaledVector(axis, -fraction * relativeSpeed)
  b.v.addScaledVector(axis, (1 - fraction) * relativeSpeed)
  return [a, b]
}

/** The unresolved disk and hole gravitate as a single mass. Only the gas still outside emits light. */
export function diskMass(d: Disk, ut: number) {
  const hours = Math.max(0, (ut - d.ut) * d.direction * 24)
  return d.gm * (1 + hours / (2 + 22 * d.spin)) ** (-5 / 3)
}

export function feed(hole: Mass, m: Mass, ut: number, direction: number, previous?: Disk): Disk {
  const radial = m.p.clone().sub(hole.p)
  const pole = radial.clone().cross(m.v.clone().sub(hole.v))
  const spin = Math.min(1, pole.length() / Math.sqrt(hole.gm * Math.max(radial.length(), 1)))
  const left = previous ? diskMass(previous, ut) : 0
  if (previous) pole.normalize().multiplyScalar(m.gm * spin).addScaledVector(new Vector3().fromArray(previous.pole), left * previous.spin)
  if (pole.lengthSq() < 1e-14) pole.set(0, 1, 0)
  pole.normalize()
  radial.projectOnPlane(pole)
  if (radial.lengthSq() < 1e-12) radial.set(Math.abs(pole.x) < 0.9 ? 1 : 0, 0, 1).projectOnPlane(pole)
  return {
    ut, direction, host: hole.id, radial: radial.normalize().toArray(), pole: pole.toArray(),
    gm: left + m.gm, spin: (left * (previous?.spin ?? 0) + m.gm * spin) / (left + m.gm),
  }
}
