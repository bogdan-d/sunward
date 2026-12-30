import type { Vector3 } from 'three'
import { body, type Body, type BodyId } from '../data/bodies.ts'
import type { Mass } from './debris.ts'
import { DENSITY, templateOf } from './experiment.ts'

/** One unresolved belt per planet, reconstructed from the orbit at breakup. Distances in km. */
export interface DebrisRing {
  host: BodyId
  ut: number
  direction: number
  pole: number[]
  radial: number[]
  radius: number
  width: number
  gm: number
  ice: boolean
  /** Orbits already spent spreading before the last change of mass. */
  spread?: number
  spawned?: boolean
  disturbedBy?: BodyId[]
  gap?: { radius: number; width: number; ut: number }
}

export function canHostRing(host: Body) {
  const id = templateOf(host)
  const kind = body(id).kind
  return host.remnant !== 'fragment' && (kind === 'planet' || kind === 'dwarf' || id === 'strayplanet')
}

/** Dissipation at fixed specific angular momentum. Reject unbound debris,
 * surface-crossing orbits and wide eccentric loops. */
function circularRadius(host: Mass, mu: number, radial: Vector3, velocity: Vector3, pole: Vector3) {
  const energy = velocity.lengthSq() / 2 - mu / radial.length()
  if (energy >= 0) return
  const radius = pole.lengthSq() / mu
  const e = Math.sqrt(Math.max(0, 1 + 2 * energy * radius / mu))
  if (radius / (1 + e) > 1.03 * host.radius && radius <= 4 * host.radius) return radius
}

/** Model the shocked sheet at contact with a quarter of its radial speed.
 * Keep the tangential motion, then circularise only bound, non-plunging debris.
 * The sheet is drawn from the remnant and shares its gravity source. */
export function impactRing(host: Mass, ejecta: number, axis: Vector3, relative: Vector3, contact: number, ut: number, direction: number): DebrisRing | undefined {
  if (!canHostRing(host)) return
  const radial = axis.clone().multiplyScalar(contact)
  const velocity = relative.clone().addScaledVector(axis, -0.75 * relative.dot(axis))
  const pole = radial.clone().cross(velocity)
  const radius = circularRadius(host, host.gm, radial, velocity, pole)
  if (!radius) return
  const gm = Math.min(0.15 * ejecta, 0.015 * host.gm)
  host.radius *= Math.cbrt(1 - gm / host.gm)
  const width = Math.min(0.2 * radius, 0.9 * (radius - host.radius))
  return { host: host.id, ut, direction, pole: pole.normalize().toArray(), radial: axis.toArray(),
    radius, width, gm, ice: /ice/i.test(host.material ?? '') }
}

/** Estimate the orbit of fine debris before applying the large fragments' separation impulses. */
export function formRing(m: Mass, host: Mass, fragment: Mass, ut: number, direction: number, previous?: DebrisRing): DebrisRing | undefined | null {
  if (!canHostRing(host) || !m.gm || m.gm >= host.gm || ['sun', 'reddwarf', 'blackhole'].includes(templateOf(m))) return
  const radial = m.p.clone().sub(host.p), velocity = m.v.clone().sub(host.v)
  const pole = radial.clone().cross(velocity)
  const radius = circularRadius(host, host.gm + m.gm, radial, velocity, pole)
  if (!radius) return
  const width = Math.min(0.25 * radius, 0.9 * (radius - host.radius), Math.max(0.095 * radius, 1.25 * m.radius))

  // Transfer a small share of the ejecta to the combined planet and ring, conserving linear momentum.
  const old = previous && ringAt(previous, host, ut)
  const gm = 0.05 * fragment.gm
  fragment.gm -= gm
  fragment.radius *= Math.cbrt(0.95)
  host.gm += gm
  host.p.lerp(fragment.p, gm / host.gm)
  host.v.lerp(fragment.v, gm / host.gm)
  const ice = /ice/i.test(m.material ?? '') || m.kind === 'comet' || templateOf(m) === 'straycomet'
  const fresh = { host: host.id, ut, direction, pole: pole.normalize().toArray(), radial: radial.normalize().toArray(), radius, width, gm, ice }
  if (!old) return fresh

  // Keep the existing arc and mix orbital angular momenta. Opposed streams lose support.
  const legacy = old.ring, total = old.gm + gm
  pole.multiplyScalar(gm * Math.sqrt(radius)).addScaledVector(m.p.clone().fromArray(legacy.pole), old.gm * Math.sqrt(legacy.radius))
  const orbit = (pole.length() / total) ** 2
  if (orbit <= 1.003 * host.radius) {
    host.radius *= Math.cbrt(host.gm / (host.gm - total))
    if (host.temperature != null) host.temperature += 60 * total / host.radius
    return null
  }
  pole.normalize()
  radial.fromArray(legacy.radial).projectOnPlane(pole)
  if (radial.lengthSq() < 1e-8) radial.fromArray(fresh.radial).projectOnPlane(pole)
  if (radial.lengthSq() < 1e-8) radial.set(Math.abs(pole.x) < 0.8 ? 1 : 0, 0, 1).projectOnPlane(pole)
  return { ...fresh, gm: total, radius: orbit, pole: pole.toArray(), radial: radial.normalize().toArray(),
    ice: old.gm > gm ? legacy.ice : ice, width: Math.min(orbit * 0.25, Math.max(width, legacy.width)), spread: old.laps }
}

