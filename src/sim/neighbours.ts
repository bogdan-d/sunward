import { Vector3 } from 'three'
import { ADDITIONS, body, type Body, type BodyId } from '../data/bodies.ts'
import { chance, type Creation, madeOf, type WorldKind } from './creation.ts'
import type { Mass } from './debris.ts'
import { EARTH_GM, SOLAR_GM } from './experiment.ts'
import { SIGMA } from './accretion.ts'
import { groundOf, invent, riseOf } from './genesis.ts'
import { Orbit } from './kepler.ts'
import { Sandbox } from './sandbox.ts'
import type { Ship } from './ship.ts'
import { jumpBlock } from './visitor.ts'
import { AU, SECONDS_PER_DAY, World } from './world.ts'

const EARTH = 6371, SUN = body('sun').radius, DEG = Math.PI / 180
/** Kilometres in a light year, and light years in a parsec. */
const LIGHT_YEAR = 9.4607e12
export const PARSEC = 3.26156

/** `weight` tells whether the mass is true, only the least it can be as the tilt of the orbit is not known, or guessed from the size. `measured` where the planet passes in front of its star and shows its size. Distance from the star in AU, days around it, eccentricity, mass and radius in Earths and the temperature in kelvin it would have without air. `kind` is what its surface might be like, as nobody has seen it. Without a year of discovery it is invented. */
export type Planet = { name: string; kind: WorldKind; a: number; days: number; e: number; mass: number; size: number; kelvin: number; found?: number; weight?: 'true' | 'least' | 'guess'; measured?: boolean; about: string
  /** the temperature with its air */
  ground?: number
  world?: Creation
  /** the planet it circles, by its place in the list. Its orbit is measured from there. */
  around?: number }
/** A second star. `near` is the day on which the two are closest. */
export interface Companion { name: string; mass: number; size: number; kelvin: number; a: number; days: number; e: number; near: number }
export type StarKind = 'dwarf' | 'giant' | 'white' | 'brown' | 'neutron'

/** Which way a place in the sky lies, in the scene's axes. */
export function skyward(ra: number, dec: number): readonly [number, number, number] {
  const a = ra * DEG, d = dec * DEG, tilt = 23.43929111 * DEG, x = Math.cos(d) * Math.cos(a), y = Math.cos(d) * Math.sin(a), z = Math.sin(d)
  return [x, z * Math.cos(tilt) - y * Math.sin(tilt), -(y * Math.cos(tilt) + z * Math.sin(tilt))]
}

export interface System {
  id: string
  name: string
  parsecs: number
  /** the direction from the Sun */
  way: readonly [number, number, number]
  /** in Suns */
  mass: number
  size: number
  kelvin: number
  days: number
  about: string
  second?: Companion
  planets: Planet[]
  /** the one to arrive at */
  first?: string
  kind?: StarKind
}

/**
 * Real neighbours of the Sun. Values from the NASA Exoplanet Archive, January 2027, and for Alpha Centauri from Akeson et al. (2021).
 */
const ALPHA = { name: 'Alpha Centauri', mass: 1.0788, size: 1.2175, kelvin: 5790,
  second: { name: 'Alpha Centauri B', mass: 0.9092, size: 0.8591, kelvin: 5260, a: 23.3, days: 79.762 * 365.25, e: 0.5195, near: -16244.5 } }
