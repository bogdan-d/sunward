import { MathUtils, Vector2, Vector3 } from 'three'
import type { Ship } from './ship.ts'
import { Vessel } from './vessel.ts'
import { FULL, RADIUS } from './climb.ts'

/** Kilometres between neighbouring collectors. They fill a honeycomb. */
export const CELL = 120
/** Rows of a honeycomb lie this close together, in cells. */
export const ROW = Math.sqrt(3) / 2
/** After so many cells the pattern repeats, which keeps the numbers small enough for a graphics chip. */
export const REPEAT = 4096
/** Kilometres from the swarm at which the ship starts to move with it. */
const REACH = 60_000
/** Never held slower than this near the swarm, km/s before the stick and speed setting, so that a pilot can cross it. */
const PACE = 60
/** Half the thickness of the layer of mirrors with everything that sticks out of it, km, and how far a mirror reaches from its middle, in cells. */
export const DEEP = 9
const EDGE = 0.476
const { euclideanModulo } = MathUtils
const step = new Vector3(), aside = new Vector3()

/** The same number for a cell as the shaders work out for it, from 0 to 1. See lot() in swarm.ts and random3() in noise.glsl. x counts half cells and y rows. */
export function lot(x: number, y: number) {
  const mix = (v: number) => (Math.imul(v, 1664525) + 1013904223) >>> 0
  let a = mix(euclideanModulo(x, 2 * REPEAT) + 32768), b = mix(euclideanModulo(y, REPEAT) + 32768), c = mix(7 + 32768)
  const stir = () => {
    a = (a + Math.imul(b, c)) >>> 0
    b = (b + Math.imul(c, a)) >>> 0
    c = (c + Math.imul(a, b)) >>> 0
  }
  stir()
  a = (a ^ a >>> 16) >>> 0
  b = (b ^ b >>> 16) >>> 0
  c = (c ^ c >>> 16) >>> 0
  stir()
  return a / 4294967295
}

/** The collectors around the ship. They share one orbit, and the ship drifts along with them as it does with a station. */
export class Collectors {
  /** the middle of the honeycomb near the ship, on the swarm itself */
  anchor?: Vessel
  private present = false
  private told = -Infinity
  /** from the anchor to the ship before the step in progress */
  private readonly last = new Vector3()
  /** where the anchor is in the honeycomb, in cells */
  readonly phase = new Vector2()
  /** along the orbit, across it and away from the Sun */
  readonly east = new Vector3(1, 0, 0)
  readonly north = new Vector3(0, 1, 0)
  readonly out = new Vector3(0, 0, 1)

  /** Kilometres above the swarm, below zero on the sunny side. */
  height(ship: Ship) { return ship.position.distanceTo(ship.world.get('sun').position) - RADIUS }

  /** Join the orbit when the ship comes near, and let go when it leaves. */
  update(ship: Ship) {
    this.join(ship)
    if (this.anchor) this.last.subVectors(ship.position, this.anchor.position)
  }

  private join(ship: Ship) {
    const { world } = ship, sun = world.get('sun')
    // Only where there are collectors ahead or below. The gaps between the bands are millions of kilometres wide.
    this.present = !!world.climb && sun.exists && world.climb.covers(world, step.subVectors(ship.position, sun.position).normalize(), Math.min(0.2, Math.abs(this.height(ship)) / RADIUS) + 100 * CELL / RADIUS)
    if (!this.present || Math.abs(this.height(ship)) > REACH) return void (this.anchor = undefined)
    if (!this.anchor) {
      this.anchor = new Vessel('Swarm', sun)
      this.out.subVectors(ship.position, sun.position).normalize()
      // Join in the direction the ship is already going round.
      this.east.subVectors(ship.velocity, world.motion('sun')).projectOnPlane(this.out)
      if (this.east.lengthSq() < 1) this.east.set(0, 1, 0).cross(this.out)
      this.settle(ship)
      this.anchor.position.copy(this.out).multiplyScalar(RADIUS).add(sun.position)
    } else if (this.offset(ship).length() > REACH / 2) {
      // The honeycomb is flat, so follow the ship around the Sun one patch at a time, without shifting the pattern.
      this.phase.x = euclideanModulo(this.phase.x + step.dot(this.east) / CELL, REPEAT)
      this.phase.y = euclideanModulo(this.phase.y + step.dot(this.north) / CELL, REPEAT * ROW)
      this.out.subVectors(ship.position, sun.position).normalize()
      this.settle(ship)
      this.anchor.position.copy(this.out).multiplyScalar(RADIUS).add(sun.position)
    }
  }

  /** From the anchor to the ship along the swarm. */
  private offset(ship: Ship) { return step.subVectors(ship.position, this.anchor!.position).projectOnPlane(this.out) }