/** Illustrative spreading and slow fallback. Settled material remains in the same gravity source. */
export function ringAt(ring: DebrisRing, host: Pick<Body, 'gm' | 'radius'>, ut: number) {
  const period = 2 * Math.PI * Math.sqrt(ring.radius ** 3 / host.gm!)
  const elapsed = Math.max(0, (ut - ring.ut) * ring.direction * 86400 / period)
  const laps = elapsed + (ring.spread ?? 0)
  const width = ring.width * (0.08 + 0.92 * Math.sqrt(laps / (laps + 4)))
  // Scattering off neighbouring grains transports some material farther out over many orbits.
  const tail = Math.max(0, laps - 12)
  const inner = Math.max(host.radius * 1.003, ring.radius - width)
  const outer = ring.radius + width * (1 + 5 * tail / (tail + 50))
  const remaining = 1 / Math.sqrt(1 + elapsed / 800)
  const coverage = Math.min(1, 0.025 + 1.5 * laps * (outer - inner) / ring.radius)
  const density = ring.gm / (Math.PI * (outer ** 2 - inner ** 2) * coverage)
  const opacity = 0.78 * (1 - Math.exp(-density * 1e10)) * remaining
  const phase = ring.direction * (laps % 1) * 2 * Math.PI
  const gap = ring.gap
  const strength = gap ? Math.exp(-Math.abs(ut - gap.ut) * 86400 / (period * 16)) : 0
  // Approximate fluid Roche radius, using icy or rocky grain density in g/cm³.
  const limit = 2.46 * Math.cbrt(host.gm! * DENSITY / (ring.ice ? 1 : 3.3))
  return { ring, inner, outer, gm: ring.gm * remaining, coverage, opacity, phase, laps, elapsed, strength, limit }
}

export type RingState = ReturnType<typeof ringAt>

/** Remove an orbiting clump and its angular momentum from the sheet.
 * The remainder contracts when the outer edge carries off more than its share. */
export function releaseFromRing(s: RingState, host: Mass, share: number, distance: number, eject: boolean) {
  const gm = s.gm * share, fraction = gm / host.gm
  // Use the same bulk volume per unit mass as fallback in the heat solver.
  const radius = host.radius * Math.cbrt(gm / (host.gm - s.gm))
  const speed = Math.sqrt(host.gm / distance) * (eject ? 1.48 : 1)
  const rate = speed / distance
  const orbital = gm * (1 - fraction) * distance * speed
  const spin = 0.4 * gm * radius ** 2 * rate
  const left = s.gm * Math.sqrt(host.gm * s.ring.radius) - orbital - spin
  const orbit = (left / (s.gm - gm)) ** 2 / (host.gm - gm)
  if (left <= 0 || orbit <= 1.003 * host.radius) return
  return { gm, radius, speed, fraction, day: 2 * Math.PI / (86400 * rate), orbit }
}

/** Estimate the shadow on the illuminated disc. Only the near half of the projected annulus can block light. */
export function ringShade(s: RingState, radius: number, x: number, y: number, z: number) {
  const pole = s.ring.pole
  const mu = Math.abs(x * pole[0]! + y * pole[1]! + z * pole[2]!) / Math.max(1e-12, Math.hypot(x, y, z))
  if (mu < 0.001 || mu * s.inner >= radius) return 0
  const step = (s.outer - s.inner) / 8
  let area = 0
  for (let i = 0; i < 8; i++) {
    const r = s.inner + (i + 0.5) * step
    if (r * mu >= radius) break
    const arc = Math.acos(Math.sqrt(Math.max(0, 1 - (radius / r) ** 2) / (1 - mu * mu)))
    const gap = s.ring.gap
    const clear = gap && Math.abs(r - gap.radius) < gap.width ? s.strength : 0
    area += 2 * r * step * mu * arc * (1 - clear)
  }
  return Math.min(0.5, area / (Math.PI * radius ** 2)) * s.coverage * (1 - (1 - 0.45 * s.opacity) ** (1 / mu))
}

type Orbiter = { id?: BodyId; gm: number; radius: number; p: { x: number; y: number; z: number } }
export type RingEvent = { host: number; pass?: { body: number; radius: number; width: number; eject: boolean } }

/** Look for a resolved perturber crossing the sheet or a sufficiently massive outer edge. */
export function ringEvent(s: RingState, index: number, bodies: Orbiter[]): RingEvent | undefined {
  const host = bodies[index]!, n = s.ring.pole
  if (s.coverage < 1) return
  if (s.strength < 0.7) for (let i = 0; i < bodies.length; i++) {
    const m = bodies[i]!
    if (i === index || m.gm < 1e-7 * host.gm || (m.id && s.ring.disturbedBy?.includes(m.id))) continue
    const x = m.p.x - host.p.x, y = m.p.y - host.p.y, z = m.p.z - host.p.z
    const r = Math.hypot(x, y, z)
    if (r > 4 * s.outer || r <= host.radius + m.radius) continue
    const height = Math.abs(x * n[0]! + y * n[1]! + z * n[2]!)
    const reach = Math.min(r * 0.4, m.radius + r * Math.cbrt(m.gm / (3 * host.gm)))
    if (height > reach || r > s.outer + reach || r < s.inner - reach) continue
    const radius = Math.max(s.inner, Math.min(s.outer, r))
    const width = Math.min(0.28 * (s.outer - s.inner), 0.5 * reach)
    return { host: index, pass: { body: i, radius, width, eject: m.gm > host.gm * 0.01 && r <= s.outer } }
  }
  if (!s.ring.spawned && s.elapsed > 20 && s.outer > s.limit * 1.05 && s.gm > host.gm * 1e-8) return { host: index }
}
