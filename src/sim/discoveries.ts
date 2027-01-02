import { Vector3 } from 'three'
import type { Body } from '../data/bodies.ts'
import { chance, type Creation, isMade, KIND_NAMES, madeOf, type Wonder, type WorldKind, WONDERS } from './creation.ts'
import { BEYOND, CHARTS, chartsSay, type Ending, ENDINGS, SITES } from './beyond.ts'
import { faceIt, placeOf, type System, systemHere } from './neighbours.ts'
import { axes, keepOut } from './ruins.ts'
import type { Ship } from './ship.ts'
import type { StarCatalogue } from './star-map.ts'
import { arc, coordinates, echoes } from './surface-nav.ts'
import type { State, World } from './world.ts'

/** What is known about one world of another star. */
export interface WorldNote { kind: WorldKind; seed: number; name?: string; wonder?: Wonder; landed?: true; read?: true }
/** The story of the stones: whether the gate was found, which sites were read and what the pilot decided. */
export interface Story { gate?: boolean; sites: number[]; end?: Ending }
interface Log { version: 1; stars: Record<string, Record<number, WorldNote>>; leads: string[]; story?: Story }

/** The pilot's own record of the stars, kept beside all flights. */
export class Discoveries {
  readonly stars = new Map<string, Map<number, WorldNote>>()
  readonly leads: string[] = []
  readonly story: Story = { sites: [] }
  /** the map, once it is loaded, to find leads on */
  catalogue?: StarCatalogue
  /** Asks for the map, as soon as a ship is among the stars. */
  onNeed: () => void = () => {}
  /** counts up with every change, for whoever keeps or shows it */
  revision = 0
  onChange: () => void = () => {}

  private changed() { this.revision++; this.onChange() }
  touch() { this.changed() }
  note(system: string, index: number) { return this.stars.get(system)?.get(index) }
  /** How many worlds of a system are known, to telescopes or to the pilot. */
  known({ id, planets }: System) { return planets.filter(({ found }, i) => found || this.note(id, i)).length }

  visit(system: string) {
    const at = this.leads.indexOf(system)
    if (this.stars.has(system) && at < 0) return
    if (at >= 0) this.leads.splice(at, 1)
    if (!this.stars.has(system)) this.stars.set(system, new Map())
    this.changed()
  }

  /** Returns whether it is news. */
  scan(system: string, index: number, { seed, kind, wonder }: Creation) {
    this.visit(system)
    const worlds = this.stars.get(system)!
    const note = worlds.get(index)
    if (note && note.wonder === wonder) return false
    worlds.set(index, { ...note, kind, seed, wonder })
    this.changed()
    return true
  }

  mark(system: string, index: number, what: 'landed' | 'read') {
    const note = this.note(system, index)
    if (!note || note[what]) return false
    note[what] = true
    this.changed()
    return true
  }

  rename(system: string, index: number, name: string) {
    const note = this.note(system, index)
    if (!note) return
    note.name = name.trim().slice(0, 24) || undefined
    this.changed()
  }

  /** Does an echo from the ground of this world show on the instruments? */
  hears({ seed, wonder }: Creation) {
    if (wonder !== 'marker' && wonder !== 'ruins') return false
    for (const worlds of this.stars.values()) for (const note of worlds.values()) if (note.seed === seed) return true
    return false
  }

  /** Is there something on the ground that the scan has found and the pilot has not read yet? */
  calls(world: Creation) {
    if (!this.hears(world)) return false
    if (world.wonder === 'ruins') return !this.story.sites.includes(BEYOND.planets.findIndex((p) => p.world!.seed === world.seed))
    return ![...this.stars.values()].some((worlds) => [...worlds.values()].some(({ seed, read }) => read && seed === world.seed))
  }

  get totals() {
    const kinds = new Set<WorldKind>(), wonders = new Set<Wonder>()
    let worlds = 0, landed = 0, read = 0
    for (const list of this.stars.values()) for (const note of list.values()) {
      worlds++
      kinds.add(note.kind)
      if (note.wonder) wonders.add(note.wonder)
      landed += +!!note.landed
      read += +!!note.read
    }
    return { stars: this.stars.size, worlds, landed, read, kinds, wonders }
  }

