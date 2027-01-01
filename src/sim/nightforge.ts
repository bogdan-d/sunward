import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { isBodyId, type Body } from '../data/bodies.ts'
import { isHole } from './experiment.ts'
import { canOrbit } from './propulsion.ts'
import { Sandbox } from './sandbox.ts'
import type { Ship } from './ship.ts'
import { Vessel } from './vessel.ts'
import { LANCE } from './weapons.ts'
import type { State, World } from './world.ts'

export type Source = 'Nightforge' | 'Asteria'
type Control = { text: string; press: () => void; on?: boolean; dismiss?: boolean }

/** Seconds to open the emitter, then seconds of unbroken beam before the core runs away. */
export const LANCES: Record<Source, { charge: number; burn: number }> = {
  Nightforge: { charge: 3.6, burn: 5 },
  Asteria: { charge: 2, burn: 18 },
}
/** Seconds between the point of no return and the breakup. */
export const MELTDOWN = 4.5
/** How long an interrupted core takes to cool from the brink. */
const COOLING = 40
/** Kilometres from the middle of the station to the mouth of the lance. */
export const MUZZLE = 96
const HALF = 78, GIRTH = 30, TURN = .5
/** Cosine of the cone around the bow in which Asteria can bend its beam. */
const CONE = Math.cos(.42)
const up = new Vector3(0, 1, 0), bow = new Vector3(0, 0, -1)
const path = new Vector3(), offset = new Vector3(), aim = new Vector3(), zero = new Vector3()
const facing = new Quaternion(), basis = new Matrix4(), glance = new Euler(.08, .11, 0, 'YXZ')

/** The first world between a point and the near surface of its target. Every body blocks the beam. */
export function obstruction(world: World, from: Vector3, target: State) {
  const reach = path.subVectors(target.position, from).length()
  path.divideScalar(reach || 1)
  let nearest = reach - target.body.radius, blocker: State | undefined
  for (const s of world.states) {
    if (s === target || !s.exists || !s.body.radius) continue
    const along = offset.subVectors(s.position, from).dot(path)
    const inside = s.body.radius ** 2 - (offset.lengthSq() - along * along)
    if (inside <= 0 || along <= 0) continue
    const entry = along - Math.sqrt(inside)
    if (entry < nearest) {
      nearest = entry
      blocker = s
    }
  }
  return blocker
}

/** Holds its place beside an anchor world. Once that is gone it coasts like any other craft. */
export class Station extends Vessel {
  private readonly post = new Vector3()

  constructor(public anchor: State | undefined, host: State) { super('Nightforge', host, 0, 0, GIRTH) }

  /** Take up a post at the given offset from the anchor. */
  moor(world: World, at: Vector3) {
    this.post.copy(at)
    this.follow(world)
  }

  private follow(world: World) {
    const { anchor } = this
    if (!anchor?.exists) return false
    this.host = anchor
    this.position.addVectors(anchor.position, this.post)
    world.motion(anchor.body.id, this.velocity)
    return true
  }

  override drift(world: World, seconds: number) {
    if (!this.anchor?.exists) super.drift(world, seconds)
  }

  override finish(world: World, seconds: number, move: Vector3, boost: Vector3) {
    if (!this.follow(world)) super.finish(world, seconds, move, boost)
  }

  /** Distance to the hull, a long spindle rather than a ball. Never zero, so a pilot can thread the rings. */
  gap(ship: Ship) {
    path.set(0, 0, 1).applyQuaternion(this.attitude)
    const along = offset.subVectors(ship.position, this.position).dot(path)
    return Math.max(2, offset.addScaledVector(path, -Math.max(-HALF, Math.min(HALF, along))).length() - GIRTH)
  }

  /** Arrive under the hull, with the blades overhead to the left and the target below them to the right. */
  override place(ship: Ship) {
    ship.position.set(62, -60, 140).applyQuaternion(this.attitude).add(this.position)
    ship.velocity.copy(this.velocity)
    const at = this.anchor?.exists ? this.anchor.position : aim.copy(bow).applyQuaternion(this.attitude).multiplyScalar(1000).add(this.position)
    ship.attitude.setFromRotationMatrix(basis.lookAt(ship.position, at, up)).multiply(facing.setFromEuler(glance))
  }

  save() {
    const { anchor, host, position: p, velocity: v, attitude: q } = this
    return { anchor: anchor?.exists ? anchor.body.id : undefined, host: host.body.id, p: p.toArray(), v: v.toArray(), q: q.toArray() }
  }
}

