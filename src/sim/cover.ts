import { Vector3 } from 'three'
import type { Field } from './field.ts'
import type { Ship } from './ship.ts'
import type { State } from './world.ts'

export type Rock = Field['rocks'][number]
const relative = new Vector3(), step = new Vector3()

/** Entry in multiples of the supplied displacement. Values above one predict later contact. */
export function contact(start: Vector3, travel: Vector3, radius: number) {
  const c = start.lengthSq() - radius * radius
  if (c <= 0) return 0
  const b = start.dot(travel)
  if (b >= 0) return Infinity
  const d = b * b - travel.lengthSq() * c
  return d < 0 ? Infinity : c / (-b + Math.sqrt(d))
}

/** Positions relative to the pilot, velocities in the same coasting frame as fighters and bolts. */
export class Obstacle {
  readonly at = new Vector3()
  readonly velocity = new Vector3()
  constructor(public source: State | Rock) {}
  get radius() { return 'body' in this.source ? this.source.body.radius : this.source.radius }
  get rock() { return 'body' in this.source ? undefined : this.source }
  get name() { return 'body' in this.source ? this.source.body.name : 'Asteroid' }
}

export class Cover {
  readonly nearby: Obstacle[] = []
  fraction = 1

  update(ship: Ship, previous: ReadonlyMap<State, Vector3>, drift: Vector3, dt: number, range: number) {
    let n = 0
    const field = ship.field
    if (field?.visible) {
      relative.subVectors(field.host.position, ship.position)
      for (const rock of field.rocks) {
        if (!rock.radius) continue
        const o = this.nearby[n++] ??= new Obstacle(rock)
        o.source = rock
        o.at.addVectors(relative, rock.at)
        o.velocity.subVectors(rock.at, rock.before).divideScalar(dt)
      }
    }
    // Include small moons outside landing range and worlds with no landing model.
    for (const [world, before] of previous) {
      if (!world.exists || world.body.kind === 'craft') continue
      const reach = world.body.radius + 2 * range
      if (ship.position.distanceToSquared(world.position) > reach * reach && before.lengthSq() > reach * reach) continue
      const o = this.nearby[n++] ??= new Obstacle(world)
      o.source = world
      o.at.subVectors(world.position, ship.position)
      o.velocity.addVectors(o.at, before).add(drift).divideScalar(dt)
    }
    this.nearby.length = n
  }

  /** Static sights sample now. A bolt sweeps from the start of this frame against moving cover. */
  first(from: Vector3, travel: Vector3, duration = 0, start = 0, ignore?: Rock) {
    let hit: Obstacle | undefined
    this.fraction = 1
    for (const o of this.nearby) {
      if (!o.radius || o.source === ignore) continue
      relative.subVectors(from, o.at).addScaledVector(o.velocity, -start)
      step.copy(travel).addScaledVector(o.velocity, -duration)
      const t = contact(relative, step, o.radius)
      if (t <= this.fraction) {
        this.fraction = t
        hit = o
      }
    }
    return hit
  }
}
