import { MathUtils, Vector3 } from 'three'
import { SOLAR_GM } from './experiment.ts'
import { LIGHT_SPEED } from './relativity.ts'

const { clamp, euclideanModulo, smoothstep } = MathUtils
const TURN = 2 * Math.PI
export const TILT = Math.PI / 3, BEAM = 12 * Math.PI / 180

/** Tilt +Y towards +Z, then turn about the spin axis +Y. Both magnetic poles radiate. */
export function pulsarAt(seconds: number, eye: Vector3) {
  const time = euclideanModulo(seconds, 24), spin = TURN * (time - 2) / 8
  const { x, y, z } = eye, range = eye.length()
  const dot = Math.sin(TILT) * (x * Math.sin(spin) + z * Math.cos(spin)) + y * Math.cos(TILT)
  const cosine = range > 1 ? Math.min(1, Math.abs(dot) / range) : 0
  const pole = cosine < Math.cos(BEAM) ? null : dot < 0 ? 'South' : 'North'
  return { time, spin, pole, offset: Math.acos(cosine), signal: smoothstep(cosine, Math.cos(BEAM), 1) }
}

/** Magnetic colatitude runs from one surface intersection of r = L sin² θ to the other. */
export function dipole(apex: number, longitude: number, along: number, out = new Vector3()) {
  const foot = Math.asin(1 / Math.sqrt(apex))
  const theta = foot + (Math.PI - 2 * foot) * along
  const r = apex * Math.sin(theta) ** 2, across = r * Math.sin(theta)
  return out.set(across * Math.cos(longitude), r * Math.cos(theta), across * Math.sin(longitude))
}

export const FLARES = [{ apex: 2.65, longitude: 2.08 }, { apex: 3.25, longitude: 6.95 }] as const

export function magnetarAt(seconds: number) {
  const time = euclideanModulo(seconds, 24), age = time % 12
  const active = time < 12 ? 0 : 1
  const light = smoothstep(age, 1, 2.8) * (1 - smoothstep(age, 6, 10.5))
  return { time, spin: TURN * time / 24, active, light, age }
}

export const CONTACT = 20, RADIUS = 12 // playback seconds, km
const GM = 2.8 * SOLAR_GM
// Leading quadrupole loss for equal masses in circular orbit. da/dt = -K/a³ in km and physical seconds.
const K = 64 / 5 * 0.25 * GM ** 3 / LIGHT_SPEED ** 5
const START = 4 * RADIUS, TOUCH = 2 * RADIUS
const DECAY = (START ** 4 - TOUCH ** 4) / CONTACT
const separation = (time: number) => (START ** 4 - DECAY * time) ** 0.25
const angle = (km: number) => 0.4 * Math.sqrt(GM) / K * (START ** 2.5 - km ** 2.5)

/** Integrate Kepler's angular rate along the shrinking orbit. Negative times give the outgoing crests already in flight. */
export function orbitalPhase(time: number) {
  return angle(separation(Math.min(time, CONTACT)))
}

export function danceAt(seconds: number) {
  const time = clamp(seconds, 0, 40), age = Math.max(0, time - CONTACT)
  const km = separation(Math.min(time, CONTACT)), omega = Math.sqrt(GM / km ** 3)
  // Beyond contact the point-mass solution ends. Let the cores join and wind down, then fast-forward through eight days.
  const joined = smoothstep(age, 0, 1.3)
  const phase = angle(km) + omega * DECAY / (4 * K) * (1 - Math.exp(-2 * age)) / 2
  const days = Math.max(0, age - 4) / 2
  const spread = Math.log1p(0.4 * age) / Math.log(9)
  const red = smoothstep(days, 0.15, 5)
  return { time, age, phase, km: km * (1 - joined), hz: age > 0 ? 0 : omega / Math.PI, joined, days, spread, red }
}
