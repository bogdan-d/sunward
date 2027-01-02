import { MathUtils, Vector3 } from 'three'
import { chance } from './creation.ts'
import { faceOf, groundOf, invent } from './genesis.ts'
import { learn, lightYears, PARSEC, skyward, towards, type Companion, type Planet, type StarKind, SYSTEMS, type System } from './neighbours.ts'

type Listed = [name: string, a: number, days: number, e: number, mass: number, size: number, kelvin: number, found: number, flags: number]
/** What tools/starmap.py writes beside the numbers. */
export interface StarList {
  /** one line a star, with its other names after a bar */
  names: string
  /** where the nine with a page of their own are */
  own: Record<string, number>
  /** light years to the ends of the lines of the constellations */
  figures: number[]
  second: Record<number, [name: string, kelvin: number, size: number, mass: number, a: number, e: number]>
  planets: Record<number, Listed[]>
}

const KINDS: readonly StarKind[] = ['dwarf', 'giant', 'white', 'brown', 'neutron']
/** The Sun has no line in the catalogue. */
export const SUN = -1
/** Letters and digits only, so that Kepler 16, kepler-16 and Kepler16 are the same. */
const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/[^a-z0-9+|¹²³⁴⁵⁶⁷⁸⁹]/g, '')

function colour(kelvin: number) {
  return kelvin < 3900 ? 'red' : kelvin < 5300 ? 'orange' : kelvin < 6100 ? 'yellow' : kelvin < 7600 ? 'yellow-white' : kelvin < 10500 ? 'white' : 'blue-white'
}
const figure = new Intl.NumberFormat('en', { maximumSignificantDigits: 2 })

/** Every star within 100 light years that Gaia could measure, all that the naked eye can see, and all with known planets. Nearest first. */
export class StarCatalogue {
  readonly count: number
  /** light years from the Sun, in the scene's axes */
  readonly place: Float32Array
  /** light years to the stars of our own sky, in the order of stars.bin, or 0 where nobody knows */
  readonly depths: Float32Array
  readonly kelvin: Float32Array
  /** in Suns */
  readonly size: Float32Array
  readonly mass: Float32Array
  /** magnitude as seen from home, and from 32.6 light years away */
  readonly seen: Float32Array
  readonly absolute: Float32Array
  readonly names: readonly string[]
  readonly hosts: Uint8Array
  private readonly ids: Uint32Array
  private readonly kinds: Uint8Array
  private readonly search: readonly string[]

  constructor(data: ArrayBuffer, readonly list: StarList) {
    const [count, sky] = new Uint32Array(data, 0, 2) as unknown as [number, number]
    let at = 8
    const part = <T>(Type: new (data: ArrayBuffer, at: number, length: number) => T, bytes: number, length: number) => {
      const view = new Type(data, at, length)
      at += bytes * length
      return view
    }
    this.count = count
    this.place = part(Float32Array, 4, 3 * count)
    this.depths = part(Float32Array, 4, sky)
    this.ids = part(Uint32Array, 4, count)
    const kelvin = part(Uint16Array, 2, count), size = part(Int16Array, 2, count), mass = part(Int16Array, 2, count), seen = part(Uint8Array, 1, count)
    this.kinds = part(Uint8Array, 1, count)
    this.kelvin = Float32Array.from(kelvin, (k, i) => this.kinds[i] === 4 ? 10 * k : k)
    this.size = Float32Array.from(size, (v) => 10 ** (v / 2000))
    this.mass = Float32Array.from(mass, (v) => 10 ** (v / 2000))
    this.seen = Float32Array.from(seen, (v) => v / 8 - 2)
    this.absolute = Float32Array.from(seen, (v, i) => v / 8 - 2 - 5 * Math.log10(this.away(i) / PARSEC / 10))
    this.search = list.names.split('\n')
    this.names = this.search.map((names) => names.split('|', 1)[0]!)
    for (const system of SYSTEMS) {
      const i = list.own[system.id]!;
      (this.names as string[])[i] = system.name
      // Their pages have distances of their own, a little better than these.
      towards(system, V).multiplyScalar(lightYears(system)).toArray(this.place, 3 * i)
    }
    this.search = this.search.map((names, i) => plain(this.names[i] + '|' + names))
    this.hosts = new Uint8Array(count)
    for (const i in list.planets) this.hosts[+i] = list.planets[+i]!.length
  }

  /** Light years from the Sun. */
  away(i: number) { return i === SUN ? 0 : Math.hypot(this.place[3 * i]!, this.place[3 * i + 1]!, this.place[3 * i + 2]!) }
  at(i: number, out: Vector3) { return i === SUN ? out.setScalar(0) : out.fromArray(this.place, 3 * i) }
  kind(i: number) { return KINDS[this.kinds[i]!]! }
  name(i: number) { return i === SUN ? 'The Sun' : this.names[i]! }
  /** Its other names. */
  aliases(i: number) { return i === SUN ? [] : this.list.names.split('\n', i + 1)[i]!.split('|').filter((name) => name !== this.names[i]) }

