import type { BodyId } from '../data/bodies.ts'
import { LIGHT_SPEED as C } from './relativity.ts'

const G = 6.6743e-20 // km³/(kg s²)
/** Radius of the lens drawn around a hole. Keep normal arrivals outside it. */
export const LENS_RADIUS = 40000
export const lensRadius = (radius: number) => Math.max(2.6 * radius, LENS_RADIUS * Math.min(radius / 30, Math.cbrt(radius / 30)))

export const SIGMA = 5.670374419e-8
export const horizon = (gm: number) => 2 * gm / C ** 2

/** One reservoir per hole. Each feeding event starts a new immutable history interval. */
export interface Disk {
  ut: number
  direction: number
  host: BodyId
  gm: number
  radial: number[]
  pole: number[]
  /** Angular momentum of the inflow relative to a circular orbit, not Kerr spin. */
  spin: number
  /** Initial characteristic radius in km. Absent in older recordings. */
  radius?: number
}

export function diskAt(d: Disk, total: number, ut: number) {
  const hours = Math.max(0, (ut - d.ut) * d.direction * 24)
  const tau = 2 + 22 * d.spin
  const age = 1 + hours / tau
  const gas = d.gm * age ** (-5 / 3)
  // The unresolved disk already gravitates with its host. Only drained gas grows the horizon.
  const hole = Math.max(total - gas, total * 1e-12)
  const inner = 3 * horizon(hole)
  const radius = Math.max(4 * inner, d.radius ?? 32 * inner) * Math.cbrt(age)
  const rate = (5 / 3) * gas / (G * 3600 * (tau + hours)) // kg/s, minus the derivative of gas mass
  // Schwarzschild efficiency. Approximate photon trapping with logarithmic growth above Eddington.
  const limit = 1.26e31 * (hole / 1.32712440018e11)
  const ratio = 0.057 * rate * (C * 1000) ** 2 / limit
  const luminosity = limit * (ratio > 1 ? 1 + Math.log(ratio) : ratio)
  const power = luminosity / (4 * Math.PI * 1e6) // divide by km² to get W/m²
  const kelvin = (power / (SIGMA * inner ** 2)) ** 0.25
  const jet = Math.min(1, Math.max(0, (d.spin - 0.16) / 0.34)) * Math.min(1, Math.max(0, (ratio - 0.05) / 0.95))
  return { disk: d, hours, gas, hole, radius, inner, rate, luminosity, power, kelvin, jet }
}

export type AccretionState = ReturnType<typeof diskAt>
