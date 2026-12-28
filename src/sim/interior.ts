import { Euler, MathUtils, Vector3 } from 'three'

const vertical = new Vector3(0, 1, 0), step = new Vector3()
const { clamp } = MathUtils

/** Metres relative to the captain's seated eye. Movement follows the deck, even in a banked turn. */
export class Interior {
  readonly position = new Vector3(0.86, 0.32, 0.59)
  readonly angles = new Euler(0, 0.32, 0, 'YXZ')
  readonly move = new Vector3()
  readonly turn = new Vector3()
  fast = false

  stop() {
    this.move.setScalar(0)
    this.turn.setScalar(0)
    this.fast = false
  }

  look(yaw: number, pitch: number) {
    this.angles.y += yaw
    this.angles.x = clamp(this.angles.x + pitch, -1.5, 1.5)
  }

  step(dt: number) {
    const { position: p, turn, angles } = this
    this.look(turn.y * dt * 1.65, turn.x * dt * 1.65)
    if (!this.move.lengthSq()) return
    step.copy(this.move).clampLength(0, 1).multiplyScalar(dt * (this.fast ? 2.45 : 1.35)).applyAxisAngle(vertical, angles.y)
    // Resolve the two axes separately so a shoulder slides along the chair or a console.
    const x = clamp(p.x + step.x, -1.06, 1.06)
    if (p.z >= 0.55 || Math.abs(x) >= 0.625) p.x = x
    const front = Math.abs(p.x) < 0.625 ? 0.55 : -0.625
    p.z = clamp(p.z + step.z, front, 2.1)
    p.y = 0.32 + 0.075 * (1 - MathUtils.smoothstep(Math.hypot(p.x, p.z), 0.9, 1.24))
  }
}
