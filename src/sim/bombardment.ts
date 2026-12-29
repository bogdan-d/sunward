import { MakeTime } from 'astronomy-engine'
import { MathUtils, Vector3 } from 'three'
import { body } from '../data/bodies.ts'
import { Orbit } from './kepler.ts'
import { AU, SECONDS_PER_DAY, truePosition } from './world.ts'

export const BOMBARDMENT_COUNT = 384
export const BOMBARDMENT_DAYS = 730.5
export const CLOSE_PASS_KM = 1_000_000
export const BOMBARDMENT_WORLDS = ['venus', 'earth', 'mars'] as const
type Target = typeof BOMBARDMENT_WORLDS[number]

// Outer limits of each planet's search annulus, including the close-pass threshold.
const outerAU = { venus: 0.75, earth: 1.04, mars: 1.70 }
const mu = body('sun').gm! * SECONDS_PER_DAY ** 2
const step = 12

export interface BombardmentEncounter {
  /** One-based tracer number, stable across changes to the kick and aim. */
  readonly particle: number
  readonly target: Target
  readonly impact: boolean
  /** First contact for impacts, closest approach for survivors. */
  readonly ut: number
  /** Centre-to-centre distance in km and relative speed in km/s. */
  readonly km: number
  readonly speed: number
}

interface Particle {
  readonly id: number
  readonly orbit: Orbit
  readonly encounters: readonly BombardmentEncounter[]
}

export interface BombardmentReading {
  readonly total: number
  readonly active: number
  /** Completed near misses only. An impact never counts twice. */
  readonly passes: number
  readonly impacts: number
  readonly last: BombardmentEncounter | undefined
  readonly next: BombardmentEncounter | undefined
  /** Closest surviving pass so far, measured from the planet's centre. */
  readonly closest: BombardmentEncounter | undefined
}

// A deliberately aimed stream in a much wider spray. The half-period fixes the
// transfer ellipse's major axis, so its opposite end is still in the main belt.
const stream = [
  ['earth', 1.60, 2.05], ['venus', 1.46, 1.92], ['earth', 1.60, 2.05], ['mars', 1.93, 2.25],
] as const

function inject(index: number, start: number, kick: number, aim: number, spread: number, random: () => number) {
  const at = new Vector3()
  let a: number
  if (index % 6 === 0) {
    const [planet, inner, outer] = stream[(index / 6) % stream.length]!
    a = (inner + (outer - inner) * random()) * AU
    const arrival = start + Math.PI * Math.sqrt(a ** 3 / mu)
    truePosition(planet, MakeTime(arrival), at)
    const angle = 2 * Math.PI * random(), offset = 500_000 * spread * random() ** 2
    at.setLength(at.length() + offset * Math.cos(angle))
    at.y += aim + offset * Math.sin(angle)
    at.negate().setLength(2 * a - at.length())
  } else {
    const angle = random() * 2 * Math.PI
    const aphelion = (2.1 + 1.1 * random()) * AU
    at.set(Math.cos(angle), (random() - 0.5) * 0.2, Math.sin(angle)).setLength(aphelion)
    a = (aphelion + (0.68 + 0.95 * random()) * AU) / 2
  }
  // Brake from a circular belt orbit to the transfer speed, plus the pilot's extra m/s.
  const speed = Math.sqrt(mu * (2 / at.length() - 1 / a)) - kick * SECONDS_PER_DAY / 1000
  const v = new Vector3(at.z, 0, -at.x).applyAxisAngle(at.clone().normalize(), 0.18 * (random() - 0.5)).setLength(speed)
  return Orbit.fromState(at, v, mu, start)
}

/** Re-evaluate the moving pair on the actual curves. Project onto the local
 * relative velocity until the separation is perpendicular to it. */
function approach(particle: number, orbit: Orbit, target: Target, lo: number, hi: number, ut: number): BombardmentEncounter | undefined {
  const p = new Vector3(), r = new Vector3(), v = new Vector3()
  const relative = (t: number, out: Vector3) => orbit.position(t, out).sub(truePosition(target, MakeTime(t), p))
  const h = 0.001
  const velocity = (t: number) => relative(t + h, v).sub(relative(t - h, r)).divideScalar(2 * h)
  for (let i = 0; i < 6; i++) {
    velocity(ut)
    const next = MathUtils.clamp(ut - relative(ut, r).dot(v) / v.lengthSq(), lo, hi)
    const change = Math.abs(next - ut)
    ut = next
    if (change < 1e-8) break
  }
  const km = relative(ut, r).length(), radius = body(target).radius
  if (km > CLOSE_PASS_KM) return
  const impact = km <= radius
  if (impact) {
    // Both ends of a twelve-day chord can be clear of a minutes-long crossing.
    while (ut - lo > 1e-9) {
      const t = (lo + ut) / 2
      if (relative(t, r).lengthSq() <= radius ** 2) ut = t
      else lo = t
    }
  } else if (ut === hi || ut === lo) return // Still approaching at the end of the survey.
  return { particle, target, impact, ut, km: impact ? radius : km, speed: velocity(ut).length() / SECONDS_PER_DAY }
}

