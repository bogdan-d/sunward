import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { fieldBlock } from './expeditions.ts'
import { BOW } from './plating.ts'
import type { Ship } from './ship.ts'
import { Vessel } from './vessel.ts'

const zero = new Vector3(), relative = new Vector3(), step = new Vector3(), before = new Vector3()
const rotation = new Quaternion()
const hull = 32
const swing = new Vector3(9, 3, 4), drift = swing.length()
export const RELAY_RADIUS = 4
const relay = new Vector3(-47, 26, -258)
const passage = [
  { name: 'Fly to gap', at: new Vector3(2, 36, -116) },
  { name: 'Slip to port', at: new Vector3(-47, 36, -148) },
  { name: 'Match drift', at: new Vector3(-47, 26, -198) },
]
// An open lane through two shoulders of ice. The second gap is to port.
const channel = [
  [-64, 3, -74, 22], [63, -8, -82, 25], [19, 0, -184, 23], [-106, 4, -198, 17],
  [-37, -8, -335, 24], [89, 11, -312, 22], [9, 48, -272, 13], [54, -3, 62, 16],
] as const

export function ringBlock(ship: Ship) {
  const { exists, body } = ship.world.get('saturn')
  return fieldBlock(ship) || (!exists || body.remnant || !body.gm ? 'Saturn’s rings are unavailable.' : '')
}

/** A coasting reference in the A ring. Motion inside this small patch is
 * in metres and pilot seconds, independent of the selected orbital rate. */
export class RingIce extends Vessel {
  override get standoff() { return 0 }
  readonly rocks
  readonly pilot = new Vector3()
  private readonly nearby: number[] = []
  time = 0
  nearest = Infinity
  readonly impact = new Vector3()
  strikeAge = Infinity
  warning = false
  stopped = false
  private announced = false

  constructor(ship: Ship, public tracking = false) {
    super('Saturn’s rings', ship.world.get('saturn'), 0, 0, 0)
    const pole = new Vector3(0, 1, 0).applyQuaternion(this.host.spin)
    const radial = new Vector3().subVectors(ship.world.get('sun').position, this.host.position)
      .projectOnPlane(pole).normalize().applyAxisAngle(pole, .86)
    this.position.copy(this.host.position).addScaledVector(radial, 128000)
    this.velocity.crossVectors(pole, radial).setLength(Math.sqrt(this.host.body.gm! / 128000)).add(ship.world.motion('saturn'))
    this.attitude.setFromRotationMatrix(new Matrix4().lookAt(radial, zero, pole))

    let seed = 7503
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
    this.rocks = Array.from({ length: 256 }, (_, i) => {
      const slot = channel[i], at = new Vector3()
      if (slot) at.set(slot[0], slot[1], slot[2])
      else {
        do at.set(1760 * (random() - .5), 104 * (random() - .5), 1760 * (random() - .5))
        while (Math.abs(at.x) < 154 && at.z > -370 && at.z < 135)
      }
      return { at, origin: at.clone(), radius: slot?.[3] ?? 3 + random() ** 2 * 24,
        spin: (random() - .5) * .32, phase: random() * 6.28, broken: false }
    })
  }

  get relay() { return this.tracking ? relay : undefined }
  get rangeToSignal() { return this.pilot.distanceTo(relay) }

  /** One short assisted leg at a time. Leave the last stretch to the suit. */
  get nextLeg() {
    if (!this.tracking) return
    const { x, y, z } = this.pilot
    if (Math.abs(x) > 68 || Math.abs(y) > 50 || z > 40 || z < -205) return
    const leg = z > -114 ? passage[0] : z > -146 || Math.abs(x + 47) > 5 || y < 20 ? passage[1]
      : z > -196 ? passage[2] : undefined
    if (!leg) return
    // A pilot can rejoin off the centreline. Check the whole segment against
    // the full range of each rock's motion, regardless of the starting time.
    step.subVectors(leg.at, this.pilot)
    const lengthSq = step.lengthSq() || 1
    for (const rock of this.rocks) {
      if (rock.broken) continue
      relative.subVectors(rock.origin, this.pilot)
      const t = MathUtils.clamp(relative.dot(step) / lengthSq, 0, 1)
      if (relative.addScaledVector(step, -t).lengthSq() <= (hull + rock.radius + drift) ** 2) return
    }
    return leg
  }

  signalDirection(out: Vector3) {
    return out.subVectors(relay, this.pilot).applyQuaternion(this.attitude)
  }

  /** Metres in the ship's airlock frame, including after a manual approach. */
  fromHatch(ship: Ship, out: Vector3) {
    this.signalDirection(out).applyQuaternion(rotation.copy(ship.attitude).invert())
    out.z += BOW
    return out
  }

  guidance(ship: Ship) {
    if (ship.echoes.inspected) return ship.echoes.choice ? 'Echoes recorded' : 'Return to Ops → Signal'
    if (ship.arcade.leg) return 'Crossing ice · Thrust to cancel'
    const p = this.signalDirection(relative).applyQuaternion(rotation.copy(ship.attitude).invert())
    const range = p.length()
    if (range < 90 && -p.z > .97 * range) return this.speed(ship) > .0005 ? 'Brake for EVA' : 'Leave seat · Airlock'
    const yaw = Math.round(Math.atan2(p.x, -p.z) * 180 / Math.PI)
    const pitch = Math.round(Math.atan2(p.y, Math.hypot(p.x, p.z)) * 180 / Math.PI)
    const side = Math.abs(yaw) > 4 ? Math.abs(yaw) + '° ' + (yaw > 0 ? 'right' : 'left') : ''
    const rise = Math.abs(pitch) > 4 ? Math.abs(pitch) + '° ' + (pitch > 0 ? 'up' : 'down') : ''
    return 'Signal ' + Math.round(range) + ' m · ' + ([side, rise].filter(Boolean).join(' ') || 'ahead')
  }

