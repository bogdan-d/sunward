import type { Particle } from './gravity.ts'
import { retainedMass, stellarState, type StellarTrack } from './stellar.ts'
import { radiation } from './thermal.ts'

type Star = Pick<Particle, 'p' | 'v' | 'gm' | 'radius' | 'star'> & { stellar?: StellarTrack }

/** Eggleton's volume-equivalent Roche radius for a circular binary. */
export function rocheRadius(axis: number, massRatio: number) {
  const x = Math.cbrt(massRatio)
  return axis * 0.49 * x * x / (0.6 * x * x + Math.log1p(x))
}

export interface Binary<T> {
  donor: T
  receiver: T
  axis: number
  period: number
  fill: number
  flowing: boolean
}

function envelope(b: Star) {
  const s = b.stellar ?? b.star?.track
  return s ? b.gm - retainedMass(s) - s.gained - (s.wind ?? 0) : b.gm
}

/** Use the most filled lobe. Eccentric flybys and common envelopes are outside this model. */
export function closeBinary<T extends Star>(stars: readonly T[]) {
  let best: Binary<T> | undefined
  for (let i = 0; i < stars.length; i++) for (let j = 0; j < i; j++) {
    const a = stars[i]!, b = stars[j]!
    const x = b.p.x - a.p.x, y = b.p.y - a.p.y, z = b.p.z - a.p.z
    const r = Math.hypot(x, y, z)
    if (r <= a.radius + b.radius) continue
    const u = b.v.x - a.v.x, v = b.v.y - a.v.y, w = b.v.z - a.v.z
    const gm = a.gm + b.gm, radial = (x * u + y * v + z * w) / r
    const ratio = (u * u + v * v + w * w) * r / gm
    const e2 = (1 - ratio) ** 2 + (2 - ratio) * radial ** 2 * r / gm
    if (ratio >= 2 || e2 > 0.1 ** 2) continue
    const axis = r / (2 - ratio)
    const f = a.radius / rocheRadius(axis, a.gm / b.gm), g = b.radius / rocheRadius(axis, b.gm / a.gm)
    const fill = Math.max(f, g)
    if (fill < 0.5 || Math.min(f, g) >= 1 || best && fill <= best.fill) continue
    const donor = f > g ? a : b
    // At exact contact a small orbital perturbation should not trigger the onset event.
    const flowing = fill > 1.00001 && envelope(donor) > 1e-12 * donor.gm
    best = { donor, receiver: donor === a ? b : a, axis, period: 2 * Math.PI * Math.sqrt(axis ** 3 / gm), fill, flowing }
  }
  return best
}

/** Relax the excess on a tenth of an orbit. This is an accelerated illustrative rate. */
export function transferGas({ donor, receiver, period, fill }: Binary<Particle>, seconds: number) {
  const from = donor.star!.track, to = receiver.star!.track
  const amount = Math.min(envelope(donor), donor.gm * (fill - 1) * -Math.expm1(-10 * seconds / period))
  if (amount <= 0 || donor.gm - amount === donor.gm || receiver.gm + amount === receiver.gm) return
  const a = donor.gm, b = receiver.gm
  from.exchange = (from.exchange ?? 0) - amount
  to.exchange = (to.exchange ?? 0) + amount
  for (const star of [donor, receiver]) {
    const state = stellarState(star.star!.track)
    star.gm = state.gm
    star.radius = state.radius
    star.power = radiation(state.radius, state.temperature)
  }
  // Conservative exchange at fixed eccentricity. μ√a stays constant. Keep the
  // centre of mass and its velocity fixed while rescaling the relative orbit.
  const scale = a * b / (donor.gm * receiver.gm)
  for (const axis of ['x', 'y', 'z'] as const) {
    const p = (a * donor.p[axis] + b * receiver.p[axis]) / (a + b)
    const v = (a * donor.v[axis] + b * receiver.v[axis]) / (a + b)
    const r = (donor.p[axis] - receiver.p[axis]) * scale ** 2 / (a + b)
    const speed = (donor.v[axis] - receiver.v[axis]) / scale / (a + b)
    donor.p[axis] = p + receiver.gm * r
    receiver.p[axis] = p - donor.gm * r
    donor.v[axis] = v + receiver.gm * speed
    receiver.v[axis] = v - donor.gm * speed
  }
  return true
}
