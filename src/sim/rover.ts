import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { fieldSites, slidePast } from './expeditions.ts'
import { groundKind } from './elevation.ts'
import { LocalFrame } from './surface-nav.ts'
import type { Surface } from './surface.ts'

// Vehicle dynamics and the model use metres, seconds and radians in the rotating body's frame.
export const TYRE = 0.445, TRACK = 1.08, AXLE = 1.52, HUB = -0.5
export const RIM = 0.172, LOCK = 1.35
const stroke = 0.12, inverseInertia = new Vector3(1 / 1.6, 1 / 1.9, 1 / 0.77)
const { clamp } = MathUtils
const pole = new Vector3(0, 1, 0)
const zero = new Vector3(), basis = new Matrix4(), inverse = new Quaternion(), rotation = new Quaternion()
const across = new Vector3(), back = new Vector3(), vertical = new Vector3(), point = new Vector3()
const arm = new Vector3(), relative = new Vector3(), tangent = new Vector3(), side = new Vector3()
const force = new Vector3(), moment = new Vector3(), push = new Vector3(), axis = new Vector3()

function wheel(x: number, z: number) {
  return { x, z, y: HUB, turn: 0, spin: 0, contact: false, point: new Vector3(), gap: 0 }
}

/** A sprung rigid body. Each driven wheel has its own travel, normal load and finite grip. */
export class Rover {
  readonly wheels = [-AXLE, 0, AXLE].flatMap(z => [wheel(-TRACK, z), wheel(TRACK, z)])
  readonly centre = new Vector3()
  readonly up = new Vector3()
  readonly forward = new Vector3()
  readonly attitude = new Quaternion()
  readonly velocity = new Vector3()
  readonly angular = new Vector3()
  readonly normal = new Vector3()
  private readonly grip: number
  private readonly angles = new Euler(0, 0, 0, 'YXZ')
  private readonly horizon = new Vector3()
  private clock = 0
  helm = 0
  steering = 0
  contacts = 0
  tilt = 0
  braking = false
  lights = true
  charge = 1
  chase = false

  constructor(readonly ground: Surface, pose: { at: Vector3; heading: Vector3 } | { centre: Vector3; attitude: Quaternion }) {
    const { body } = ground.host
    this.grip = groundKind(body.template ?? body.id) === 'ice' ? 0.46 : 0.98
    if ('centre' in pose) {
      this.centre.copy(pose.centre)
      this.attitude.copy(pose.attitude)
      this.park()
      return
    }
    this.up.copy(pose.at)
    this.forward.copy(pose.heading)
    this.recover()
  }

  get speed() { return this.velocity.length() }
  get gravity() { return 1e9 * this.ground.host.body.gm! / this.centre.lengthSq() }
  get tipped() { return this.tilt > 65 }
  get canExit() { return !this.tipped && this.contacts >= 3 && this.speed < 0.4 && this.angular.lengthSq() < 0.2 }

  /** A recovery on the same cliff face would simply tip the buggy again. */
  private footing() {
    const { ground, normal, up } = this
    const limit = Math.min(30, Math.atan(this.grip * 0.8) * MathUtils.RAD2DEG)
    const safe = (p: Vector3) => !ground.waterAt(p) && ground.slopeAt(p, normal, 0.0014) < limit
    if (safe(up)) return
    const frame = new LocalFrame(up, ground.host.body.radius)
    for (const r of [0.006, 0.018, 0.054]) for (let i = 0; i < 12; i++) {
      const angle = i * Math.PI / 6
      frame.point(r * Math.cos(angle), r * Math.sin(angle), point)
      if (frame.radius * point.distanceTo(ground.local) > 0.024 && safe(point)) {
        up.copy(point)
        return
      }
    }
    ground.slopeAt(up, normal, 0.0014)
  }

  /** Set down upright on the local plane. The reset is also a way out of a crevice. */
  recover() {
    this.velocity.setScalar(0)
    this.angular.setScalar(0)
    this.helm = this.steering = this.clock = 0
    this.braking = false
    this.footing()
    if (this.normal.dot(this.up) < 0.72) this.normal.copy(this.up)
    this.forward.projectOnPlane(this.normal).normalize()
    this.attitude.setFromRotationMatrix(basis.lookAt(zero, this.forward, this.normal))
    this.centre.copy(this.up).multiplyScalar(this.ground.radius(this.up) * 1000)
      .addScaledVector(this.normal, TYRE - HUB)
    this.sample()
    // Start with the tyres touching, even if a ridge runs between the axles.
    this.centre.addScaledVector(this.up, -Math.min(...this.wheels.map(w => w.gap)))
    this.park()
  }

