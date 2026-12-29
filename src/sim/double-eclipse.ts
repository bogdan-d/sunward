import { MakeTime } from 'astronomy-engine'
import { MathUtils, Vector3 } from 'three'
import { body, type Body } from '../data/bodies.ts'
import { datum } from './elevation.ts'
import { guest, type Change } from './experiment.ts'
import { overlap, sharedCoverage } from './shadow.ts'
import { coordinates, LocalFrame } from './surface-nav.ts'
import { SECONDS_PER_DAY, World, type State } from './world.ts'

export const DOUBLE_ECLIPSE_SITE = { name: 'South Atlantic', latitude: -8, longitude: -14 } as const
const site = new LocalFrame(coordinates(DOUBLE_ECLIPSE_SITE.latitude, DOUBLE_ECLIPSE_SITE.longitude), body('earth').radius)
const visitor = 'Iris'

/** A fast-forward display can lag a turn. Always measure at the physical instant, including on replay. */
function spinAt(world: World, seconds = 0) {
  const { body, position, spin, turnLag } = world.get('earth')
  if (!seconds && !turnLag) return spin
  const state = { body, position, spin: spin.clone() }
  World.orient(state, MakeTime(world.ut + seconds / SECONDS_PER_DAY), world.sandbox?.spinSince('earth'))
  return state.spin
}

/** Aim each circular orbit at the Sun as seen from the rotating site, then wind it
 * back to launch. Minutes set the phase, km the offset towards celestial north.
 * The moving Sun is extrapolated only for aiming. Gravity handles the whole pass. */
export function doubleEclipse(world: World, moonMinutes = 25, moonOffsetKm = 700, irisMinutes = 25, irisOffsetKm = -400) {
  const earth = world.get('earth'), sun = world.get('sun'), moon = world.get('moon').body
  const iris = { ...guest(world, moon)!, name: visitor, radius: 820, gm: moon.gm! * (820 / moon.radius) ** 3 }
  const velocity = world.velocity('earth'), relative = world.velocity('sun').sub(velocity)
  function orbit(object: Body, range: number, sense: 1 | -1, minutes: number, northKm: number) {
    const seconds = minutes * 60, spin = spinAt(world, seconds)
    const observer = site.centre.clone().multiplyScalar(datum(earth.body, site.centre)).applyQuaternion(spin)
    const light = sun.position.clone().sub(earth.position).addScaledVector(relative, seconds).sub(observer).normalize()
    const east = new Vector3(0, 1, 0).applyQuaternion(spin).cross(light).normalize()
    const north = light.clone().cross(east)
    const radial = observer.addScaledVector(north, northKm).projectOnPlane(light)
    radial.addScaledVector(light, Math.sqrt(range ** 2 - radial.lengthSq()))
    const pole = radial.clone().cross(east).normalize().multiplyScalar(sense)
    const speed = Math.sqrt((earth.body.gm! + object.gm!) / range)
    radial.applyAxisAngle(pole, -speed * seconds / range)
    return {
      at: earth.position.clone().add(radial),
      velocity: pole.cross(radial).setLength(speed).add(velocity),
    }
  }
  const changes: Change[] = [
    { kind: 'move', id: 'moon', ...orbit(moon, 420000, 1, moonMinutes, moonOffsetKm) },
    { kind: 'add', object: iris, ...orbit(iris, 250000, -1, irisMinutes, irisOffsetKm) },
  ]
  return { focus: 'earth' as const, radii: 4.2, changes }
}

/** True apparent discs at sea level. Bearing and altitude in degrees, Sun radius
 * in radians, each silhouette in solar radii on the observer's right/up axes. */
export function doubleEclipseAt(world: World) {
  const earth = world.get('earth'), sun = world.get('sun'), spin = spinAt(world)
  const normal = site.centre.clone().applyQuaternion(spin)
  const observer = earth.position.clone().addScaledVector(normal, datum(earth.body, site.centre))
  const light = sun.position.clone().sub(observer)
  const range = light.length(), sunRadius = earth.exists && sun.exists ? Math.asin(Math.min(1, sun.body.radius / range)) : 0
  light.normalize()
  const altitude = sunRadius ? Math.asin(MathUtils.clamp(light.dot(normal), -1, 1)) * MathUtils.RAD2DEG : -90
  const azimuth = site.bearing(light.clone().applyQuaternion(spin.clone().invert()))
  const right = light.clone().cross(normal)
  if (right.lengthSq() < 1e-16) right.copy(site.east).applyQuaternion(spin)
  else right.normalize()
  const up = right.clone().cross(light)

  function disc(state?: State) {
    const clear = { right: 0, up: 0, radius: 0, distance: 0, range: 0, obscuration: 0 }
    if (!state?.exists || altitude <= 0) return clear
    const to = state.position.clone().sub(observer), z = to.dot(light)
    if (z <= 0 || z >= range) return clear
    const x = to.dot(right), y = to.dot(up), r = Math.hypot(x, y)
    const distance = Math.atan2(r, z) / sunRadius, scale = distance / Math.max(r, 1e-15)
    const km = to.length(), radius = Math.asin(Math.min(1, state.body.radius / km)) / sunRadius
    return { right: x * scale, up: y * scale, radius, distance, range: km, obscuration: overlap(1, radius, distance) }
  }

  const moon = disc(world.get('moon'))
  const iris = disc(world.states.find(s => s.exists && s.body.template === 'moon' && s.body.name === visitor))
  const apart = Math.hypot(moon.right - iris.right, moon.up - iris.up)
  const shared = sharedCoverage(moon.radius, iris.radius, moon.distance, iris.distance, apart, moon.obscuration, iris.obscuration)
  const obscuration = Math.min(1, moon.obscuration + iris.obscuration - shared)
  return { normal, altitude, azimuth, sunRadius, moon, iris, shared, obscuration, total: obscuration >= 1 - 1e-12 }
}
