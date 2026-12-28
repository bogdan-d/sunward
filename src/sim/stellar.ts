import type { Body } from '../data/bodies.ts'
import { SOLAR_GM } from './experiment.ts'
import type { Particle } from './gravity.ts'

/** Ages and rates are in main-sequence lifetimes and lifetimes per real second. */
export interface StellarTrack {
  gm: number
  radius: number
  kelvin: number
  age: number
  rate: number
  gained: number
  wind?: number
  /** Signed GM exchanged through a Roche lobe, separate from captured wind. */
  exchange?: number
}

export const GIANT = 1, PEAK = 1.2, DWARF = 1.22, END = 3
export const RATES = [0, 0.001, 0.01, 0.05] as const
export const rateName = (rate: number) => rate ? `${rate * 100}% of lifetime / sec` : 'Hold stellar age'
export const massive = (s: StellarTrack) => s.gm >= 8 * SOLAR_GM
export const expands = (s: StellarTrack) => s.gm >= 0.5 * SOLAR_GM

export function trackFor(b: Body): StellarTrack | undefined {
  if (b.stellar) return b.stellar
  const id = b.template ?? b.id
  if (b.blast || b.remnant || !b.gm || (id !== 'sun' && id !== 'reddwarf') || b.radius < 1000 || b.radius > 1e9) return
  const mass = b.gm / SOLAR_GM
  if (mass < 0.08 || mass > 120) return
  return { gm: b.gm, radius: b.radius, kelvin: b.temperature ?? (id === 'sun' ? 5772 : 3200), age: 0.46, rate: 0, gained: 0 }
}

/** Smooth illustrative tracks anchored to the user's starting star, not an atmosphere or wind solver. */
export function lifetime(s: StellarTrack) {
  const m = s.gm / SOLAR_GM
  return 10 * Math.min(m, 10) ** -2.5 * Math.max(1, m / 10) ** -1.15 // billion years
}

export function phase(s: StellarTrack) {
  if (s.age < GIANT) return 'Main sequence'
  if (massive(s)) return s.age >= PEAK ? 'Ready for collapse' : 'Red supergiant'
  if (s.age >= DWARF) return 'White dwarf'
  if (s.age >= PEAK || !expands(s)) return 'Shedding envelope'
  return 'Red giant'
}

export function nextPhase(s: StellarTrack) {
  return s.age < GIANT ? GIANT : s.age < PEAK && expands(s) ? PEAK : massive(s) ? PEAK : s.age < DWARF ? DWARF : END
}

/** Protect the eventual core and leave enough mass for a massive star's collapse. */
export function retainedMass(s: StellarTrack) {
  const m = s.gm / SOLAR_GM
  return massive(s) ? 0.5 * s.gm : Math.min(0.95 * m, 0.43 + 0.11 * m, 1.35) * SOLAR_GM
}

export function stellarState(s: StellarTrack) {
  const m = s.gm / SOLAR_GM, x = s.age
  const main = Math.min(1, x) - 0.46
  const radius = s.radius * (1 + 0.18 * main)
  const kelvin = s.kelvin * ((1 - 0.4 * main) * (radius / s.radius) ** 2) ** -0.25
  const giant = expands(s) ? Math.min(1, Math.max(0, (x - GIANT) / (PEAK - GIANT))) : 0
  const peak = Math.min(2e9, 1.78e8 * m ** 0.43)
  const exchange = s.exchange ?? 0
  const large = radius * (Math.max(1, peak / radius) ** giant) * (1 + Math.min(exchange, 0) / s.gm)
  const red = kelvin + (Math.min(kelvin, massive(s) ? 3700 : 3100) - kelvin) * giant
  const core = retainedMass(s)
  const wind = s.gm * (1 - Math.min(0.33, 1 - core / s.gm) * giant ** 4)
  // Gas already transferred to a companion cannot be shed a second time.
  const gained = s.gained + (s.wind ?? 0) + Math.max(0, exchange)
  const remaining = (gm: number) => Math.max(core, gm + Math.min(0, exchange)) + gained
  if (massive(s) || x < (expands(s) ? PEAK : GIANT)) return { gm: remaining(wind), radius: large, temperature: red }

  const small = 7200 * (0.6 * SOLAR_GM / core) ** (1 / 3)
  const start = expands(s) ? PEAK : GIANT
  const shed = Math.min(1, (x - start) / (DWARF - start))
  const hot = 40000 / (1 + Math.max(0, x - DWARF) * lifetime(s) * 100) ** 0.32
  return {
    gm: remaining(wind + (core - wind) * shed),
    radius: large * (small / large) ** shed,
    temperature: red * (hot / Math.max(1, red)) ** shed,
  }
}

type WindStar = Pick<Particle, 'p' | 'v' | 'gm' | 'radius'>

/** Approximate Bondi–Hoyle capture by the strongest bound companion. Only the uncaptured wind escapes. */
export function captureWind<T extends WindStar>(donor: T, stars: readonly T[], lost: number) {
  if (lost <= 0 || stars.length < 2) return
  const speed = Math.max(15, 0.45 * Math.sqrt(2 * donor.gm / donor.radius))
  let receiver: T | undefined, efficiency = 0, radial = 0
  for (const b of stars) {
    if (b === donor) continue
    const r = Math.hypot(b.p.x - donor.p.x, b.p.y - donor.p.y, b.p.z - donor.p.z)
    if (r <= donor.radius + b.radius) continue
    const v2 = (b.v.x - donor.v.x) ** 2 + (b.v.y - donor.v.y) ** 2 + (b.v.z - donor.v.z) ** 2
    if (r * v2 >= 2 * (b.gm + donor.gm)) continue
    const fraction = 0.75 * (b.gm / r) ** 2 / (speed * (speed ** 2 + v2) ** 1.5)
    if (fraction > efficiency) { receiver = b; efficiency = fraction; radial = speed / r }
  }
  if (!receiver) return
  // Slow winds near contact exceed the fast-wind approximation. Limit their capture.
  const gm = lost * Math.min(0.25, efficiency)
  if (receiver.gm + gm === receiver.gm) return
  receiver.gm += gm
  for (const axis of ['x', 'y', 'z'] as const) {
    const flow = donor.v[axis] + (receiver.p[axis] - donor.p[axis]) * radial
    receiver.v[axis] += (flow - receiver.v[axis]) * gm / receiver.gm
  }
  return { receiver, gm }
}

export function ageLabel(s: StellarTrack) {
  const gyr = s.age * lifetime(s)
  return gyr < 1 ? `${+(gyr * 1000).toPrecision(5)} million yr` : `${+gyr.toPrecision(5)} billion yr`
}

export function luminosity(b: Body) {
  return (b.radius / 695700) ** 2 * ((b.temperature ?? 5772) / 5772) ** 4
}
