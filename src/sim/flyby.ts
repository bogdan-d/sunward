import { Vector3 } from 'three'
import type { Ship } from './ship.ts'
import type { State, World } from './world.ts'

export const FLYBY = ['Pass side', 'Pass height', 'Excess speed'] as const
const heights = [0.2, 0.5, 1, 2], speeds = [4, 8, 12, 24]

/** Set initial conditions for a free hyperbolic pass. No impulse is applied at periapsis. */
export class FlybySetup {
  behind = true
  height = 0.5
  excess = 12

  cycle(field: typeof FLYBY[number]) {
    const next = (list: number[], value: number) => list[(list.indexOf(value) + 1) % list.length]!
    if (field === 'Pass side') this.behind = !this.behind
    if (field === 'Pass height') this.height = next(heights, this.height)
    if (field === 'Excess speed') this.excess = next(speeds, this.excess)
  }

  label(field: typeof FLYBY[number]) {
    if (field === 'Pass side') return this.behind ? 'Pass behind' : 'Pass ahead'
    if (field === 'Pass height') return 'Height · ' + this.height + ' radii'
    return 'Excess · ' + this.excess + ' km/s'
  }

  start(world: World, host: State) {
    const mu = host.body.gm!, r = host.body.radius * (1 + this.height)
    const velocity = world.motion(host.body.id)
    const peri = velocity.clone().normalize().multiplyScalar(this.behind ? -1 : 1)
    const across = host.position.clone().projectOnPlane(peri).normalize()
    const e = 1 + r * this.excess ** 2 / mu
    const l = r * (1 + e), k = Math.sqrt(mu / l)
    const range = r * 2.8
    const cosine = (l / range - 1) / e, sine = -Math.sqrt(1 - cosine ** 2)
    const position = host.position.clone().addScaledVector(peri, range * cosine).addScaledVector(across, range * sine)
    velocity.addScaledVector(peri, -k * sine).addScaledVector(across, k * (e + cosine))
    return { position, velocity }
  }
}

const motion = new Vector3()
/** Compare speeds at equal radii. The temporary acceleration on the way in is not the assist. */
export class Flyby {
  readonly entry: number
  readonly speed: number
  readonly relative: number
  altitude = Infinity
  powered = false
  result?: { gain: number; relative: number }
  private range: number
  private previous: number
  private previousLocal: number
  private outgoing = false

  constructor(ship: Ship, readonly host: State) {
    this.range = this.entry = ship.position.distanceTo(host.position)
    this.previous = this.speed = ship.velocity.length()
    this.previousLocal = this.relative = ship.velocity.distanceTo(ship.world.motion(host.body.id))
  }

  sample(ship: Ship) {
    const range = ship.position.distanceTo(this.host.position), speed = ship.velocity.length()
    const relative = ship.velocity.distanceTo(ship.world.motion(this.host.body.id, motion))
    if (ship.output > 0) this.powered = true
    if (range > this.range) this.outgoing = true
    this.altitude = Math.min(this.altitude, range - this.host.body.radius)
    if (this.outgoing && range >= this.entry && this.range < this.entry) {
      const t = (this.entry - this.range) / (range - this.range)
      this.result = {
        gain: this.previous + t * (speed - this.previous) - this.speed,
        relative: this.previousLocal + t * (relative - this.previousLocal) - this.relative,
      }
    }
    this.range = range
    this.previous = speed
    this.previousLocal = relative
  }

  get status() {
    const signed = (n: number) => (Math.abs(n) < 0.005 ? '≈0' : (n > 0 ? '+' : '') + n.toFixed(2)) + ' km/s'
    if (this.result) return (this.powered ? 'Powered · ' : '') + 'Sun ' + signed(this.result.gain) + ' · ' + this.host.body.name + ' ' + signed(this.result.relative)
    const phase = this.outgoing ? 'Outbound' : 'Inbound'
    return phase + ' · Sun ' + this.previous.toFixed(2) + ' km/s · ' + this.host.body.name + ' ' + this.previousLocal.toFixed(2) + ' km/s'
  }
}