/** What is left of a world. The cloud coasts along the course the world was on. */
export class Wreck extends Vessel {
  age = 0
  readonly spin: Quaternion

  /** `world` is the body as it was. A field called `body` would pass for a living world in the flight code. */
  constructor(readonly world: Body, { position, spin }: State, velocity: Vector3, readonly site: Vector3, host: State) {
    super(world.name + ' debris', host)
    this.position.copy(position)
    this.velocity.copy(velocity)
    this.spin = spin.clone()
  }
}

export interface Shot { source: Source; target: State; time: number; firing: boolean; hold: string }
/** Heat runs from 0 to 1. Past 1 the clock counts down to the breakup, with or without a beam. */
export interface Wound { target: State; heat: number; collapse: number; readonly site: Vector3 }

/** The planet-breaking lance, aboard its own station and in a smaller edition under Asteria's bow. */
export class Nightforge {
  station?: Station
  shot?: Shot
  wound?: Wound
  wreck?: Wreck
  /** Counts for the sound and for telling one breakup from the next. */
  breakups = 0
  /** The jump in progress ends beside the station, where a stationary ship is easier to aim. */
  arriving = false
  /** Why the last press of the ship's trigger did nothing. */
  private refusal = ''
  private refused = 0

  constructor(private readonly ship: Ship) {}

  /** Anything to draw, or about to be. */
  get active() { return !!(this.station || this.shot || this.wound || this.wreck) }
  get firing() { return !!this.shot?.firing }
  get melting() { return !!this.wound && this.wound.heat >= 1 }
  get busy() { return !!this.shot || this.melting }

  /** Why nothing can be aimed at this target, whoever fires. */
  private targetBlock() {
    const { ship } = this, { target } = ship
    if (!target.exists) return 'Choose a target.'
    if (ship.paused) return 'Resume flight to fire.'
    if (this.melting) return this.wound!.target.body.name + ' is breaking up.'
    if (isHole(target.body)) return target.body.name + ' would swallow the beam.'
    if (ship.secured && (ship.ground?.host === target || ship.moored?.host === target)) return 'Leave ' + target.body.name + ' first.'
    if (ship.world.states.filter(canOrbit).length < 3 && canOrbit(target)) return 'Nothing else is left to orbit.'
    return ''
  }

  block(source: Source) {
    const { ship, station } = this, common = this.targetBlock()
    if (common) return common
    if (source === 'Asteria') {
      if (ship.mothership) return 'Return to Asteria to use its lance.'
      if (ship.weapons.drill) return 'End combat training first.'
      return ship.weapons.block || this.sight('Asteria')
    }
    if (!station || station.lost) return 'Summon Nightforge first.'
    return this.sight('Nightforge')
  }

  /** Empty when the line to the target is clear. */
  sight(source: Source, target = this.ship.target) {
    const from = source === 'Asteria' ? this.ship.position : this.station?.position
    const blocker = from && obstruction(this.ship.world, from, target)
    return blocker ? blocker.body.name + ' blocks the line of sight.' : ''
  }

  get deployBlock() {
    const { ship } = this
    if (ship.paused) return 'Resume flight to summon Nightforge.'
    if (this.busy) return 'Wait for the lance to finish.'
    if (ship.mothership) return 'Return to Asteria first.'
    if (ship.rockets) return 'Rocket only disables jumps.'
    if (ship.weapons.drill) return 'End combat training first.'
    if (!ship.canJump || ship.planning || ship.planner || ship.approaching) return 'Return to the helm to jump.'
    if (isHole(ship.target.body)) return 'Choose a target other than a black hole.'
    return ''
  }

  /** Bring the station to a clear firing position beside the target and jump in alongside. */
  summon() {
    if (this.deployBlock) return
    const { ship } = this, { target, world } = ship, r = target.body.radius
    const range = Math.max(420, r * (target.body.id === 'saturn' ? 5.4 : 4.3))
    // Three-quarter light: the terminator crosses the disc as seen from the station.
    const toward = world.get('sun').position.clone().sub(target.position)
    if (toward.lengthSq() < 1) toward.set(0, 0, 1)
    toward.setY(0).normalize()
    const post = new Vector3()
    const station = new Station(target, target)
    for (let i = 0; i < 12; i++) {
      // Alternate either side of the first choice until no moon or ring neighbour is in the way.
      const turn = .85 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * .52
      post.copy(toward).applyAxisAngle(up, turn).addScaledVector(up, .24).setLength(range)
      station.moor(world, post)
      if (!obstruction(world, station.position, target)) break
    }
    station.attitude.setFromRotationMatrix(basis.lookAt(station.position, target.position, up))
    this.station = station
    this.jump()
  }

