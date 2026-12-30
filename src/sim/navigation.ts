import { Vector3 } from 'three'
import { Orbit } from './kepler.ts'
import { apsides } from './observe.ts'
import { compactCoast } from './compact.ts'
import { isHole } from './experiment.ts'
import type { Ship } from './ship.ts'
import { cloudRadius, oblateClouds, stretchPole } from './weather.ts'
import { SECONDS_PER_DAY, type State } from './world.ts'

const DEG = 180 / Math.PI

/** Horizon in the local north/east/up frame, independent of where the pilot is looking. */
export function attitude(ship: Ship, host: State) {
  const up = ship.position.clone().sub(host.position).normalize()
  const east = new Vector3(0, 1, 0).applyQuaternion(host.spin).cross(up)
  if (east.lengthSq() < 1e-12) east.set(1, 0, 0).applyQuaternion(host.spin)
  east.normalize()
  const north = up.clone().cross(east)
  const bow = new Vector3(0, 0, -1).applyQuaternion(ship.attitude)
  const local = up.applyQuaternion(ship.attitude.clone().invert())
  return {
    heading: (360 + Math.atan2(bow.dot(east), bow.dot(north)) * DEG) % 360,
    pitch: Math.asin(Math.max(-1, Math.min(1, -local.z))) * DEG,
    roll: Math.atan2(local.x, local.y) * DEG,
  }
}

/** Short straight-line checks supplement the curved prediction around the reference body. */
function otherThreat(ship: Ship, host: State, seconds: number) {
  let body: State | null = null
  const p = new Vector3(), v = new Vector3()
  for (const s of ship.world.states) {
    if (!s.exists || s === host || s.body.kind === 'craft') continue
    const radius = s.body.radius
    const range = p.subVectors(ship.position, s.position).length()
    // Only sample distant ephemeris velocities when a close pass is plausible.
    if (!ship.world.sandbox && range > radius + (ship.velocity.length() + 150) * 120) continue
    ship.world.motion(s.body.id, v).sub(ship.velocity)
    if (oblateClouds(s)) {
      stretchPole(s, p)
      stretchPole(s, v)
    }
    const dot = p.dot(v), a = v.lengthSq(), disc = dot ** 2 - a * (p.lengthSq() - radius ** 2)
    if (dot <= 0 || disc < 0) continue
    const t = (dot - Math.sqrt(disc)) / a
    if (t >= 0 && t < Math.min(seconds, 120)) { body = s; seconds = t }
  }
  return { body, seconds }
}

export function flightReadings(ship: Ship) {
  const { world, position, velocity, target, reference: host } = ship
  const mu = host.body.gm ?? 0
  const p = position.clone().sub(host.position)
  // Near a solid world the local datum can be kilometres below the equatorial radius.
  const radius = ship.ground?.host === host && p.length() < host.body.radius * 1.25
    ? ship.ground.radius(p.clone().normalize().applyQuaternion(host.spin.clone().invert())) + ship.ground.bottom(ship.gear)
    : cloudRadius(host, p)
  const v = world.motion(host.body.id).sub(velocity).negate()
  const offset = target.position.clone().sub(position)
  const range = offset.length()
  const relative = world.motion(target.body.id).sub(velocity).negate()
  if (ship.arcade.active) relative.add(ship.arcade.velocity)
  if (ship.drive.active) relative.add(new Vector3(0, 0, -ship.drive.speed).applyQuaternion(ship.attitude))
  const closing = offset.normalize().dot(relative)
  const eta = closing > 0.001 ? Math.max(0, range - (target === host ? radius : target.body.radius)) / closing : Infinity
  const model = world.sandbox?.gravity
  const compact = mu && p.lengthSq() && isHole(host.body) && model === 'Relativistic'
    ? compactCoast(p, v, mu, radius) : null
  const course = compact?.course ?? (mu && p.lengthSq() ? apsides(p, v, mu) : null)
  const orbit = !compact && course ? Orbit.fromState(p, v.clone().multiplyScalar(SECONDS_PER_DAY), mu * SECONDS_PER_DAY ** 2, 0) : null
  const hit = compact?.hit ?? (orbit && course && course.near < radius ? orbit.inwardCrossing(radius) * SECONDS_PER_DAY : Infinity)
  // The carrier would coast on shuttle launch, even when the pilot is holding still in Arcade.
  const threat = otherThreat(ship, host, hit)
  const danger = ship.impact || ship.landed || ship.drive.active || ship.jumpTime || ship.arcade.active || !Number.isFinite(threat.seconds)
    ? null : { body: threat.body ?? host, seconds: threat.seconds }
  return { host, target, radius, p, v, course, orbit, compact, model, hit, danger, coastImpact: threat.seconds, closing, eta, ...attitude(ship, host) }
}

export type FlightReadings = ReturnType<typeof flightReadings>

/** Project the coasting path in its orbital plane. Stop at contact or at the edge of the local plot. */
export function trace(reading: FlightReadings) {
  if (reading.compact) return reading.compact.points
  const { orbit, p, hit, radius } = reading
  const points: [number, number][] = []
  if (!orbit) return points
  const x = p.clone().normalize(), y = orbit.normal.cross(x)
  const from = orbit.anomaly(0)
  const turn = 2 * Math.PI
  let end = orbit.closed ? from + turn : orbit.anomalyAt(p.length() * 5)
  if (Number.isFinite(hit)) {
    end = orbit.anomaly(hit / SECONDS_PER_DAY)
    if (orbit.closed && end < from) end += turn
  }
  const sample = new Vector3()
  for (let i = 0; i <= 96; i++) {
    orbit.pointAt(from + (end - from) * i / 96, sample)
    points.push([sample.dot(x), sample.dot(y)])
    if (sample.length() > 5 * p.length() || sample.length() < radius) break
  }
  return points
}
