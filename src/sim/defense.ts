import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { body } from '../data/bodies.ts'
import { lot } from './collectors.ts'
import { utToDate } from './clock.ts'
import { Course, earthSpeed, groundAt, passing, pull } from './course.ts'
import { point } from './autopilot.ts'
import type { Ship } from './ship.ts'
import { coordinates } from './surface-nav.ts'
import { Vessel } from './vessel.ts'
import { jumpBlock } from './visitor.ts'
import { AU, SECONDS_PER_DAY as DAY, type State, type World } from './world.ts'

/** A rubble pile as wide as the one DART hit is long, twice over. */
export const ROCK = { name: 'Anvil', metres: 320, density: 2600 } as const
/** Days between the discovery and the impact, and where it would come down. */
export const WARNINGS = [
  { text: '10 years', days: 3652, region: 'Sahara', lat: 23, lon: 9 },
  { text: '2 years', days: 730, region: 'Siberia', lat: 62, lon: 98 },
  { text: '20 days', days: 20, region: 'Australian outback', lat: -25, lon: 130 },
] as const
/** Tonnes and km/s of one impactor. The debris it throws back pushes too, 3.6 times as hard as DART's push alone. */
export const SLUG = { count: 4, tonnes: 3, speed: 12, push: 3.6 } as const
/** Asteria pulls on the rock with its own 1,200 tonnes, from this far off its middle, km. */
const TUG = { tonnes: 1200, range: 0.25 }
const MATTER = 6.674e-20 // km³ per kg and s²
const EARTH = body('earth'), DEEP = EARTH.radius
const PIECES = 40
/** km within which the tools reach it, and the seconds of beam that break it. */
const REACH = 2, LANCE_REACH = 40, BURN = 14
/** Seconds from the release of an impactor to its strike. */
export const FLIGHT = 5

export const massOf = (metres: number) => Math.PI / 6 * ROCK.density * metres ** 3
/** Megatons of TNT. */
export const yieldOf = (metres: number, speed: number) => massOf(metres) * (speed * 1000) ** 2 / 2 / 4.184e15
/** Smaller than this, a stony rock bursts in the air. */
export const AIRBURST = 60

type Control = { text: string; press: () => void; on?: boolean; dismiss?: boolean }
export interface Piece { course: Course; metres: number; near: { ut: number; range: number } }
/** A piece just after the breakup, and how fast it leaves the others, km/s. */
export interface Shard { metres: number; kick: Vector3 }
/** A piece as it crosses the plane through Earth across its path, in Earth radii. It hits inside the ring of `reach`. */
export interface Plot { reach: number; marks: { x: number; y: number; kind: 'untouched' | 'course' | 'piece' | 'plan' }[] }

const up = new Vector3(0, 1, 0), a = new Vector3(), b = new Vector3(), c = new Vector3()
const basis = new Matrix4(), spin = new Quaternion()

/** The rock itself. It keeps to its course exactly, whatever the ship beside it does. */
export class Threat extends Vessel {
  constructor(host: State, public course: Course, world: World) {
    super(ROCK.name, host, 0, 0, 0.2)
    this.finish(world)
  }
  override drift() {}
  override finish(world: World) {
    this.course.at(world.ut, this.position, this.velocity)
    const sun = world.get('sun')
    this.position.add(sun.position)
    this.velocity.add(world.motion('sun', a))
  }
  override fall(world: World, out: Vector3) { return pull(world.ut, a.subVectors(this.position, world.get('sun').position), out) }
  override get standoff() { return 0.7 }
}

/** Close beside the rock, facing it. */
class Berth extends Vessel {
  constructor(private readonly rock: Threat, private readonly seat: Vector3) { super(ROCK.name, rock.host) }
  override place(ship: Ship) {
    ship.position.copy(this.rock.position).add(this.seat)
    ship.velocity.copy(this.rock.velocity)
    ship.attitude.setFromRotationMatrix(basis.lookAt(this.seat, zero, up))
  }
}

