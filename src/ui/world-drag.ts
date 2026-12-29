import { Vector3 } from 'three'
import type { Roam } from '../view/roam.ts'
import type { Seat } from '../view/seat.ts'

/** Free-roam grip motion in metres, along the scene axes. Looking around never steers a released drag. */
export class WorldDrag {
  private readonly velocity = new Vector3()
  private readonly step = new Vector3()
  private released = false

  constructor(private readonly seat: Seat) {}

  stop() {
    this.released = false
    this.velocity.setScalar(0)
  }

  pull(roam: Roam, movement: Vector3, dt: number) {
    if (this.released) this.stop()
    // The world follows the hand one to one, so the observer moves the opposite way.
    roam.stop()
    const step = this.step.copy(movement).applyQuaternion(this.seat.home.quaternion).negate()
    roam.position.addScaledVector(step, this.seat.metre)
    if (dt > 0) this.velocity.lerp(step.divideScalar(dt), 1 - Math.exp(-25 * dt))
  }

  release() {
    // Reject tracking tremor and cap the speed of a fast flick.
    this.released = this.velocity.lengthSq() > 0.05 ** 2
    if (this.released) this.velocity.clampLength(0, 1.5)
    else this.stop()
  }

  coast(roam: Roam, dt: number) {
    if (!this.released) return
    if (roam.input.lengthSq()) return this.stop()
    // Integrate the decay over the frame so a flick travels equally far at different refresh rates.
    const decay = Math.exp(-3.5 * dt)
    roam.position.addScaledVector(this.velocity, this.seat.metre * (1 - decay) / 3.5)
    this.velocity.multiplyScalar(decay)
    if (this.velocity.lengthSq() < 0.005 ** 2) this.stop()
  }
}
