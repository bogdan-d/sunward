import { Matrix4, Quaternion, Vector3 } from 'three'
import { groundRadius, type Heights } from './elevation.ts'
import { surfaceMotion } from './hazards.ts'
import type { Ship } from './ship.ts'
import type { State } from './world.ts'

// The hull datum is 10 m above the deployed feet and 5.6 m above the keel.
export const STAND = 0.010, KEEL = 0.0056
const NORTH = new Vector3(0, 1, 0), ZERO = new Vector3(), basis = new Matrix4()
const inverse = new Quaternion(), point = new Vector3(), x = new Vector3(), z = new Vector3()
const east = new Vector3(), across = new Vector3(), sample = new Vector3(), direction = new Vector3()

function tangent(v: Vector3, up: Vector3) {
  v.addScaledVector(up, -v.dot(up))
  if (v.lengthSq() < 1e-20) v.set(1, 0, 0).cross(up)
  return v.normalize()
}

/** Move and look in body coordinates. The whole landscape, ship and visitor rotate together. */
export class Walker {
  readonly position = new Vector3()
  readonly attitude = new Quaternion()
  readonly up = new Vector3()
  readonly forward = new Vector3()
  distance = 0

  constructor(private ground: Surface, pose: Quaternion, private pitch: number) {
    const { local, host } = ground
    this.up.set(0.032, 0, 0.053).applyQuaternion(pose).addScaledVector(local, host.body.radius).normalize()
    tangent(this.forward.copy(local), this.up)
    this.place()
  }

  look(pitch: number, yaw: number) {
    this.forward.applyAxisAngle(this.up, yaw)
    this.pitch = Math.min(1.55, Math.max(-1.55, this.pitch + pitch))
    this.place()
  }

  walk(ship: Ship, dt: number) {
    const { up, forward } = this
    const speed = ship.boost ? 0.0045 : 0.00165
    forward.applyAxisAngle(up, ship.turn.y * dt * 1.4)
    across.crossVectors(forward, up).multiplyScalar(ship.thrust.x).addScaledVector(forward, -ship.thrust.z).clampLength(0, 1)
    up.addScaledVector(across, dt * speed / this.ground.host.body.radius).normalize()
    tangent(forward, up)
    this.look(ship.turn.x * dt, 0)
  }

  private place() {
    const { ground, up, forward } = this
    const { host } = ground
    this.distance = up.distanceTo(ground.local) * host.body.radius
    this.position.copy(up).multiplyScalar(ground.radius(up) + 0.00168).applyQuaternion(host.spin).add(host.position)
    direction.copy(forward).addScaledVector(up, Math.tan(this.pitch))
    this.attitude.setFromRotationMatrix(basis.lookAt(ZERO, direction, up)).premultiply(host.spin)
  }
}

/** Terrain radar, contact and anchoring for the nearby world. Distances are in km, speeds in km/s. */
export class Surface {
  heights?: Heights
  surveying = false
  readonly up = new Vector3()
  readonly local = new Vector3()
  readonly motion = new Vector3()
  readonly centripetal = new Vector3()
  readonly contact = new Vector3()
  private readonly toLocal = new Quaternion()
  readonly normal = new Vector3()
  height = Infinity
  vertical = 0
  lateral = 0
  slope = 0
  tilt = 0
  parked: Quaternion | null = null
  walker: Walker | null = null

  constructor(readonly host: State) {}

  radius(p: Vector3, spacing = 0) {
    return groundRadius(this.host.body, p, this.heights, spacing)
  }

  /** Fit the plane under the landing pads, across a 16 m footprint. */
  slopeAt(p: Vector3) {
    const r = this.host.body.radius
    tangent(east.copy(NORTH), p)
    across.crossVectors(p, east)
    const probe = (v: Vector3, sign: number) => this.radius(sample.copy(p).addScaledVector(v, sign * 0.008 / r).normalize())
    const a = (probe(east, 1) - probe(east, -1)) / 0.016
    const b = (probe(across, 1) - probe(across, -1)) / 0.016
    this.normal.copy(p).addScaledVector(east, -a).addScaledVector(across, -b).normalize()
    return Math.atan(Math.hypot(a, b)) * 180 / Math.PI
  }