/** A seat high over the place that is about to be hit. */
export class Vantage extends Vessel {
  constructor(host: State, private readonly site: Vector3, private readonly from: Vector3) { super('Earth', host) }
  override place(ship: Ship) {
    const earth = ship.world.get('earth')
    const spot = a.copy(this.site).applyQuaternion(earth.spin), along = b.copy(this.from).projectOnPlane(spot).normalize()
    // Low and off to one side, so the rock comes down across the view and the cloud climbs past the horizon, clear of the ship's own hull.
    const aside = c.crossVectors(spot, along)
    ship.position.copy(spot).multiplyScalar(Math.cos(0.05)).addScaledVector(aside, Math.sin(0.05)).multiplyScalar(DEEP + 125)
    spot.multiplyScalar(DEEP + 70).addScaledVector(along, 95)
    ship.attitude.setFromRotationMatrix(basis.lookAt(ship.position, spot, aside.copy(ship.position).normalize()))
    ship.position.add(earth.position)
    ship.world.motion('earth', ship.velocity)
  }
}

/** Find a rock that comes down at a place some days from now, from an orbit like those of other near-Earth asteroids. */
function discover(ut: number, { days, lat, lon }: typeof WARNINGS[number]) {
  const site = coordinates(lat, lon), choices: { score: number; ut: number; p: Vector3; v: Vector3 }[] = []
  const p = new Vector3(), v = new Vector3(), north = new Vector3(), out = new Vector3(), speed = new Vector3()
  for (let hour = 0; hour < 72; hour++) {
    const at = ut + days + hour / 24
    out.copy(site).applyQuaternion(groundAt(at, spin))
    earthSpeed(at, speed)
    north.copy(up).projectOnPlane(out).normalize()
    const east = new Vector3().crossVectors(north, out)
    const sun = new Course({ ut: at, p: p.set(AU, 0, 0), v: v.set(0, 30, 0) }, at).fromEarth(at, c).sub(p).normalize()
    for (let way = 0; way < 24; way++) {
      const turn = way * Math.PI / 12
      v.copy(out).multiplyScalar(-Math.SQRT1_2).addScaledVector(north, Math.SQRT1_2 * Math.cos(turn)).addScaledVector(east, Math.SQRT1_2 * Math.sin(turn)).multiplyScalar(17.6)
      // Back out of Earth's gravity, where its orbit around the Sun shows.
      const far = passing(at, p.copy(out).multiplyScalar(DEEP), v).orbit.velocity(at - 4, a).divideScalar(DAY).add(speed)
      const axis = 1 / (2 / AU - far.lengthSq() / body('sun').gm!), h = b.crossVectors(sun, far).multiplyScalar(-AU)
      const e = Math.sqrt(Math.max(0, 1 - h.lengthSq() / body('sun').gm! / axis)), tilt = Math.acos(MathUtils.clamp(h.y / h.length(), -1, 1))
      if (axis < 1.1 * AU || axis * (1 - e) < 0.55 * AU) continue
      // With the Sun low over the place it falls, both the land and the flash show.
      const light = sun.dot(out)
      choices.push({ score: Math.abs(axis / AU - 1.5) + 2 * tilt + 1.5 * Math.abs(light - 0.1), ut: at, p: p.clone(), v: v.clone() })
    }
  }
  choices.sort((one, two) => one.score - two.score)
  for (const { ut: at, p, v } of choices.slice(0, 40)) {
    const earth = new Course({ ut: at, p: a.set(AU, 0, 0), v: b.set(0, 30, 0) }, at).fromEarth(at, c).sub(a).negate()
    const back = new Course({ ut: at, p: p.clone().add(earth), v: v.clone().add(earthSpeed(at, a)) }, ut)
    // Anything that came close before would have to be aimed far more finely.
    if (back.nodes.every(node => at - node.ut < 15 || back.fromEarth(node.ut, a).length() > 0.05 * AU)) return back
  }
  return
}

