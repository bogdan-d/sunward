import { MathUtils } from 'three'
import { LIGHT_SPEED } from './relativity.ts'

// Inner molecular cores only. At fixed mass and rim speed, a larger core is both
// less dense and richer in specific angular momentum. Units: AU, years, solar masses.
const MASS = 0.2, GM = 4 * Math.PI ** 2 * MASS, SPEED = 0.095 // ~0.45 km/s
const CORES = [330, 230, 430].map(radius => ({
  radius,
  freeFall: Math.PI * Math.sqrt(radius ** 3 / (8 * GM)),
  centrifugal: (radius * SPEED) ** 2 / GM,
}))

/** Free fall from rest sets a timescale, j²/GM a circularisation radius.
 * The flattening, accretion light and clearing between them are illustrative. */
export function coreAt(seconds: number, choice = 0) {
  const { radius, freeFall, centrifugal } = CORES[choice] ?? CORES[0]!
  const years = 100 * MathUtils.clamp(seconds, 0, 48), age = years - freeFall
  const fall = MathUtils.smoothstep(years, 0, freeFall)
  const disk = centrifugal * MathUtils.smoothstep(years, 0.65 * freeFall, freeFall + 650)
  const light = MathUtils.smoothstep(age, 0, 260)
  const wind = MathUtils.smoothstep(age, 100, 1100)
  // Wind up the infalling envelope, then let settled tracers orbit at Kepler's rate.
  const turn = SPEED * Math.min(years, freeFall) / (radius * (1 - 0.68 * fall))
  const orbit = Math.max(0, age) * Math.sqrt(GM / centrifugal ** 3)
  return { radius, freeFall, centrifugal, years, fall, disk, light, wind, turn, orbit }
}

// A compact group at 100 AU per unit. Stellar radii are enlarged for visibility and collision.
export const YOUNG_STARS = [
  { at: [0, 0, 0], radius: 0.075, disk: CORES[0]!.centrifugal / 100, tilt: 0.27, roll: 0.16 },
  { at: [-4.6, 2.1, -3.7], radius: 0.055, disk: 1.14, tilt: 0.87, roll: -0.62 },
  { at: [4.9, -1.3, -2.5], radius: 0.06, disk: 1.25, tilt: -0.64, roll: 0.51 },
  { at: [3.3, 3.9, 2.8], radius: 0.045, disk: 0.85, tilt: 0.32, roll: -0.92 },
  { at: [-1.9, 1.9, -7.2], radius: 0.09, disk: 0, tilt: 0, roll: 0 },
] as const

// A rotating shadow like the one Hubble saw on TW Hydrae, independent of the dust's orbital speed.
export const shadowPhase = (seconds: number) => seconds / 48 - Math.floor(seconds / 48)
export const SHADOW_YEARS = 16

export const DWARF_RADIUS = 0.08
export const LOBE_SPEED = 30 // km/s along the first outflow's axis
export const outflowAge = (seconds: number) => 5000 + 200 * Math.max(0, Math.min(48, seconds))

/** Ballistic expansion at 0.1 light-year per unit. Later episodes have a different axis and speed. */
export const lobeRadius = (age: number, speed = LOBE_SPEED, delay = 0) => Math.max(0, age - delay) * speed / LIGHT_SPEED * 10
