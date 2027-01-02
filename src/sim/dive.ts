import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import { datum, groundRadius, landable } from './elevation.ts'
import { fieldBlock } from './expeditions.ts'
import { templateOf } from './experiment.ts'
import { chance } from './creation.ts'
import type { Contest, Level } from './race.ts'
import type { Ship } from './ship.ts'
import { sourcesAt } from './light.ts'
import { coordinates } from './surface-nav.ts'

/** Heights in km over the ground or the clouds: above `top` the hull is safe, and `low` is as deep as anyone should go. `north` is the latitude where no place is given. `pace` is full stick in km/s, and `fire` how much the hull glows at the bottom. */
export const DIVES = [
  { id: 'enceladus', title: 'Ice fountains', world: 'enceladus', at: [-83, 20], top: 24, low: 0.6, pace: 2, finds: 'frozen sea spray', peril: 'The ice scours the hull', fire: 0,
    text: 'Between the jets that Enceladus throws into space from its south pole. The best grains fly low, close to the cracks.' },
  { id: 'io', title: 'Under the umbrella', world: 'io', at: [-17.6, 101], top: 110, low: 2, pace: 9, finds: 'sulphur glass', peril: 'Ash and heat eat the hull', fire: 0,
    text: 'Pele throws its ash 300 km high, and it rains down again all around. Fly in under the canopy, to the lake of lava.' },
  { id: 'venus', title: 'The long way down', world: 'venus', at: undefined, top: 66, low: 1, pace: 6, finds: 'crystals of metal', peril: 'The air presses on the hull', fire: 0.35,
    text: 'Through clouds of acid into air as heavy as deep water. On the ground it is hot enough to melt lead.' },
  { id: 'jupiter', title: 'Where no ground is', world: 'jupiter', at: undefined, north: 14, top: 420, low: 14, pace: 42, finds: 'drops of ammonia', peril: 'The air presses on the hull', fire: 0.5,
    text: 'Down to the cloud tops of Jupiter, at a speed that would cross a country in half a minute.' },
  { id: 'sun', title: 'Touch the Sun', world: 'sun', at: undefined, top: 90000, low: 5000, pace: 7500, finds: 'knots of plasma', peril: 'The light burns the hull', fire: 0.7,
    text: 'Through the corona and under the loops of plasma, where no probe has lasted.' },
] as const satisfies readonly { id: string; title: string; world: BodyId; at?: readonly [number, number] | undefined; north?: number; top: number; low: number; pace: number; finds: string; peril: string; fire: number; text: string }[]
export type DiveSite = typeof DIVES[number]

/** How fast the hull wears down on each level, and what the finds are worth. */
const WEAR: Record<Level, number> = { Cadet: 0.6, Pilot: 1, Ace: 1.5 }, WORTH: Record<Level, number> = { Cadet: 1, Pilot: 1.5, Ace: 2.5 }
/** Seconds of countdown, of a dive, and for which a chain of finds holds. */
const COUNTDOWN = 3.5
export const DURATION = 100
const CHAIN = 5, LONGEST = 5
/** Finds at a time, and how close one has to come to them, in seconds at full stick. */
export const FINDS = 18
const REACH = 0.11

export interface Find { at: Vector3; worth: number; /** 0 at the top, 1 at the bottom */ depth: number }

const here = new Vector3(), way = new Vector3(), side = new Vector3(), up = new Vector3(), spin = new Quaternion(), basis = new Matrix4(), zero = new Vector3()

export function diveBlock(ship: Ship, site: DiveSite) {
  const block = fieldBlock(ship)
  if (block) return block
  if (!ship.arcadeMode) return 'Switch on Arcade flight and switch off simulation and fuel limits to dive.'
  if (ship.defense.active) return 'Finish the defense mission first.'
  const { exists, body } = ship.world.get(site.world)
  return exists && !body.remnant && templateOf(body) === site.world && (site.world === 'sun' || site.world === 'jupiter' || landable(ship.world.get(site.world))) ? '' : site.title + ' is gone.'
}