  get status() {
    if (this.strikeAge < 2.5) return 'Ice strike · Fragment shattered'
    if (!Number.isFinite(this.nearest)) return 'Ring passage clear'
    if (this.pilot.lengthSq() > 800 ** 2) return 'Free flight in ' + Math.ceil(1000 - this.pilot.length()) + ' m'
    const gap = Math.max(0, Math.round(this.nearest))
    return (this.warning ? 'Ice ahead · Brake' : gap < 12 ? 'Ice close' : 'Ring ice') + ' · ' + gap + ' m clear'
  }

  private locate(ship: Ship) {
    this.pilot.subVectors(ship.position, this.position).multiplyScalar(1000).applyQuaternion(rotation.copy(this.attitude).invert())
  }

  sweep(ship: Ship, dt: number, travelSeconds = dt) {
    before.copy(this.pilot)
    this.locate(ship)
    this.stopped = false
    // Keep the bow clear of the transmitter, even on a boosted pass.
    if (this.tracking && dt) {
      relative.subVectors(before, relay)
      if (relative.lengthSq() > 50 ** 2) this.announced = false
      step.subVectors(this.pilot, before)
      const length = step.length()
      step.normalize()
      const along = -relative.dot(step)
      const chord = 48 ** 2 - relative.addScaledVector(step, along).lengthSq()
      if (along > 0 && chord > 0 && along - Math.sqrt(chord) < length) {
        this.pilot.copy(before).addScaledVector(step, Math.max(0, along - Math.sqrt(chord) - .01))
        ship.position.copy(this.pilot).multiplyScalar(.001).applyQuaternion(this.attitude).add(this.position)
        ship.velocity.copy(this.velocity)
        this.stopped = true
        // Small orbital corrections at the boundary must not keep cancelling
        // controls or the next field trip while its assets are loading.
        if (!this.announced || ship.drive.active || ship.autopilot || ship.burn || ship.docking) ship.stopFlight()
        else ship.arcade.halt()
        if (!this.announced) ship.lab.say('Signal nearby · Automatic stop')
        this.announced = true
      }
    }
    this.time += dt
    this.strikeAge += dt
    this.nearest = Infinity
    this.warning = false
    this.nearby.length = 0
    // Only extrapolate as far as the stop on an assisted leg.
    const { leg, velocity } = ship.arcade
    const horizon = leg ? Math.min(4, this.pilot.distanceTo(leg) / Math.max(1, velocity.length() * 1000)) : 4
    let damage = 0
    for (const [i, rock] of this.rocks.entries()) {
      if (rock.broken) continue
      const { at, radius, origin } = rock
      const phase = this.time * .075 + rock.phase
      relative.subVectors(before, at)
      at.set(origin.x + Math.sin(phase) * swing.x, origin.y + Math.cos(phase) * swing.y, origin.z + Math.sin(phase * 2) * swing.z)
      // Sweep relative motion, including a complete crossing in one physics step.
      step.subVectors(this.pilot, at).sub(relative)
      const reach = hull + radius
      const t = -relative.dot(step) / (step.lengthSq() || 1)
      if (dt && relative.addScaledVector(step, MathUtils.clamp(t, 0, 1)).lengthSq() <= reach ** 2) {
        rock.broken = true
        damage += Math.min(1.6, .08 + radius * .006 + step.lengthSq() / (travelSeconds * travelSeconds * 5000))
        this.impact.copy(at)
        this.strikeAge = 0
        continue
      }
      const gap = this.pilot.distanceTo(at) - reach
      this.nearest = Math.min(this.nearest, gap)
      if (gap < 140) this.nearby.push(i)
      if (dt && t > 1 && relative.addScaledVector(step, Math.min(t - 1, horizon / dt)).lengthSq() < (reach + 3) ** 2)
        this.warning = true
    }
    return damage
  }

  /** Airlock coordinates into the same local field used by the hull sweep. */
  suitGap(ship: Ship, point: Vector3, skin: number, normal?: Vector3) {
    rotation.copy(this.attitude).invert().multiply(ship.attitude)
    let gap = skin
    relative.copy(point)
    relative.z -= BOW
    relative.applyQuaternion(rotation).add(this.pilot)
    if (this.tracking) {
      const distance = relative.distanceTo(relay) - RELAY_RADIUS
      if (distance < gap) {
        gap = distance
        normal?.subVectors(relative, relay)
      }
    }
    for (const i of this.nearby) {
      const rock = this.rocks[i]!
      const distance = relative.distanceTo(rock.at) - rock.radius
      if (distance < gap) {
        gap = distance
        normal?.subVectors(relative, rock.at)
      }
    }
    if (normal && gap < skin) normal.normalize().applyQuaternion(rotation.invert())
    return gap
  }
}
