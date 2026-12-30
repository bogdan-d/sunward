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
const TOUCH = 2 * RADIUS

// Peters' circular orbit decay, da/dt = -K/a³ in km and physical seconds.
const loss = (a: number, b: number) => 64 / 5 * a * b * (a + b) * SOLAR_GM ** 3 / LIGHT_SPEED ** 5
// Compare the same physical interval before contact. The original 1.4 + 1.4 pair starts at 48 km.
const RATE = ((4 * RADIUS) ** 4 - TOUCH ** 4) / (4 * loss(1.4, 1.4) * CONTACT)

// Approximate diffusion time in days (Kasen et al. 2017), opacity in cm²/g and speed in units of c.
const diffusion = (mass: number, opacity: number, speed: number) => 2.7 * Math.sqrt(mass / 0.01 * opacity * 0.1 / speed)

function binary(a: number, b: number, outcome: 'delayed' | 'survivor' | 'prompt', blue: number, red: number) {
  const gm = (a + b) * SOLAR_GM, k = loss(a, b)
  const separation = (time: number) => (TOUCH ** 4 + 4 * k * RATE * Math.max(0, CONTACT - time)) ** 0.25
  const start = separation(0) ** 2.5, factor = 0.4 * Math.sqrt(gm) / k
  const angle = (km: number) => factor * (start - km ** 2.5)
  const blueTime = diffusion(blue, 0.5, 0.25), redTime = diffusion(red, 5, 0.15)
  return { a, b, gm, separation, angle, outcome, blue, red, blueTime, redTime, ejecta: blue + red }
}

// Illustrative outcomes and blue/red ejecta masses in solar units. The dense matter equation of state is uncertain.
export const BINARIES = [
  binary(1.4, 1.4, 'delayed', 0.015, 0.035),
  binary(1.3, 1.1, 'survivor', 0.045, 0.015),
  binary(1.9, 1.5, 'prompt', 0, 0.006),
] as const

/** Integrate Kepler's angular rate along the shrinking orbit. Negative times give the outgoing crests already in flight. */
export function orbitalPhase(time: number, pair = BINARIES[0]) {
  return pair.angle(pair.separation(time))
}

const escaped = (mass: number, days: number, duration: number) => mass ? mass * -Math.expm1(-((days / duration) ** 2)) : 0

export function danceAt(seconds: number, pair = BINARIES[0]) {
  const time = clamp(seconds, 0, 40), age = Math.max(0, time - CONTACT)
  const distance = pair.separation(time), omega = Math.sqrt(pair.gm / distance ** 3)
  // Beyond contact the point-mass solution ends. Let the cores join and wind down, then fast-forward through eight days.
  const joined = smoothstep(age, 0, 1.3), km = distance * (1 - joined)
  const first = km * pair.b / (pair.a + pair.b), second = first - km
  const phase = pair.angle(distance) + omega * RATE * (1 - Math.exp(-2 * age)) / 2
  const collapse = pair.outcome === 'prompt' ? smoothstep(age, 0.45, 1.3)
    : pair.outcome === 'delayed' ? smoothstep(age, 2.4, 3.4) : 0
  const days = Math.max(0, age - 4) / 2
  const spread = Math.log1p(0.4 * age) / Math.log(9)
  const blue = escaped(pair.blue, days, pair.blueTime), infrared = escaped(pair.red, days, pair.redTime)
  // Radioactive heating ~10¹⁰ erg/s/g at one day. Luminosity in millions of Suns, with a schematic cooling tint.
  const luminosity = days > 0 ? 5200 * (blue + infrared) * days ** -1.3 : 0
  const blueFraction = days > 0 ? blue / (blue + infrared) : 1
  const red = pair.blue ? 1 - blueFraction * (1 - smoothstep(days, 0, 3 * pair.blueTime)) : joined
  return { time, age, phase, km, first, second, hz: age > 0 ? 0 : omega / Math.PI, joined, collapse, days, spread, red, luminosity }
}