  /** The nearest star not yet visited that has something rare, or this in particular. */
  lead(from: string, want?: Wonder): string | undefined {
    const stars = this.catalogue, here = stars?.index(from)
    if (!stars || here === undefined) return
    const spot = stars.at(here, new Vector3()), at = new Vector3()
    for (const reach of [25, 60, 150, 600, Infinity]) {
      const near: { i: number; d: number }[] = []
      for (let i = 0; i < stars.count; i++) {
        if (i === here || stars.hosts[i]) continue
        const d = stars.at(i, at).distanceTo(spot)
        if (d < reach) near.push({ i, d })
      }
      for (const { i } of near.sort((a, b) => a.d - b.d)) {
        const id = stars.id(i)
        if (this.stars.has(id) || this.leads.includes(id)) continue
        if (!stars.system(i).planets.some(({ world }) => world?.wonder && (!want || world.wonder === want))) continue
        this.leads.push(id)
        // Old leads make room for new ones.
        if (this.leads.length > 12 && this.story.end !== 'chart') this.leads.shift()
        this.changed()
        return id
      }
    }
  }

  /** Put a star at the end of the leads, if it is not there yet. */
  point(id: string) {
    if (this.leads.includes(id) || this.stars.has(id)) return
    this.leads.push(id)
    this.changed()
  }

  /** Every star with something rare within sixty light years of the Sun. */
  revealAll() {
    const stars = this.catalogue
    for (let i = 0; stars && i < stars.count && stars.away(i) < 60; i++) if (!stars.hosts[i] && !this.stars.has(stars.id(i)) && !this.leads.includes(stars.id(i)) && stars.system(i).planets.some(({ world }) => world?.wonder)) this.leads.push(stars.id(i))
    this.changed()
  }

  save(): Log {
    return { version: 1, story: { ...this.story }, stars: Object.fromEntries([...this.stars].map(([id, worlds]) => [id, Object.fromEntries(worlds)])), leads: this.leads.slice() }
  }

  /** Take over what was kept, as far as it makes sense. What only this log knows stays. */
  load(raw: unknown) {
    const log = raw as Log | null
    if (!log || log.version !== 1 || typeof log.stars !== 'object') return
    for (const [id, list] of Object.entries(log.stars)) {
      if (id.length > 24 || typeof list !== 'object') continue
      const worlds = this.stars.get(id) ?? new Map<number, WorldNote>()
      for (const [i, n] of Object.entries(list)) {
        if (!(+i >= 0 && +i < 24) || !isMade(n.kind) || !Number.isFinite(n.seed)) continue
        worlds.set(+i, { kind: n.kind, seed: n.seed, name: typeof n.name === 'string' ? n.name.slice(0, 24) : undefined, wonder: n.wonder && n.wonder in WONDERS ? n.wonder : undefined, landed: n.landed === true || undefined, read: n.read === true || undefined })
      }
      this.stars.set(id, worlds)
    }
    if (Array.isArray(log.leads)) this.leads.splice(0, Infinity, ...log.leads.filter((id) => typeof id === 'string' && id.length < 24 && !this.stars.has(id)).slice(0, 600))
    const { story } = log
    if (story && typeof story === 'object') {
      this.story.gate = story.gate === true
      this.story.sites = Array.isArray(story.sites) ? story.sites.filter((n) => n in SITES) : []
      this.story.end = story.end && story.end in ENDINGS ? story.end : undefined
    }
    // A log from before there was a story may have all the charts already.
    if (this.totals.read >= CHARTS) this.story.gate = true
    this.revision++
  }
}
export const discoveries = new Discoveries()

/** What the map says about the worlds of a star. */
export function worldCount(system: System) {
  const all = system.planets.length, known = discoveries.known(system)
  return !all ? 'None' : !known ? all + ' unexplored' : known < all ? known + ' of ' + all + ' known' : all + ' known'
}