export class Defense {
  warning = 0
  body?: Threat
  /** what would happen if nobody did anything */
  untouched?: Course
  slugs = SLUG.count as number
  /** speed it up along its orbit, or hold it back */
  way: 1 | -1 = 1
  /** everything that is left of it, the largest first */
  pieces: Piece[] = []
  /** the breakup: when, and from where */
  broken?: { ut: number; p: Vector3; v: Vector3 }
  /** watch Earth as it would have been without the mission */
  replay = false
  /** an impactor on its way, and seconds since the last strikes, for the view */
  shot?: { age: number; way: 1 | -1 }
  readonly strikes: { age: number; at: Vector3 }[] = []
  /** how many times it was hit or broken, for the sound */
  blows = 0
  /** seconds since the breakup, as the pilot sees it */
  since = Infinity
  heat = 0
  burning = false
  tow?: { from: number; until: number; seconds: number; age: number; seat: Vector3 }
  /** how they flew apart, in the order of the pieces */
  shards: Shard[] = []
  private waiting: { ut: number; p: Vector3; v: Vector3; metres: number }[] = []
  private plan?: { key: string; piece: Piece }
  private note = ''

  get active() { return !!this.body }
  get due() { return this.untouched!.hit! }
  /** What flies past or hits Earth in the version that is being watched. */
  get shown(): Piece[] { return this.replay ? [{ course: this.untouched!, metres: ROCK.metres, near: { ut: this.due, range: DEEP } }] : this.pieces }
  /** Anything to hear. */
  get loud() { return this.burning || this.since < 20 || (this.strikes.at(-1)?.age ?? 99) < 8 }
  get hits() { return this.pieces.filter(piece => piece.course.hit) }
  get busy() { return !!(this.tow || this.shot || this.burning || this.waiting.length) }

  private follow(course: Course, metres: number): Piece {
    return { course, metres, near: course.closest(this.due, 18) }
  }

  start(ship: Ship) {
    const { world } = ship
    if (this.block(ship)) return
    const back = discover(world.ut, WARNINGS[this.warning]!)
    if (!back) return void (this.note = 'The survey found nothing. Scan again.')
    this.end()
    this.adopt(world, back.start)
  }

  private adopt(world: World, { ut, p, v }: { ut: number; p: Vector3; v: Vector3 }) {
    const until = ut + WARNINGS[this.warning]!.days + 25
    this.untouched = new Course({ ut, p, v }, until)
    if (!this.untouched.hit) return false
    this.pieces = [this.follow(this.untouched, ROCK.metres)]
    this.body = new Threat(world.get('sun'), this.untouched, world)
    this.turn(world)
    return true
  }

  /** Face the seat beside the rock so that the Sun lights what the pilot sees. */
  private turn(world: World) {
    const rock = this.body!, sun = a.subVectors(world.get('sun').position, rock.position).normalize(), along = b.copy(rock.velocity).projectOnPlane(sun).normalize()
    rock.attitude.setFromRotationMatrix(basis.lookAt(c.copy(sun).multiplyScalar(0.75).addScaledVector(along, -0.66), zero, up))
  }

  end() {
    // Whoever keeps station with it has to know.
    if (this.body) this.body.lost = true
    this.body = this.untouched = this.broken = this.shot = this.tow = this.plan = undefined
    this.pieces = []
    this.waiting = []
    this.shards = []
    this.strikes.length = 0
    this.slugs = SLUG.count
    this.replay = this.burning = false
    this.heat = 0
    this.since = Infinity
    this.note = ''
  }

  private block(ship: Ship) {
    if (ship.world.sandbox) return 'Use Physics → Reset flight first. The survey needs the worlds in their true places.'
    if (ship.forge.busy) return 'Wait for the lance to finish.'
    return jumpBlock(ship)
  }

  near(ship: Ship, range = REACH) { return !!this.body && !this.body.lost && !ship.jumpTime && this.body.range(ship) < range }
  private late(ut: number) { return ut > this.due - 1 }