export const SYSTEMS: readonly System[] = [
  { ...ALPHA, id: 'alpha', parsecs: 1.3319, way: skyward(219.902, -60.834), days: 28.3, first: 'Alpha Centauri IV',
    about: 'The nearest stars like the Sun. They circle each other in 80 years and come no closer than the Sun and Saturn. No planet is confirmed here, so these are invented.',
    planets: invent({ ...ALPHA, kind: 'dwarf', seed: 153 }, 10).map((planet) => ({ ...planet, kind: planet.world.kind })) },
  { id: 'proxima', name: 'Proxima Centauri', parsecs: 1.3012, way: skyward(217.3935, -62.6762), mass: 0.1221, size: 0.141, kelvin: 2900, days: 83.2, first: 'Proxima b',
    about: 'The nearest star of all, a red dwarf that flares. Planet b gets a little over half as much light as Earth.',
    planets: [
      { name: 'Proxima d', kind: 'desert', a: 0.02881, days: 5.12338, e: 0, mass: 0.26, size: 0.692, kelvin: 282, found: 2025, about: 'One of the lightest planets ever found by its pull on a star.' },
      { name: 'Proxima b', kind: 'eyeball', a: 0.04848, days: 11.18465, e: 0, mass: 1.055, size: 1.02, kelvin: 218, found: 2016, about: 'The nearest known world beyond the Sun. Water could be liquid here, if it has air.' },
    ] },
  { id: 'barnard', name: 'Barnard’s Star', parsecs: 1.8266, way: skyward(269.4486, 4.738), mass: 0.162, size: 0.185, kelvin: 3195, days: 142, first: 'Barnard b',
    about: 'The second nearest system. Four planets smaller than Earth were found in 2024 and 2025, all too hot for water.',
    planets: [
      { name: 'Barnard d', kind: 'scorched', a: 0.0188, days: 2.3402, e: 0.04, mass: 0.263, size: 0.694, kelvin: 483, found: 2025, about: 'Its year lasts 56 hours.' },
      { name: 'Barnard b', kind: 'scorched', a: 0.0229, days: 3.1542, e: 0.03, mass: 0.299, size: 0.72, kelvin: 438, found: 2024, about: 'The first of the four to be found.' },
      { name: 'Barnard c', kind: 'barren', a: 0.0274, days: 4.1244, e: 0.08, mass: 0.335, size: 0.743, kelvin: 400, found: 2025, about: 'About three times as heavy as Mars.' },
      { name: 'Barnard e', kind: 'desert', a: 0.0381, days: 6.7392, e: 0.04, mass: 0.193, size: 0.637, kelvin: 340, found: 2025, about: 'Less than twice as heavy as Mars.' },
    ] },
  { id: 'epsilon', name: 'Epsilon Eridani', parsecs: 3.2026, way: skyward(53.2284, -9.4582), mass: 0.82, size: 0.7591, kelvin: 5020, days: 11.1, first: 'Epsilon Eridani b',
    about: 'A young orange star with belts of dust and a giant planet. You can see it with the naked eye.',
    planets: [{ name: 'Epsilon Eridani b', kind: 'giant', a: 3.53, days: 2680, e: 0.06, mass: 317.83, size: 13.8, kelvin: 112, found: 2000, weight: 'true', about: 'As heavy as Jupiter, on an orbit of seven years.' }] },
  { id: 'lacaille', name: 'Lacaille 9352', parsecs: 3.2868, way: skyward(346.5028, -35.8473), mass: 0.495, size: 0.468, kelvin: 3688, days: 38.7, first: 'Lacaille 9352 d',
    about: 'One of the brightest red dwarfs in our sky, though too faint for the naked eye. Two of its four planets were announced in 2026.',
    planets: [
      { name: 'Lacaille 9352 e', kind: 'scorched', a: 0.0417, days: 4.4249, e: 0, mass: 1.46, size: 1.12, kelvin: 544, found: 2026, about: 'Hotter than an oven.' },
      { name: 'Lacaille 9352 b', kind: 'clouded', a: 0.0683, days: 9.2619, e: 0.14, mass: 3.9, size: 1.8, kelvin: 426, found: 2020, about: 'A super-Earth, drawn here under thick clouds.' },
      { name: 'Lacaille 9352 c', kind: 'ice', a: 0.121, days: 21.784, e: 0.17, mass: 6.5, size: 2.43, kelvin: 320, found: 2020, about: 'Between Earth and Neptune in size. There is nothing like it around the Sun.' },
      { name: 'Lacaille 9352 d', kind: 'ice', a: 0.212, days: 50.77, e: 0, mass: 6.1, size: 2.34, kelvin: 241, found: 2026, about: 'Far enough out for liquid water, if it is not all gas.' },
    ] },
  { id: 'ross', name: 'Ross 128', parsecs: 3.3745, way: skyward(176.9376, 0.7993), mass: 0.168, size: 0.1967, kelvin: 3192, days: 123, first: 'Ross 128 b',
    about: 'A quiet red dwarf that rarely flares, which is good for a planet’s air.',
    planets: [{ name: 'Ross 128 b', kind: 'ocean', a: 0.0496, days: 9.8658, e: 0.116, mass: 1.4, size: 1.11, kelvin: 301, found: 2017, about: 'A little heavier than Earth, with a mild temperature.' }] },
  { id: 'teegarden', name: 'Teegarden’s Star', parsecs: 3.8308, way: skyward(43.2691, 16.8649), mass: 0.097, size: 0.107, kelvin: 2904, days: 96.2, first: 'Teegarden b',
    about: 'So faint that nobody noticed it until 2003. From 2044 on, anyone there could see Earth pass in front of the Sun.',
    planets: [
      { name: 'Teegarden b', kind: 'living', a: 0.0259, days: 4.90634, e: 0.03, mass: 1.16, size: 1.05, kelvin: 277, found: 2019, about: 'Of all known planets, one of the most like Earth in mass and temperature.' },
      { name: 'Teegarden c', kind: 'eyeball', a: 0.0455, days: 11.416, e: 0.04, mass: 1.05, size: 1.02, kelvin: 209, found: 2019, about: 'As heavy as Earth and as cold as Mars.' },
      { name: 'Teegarden d', kind: 'frozen', a: 0.0791, days: 26.13, e: 0.07, mass: 0.82, size: 0.954, kelvin: 159, found: 2024, about: 'An icy world, if it has any water.' },
    ] },
  { id: 'gliese', name: 'Gliese 876', parsecs: 4.6752, way: skyward(343.324, -14.2666), mass: 0.32, size: 0.3, kelvin: 3294, days: 96.7, first: 'Gliese 876 b',
    about: 'Two giants and a third planet keep time here, with years in the ratio 1 to 2 to 4.',
    planets: [
      { name: 'Gliese 876 d', kind: 'clouded', a: 0.020807, days: 1.93778, e: 0.207, mass: 6.83, size: 2.51, kelvin: 603, found: 2005, weight: 'true', about: 'Its year lasts less than two days.' },
      { name: 'Gliese 876 c', kind: 'giant', a: 0.12959, days: 30.0881, e: 0.256, mass: 226.98, size: 14, kelvin: 242, found: 2000, weight: 'true', about: 'A giant closer to its star than Mercury is to the Sun.' },
      { name: 'Gliese 876 b', kind: 'giant', a: 0.208317, days: 61.1166, e: 0.032, mass: 723.22, size: 13.3, kelvin: 191, found: 1998, weight: 'true', about: 'The first planet found around a red dwarf. Twice as heavy as Jupiter.' },
      { name: 'Gliese 876 e', kind: 'ice', a: 0.3343, days: 124.26, e: 0.055, mass: 14.6, size: 3.92, kelvin: 150, found: 2010, weight: 'true', about: 'As heavy as Uranus.' },
    ] },
  { id: 'trappist', name: 'TRAPPIST-1', parsecs: 12.43, way: skyward(346.6264, -5.0435), mass: 0.0898, size: 0.1192, kelvin: 2566, days: 3.3, first: 'TRAPPIST-1 e',
    about: 'Seven worlds the size of Earth, all closer to their star than Mercury is to the Sun. Each passes in front of it, so their sizes are measured.',
    planets: [
      { name: 'TRAPPIST-1 b', kind: 'scorched', a: 0.01154, days: 1.510826, e: 0.006, mass: 1.374, size: 1.116, kelvin: 398, found: 2016, weight: 'true', measured: true, about: 'The Webb telescope saw its hot day side and found no thick air.' },
      { name: 'TRAPPIST-1 c', kind: 'barren', a: 0.0158, days: 2.421937, e: 0.007, mass: 1.308, size: 1.097, kelvin: 340, found: 2016, weight: 'true', measured: true, about: 'The Webb telescope found no thick air like that of Venus.' },
      { name: 'TRAPPIST-1 d', kind: 'desert', a: 0.02227, days: 4.049219, e: 0.008, mass: 0.388, size: 0.788, kelvin: 286, found: 2016, weight: 'true', measured: true, about: 'The second lightest of the seven.' },
      { name: 'TRAPPIST-1 e', kind: 'eyeball', a: 0.02925, days: 6.101013, e: 0.005, mass: 0.692, size: 0.92, kelvin: 250, found: 2017, weight: 'true', measured: true, about: 'The best of the seven to look for water. Its neighbours hang in the sky as large as our Moon.' },
      { name: 'TRAPPIST-1 f', kind: 'frozen', a: 0.03849, days: 9.20754, e: 0.01, mass: 1.039, size: 1.045, kelvin: 218, found: 2017, weight: 'true', measured: true, about: 'As heavy as Earth, and probably frozen.' },
      { name: 'TRAPPIST-1 g', kind: 'frozen', a: 0.04683, days: 12.352446, e: 0.002, mass: 1.321, size: 1.129, kelvin: 197, found: 2017, weight: 'true', measured: true, about: 'The largest of the seven.' },
      { name: 'TRAPPIST-1 h', kind: 'frozen', a: 0.06189, days: 18.772866, e: 0.006, mass: 0.326, size: 0.755, kelvin: 172, found: 2017, weight: 'true', measured: true, about: 'The outermost, with a year of 19 days.' },
    ] },
]

