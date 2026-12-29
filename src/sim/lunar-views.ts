import { MathUtils } from 'three'
import { body } from '../data/bodies.ts'
import { dateToUt } from './clock.ts'
import { overlap } from './shadow.ts'
import { coordinates, LocalFrame } from './surface-nav.ts'
import type { World } from './world.ts'

// NASA SVS, Earthrise in 4K. The 30 fps sequence starts at 16:37:19 UT. The three
// matched exposures are AS08-13-2329, AS08-14-2383 and AS08-14-2384, respectively.
// https://science.nasa.gov/svs/earthrise-in-4k/
const frame = (n: number) => dateToUt(Date.UTC(1968, 11, 24, 16, 37, 19)) + (n - 1) / (30 * 86400)
export const EARTHRISE = {
  start: frame(1411), monochrome: frame(2502), peak: frame(4224), end: frame(4955),
} as const

// A short, nearly circular arc through the Moon-fixed positions on the synchronized
// spacecraft display at frames 1 and 4224. No attempt to reconstruct the cabin roll.
const initial = coordinates(-11.72, 121.07), colour = coordinates(-11.15, 113.80)
const tangent = initial.clone().projectOnPlane(colour).normalize().negate()
const rate = colour.angleTo(initial) / (EARTHRISE.peak - frame(1))
const radius = body('moon').radius, altitude = 110
const dip = Math.acos(radius / (radius + altitude))

/** Moon-relative prograde tangent of the reconstructed arc, in km/s. */
export function apolloObserver(world: World) {
  const { zenith } = earthriseAt(world), moon = world.get('moon')
  const at = zenith.clone().applyQuaternion(moon.spin).multiplyScalar(radius + altitude).add(moon.position)
  const velocity = colour.clone().cross(tangent).cross(zenith).applyQuaternion(moon.spin)
    .multiplyScalar((radius + altitude) * rate / 86400).add(world.motion('moon'))
  return { at, velocity }
}

/** Apollo 8 on orbit four. Moon-fixed unit vectors, angles in radians except the geographic and compass readings. */
export function earthriseAt(world: World) {
  const a = rate * (world.ut - EARTHRISE.peak)
  const zenith = colour.clone().multiplyScalar(Math.cos(a)).addScaledVector(tangent, Math.sin(a))
  const earth = world.get('earth'), moon = world.get('moon'), local = moon.spin.clone().invert()
  const sight = earth.position.clone().sub(moon.position).applyQuaternion(local).addScaledVector(zenith, -radius - altitude)
  const earthRadius = Math.asin(earth.body.radius / sight.length())
  sight.normalize()
  const sun = world.get('sun').position.clone().sub(earth.position).applyQuaternion(local).normalize()
  const elevation = Math.asin(zenith.dot(sight))
  return {
    zenith, sight, sun, earthRadius, dip, elevation, clearance: elevation + dip, altitude,
    latitude: Math.asin(zenith.y) * MathUtils.RAD2DEG, longitude: Math.atan2(-zenith.z, zenith.x) * MathUtils.RAD2DEG,
    azimuth: new LocalFrame(zenith, radius).bearing(sight), illuminated: (1 - sun.dot(sight)) / 2,
  }
}

const eve = (h: number, m: number, s = 0) => dateToUt(Date.UTC(2028, 11, 31, h, m, s))
const epoch = eve(16, 52)

// The NASA greatest eclipse (16:51:58 UT) belongs to the whole Moon. A single
// site sees the Sun disappear earlier and emerge later than lunar U2 and U3.
// https://eclipse.gsfc.nasa.gov/LEplot/LEplot2001/LE2028Dec31T.pdf
export const SUNSETS = {
  start: eve(14, 24), firstContact: eve(14, 37, 49), totalityStart: eve(15, 43, 13),
  peak: eve(16, 51, 58), closest: eve(16, 54, 37), sunlightReturn: eve(18, 6, 5),
  lastContact: eve(19, 11, 21), end: eve(19, 24),
} as const

/** Earth-tracking view from 0° N, 0° E on the Moon. Lunar north up, west right.
 * Quadratics in hours fitted to JPL Horizons DE441, apparent az/el and diameters
 * (coord@301, site 0,0,0, quantities 4,13 for 399 and 10). Errors below 0.3″
 * at hourly samples over 13:52–19:52 UT. Both discs are spherical and airless.
 * https://ssd.jpl.nasa.gov/horizons/app.html */
export function sunsetsAt(ut: number) {
  const t = MathUtils.clamp((ut - epoch) * 24, -3, 3)
  const right = 0.01677943 + t * (0.52325411 + t * 0.00023808)
  const up = 0.31416596 - t * (0.06661749 + t * 0.00006311)
  const earthRadius = 0.97231819 + t * (0.00041792 - t * 0.00000139)
  const sunRadius = 0.27028639 + t * 0.00000042
  const separation = Math.hypot(right, up)
  return {
    right, up, earthRadius, sunRadius, separation, // degrees
    total: separation <= earthRadius - sunRadius,
    obscuration: overlap(sunRadius, earthRadius, separation),
  }
}