  /** Set out again from where it is now, a little faster or slower. */
  private nudge(world: World, change: Vector3) {
    const rock = this.body!, p = new Vector3(), v = new Vector3()
    rock.course.at(world.ut, p, v)
    rock.course = new Course({ ut: world.ut, p, v: v.add(change) }, this.due + 20)
    this.pieces = [this.follow(rock.course, this.pieces[0]!.metres)]
  }

  /** km/s that one impactor adds. */
  private get kick() { return SLUG.push * SLUG.tonnes * SLUG.speed / (massOf(ROCK.metres) / 1000) }

  /** Where one more impactor would send it. */
  private planned(world: World) {
    const key = [Math.floor(world.ut * 4), this.way, this.pieces[0]!.near.range].join()
    if (this.plan?.key !== key) {
      const p = new Vector3(), v = new Vector3()
      this.body!.course.at(world.ut, p, v)
      const course = new Course({ ut: world.ut, p, v: v.setLength(v.length() + this.way * this.kick) }, this.due + 20)
      this.plan = { key, piece: this.follow(course, ROCK.metres) }
    }
    return this.plan.piece
  }

  launch(ship: Ship) {
    if (this.busy || this.broken || !this.slugs || !this.near(ship) || ship.mothership || this.late(ship.world.ut)) return
    this.slugs--
    this.shot = { age: 0, way: this.way }
  }

  /** Hang ahead of it or behind it for a time, and let gravity do the work. */
  pullFor(ship: Ship, days: number) {
    const { ut } = ship.world
    if (this.busy || this.broken || !this.near(ship) || this.late(ut) || this.block(ship)) return
    const thrust = this.way * MATTER * TUG.tonnes * 1000 / TUG.range ** 2, until = Math.min(ut + days, this.due - 1), rock = this.body!
    const p = new Vector3(), v = new Vector3()
    rock.course.at(ut, p, v)
    rock.course = new Course({ ut, p, v }, this.due + 20, thrust, until)
    this.settle()
    this.tow = { from: ut, until, seconds: 4 + days / 20, age: 0, seat: v.setLength(this.way * TUG.range).clone() }
    ship.jump(new Berth(rock, this.tow.seat))
  }

  /** Months pass in seconds while the ship hangs beside the rock. It keeps its place among the stars, for the sake of stomachs. */
  haul(ship: Ship, dt: number) {
    const tow = this.tow!, rock = this.body!, { world } = ship
    if (rock.range(ship) > 1) {
      // The pilot has jumped away in the middle of it.
      this.tow = undefined
      return this.nudge(world, a.setScalar(0))
    }
    tow.age += dt
    const stopped = ship.thrust.lengthSq() > 0 || ship.brake || ship.boost, share = MathUtils.smoothstep(tow.age, 1, 1 + tow.seconds)
    ship.leap(MathUtils.lerp(tow.from, tow.until, share))
    ship.position.copy(rock.position).add(tow.seat)
    ship.velocity.copy(rock.velocity)
    if (!stopped && share < 1) return
    this.tow = undefined
    this.nudge(world, a.setScalar(0))
    ship.standBy(rock)
  }

  /** The dust of earlier strikes is long gone once years have passed. */
  private settle() {
    for (const strike of this.strikes) strike.age = 1000
    this.since = Infinity
  }

  /** The lance, aimed at the rock in front of the ship instead of at a world. */
  aims(ship: Ship) { return this.near(ship, LANCE_REACH) && !this.broken && !ship.mothership && !this.late(ship.world.ut) && !this.tow }
  ahead(ship: Ship) { return a.set(0, 0, -1).applyQuaternion(ship.attitude).dot(b.subVectors(this.body!.position, ship.position).normalize()) > 0.91 }
  trigger(ship: Ship) {
    if (this.shot || ship.paused) return
    this.burning = !this.burning && this.aims(ship)
    if (this.burning && ship.manualArcade && !this.ahead(ship)) ship.faceTarget()
  }