  /** Rejoin a station that is already on post. */
  jump() {
    const { ship, station } = this
    if (!station || station.lost) return
    ship.jump(station)
    this.arriving = !!ship.jumpTime
  }

  dismiss() {
    if (this.busy && this.shot?.source !== 'Asteria') return
    this.station = undefined
  }

  fire(source: Source) {
    if (this.shot || this.block(source)) return
    const { ship } = this, { target } = ship
    if (this.wound?.target !== target) this.wound = undefined
    this.shot = { source, target, time: 0, firing: false, hold: '' }
    this.refused = 0
    if (source === 'Asteria' && !this.ahead(target)) this.turn()
  }

  /** One press lights the ship's own lance at the navigation target, the next puts it out. */
  trigger() {
    if (this.ship.paused) return
    if (this.ship.defense.aims(this.ship)) return this.ship.defense.trigger(this.ship)
    if (this.shot?.source === 'Asteria') return this.cease()
    this.refusal = this.shot ? 'Nightforge is already firing.' : this.block('Asteria')
    this.refused = this.refusal ? 3 : 0
    this.fire('Asteria')
  }

  private turn() {
    const { ship } = this
    if (ship.manualArcade) ship.faceTarget()
    else ship.command('Face target')
  }

  cease() { this.shot = undefined }

  /** Is the target inside the cone that the bow emitter can cover? */
  private ahead(target: State) {
    const { ship } = this
    return aim.copy(bow).applyQuaternion(ship.attitude).dot(offset.subVectors(target.position, ship.position)) > CONE * offset.length()
  }

  /** The beam's origin in km, and the point where it meets the surface. */
  beam(from: Vector3, to: Vector3) {
    const { shot, ship, station } = this
    if (!shot) return false
    if (shot.source === 'Asteria') from.copy(ship.position)
    else if (station) from.set(0, 0, -MUZZLE).applyQuaternion(station.attitude).add(station.position)
    to.subVectors(from, shot.target.position)
    to.setLength(shot.target.body.radius).add(shot.target.position)
    return true
  }

  private aimStation(station: Station, target: State, dt: number) {
    facing.setFromRotationMatrix(basis.lookAt(station.position, target.position, up))
    station.attitude.rotateTowards(facing, TURN * dt)
    return station.attitude.angleTo(facing) < .002
  }

  private advance(shot: Shot, dt: number) {
    const { ship, station } = this, { source, target } = shot, lance = LANCES[source]
    if (!target.exists || source === 'Nightforge' && (!station || station.lost) ||
      source === 'Asteria' && (ship.weapons.block || ship.weapons.drill || ship.mothership)) return this.cease()
    const aligned = source === 'Asteria' ? this.ahead(target) : this.aimStation(station!, target, dt)
    shot.hold = this.sight(source, target) || (aligned ? '' : 'Aligning with ' + target.body.name)
    if (shot.hold) {
      shot.firing = false
      return
    }
    shot.time = Math.min(shot.time + dt, lance.charge)
    shot.firing = shot.time >= lance.charge
    if (!shot.firing) return
    this.wound ??= { target, heat: 0, collapse: 0, site: new Vector3() }
    this.wound.site.subVectors(source === 'Asteria' ? ship.position : station!.position, target.position).normalize()
    this.wound.heat = Math.min(1, this.wound.heat + dt / lance.burn)
  }

  step(dt: number) {
    const { ship, wreck } = this
    if (this.station?.lost) this.station = undefined
    if (wreck) {
      wreck.age += dt
      if (wreck.lost) this.wreck = undefined
    }
    if (this.wound && !this.wound.target.exists) this.wound = undefined
    if (this.shot) this.advance(this.shot, dt)
    this.refused = Math.max(0, this.refused - dt)
    const { wound } = this
    if (!wound) return
    if (wound.heat >= 1) {
      // There is no way back now. Hand the worlds over to gravity before the busiest frame, not in it.
      ship.world.sandbox ??= new Sandbox(ship.world)
      wound.collapse += dt
      if (wound.collapse < MELTDOWN) return
      const { target, site } = wound
      const host = ship.world.states.find(s => s !== target && canOrbit(s)) ?? target
      const next = new Wreck(target.body, target, ship.world.motion(target.body.id), site, host)
      this.wound = this.shot = undefined
      this.breakups++
      ship.shatter(target)
      this.wreck = next
    } else if (!this.firing && (wound.heat -= dt / COOLING) <= 0) this.wound = undefined
  }

