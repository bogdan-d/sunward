import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import type { Ship } from './ship.ts'

const { clamp, damp } = MathUtils
/** Steepest climb or dive, radians. Beyond it the ship would tip over backwards. */
const STEEPEST = 1.4
/** The nose may wander this far before the view turns after it, radians. */
const SLACK = 0.1
/** A snap turn, radians, and the seconds before the next, so that a hand pointing aside does not whirl the view around. */
const SNAP = Math.PI / 6, REST = 0.4
const UP = new Vector3(0, 1, 0)
const pose = new Euler(0, 0, 0, 'YXZ'), inverse = new Quaternion(), turn = new Quaternion(), still = new Quaternion()
const way = new Vector3(), up = new Vector3()

/** How far left (yaw) and up (pitch) something is, radians. */
const yawOf = (v: Vector3) => Math.atan2(-v.x, -v.z)
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

/**
 * What someone with a headset sees from behind the ship. The view has a horizon of its own: it turns to stay behind the
 * nose, but never pitches or rolls with it. The ship climbs, dives and turns in front of them, and levels its wings with the view.
 */
export class Chase {
  readonly attitude = new Quaternion()
  /** How often it has jumped to another place. The headset goes dark for each. */
  cuts = 0
  private rest = 0

  /** Straight behind the ship at once, for a cut. */
  settle(ship: Ship) {
    this.attitude.copy(ship.attitude)
    if (ship.manualArcade) this.attitude.multiply(turn.setFromAxisAngle(way.set(1, 0, 0), -ship.arcade.pitch))
    const above = this.above(ship)
    if (above) this.attitude.premultiply(turn.setFromUnitVectors(up.copy(UP).applyQuaternion(this.attitude), above.up))
    this.attitude.normalize()
  }

  /** Which way is up at a dock or near a world, and how fast to level with it. In open space the view keeps the horizon it has. */
  private above(ship: Ship): { up: Vector3; rate: number } | undefined {
    const { host } = ship
    if (ship.docking || ship.moored) return { up: way.copy(UP).applyQuaternion(ship.attitude), rate: 0.5 }
    const ground = ship.landed ? ship.ground : ship.radar
    if (ground) return { up: way.copy(ground.up), rate: 0.5 }
    way.subVectors(ship.position, host.position)
    if (ship.arcade.leveling) return { up: way.normalize(), rate: 0.7 }
    // Start early on the way down, so that a world ahead sinks below them slowly.
    if (ship.manualArcade && !ship.ice && way.length() < 2 * host.body.radius) return { up: way.normalize(), rate: 0.25 }
  }

  private read(ship: Ship) {
    return pose.setFromQuaternion(inverse.copy(this.attitude).invert().multiply(ship.attitude), 'YXZ')
  }

  private write(ship: Ship) {
    ship.attitude.setFromEuler(pose).premultiply(this.attitude).normalize()
    if (ship.manualArcade) ship.arcade.pitch = pose.x
  }

  /** The turn that brings the nose closer to a direction in the world. */
  towards(ship: Ship, course: Vector3, dt: number) {
    const { x, y } = this.read(ship)
    way.copy(course).applyQuaternion(inverse.copy(this.attitude).invert()).normalize()
    // straight up or down there is no left or right
    const yaw = Math.hypot(way.x, way.z) < 0.1 ? 0 : wrap(yawOf(way) - y)
    const pitch = (ship.hovering ? 0 : clamp(Math.asin(clamp(way.y, -1, 1)), -STEEPEST, STEEPEST)) - x
    const angle = Math.hypot(yaw, pitch)
    const share = angle ? Math.min(1 - Math.exp(-6 * dt), 2.2 * ship.sensitivity * dt / angle) : 0
    return { pitch: pitch * share, yaw: yaw * share }
  }

  /** Turn the ship left and right, up and down as they are seen from behind it. Only the ship rolls, not the view. */
  steer(ship: Ship, pitch: number, yaw: number, roll: number) {
    this.read(ship)
    pose.y += yaw
    pose.z += roll
    pose.x = clamp(pose.x + pitch, -STEEPEST, STEEPEST)
    this.write(ship)
  }

  /** Follow the ship after it has moved. */
  follow(ship: Ship, dt: number) {
    // The view behind the jump curtain is another place.
    if (ship.jumpTime >= 1) return this.settle(ship)
    const { attitude } = this, { leveling } = ship.arcade
    this.read(ship)
    const above = this.above(ship)
    let tilt = 0
    if (above) {
      up.copy(UP).applyQuaternion(attitude)
      tilt = up.angleTo(above.up)
      if (tilt > 1e-5) {
        const step = Math.min(tilt * (1 - Math.exp(-1.6 * dt)), above.rate * dt)
        attitude.premultiply(turn.setFromUnitVectors(up, above.up).slerp(still, 1 - step / tilt)).normalize()
      }
    }
    // Guidance expects the attitude it left.
    const guided = ship.autopilot || ship.docking || ship.burn || ship.approaching || ship.holding
    if (ship.steersByView && !guided && !ship.secured && !ship.impact && !ship.jumpTime) {
      if (ship.manualArcade || ship.hovering) pose.z = damp(pose.z, 0, 4, dt)
      if (leveling || ship.hovering) pose.x = damp(pose.x, 0, 4, dt)
      if (leveling && tilt < 0.01 && Math.abs(pose.x) < 0.01) ship.arcade.leveling = false
      this.write(ship)
    }
    // Parked, the sticks look around instead.
    if (ship.secured || ship.inspecting) return
    const lead = Math.abs(pose.y)
    this.rest -= dt
    // A flick of the stick turns the ship by one step, wherever its nose was within the last.
    const step = ship.snapTurns ? this.rest <= 0 && lead > SNAP / 2 + 0.01 ? SNAP : 0
      : Math.min(Math.max(0, lead - SLACK) * (1 - Math.exp(-1.6 * ship.sensitivity * dt)), 1.2 * dt)
    if (step && ship.snapTurns) this.rest = REST
    // Seen from below, a climbing ship can swing its nose round with hardly any turn at all.
    if (step) attitude.multiply(turn.setFromAxisAngle(UP, Math.sign(pose.y) * step * (ship.snapTurns ? 1 : Math.cos(pose.x)))).normalize()
  }
}
