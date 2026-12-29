import { Quaternion, Vector3 } from 'three'
import { Descent, DESCENT_THRUST } from './descent.ts'
import { gravityAt } from './propulsion.ts'
import type { Ship } from './ship.ts'
import { approachRadius, arrivalRange } from './warp.ts'
import type { State } from './world.ts'

export const COMMANDS = ['Approach', 'Enter orbit', 'Land', 'Maintain altitude', 'Match velocity', 'Follow object', 'Intercept', 'Hold position', 'Face target', 'Return to Earth'] as const
export type Command = typeof COMMANDS[number] | 'Lift off'

const aim = new Vector3(), bow = new Vector3(), toward = new Vector3(), relative = new Vector3()
const centre = new Vector3(), side = new Vector3(), correction = new Quaternion(), rotation = new Quaternion()
const desired = new Vector3(), compensation = new Vector3()

/** Turn through the smallest arc, leaving the pilot's roll alone. */
export function point(ship: Ship, direction: Vector3, dt: number) {
  bow.set(0, 0, -1).applyQuaternion(ship.attitude)
  const angle = bow.angleTo(direction)
  if (angle > 1e-8) {
    correction.setFromUnitVectors(bow, direction)
    ship.attitude.premultiply(rotation.identity().slerp(correction, Math.min(1, dt * 0.48 / angle))).normalize()
  }
  return angle
}

/** Skirt the first intervening gravity well along a tangent, including departures on the far side. */
function avoid(ship: Ship, range: number) {
  let nearest: State | null = null
  for (const s of ship.world.states) {
    if (!s.exists || s === ship.target || s.body.kind === 'craft') continue
    const to = centre.subVectors(s.position, ship.position)
    const along = to.dot(aim)
    if (along <= 0 || along >= range) continue
    const margin = 1.95 * approachRadius(s) + 3
    if (to.lengthSq() - along * along >= margin * margin) continue
    nearest = s
    range = along
  }
  if (!nearest) return false
  const d = centre.subVectors(nearest.position, ship.position).length()
  centre.normalize()
  side.copy(aim).addScaledVector(centre, -centre.dot(aim))
  if (side.lengthSq() < 1e-10) {
    if (Math.abs(centre.y) > 0.94) side.set(1, 0, 0)
    else side.set(0, 1, 0)
    side.cross(centre)
  }
  // Blend through a tangent into a gentle climb. An abrupt turn here can repeatedly
  // engage and cut warp as the departure orbit moves past the avoidance radius.
  const sin = (2 * approachRadius(nearest) + 4) / d
  const angle = sin < 0.9 ? Math.asin(sin) : Math.min(1.95, Math.asin(0.9) + 2.4 * (sin - 0.9))
  aim.copy(centre).multiplyScalar(Math.cos(angle)).addScaledVector(side.normalize(), Math.sin(angle))
  return true
}

/** A continuously updated velocity goal. Impulse jets and warp retain their normal limits. */
export class Autopilot {
  phase = 'Align'
  warpLimit = Infinity
  readonly goal: State
  private readonly radius: number
  private captured = false
  private arrived = false
  private descent?: Descent
  private charging = false

  constructor(ship: Ship, readonly command: Command) {
    const local = command === 'Maintain altitude'
    const goal = this.goal = local ? ship.reference : ship.target
    const range = ship.position.distanceTo(goal.position)
    const orbit = command === 'Enter orbit' || command === 'Return to Earth'
    // A transfer must bleed off speed and build orbital velocity on finite thrust.
    // Deep gravity wells can exceed even the ship's maximum acceleration.
    const safe = Math.sqrt((goal.body.gm ?? 0) / (0.25 * ship.systems.tank.acceleration))
    const offset = arrivalRange(goal, orbit ? 3.05 : command === 'Intercept' ? 1.7 : 2.2)
    const formation = command === 'Follow object' && range >= offset && range < 3 * offset
    this.radius = local || formation ? range : Math.max(safe, offset)
    if (local) ship.pinned = goal
  }