export const lightYears = ({ parsecs }: System) => parsecs * PARSEC

/** Which way a system lies from the Sun, in the scene's axes. */
export const towards = ({ way }: System, out = new Vector3()) => out.fromArray(way)

/** Magnitude of the Sun as seen from there. Fainter than 6 needs a telescope. */
export const sunFrom = ({ parsecs }: System) => 4.83 + 5 * Math.log10(parsecs / 10)

/** Years that a trip takes at a steady 1 g, speeding up for one half and slowing down for the other: at home, and aboard. */
export function journey(system: System) {
  const c = 299792.458, g = 0.00980665, year = 365.25 * SECONDS_PER_DAY, half = system.parsecs * PARSEC * LIGHT_YEAR / 2
  return { home: 2 * Math.sqrt((half / c) ** 2 + 2 * half / g) / year, aboard: 2 * c / g * Math.acosh(1 + g * half / c ** 2) / year }
}

const OUT = new Vector3(0, 0, 1)
const slots = ADDITIONS.filter(({ id }) => id.startsWith('guest'))
/** How many worlds and second stars a system has room for. */
export const ROOM = slots.length

/** What an unseen planet is made from, always the same for the same name. */
export function faceIt(system: System, { world, name, kind, size, mass }: Planet): Creation {
  if (world) return world
  let seed = 7
  for (const c of name) seed = Math.imul(seed, 31) + c.charCodeAt(0) | 0
  const random = chance(seed)
  return { seed: seed >>> 0, kind, rise: riseOf(size, mass, random), star: system.kelvin, ringed: size > 2.4 && random() < 0.5 || undefined }
}