  private shatter(world: World, from: { ut: number; p: Vector3; v: Vector3 }) {
    this.broken = from
    this.burning = false
    this.heat = 0
    // Many small ones and a few large ones. The fine rest burns up harmlessly.
    const weights = Array.from({ length: PIECES }, (_, i) => (i + 1.6) ** -1.35), total = weights.reduce((sum, w) => sum + w) / 0.8
    const recoil = new Vector3(), list = weights.map((w, i) => {
      const metres = ROCK.metres * Math.cbrt(w / total), z = 1 - 2 * lot(i, 1), turn = 2 * Math.PI * lot(i, 2), side = Math.sqrt(1 - z * z)
      // The light ones fly off faster, by metres per second.
      const kick = new Vector3(side * Math.cos(turn), z, side * Math.sin(turn)).multiplyScalar(0.0007 * (0.6 + 0.8 * lot(i, 3)) * (weights[0]! / w) ** 0.3)
      if (i) recoil.addScaledVector(kick, w / weights[0]!)
      return { ut: from.ut, p: from.p.clone(), v: from.v.clone().add(kick), metres, kick }
    })
    list[0]!.v.copy(from.v).sub(recoil)
    list[0]!.kick.copy(recoil).negate()
    this.shards = list.map(({ metres, kick }) => ({ metres, kick }))
    const first = list.shift()!
    this.body!.course = new Course(first, this.due + 20)
    this.body!.finish(world)
    this.pieces = [this.follow(this.body!.course, first.metres)]
    this.waiting = list
  }

  step(ship: Ship, dt: number) {
    const rock = this.body, { world } = ship
    if (!rock) return
    if (world.sandbox || !world.get('earth').exists) {
      this.end()
      ship.lab.say(ROCK.name + ' lost · Worlds have left their places')
      return
    }
    // One path at a time, so that no frame has to wait for forty of them.
    for (const next of this.waiting.splice(0, 1)) this.pieces.push(this.follow(new Course(next, this.due + 20), next.metres))
    for (const strike of this.strikes) strike.age += dt
    this.since += dt
    const { shot } = this
    if (shot && (shot.age += dt) >= FLIGHT) {
      this.shot = undefined
      rock.course.at(world.ut, a, b)
      const push = b.setLength(shot.way * this.kick).clone()
      this.nudge(world, push)
      this.blows++
      this.strikes.push({ age: 0, at: push.normalize().negate() })
    }
    if (this.burning && !this.aims(ship)) this.burning = false
    if (this.burning && this.ahead(ship)) this.heat += dt / BURN
    else {
      this.heat = Math.max(0, this.heat - dt / 30)
      if (this.burning && !ship.manualArcade) point(ship, a.subVectors(rock.position, ship.position).normalize(), dt)
    }
    if (this.heat >= 1) {
      const p = new Vector3(), v = new Vector3()
      rock.course.at(world.ut, p, v)
      this.since = 0
      this.blows++
      this.shatter(world, { ut: world.ut, p, v })
    }
  }

  /** One line for the windscreen. */
  get status() {
    if (this.tow) return ROCK.name + ' · Gravity tug · ' + Math.round(100 * Math.min(1, Math.max(0, this.tow.age - 1) / this.tow.seconds)) + '%'
    if (this.shot) return ROCK.name + ' · Impactor in ' + Math.ceil(FLIGHT - this.shot.age) + ' s'
    if (this.burning || this.heat) return ROCK.name + ' · ' + (this.burning ? 'Lance burning' : 'Cooling') + ' · ' + Math.round(100 * this.heat) + '%'
    return ''
  }

  /** The piece to watch: the largest that hits, or else the rock itself. */
  private main(pieces: Piece[]) { return pieces.reduce((most, next) => next.course.hit && (!most.course.hit || next.metres > most.metres) ? next : most) }

