import { Euler, Quaternion, Vector3 } from 'three'
import { Tail } from '../sim/chase.ts'

const place = new Euler(0, 0, 0, 'YXZ')

/** Asteria on a visit to an encounter, flown from behind with a headset on. */
export class SurveyCraft {
  readonly hull = new Quaternion()
  readonly tail = new Tail()
  /** Where a pointing hand flies it, a direction in the scene. It takes over from the turn. */
  course?: Vector3
  /** Up and left, radians a second. */
  pitch = 0
  yaw = 0
  sensitivity = 1

  /** `yaw` and `pitch` say where the view is seen from, as in a shot. */
  constructor(yaw: number, pitch: number) {
    this.place(yaw, pitch)
  }

  place(yaw: number, pitch: number) {
    this.hull.setFromEuler(place.set(-pitch, yaw, 0))
    this.tail.attitude.copy(this.hull)
  }

  step(dt: number) {
    const { hull, tail, course, sensitivity } = this
    const { pitch, yaw } = course ? tail.towards(hull, course, dt, sensitivity) : { pitch: this.pitch * dt, yaw: this.yaw * dt }
    tail.turn(hull, pitch, yaw)
    tail.trail(hull, dt, sensitivity)
  }
}