  sample(ship: Ship) {
    const { host, up, local } = this
    const range = up.subVectors(ship.position, host.position).length()
    surfaceMotion(ship.world, host, up, this.motion, this.centripetal)
    up.normalize()
    local.copy(up).applyQuaternion(this.toLocal.copy(host.spin).invert())
    this.height = range - this.radius(local) - (ship.gear ? STAND : KEEL)
    const relative = point.subVectors(ship.velocity, this.motion)
    this.vertical = up.dot(relative)
    this.lateral = relative.addScaledVector(up, -this.vertical).length()
    this.tilt = point.copy(NORTH).applyQuaternion(ship.attitude).angleTo(up) * 180 / Math.PI
    if (this.height < 30) this.slope = this.slopeAt(local)
  }

  rotateWithGround(attitude: Quaternion) {
    attitude.premultiply(inverse.multiplyQuaternions(this.host.spin, this.toLocal)).normalize()
  }

  /** Sweep in the moving frame. Shorten steps near the ground, including high-speed grazing passes. */
  crossing(from: Vector3, to: Vector3, gear: boolean) {
    // Convert each endpoint at its own epoch. At 100× a pad may travel kilometres in one frame.
    x.copy(from).applyQuaternion(this.toLocal)
    z.copy(to).applyQuaternion(inverse.copy(this.host.spin).invert())
    const length = x.distanceTo(z)
    const foot = gear ? STAND : KEEL
    const gap = (t: number) => {
      const r = point.lerpVectors(x, z, t).length()
      return r - this.radius(point.normalize()) - foot
    }
    const hit = (t: number) => {
      this.contact.lerpVectors(x, z, t).applyQuaternion(this.host.spin).add(this.host.position)
      return t
    }
    let low = 0, d = gap(0)
    if (d <= 0) return hit(0)
    if (d > length * 2) return Infinity
    for (let i = 0; i < 48; i++) {
      const t = Math.min(1, low + Math.max(0.5 * d, length / 48, 0.0001) / length)
      d = gap(t)
      if (d <= 0) {
        let high = t
        while ((high - low) * length > 0.00001) {
          const mid = (high + low) / 2
          if (gap(mid) <= 0) high = mid
          else low = mid
        }
        return hit(high)
      }
      if (t >= 1) break
      low = t
    }
    return Infinity
  }

  get water() {
    return this.host.body.id === 'earth' && this.heights?.at(this.local) === 0
  }

  touchDown(ship: Ship) {
    this.sample(ship)
    if (!ship.gear || this.water || Math.abs(this.vertical) > 0.003 || this.lateral > 0.002 || this.tilt > 12 || this.slope > 14) return false
    const forward = z.set(0, 0, -1).applyQuaternion(ship.attitude).applyQuaternion(this.toLocal)
    this.parked = new Quaternion().setFromRotationMatrix(basis.lookAt(ZERO, tangent(forward, this.normal), this.normal))
    this.follow(ship, 0)
    return true
  }

  follow(ship: Ship, dt: number) {
    const { host, local } = this
    this.up.copy(local).applyQuaternion(host.spin)
    x.copy(this.up).multiplyScalar(this.radius(local) + STAND)
    ship.position.addVectors(host.position, x)
    ship.attitude.multiplyQuaternions(host.spin, this.parked!)
    surfaceMotion(ship.world, host, x, ship.velocity)
    this.motion.copy(ship.velocity)
    this.height = this.vertical = this.lateral = 0
    this.tilt = this.slope
    ship.clearance = STAND
    this.walker?.walk(ship, dt)
  }
}