  /** Skip the years in between, to a place with a view of what happens. */
  watch(ship: Ship, replay = false) {
    if (this.busy || this.block(ship)) return
    this.replay = replay
    this.settle()
    const { world } = ship, earth = world.get('earth'), { shown } = this, rock = this.body!
    rock.course = shown[0]!.course
    const main = this.main(shown), largest = main.course.hit ? main : undefined
    ship.paused = false
    if (largest) {
      const at = largest.course.hit! - 75 / DAY, p = largest.course.fromEarth(largest.course.hit!, new Vector3(), a), from = a.clone()
      const site = p.applyQuaternion(groundAt(largest.course.hit!, spin).invert()).normalize()
      ship.rate = 1
      ship.target = earth
      ship.jump(new Vantage(earth, site, from), at)
    } else {
      const { ut } = shown[0]!.near, out = rock.course.fromEarth(ut, new Vector3()).normalize()
      // With Earth behind the rock when it is closest.
      rock.attitude.setFromRotationMatrix(basis.lookAt(out, zero, up))
      ship.rate = 10
      ship.jump(rock, ut - 12 / 1440)
    }
  }

  visit(ship: Ship) {
    if (this.block(ship) || !this.body) return
    this.turn(ship.world)
    ship.jump(this.body)
  }

  private cross({ course, near }: Piece, axes: [Vector3, Vector3, Vector3] | undefined, first = false) {
    // From where it is closest, undo how Earth has bent its path. By then the Sun has done all it will.
    const { ut } = near, p = course.fromEarth(ut, new Vector3(), a), { orbit, far } = passing(ut, p, a)
    const straight = orbit.velocity(ut - 40, new Vector3()).normalize(), h = b.crossVectors(p, a), at = h.cross(straight).negate().divideScalar(far)
    if (first) {
      const x = earthSpeed(near.ut, new Vector3()).projectOnPlane(straight).normalize()
      axes = [x, new Vector3().crossVectors(straight, x), straight]
    }
    return { x: at.dot(axes![0]) / DEEP, y: at.dot(axes![1]) / DEEP, far, axes: axes! }
  }

  private drawn?: { key: string; plot: Plot }
  plot(world: World): Plot {
    const plan = this.busy || this.broken || this.late(world.ut) || !this.slugs ? undefined : this.planned(world)
    const key = [this.pieces.length, this.pieces[0]!.near.range, plan && this.plan!.key, this.due].join()
    if (this.drawn?.key === key) return this.drawn.plot
    const origin = this.cross({ course: this.untouched!, metres: 0, near: { ut: this.due, range: DEEP } }, undefined, true)
    const mark = (piece: Piece, kind: Plot['marks'][number]['kind']) => { const { x, y } = this.cross(piece, origin.axes); return { x, y, kind } }
    const marks: Plot['marks'] = this.pieces.slice(1).map(piece => mark(piece, 'piece'))
    if (plan) marks.push(mark(plan, 'plan'))
    marks.push({ x: origin.x, y: origin.y, kind: 'untouched' }, mark(this.pieces[0]!, 'course'))
    const plot = { reach: Math.sqrt(1 + 2 * EARTH.gm! / DEEP / origin.far ** 2), marks }
    this.drawn = { key, plot }
    return plot
  }

  /** What one version of events does to Earth. */
  outcome(pieces: Piece[]) {
    const hits = pieces.filter(({ course }) => course.hit), speed = (course: Course) => { course.fromEarth(course.hit!, a, b); return b.length() }
    const energy = hits.reduce((sum, { metres, course }) => sum + yieldOf(metres, speed(course)), 0), largest = hits.reduce((most, { metres }) => Math.max(most, metres), 0)
    const near = Math.min(...pieces.map(({ near }) => near.range)) - DEEP
    return { hits: hits.length, energy, largest, near, crater: largest >= AIRBURST ? craterOf(largest, 17.6) : 0, blast: hits.length ? blastOf(yieldOf(largest, 17.6)) : 0 }
  }

