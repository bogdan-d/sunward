import { MathUtils, Quaternion, Vector3 } from 'three'
import { gravityAt, influence } from './propulsion.ts'
import { point } from './autopilot.ts'
import type { Ship } from './ship.ts'
import type { State, World } from './world.ts'
import { cloudRadius, oblateClouds, stretchPole } from './weather.ts'

const force = new Vector3(), relative = new Vector3(), offset = new Vector3(), axis = new Vector3()
const rotation = new Quaternion()
const up = new Vector3(), goal = new Vector3(), tangent = new Vector3()

/** Free craft share the pilot's gravity field and clock. Only the pilot advances the world. */
export class Vessel {
  readonly position = new Vector3()
  readonly velocity = new Vector3()
  readonly attitude = new Quaternion()
  lost = false
  private readonly start = new Vector3()

  constructor(readonly name: string, public host: State, readonly port = 0.023, readonly portY = -0.00166,
    readonly clearance = 0.065) {}

  /** Where to fly to on the way to it, if something stands in between. */
  way(_ship: Ship, out: Vector3) { return out.copy(this.position) }
  /** What pulls on it unopposed. */
  fall(world: World, out: Vector3) { return gravityAt(world, this, out) }

  drift(world: World, seconds: number) {
    if (this.lost) return
    this.start.subVectors(this.position, this.host.position)
    this.velocity.addScaledVector(gravityAt(world, this, force), seconds / 2)
    this.position.addScaledVector(this.velocity, seconds)
  }

  finish(world: World, seconds: number, move: Vector3, boost: Vector3) {
    if (this.lost) return
    this.position.add(move)
    this.velocity.add(boost).addScaledVector(gravityAt(world, this, force), seconds / 2)
    const end = relative.subVectors(this.position, this.host.position)
    if (oblateClouds(this.host)) {
      stretchPole(this.host, this.start)
      stretchPole(this.host, end)
    }
    const path = offset.subVectors(end, this.start)
    // Closest point of the chord in the moving host frame, including a complete crossing in one tick.
    const t = Math.max(0, Math.min(1, -this.start.dot(path) / (path.lengthSq() || 1)))
    if (this.host.exists && this.start.addScaledVector(path, t).length() <= this.host.body.radius) this.lost = true
    let best = 0
    for (const s of world.states) {
      if (!s.exists || !s.body.gm) continue
      const d2 = s.position.distanceToSquared(this.position)
      if (d2 < s.body.radius ** 2 && d2 < cloudRadius(s, relative.subVectors(this.position, s.position)) ** 2)
        this.lost = true
      const pull = influence(s, Math.sqrt(d2))
      if (pull > best) { best = pull; this.host = s }
    }
  }

  /** Positive local Z points away from the aft docking collar. */
  place(ship: Ship, range: number, speed = 0) {
    ship.attitude.copy(this.attitude)
    ship.position.set(0, this.portY, range).applyQuaternion(this.attitude).add(this.position)
    ship.velocity.set(0, 0, speed).applyQuaternion(this.attitude).add(this.velocity)
  }

  get standoff() { return 0.22 }
  range(ship: Ship) { return this.position.distanceTo(ship.position) }
  speed(ship: Ship) {
    return ship.arcade.active ? relative.subVectors(ship.velocity, this.velocity).add(ship.arcade.velocity).length()
      : this.velocity.distanceTo(ship.velocity)
  }
  captureRange(ship: Ship) { return this.port + (ship.mothership ? 0.0044 : 0.03) }

  /** Metres from capture in the port frame. Positive Z means there is still room to advance. */
  offset(ship: Ship, out = new Vector3()) {
    out.subVectors(ship.position, this.position).applyQuaternion(rotation.copy(this.attitude).invert())
    out.y -= this.portY
    out.z -= this.captureRange(ship)
    return out.multiplyScalar(1000)
  }
}

/** Fly to the clear side of a moving port, align the two craft and match velocity before capture. */
export class Docking {
  phase = 'Rendezvous'

  constructor(readonly target: Vessel, readonly mode: 'Rendezvous' | 'Dock' | 'Manual' = 'Dock') {}
  get meet() { return this.mode === 'Rendezvous' }
  get manual() { return this.mode === 'Manual' }

