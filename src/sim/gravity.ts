import { heatStep, radiation, type Heat } from './thermal.ts'
import { eclipseWatch, type Eclipse } from './shadow.ts'
import { captureWind, END, massive, nextPhase, PEAK, phase, stellarState, type StellarTrack } from './stellar.ts'
import type { Disk } from './accretion.ts'
import type { DebrisRing, RingEvent } from './rings.ts'
import type { BodyId } from '../data/bodies.ts'
import { type Blast, shellWatches } from './supernova.ts'
import { hierarchical, orbitFactor, type Gravity } from './relativity.ts'
import { closeBinary, transferGas } from './overflow.ts'

/** Kilometres, seconds and GM in km³/s². Plain coordinates also cross the worker boundary. */
export interface Particle {
  id?: BodyId
  p: { x: number; y: number; z: number }
  v: { x: number; y: number; z: number }
  gm: number
  radius: number
  hole?: boolean
  solar?: boolean
  recordTransit?: boolean
  binding?: number
  remnant?: 'core' | 'fragment'
  power?: number
  disk?: { source: Disk; ut: number }
  ring?: { source: DebrisRing; ut: number }
  star?: { track: StellarTrack; pace: number; donor?: BodyId }
  flash?: { source: Blast; ut: number }
  heat?: Heat
}

interface Pair {
  a: Particle
  b: Particle
  corrected: boolean
  step: number
  zone: number
  i: number
  j: number
}

export interface Progress {
  seconds: number
  eclipse?: Eclipse
  shocks?: [source: number, target: number][]
  ring?: RingEvent
  stages?: number[]
  overflow?: [donor: number, receiver: number]
  hit?: [number, number]
  /** Body, black hole, true at closest approach or false on entering the tidal radius. */
  approach?: [number, number, boolean]
  /** Weaker body, source and the response at this integration boundary. */
  tide?: [number, number, 'strip' | 'break' | 'feed']
}

/** Distance where the radial tidal gradient equals the body's effective restoring gradient. */
export const tidalRadius = (binding: number, source: number) => binding > 0 ? Math.cbrt(2 * source / binding) : 0

/** Differential acceleration against binding, attenuated for a crossing faster than free fall. */
export function tidalLoad(gravity: number, binding: number, r: number, speed2: number) {
  const impulse = Math.min(1, 2 * gravity / (r * speed2))
  return 2 * gravity / (binding * r ** 3) * impulse
}

/** First surface crossing on a straight drift. The rationalized root keeps
 * precision as the remaining gap goes to zero. */
export function contactTime(gap2: number, closing: number, speed2: number) {
  if (gap2 <= 0) return 0
  const disc = closing * closing - speed2 * gap2
  return closing > 0 && disc >= 0 ? gap2 / (closing + Math.sqrt(disc)) : Infinity
}

/**
 * Split the gravitational kicks by pair. Phobos and Mars can take hundreds of small steps
 * without recomputing Neptune's pull on Earth at every one. All bodies drift on the same
 * clock, and the two ends of a kick always receive equal and opposite momentum.
 */