  page(ship: Ship) {
    const entries: Control[] = [], actions: Control[] = [], { world } = ship, block = this.block(ship), rock = this.body
    const km = (x: number) => Math.round(x).toLocaleString('en-US') + ' km', size = (x: number) => x >= 100 ? Math.round(x / 10) * 10 : Math.round(x)
    const date = (ut: number) => utToDate(ut).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    if (!rock) {
      WARNINGS.forEach(({ text }, i) => entries.push({ text, on: this.warning === i, press: () => { this.warning = i } }))
      if (!block) actions.push({ text: 'Scan for asteroids', press: () => this.start(ship) })
      return { readout: 'Warning time · ' + WARNINGS[this.warning]!.text, entries, actions, plot: undefined, stats: undefined,
        tip: block || this.note || 'An asteroid is on course for Earth. Choose how early it is found, then decide how to stop it. Its path and every piece of it are computed from there.' }
    }
    const { region } = WARNINGS[this.warning]!, left = this.main(this.shown).near.ut - world.ut, over = world.ut > this.main(this.shown).near.ut + 1 / 1440
    const before = this.outcome([{ course: this.untouched!, metres: ROCK.metres, near: { ut: this.due, range: DEEP } }]), now = this.outcome(this.pieces)
    const near = this.near(ship), { busy } = this, late = this.late(world.ut)
    const say = ({ hits, energy, near }: typeof now) => hits ? (hits > 1 ? hits + ' hits · ' : 'Impact · ') + size(energy).toLocaleString('en-US') + ' Mt' : 'Misses by ' + km(near)
    if (this.burning) entries.push({ text: 'Cease fire', press: () => this.trigger(ship) })
    if (near && !busy && !this.broken && !late && !ship.mothership) {
      if (this.slugs) entries.push({ text: 'Send impactor · ' + this.slugs + ' left', dismiss: true, press: () => this.launch(ship) })
      if (!block) for (const days of left > 220 ? [30, 180] : left > 3 ? [Math.min(30, Math.floor(left - 2))] : []) entries.push({ text: 'Tug for ' + days + ' days', dismiss: true, press: () => this.pullFor(ship, days) })
      if (this.aims(ship)) entries.push({ text: 'Fire lance', dismiss: true, press: () => this.trigger(ship) })
      entries.push({ text: this.way > 0 ? 'Push · Ahead' : 'Push · Back', press: () => { this.way = this.way > 0 ? -1 : 1 } })
    }
    if (!busy && !block) {
      if (!near && !late) entries.push({ text: 'Jump to ' + ROCK.name, dismiss: true, press: () => this.visit(ship) })
      actions.push({ text: over ? 'Watch again' : 'Skip to the encounter', dismiss: true, press: () => this.watch(ship) })
      if (over || late) actions.push({ text: 'Watch it untouched', dismiss: true, press: () => this.watch(ship, true) })
    }
    if (!busy) actions.push({ text: over ? 'New warning' : 'Give up', press: () => this.end() })
    // What happens in the version of events that is on show.
    const seen = this.replay ? before : now
    const harm = seen.hits ? seen.crater ? (this.broken && !this.replay ? 'The largest piece' : ROCK.name) + ' left a crater ' + seen.crater.toFixed(1) + ' km wide and flattened houses within ' + km(seen.blast) + '.'
      : 'Every piece burst in the air. The largest broke houses within ' + km(seen.blast) + '.' : ''
    const tip = busy ? this.status || 'Following the pieces…'
      : this.replay ? over ? harm + ' That is what you ' + (now.hits ? 'tried to prevent.' : 'prevented.') : 'This is how it would have gone without you.'
      : over ? harm ? harm + (this.broken ? ' Breaking it up late spreads the damage.' : ' Push earlier or harder next time.') : 'Earth is safe. ' + (this.broken ? 'Its pieces will cross Earth’s orbit for a long time.' : 'Nobody will ever notice how close it was.')
      : late ? now.hits ? 'Too late to change its path.' : 'It will pass by. Enjoy the view.'
      : this.broken ? 'It is in pieces. Skip to the encounter to see how many still hit.'
      : block ? block
      : near ? this.slugs ? 'The hollow mark shows where one impactor would send it. Early on, millimetres per second are enough.' : 'No impactors left. Tug it or break it up.'
      : 'It hits if its mark lies inside the ring. Jump there to change its path.'
    return {
      entries, actions, tip,
      readout: ROCK.name + ' · ' + ROCK.metres + ' m · ' + (left > 1 ? date(this.due) + ' · ' + region : say(seen)),
      stats: [['Untouched', say(before)], ['Now', this.waiting.length ? 'Computing…' : say(now)],
        ['Time left', left > 400 ? (left / 365.25).toFixed(1) + ' years' : left > 2 ? Math.round(left) + ' days' : left > 0.1 ? Math.round(left * 24) + ' hours' : left > 0 ? Math.ceil(left * 1440) + ' minutes' : 'None'],
        near && !busy && !this.broken && !late && this.slugs ? ['One impactor', 'moves it ' + km(this.moved(world))] : ['Largest piece', size(this.pieces[0]!.metres) + ' m']] as [string, string][],
      plot: this.plot(world),
    }
  }