  /** Follow a tangent while the line to the destination crosses the primary. */
  private intercept(ship: Ship, dt: number, gravity: Vector3, out: Vector3) {
    const { target } = this, { host } = target, seconds = dt * ship.rate
    const d = up.subVectors(ship.position, host.position).length()
    up.normalize()
    const r = goal.subVectors(target.position, host.position).length()
    const margin = Math.min(host.body.radius * 1.12 + 15, (r + host.body.radius) / 2)
    const gap = target.way(ship, offset).sub(ship.position).length()
    const thrust = Math.min(0.25, ship.systems.thrust)
    const speed = Math.min(Math.sqrt(0.36 * thrust * gap), gap / Math.max(4, seconds * 2.5), 95)
    const radial = offset.normalize().dot(up)
    const closest = MathUtils.clamp(-radial * d, 0, gap)
    const obstructed = d * d + closest * (2 * radial * d + closest) < margin * margin
    if (obstructed) {
      this.phase = d < margin ? 'Climb' : 'Skirt ' + host.body.name
      tangent.copy(goal).projectOnPlane(up)
      if (tangent.lengthSq() < 1e-8) tangent.set(0, 1, 0).cross(up)
      if (tangent.lengthSq() < 1e-8) tangent.set(1, 0, 0).cross(up)
      // Favour a climb from low altitude. Limit lateral speed so thrust can bend the path.
      const rise = MathUtils.clamp((margin - d) / (margin - host.body.radius), 0.06, 1)
      const way = tangent.normalize().multiplyScalar(1 - rise).addScaledVector(up, rise).normalize()
      point(ship, way, dt)
      const local = Math.min(speed, Math.sqrt(thrust * d * 0.28))
      ship.world.motion(host.body.id, out).sub(ship.velocity).addScaledVector(way, local)
      gravityAt(ship.world, host, force)
    } else {
      this.phase = 'Intercept'
      point(ship, offset, dt)
      out.copy(target.velocity).sub(ship.velocity).addScaledVector(offset, speed)
      target.fall(ship.world, force)
    }
    return out.addScaledVector(force.sub(gravity), seconds).clampLength(0, seconds * thrust)
  }

  update(ship: Ship, dt: number, gravity: Vector3, out: Vector3) {
    const { target } = this, seconds = dt * ship.rate
    if (this.meet && target.range(ship) > 1.2) return this.intercept(ship, dt, gravity, out)
    const angle = ship.attitude.angleTo(target.attitude)
    ship.attitude.slerp(target.attitude, Math.min(1, dt * 0.62 / Math.max(1e-8, angle)))
    if (this.manual) {
      const gap = target.offset(ship, relative)
      const radius = Math.hypot(gap.x, gap.y)
      const hold = radius > 0.45
      this.phase = angle > 0.052 ? 'Aligning' : hold ? 'Centre the port' : 'Manual approach'
      // Translate in port axes. Limit each closing component to avoid skipping the collar at 100×.
      axis.copy(ship.thrust).clampLength(0, 1).multiplyScalar(ship.boost ? 24 : 8)
      if (ship.brake || angle > 0.052) axis.setScalar(0)
      const trim = (v: number, x: number) => v * x < 0
        ? Math.sign(v) * Math.min(Math.abs(v), Math.abs(x) / Math.max(2, 4 * seconds)) : v
      axis.x = trim(axis.x, gap.x)
      axis.y = trim(axis.y, gap.y)
      const stop = gap.z - (hold ? 12 : 0)
      if (axis.z < 0) axis.z = stop > 0 ? trim(axis.z, stop) : 0
      axis.applyQuaternion(target.attitude).multiplyScalar(0.001)
      target.fall(ship.world, force).sub(gravity)
      return out.copy(target.velocity).sub(ship.velocity).add(axis).addScaledVector(force, seconds)
    }
    const p = relative.subVectors(ship.position, target.position).applyQuaternion(rotation.copy(target.attitude).invert())
    const width = Math.hypot(p.x, p.y - target.portY)
    const align = angle > 0.052 || width > 0.002
    const aim = offset.set(0, target.portY, this.meet ? target.standoff : align ? target.port + 0.075 : target.captureRange(ship))
    if (p.z < target.port + 0.04 && (p.z < 0 || width > 0.038)) {
      // Detour around the main hull before crossing its docking axis.
      aim.x = Math.sign(p.x || 1) * (target.clearance + 0.02)
      if (width < target.clearance) aim.z = p.z
    }
    const error = aim.sub(p).applyQuaternion(target.attitude)
    const range = error.length()
    this.phase = this.meet ? range >= 0.002 || target.speed(ship) >= 0.0005 ? 'Matching velocity' : angle > 0.052 ? 'Aligning' : 'On station'
      : align ? 'Aligning' : range > 0.012 ? 'Approach' : 'Final approach'
    const limit = Math.min(0.095, Math.sqrt(0.006 * range), range / Math.max(3, 2 * seconds))
    axis.copy(error).setLength(limit)
    target.fall(ship.world, force).sub(gravity)
    const braking = target.speed(ship) > 0.09 ? 0.25 : 0.012
    return out.copy(target.velocity).sub(ship.velocity).add(axis).addScaledVector(force, seconds).clampLength(0, seconds * braking)
  }

  captured(ship: Ship) {
    const { target } = this
    if (this.meet || target.lost || target.speed(ship) > 0.0005 || ship.attitude.angleTo(target.attitude) > 0.052) return false
    return target.offset(ship, offset).length() < 0.7
  }
}
