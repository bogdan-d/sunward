import { MakeTime } from 'astronomy-engine'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { body } from '../data/bodies.ts'
import { dateToUt } from './clock.ts'
import { datum } from './elevation.ts'
import { Orbit } from './kepler.ts'
import { LIGHT_SPEED } from './relativity.ts'
import { coordinates } from './surface-nav.ts'
import { SECONDS_PER_DAY, truePosition, World } from './world.ts'

const jupiter = body('jupiter')
const { DEG2RAD } = MathUtils
const pole = new Vector3(0, 1, 0)
const spinRate = 2 * Math.PI / (jupiter.day! * SECONDS_PER_DAY)

/** Reconstruct the last few days of each approach as a two-body orbit ending at the published site. */
function fragment<Name extends string>(name: Name, july: string, latitude: number, west: number, speed: number, incidence: number, azimuth: number, strength: number) {
  // The published times are Earth reception times. Put the flash on the clock at Jupiter, to the nearest second.
  const ms = Date.parse(`1994-07-${july}Z`), received = dateToUt(ms)
  const earth = truePosition('earth', MakeTime(received), new Vector3())
  const position = truePosition('jupiter', MakeTime(received), new Vector3())
  const delay = earth.distanceTo(position) / LIGHT_SPEED
  truePosition('jupiter', MakeTime(received - delay / SECONDS_PER_DAY), position)
  const ut = dateToUt(ms - 1000 * Math.round(earth.distanceTo(position) / LIGHT_SPEED))
  const spin = new Quaternion()
  World.orient({ body: jupiter, position, spin }, MakeTime(ut))

  // Jovicentric latitude, System III west longitude. Incidence is from vertical, azimuth north through west.
  const site = coordinates(latitude, -west)
  const up = site.clone().setY(site.y / (1 - jupiter.flattening!) ** 2).normalize()
  const east = pole.clone().cross(site).normalize(), north = up.clone().cross(east)
  const through = speed * Math.sin(incidence * DEG2RAD)
  const velocity = up.multiplyScalar(-speed * Math.cos(incidence * DEG2RAD))
    .addScaledVector(north, through * Math.cos(azimuth * DEG2RAD))
    .addScaledVector(east, -through * Math.sin(azimuth * DEG2RAD))
  site.multiplyScalar(datum(jupiter, site))
  // The tabulated speed is relative to the atmosphere. Add the cloud tops' eastward motion.
  velocity.addScaledVector(pole.clone().cross(site), spinRate)
  // Near escape, even 0.2% in the entry speed shifts the tail of the train by several Jupiter radii.
  // Keep the entry direction and fit the energy to the common ~26.75 million km semimajor axis (Table 4).
  const inertial = Math.sqrt(jupiter.gm! * (2 / site.length() - 1 / 26_750_000))
  const orbit = Orbit.fromState(site.clone().applyQuaternion(spin), velocity.applyQuaternion(spin).setLength(inertial * SECONDS_PER_DAY), jupiter.gm! * SECONDS_PER_DAY ** 2, ut)
  return { name, ut, received, latitude, west, speed, orbit, site, strength } as const
}

// Chodas & Yeomans (1996), Tables 5 and 6. Only the 21 fragments with orbit solutions, excluding lost J and M.
// https://doi.org/10.1017/S025292110011543X
// Last column is visual weight, guided by HST ejecta classes. Zero leaves no persistent visible scar.
export const SHOEMAKER_FRAGMENTS = [
  fragment('A',  '16T20:10:40', -43.35, 184, 61.23, 43.30, 14.37, 0.62),
  fragment('B',  '17T02:50:00', -43.22,  67, 61.12, 43.27, 13.34, 0.19),
  fragment('C',  '17T07:10:50', -43.47, 222, 61.29, 43.29, 14.89, 0.53),
  fragment('D',  '17T11:52:30', -43.53,  33, 61.29, 43.25, 14.91, 0.24),
  fragment('E',  '17T15:11:40', -43.54, 153, 61.31, 43.26, 15.08, 0.61),
  fragment('F',  '18T00:35:45', -43.68, 135, 61.23, 43.12, 14.33, 0),
  fragment('G',  '18T07:33:33', -43.66,  26, 61.36, 43.24, 15.59, 1),
  fragment('H',  '18T19:31:59', -43.79,  99, 61.39, 43.20, 15.86, 0.64),
  fragment('K',  '19T10:24:17', -43.86, 278, 61.46, 43.21, 16.48, 0.92),
  fragment('L',  '19T22:16:49', -43.96, 348, 61.50, 43.18, 16.86, 0.98),
  fragment('N',  '20T10:29:20', -44.31,  71, 61.48, 43.00, 16.73, 0.22),
  fragment('P2', '20T15:21:11', -44.69, 249, 61.40, 42.75, 15.93, 0),
  fragment('P1', '20T16:32:35', -45.02, 293, 61.28, 42.49, 14.77, 0),
  fragment('Q2', '20T19:44:00', -44.32,  46, 61.53, 43.02, 17.15, 0.21),
  fragment('Q1', '20T20:13:53', -44.00,  63, 61.57, 43.21, 17.59, 0.58),
  fragment('R',  '21T05:34:57', -44.10,  42, 61.60, 43.17, 17.80, 0.55),
  fragment('S',  '21T15:16:30', -44.22,  33, 61.61, 43.12, 17.96, 0.84),
  fragment('T',  '21T18:09:56', -45.01, 141, 61.41, 42.59, 16.06, 0),
  fragment('U',  '21T22:00:02', -44.48, 278, 61.55, 42.95, 17.38, 0),
  fragment('V',  '22T04:23:20', -44.47, 149, 61.58, 42.98, 17.69, 0),
  fragment('W',  '22T08:06:16', -44.13, 283, 61.68, 43.20, 18.57, 0.59),
] as const

const fragments = SHOEMAKER_FRAGMENTS, main = fragments.find(f => f.name === 'G')!
const first = fragments[0].ut, peak = main.ut, last = fragments.at(-1)!.ut
const minute = 1 / 1440
export const SHOEMAKER = {
  start: first - 10 * minute, first, approach: peak - 10 * minute, peak,
  plume: peak + 8 * minute, scars: peak + 105 * minute, last, end: last + 105 * minute,
} as const

// Look across the predawn limb from the south. G rotates to the middle of the disc in the next 105 minutes.
export const SHOEMAKER_VIEW = { yaw: 1.53, pitch: -0.75, radii: 4.1 } as const

/** A wider field from the bridge. Aim between the impact and the centre of Jupiter. Both points in heliocentric km. */
export function shoemakerObserver(world: World) {
  const { yaw, pitch } = SHOEMAKER_VIEW, centre = world.get('jupiter').position
  const at = new Vector3().setFromSphericalCoords(jupiter.radius * 2.7, Math.PI / 2 - pitch, yaw).add(centre)
  const face = main.orbit.position(peak).multiplyScalar(0.5).add(centre)
  return { at, face }
}

const readings = Array.from({ length: fragments.length + 1 }, (_, count) => ({
  count, total: fragments.length, last: fragments[count - 1], next: fragments[count],
} as const))

/** The same pair of events brackets a given instant when playing, scrubbing or reversing. */
export function shoemakerAt(ut: number) {
  let count = 0
  while (count < fragments.length && fragments[count]!.ut <= ut) count++
  return readings[count]!
}
