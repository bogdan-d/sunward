import { MakeTime } from 'astronomy-engine'
import { Vector3 } from 'three'
import { body } from '../data/bodies.ts'
import type { Change } from './experiment.ts'
import { overlap } from './shadow.ts'
import { solarEclipseAt, type EclipseObserver } from './solar-eclipse.ts'
import { coordinates } from './surface-nav.ts'
import { truePosition, World } from './world.ts'

/** Scale the current Moon about Earth. Retain its mass and inertial velocity. */
export function moonChanges(world: World, radiusFactor: number, distanceFactor: number): Change[] {
  const earth = world.get('earth'), moon = world.get('moon')
  const radius = moon.body.radius * radiusFactor
  if (!earth.exists || !moon.exists || !(radius > 0 && radius <= 1e9 && distanceFactor > 0)) return []
  const position = moon.lag ? truePosition('moon', MakeTime(world.ut), new Vector3()) : moon.position
  if (earth.position.distanceTo(position) * distanceFactor <= earth.body.radius + radius) return []
  const changes: Change[] = []
  if (radiusFactor !== 1) changes.push({ kind: 'edit', id: 'moon', values: { radius, gm: moon.body.gm } })
  if (distanceFactor !== 1) {
    const at = earth.position.clone().lerp(position, distanceFactor)
    if (!Number.isFinite(at.lengthSq())) return []
    changes.push({ kind: 'move', id: 'moon', at })
  }
  return changes
}

type Sky = ReturnType<typeof solarEclipseAt>

/** Hold the real Sun and site fixed. Only differences in the Moon's apparent disc
 * enter the calibrated sky, even when gravity has advanced since the last edit. */
export function eclipseComparison(world: World, site: EclipseObserver) {
  const original = solarEclipseAt(world.ut, site)
  const earth = world.get('earth'), moon = world.get('moon'), time = MakeTime(world.ut)
  const { radius, flattening } = body('earth')
  // Geodetic latitude specifies the normal to the ellipsoid. Use the true turn even on fast replay.
  const normal = coordinates(site.latitude, site.longitude)
  const observer = normal.clone().setY(normal.y * (1 - flattening!) ** 2)
  observer.multiplyScalar(radius / Math.sqrt(observer.dot(normal))).addScaledVector(normal, site.height / 1000)
  const spin = earth.spin.clone()
  World.orient({ body: earth.body, position: earth.position, spin }, time)
  observer.applyQuaternion(spin)
  normal.applyQuaternion(spin)

  const home = truePosition('earth', time, new Vector3())
  const reference = truePosition('moon', time, new Vector3()).sub(home)
  const light = home.negate().sub(observer), sunKm = light.length()
  const right = light.normalize().clone().cross(normal).normalize(), up = right.clone().cross(light)

  // Diameter normal to the shadow axis where the cone meets a spherical Earth.
  // One solar radius of relative parallax spans sunRadius / (1/moonKm − 1/sunKm).
  // The footprint stretches on sloping ground, especially near sunset.
  function width(sky: Sky, moonKm: number) {
    const scale = sky.sunRadius / (1 / moonKm - 1 / sunKm)
    const offset = Math.hypot(observer.dot(right) + sky.right * scale, observer.dot(up) + sky.up * scale)
    const depth = Math.sqrt(Math.max(0, radius ** 2 - offset ** 2)) - observer.dot(light)
    const umbra = (sky.moonRatio - 1) * scale + depth * sky.sunRadius
    return offset < radius + umbra ? Math.max(0, 2 * umbra) : 0
  }

  const originalKm = reference.distanceTo(observer), originalWidthKm = width(original, originalKm)
  const current = moon.lag ? reference : moon.position.clone().sub(earth.position)
  const clear = { ...original, right: 0, up: 0, moonRatio: 0, obscuration: 0, total: false }
  const km = current.distanceTo(observer), lunarRadius = moon.body.radius
  const foreground = lunarRadius > 0 && current.length() > radius + lunarRadius
    && km > lunarRadius && km < sunKm && current.dot(light) > observer.dot(light)
  if (!earth.exists || !world.get('sun').exists || !moon.exists || !foreground) {
    return { original, changed: clear, originalWidthKm, changedWidthKm: 0 }
  }

  // Geocentric and heliocentric evaluation differ at sub-millimetre precision.
  const same = current.distanceTo(reference) < 1e-6
  if (same && lunarRadius === body('moon').radius) {
    return { original, changed: original.altitude > 0 ? original : clear, originalWidthKm, changedWidthKm: originalWidthKm }
  }

  function disc(to: Vector3) {
    to.sub(observer)
    const x = to.dot(right), y = to.dot(up), r = Math.hypot(x, y)
    const scale = Math.atan2(r, to.dot(light)) / Math.max(r, 1e-15) / original.sunRadius
    return { x: x * scale, y: y * scale }
  }
  const before = disc(reference), after = same ? before : disc(current)
  const x = original.right + (after.x - before.x), y = original.up + (after.y - before.y)
  const moonRatio = original.moonRatio * (Math.asin(lunarRadius / km) / Math.asin(body('moon').radius / originalKm))
  const separation = Math.hypot(x, y)
  const sky = { ...original, right: x, up: y, moonRatio, obscuration: overlap(1, moonRatio, separation), total: separation <= moonRatio - 1 }
  return { original, changed: original.altitude > 0 ? sky : clear, originalWidthKm, changedWidthKm: width(sky, km) }
}