/** Down into danger for what can be found there, and up again in time. Only what is above the safe line in the end counts. */
export class Dive implements Contest {
  /** seconds since the start, below zero before it */
  time = -COUNTDOWN
  /** wear of the hull: it gives way at 1 */
  strain = 0
  depth = 0
  /** points aboard, which are lost with the hull */
  hold = 0
  stowed = 0
  chain = 0
  /** seconds since the last find, and since the last were stowed */
  since = Infinity
  kept = Infinity
  /** how many were caught so far */
  caught = 0
  last = 0
  over = false
  lost = false
  record = false
  readonly finds: Find[] = []
  outside?: boolean
  /** called with every haul that is safe, and at the end */
  onFinish?: (score: number) => void
  private readonly random = chance(Math.floor(Math.random() * 1e9))
  private readonly was = new Vector3()

  constructor(readonly site: DiveSite, readonly level: Level, public best = 0) {}

  get title() { return this.site.title }
  get world() { return this.site.world }
  get id() { return this.site.id }
  get spot() { return this.site.world === 'io' ? this.site.at : undefined }
  get left() { return Math.max(0, DURATION - Math.max(0, this.time)) }
  get pace() { return this.time < 0 ? 0 : this.site.pace }
  get boost() { return 1.7 }
  get floor() { const { world, low } = this.site; return world === 'jupiter' || world === 'sun' ? 0.5 * low : undefined }
  get radius() { return REACH * this.site.pace }

  private host(ship: Ship) { return ship.world.get(this.site.world) }
  /** Radius of the ground or the clouds below a place, in the axes of the world. */
  private ground(ship: Ship, out: Vector3) {
    const { body } = this.host(ship)
    return landable(this.host(ship)) ? groundRadius(body, out, ship.ground?.host.body.id === body.id ? ship.ground.heights : undefined) : datum(body, out)
  }
  private locate(ship: Ship, out: Vector3) {
    const host = this.host(ship)
    return out.subVectors(ship.position, host.position).applyQuaternion(spin.copy(host.spin).invert())
  }
  place(ship: Ship, local: Vector3, out: Vector3) {
    const host = this.host(ship)
    return out.copy(local).applyQuaternion(host.spin).add(host.position)
  }

  /** Put the ship above the safe line, with its nose down. */
  line(ship: Ship) {
    const host = this.host(ship), { at, top } = this.site, north = 'north' in this.site ? this.site.north * Math.PI / 180 : undefined
    if (at) up.copy(coordinates(at[0], at[1]))
    else {
      const lamp = sourcesAt(ship.world, host.position).find(({ source }) => source !== host)?.source
      // In the morning, where the light is long.
      up.set(1, 0, 0.2).normalize()
      if (lamp) up.subVectors(lamp.position, host.position).normalize().applyQuaternion(spin.copy(host.spin).invert()).applyAxisAngle(way.set(0, 1, 0), -0.95)
      if (north !== undefined) up.setY(0).setLength(Math.cos(north)).setY(Math.sin(north))
    }
    here.copy(up).multiplyScalar(this.ground(ship, up) + 1.12 * top)
    if (Math.abs(up.y) > 0.9) way.copy(up).multiplyScalar(-up.y).add(side.set(0, 1, 0)).negate()
    else way.set(0, 1, 0).cross(up)
    way.normalize().addScaledVector(up, -0.5)
    this.was.copy(here)
    this.place(ship, here, ship.position)
    way.applyQuaternion(host.spin)
    up.applyQuaternion(host.spin)
    ship.attitude.setFromRotationMatrix(basis.lookAt(zero, way, up))
    ship.world.motion(this.site.world, ship.velocity)
  }
  ready(ship: Ship) {
    ship.ground?.sample(ship)
    ship.rate = 1
    ship.external = this.outside ?? ship.external
    ship.arcade.hold()
  }

  /** Something to catch, ahead of the ship and at about its depth, deeper more often than not. */
  private lay(ship: Ship, find: Find, near: number) {
    const { top, low, pace } = this.site, { random } = this
    way.set(0, 0, -1).applyQuaternion(ship.attitude).applyQuaternion(spin.copy(this.host(ship).spin).invert())
    up.copy(here).normalize()
    way.projectOnPlane(up)
    if (way.lengthSq() < 1e-4) way.set(up.y, up.z, up.x).projectOnPlane(up)
    way.normalize().applyAxisAngle(up, (random() - 0.5) * 1.5)
    find.depth = MathUtils.clamp(this.depth - 0.14 + 0.5 * random(), 0.06, 1)
    find.at.copy(here).addScaledVector(way, pace * (near + 6 * random())).normalize()
    find.at.multiplyScalar(this.ground(ship, find.at) + top - find.depth * (top - low))
    find.worth = Math.round((10 + 90 * find.depth ** 2) * WORTH[this.level])
  }