  id(i: number) { return Object.entries(this.list.own).find(([, at]) => at === i)?.[0] ?? 's' + this.ids[i]!.toString(36) }
  /** The star of a saved flight, or undefined when the catalogue no longer has it. */
  index(id: string): number | undefined {
    const own = this.list.own[id]
    if (own !== undefined) return own
    const i = this.ids.indexOf(parseInt(id.slice(1), 36))
    return id[0] === 's' && i >= 0 ? i : undefined
  }

  /** Names that start with what was typed come first, and nearer stars before others. */
  find(text: string, limit = 7): number[] {
    const want = plain(text).replaceAll('|', '').replace(/^(gj|gl)(?=\d)/, 'gliese'), exact: number[] = [], starts: number[] = [], rest: number[] = []
    if (!want) return []
    if (want === 'sun' || want === 'sol') exact.push(SUN)
    for (let i = 0; i < this.count; i++) {
      const names = this.search[i]!, at = names.indexOf(want)
      if (at < 0) continue
      const end = names[at + want.length]
      if (at && names[at - 1] !== '|') { if (rest.length < limit) rest.push(i) }
      else if (end === undefined || end === '|') exact.push(i)
      else if (starts.length < limit) starts.push(i)
    }
    return [...exact, ...starts, ...rest].slice(0, limit)
  }

  /** How bright it is, where the Sun is 1. */
  light(i: number) { return this.size[i]! ** 2 * (this.kelvin[i]! / 5772) ** 4 }

  about(i: number): string {
    if (i === SUN) return 'Home. Everything you can see from here with the naked eye is on this map.'
    const own = this.own(i)
    if (own) return own.about
    const kind = this.kind(i), light = this.light(i), size = this.size[i]!, tint = colour(this.kelvin[i]!)
    const bright = light > 1.3 ? figure.format(light) + ' times as bright as the Sun' : light > 0.75 ? 'about as bright as the Sun' : light > 0.01 ? figure.format(light * 100) + '% as bright as the Sun' : 'so faint that it would take ' + figure.format(1 / light) + ' of them to match the Sun'
    const a = tint === 'orange' ? 'An ' : 'A '
    return kind === 'white' ? 'A white dwarf, the bare core of a star that has burnt out. It is as small as Earth but ' + (this.mass[i]! > 0.85 ? 'as heavy as the Sun.' : 'more than half as heavy as the Sun.')
      : kind === 'neutron' ? 'A pulsar: what was left when a star blew up. It is 24 km wide and heavier than the Sun.'
      : kind === 'brown' ? 'A brown dwarf, too light to burn like a star. It only glows with the heat of its birth.'
      : kind === 'giant' ? a + `${tint} giant, ${figure.format(size)} times as wide as the Sun and ${bright}.`
      : a + `${tint === 'red' ? 'red dwarf' : tint + ' star'}, ${bright}.`
  }

  private own(i: number) {
    const id = Object.entries(this.list.own).find(([, at]) => at === i)?.[0]
    return id ? SYSTEMS.find((system) => system.id === id) : undefined
  }

  /** Everything known about a star, as a place to fly to. */
  system(i: number): System {
    let system = this.systems.get(i)
    if (!system) this.systems.set(i, system = this.own(i) ?? learn(this.make(i)))
    return system
  }
  private readonly systems = new Map<number, System>()

  private make(i: number): System {
    const id = this.id(i), random = chance(this.ids[i]!), mass = this.mass[i]!, size = this.size[i]!, kind = this.kind(i)
    const way = this.at(i, new Vector3()).normalize().toArray() as [number, number, number]
    const listed = this.list.second[i]
    let second: Companion | undefined
    if (listed) {
      const [name, kelvin, size, weight, a, e] = listed, days = 365.25 * Math.sqrt(a ** 3 / (mass + weight))
      second = { name, kelvin, size, mass: weight, a, e, days, near: -days * random() }
    }
    const planets = (this.list.planets[i] ?? []).slice(0, 10).map(([name, a, days, e, mass, size, kelvin, found, flags]): Planet => {
      const face = faceOf(size, kelvin, a < 0.25 * Math.cbrt(this.mass[i]!), random)
      return { name, kind: face, ground: groundOf(face, kelvin, random), a, days, e, mass, size, kelvin, found, weight: flags & 1 ? 'true' : flags & 2 ? 'least' : 'guess', measured: !!(flags & 4), about: portrait(size, kelvin, days) + (flags & 8 ? ' Not all astronomers agree that it exists.' : '') }
    })
    if (!planets.length) planets.push(...invent({ name: this.names[i]!, seed: this.ids[i]!, kind, mass, size, kelvin: this.kelvin[i]!, second }, 10).map((planet) => ({ ...planet, kind: planet.world.kind })))
    // Small and young stars turn in days, old giants in years.
    const days = kind === 'neutron' ? 0.00002 : kind === 'white' ? 0.1 : kind === 'brown' ? 0.3 : kind === 'giant' ? 60 * Math.sqrt(size) : this.kelvin[i]! > 6500 ? 1 + 3 * random() : 15 + 60 * random()
    // Somewhere solid and not too far from mild is the best place to start.
    const first = planets.toSorted((p, q) => strange(p) - strange(q))[0]?.name
    return { id, name: this.names[i]!, parsecs: this.away(i) / PARSEC, way, mass, size, kelvin: this.kelvin[i]!, days, about: this.about(i), kind, second, planets, first }
  }
}