/** Names that the pilot gave, on the bodies themselves, so that every instrument shows them. A flight saved long ago may have others. */
function callThem(world: World, system: System) {
  for (const { exists, body } of world.states) {
    const i = exists ? placeOf(world, body) : -1, planet = system.planets[i]
    if (!planet) continue
    body.name = discoveries.note(system.id, i)?.name ?? planet.name
    const { wonder } = faceIt(system, planet)
    if (body.world!.wonder !== wonder) body.world = { ...body.world!, wonder }
  }
}
export function rename(world: World, body: Body, name: string) {
  const system = systemHere(world), i = placeOf(world, body)
  if (!system || i < 0) return
  discoveries.rename(system.id, i, name)
  body.name = discoveries.note(system.id, i)?.name ?? system.planets[i]!.name
}

// The instruments keep the echo of a marker for the map on foot. The landing survey keeps the ship clear of it.
echoes.of = ({ world, radius }, landing) => {
  if (!world || !discoveries.hears(world)) return
  const p = markerSpot(world).clone(), ruins = world.wonder === 'ruins'
  if (landing) {
    axes(p, EAST, NORTH)
    p.addScaledVector(EAST, -(ruins ? 0.27 : 0.085) / radius).addScaledVector(NORTH, (ruins ? 0.13 : 0.03) / radius).normalize()
  }
  return [[ruins ? 'Ruins' : 'Echo', Math.asin(p.y) * 180 / Math.PI, Math.atan2(-p.z, p.x) * 180 / Math.PI]]
}
echoes.taken = ({ world, radius }, at) => !!world && discoveries.hears(world) && arc(markerSpot(world), at, radius) < (world.wonder === 'ruins' ? 0.255 : 0.05)
echoes.calls = ({ world }) => !!world && discoveries.calls(world)
const EAST = new Vector3(), NORTH = new Vector3()

const spots = new WeakMap<Creation, Vector3>()
/** Where the marker stands, or the ruins: on dry and fairly level ground, not too far from the equator. */
export function markerSpot(world: Creation): Vector3 {
  let spot = spots.get(world)
  if (!spot) {
    // The domes stand where the desert was, also when it is green again.
    const random = chance(world.seed ^ 0x6a09e667), made = madeOf(world.wonder === 'ruins' && world.kind === 'living' ? { ...world, kind: 'desert' } : world), p = new Vector3(), q = new Vector3()
    let least = Infinity
    // Where it is day when a ship arrives
    const noon = world.noon === undefined ? undefined : world.noon * 180 / Math.PI
    for (let i = 0; i < 300; i++) {
      p.copy(coordinates((random() - 0.5) * 60, noon === undefined ? random() * 360 - 180 : noon + (random() - 0.5) * 110))
      const h = made.height(p.x, p.y, p.z)
      if (made.sea && h < 0.01) continue
      let steep = 0
      for (const [a, b] of [[0.004, 0], [0, 0.004], [-0.004, 0], [0, -0.004]] as const) {
        q.set(p.x + a, p.y + b, p.z).normalize()
        steep = Math.max(steep, Math.abs(made.height(q.x, q.y, q.z) - h))
      }
      if (steep < least) { least = steep; spot = p.clone() }
      if (steep < 0.006) break
    }
    spots.set(world, spot ??= coordinates(10, 20))
  }
  return spot
}

/** Something solid has put the pilot here, or what they drive. */
function bump({ walker, driving }: Ship, to: Vector3) {
  driving?.shove(to)
  walker!.up.copy(to)
}

/** The compass has led the pilot to the stone, and that was all it had to do. */
function found({ surfaceLog: log }: Ship) { if (log?.target?.kind === 'landmark') log.target = undefined }

/** Scans what the ship arrives at, and notices what the pilot finds. */
export class Charting {
  status = ''
  private left = 0
  /** the world whose scan was started. One that the pilot calls off is left alone until the next jump. */
  asked?: State
  private here?: System
  private heard?: number
  /** a lead was earned before the map was there to find it on */
  private owed = false

  say(text: string, seconds = 7) { this.status = text; this.left = seconds }

