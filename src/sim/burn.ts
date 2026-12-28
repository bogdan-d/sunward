import { MathUtils, Vector3 } from 'three'
import { Orbit } from './kepler.ts'
import { apsides } from './observe.ts'
import { orbitSpeed } from './relativity.ts'
import type { Ship } from './ship.ts'

export const AXES = ['Delay', 'Prograde', 'Radial', 'Normal'] as const
export type Axis = typeof AXES[number]
const increments = [1, 10, 100, 1000]

/** Delta-v in km/s, fixed in inertial axes once committed. */
export class Burn {
  constructor(public delay: number, readonly remaining: Vector3, readonly acceleration: number) {}

  get duration() { return this.remaining.length() / this.acceleration }

  impulse(seconds: number, max: number, out: Vector3, budget = Infinity) {
    if (max <= 0) { out.setScalar(0); return 0 }
    const active = Math.max(0, seconds - this.delay)
    this.delay = Math.max(0, this.delay - seconds)
    out.copy(this.remaining).clampLength(0, Math.min(budget, Math.min(max, this.acceleration) * active))
    this.remaining.sub(out)
    // The drift needs the actual midpoint of a burn that starts or finishes part-way through a frame.
    return active - out.length() / (2 * Math.min(max, this.acceleration))
  }
}

function path(orbit: Orbit, radius: number, limit: number) {
  const start = orbit.anomaly(0), impact = orbit.inwardCrossing(radius)
  let end = orbit.closed ? start + 2 * Math.PI : orbit.anomalyAt(limit)
  if (Number.isFinite(impact)) {
    end = orbit.anomaly(impact)
    if (orbit.closed && end < start) end += 2 * Math.PI
  }
  const points: Vector3[] = []
  for (let i = 0; i <= 160; i++) {
    const point = orbit.pointAt(start + (end - start) * i / 160)
    points.push(point)
    if (point.length() > limit || point.length() < radius) break
  }
  return points
}

/** Two-body estimate while time is held. Actual burns use finite thrust and all moving sources. */
export class BurnPlan {
  readonly values = { Delay: 0, Prograde: 0, Radial: 0, Normal: 0 }
  readonly host
  readonly radius
  readonly coast
  readonly before
  readonly here
  readonly x
  readonly y
  readonly mu
  readonly model
  readonly acceleration
  readonly budget
  readonly limit
  readonly delta = new Vector3()
  readonly node = new Vector3()
  readonly velocity = new Vector3()
  after: Vector3[] = []
  near = 0
  far = 0
  impact = false
  blocked = false
  step = 10
  revision = 0

  constructor(ship: Ship) {
    const { host, p, v, radius } = ship.navigation
    this.host = host
    this.radius = radius
    this.mu = host.body.gm!
    this.model = ship.world.sandbox?.gravity
    this.acceleration = ship.acceleration
    this.budget = ship.systems.tank.budget
    this.here = p
    this.coast = Orbit.fromState(p, v, this.mu, 0)
    this.limit = p.length() * 5
    this.x = p.clone().normalize()
    this.y = this.coast.normal.cross(this.x)
    if (this.y.lengthSq() < 1e-10) {
      this.y.set(0, 1, 0).cross(this.x)
      if (this.y.lengthSq() < 1e-10) this.y.set(1, 0, 0).cross(this.x)
      this.y.normalize()
    }
    this.before = path(this.coast, radius, this.limit)
    this.refresh()
  }

  get duration() { return this.delta.length() / this.acceleration }
  get short() { return this.delta.length() > this.budget }
  get ready() { return !this.blocked && !this.short && this.delta.length() > 1e-9 && Number.isFinite(this.duration) }

  cycle() {
    this.step = increments[(increments.indexOf(this.step) + 1) % increments.length]!
    this.revision++
  }

  set(axis: Axis, value: number) {
    if (!Number.isFinite(value)) return
    this.values[axis] = MathUtils.clamp(value, axis === 'Delay' ? 0 : -50000, axis === 'Delay' ? 31557600 : 50000)
    this.refresh()
  }

  circularize() {
    const up = this.node.clone().normalize()
    const radial = this.velocity.dot(up)
    this.values.Radial = -1000 * radial
    this.values.Prograde = 1000 * (orbitSpeed(this.mu, this.node.length(), this.model) - this.velocity.clone().addScaledVector(up, -radial).length())
    this.values.Normal = 0
    this.refresh()
  }

  private refresh() {
    this.revision++
    const { Delay, Prograde, Radial, Normal } = this.values
    this.blocked = Delay >= this.coast.inwardCrossing(this.radius)
    if (this.blocked) return
    this.coast.position(Delay, this.node)
    this.coast.velocity(Delay, this.velocity)
    const up = this.node.clone().normalize(), normal = this.x.clone().cross(this.y)
    const forward = new Vector3().crossVectors(normal, up)
    this.delta.copy(forward).multiplyScalar(Prograde).addScaledVector(up, Radial).addScaledVector(normal, Normal).multiplyScalar(0.001)
    const result = this.velocity.clone().add(this.delta)
    const orbit = Orbit.fromState(this.node, result, this.mu, 0)
    const { near, far } = apsides(this.node, result, this.mu)
    this.near = near - this.radius
    this.far = far - this.radius
    this.impact = Number.isFinite(orbit.inwardCrossing(this.radius))
    this.after = path(orbit, this.radius, this.limit)
  }
}
