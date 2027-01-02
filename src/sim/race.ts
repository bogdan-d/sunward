import { MakeTime } from 'astronomy-engine'
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import { groundRadius, type Heights, landable } from './elevation.ts'
import { fieldBlock } from './expeditions.ts'
import { RingIce, ringBlock } from './ring-ice.ts'
import type { Ship } from './ship.ts'
import { coordinates } from './surface-nav.ts'
import { Vessel } from './vessel.ts'
import { truePosition, World, type State } from './world.ts'

/** Full stick in km/s, the radius of a gate and its height over the ground in km. Places are latitude and longitude, or metres in the ice. */
export const TRACKS = [
  { id: 'apennines', title: 'Hadley run', world: 'moon', pace: 1.3, radius: 0.3, over: 0.3, loop: false,
    text: '115 km over the lunar Apennines, whose peaks rise four kilometres, to the landing site of Apollo 15.',
    gates: [[25.1, 2.4], [25.077, 2.58], [25.077, 2.762], [25.054, 2.943], [25.054, 3.125], [25.11, 3.296], [25.145, 3.474], [25.267, 3.596], [25.404, 3.698],
      [25.564, 3.742], [25.717, 3.81], [25.877, 3.855], [26.03, 3.923], [26.075, 4.1], [26.142, 4.267], [26.188, 4.444], [26.318, 4.557], [26.478, 4.513],
      [26.584, 4.371], [26.549, 4.191], [26.427, 4.068], [26.321, 3.927], [26.233, 3.771], [26.127, 3.63]] },
  { id: 'labyrinth', title: 'Labyrinth of Night', world: 'mars', pace: 2.7, radius: 0.75, over: 0.9, loop: false,
    text: '230 km through Noctis Labyrinthus on Mars, down into its canyons and out again, five kilometres at a time.',
    gates: [[-7.4, -96.4], [-7.567, -96.424], [-7.736, -96.424], [-7.903, -96.447], [-8.024, -96.329], [-8.098, -96.176], [-8.15, -96.014], [-8.18, -95.846], [-8.264, -95.698],
      [-8.368, -95.564], [-8.42, -95.402], [-8.556, -95.302], [-8.725, -95.302], [-8.829, -95.436], [-8.95, -95.555], [-8.98, -95.723], [-9.032, -95.885], [-9.026, -96.056],
      [-9.044, -96.226], [-9.187, -96.317], [-9.345, -96.258], [-9.474, -96.148], [-9.468, -95.977], [-9.332, -95.877]] },
  { id: 'ice', title: 'Ring ice', world: 'saturn', pace: 0.08, radius: 0.045, over: 0, loop: true,
    text: 'A 3.6 km loop through the drifting ice of Saturn’s A ring. A hit costs you your speed.',
    gates: [[0, 22, 434], [144, 44, 491], [221, 22, 343], [387, 0, 335], [418, -22, 191], [455, -44, 65], [533, -44, -77], [418, -22, -191], [426, 0, -369], [263, 22, -409],
      [152, 0, -516], [0, -22, -460], [-152, -44, -516], [-235, -44, -365], [-407, -22, -352], [-395, 0, -180], [-507, 22, -73], [-404, 0, 58], [-466, 22, 213], [-308, 44, 267],
      [-277, 44, 431], [-115, 22, 391]] },
] as const satisfies readonly { id: string; title: string; world: BodyId; pace: number; radius: number; over: number; loop: boolean; text: string; gates: readonly (readonly number[])[] }[]
export type Track = typeof TRACKS[number]

/** How fast full stick is, and how wide the gates are. */
export const LEVELS = { Cadet: { pace: 0.65, gate: 1.35 }, Pilot: { pace: 1, gate: 1 }, Ace: { pace: 1.4, gate: 0.75 } } as const
export type Level = keyof typeof LEVELS
export const LEVEL_NAMES = Object.keys(LEVELS) as Level[]

