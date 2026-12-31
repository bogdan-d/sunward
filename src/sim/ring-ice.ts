import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { fieldBlock } from './expeditions.ts'
import { BOW } from './plating.ts'
import type { Ship } from './ship.ts'
import { Vessel } from './vessel.ts'

const zero = new Vector3(), relative = new Vector3(), step = new Vector3(), before = new Vector3()
const rotation = new Quaternion()
const hull = 32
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

  constructor(ship: Ship) {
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
    this.time += dt
    this.strikeAge += dt
    this.nearest = Infinity
    this.warning = false
    this.nearby.length = 0
    let damage = 0
    for (const [i, rock] of this.rocks.entries()) {
      if (rock.broken) continue
      const { at, radius, origin } = rock
      const phase = this.time * .075 + rock.phase
      relative.subVectors(before, at)
      at.set(origin.x + Math.sin(phase) * 9, origin.y + Math.cos(phase) * 3, origin.z + Math.sin(phase * 2) * 4)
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
      if (dt && t > 1 && relative.addScaledVector(step, Math.min(t - 1, 4 / dt)).lengthSq() < (reach + 3) ** 2)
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