  private park() {
    this.sample()
    this.horizon.copy(this.forward)
    this.contacts = 0
    for (const w of this.wheels) {
      w.turn = 0
      w.y = HUB - Math.min(stroke, w.gap)
      w.contact = w.gap <= stroke
      if (w.contact) this.contacts++
    }
    this.centerView()
  }

  /** Something solid has put it here. */
  shove(to: Vector3) {
    push.subVectors(to, this.up).normalize()
    this.velocity.addScaledVector(push, -Math.min(0, this.velocity.dot(push)))
    this.centre.copy(to).setLength(point.copy(this.centre).length())
    this.up.copy(to)
  }

  centerView() { this.angles.set(this.chase ? -0.31 : -0.195, 0, 0) }

  look(pitch: number, yaw: number) {
    this.angles.x = clamp(this.angles.x + pitch, -1.35, this.chase ? 0.15 : 1.3)
    this.angles.y += yaw
  }

  /** Only the camera orbits in chase view. A rollover always leaves the observer right side up. */
  view(position: Vector3, attitude: Quaternion, vr = false, level = false) {
    if (this.chase || this.tipped) {
      attitude.setFromRotationMatrix(basis.lookAt(zero, this.horizon, this.up)).multiply(rotation.setFromEuler(this.angles))
      position.set(0, 0.65, 7.4).applyQuaternion(attitude).add(this.centre)
      point.copy(position).normalize()
      position.setLength(Math.max(position.length(), this.ground.radius(point) * 1000 + 0.8))
    } else {
      position.set(0, 0.93, -0.15).applyQuaternion(this.attitude).add(this.centre)
      if (level) attitude.setFromRotationMatrix(basis.lookAt(zero, this.horizon, this.up))
      else attitude.copy(this.attitude)
      // The headset supplies its own pitch. Stabilisation changes only the view, never wheel physics.
      attitude.multiply(vr ? rotation.setFromAxisAngle(pole, this.angles.y) : rotation.setFromEuler(this.angles))
    }
    const { spin, position: origin } = this.ground.host
    position.multiplyScalar(0.001).applyQuaternion(spin).add(origin)
    attitude.premultiply(spin)
  }

  /** Resolve the six contact patches once per step. Their spans give the surface normal without 24 extra probes. */
  private sample() {
    const { centre, up, attitude, normal } = this
    up.copy(centre).normalize()
    vertical.set(0, 1, 0).applyQuaternion(attitude)
    this.tilt = Math.acos(clamp(vertical.dot(up), -1, 1)) * MathUtils.RAD2DEG
    this.forward.set(0, 0, -1).applyQuaternion(attitude).projectOnPlane(up).normalize()
    across.setScalar(0)
    back.setScalar(0)
    for (const w of this.wheels) {
      const p = w.point.set(w.x, HUB, w.z).applyQuaternion(attitude).add(centre)
      const r = p.length()
      p.divideScalar(r)
      const floor = this.ground.radius(p) * 1000
      w.gap = r - floor
      p.multiplyScalar(floor).sub(centre)
      across.addScaledVector(p, w.x)
      back.addScaledVector(p, w.z)
    }
    normal.crossVectors(back, across).normalize()
    if (normal.dot(up) < 0.4) normal.copy(up)
    for (const w of this.wheels) w.gap = w.gap * normal.dot(up) - TYRE
  }

  step(dt: number, throttle: number, steer: number, brake: boolean, boost = false) {
    this.braking = brake
    // Fixed steps keep spring response and landing impacts independent of the display refresh rate.
    const h = 1 / 120
    this.clock += dt
    while (this.clock >= h) {
      this.advance(h, throttle, steer, brake, boost)
      this.clock -= h
    }
  }

