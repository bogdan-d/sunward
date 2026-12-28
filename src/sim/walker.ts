import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { datum, groundKind } from './elevation.ts'
import { G } from './propulsion.ts'
import type { Ship } from './ship.ts'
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
  magnification = 1

  constructor(readonly ground: Surface, pose: Quaternion, private pitch: number, readonly log: SurfaceLog) {
    const { local, host } = ground
    this.up.set(0.032, 0, 0.053).applyQuaternion(pose).addScaledVector(local, host.body.radius).normalize()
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
    const p = this.up.clone().addScaledVector(this.forward, 0.0016 / this.floor).normalize()
    const nearby = this.log.marks.find(m => m.kind === 'beacon' && m.local.distanceTo(p) * this.floor < 0.001)
    this.log.target = nearby ?? this.log.add('beacon', p)
    if (this.map) this.map.cursor = undefined
  }

  binoculars() {
    if (!this.map) this.magnification = this.magnification === 1 ? 4 : 1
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
    this.forward.applyAxisAngle(this.up, yaw)
    this.pitch = MathUtils.clamp(this.pitch + pitch, -1.55, 1.55)
    this.place()
  }

  jump(steady: boolean) {
    if (!this.grounded) return
    // Equal push-off speed gives longer, higher arcs on small moons. Short hops limit airtime on level ground.
    const impulse = steady ? Math.min(0.0016, 0.6 * this.gravity) : 0.0022
    this.velocity.addScaledVector(this.up, impulse)
    this.grounded = this.sliding = false
    this.impact = 0
  }

  walk(ship: Ship, dt: number) {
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