/** The longitude under the star when a ship arrives. Planets always start from the same place, so this does not change. */
function noonOf(p: Vector3, tilt: number) {
  const to = p.clone().negate().applyAxisAngle(OUT, tilt * DEG)
  return Math.atan2(-to.z, to.x)
}

/** The star stands where the Sun does. Orbits lie in one plane, as their true tilt and the places along them are mostly unknown. */
export function populate(system: System, ut: number): Mass[] {
  const star: Mass = { ...body('sun'), name: system.second && !/ [A-D]$/.test(system.name) ? system.name + ' A' : system.name, system: system.id, gm: system.mass * SOLAR_GM, radius: system.size * SUN, day: system.days, temperature: system.kelvin, p: new Vector3(), v: new Vector3() }
  const list: Mass[] = [star], { second } = system, planets = system.planets.slice(0, ROOM - (second ? 1 : 0))
  const place = (inside: number, gm: number, a: number, e: number, days: number, start: number, turn: number) => {
    const all = inside + gm, orbit = Orbit.fromElements({ a: a * AU, e, i: 0, om: 0, w: turn, ma: start, n: 360 / days, epoch: ut })
    // The archive rounds distance and period separately. Keep the distance and let gravity set the pace.
    const v = orbit.velocity(ut, new Vector3()).divideScalar(SECONDS_PER_DAY), r = orbit.position(ut, new Vector3())
    return { p: r, v: v.setLength(Math.sqrt(all * (2 / r.length() - 1 / (a * AU)))) }
  }
  const pair = { inside: star.gm!, p: new Vector3(), v: new Vector3() }
  if (second) {
    const gm = second.mass * SOLAR_GM, at = place(star.gm!, gm, second.a, second.e, second.days, ((ut - second.near) / second.days * 360) % 360, 232)
    list.push({ ...slots[planets.length]!, name: second.name, template: 'sun', material: 'Plasma', system: system.id, gm, radius: second.size * SUN, day: 36, tilt: 0, temperature: second.kelvin, ...at })
    pair.inside += gm
    pair.p.copy(at.p).multiplyScalar(gm / pair.inside)
    pair.v.copy(at.v).multiplyScalar(gm / pair.inside)
  }
  const spots: { p: Vector3; v: Vector3; gm: number; tilt: number }[] = []
  planets.forEach((planet, i) => {
    const gm = planet.mass * EARTH_GM, host = planet.around === undefined ? undefined : spots[planet.around]!
    // Outside a close pair of stars, a planet circles both.
    const centre = host ?? (second && planet.a > second.a ? pair : undefined), inside = host?.gm ?? (centre ? pair.inside : star.gm!)
    const at = place(inside, gm, planet.a, planet.e, planet.days, (i * 137.5 + 40) % 360, i * 73)
    // Moons circle above the equator of their planet, where its rings are.
    if (host) for (const v of [at.p, at.v]) v.applyAxisAngle(OUT, -host.tilt * DEG)
    // Twins swing around the middle between them, and that middle goes around the star.
    if (host && planet.world?.wonder === 'twins') for (const k of ['p', 'v'] as const) { const share = at[k].clone().multiplyScalar(gm / (host.gm + gm)); host[k].sub(share) }
    if (centre) { at.p.add(centre.p); at.v.add(centre.v) }
    // This close to a star, or to its planet, a world always shows it the same face. Its year here is the one that gravity gives it.
    const locked = !!host || planet.a < 0.25 * Math.cbrt(system.mass), tilt = host ? host.tilt : locked ? 0 : 6 + (i * 0.618 + planet.size) % 1 * 24, day = locked ? 2 * Math.PI * Math.sqrt((planet.a * AU) ** 3 / (inside + gm)) / SECONDS_PER_DAY : 0.3 + (i * 0.618 % 1) * 1.1
    spots.push({ ...at, gm, tilt })
    const face = faceIt(system, planet), ground = planet.ground ?? groundOf(face.kind, planet.kelvin, chance(face.seed)), orbit = planet.around === undefined ? planet.a : system.planets[planet.around]!.a
    const shine = (kelvin: number, size: number) => SIGMA * kelvin ** 4 * (size * SUN / (orbit * AU)) ** 2, flux = shine(system.kelvin, system.size) + (second && orbit > second.a ? shine(second.kelvin, second.size) : 0)
    const world = { ...face, warm: { kelvin: ground, flux }, noon: !host && locked || planet.world?.wonder === 'marker' || planet.world?.wonder === 'ruins' ? noonOf(at.p, tilt) : undefined }, { template, solid } = madeOf(world)
    list.push({ ...slots[i]!, name: planet.name, template, world, material: !solid ? 'Hydrogen and helium' : world.kind === 'frozen' ? 'Ice and rock' : 'Rock', system: system.id, gm, radius: planet.size * EARTH, day, tilt, temperature: ground, ...at })
  })
  // Everything circles the common centre of mass, so the star moves too. Places are counted from the star, as a far companion would
  // put that centre so far away that a place could only be kept to half a centimetre. That is too rough to land by.
  const drift = new Vector3(), all = list.reduce((sum, { gm }) => sum + gm!, 0)
  for (const { gm, v } of list) drift.addScaledVector(v, gm! / all)
  for (const { v } of list) v.sub(drift)
  return list
}