/** Seconds of countdown, seconds added for a gate that was missed, and how many times as fast a boost is. */
export const COUNTDOWN = 3.5
export const PENALTY = 5
const BOOST = 1.7
/** Seconds of boost in a full tank, and the share of it that a clean gate gives back. */
const TANK = 3, REFILL = 0.3
/** Positions of the ghost that are kept for every second. */
const RATE = 5

/** The best run so far: the time at each gate with penalties, and where the ship was, in km. */
export interface Best { time: number; splits: number[]; path: number[] }
export interface Gate { at: Vector3; way: Vector3 }

const moon = new Vector3(), from = new Vector3(), to = new Vector3(), side = new Vector3(), spin = new Quaternion(), basis = new Matrix4(), up = new Vector3()

export function raceBlock(ship: Ship, track: Track) {
  const block = track.id === 'ice' ? ringBlock(ship) : fieldBlock(ship)
  if (block) return block
  if (!ship.arcadeMode) return 'Switch on Arcade flight and switch off simulation and fuel limits to race.'
  if (ship.defense.active) return 'Finish the defense mission first.'
  return track.id === 'ice' || landable(ship.world.get(track.world)) ? '' : 'The track is gone.'
}

/** When the Sun next stands at a good height over a place, neither at night nor without shadows. In days, and now if it does already. */
export function daylight(world: World, id: BodyId, [lat, lon]: readonly number[]) {
  if (world.sandbox) return
  const place = coordinates(lat!, lon!), { body } = world.get(id)
  const height = (ut: number) => {
    const time = MakeTime(ut)
    // A moon is close enough to its planet to share its Sun. Most of them always face the planet.
    truePosition(body.parent ?? id, time, to)
    if (body.parent && id !== 'moon') truePosition(id, time, moon).add(to)
    else moon.copy(to)
    World.orient({ body, position: moon, spin }, time, undefined, to)
    return -from.copy(place).applyQuaternion(spin).dot(to.normalize())
  }
  const good = (ut: number) => { const h = height(ut); return h > 0.2 && h < 0.5 }
  if (good(world.ut)) return
  for (let hours = 1; hours < 24 * 32; hours++) if (good(world.ut + hours / 24)) return world.ut + hours / 24
  return
}

/** A game that the ship flies in, with a pace of its own. */
export interface Contest {
  readonly title: string
  readonly world: BodyId
  readonly id: string
  /** where it is, for the time of day there */
  readonly spot?: readonly number[]
  readonly over: boolean
  readonly status: string
  /** km/s at full stick, and how many times as fast a boost is */
  readonly pace: number
  readonly boost: number
  /** height in km at which the ship stops going down, where there is no ground to do it */
  readonly floor?: number
  /** seen from outside or from the cockpit, also after another try */
  outside?: boolean
  /** Put the ship where it begins. */
  line(ship: Ship): void
  /** The ship has arrived there. */
  ready(ship: Ship): void
  step(ship: Ship, dt: number, struck: boolean): void
}

/** Where a contest begins. The ship stands there until the countdown is over. */
export class Grid extends Vessel {
  constructor(readonly contest: Contest, host: State) { super(contest.title, host) }
  override place(ship: Ship) { this.contest.line(ship) }
}

export class Race implements Contest {
  readonly gates: Gate[]
  /** the gate to fly through next */
  next = 0
  /** seconds since the start, below zero before it */
  time = -COUNTDOWN
  penalty = 0
  splits: number[] = []
  missed = new Set<number>()
  /** share of a full tank of boost */
  tank = 1
  /** seconds for which the ship is still slowed down by rock or ice */
  private slow = 0
  /** seconds since the last gate, for the view and the sound */
  since = Infinity
  over = false
  record = false
  private readonly path: number[] = []
  private readonly last = new Vector3()
  private ice?: RingIce
  outside?: boolean
  /** Called once, with the run if it beat the best one. */
  onFinish?: (run?: Best) => void

