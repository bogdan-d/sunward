import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { canOrbit, circularVelocity } from './propulsion.ts'
import type { Ship } from './ship.ts'
import type { State, World } from './world.ts'

export const PORTS = ['earth', 'saturn'] as const
export type Port = typeof PORTS[number]
const APPROACH = 5, TRANSIT = 9, DISTANCE = 5.4, CLEAR = 2.8
const start = new Vector3(), step = new Vector3(), tangent = new Vector3()

export function routeOpen(world: World) {
  return PORTS.every(id => {
    const s = world.get(id)
    return canOrbit(s) && s.body.kind === 'planet' && !s.body.stellar
  })
}

/** Both mouths are fixed in the translating planetary frames. Keep Saturn's
 * approach well above the rings, on the side that catches the Sun. */
function mouth(world: World, id: Port, direction?: number[]) {
  const host = world.get(id), saturn = id === 'saturn'
  const pole = new Vector3(0, 1, 0).applyQuaternion(host.spin)
  const offset = new Vector3()
  if (direction) offset.fromArray(direction).normalize()
  else {
    offset.subVectors(world.get('sun').position, host.position)
    const side = offset.dot(pole) < 0 ? -1 : 1
    offset.projectOnPlane(pole).normalize()
    if (!offset.lengthSq()) offset.set(1, 0, 0).applyQuaternion(host.spin)
    offset.applyAxisAngle(pole, saturn ? .81 : -.91).addScaledVector(pole, side * (saturn ? .48 : .22)).normalize()
  }
  const radius = host.body.radius * (saturn ? .44 : .28)
  const reach = host.body.radius * (saturn ? 5.3 : 3.35)
  const back = offset.clone().applyAxisAngle(pole, saturn ? -.78 : .69)
  const attitude = (v: Vector3) => new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(v, new Vector3(), pole))
  const approach = attitude(back)
  const exit = attitude(offset).multiply(new Quaternion().setFromEuler(new Euler(-.065, .035, saturn ? .25 : -.12)))
  const outward = offset.clone()
  offset.setLength(reach + CLEAR * radius)
  return { id, host, offset, radius, back, approach, exit, outward }
}

export type Mouth = ReturnType<typeof mouth>

/** A fictional shortcut in the ship's private timeline. Only the segment
 * through the throat moves between frames. Ordinary flight on either side
 * uses the local world, including a real circular velocity on release. */
export class Wormhole {
  near: Mouth
  far: Mouth
  time: number | null = null

  constructor(world: World, from: Port, readonly guided: boolean, saved?: { near: number[]; far: number[] }) {
    this.near = mouth(world, from, saved?.near)
    this.far = mouth(world, from === 'earth' ? 'saturn' : 'earth', saved?.far)
  }

  /** The Sun may have moved relative to either planet since the route opened. */
  snapshot() {
    return { from: this.near.id, near: this.near.outward.toArray(), far: this.far.outward.toArray() }
  }

  get remaining() { return APPROACH + TRANSIT - (this.time ?? 0) }
  get progress() { return MathUtils.clamp(((this.time ?? 0) - APPROACH) / TRANSIT, 0, 1) }
  get active() { return this.time !== null }
  get status() {
    const name = this.far.host.body.name
    return this.time === null ? 'Wormhole to ' + name : this.time < APPROACH ? 'Approaching wormhole'
      : this.progress < .72 ? 'In transit to ' + name : 'Emerging at ' + name
  }

  /** Sweep in the moving frame. A glancing flyby outside the mouth is a miss. */
  crosses(ship: Ship, previous: Vector3) {
    const { host, offset, radius } = this.near
    start.subVectors(previous, offset)
    step.subVectors(ship.position, host.position).sub(previous)
    const inward = -step.dot(start)
    if (!(inward > 0) || start.lengthSq() < radius * radius) return false
    const lengthSq = step.lengthSq()
    const disc = inward * inward - lengthSq * (start.lengthSq() - radius * radius)
    if (disc < 0) return false
    const contact = (inward - Math.sqrt(disc)) / lengthSq
    if (!(contact <= 1)) return false
    ship.position.copy(host.position).add(previous).addScaledVector(step, contact)
    return true
  }

  /** Finish an approach in a stable orbit, even with Arcade disabled. */
  place(ship: Ship, exit: boolean) {
    const port = exit ? this.far : this.near
    const { host, radius } = port
    const approach = Math.min(1, (this.time ?? 0) / APPROACH)
    const angle = MathUtils.lerp(Math.asin(1 / DISTANCE), Math.PI / 2, approach * approach)
    const distance = exit ? -CLEAR * MathUtils.smoothstep(this.progress, .5, 1) : 1 / Math.sin(angle)
    ship.position.copy(host.position).add(port.offset).addScaledVector(exit ? port.outward : port.back, distance * radius)
    ship.attitude.copy(exit ? port.exit : port.approach)
    circularVelocity(host, ship.position, tangent.set(0, 0, 0), tangent, ship.world.sandbox?.gravity)
    ship.world.motion(host.body.id, ship.velocity).add(tangent)
    ship.bodyClearance = ship.altitude
    ship.ground?.sample(ship)
  }

  /** The ship keeps its attitude during a manual entry, including off-axis approaches. */
  advance(ship: Ship, dt: number, transfer: (to: State) => void) {
    const before = this.progress, entering = (this.time ?? 0) < APPROACH
    this.time = (this.time ?? 0) + dt
    if (before < .5 && this.progress >= .5) transfer(this.far.host)
    if (this.progress >= .5) this.place(ship, true)
    else if (entering) this.place(ship, false)
    if (this.progress < 1) return
    const old = this.near
    this.near = this.far
    this.far = old
    this.time = null
  }

  enter() { this.time = APPROACH }
}