  step(ship: Ship, dt: number) {
    if (this.left > 0 && (this.left -= dt) <= 0) this.status = ''
    const system = systemHere(ship.world)
    if (!system) return
    if (this.here !== system) {
      this.here = system
      if (!discoveries.catalogue) discoveries.onNeed()
      discoveries.visit(system.id)
      callThem(ship.world, system)
    }
    if (this.owed && discoveries.catalogue) {
      this.owed = false
      const next = discoveries.lead(system.id)
      if (next) this.say('New lead: ' + discoveries.catalogue.name(discoveries.catalogue.index(next)!))
    }
    const { ground, walker } = ship, on = ground?.host
    if (on && (ship.landed || walker)) {
      const i = placeOf(ship.world, on.body), { world } = on.body
      // Nobody lands without having a look.
      if (world && i >= 0) {
        if (!discoveries.note(system.id, i)) this.scanned(ship, on)
        discoveries.mark(system.id, i, 'landed')
        if (walker && world.wonder === 'marker') this.read(ship, system, i, world)
        if (walker && world.wonder === 'ruins') this.visit(ship, i, world)
      }
      return
    }
    const { target, survey } = ship, i = placeOf(ship.world, target.body)
    if (i < 0 || ship.jumpTime || survey.active || this.asked === target || discoveries.note(system.id, i) || survey.signal(ship)) return
    this.asked = target
    survey.start()
  }

  /** Right in front of it, the marker gives away where another one stands. */
  private read(ship: Ship, system: System, i: number, world: Creation) {
    const walker = ship.walker!, { driving } = ship, spot = markerSpot(world), { radius } = ship.ground!.host.body, away = arc(walker.up, spot, radius), width = driving ? 0.009 : 0.0075
    // It is solid.
    if (away < width) bump(ship, walker.up.clone().sub(spot).setLength(width * 1.01 / radius).add(spot).normalize())
    if (away > 0.016 || discoveries.story.end === 'rest' || !discoveries.catalogue || !discoveries.mark(system.id, i, 'read')) return
    found(ship)
    const stars = discoveries.catalogue, more = chartsSay(stars), next = discoveries.totals.read < CHARTS ? discoveries.lead(system.id, 'marker') : undefined
    walker.say(['Lines light up on the stone: a chart of the stars nearby.', next ? 'One of them shines: ' + stars.name(stars.index(next)!) + '.' : '', more].filter(Boolean).join(' '), 16)
  }

  /** The stone in the middle of the ruins tells what happened here. */
  private visit(ship: Ship, i: number, world: Creation) {
    const walker = ship.walker!, { driving } = ship, site = SITES[i], { story } = discoveries, { radius } = ship.ground!.host.body, spot = markerSpot(world), up = (driving ?? walker).up.clone()
    if (keepOut(world, spot, up, radius, driving ? 1.6 : 0.5)) bump(ship, up)
    const away = arc(walker.up, spot, radius)
    if (away > 0.02) this.heard = undefined
    if (!site || away > 0.011) return
    const fresh = !story.sites.includes(i)
    if (!fresh && this.heard === i) return
    this.heard = i
    if (fresh) { story.sites.push(i); discoveries.touch(); found(ship) }
    walker.say(site.text, 20)
  }

  /** The survey has finished with a world. */
  scanned(ship: Ship, { body }: State) {
    const system = systemHere(ship.world), i = placeOf(ship.world, body)
    if (!system || i < 0 || !body.world || !discoveries.scan(system.id, i, body.world)) return
    const { kind, wonder } = body.world, { worlds } = discoveries.totals
    let text = body.name + ' · ' + KIND_NAMES[kind]
    if (wonder) text += ' · ' + WONDERS[wonder].title
    // Every third world points to the next wonder.
    if (worlds % 3 === 0) {
      const next = discoveries.lead(system.id), stars = discoveries.catalogue
      this.owed = !stars
      if (next && stars) text += ' · New lead: ' + stars.name(stars.index(next)!)
    }
    this.say(text, wonder ? 10 : 7)
  }
}

/** The note about a planet, if it was scanned. */
export function noteHere(world: World, body: Body) {
  const system = systemHere(world), i = placeOf(world, body)
  return system && i >= 0 ? discoveries.note(system.id, i) : undefined
}