  constructor(readonly track: Track, readonly level: Level, readonly heights?: Heights, public best?: Best, host?: State) {
    const places = track.id === 'ice' ? track.gates.map(([x, y, z]) => new Vector3(x, y, z).multiplyScalar(0.001))
      : track.gates.map(([lat, lon]) => {
        const p = coordinates(lat!, lon!)
        return p.multiplyScalar(groundRadius(host!.body, p, heights) + track.over)
      })
    // Once around ends where it began.
    if (track.loop) places.push(places[0]!.clone())
    this.gates = places.map((at, i) => ({ at, way: new Vector3().subVectors(places[i + 1] ?? (track.loop ? places[1]! : at), places[i - 1] ?? (track.loop ? places.at(-2)! : at)).normalize() }))
  }

  get title() { return this.track.title }
  get world() { return this.track.world }
  get id() { return this.track.id }
  get spot() { return this.track.id === 'ice' ? undefined : this.track.gates[this.track.gates.length >> 1] }
  get radius() { return this.track.radius * LEVELS[this.level].gate }
  get total() { return this.time + this.penalty }
  get running() { return !this.over && this.time >= 0 }
  /** km/s at full stick, which no longer depends on the distance to the ground. */
  get pace() { return this.time < 0 ? 0 : this.track.pace * LEVELS[this.level].pace * (this.slow ? 0.35 : 1) }
  get boost() { return this.tank > 0 ? BOOST : 1 }
  /** Seconds behind the best run at the last gate, or ahead of it if below zero. */
  get gap() { const at = this.splits.length - 1, best = this.best?.splits[at]; return best === undefined ? undefined : this.splits[at]! - best }

  /** From the track's own axes, in which it stands still, to the scene's and back. */
  private frame(ship: Ship) {
    if (this.track.id === 'ice') return this.ice && { position: this.ice.position, turn: this.ice.attitude }
    const host = ship.world.get(this.track.world)
    return { position: host.position, turn: host.spin }
  }
  place(ship: Ship, local: Vector3, out: Vector3) {
    const f = this.frame(ship)
    return f ? out.copy(local).applyQuaternion(f.turn).add(f.position) : out.copy(ship.position)
  }
  turn(ship: Ship, local: Vector3, out: Vector3) { const f = this.frame(ship); return f ? out.copy(local).applyQuaternion(f.turn) : out }
  private locate(ship: Ship, out: Vector3) {
    const f = this.frame(ship)
    return f ? out.subVectors(ship.position, f.position).applyQuaternion(spin.copy(f.turn).invert()) : out
  }

  /** Put the ship on the start line, a little before the first gate. */
  line(ship: Ship) {
    if (this.track.id === 'ice') ship.ice = this.ice = new RingIce(ship)
    const { at, way } = this.gates[0]!, back = this.track.id === 'ice' ? 0.11 : 6 * this.track.radius
    to.copy(at).addScaledVector(way, -back)
    if (this.track.id !== 'ice') {
      // As high over the slope as the gate itself.
      to.setLength(groundRadius(ship.world.get(this.track.world).body, up.copy(to).normalize(), this.heights) + this.track.over)
    }
    this.last.copy(to)
    const aim = from.copy(at)
    this.turn(ship, aim.sub(to).clone(), aim)
    this.place(ship, to, ship.position)
    if (this.ice) up.set(0, 1, 0).applyQuaternion(this.ice.attitude)
    else up.subVectors(ship.position, ship.world.get(this.track.world).position).normalize()
    ship.attitude.setFromRotationMatrix(basis.lookAt(zero, aim, up))
    if (this.ice) ship.velocity.copy(this.ice.velocity)
    else ship.world.motion(this.track.world, ship.velocity)
  }

  ready(ship: Ship) {
    if (this.ice) this.ice.sweep(ship, 0)
    else if (ship.ground) {
      ship.ground.heights = this.heights
      ship.ground.sample(ship)
    }
    ship.rate = 1
    ship.external = this.outside ?? ship.external
    ship.arcade.hold()
  }