  /** One line for the windscreen and the cockpit display. */
  get status() {
    const { shot, wound } = this, { defense } = this.ship
    if (defense.status) return defense.status
    if (wound && wound.heat >= 1) return wound.target.body.name + ' · Core meltdown · ' + Math.ceil(MELTDOWN - wound.collapse) + ' s'
    if (this.refused) return 'Ship lance · ' + this.refusal
    if (!shot) return wound ? wound.target.body.name + ' · Core cooling · ' + Math.round(wound.heat * 100) + '%' : ''
    if (shot.hold) return 'Lance on hold · ' + shot.hold
    if (!shot.firing) return shot.source + ' · Lance charging'
    return shot.source + ' · Core heating · ' + Math.round((wound?.heat ?? 0) * 100) + '%'
  }

  /** What an armed lance is waiting for. It gives way to anything more pressing. */
  get readiness() {
    if (this.ship.weapons.selected !== LANCE) return ''
    return 'Ship lance · ' + (this.ship.defense.aims(this.ship) ? 'Ready · ' + this.ship.defense.body!.name : this.block('Asteria') || 'Ready · ' + this.ship.target.body.name)
  }

  page() {
    const { ship, station, shot } = this, { target } = ship, name = target.body.name
    const entries: Control[] = [], actions: Control[] = []
    if (shot) actions.push({ text: 'Cease fire', press: () => this.cease() })
    else for (const source of ['Nightforge', 'Asteria'] as const) {
      if (!this.block(source)) actions.push({ text: 'Fire ' + (source === 'Asteria' ? 'ship lance' : 'Nightforge'), dismiss: true, press: () => this.fire(source) })
    }
    if (!this.busy) {
      entries.push({ text: 'Next target', press: () => ship.select(1) }, { text: 'Previous target', press: () => ship.select(-1) })
      if (!this.deployBlock && station?.anchor !== target) entries.push({ text: station ? 'Move to ' + name : 'Summon to ' + name, dismiss: true, press: () => this.summon() })
      if (station && !this.deployBlock) entries.push({ text: 'Jump alongside', dismiss: true, press: () => this.jump() })
    }
    if (ship.available('Face target') || ship.manualArcade) entries.push({ text: 'Face target', dismiss: true, press: () => this.turn() })
    if (station && !this.busy) entries.push({ text: 'Send away', press: () => this.dismiss() })
    if (this.breakups && !this.busy && !ship.jumpTime) actions.push({ text: 'Restore worlds', dismiss: true, press: () => ship.lab.run('Reset flight') })
    const line = (source: Source) => this.targetBlock() || this.sight(source) ? 'Blocked' : 'Clear'
    return {
      title: 'Nightforge · Fiction', labels: ['Targeting', 'Lance'] as [string, string], entries, actions,
      readout: this.status || 'Target · ' + name,
      stats: [
        ['Station', station ? line('Nightforge') : 'Away'], ['Ship', line('Asteria')],
        ['Station burn', LANCES.Nightforge.burn + ' s'], ['Ship burn', LANCES.Asteria.burn + ' s'],
      ] as [string, string][],
      tip: this.targetBlock() || (shot ? 'Keep the line of sight clear. An interrupted core cools down.'
        : (station ? this.sight('Nightforge') : '') || this.sight('Asteria') ||
        'Summon the station beside your target or burn through with the ship. Worlds are lost for this flight only.'),
    }
  }

  save() { return this.station && !this.station.lost ? this.station.save() : undefined }

  load(data: ReturnType<Station['save']>) {
    const { world } = this.ship
    const vector = (a: unknown) => Array.isArray(a) && a.length === 3 && a.every(x => Number.isFinite(x) && Math.abs(x) <= 1e28)
    if (!data || !isBodyId(data.host) || data.anchor !== undefined && !isBodyId(data.anchor) || !vector(data.p) || !vector(data.v)) return false
    if (!Array.isArray(data.q) || data.q.length !== 4 || !data.q.every(Number.isFinite) || Math.abs(Math.hypot(...data.q) - 1) > 1e-5) return false
    const host = world.get(data.host), anchor = data.anchor && world.get(data.anchor)
    if (!host.exists || anchor && !anchor.exists) return false
    const station = new Station(anchor || undefined, host)
    station.position.fromArray(data.p)
    station.velocity.fromArray(data.v)
    station.attitude.fromArray(data.q)
    if (anchor) station.moor(world, zero.clone().subVectors(station.position, anchor.position))
    this.station = station
    return true
  }
}