const known = new Map(SYSTEMS.map((system) => [system.id, system]))
/** Make a system from the star map known to everything that asks where a flight is. */
export const learn = (system: System) => { known.set(system.id, system); return system }
export const isKnown = (id: string) => known.has(id)

/** The system a flight is in, if it is not our own. */
export function systemHere(world: World) {
  const id = world.sandbox?.system
  return id ? known.get(id) : undefined
}
/** The direction of the Sun from another star. */
export function homeward(world: World, out: Vector3) {
  const system = systemHere(world)
  return system && towards(system, out).negate()
}
/** Which planet of its system a body is, whatever the pilot calls it, or -1 if it is none of them any more. */
export function placeOf(world: World, { id, world: made }: Body) {
  const system = systemHere(world), i = id.startsWith('guest') ? +id.slice(5) : -1, planet = system?.planets[i]
  return made && planet && faceIt(system!, planet).seed === made.seed ? i : -1
}
export const planetHere = (world: World, id: BodyId) => systemHere(world)?.planets[placeOf(world, world.get(id).body)]

export const starBlock = (ship: Ship) => jumpBlock(ship) || (ship.defense.active ? 'Finish the defense mission first.' : '')

/** Cross to another star. Asteria arrives beside one of its planets on the same day. */
export function crossTo(ship: Ship, system: System, place?: () => void) {
  ship.cross(system.name, () => {
    const { world } = ship
    // What was planted elsewhere stays there.
    ship.logs.clear()
    world.sandbox?.dispose()
    world.climb = null
    world.sandbox = new Sandbox(world, { system: populate(system, world.ut) })
    world.update(world.ut, true)
    const first = system.planets.find(({ name }) => name === system.first), state = first && world.states.find(({ body: { name }, exists }) => exists && name === first.name)
    // With Simulation on, some planets are too hot to fly beside. The ship waits further from the star then.
    const { external } = ship
    ship.arrive(state && !(ship.systems.simulation && first.kelvin > 480) ? state : world.get('sun'))
    ship.external = external
    place?.()
  })
}

/** Light that reaches a planet, where Earth gets 1. */
export const sunlight = (system: System, planet: Planet) => system.size ** 2 * (system.kelvin / 5772) ** 4 / planet.a ** 2
