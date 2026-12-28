import { Euler, MathUtils, Vector3 } from 'three'

const vertical = new Vector3(0, 1, 0), step = new Vector3()
const { clamp, smoothstep } = MathUtils

export const DECKS = ['Bridge', 'Observation'] as const
export type Deck = typeof DECKS[number]
export const DOOR = 2.62, LIFT = 6.4
export const LIFT_PANEL = { z: 8.82, y: 0.1, width: 1.24, height: 1.04, top: 0.22, row: 0.19 }
const origin = new Vector3(), ray = new Vector3()

/** Metres relative to the captain's seated eye. Movement follows the deck, even in a banked turn. */
export class Interior {
  readonly position = new Vector3(0.86, 0.32, 0.59)
  readonly angles = new Euler(0, 0.32, 0, 'YXZ')
  readonly move = new Vector3()
  readonly turn = new Vector3()
  fast = false
  deck: Deck = 'Bridge'
  door = 0
  gate = 0
  destination?: Deck
  private transit = 0

  get inLift() { return this.position.z >= LIFT + 0.4 }
  get location() { return this.inLift ? 'Lift' : this.position.z > DOOR ? 'Passage' : this.deck }

  /** Rays in seated viewing coordinates, including the metre-scale controller offset in VR. */
  pick(at: Vector3, ahead: Vector3) {
    if (!this.inLift || this.destination) return
    origin.copy(at).applyEuler(this.angles).add(this.position)
    ray.copy(ahead).applyEuler(this.angles)
    const b = LIFT_PANEL
    if (ray.z <= 0) return
    const range = (b.z - origin.z) / ray.z
    const p = origin.addScaledVector(ray, range)
    const y = b.y + b.height / 2 - p.y - b.top
    if (range < 0 || Math.abs(p.x) > b.width / 2 || y < 0) return
    const station = DECKS[Math.floor(y / b.row)]
    if (station && station !== this.deck) return { station, range }
  }

  travel(to: Deck) {
    if (!this.inLift || this.destination || to === this.deck) return
    this.stop()
    this.destination = to
    this.transit = 1.65
  }

  stop() {
    this.move.setScalar(0)
    this.turn.setScalar(0)
    this.fast = false
  }

  look(yaw: number, pitch: number) {
    this.angles.y += yaw
    this.angles.x = clamp(this.angles.x + pitch, -1.5, 1.5)
  }

  private width(z: number) {
    if (Math.abs(z - DOOR) < 0.48) return this.door * 0.86 - 0.2
    if (Math.abs(z - LIFT) < 0.35) return this.gate * 0.86 - 0.2
    if (z > DOOR) return z > LIFT ? 1.16 : 0.93
    if (this.deck === 'Bridge') return 1.06
    return Math.min(3.5, 6.25 + z)
  }

  step(dt: number) {
    const { position: p, turn, angles } = this
    this.look(turn.y * dt * 1.65, turn.x * dt * 1.65)
    const slide = (z: number, amount: number, locked = false) =>
      clamp(amount + dt * (Math.abs(z - p.z) < 1.85 && !locked ? 2.8 : -2.8), 0, 1)
    this.door = slide(DOOR, this.door)
    this.gate = slide(LIFT, this.gate, !!this.destination)
    // The car stays still around the viewer. Swap the outside only with the doors fully closed.
    if (this.destination) {
      this.transit -= dt
      if (this.transit < 0.88 && !this.gate) this.deck = this.destination
      if (this.transit <= 0) this.destination = undefined
      return
    }
    if (!this.move.lengthSq()) return
    step.copy(this.move).clampLength(0, 1).multiplyScalar(dt * (this.fast ? 2.45 : 1.35)).applyAxisAngle(vertical, angles.y)
    // Resolve the two axes separately so a shoulder slides along the chair or a console.
    const width = this.width(p.z), bridge = this.deck === 'Bridge'
    const x = clamp(p.x + step.x, -width, width)
    if (!bridge || p.z >= 0.55 || Math.abs(x) >= 0.625) p.x = x
    const front = !bridge ? -4.6 : Math.abs(p.x) < 0.625 ? 0.55 : -0.625
    const z = clamp(p.z + step.z, front, 8.16)
    if (Math.abs(p.x) <= this.width(z)) p.z = z
    p.y = 0.32 + (bridge ? 0.075 * (1 - smoothstep(Math.hypot(p.x, p.z), 0.9, 1.24)) : 0)
  }
}