/** A chord misses the true relative path by at most max acceleration × step² / 8.
 * The supported injections stay outside 0.60 AU, all three planets outside 0.70 AU. */
const searchRadius = CLOSE_PASS_KM + (mu / AU ** 2) * (1 / 0.60 ** 2 + 1 / 0.70 ** 2) * step ** 2 / 8

function survey(start: number) {
  const times = Array.from({ length: Math.ceil(BOMBARDMENT_DAYS / step) + 1 }, (_, i) => start + Math.min(i * step, BOMBARDMENT_DAYS))
  const planets = BOMBARDMENT_WORLDS.map(target => ({ target, path: times.map(t => truePosition(target, MakeTime(t), new Vector3())) }))
  const from = new Vector3(), to = new Vector3(), chord = new Vector3()
  return (id: number, orbit: Orbit): Particle => {
    const encounters: BombardmentEncounter[] = []
    for (const { target, path } of planets) {
      // Launch is at aphelion, so crossings are symmetric. Even the shortest
      // supported transfer doesn't re-enter the Mars annulus within two years.
      const entry = orbit.inwardCrossing(outerAU[target] * AU)
      const first = Math.floor(entry / step), last = Math.min(times.length - 1, Math.ceil((orbit.period - entry) / step))
      if (first >= last) continue
      orbit.position(times[first]!, from).sub(path[first]!)
      let begin = -1, best = Infinity, at = 0
      for (let i = first + 1; i <= last; i++) {
        orbit.position(times[i]!, to).sub(path[i]!)
        chord.subVectors(to, from)
        const f = MathUtils.clamp(-from.dot(chord) / chord.lengthSq(), 0, 1)
        const d2 = from.addScaledVector(chord, f).lengthSq()
        from.copy(to)
        if (d2 <= searchRadius ** 2) {
          if (begin < 0) begin = i - 1
          if (d2 < best) {
            best = d2
            at = times[i - 1]! + f * (times[i]! - times[i - 1]!)
          }
          if (i < last) continue
        }
        if (begin < 0) continue
        const end = d2 <= searchRadius ** 2 ? i : i - 1
        const event = approach(id, orbit, target, times[begin]!, times[end]!, at)
        if (event) encounters.push(event)
        begin = -1
        best = Infinity
      }
    }
    encounters.sort((a, b) => a.ut - b.ut)
    const hit = encounters.findIndex(e => e.impact)
    if (hit >= 0) encounters.length = hit + 1
    return { id, orbit, encounters }
  }
}

/** Sun-only, massless projectiles against the unperturbed planetary ephemeris.
 * All launch conditions come from the recipe. No cursor or elapsed-time history. */
export class Bombardment {
  readonly endUt: number
  readonly particles: readonly Particle[]
  readonly encounters: readonly BombardmentEncounter[]
  private readonly readings: readonly BombardmentReading[]

  /** Extra braking in m/s (±250). Aim offsets the stream north in km (±100,000).
   * Spread multiplies the stream's 500,000 km footprint (0.25–16). */
  constructor(readonly startUt: number, kick = 0, aim = 0, spread = 1, seed = 1) {
    this.endUt = startUt + BOMBARDMENT_DAYS
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
    const track = survey(startUt)
    this.particles = Array.from({ length: BOMBARDMENT_COUNT }, (_, i) => track(i + 1, inject(i, startUt, kick, aim, spread, random)))
    const events = this.encounters = this.particles.flatMap(p => p.encounters).sort((a, b) => a.ut - b.ut)
    let impacts = 0, closest: BombardmentEncounter | undefined
    this.readings = Array.from({ length: events.length + 1 }, (_, i) => {
      const last = events[i - 1]
      if (last?.impact) impacts++
      else if (last && (!closest || last.km < closest.km)) closest = last
      return { total: BOMBARDMENT_COUNT, active: BOMBARDMENT_COUNT - impacts, passes: i - impacts, impacts, last, next: events[i], closest }
    })
  }

  /** Heliocentric km. The mathematical orbit can also be sampled past first contact. */
  position(particle: number, ut: number, out = new Vector3()) {
    return this.particles[particle - 1]!.orbit.position(ut, out)
  }

  reading(ut: number): BombardmentReading {
    let lo = 0, hi = this.encounters.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.encounters[mid]!.ut <= ut) lo = mid + 1
      else hi = mid
    }
    return this.readings[lo]!
  }
}