  private end() {
    this.over = true
    this.since = 0
    this.finds.length = 0
    this.record = this.stowed > this.best
    this.onFinish?.(this.stowed)
  }

  step(ship: Ship, dt: number, struck: boolean) {
    const host = this.host(ship)
    if (ship.impact && !this.over) return this.fail(ship)
    if (ship.host !== host || !host.exists || !ship.manualArcade || ship.docking || ship.burn || ship.autopilot && ship.autopilot.command !== 'Face target') {
      ship.dive = undefined
      if (!this.over) ship.lab.say('Dive left')
      return
    }
    this.since += dt
    this.kept += dt
    if (this.over) {
      if (this.since > 15) ship.dive = undefined
      return
    }
    this.time += dt
    this.locate(ship, here)
    const height = here.length() - this.ground(ship, up.copy(here).normalize()), { top, low } = this.site
    this.depth = MathUtils.clamp((top - height) / (top - low), 0, 1)
    if (this.time < 0) { this.was.copy(here); return }
    while (this.finds.length < FINDS) { const find: Find = { at: new Vector3(), worth: 0, depth: 0 }; this.lay(ship, find, 1.5); this.finds.push(find) }

    if (this.since > CHAIN) this.chain = 0
    way.subVectors(here, this.was)
    const length = way.lengthSq()
    for (const find of this.finds) {
      const t = length ? MathUtils.clamp(side.subVectors(find.at, this.was).dot(way) / length, 0, 1) : 0
      if (side.copy(this.was).addScaledVector(way, t).distanceTo(find.at) < this.radius) {
        this.chain = Math.min(LONGEST, this.chain + 1)
        this.last = find.worth * this.chain
        this.hold += this.last
        this.caught++
        this.since = 0
        this.lay(ship, find, 2.5)
      } else if (side.subVectors(find.at, here).length() > 9 * this.site.pace || length && side.dot(way) / Math.sqrt(length) < -1.2 * this.site.pace) this.lay(ship, find, 2.5)
    }
    this.was.copy(here)

    if (this.depth > 0) this.strain += dt * (0.008 + 0.088 * this.depth ** 2.2) * WEAR[this.level]
    else {
      this.strain = Math.max(0, this.strain - 0.07 * dt)
      if (this.hold) {
        this.stowed += this.hold
        this.hold = 0
        this.kept = 0
        // They count from now on, however the dive goes on.
        this.onFinish?.(this.stowed)
      }
    }
    if (struck) this.strain += 0.25
    if (this.strain >= 1) this.fail(ship)
    else if (this.time >= DURATION) this.end()
  }

  /** The hull gives way. The ship saves itself and its crew, and nothing else. */
  private fail(ship: Ship) {
    this.strain = 1
    this.hold = 0
    this.lost = true
    this.end()
    ship.rescue(this)
  }

  get status() {
    // Time and hull come first, as the outside view and a phone have no dashboard to show them.
    const left = Math.ceil(this.left)
    return (this.time < 0 || this.over ? '' : Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' · Hull ' + Math.round(100 - 100 * this.strain) + '% · ') + this.news
  }

  /** What there is to say, for a dashboard that shows time and hull by itself. */
  get news() {
    const { title, peril } = this.site, points = (n: number) => n.toLocaleString('en')
    if (this.time < 0) return title + ' · ' + (Math.ceil(-this.time) > 3 ? 'Ready' : Math.ceil(-this.time))
    if (this.over) return (this.lost ? 'The hull gave way · ' : this.hold ? points(this.hold) + ' left below · ' : '') + (this.record ? 'New best · ' : '') + points(this.stowed) + ' points'
    if (this.strain > 0.7 && this.depth > 0) return 'Climb out!'
    if (this.since < 1.6) return '+' + this.last + (this.chain > 1 ? ' · Chain of ' + this.chain : '')
    if (this.kept < 2.5) return points(this.stowed) + ' points safe'
    if (this.hold) return this.strain > 0.4 || this.left < 25 ? 'Climb above ' + points(this.site.top) + ' km' : points(this.hold) + ' aboard'
    return this.depth > 0.5 ? peril : 'Dive for ' + this.site.finds
  }
}
