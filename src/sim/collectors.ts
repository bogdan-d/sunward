import { MathUtils, Vector2, Vector3 } from 'three'
import type { Ship } from './ship.ts'
import { Vessel } from './vessel.ts'
import { RADIUS } from './climb.ts'

/** Kilometres between neighbouring collectors. They fill a honeycomb. */
export const CELL = 120
/** Rows of a honeycomb lie this close together, in cells. */
export const ROW = Math.sqrt(3) / 2
/** After so many cells the pattern repeats, which keeps the numbers small enough for a graphics chip. */
export const REPEAT = 4096
/** Kilometres from the swarm at which the ship starts to move with it. */
const REACH = 60_000
/** Never held slower than this near the swarm, km/s before the stick and speed setting, so that a pilot can cross it. */
const PACE = 130
const { euclideanModulo } = MathUtils
const step = new Vector3()

/** The collectors around the ship. They share one orbit, and the ship drifts along with them as it does with a station. */
export class Collectors {
  /** the middle of the honeycomb near the ship, on the swarm itself */
  anchor?: Vessel
  private present = false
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

  /** How far away the swarm counts as being when the drive sets its speed. */
  gap(ship: Ship) { return this.present ? Math.max(PACE, Math.abs(this.height(ship))) : Infinity }
}