  update(ship: Ship, dt: number, gravity: Vector3, burn: Vector3) {
    const { world, position, velocity, drive } = ship
    const { goal, command } = this
    // Reserve room to arrest interplanetary velocity before handing off to the landing jets.
    const thrust = command === 'Land' ? Math.min(DESCENT_THRUST, ship.systems.thrust) : ship.systems.thrust
    const range = toward.subVectors(goal.position, position).length()
    toward.normalize()
    burn.setScalar(0)
    if ((command === 'Land' || command === 'Lift off') && ship.ground?.host === goal) {
      drive.cut()
      this.descent ??= new Descent()
      this.phase = this.descent.update(ship, ship.ground, dt, gravity, burn, command === 'Lift off')
      return burn
    }
    if (command === 'Face target') {
      const aligned = ship.manualArcade ? ship.arcade.face(ship, dt) : point(ship, toward, dt) <= 0.01
      this.phase = aligned ? 'Track' : 'Align'
      return burn
    }

    world.motion(goal.body.id, relative).sub(velocity).negate()
    const closing = toward.dot(relative)
    const error = range - this.radius
    const local = command === 'Maintain altitude', match = command === 'Match velocity'
    const orbit = command === 'Enter orbit' || command === 'Return to Earth'
    const transfer = !local && !match
    if (transfer && ship.gear && (ship.ground?.height ?? Infinity) > 3) ship.gear = false
    // Allow time to bleed off the entire incoming velocity, including lateral drift.
    const capture = 60 + relative.lengthSq() / thrust + 3 * relative.length()
    // Once under impulse, shrinking brake distance must not keep re-engaging warp.
    if (error <= capture) this.captured = true
    if (transfer && !this.captured && !ship.rockets) {
      if (ship.systems.simulation && (ship.systems.energy < 0.13 || this.charging && ship.systems.energy < 0.85)) {
        this.charging = true
        this.phase = 'Recharge'
        drive.cut()
        return burn
      }
      this.charging = false
      // Lead a moving target during final approach. A slower warp setting can require a longer lead.
      const lead = Math.min(30, Math.max(0.8, error / drive.requested))
      aim.copy(toward).multiplyScalar(range).addScaledVector(relative, -lead).normalize()
      const detour = avoid(ship, range)
      const aligned = point(ship, aim, dt) < (drive.active ? 0.24 : 0.025)
      if (aligned && !drive.droppedAt) {
        this.phase = detour ? 'Divert' : 'Cruise'
        this.warpLimit = Math.min(error * 1.15, drive.requested)
        if (!drive.active) drive.toggle()
        return burn
      }
      drive.cut()
      this.phase = 'Align'
      // Coast while lining up. Arrest a dangerous dive before starting the transfer.
      const here = ship.ground?.host ?? ship.reference
      const gap = ship.ground?.height ?? ship.altitude
      world.motion(here.body.id, relative).sub(ship.velocity)
      if (gap < 20 && ship.ground) {
        gravityAt(world, here, burn).sub(gravity).multiplyScalar(dt * ship.rate)
        burn.add(ship.ground.motion).sub(ship.velocity).addScaledVector(ship.ground.up, 0.5)
      } else if (relative.lengthSq() / thrust + 10 * relative.length() > gap && relative.dot(centre.subVectors(position, here.position)) > 0) {
        burn.copy(relative).clampLength(0, thrust * dt * ship.rate)
      }
      return burn
    }

    drive.cut()
    const seconds = dt * ship.rate
    gravityAt(world, goal, compensation).sub(gravity)
    desired.setScalar(0)
    if (match) {
      this.phase = 'Match'
      if (relative.length() < 0.0005) ship.setReference(goal)
    } else {
      if (!local) point(ship, toward, dt)
      const limit = command === 'Land' ? Math.min(15, Math.sqrt(0.42 * goal.body.radius)) : Infinity
      const speed = Math.sign(error) * Math.min(limit, Math.abs(error) / Math.max(1.5, 2 * seconds), Math.sqrt(1.25 * thrust * Math.abs(error)))
      this.phase = local ? 'Altitude' : this.arrived ? 'Follow' : closing > speed ? 'Brake' : 'Close'
      if (local) {
        // Preserve lateral velocity. Supply only the missing centripetal acceleration.
        desired.copy(relative).addScaledVector(toward, -closing)
        compensation.addScaledVector(toward, desired.lengthSq() / range)
      }
      desired.addScaledVector(toward, speed)
      const tolerance = Math.min(0.05, this.radius * 0.01)
      if (transfer && Math.abs(error) < tolerance && (orbit ? Math.abs(closing) : relative.length()) < tolerance) {
        this.arrived = true
        ship.pinned = goal
        if (command !== 'Follow object') ship.setAssist(orbit ? 'orbit' : command === 'Approach' ? 'hold' : 'coast')
      }
    }
    return burn.copy(desired).sub(relative).addScaledVector(compensation, seconds).clampLength(0, thrust * seconds)
  }
}
