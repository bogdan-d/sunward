import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { datum, groundKind } from './elevation.ts'
import { G } from './propulsion.ts'
import type { Ship } from './ship.ts'
import { Rover } from './rover.ts'
import type { Surface } from './surface.ts'
import { arc, type SurfaceLog, type SurfaceMap } from './surface-nav.ts'

const zero = new Vector3(), basis = new Matrix4(), direction = new Vector3(), step = new Vector3()
const want = new Vector3(), drive = new Vector3(), downhill = new Vector3()
const EYE = 0.00168

/** Body-fixed locomotion in km and real seconds. Planetary rotation is applied once, when placing the camera. */
export class Walker {
  readonly position = new Vector3()
  readonly attitude = new Quaternion()
  readonly up = new Vector3()
  readonly forward = new Vector3()
  readonly velocity = new Vector3()
  private readonly normal = new Vector3()
  private floor: number
  private readonly grip: number
  private impact = 0
  private sinceLanding = 0
  height = 0
  grounded = true
  slope = 0
  sliding = false
  map?: SurfaceMap
  vehicle?: Rover
  magnification = 1

  constructor(readonly ground: Surface, pose: Quaternion, private pitch: number, readonly log: SurfaceLog,
    private readonly onBeacon?: (local: Vector3) => void) {
    const { local, host } = ground
    log.park(ground.rover?.up)
    this.up.set(0.032, 0, 0.053).multiplyScalar(ground.scale).applyQuaternion(pose).addScaledVector(local, host.body.radius).normalize()
    this.forward.copy(local).projectOnPlane(this.up).normalize()
    this.grip = groundKind(host.body.template ?? host.body.id) === 'ice' ? 0.42 : 0.85
    this.floor = ground.radius(this.up)
    this.contact()
    this.place()
  }

  get distance() { return arc(this.up, this.ground.local, this.ground.host.body.radius) }
  get elevation() { return this.floor + this.height - datum(this.ground.host.body, this.up) }
  get gravity() { return this.ground.host.body.gm! / (this.floor + this.height) ** 2 }

  plant() {
    if (!this.grounded) return
    // Place the mast a step ahead so it clears the helmet.
    const p = this.up.clone().addScaledVector(this.forward, (this.vehicle ? 0.0032 : 0.0016) / this.floor).normalize()
    const nearby = this.log.marks.find(m => m.kind === 'beacon' && m.local.distanceTo(p) * this.floor < 0.001)
    this.log.target = nearby ?? this.log.add('beacon', p)
    this.onBeacon?.(this.log.target.local)
    if (this.map) this.map.cursor = undefined
  }

  binoculars() {
    if (!this.map && !this.vehicle) this.magnification = this.magnification === 1 ? 4 : 1
  }

  zoom(change: number) {
    if (this.map) this.map.zoom(change)
    else if (this.magnification > 1) this.magnification = MathUtils.clamp(this.magnification * 2 ** Math.sign(change), 2, 8)
  }

  cycleZoom() {
    if (this.magnification === 8) this.magnification = 2
    else this.zoom(1)
  }

  look(pitch: number, yaw: number) {
    if (this.vehicle) {
      this.vehicle.look(pitch, yaw)
      return this.vehicle.view(this.position, this.attitude)
    }
    this.forward.applyAxisAngle(this.up, yaw)
    this.pitch = MathUtils.clamp(this.pitch + pitch, -1.55, 1.55)
    this.place()
  }

  jump(steady: boolean) {
    if (this.vehicle || !this.grounded) return
    // Equal push-off speed gives longer, higher arcs on small moons. Short hops limit airtime on level ground.
    const impulse = steady ? Math.min(0.0016, 0.6 * this.gravity) : 0.0022
    this.velocity.addScaledVector(this.up, impulse)
    this.grounded = this.sliding = false
    this.impact = 0
  }

  deploy() {
    const { up, forward, ground } = this
    const at = up.clone().addScaledVector(forward, 0.00565 / ground.host.body.radius).normalize()
    ground.rover = new Rover(ground, { at, heading: forward.clone().applyAxisAngle(up, -2.38) })
    this.log.park(ground.rover.up)
    forward.copy(ground.rover.up).projectOnPlane(up).normalize()
    this.pitch = -0.09
    this.magnification = 1
    this.place()
  }

  enter(rover: Rover) {
    this.log.park()
    this.vehicle = rover
    this.magnification = 1
    this.impact = this.height = 0
    this.sliding = false
    rover.centerView()
    this.ride(rover)
  }

