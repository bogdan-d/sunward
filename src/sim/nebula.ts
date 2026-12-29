import { LIGHT_SPEED } from './relativity.ts'

// A compact group at 100 AU per unit. Stellar radii are enlarged for visibility and collision.
export const YOUNG_STARS = [
  { at: [0, 0, 0], radius: 0.075, disk: 1.65, tilt: 0.27, roll: 0.16 },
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