  /** True while the ship is still on the track's world. */
  private here(ship: Ship) { return this.ice ? ship.ice === this.ice : ship.ground?.host.body.id === this.track.world }

  step(ship: Ship, dt: number, struck: boolean) {
    // Facing the next gate is the one thing an autopilot may do.
    const left = !this.here(ship) || !ship.manualArcade || ship.docking || ship.burn || ship.autopilot && ship.autopilot.command !== 'Face target'
    if (left) {
      ship.race = undefined
      if (!this.over) ship.lab.say('Race left')
      return
    }
    if (this.over) {
      // The result has been read by now, and the pilot flies on.
      if ((this.since += dt) > 15) ship.race = undefined
      return
    }
    const before = this.time
    this.time += dt
    this.since += dt
    this.slow = Math.max(0, this.slow - dt)
    if (struck) this.slow = 1.5
    else if (this.track.id !== 'ice' && (ship.ground?.height ?? 1) < 0.02) this.slow = Math.max(this.slow, 0.4)
    from.copy(this.last)
    this.locate(ship, to)
    this.last.copy(to)
    if (this.time < 0) return
    if (ship.boost && ship.arcade.active) this.tank = Math.max(0, this.tank - dt / TANK)
    if (Math.floor(this.time * RATE) !== Math.floor(before * RATE) || before < 0) this.path.push(...to.toArray().map((x) => Math.round(x * 1e4) / 1e4))

    const gate = this.gates[this.next]!, a = side.subVectors(from, gate.at).dot(gate.way), b = side.subVectors(to, gate.at).dot(gate.way)
    if (!(a < 0 && b >= 0)) return
    // Where on the way from the last step to this one it crossed the plane of the gate.
    const off = side.copy(from).lerp(to, a / (a - b)).distanceTo(gate.at)
    if (off > 9 * this.radius) return
    if (off <= this.radius) this.tank = Math.min(1, this.tank + REFILL)
    else {
      this.missed.add(this.next)
      this.penalty += PENALTY
    }
    this.since = 0
    const at = this.total - b / (b - a) * dt
    this.splits.push(at)
    if (++this.next < this.gates.length) return
    this.over = true
    this.record = !this.best || at < this.best.time
    this.time = at - this.penalty
    this.onFinish?.(this.record ? { time: at, splits: this.splits, path: this.path } : undefined)
  }

  /** Where the best run was at this moment, in the track's axes. False once it has finished. */
  ghost(out: Vector3, ahead?: Vector3) {
    const { path } = this.best ?? {}, t = Math.max(0, this.time) * RATE, i = Math.floor(t), last = path ? path.length / 3 - 1 : 0
    if (!path || i >= last) return false
    const at = (k: number, v: Vector3) => v.fromArray(path, 3 * MathUtils.clamp(k, 0, last))
    at(i, out)
    at(i + 1, side)
    ahead?.subVectors(side, out)
    out.lerp(side, t - i)
    return true
  }

  get status() {
    const { title } = this.track
    if (this.time < 0) return title + ' · ' + (Math.ceil(-this.time) > 3 ? 'Ready' : Math.ceil(-this.time))
    const time = clock(this.total), { gap } = this, lead = gap === undefined ? '' : ' · ' + (gap < 0 ? '−' : '+') + Math.abs(gap).toFixed(1) + ' s'
    if (this.over) return (this.record ? 'New best · ' : 'Finished · ') + time + lead
    if (this.since < 1.5 && this.missed.has(this.next - 1)) return 'Gate missed · +' + PENALTY + ' s'
    return 'Gate ' + (this.next + 1) + ' of ' + this.gates.length + ' · ' + time + lead
  }
}
const zero = new Vector3()

/** Such as 1:23.4. */
export const clock = (seconds: number) => {
  const tenths = Math.max(0, Math.floor(seconds * 10 + 1e-6))
  return Math.floor(tenths / 600) + ':' + String(Math.floor(tenths / 10) % 60).padStart(2, '0') + '.' + tenths % 10
}