const strange = ({ size, kelvin, kind, around }: Planet) => Math.abs(Math.log(kelvin / 270)) + (size > 1.9 ? 1.5 : 0) - (kind === 'living' || kind === 'eyeball' ? 0.3 : kind === 'ocean' ? 0.2 : 0) + (around === undefined ? 0 : 0.4)

function portrait(size: number, kelvin: number, days: number) {
  const kind = size > 7.5 ? kelvin > 900 ? 'A hot giant like Jupiter' : 'A gas giant' : size > 3.2 ? 'A world like Neptune' : size > 1.9 ? 'Between Earth and Neptune in size' : size > 1.25 ? 'A rocky world larger than Earth' : size > 0.75 ? 'A world about as large as Earth' : 'A small, rocky world'
  const heat = kelvin > 1500 ? ', hot enough to melt rock' : kelvin > 700 ? ', hotter than an oven' : kelvin > 330 ? ', too hot for water' : kelvin > 200 ? ', where water could be liquid under the right air' : ', frozen'
  return kind + heat + (days < 3 ? '. Its year lasts ' + Math.round(days * 24) + ' hours.' : '.')
}

export const FILTERS = ['All stars', 'With planets', 'Naked eye', 'My log'] as const
/** Light years from the middle of the map to its edge. */
const CLOSEST = 4, FURTHEST = 60000
const V = new Vector3()

/** The map that the pilot has open: what it shows and what is picked on it. */
export class StarMap {
  readonly centre = new Vector3()
  range = 24
  filter: typeof FILTERS[number] = 'All stars'
  query = ''
  selected: number
  hovered: number | undefined
  private readonly goal = new Vector3()
  private goalRange = 24

  constructor(readonly stars: StarCatalogue, readonly here: number) {
    this.selected = here
    stars.at(here, this.centre)
    this.goal.copy(this.centre)
  }

  get results() { return this.stars.find(this.query) }

  shows(i: number) {
    if (this.filter === 'My log') return this.visited.has(i) || this.leads.has(i) || i === this.selected || i === this.here
    return this.filter === 'All stars' || i === this.selected || i === this.here || (this.filter === 'With planets' ? this.stars.hosts[i]! > 0 || this.named(i) : this.stars.seen[i]! < 6.5)
  }
  private named(i: number) { return !!SYSTEMS.find(({ id, planets }) => planets.length && this.stars.list.own[id] === i) }

  /** Pick a star, and go to it when it came from the search or a list. */
  pick(i: number, go = false) {
    this.selected = i
    if (go) this.show(i)
  }

  /** Put a star in the middle, with where the pilot is still in sight if that is not too far. */
  show(i: number) {
    this.stars.at(i, this.goal)
    const trip = this.stars.at(this.here, V).distanceTo(this.goal)
    this.goalRange = MathUtils.clamp(trip * 1.25, 14, FURTHEST)
  }

  /** Light years between where the pilot is and a star. */
  trip(i: number) { return this.stars.at(this.here, V).distanceTo(this.stars.at(i, W)) }

  zoom(factor: number) { this.goalRange = MathUtils.clamp(this.goalRange * factor, CLOSEST, FURTHEST) }

  nextFilter() { this.filter = FILTERS[(FILTERS.indexOf(this.filter) + 1) % FILTERS.length]! }

  /** Somewhere new to go to, by a number between 0 and 1. */
  surprise(random: number) {
    const all: number[] = []
    for (let i = 0; i < this.stars.count; i++) if (i !== this.here && i !== this.selected && this.trip(i) < 120 && !this.seen(i)) all.push(i)
    // Some stars have nothing around them. Look on from there.
    for (let k = Math.floor(random * all.length), n = 0; n < all.length; k = (k + 1) % all.length, n++) if (this.stars.system(all[k]!).planets.length) return this.pick(all[k]!, true)
  }

  /** Stars that the pilot has been to, and those that a lead points to. */
  readonly visited = new Set<number>()
  readonly leads = new Set<number>()
  private seen(i: number) { return this.visited.has(i) }

  /** Glide to what was asked for. */
  step(dt: number) {
    const k = 1 - Math.exp(-dt * 5)
    this.range *= (this.goalRange / this.range) ** k
    this.centre.lerp(this.goal, k)
    if (this.centre.distanceTo(this.goal) < this.range * 1e-4) this.centre.copy(this.goal)
  }
}
const W = new Vector3()

/** The pole of the Milky Way and its middle, in the scene's axes and light years. */
export const GALAXY = { pole: new Vector3(...skyward(192.8595, 27.1283)), middle: new Vector3(...skyward(266.4168, -29.0078)).multiplyScalar(26700) }
