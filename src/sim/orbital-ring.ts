import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { Ship } from './ship.ts'
import { Orbiter } from './traffic.ts'
import type { State, World } from './world.ts'

/**
 * A ring all the way around Earth, held up by a cable spinning inside it faster than an orbit, as Paul Birch proposed in 1982. The ring
 * itself turns with the ground, so lifts can hang from it.
 */
export const RING = { altitude: 1000, half: 20, thick: 9, lifts: 12 } as const
/** Power stations stand over the equator, where an orbit takes a day. */
export const STATIONS = { radius: 42_164, count: 36 } as const
/** Seconds in which Earth turns once. */
const DAY = 86_164
/** Kilometres between a hull and the ring at the closest, and from a lift cable while riding along it. */
const CLEAR = 0.06, BESIDE = 2.6
/** Where a ride ends, kilometres above the ground, and how long it takes, seconds. */
const GROUND = 0.8, RIDE = 50
/** Seconds to get beside the cable, and before the way down or up begins. */
const ASIDE = 6, WAIT = 3

const at = new Vector3(), turn = new Vector3(), spin = new Quaternion(), up = new Vector3(), ahead = new Vector3()
const TURN = 2 * Math.PI

/** Where a place is relative to the ring: kilometres above its middle, to its north, and the share of a turn along it. Undefined where none is laid. */
export function besideRing(ship: Ship) {
  const { world } = ship, earth = world.get('earth')
  if (!world.climb || !earth.exists) return
  const { arc } = world.climb.orbital(world.ut)
  if (!arc) return
  turn.copy(at.subVectors(ship.position, earth.position)).applyQuaternion(spin.copy(earth.spin).invert())
  const along = Math.atan2(-turn.z, turn.x) / TURN
  if (arc < 1 && laid(along) > arc) return
  return { up: Math.hypot(turn.x, turn.z) - earth.body.radius - RING.altitude, north: turn.y, along }
}

/** How far along between two lifts, from 0 at a lift to 1 half way to the next. It is built outwards from the lifts. */
export const laid = (along: number) => Math.abs(((along * RING.lifts + 0.5) % 1 + 1) % 1 - 0.5) * 2

/** Kilometres to the ring, or infinity when it is far off or not there. */
export function ringGap(ship: Ship) {
  const here = besideRing(ship)
  if (!here) return Infinity
  return Math.hypot(Math.max(0, Math.abs(here.up) - RING.thick / 2), Math.max(0, Math.abs(here.north) - RING.half))
}

/** Keep a hull out of the ring. `offset` is from the middle of Earth in the scene's axes, and is moved to the nearest face if it is inside. */
export function keepOffRing(world: World, offset: Vector3) {
  const earth = world.get('earth'), arc = world.climb && earth.exists ? world.climb.orbital(world.ut).arc : 0
  if (!arc) return false
  turn.copy(offset).applyQuaternion(spin.copy(earth.spin).invert())
  const range = Math.hypot(turn.x, turn.z), rise = range - earth.body.radius - RING.altitude
  const high = RING.thick / 2 + CLEAR - Math.abs(rise), wide = RING.half + CLEAR - Math.abs(turn.y)
  if (high <= 0 || wide <= 0 || arc < 1 && laid(Math.atan2(-turn.z, turn.x) / TURN) > arc) return false
  if (high < wide) {
    const grow = (range + (rise < 0 ? -high : high)) / range
    turn.x *= grow
    turn.z *= grow
  } else turn.y += turn.y < 0 ? -wide : wide
  offset.copy(turn).applyQuaternion(earth.spin)
  return true
}

/** A station that stands on the ring, above one of its lifts. It neither falls nor orbits. */
export class RingPort extends Orbiter {
  constructor(name: string, earth: State, world: World, readonly lift: number) {
    super(name, 'Station', earth, world, RING.altitude, 0, 0, 0)
    this.stand(world)
  }

  private stand(world: World) {
    const earth = world.get('earth'), a = this.lift / RING.lifts * TURN
    this.host = earth
    up.set(Math.cos(a), 0, -Math.sin(a)).applyQuaternion(earth.spin)
    ahead.set(-Math.sin(a), 0, -Math.cos(a)).applyQuaternion(earth.spin)
    const range = earth.body.radius + RING.altitude + RING.thick / 2 + 0.35
    this.position.copy(earth.position).addScaledVector(up, range)
    world.motion('earth', this.velocity).addScaledVector(ahead, TURN / DAY * range)
    // Ships come in from above, with north to their right.
    this.attitude.setFromRotationMatrix(basis.makeBasis(at.crossVectors(ahead, up), ahead, up))
  }