export function integrate(input: Particle[], seconds: number, budget = Infinity, gravity: Gravity = 'Newtonian'): Progress {
  const all = input.map(({ p, v, gm, radius }) => ({ p, v, gm, radius }))
  const end = performance.now() + budget
  const pairs: Pair[] = [], bins: Pair[][] = []
  for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) {
    const weak = all[i]!.gm < all[j]!.gm ? i : j, strong = weak === i ? j : i
    const m = input[weak]!, h = input[strong]!
    // The original Sun has a dedicated contact and fallback model for a visiting hole.
    const active = m.binding && h.gm > m.gm && !(m.solar && h.hole) && (m.remnant !== 'fragment' || h.hole)
    const zone = active ? 2 * h.gm / m.binding! : 0
    const corrected = gravity === 'Relativistic' && hierarchical(m.gm, h.gm)
    pairs.push({ a: all[i]!, b: all[j]!, corrected, step: 0, zone, i: weak, j: strong })
  }

  let elapsed = 0
  const direction = Math.sign(seconds)
  const fine = gravity !== 'Newtonian'
  const scale = fine ? 0.00125 : 0.005
  const warm = heatStep(input, all)
  const eclipses = eclipseWatch(input)
  const fronts = input.some(m => m.flash) ? shellWatches(input, direction) : []
  const stars = input.flatMap((b, i) => b.star?.pace ? [{ i, b, ...b.star }] : [])
  const companions = input.filter((b) => b.star)
  // A fast pass can enter and leave the tidal zone between two rendered frames.
  const watches = input.flatMap((h, j) => !h.hole ? [] : input.flatMap((m, i) => {
    if (!m.binding || m.remnant || m.gm >= h.gm) return []
    const limit = tidalRadius(m.binding, h.gm)
    const range = () => Math.hypot(m.p.x - h.p.x, m.p.y - h.p.y, m.p.z - h.p.z)
    const closing = () => direction * ((m.p.x - h.p.x) * (m.v.x - h.v.x) + (m.p.y - h.p.y) * (m.v.y - h.v.y) + (m.p.z - h.p.z) * (m.v.z - h.v.z)) < 0
    return [{ i, j, limit, range, closing, r: range(), inbound: closing() }]
  }))
  do {
    // Reassess the hierarchy at least four times a day, sooner for a fast approach.
    let span = Math.min(21600, Math.abs(seconds - elapsed))
    if (eclipses) span = eclipses.limit(span)
    const binary = companions.length >= 2 ? closeBinary(companions) : undefined
    if (binary?.flowing) span = Math.min(span, binary.period / 200)
    for (const front of fronts) span = Math.min(span, front.limit(elapsed))
    for (const { track, pace } of stars) if (track.rate) {
      // Resolve the peak even when the requested interval spans the entire envelope loss.
      const step = Math.min(track.age >= 1.2 ? 0.0005 : 0.003, nextPhase(track) - track.age)
      if (step > 0) span = Math.min(span, step / pace)
    }
    for (let k = 0; k < pairs.length; k++) {
      const pair = pairs[k]!
      const { a, b } = pair
      const x = b.p.x - a.p.x, y = b.p.y - a.p.y, z = b.p.z - a.p.z
      const r2 = x * x + y * y + z * z, radius = a.radius + b.radius
      if (r2 <= radius * radius) return { seconds: elapsed, hit: [all.indexOf(a), all.indexOf(b)] }
      const u = b.v.x - a.v.x, v = b.v.y - a.v.y, w = b.v.z - a.v.z
      const speed2 = u * u + v * v + w * w, gm = a.gm + b.gm
      const r = Math.sqrt(r2), cube = r2 * r
      // Outside contact and tides, bound the step by the free-fall and crossing times.
      // The block can only shrink.
      if (r > 1.5 * radius && cube >= 3 * pair.zone && cube * scale ** 2 >= gm * span * span && 0.0225 * r2 >= speed2 * span * span) {
        pair.step = span
        continue
      }
      const circular2 = gm / r
      const inward = -(x * u + y * v + z * w) * direction / r
      const timescale = r / Math.sqrt(circular2)
      // A near-critical approach can circle a hole before plunging. Check for horizon
      // contact throughout the turn, even when instantaneous radial speed vanishes.
      if (pair.corrected && input[pair.j]!.hole && r <= 32 * radius)
        span = Math.min(span, 0.06 * r / Math.sqrt(circular2 + speed2))
      const ring = input[pair.j]!.ring
      if (ring && r < 4 * ring.source.radius) span = Math.min(span, 0.1 * timescale, 0.08 * r / Math.sqrt(speed2))
      if (pair.zone && r2 * r < 3 * pair.zone) {
        const { i, j } = pair, m = input[i]!, h = input[j]!
        const load = tidalLoad(h.gm, m.binding!, r, speed2)
        if (m.remnant === 'fragment') {
          // A deeply plunging bound stream joins the unresolved disk. Flybys can escape.
          if (load >= 32 && speed2 < 2 * circular2) return { seconds: elapsed, tide: [i, j, 'feed'] }
        } else {
          if (load >= 2.2) return { seconds: elapsed, tide: [i, j, 'break'] }
          if (load >= 1.05 && !m.remnant) return { seconds: elapsed, tide: [i, j, 'strip'] }
          span = Math.min(span, 0.035 * timescale, 0.05 * r / Math.sqrt(speed2))
        }
      }
      // Only relax the step for short, nearly circular orbits. Radial speed
      // vanishes at periapsis, just where an eccentric orbit needs accuracy.
      const eccentricity2 = 1 + (speed2 / circular2 - 2) * ((speed2 - inward * inward) / circular2)
      let precision = scale
      if (timescale < 86400 && eccentricity2 < 1) {
        precision = eccentricity2 < 0.01 ? 0.012 : scale * Math.max(fine ? 0.5 : 0.2, 1 - eccentricity2)
      }
      pair.step = Math.min(precision * timescale, 0.18 * r / Math.sqrt(speed2))
      // A drop from rest has no crossing speed until the first kick.
      if (speed2 < 0.9 * circular2) span = Math.min(span, 0.12 * timescale)
      if (inward > 0.2 * Math.sqrt(circular2)) span = Math.min(span, 0.15 * r / inward)
      // A very fast projectile can cross the whole target in a single free-fall step.
      // Within range, solve first contact along the relative drift and refine on approach.
      if (r < 1.5 * radius) {
        // Far from the origin a last, sub-millimetre drift can round back
        // to the same coordinates on every step. Accept a closing pair
        // within roundoff, well inside the clearance given to a rebound.
        const tolerance = 8 * Number.EPSILON * (Math.abs(a.p.x) + Math.abs(a.p.y) + Math.abs(a.p.z))
        if (inward > 0 && r - radius <= tolerance) return { seconds: elapsed, hit: [all.indexOf(a), all.indexOf(b)] }
        span = Math.min(span, Math.max(0.002 * r, 0.6 * (r - radius)) / Math.sqrt(speed2 + circular2))
        const contact = contactTime(r2 - radius * radius, r * inward, speed2)
        span = Math.min(span, contact * 1.000001 + 1e-8)
      }
      // Two counter-orbiting bodies can start with identical velocities and meet
      // a quarter turn later. Recheck all pairs before a primary can turn either
      // orbit that far, even when neither body is falling towards the other yet.
      span = Math.min(span, 0.6 * timescale, pair.step * 512)
    }
    if (!span) break
    for (const w of watches) {
      if (w.inbound && w.r < 1.3 * w.limit) span = Math.min(span, 0.035 * Math.sqrt(w.r ** 3 / input[w.j]!.gm))
    }
    let deepest = 0
    for (const bin of bins) if (bin) bin.length = 0
    for (let k = 0; k < pairs.length; k++) {
      const pair = pairs[k]!
      if (!pair.a.gm && !pair.b.gm) continue
      if (pair.step >= span) { (bins[0] ??= []).push(pair); continue }
      let level = 0
      for (let h = span; h > pair.step; h *= 0.5) level++
      const bin = bins[level] ??= []
      bin.push(pair)
      deepest = Math.max(deepest, level)
    }
    const dt = direction * span
    if (!fine) drift(all, bins, deepest, dt)
    else {
      // Compose three symmetric steps to suppress numerical perihelion drift. Only gravity
      // takes the internal backward step. Contact, aging and heat still use one forward block.
      drift(all, bins, deepest, COMPOSE * dt)
      drift(all, bins, deepest, (1 - 2 * COMPOSE) * dt)
      drift(all, bins, deepest, COMPOSE * dt)
    }
    // A fresh run evolves dissipative processes along its chosen time direction.
    // Going back through recorded time restores samples instead.
    elapsed = span === Math.abs(seconds - elapsed) ? seconds : elapsed + direction * span
    let stages: number[] | undefined
    for (const { i, b, track, pace } of stars) {
      const before = phase(track), end = nextPhase(track)
      const age = track.age + span * pace
      track.age = age >= end - 1e-12 ? end : age
      if (track.age >= (massive(track) ? PEAK : END)) track.rate = 0
      const state = stellarState(track)
      const lost = b.gm - state.gm
      b.radius = all[i]!.radius = state.radius
      b.gm = all[i]!.gm = state.gm
      const wind = captureWind(b, companions, lost)
      if (wind) {
        const { receiver, gm } = wind, star = receiver.star!
        star.donor = b.id
        star.track.wind = (star.track.wind ?? 0) + gm
        all[input.indexOf(receiver)]!.gm = receiver.gm
      }
      b.power = radiation(state.radius, state.temperature)
      if (before !== phase(track)) (stages ??= []).push(i)
    }
    let overflow: Progress['overflow']
    if (binary?.flowing) {
      const { donor, receiver } = binary
      const first = !donor.star!.track.exchange
      if (transferGas(binary, span)) {
        const i = input.indexOf(donor), j = input.indexOf(receiver)
        // Positions and velocities are shared with the integrator, scalar properties are copied.
        for (const k of [i, j]) {
          all[k]!.gm = input[k]!.gm
          all[k]!.radius = input[k]!.radius
        }
        if (first) overflow = [i, j]
      }
    }
    const ring = warm?.(span, elapsed)
    let shocks: Progress['shocks']
    for (const front of fronts) if (front.gap(elapsed) <= 0) (shocks ??= []).push([front.source, front.target])
    const eclipse = eclipses?.contact()
    if (ring || stages || shocks || overflow || eclipse) return { seconds: elapsed, ring, stages, shocks, overflow, eclipse }
    for (const w of watches) {
      const r = w.range(), inbound = w.closing()
      if (r <= w.limit && (w.r > w.limit || (w.inbound && !inbound)))
        return { seconds: elapsed, approach: [w.i, w.j, w.r <= w.limit] }
      w.r = r
      w.inbound = inbound
    }
  } while (performance.now() < end)
  return { seconds: elapsed }
}

