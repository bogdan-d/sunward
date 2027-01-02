import { Vector3 } from 'three'
import type { Body } from '../data/bodies.ts'
import { chance, type Creation, isMade, KIND_NAMES, madeOf, type Wonder, type WorldKind, WONDERS } from './creation.ts'
import { faceIt, placeOf, type System, systemHere } from './neighbours.ts'
import type { Ship } from './ship.ts'
import type { StarCatalogue } from './star-map.ts'
import { arc, coordinates, echoes } from './surface-nav.ts'
import type { State, World } from './world.ts'

/** What is known about one world of another star. */
export interface WorldNote { kind: WorldKind; seed: number; name?: string; wonder?: Wonder; landed?: true; read?: true }
interface Log { version: 1; stars: Record<string, Record<number, WorldNote>>; leads: string[] }

/** The pilot's own record of the stars, kept beside all flights. */
export class Discoveries {
  readonly stars = new Map<string, Map<number, WorldNote>>()
  readonly leads: string[] = []
  /** the map, once it is loaded, to find leads on */
  catalogue?: StarCatalogue
  /** Asks for the map, as soon as a ship is among the stars. */
  onNeed: () => void = () => {}
  /** counts up with every change, for whoever keeps or shows it */
  revision = 0
  onChange: () => void = () => {}

  private changed() { this.revision++; this.onChange() }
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
    if (wonder !== 'marker') return false
    for (const worlds of this.stars.values()) for (const note of worlds.values()) if (note.seed === seed) return true
    return false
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
        if (this.leads.length > 12) this.leads.shift()
        this.changed()
        return id
      }
    }
  }

  save(): Log {
    return { version: 1, stars: Object.fromEntries([...this.stars].map(([id, worlds]) => [id, Object.fromEntries(worlds)])), leads: this.leads.slice() }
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
    if (Array.isArray(log.leads)) this.leads.splice(0, Infinity, ...log.leads.filter((id) => typeof id === 'string' && id.length < 24 && !this.stars.has(id)).slice(0, 12))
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
  const { x, y, z } = landing ? markerSpot(world).clone().addScaledVector(new Vector3(0, 1, 0), 0.09 / radius).normalize() : markerSpot(world)
  return [['Echo', Math.asin(y) * 180 / Math.PI, Math.atan2(-z, x) * 180 / Math.PI]]
}
echoes.taken = ({ world, radius }, at) => !!world && discoveries.hears(world) && arc(markerSpot(world), at, radius) < 0.05

const spots = new WeakMap<Creation, Vector3>()
/** Where the marker stands: on dry and fairly level ground, not too far from the equator. */
export function markerSpot(world: Creation): Vector3 {
  let spot = spots.get(world)
  if (!spot) {
    const random = chance(world.seed ^ 0x6a09e667), made = madeOf(world), p = new Vector3(), q = new Vector3()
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

/** Scans what the ship arrives at, and notices what the pilot finds. */
export class Charting {
  status = ''
  private left = 0
  /** the world whose scan was started. One that the pilot calls off is left alone until the next jump. */
  asked?: State
  private here?: System
  /** a lead was earned before the map was there to find it on */
  private owed = false

  private say(text: string, seconds = 7) { this.status = text; this.left = seconds }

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
    if (away > 0.016 || !discoveries.catalogue || !discoveries.mark(system.id, i, 'read')) return
    const next = discoveries.lead(system.id, 'marker'), stars = discoveries.catalogue
    walker.say(next && stars ? 'Lines light up on the stone: a chart of the stars nearby. One of them shines: ' + stars.name(stars.index(next)!) + '.' : 'Lines light up on the stone: a chart of the stars nearby.', 14)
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
