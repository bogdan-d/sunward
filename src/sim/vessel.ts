import { Quaternion, Vector3 } from 'three'
import { gravityAt } from './propulsion.ts'
import type { Ship } from './ship.ts'
import type { State, World } from './world.ts'

const force = new Vector3(), relative = new Vector3(), offset = new Vector3(), axis = new Vector3()
const rotation = new Quaternion()

/** Free craft share the pilot's gravity field and clock. Only the pilot advances the world. */
export class Vessel {
  readonly position = new Vector3()
  readonly velocity = new Vector3()
  readonly attitude = new Quaternion()
  lost = false
  private readonly start = new Vector3()

  constructor(readonly name: string, public host: State, readonly port = 0.023) {}

  drift(world: World, seconds: number) {
    if (this.lost) return
    this.start.subVectors(this.position, this.host.position)
    this.velocity.addScaledVector(gravityAt(world, this.position, force), seconds / 2)
    this.position.addScaledVector(this.velocity, seconds)
  }

  finish(world: World, seconds: number, move: Vector3, boost: Vector3) {
    if (this.lost) return
    this.position.add(move)
    this.velocity.add(boost).addScaledVector(gravityAt(world, this.position, force), seconds / 2)
    const end = relative.subVectors(this.position, this.host.position)
    const path = offset.subVectors(end, this.start)
    // Closest point of the chord in the moving host frame, including a complete crossing in one tick.
    const t = Math.max(0, Math.min(1, -this.start.dot(path) / (path.lengthSq() || 1)))
    if (this.host.exists && this.start.addScaledVector(path, t).length() <= this.host.body.radius) this.lost = true
    let best = 0
    for (const s of world.states) {
      if (!s.exists || !s.body.gm) continue
      const d2 = s.position.distanceToSquared(this.position)
      if (d2 < s.body.radius ** 2) this.lost = true
      const pull = s.body.gm / d2
      if (pull > best) { best = pull; this.host = s }
    }
  }

  /** Positive local Z points away from the aft docking collar. */
  place(ship: Ship, range: number, speed = 0) {
    ship.attitude.copy(this.attitude)
    ship.position.set(0, -0.00166, range).applyQuaternion(this.attitude).add(this.position)
    ship.velocity.set(0, 0, speed).applyQuaternion(this.attitude).add(this.velocity)
  }

  range(ship: Ship) { return this.position.distanceTo(ship.position) }
  speed(ship: Ship) { return this.velocity.distanceTo(ship.velocity) }
}

/** Fly to the clear side of a moving port, align the two craft and match velocity before capture. */
export class Docking {
  phase = 'Rendezvous'

  constructor(readonly target: Vessel) {}

  update(ship: Ship, dt: number, gravity: Vector3, out: Vector3) {
    const { target } = this, seconds = dt * ship.rate
    const angle = ship.attitude.angleTo(target.attitude)
    ship.attitude.slerp(target.attitude, Math.min(1, dt * 0.62 / Math.max(1e-8, angle)))
    const p = relative.subVectors(ship.position, target.position).applyQuaternion(rotation.copy(target.attitude).invert())
    const width = Math.hypot(p.x, p.y + 0.00166)
    const align = angle > 0.052 || width > 0.002
    const aim = offset.set(0, -0.00166, target.port + (align ? 0.061 : 0.0044))
    if (p.z < 0.045 && (p.z < 0 || width > 0.038)) {
      // Detour around the main hull before crossing its docking axis.
      aim.x = p.x < 0 ? -0.082 : 0.082
      if (width < 0.065) aim.z = p.z
    }
    const error = aim.sub(p).applyQuaternion(target.attitude)
    const range = error.length()
    this.phase = align ? 'Aligning' : range > 0.012 ? 'Approach' : 'Final approach'
    const limit = Math.min(0.095, Math.sqrt(0.006 * range), range / Math.max(3, 2 * seconds))
    axis.copy(error).setLength(limit)
    gravityAt(ship.world, target.position, force).sub(gravity)
    return out.copy(target.velocity).sub(ship.velocity).add(axis).addScaledVector(force, seconds).clampLength(0, seconds * 0.012)
  }

  captured(ship: Ship) {
    const { target } = this
    if (target.speed(ship) > 0.0005 || ship.attitude.angleTo(target.attitude) > 0.052) return false
    const point = offset.set(0, -0.00166, target.port + 0.0044).applyQuaternion(target.attitude).add(target.position)
    return point.distanceTo(ship.position) < 0.0007
  }
}
