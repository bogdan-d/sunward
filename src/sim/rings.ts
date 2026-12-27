import { body, type Body, type BodyId } from '../data/bodies.ts'
import type { Mass } from './debris.ts'
import { templateOf } from './experiment.ts'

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
}

export function canHostRing(host: Body) {
  const id = templateOf(host)
  const kind = body(id).kind
  return !host.remnant && (kind === 'planet' || kind === 'dwarf' || id === 'strayplanet')
}

/** Estimate the orbit of fine debris before applying the large fragments' separation impulses. */
export function formRing(m: Mass, host: Mass, fragment: Mass, ut: number, direction: number): DebrisRing | undefined {
  if (!canHostRing(host) || !m.gm || m.gm >= host.gm || ['sun', 'reddwarf', 'blackhole'].includes(templateOf(m))) return
  const radial = m.p.clone().sub(host.p), velocity = m.v.clone().sub(host.v)
  const pole = radial.clone().cross(velocity)
  const mu = host.gm + m.gm, energy = velocity.lengthSq() / 2 - mu / radial.length()
  if (energy >= 0) return
  // Dissipation at fixed specific angular momentum. Exclude plunges and wide eccentric loops.
  const radius = pole.lengthSq() / mu
  const e = Math.sqrt(Math.max(0, 1 + 2 * energy * radius / mu))
  if (radius / (1 + e) <= 1.03 * host.radius || radius > 4 * host.radius) return
  const width = Math.min(0.25 * radius, 0.9 * (radius - host.radius), Math.max(0.095 * radius, 1.25 * m.radius))

  // Transfer a small share of the ejecta to the combined planet and ring, conserving linear momentum.
  const gm = 0.05 * fragment.gm
  fragment.gm -= gm
  fragment.radius *= Math.cbrt(0.95)
  host.gm += gm
  host.p.lerp(fragment.p, gm / host.gm)
  host.v.lerp(fragment.v, gm / host.gm)
  const ice = /ice/i.test(m.material ?? '') || m.kind === 'comet' || templateOf(m) === 'straycomet'
  return { host: host.id, ut, direction, pole: pole.normalize().toArray(), radial: radial.normalize().toArray(), radius, width, gm, ice }
}

/** Illustrative spreading and slow fallback. Settled material remains in the same gravity source. */
export function ringAt(ring: DebrisRing, host: Body, ut: number) {
  const period = 2 * Math.PI * Math.sqrt(ring.radius ** 3 / host.gm!)
  const laps = Math.max(0, (ut - ring.ut) * ring.direction * 86400 / period)
  const width = ring.width * (0.08 + 0.92 * Math.sqrt(laps / (laps + 4)))
  const inner = Math.max(host.radius * 1.003, ring.radius - width), outer = ring.radius + width
  const remaining = 1 / Math.sqrt(1 + laps / 800)
  const coverage = Math.min(1, 0.025 + 1.5 * laps * (outer - inner) / ring.radius)
  const density = ring.gm / (Math.PI * (outer ** 2 - inner ** 2) * coverage)
  const opacity = 0.78 * (1 - Math.exp(-density * 1e10)) * remaining
  const phase = ring.direction * (laps % 1) * 2 * Math.PI
  return { ring, inner, outer, gm: ring.gm * remaining, coverage, opacity, phase }
}

export type RingState = ReturnType<typeof ringAt>