const COMPOSE = 1 / (2 - Math.cbrt(2))

/** Keep the high-frequency substeps independent of the encounter and thermal calculations. */
function drift(all: Particle[], bins: Pair[][], deepest: number, seconds: number) {
  const n = 1 << deepest, dt = seconds / n
  for (let i = 0; i <= n; i++) {
    if (i) for (let j = 0; j < all.length; j++) {
      const { p, v } = all[j]!
      p.x += v.x * dt
      p.y += v.y * dt
      p.z += v.z * dt
    }
    // Adjacent half kicks combine, except at the ends of the block.
    const kick = i === 0 || i === n ? dt / 2 : dt
    for (let level = deepest, stride = 1; level >= 0 && i % stride === 0; level--, stride *= 2) {
      const bin = bins[level]
      if (bin) apply(bin, kick * stride)
    }
  }
}

function apply(bin: Pair[], h: number) {
  for (let j = 0; j < bin.length; j++) {
    const { a, b, corrected } = bin[j]!
    const x = b.p.x - a.p.x, y = b.p.y - a.p.y, z = b.p.z - a.p.z
    const r2 = x * x + y * y + z * z
    const f = h / (r2 * Math.sqrt(r2)) * (corrected ? orbitFactor(x, y, z, r2, a.v, b.v) : 1)
    const fa = f * b.gm, fb = f * a.gm
    a.v.x += fa * x
    a.v.y += fa * y
    a.v.z += fa * z
    b.v.x -= fb * x
    b.v.y -= fb * y
    b.v.z -= fb * z
  }
}