  private advance(dt: number, throttle: number, steer: number, brake: boolean, boost: boolean) {
    const { centre, velocity, angular, attitude, normal, up, ground, gravity } = this
    this.sample()
    if (this.tilt < 50) this.horizon.copy(this.forward)
    else if (!this.chase) {
      this.chase = true
      this.centerView()
    }
    const speed = this.speed
    // At speed, limit steering lock by the lateral acceleration available at this gravity.
    const lock = Math.atan(AXLE / (2.35 + 0.7 * speed * speed / (gravity * this.grip)))
    this.helm += (steer - this.helm) * 8 * dt
    this.steering = this.helm * lock
    const curvature = Math.tan(this.steering) / AXLE
    // Cruise at a lower speed on small moons. Regenerative braking can still lose to a descent.
    const limit = Math.min(throttle < 0 ? 6 : 19, (boost ? 9 : 5.4) * Math.sqrt(gravity))
    if (!this.charge) throttle = 0
    const parked = !throttle && speed < 0.4
    let work = 0
    force.copy(up).multiplyScalar(-gravity)
    moment.setScalar(0)
    this.contacts = 0
    for (const w of this.wheels) {
      w.turn = Math.atan2(w.z * curvature, 1 - w.x * curvature)
      w.y = HUB - clamp(w.gap / Math.max(0.45, vertical.dot(normal)), -0.26, stroke)
      w.contact = w.gap <= stroke
      if (!w.contact) continue
      this.contacts++
      arm.set(w.x, w.y, w.z).applyQuaternion(attitude).addScaledVector(normal, -TYRE)
      relative.crossVectors(angular, arm).add(velocity)
      const closing = -relative.dot(normal)
      const travel = Math.min(1, 1 - w.gap / stroke)
      const load = Math.max(0, (gravity + 16 * closing) * travel - 152 * Math.min(0, w.gap) - 960 * Math.min(0, w.gap + 0.24)) / 6
      // The rear wheels counter-steer. Inside wheels turn more tightly than outside wheels.
      tangent.set(-Math.sin(w.turn), 0, -Math.cos(w.turn)).applyQuaternion(attitude).projectOnPlane(normal).normalize()
      side.crossVectors(tangent, normal)
      const along = relative.dot(tangent), slip = relative.dot(side)
      w.spin = (w.spin - along * dt / TYRE) % (2 * Math.PI)
      const motor = throttle * 4.8 * clamp((limit - Math.sign(throttle) * along) / 3, -1, 1)
      const pull = brake || parked ? -along * 22 : motor - along * 0.028 - Math.sign(along) * gravity * 0.018
      push.copy(tangent).multiplyScalar(pull).addScaledVector(side, -slip * 15)
      push.multiplyScalar(1 / 6)
      // Static friction opposes gravity on a grade, up to the very same tyre limit.
      if (brake || parked) push.addScaledVector(up, load / normal.dot(up)).addScaledVector(normal, -load)
      push.clampLength(0, this.grip * load)
      if (brake || throttle) work += push.dot(tangent) * along
      push.addScaledVector(normal, load)
      force.add(push)
      moment.add(axis.crossVectors(arm, push))
    }

    // Estimate drive power for a 540 kg rover with a 6 kWh pack. Only powered braking recovers energy.
    const watts = 320 + (this.lights ? 110 : 0) + 540 * work * (work < 0 ? 0.52 : 1 / 0.85)
    this.charge = clamp(this.charge - watts * dt / (6 * 3.6e6), 0, 1)

    // The roll cage and side rails take impacts when the tyres are no longer underneath the cabin.
    if (this.tilt > 40) for (const x of [-0.95, 0.95]) for (const z of [-1.4, 1.4]) {
      arm.set(x, 1.35, z).applyQuaternion(attitude)
      const radius = point.addVectors(centre, arm).length()
      const depth = ground.radius(point.normalize()) * 1000 - radius + 0.1
      if (depth <= 0) continue
      relative.crossVectors(angular, arm).add(velocity)
      const lift = Math.max(0, depth * 360 - relative.dot(up) * 12)
      push.copy(relative).projectOnPlane(up).multiplyScalar(-3).clampLength(0, lift * 0.6).addScaledVector(up, lift)
      force.add(push)
      moment.add(axis.crossVectors(arm, push))
    }
    // Principal moments per unit mass in the chassis frame, in square metres.
    moment.applyQuaternion(inverse.copy(attitude).invert()).multiply(inverseInertia).applyQuaternion(attitude)
    angular.addScaledVector(moment, dt).clampLength(0, 5)
    const spin = angular.length()
    if (spin) attitude.premultiply(rotation.setFromAxisAngle(axis.copy(angular).divideScalar(spin), spin * dt)).normalize()
    velocity.addScaledVector(force, dt)
    if ((brake || parked) && this.contacts >= 3 && velocity.lengthSq() < 0.0004 && angular.lengthSq() < 0.0004 && normal.dot(up) > 1 / Math.hypot(1, this.grip)) {
      velocity.setScalar(0)
      angular.setScalar(0)
    }
    // Keep the rover clear of the landing legs and out of Earth's open water.
    point.copy(centre).addScaledVector(velocity, dt).normalize()
    const nearShip = point.distanceTo(ground.local) * ground.host.body.radius < 0.024
    if (ground.waterAt(point) || nearShip && point.distanceToSquared(ground.local) < up.distanceToSquared(ground.local)) {
      velocity.projectOnVector(up)
    } else slidePast(fieldSites(ground.host.body.id), up, point, ground.host.body.radius, velocity, 2)
    centre.addScaledVector(velocity, dt)
    up.copy(centre).normalize()
  }
}
