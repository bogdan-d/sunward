import { Euler, MathUtils, Vector3 } from 'three'
import type { Ship } from './ship.ts'

const vertical = new Vector3(0, 1, 0), step = new Vector3()
const { clamp, smoothstep } = MathUtils

export const DECKS = ['Bridge', 'Observation', 'Engineering', 'Shuttle bay'] as const
export type Deck = typeof DECKS[number]
export const POWER = ['Simulation', 'Shields', 'Active cooling'] as const
export const BAY = ['Bay doors', 'Work lights', 'Launch Kestrel'] as const
export type Control = Deck | typeof POWER[number] | typeof BAY[number]
export const DOOR = 2.62, LIFT = 6.4
export const LIFT_PANEL = { x: 0, z: 8.82, y: 0.1, width: 1.24, height: 1.04, top: 0.22, row: 0.19 }
export const CONSOLE = { ...LIFT_PANEL, z: -1.7, y: -0.07 }
export const HANGAR = { ...CONSOLE, x: -2.35 }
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
  lights = true
  open = false
  aperture = 0
  destination?: Deck
  private transit = 0

  constructor(readonly ship: Ship) {}

  get inLift() { return this.position.z >= LIFT + 0.4 }
  get location() { return this.inLift ? 'Lift' : this.position.z > DOOR ? 'Passage' : this.deck }

  get controls(): readonly Control[] | undefined {
    if (this.inLift) return DECKS
    if (this.position.z < 1.5 && this.deck === 'Engineering') return POWER
    if (this.location === 'Shuttle bay') return BAY
  }

  active(control: Control) {
    const s = this.ship.systems
    switch (control) {
      case 'Simulation': return s.simulation
      case 'Shields': return s.simulation && s.shields
      case 'Active cooling': return s.simulation && s.cooling
      case 'Bay doors': return this.open
      case 'Work lights': return this.lights
      case 'Launch Kestrel': return false
      default: return this.deck === control
    }
  }

  disabled(control: Control) {
    if (control === 'Launch Kestrel') return this.aperture !== 1 || !this.open || !!this.ship.launchBlock
    return !!this.destination || control === this.deck ||
      ((control === 'Shields' || control === 'Active cooling') && !this.ship.systems.simulation)
  }

  use(control: Control) {
    if (!this.controls?.includes(control) || this.disabled(control)) return
    const s = this.ship.systems
    switch (control) {
      case 'Simulation': s.mode(!s.simulation); break
      case 'Shields': s.shields = !s.shields; break
      case 'Active cooling': s.cooling = !s.cooling; break
      case 'Bay doors': this.open = !this.open; break
      case 'Work lights': this.lights = !this.lights; break
      case 'Launch Kestrel': this.ship.launch(); break
      default: this.travel(control)
    }
  }

  /** Rays in seated viewing coordinates, including the metre-scale controller offset in VR. */
  pick(at: Vector3, ahead: Vector3) {
    const buttons = this.controls
    if (!buttons || this.destination) return
    origin.copy(at).applyEuler(this.angles).add(this.position)
    ray.copy(ahead).applyEuler(this.angles)
    const b = this.inLift ? LIFT_PANEL : this.deck === 'Shuttle bay' ? HANGAR : CONSOLE
    if (this.inLift ? ray.z <= 0 : ray.z >= 0) return
    const range = (b.z - origin.z) / ray.z
    const p = origin.addScaledVector(ray, range)
    const y = b.y + b.height / 2 - p.y - b.top
    if (range < 0 || Math.abs(p.x - b.x) > b.width / 2 || y < 0) return
    const station = buttons[Math.floor(y / b.row)]
    if (station && !this.disabled(station)) return { station, range }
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
    if (this.deck === 'Engineering') return 2.76
    if (this.deck === 'Shuttle bay') return 6.52
    return Math.min(3.5, 6.25 + z)
  }

  step(dt: number) {
    const { position: p, turn, angles } = this
    this.look(turn.y * dt * 1.65, turn.x * dt * 1.65)
    const slide = (z: number, amount: number, locked = false) =>
      clamp(amount + dt * (Math.abs(z - p.z) < 1.85 && !locked ? 2.8 : -2.8), 0, 1)
    this.door = slide(DOOR, this.door)
    this.gate = slide(LIFT, this.gate, !!this.destination)
    this.aperture = clamp(this.aperture + (this.open ? dt : -dt) * 0.48, 0, 1)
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
    const width = this.width(p.z), bridge = this.deck === 'Bridge', bay = this.deck === 'Shuttle bay'
    const x = clamp(p.x + step.x, -width, width)
    if (bridge ? p.z >= 0.55 || Math.abs(x) >= 0.625 : !bay || p.z >= -0.98 || Math.abs(x) >= 4.8) p.x = x
    let front = -4.6
    if (bridge) front = Math.abs(p.x) < 0.625 ? 0.55 : -0.625
    if (bay) front = Math.abs(p.x) < 4.8 ? -0.98 : -13.1
    if (this.deck === 'Engineering') front = -0.98
    const z = clamp(p.z + step.z, front, 8.16)
    if (Math.abs(p.x) <= this.width(z)) p.z = z
    p.y = 0.32 + (bridge ? 0.075 * (1 - smoothstep(Math.hypot(p.x, p.z), 0.9, 1.24)) : 0)
  }
}