  exit() {
    const rover = this.vehicle
    if (!rover?.canExit) return
    this.vehicle = undefined
    this.log.park(rover.up)
    direction.crossVectors(rover.forward, rover.up).normalize()
    this.up.copy(rover.up).addScaledVector(direction, -4.6 / rover.centre.length()).normalize()
    this.forward.copy(direction).projectOnPlane(this.up).normalize()
    this.velocity.setScalar(0)
    rover.velocity.setScalar(0)
    rover.angular.setScalar(0)
    this.pitch = -0.15
    this.grounded = true
    this.floor = this.ground.radius(this.up)
    this.contact()
    this.place()
  }

  private ride(rover: Rover) {
    this.up.copy(rover.up)
    this.forward.copy(rover.forward)
    this.velocity.copy(rover.velocity).multiplyScalar(0.001)
    this.floor = rover.centre.length() * 0.001
    this.grounded = rover.canExit
    this.slope = rover.tilt
    rover.view(this.position, this.attitude)
  }

  walk(ship: Ship, dt: number) {
    if (this.vehicle) {
      this.vehicle.step(dt, -ship.thrust.z, ship.thrust.x, ship.brake, ship.boost)
      this.vehicle.look(ship.turn.x * dt, ship.turn.y * dt * 1.4)
      return this.ride(this.vehicle)
    }
    const { up, forward } = this
    forward.applyAxisAngle(up, ship.turn.y * dt * 1.4 / this.magnification)
    want.crossVectors(forward, up).multiplyScalar(ship.thrust.x).addScaledVector(forward, -ship.thrust.z).clampLength(0, 1)
    const stride = MathUtils.clamp((this.gravity / G) ** 0.25, 0.4, 1.2)
    want.multiplyScalar((ship.boost ? 0.0045 : 0.00165) * stride)
    // Keep individual footfalls small even when a frame is late.
    const count = Math.ceil(dt * 60)
    for (let i = 0; i < count; i++) this.advance(dt / count, ship.suit.steady)
    forward.projectOnPlane(up).normalize()
    this.look(ship.turn.x * dt / this.magnification, 0)
  }

  private contact() {
    this.slope = this.ground.slopeAt(this.up, this.normal, 0.00045)
  }

  private advance(dt: number, steady: boolean) {
    const { up, velocity, normal, gravity } = this
    this.sinceLanding += dt
    if (this.grounded) {
      // The boot force counters both drift and the component of gravity along the slope.
      const traction = this.grip * gravity * normal.dot(up)
      const limit = steady ? Math.max(traction, 0.003) : traction
      downhill.copy(up).projectOnPlane(normal).multiplyScalar(-gravity)
      this.sliding = downhill.lengthSq() > limit * limit
      velocity.projectOnPlane(normal).addScaledVector(downhill, dt)
      drive.copy(want).projectOnPlane(normal).sub(velocity).clampLength(0, limit * dt)
      velocity.add(drive)
      if (velocity.lengthSq() < 1e-22) return
    } else velocity.addScaledVector(up, -gravity * dt / 2)

    const { rover } = this.ground
    if (rover && this.height < 0.0025) {
      // Slide around the parked rover rather than passing through the seat and wheels.
      direction.subVectors(up, rover.up).multiplyScalar(rover.centre.length())
      direction.addScaledVector(rover.forward, -MathUtils.clamp(direction.dot(rover.forward), -0.85, 0.85))
      if (direction.lengthSq() < 1.54 ** 2) {
        direction.projectOnPlane(up).normalize()
        velocity.addScaledVector(direction, -Math.min(0, velocity.dot(direction)))
      }
    }
    step.copy(up).multiplyScalar(this.floor + this.height).addScaledVector(velocity, dt)
    const radius = step.length()
    up.copy(step).normalize()
    this.floor = this.ground.radius(up)
    this.height = Math.max(0, radius - this.floor)
    if (!this.grounded) velocity.addScaledVector(up, -gravity * dt / 2)
    if (this.height > (this.grounded ? 0.00018 : 0)) {
      this.grounded = this.sliding = false
      return
    }
    this.contact()
    if (!this.grounded) {
      const speed = Math.max(0, -velocity.dot(normal))
      this.impact = steady ? 0 : Math.min(0.00013, speed * 0.035 * Math.cbrt(gravity / G))
      this.sinceLanding = 0
      velocity.projectOnPlane(normal)
    }
    this.grounded = true
    this.height = 0
  }

  private place() {
    const { host } = this.ground
    const t = this.sinceLanding / 0.09
    const flex = this.impact * t * Math.exp(1 - t)
    this.position.copy(this.up).multiplyScalar(this.floor + this.height + EYE - flex).applyQuaternion(host.spin).add(host.position)
    direction.copy(this.forward).addScaledVector(this.up, Math.tan(this.pitch))
    this.attitude.setFromRotationMatrix(basis.lookAt(zero, direction, this.up)).premultiply(host.spin)
  }
}
