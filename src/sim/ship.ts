import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import { isHole } from './experiment.ts'
import { SECONDS_PER_DAY, type State, type World } from './world.ts'

const NORTH = new Vector3(0, 1, 0)
const G = 0.00980665, IMPULSE = 2 // km/s²
const delta = new Vector3(), step = new Vector3(), burn = new Vector3(), turn = new Euler(), rotation = new Quaternion()
export const canOrbit = ({ exists, body }: State) => exists && !!body.gm && !isHole(body) && body.radius >= 1

/** A negligible mass in the world's translating frame. Distances are km, velocities km/s, local forward is −Z. */
export class Ship {
  readonly position = new Vector3()
  readonly velocity = new Vector3()
  readonly attitude = new Quaternion()
  readonly thrust = new Vector3()
  readonly turn = new Vector3()
  private readonly angular = new Vector3()
  private readonly previous = new Map<State, Vector3>()
  boost = false
  brake = false
  paused = false
  rate: 1 | 10 | 100 = 1
  external = false
  impact: State | null = null
  /** The source of the strongest local pull sets the speed and braking frame. */
  reference: State
  clearance = Infinity
  target: State
  /** Seconds into a fictional jump, or zero in normal flight. */
  warp = 0

  constructor(readonly world: World, from: BodyId) {
    const here = world.get(from)
    const home = [here, world.get('earth'), ...world.states].find(canOrbit)
    if (!home) throw new Error('No world available for orbit')
    this.reference = this.target = home
    for (const s of world.states) this.previous.set(s, new Vector3())
    this.orbit()
  }

  get destinations() {
    return this.world.states.filter(canOrbit)
  }

  get altitude() {
    return this.position.distanceTo(this.reference.position) - this.reference.body.radius
  }

  cycleRate() {
    this.rate = this.rate === 1 ? 10 : this.rate === 10 ? 100 : 1
  }

  select(amount: number) {
    if (this.warp) return
    const list = this.destinations
    if (list.length) this.target = list[(list.indexOf(this.target) + amount + list.length) % list.length]!
  }

  stop() {
    this.thrust.setScalar(0)
    this.turn.setScalar(0)
    this.angular.setScalar(0)
    this.boost = this.brake = false
  }

  steer(pitch: number, yaw: number, roll = 0) {
    if (this.paused || this.impact || this.warp) return
    this.attitude.multiply(rotation.setFromEuler(turn.set(pitch, yaw, roll, 'YXZ'))).normalize()
  }

  /** A jump changes orbit at the midpoint. It never gives the ship a superluminal velocity. */
  jump() {
    if (this.warp || !canOrbit(this.target)) return
    this.stop()
    this.warp = 0.001
    this.paused = false
  }

  private orbit() {
    const s = this.target
    const r = s.body.radius * (s.body.id === 'saturn' ? 4.4 : 3.05)
    const radial = s.position.clone().negate().normalize().applyAxisAngle(NORTH, 0.83)
    radial.y += 0.29
    if (!s.position.lengthSq()) radial.z = 1
    radial.setLength(r)
    this.position.copy(s.position).add(radial)
    const tangent = delta.crossVectors(NORTH, radial).setLength(Math.sqrt(s.body.gm! / r))
    this.world.velocity(s.body.id, this.velocity).add(tangent)
    this.attitude.setFromRotationMatrix(new Matrix4().lookAt(this.position, s.position, NORTH))
    this.stop()
    this.impact = null
    this.paused = false
    this.reference = s
    this.clearance = this.altitude
    // Leave room under the planet for the helm.
    this.attitude.multiply(rotation.setFromEuler(turn.set(-0.09, 0.13, 0)))
  }

  /** Apply both the attraction at the ship and the opposite acceleration of the origin. */
  private kick(seconds: number) {
    for (const s of this.world.states) {
      if (!s.exists || !s.body.gm) continue
      const r = delta.subVectors(s.position, this.position).length()
      if (r) this.velocity.addScaledVector(delta, seconds * s.body.gm / r ** 3)
      const d = s.position.length()
      if (d) this.velocity.addScaledVector(s.position, -seconds * s.body.gm / d ** 3)
    }
  }

  /** Sweep in each body's moving frame so a fast pass can't skip through a small moon. */
  private checkPath() {
    let fraction = Infinity, strongest = 0
    this.clearance = Infinity
    for (const s of this.world.states) {
      if (!s.exists || s.body.kind === 'craft') continue
      const r = s.body.radius
      const end = delta.subVectors(this.position, s.position)
      const range = end.length()
      this.clearance = Math.min(this.clearance, range - r)
      const pull = (s.body.gm ?? 0) / range ** 2
      if (pull > strongest) {
        strongest = pull
        this.reference = s
      }
      const begin = this.previous.get(s)!
      step.subVectors(end, begin)
      const a = step.lengthSq(), b = begin.dot(step), c = begin.lengthSq() - r * r
      if (c > 0 && (b >= 0 || b * b < a * c)) continue
      const hit = c <= 0 ? 0 : (-b - Math.sqrt(b * b - a * c)) / a
      if (hit <= 1 && hit < fraction) {
        this.impact = s
        fraction = hit
      }
    }
    if (this.impact) {
      const s = this.impact
      this.position.sub(s.position).lerp(this.previous.get(s)!, 1 - fraction).setLength(s.body.radius).add(s.position)
      this.reference = s
      this.clearance = this.altitude
      if (canOrbit(s)) this.target = s
      this.stop()
    }
  }

  step(dt: number) {
    if (!dt || this.paused) return
    if (this.warp) {
      const elapsed = this.warp + dt
      if (this.warp < 1 && elapsed >= 1) this.orbit()
      this.warp = elapsed >= 2 ? 0 : elapsed
      return
    }
    if (this.impact) return

    // Automatic attitude jets arrest rotation on release. Linear momentum is left alone.
    this.angular.lerp(this.turn, 1 - Math.exp(-8 * dt))
    this.steer(this.angular.x * dt, this.angular.y * dt, this.angular.z * dt)
    // Speed up the trajectory alone. Sticks and head tracking still respond in real time.
    const seconds = dt * this.rate
    const { world, velocity } = this
    if (this.brake) {
      world.velocity(this.reference.body.id, burn).sub(velocity).clampLength(0, IMPULSE * seconds)
    } else burn.copy(this.thrust).clampLength(0, 1).applyQuaternion(this.attitude).multiplyScalar(seconds * (this.boost ? IMPULSE : G))

    for (const [s, p] of this.previous) p.subVectors(this.position, s.position)
    this.kick(seconds / 2)
    this.position.addScaledVector(velocity, seconds).addScaledVector(burn, seconds / 2)
    velocity.add(burn)
    world.update(world.ut + seconds / SECONDS_PER_DAY, true)
    this.checkPath()
    if (!this.impact) this.kick(seconds / 2)
    if (!canOrbit(this.target)) this.select(1)
  }
}