  private settle({ world }: Ship) {
    const sun = world.get('sun')
    this.east.projectOnPlane(this.out).normalize()
    this.north.crossVectors(this.out, this.east)
    world.motion('sun', this.anchor!.velocity).addScaledVector(this.east, Math.sqrt(sun.body.gm! / RADIUS))
  }

  drift(ship: Ship, seconds: number) { this.anchor?.drift(ship.world, seconds) }

  /** Stay on the circle that every collector keeps to. */
  finish(ship: Ship, seconds: number, move: Vector3, boost: Vector3) {
    const { anchor } = this
    if (!anchor) return
    anchor.finish(ship.world, seconds, move, boost)
    const sun = ship.world.get('sun')
    if (anchor.lost || !sun.exists) return void (this.anchor = undefined)
    this.out.subVectors(anchor.position, sun.position).normalize()
    anchor.position.copy(this.out).multiplyScalar(RADIUS).add(sun.position)
    this.settle(ship)
  }

  /** Share of the cells in a band that hold a mirror. Closer up than the bands are wide, the swarm is this dense. */
  static fill(share: number) { return MathUtils.clamp(0.62 + 0.5 * share, 0, 0.985) }

  /** Is there a mirror at this offset from the anchor? */
  private mirrored(ship: Ship, offset: Vector3) {
    const { world } = ship, climb = world.climb!
    const x = offset.dot(this.east) / CELL + this.phase.x, y = offset.dot(this.north) / CELL + this.phase.y
    // The middle of the nearest cell. Every other row is shifted by half a cell.
    let near = Infinity, column = 0, row = 0, u = 0, v = 0
    for (const r of [Math.floor(y / ROW), Math.floor(y / ROW) + 1]) {
      const odd = euclideanModulo(r, 2), c = 2 * Math.round(x - odd / 2) + odd, dx = x - c / 2, dy = y - r * ROW
      if (dx * dx + dy * dy < near) { near = dx * dx + dy * dy; column = c; row = r; u = Math.abs(dx); v = Math.abs(dy) }
    }
    if (Math.max(u, 0.5 * u + ROW * v) > EDGE || lot(column, row) >= Collectors.fill(climb.coverage(world.ut) / FULL)) return false
    return climb.covers(world, aside.copy(this.anchor!.position).add(offset).sub(world.get('sun').position).normalize())
  }

  /** Mirrors are solid. Hold a flight from one offset to another at their surface, and let it through the gaps. True if it was stopped. */
  contain(ship: Ship, from: Vector3, to: Vector3) {
    const { out } = this, before = from.dot(out), after = to.dot(out)
    if (Math.min(before, after) >= DEEP || Math.max(before, after) <= -DEEP) return false
    const side = before < 0 ? -1 : 1
    if (Math.abs(before) >= DEEP) {
      // Where it dives into the layer.
      const entry = step.copy(from).lerp(to, (Math.abs(before) - DEEP) / Math.abs(before - after))
      if (!this.mirrored(ship, entry)) return false
      to.addScaledVector(out, side * (DEEP + 1e-3) - after)
      return true
    }
    if (this.mirrored(ship, from)) {
      // It was there before the mirror, or came to a halt in it.
      to.addScaledVector(out, side * (DEEP + 1e-3) - after)
      return true
    }
    if (Math.abs(after) >= DEEP || !this.mirrored(ship, to)) return false
    // Across a seam a little low: back up to the surface, and on along it.
    if (Math.abs(after) > DEEP / 2) {
      to.addScaledVector(out, side * (DEEP + 1e-3) - after)
      return true
    }
    // Down in a gap, with a mirror to the side.
    to.copy(from).addScaledVector(out, after - before)
    return true
  }

  /** A hull that coasts into a mirror is thrown back. Returns how hard it hit, from 0 to 1. */
  strike(ship: Ship) {
    const { anchor, out } = this
    if (!anchor) return 0
    const now = aside.subVectors(ship.position, anchor.position), at = new Vector3().copy(now)
    if (!this.contain(ship, this.last, at)) return 0
    const speed = Math.abs(step.subVectors(ship.velocity, anchor.velocity).dot(out))
    ship.position.copy(anchor.position).add(at)
    ship.velocity.copy(anchor.velocity).addScaledVector(out, 0.02 * Math.sign(at.dot(out)))
    this.warn(ship)
    return MathUtils.clamp(speed / 3, 0.05, 1)
  }

  /** Say why the ship does not go on, but not all the time. */
  warn(ship: Ship) {
    const now = ship.world.ut * 86400 / ship.rate
    if (Math.abs(now - this.told) < 8) return
    this.told = now
    ship.lab.say('Mirrors in the way · Look for a dark gap between them')
  }

  /** How far away the swarm counts as being when the drive sets its speed. */
  gap(ship: Ship) { return this.present ? Math.max(PACE, Math.abs(this.height(ship))) : Infinity }
}
