import { MathUtils, type Quaternion, type Vector3 } from 'three'
import { landable } from './elevation.ts'
import { Rover } from './rover.ts'
import type { Ship } from './ship.ts'
import { arc, LocalFrame } from './surface-nav.ts'
import type { Surface } from './surface.ts'
import type { State } from './world.ts'

const { DEG2RAD, RAD2DEG } = MathUtils

/** Asteria can load a rover it left behind from this far away, in km. */
export const REACH = 0.25

export interface RoverStatus {
  /** Deployed stows at takeoff and Staying doesn't. Left waits on its world. Lost went down with it. */
  readonly state: 'Deployed' | 'Staying' | 'Left' | 'Lost'
  readonly world: State
  /** Degrees, positive north and east. */
  readonly latitude: number
  readonly longitude: number
  /** Battery level, 0 to 1. */
  readonly charge: number
  readonly lights: boolean
  /** Distance over the ground in km, while the ship is at the same world. */
  readonly range?: number
}

/** Set a rover down exactly where it stood, with its battery and switches unchanged. */
export function placeRover(ground: Surface, { centre, attitude, charge, lights, chase }: {
  centre: Vector3; attitude: Quaternion; charge: number; lights: boolean; chase: boolean
}) {
  return Object.assign(new Rover(ground, { centre, attitude }), { charge, lights, chase })
}

/** There is only one Lynx. It travels aboard Asteria unless the pilot leaves it on a world. */
export class Lynx {
  /** Remain at the site when the ship next departs. */
  staying = false
  /** The rover left behind. Its own ground keeps the host while the ship is elsewhere. */
  left?: Rover

  constructor(private readonly ship: Ship) {}

  /** Undefined while Lynx is aboard. */
  get status(): RoverStatus | undefined {
    const { left, ship: { ground } } = this, rover = left ?? ground?.rover
    if (!rover) return
    const { up, charge, lights, ground: { host: world } } = rover
    return {
      state: !left ? this.staying ? 'Staying' : 'Deployed' : landable(world) ? 'Left' : 'Lost',
      world, charge, lights,
      latitude: Math.asin(MathUtils.clamp(up.y, -1, 1)) * RAD2DEG,
      longitude: Math.atan2(-up.z, up.x) * RAD2DEG,
      range: ground?.host === world ? arc(up, ground.local, world.body.radius) : undefined,
    }
  }

  get canStay() { return this.ship.landed && !this.ship.jumpTime && !this.left && !!this.ship.ground?.rover }

  /** Choose what happens at the next departure. The choice is free to change until then. */
  stay(on = !this.staying) {
    if (this.canStay) this.staying = on
  }

  /** True when the ship may depart without loading the rover beside it. */
  get remains() { return this.staying || !!this.left && this.ship.ground?.rover === this.left }

  /** Once left behind, Lynx has to be within reach. Kestrel has no room for it. */
  get canRetrieve() {
    const { left, status, ship } = this
    return ship.landed && !ship.mothership && !!ship.ground?.rover && (!left || status!.range! <= REACH)
  }

  stow() {
    this.staying = false
    this.left = undefined
    if (this.ship.ground) this.ship.ground.rover = undefined
  }

  depart() {
    if (this.staying) this.left = this.ship.ground?.rover
    this.staying = false
  }

  /** Every approach samples a new surface. Move Lynx onto it, and settle it once the terrain is final. */
  meet() {
    const { left, ship: { ground, lab } } = this
    if (!left || !ground || ground.host !== left.ground.host || ground.height >= 30) return
    if (ground.rover === left && !ground.parked) return
    const rover = this.left = ground.rover = placeRover(ground, left)
    if (!ground.parked) return
    const { radius } = ground.host.body
    const under = arc(rover.up, ground.local, radius) < 0.02
    if (under) {
      const frame = new LocalFrame(ground.local, radius), bearing = frame.bearing(rover.up) * DEG2RAD
      frame.point(0.028 * Math.sin(bearing), 0.028 * Math.cos(bearing), rover.up)
      lab.say('Lynx backed clear of the hull')
    }
    // The last visit may have used generated relief, or an experiment may have resized the world.
    if (under || !rover.canExit || rover.wheels.some(w => w.gap < -0.3)) rover.recover()
  }
}