  override drift() {}
  override finish(world: World) {
    if (world.get('earth').exists) this.stand(world)
    else this.lost = true
  }
  /** The ring is in the way of whoever comes from below. Lead them past its edge first, and then over the top. */
  override way(ship: Ship, out: Vector3) {
    out.copy(this.position)
    const here = besideRing(ship)
    up.subVectors(this.position, this.host.position).normalize()
    if (!here || at.subVectors(ship.position, this.position).dot(up) > 0) return out
    const side = here.north < 0 ? -1 : 1
    turn.set(0, side, 0).applyQuaternion(this.host.spin)
    if (Math.abs(here.north) < RING.half + 2 && Math.abs(here.up) < 200) {
      // Sideways, and no closer to the ring than this.
      const clear = Math.max(12, Math.abs(here.up)) * (here.up < 0 ? -1 : 1) - here.up
      up.subVectors(ship.position, this.host.position).normalize()
      return out.copy(ship.position).addScaledVector(turn, RING.half + 8 - Math.abs(here.north)).addScaledVector(up, clear)
    }
    return out.addScaledVector(turn, RING.half + 8).addScaledVector(up, 4)
  }
  /** Going round with Earth takes hardly any force. The ring carries the weight. */
  override fall(_world: World, out: Vector3) {
    return out.subVectors(this.host.position, this.position).multiplyScalar((TURN / DAY) ** 2)
  }
}
const basis = new Matrix4()

/** Stations on the ring, a third of a turn apart, once their part of it is laid. */
export const PORTS = [['Halo', 0], ['Nimbus', 4], ['Aureole', 8]] as const
export function ringPorts(world: World) {
  const earth = world.get('earth')
  return world.climb && earth.exists && world.climb.orbital(world.ut).arc > 0.05 ? PORTS.map(([name, lift]) => new RingPort(name, earth, world, lift)) : []
}

/** Alongside a lift cable, between the ring and the ground. The pilot takes over by touching the controls. */
export class LiftRide {
  private seconds = 0
  /** where the ship was, in axes that turn with Earth */
  private start?: Vector3

  /** `side` is 1 to the north of the ring and -1 to the south. */
  private constructor(readonly down: boolean, private readonly angle: number, private readonly side: number, private readonly from: number) {}

  /** Which way there is to go from here, if a lift is near enough. */
  static near(ship: Ship) {
    const here = besideRing(ship)
    if (!here || !ship.manualArcade || ship.weapons.drill) return
    const lift = Math.round(here.along * RING.lifts), aside = Math.abs(here.along - lift / RING.lifts) * TURN * (ship.world.get('earth').body.radius + RING.altitude)
    const height = here.up + RING.altitude
    if (Math.hypot(aside, here.north) > 400 || height > RING.altitude + 300 || height < 0) return
    return { down: height > RING.altitude / 2, lift, side: here.north < 0 ? -1 : 1 }
  }

  static board(ship: Ship) {
    const near = LiftRide.near(ship)
    if (!near) return
    const { world } = ship
    return new LiftRide(near.down, near.lift / RING.lifts * TURN, near.side, ship.position.distanceTo(world.get('earth').position) - world.get('earth').body.radius)
  }

  /** Kilometres above the sea. It glides in the thick of it, eased at both ends. */
  get height() {
    const t = MathUtils.smootherstep(this.seconds, WAIT, RIDE), to = this.down ? GROUND : RING.altitude + 13
    // Slower the lower it gets, or the ground would come up too fast.
    const near = (h: number) => Math.sqrt(Math.max(0, h))
    return MathUtils.lerp(near(this.from), near(to), t) ** 2
  }
  get done() { return this.seconds >= RIDE }

  /** `offset` is from the middle of Earth in axes that turn with it, and `land` how far the ground rises above the sea there. */
  move(radius: number, offset: Vector3, dt: number, land = 0) {
    this.start ??= offset.clone()
    this.seconds += dt
    const range = radius + Math.max(this.height, land + GROUND)
    at.set(Math.cos(this.angle), 0, -Math.sin(this.angle)).multiplyScalar(range)
    // A little to the side of the cable, clear of the ring's edge at the top.
    at.z += -Math.cos(this.angle) * BESIDE
    at.x += -Math.sin(this.angle) * BESIDE
    at.y = this.side * MathUtils.lerp(BESIDE, RING.half + 4, MathUtils.smoothstep(this.height, 500, RING.altitude - 60))
    // Ease over from where the ship was.
    offset.copy(this.start).lerp(at, MathUtils.smoothstep(this.seconds, 0, ASIDE))
  }
}