  /** How far an impactor shifts where it crosses. */
  private moved(world: World) {
    const { marks } = this.plot(world), plan = marks.find(({ kind }) => kind === 'plan'), now = marks.at(-1)!
    return plan ? Math.hypot(plan.x - now.x, plan.y - now.y) * DEEP : 0
  }

  save() {
    if (!this.body) return
    const state = ({ ut, p, v }: { ut: number; p: Vector3; v: Vector3 }) => ({ ut, p: p.toArray(), v: v.toArray() })
    return { warning: this.warning, way: this.way, slugs: this.slugs, replay: this.replay, from: state(this.untouched!.start), now: this.broken ? undefined : state(this.pieces[0]!.course.start), broken: this.broken && state(this.broken), q: this.body.attitude.toArray() }
  }

  restore(ship: Ship, data: NonNullable<ReturnType<Defense['save']>>) {
    const { warning, way, slugs, replay, from, now, broken, q } = data
    const sound = (s: typeof from | undefined) => !!s && [s.ut, ...s.p, ...s.v].every(x => Number.isFinite(x) && Math.abs(x) < 1e10) && s.p.length === 3 && s.v.length === 3 && Math.hypot(...s.p) > 1e7
    if (!WARNINGS[warning] || way !== 1 && way !== -1 || !Number.isInteger(slugs) || slugs < 0 || slugs > SLUG.count || typeof replay !== 'boolean' || ship.world.sandbox || !sound(from) ||
      !sound(broken ?? now) || !Array.isArray(q) || q.length !== 4 || !(Math.abs(Math.hypot(...q) - 1) < 1e-5)) return false
    const state = (s: typeof from) => ({ ut: s.ut, p: new Vector3().fromArray(s.p), v: new Vector3().fromArray(s.v) })
    this.warning = warning
    if (!this.adopt(ship.world, state(from))) { this.end(); return false }
    Object.assign(this, { way, slugs, replay })
    const rock = this.body!
    if (broken) this.shatter(ship.world, state(broken))
    else {
      rock.course = new Course(state(now!), this.due + 20)
      this.pieces = [this.follow(rock.course, ROCK.metres)]
    }
    if (replay) rock.course = this.untouched!
    rock.attitude.fromArray(q)
    rock.finish(ship.world)
    return true
  }
}
const zero = new Vector3()

/** Kilometres across, after Collins, Melosh and Marcus (2005), for a fall at 45° into rock. */
export function craterOf(metres: number, speed: number) {
  const dug = 1.161 * (ROCK.density / 2500) ** (1 / 3) * metres ** 0.78 * (speed * 1000) ** 0.44 * 9.81 ** -0.22 * Math.SQRT1_2 ** (1 / 3)
  return (dug * 1.25 < 3200 ? dug * 1.25 : 1.17 * dug ** 1.13 / 3200 ** 0.13) / 1000
}

/** Kilometres from the middle within which the blast of so many megatons knocks houses down, 20 kPa, from the same paper. */
export function blastOf(megatons: number) {
  let near = 1, far = 20_000
  for (let i = 0; i < 40; i++) {
    const r = Math.sqrt(near * far)
    if (75_000 * 290 / (4 * r) * (1 + 3 * (290 / r) ** 1.3) > 20_000) near = r
    else far = r
  }
  return near * Math.cbrt(megatons * 1000) / 1000
}
