import { beforeEach, expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { Heights } from '../src/sim/elevation.ts'
import { type Creation, KINDS, madeOf, survey, type Wonder, WONDERS } from '../src/sim/creation.ts'
import { Discoveries, discoveries, markerSpot, noteHere, rename } from '../src/sim/discoveries.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { crossTo, planetHere, type System } from '../src/sim/neighbours.ts'
import { Ship } from '../src/sim/ship.ts'
import { Site } from '../src/sim/site.ts'
import { StarCatalogue, StarMap, SUN } from '../src/sim/star-map.ts'
import { coordinates, echoes } from '../src/sim/surface-nav.ts'
import { Rover } from '../src/sim/rover.ts'
import { AU, World } from '../src/sim/world.ts'

const stars = discoveries.catalogue = new StarCatalogue(await Bun.file('public/data/starmap.bin').arrayBuffer(), await Bun.file('public/data/starmap.json').json())
function visit(system: System) {
  const world = new World()
  world.update(9862, true)
  const ship = new Ship(world, 'earth')
  ship.arcade.enabled = true
  crossTo(ship, system)
  for (let i = 0; i < 160; i++) ship.step(1 / 72)
  return { world, ship }
}
// The log is one for the whole page, and other test files may have been among the stars before.
beforeEach(() => {
  discoveries.stars.clear()
  discoveries.leads.length = 0
  Object.assign(discoveries.story, { gate: undefined, sites: [], end: undefined })
})
const run = (ship: Ship, seconds: number) => { for (let i = 0; i < 72 * seconds; i++) ship.step(1 / 72) }
/** The nearest invented world with something rare about it. */
function rare(want: Wonder) {
  for (let i = 0; i < stars.count; i++) {
    if (stars.hosts[i]) continue
    const system = stars.system(i), k = system.planets.findIndex(({ world }) => world?.wonder === want)
    if (k >= 0) return { i, system, k, planet: system.planets[k]! }
  }
  throw new Error('None')
}

test('wonders are rare, and every sort can be found', () => {
  const count: Partial<Record<Wonder, number>> = {}
  let systems = 0, all = 0
  for (let i = 0; i < 8000; i++) {
    if (stars.hosts[i]) continue
    const found = stars.system(i).planets.filter(({ world }) => world?.wonder)
    all++
    systems += +!!found.length
    for (const { world } of found) count[world!.wonder!] = (count[world!.wonder!] ?? 0) + 1
  }
  for (const wonder of (Object.keys(WONDERS) as Wonder[]).filter((w) => w !== 'ruins')) expect(count[wonder], wonder).toBeGreaterThan(20)
  expect(systems / all).toBeWithin(.08, .3)
})

test('the ship scans what it arrives at, once, and remembers it', () => {
  const system = stars.system(stars.find('Keid')[0]!), { world, ship } = visit(system), { body } = ship.target
  expect(noteHere(world, body)).toBeUndefined()
  run(ship, 5)
  expect(noteHere(world, body)).toMatchObject({ kind: body.world!.kind })
  expect(ship.charting.status).toContain(body.name)
  const { worlds } = discoveries.totals
  run(ship, 12)
  expect(discoveries.totals.worlds).toBe(worlds)
  expect(ship.charting.status).toBe('')
  const again = visit(system)
  run(again.ship, 6)
  expect(discoveries.totals.worlds).toBe(worlds)
})

test('a name given to a world is there again on the next visit and in a saved flight', () => {
  const system = stars.system(stars.find('Keid')[0]!), { world, ship } = visit(system)
  run(ship, 5)
  const { body } = ship.target, planet = planetHere(world, body.id)
  rename(world, body, '  New Eden ')
  expect(body.name).toBe('New Eden')
  expect(planetHere(world, body.id)).toBe(planet)
  const next = new World()
  resumeFlight(next, readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(next.get(body.id).body.name).toBe('New Eden')
  const again = visit(system)
  again.ship.step(1 / 72)
  expect(again.world.get(body.id).body.name).toBe('New Eden')
  rename(again.world, again.world.get(body.id).body, '')
  expect(again.world.get(body.id).body.name).toBe(planet!.name)
})

test('a marker echoes after the scan, can be reached on foot and points to the next one', () => {
  const { system, k, planet } = rare('marker'), { world, ship } = visit(system)
  ship.target = world.states.find(({ exists, body }) => exists && body.id === 'guest' + k)!
  ship.jump()
  run(ship, 2.5)
  expect(new Site(ship.target, new Vector3(1, 0, 0), new Vector3(0, 0, 1)).places).toHaveLength(0)
  run(ship, 6)
  const { body } = ship.target, spot = markerSpot(body.world!), site = new Site(ship.target, new Vector3(1, 0, 0), new Vector3(0, 0, 1), new Heights(survey(body.world!, body.radius, 720)))
  expect(noteHere(world, body)?.wonder).toBe('marker')
  expect(site.places.map(([name]) => name)).toEqual(['Echo'])
  // The ship sets down beside it, not on top of it. The map on foot shows the stone itself.
  site.locate(site.places[0]![1], site.places[0]![2], 'Echo')
  expect(site.local.angleTo(spot) * body.radius).toBeWithin(.05, 12)
  expect(site.hazard).not.toBe('Occupied site')
  site.pick(spot)
  expect(site.hazard).toBe('Occupied site')
  const [, lat, lon] = echoes.of(body)![0]!
  expect(coordinates(lat, lon).angleTo(spot)).toBeLessThan(1e-6)
  const made = madeOf(body.world!)
  if (made.sea) expect(made.height(spot.x, spot.y, spot.z)).toBeGreaterThan(0)
  // On foot beside it
  const ground = ship.ground!, walker = { up: spot.clone(), said: '', say(text: string) { this.said = text } }
  walker.up.applyAxisAngle(new Vector3(0, 1, 0), .012 / body.radius)
  ground.walker = walker as never
  const { length } = discoveries.leads
  ship.charting.step(ship, 1 / 72)
  expect(walker.said).toContain('Lines light up')
  expect(noteHere(world, body)).toMatchObject({ landed: true, read: true })
  expect(discoveries.leads).toHaveLength(length + 1)
  const next = stars.system(stars.index(discoveries.leads.at(-1)!)!)
  expect(next.planets.some(({ world }) => world?.wonder === 'marker')).toBeTrue()
  // It is solid.
  walker.up.copy(spot).applyAxisAngle(new Vector3(0, 1, 0), .001 / body.radius)
  ship.charting.step(ship, 1 / 72)
  expect(walker.up.distanceTo(spot) * body.radius * 1000).toBeGreaterThan(7)
  expect(planet.world!.wonder).toBe('marker')
})

test('the third world gives a lead, wherever the first two were', () => {
  // Other tests have been out there, too.
  discoveries.stars.clear()
  discoveries.leads.length = 0
  let scanned = 0
  for (const name of ['Wolf 359', 'Lalande 21185', 'Ross 154', 'Epsilon Eridani', 'Lacaille 9352', 'Ross 128']) {
    const { worlds } = discoveries.totals, { ship } = visit(stars.system(stars.find(name)[0]!))
    // A flare of the star can hold the scan up for a while.
    for (let i = 0; i < 72 * 90 && discoveries.totals.worlds === worlds; i++) ship.step(1 / 72)
    scanned += discoveries.totals.worlds - worlds
  }
  expect(scanned).toBe(6)
  expect(discoveries.leads.length).toBe(2)
})

test('a lead that was earned before the map was there comes with it', () => {
  const { length } = discoveries.leads, fresh = stars.system([...Array(stars.count).keys()].find((i) => i && !stars.hosts[i] && !discoveries.stars.has(stars.id(i)) && !discoveries.leads.includes(stars.id(i)) && stars.system(i).planets.length)!)
  let asked = 0
  discoveries.onNeed = () => { asked++ }
  discoveries.catalogue = undefined
  // Fill up to the next third world.
  while (discoveries.totals.worlds % 3 !== 2) discoveries.scan('filler', discoveries.totals.worlds, { seed: 1, kind: 'barren', rise: .001 })
  const { ship } = visit(fresh)
  run(ship, 5)
  expect(asked).toBeGreaterThan(0)
  expect(discoveries.totals.worlds % 3).toBe(0)
  expect(discoveries.leads).toHaveLength(length)
  discoveries.catalogue = stars
  run(ship, .1)
  expect(discoveries.leads).toHaveLength(length + 1)
  expect(ship.charting.status).toContain('New lead')
})

test('a wonder that an old flight does not know of is noted all the same, and its names follow the log', () => {
  const { system, k, planet } = rare('crown'), { world, ship } = visit(system), id = 'guest' + k as never, { body } = world.get(id)
  delete body.world!.wonder
  body.name = 'Old name'
  const next = new World(), old = resumeFlight(next, readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  old.paused = false
  old.step(1 / 72)
  expect([next.get(id).body.name, next.get(id).body.world!.wonder]).toEqual([planet.name, 'crown'])
  discoveries.scan('sx', 0, { seed: 5, kind: 'desert', rise: .001 })
  expect(discoveries.scan('sx', 0, { seed: 5, kind: 'desert', rise: .001, wonder: 'crown' })).toBeTrue()
  expect(discoveries.note('sx', 0)!.wonder).toBe('crown')
})

test('the middle between twins goes around the star in the year on the page', () => {
  const { system, k, planet } = rare('twins'), { world } = visit(system), sun = world.get('sun'), a = world.get('guest' + k as never), b = world.states.find(({ body }) => body.world?.wonder === 'twins' && body !== a.body)!
  const middle = () => a.position.clone().multiplyScalar(a.body.gm!).addScaledVector(b.position, b.body.gm!).divideScalar(a.body.gm! + b.body.gm!).sub(sun.position)
  const start = world.ut, from = middle().normalize()
  for (let i = 1; i <= 60; i++) world.update(start + planet.days * i / 60, true)
  expect(middle().normalize().angleTo(from)).toBeLessThan(.12)
  expect(middle().length() / AU / planet.a).toBeWithin(1 - planet.e - .03, 1 + planet.e + .03)
})

test('two open pages learn from each other', () => {
  const one = new Discoveries(), two = new Discoveries(), made: Creation = { seed: 42, kind: 'living', rise: .001 }
  one.scan('s1', 0, made)
  two.scan('s1', 1, { ...made, seed: 43 })
  two.load(JSON.parse(JSON.stringify(one.save())))
  expect([two.note('s1', 0)?.seed, two.note('s1', 1)?.seed]).toEqual([42, 43])
  one.rename('s1', 0, 'Pandora')
  two.load(JSON.parse(JSON.stringify(one.save())))
  expect(two.note('s1', 0)?.name).toBe('Pandora')
})

test('the rover cannot drive through the stone', () => {
  const { system, k } = rare('marker'), { ship, world } = visit(system)
  ship.target = world.get('guest' + k as never)
  ship.jump()
  run(ship, 3)
  const ground = ship.ground!, { radius } = ship.target.body, spot = markerSpot(ship.target.body.world!), at = spot.clone().addScaledVector(new Vector3(0, 1, 0), .06 / radius).normalize()
  const rover = new Rover(ground, { at, heading: spot.clone().sub(at).normalize() })
  ground.walker = { up: rover.up.clone(), vehicle: rover, say() {} } as never
  let nearest = Infinity
  for (let i = 0; i < 72 * 14; i++) {
    rover.step(1 / 72, .6, 0, false)
    ship.walker!.up.copy(rover.up)
    ship.charting.step(ship, 1 / 72)
    nearest = Math.min(nearest, rover.centre.clone().normalize().angleTo(spot) * radius * 1000)
  }
  expect(nearest).toBeWithin(8.5, 14)
})

test('every third world gives a lead to somewhere new, which is gone once visited', () => {
  const log = new Discoveries(), made: Creation = { seed: 1, kind: 'desert', rise: .001 }
  log.catalogue = stars
  const from = stars.id(stars.find('Wolf 359')[0]!), lead = log.lead(from)!
  expect(log.leads).toEqual([lead])
  expect(log.lead(from)).not.toBe(lead)
  expect(stars.system(stars.index(lead)!).planets.some(({ world }) => world?.wonder)).toBeTrue()
  log.scan(lead, 0, made)
  expect(log.leads).not.toContain(lead)
  for (let i = 0; i < 30; i++) log.lead(from)
  expect(log.leads).toHaveLength(12)
})

test('the log survives being stored, and what is broken in it is left out', () => {
  const log = new Discoveries(), made: Creation = { seed: 42, kind: 'living', rise: .001, wonder: 'glow' }
  log.scan('s1', 2, made)
  log.rename('s1', 2, 'Pandora')
  log.mark('s1', 2, 'landed')
  const back = new Discoveries()
  back.load(JSON.parse(JSON.stringify(log.save())))
  expect(back.note('s1', 2)).toEqual({ seed: 42, kind: 'living', name: 'Pandora', wonder: 'glow', landed: true, read: undefined })
  expect(back.totals).toMatchObject({ stars: 1, worlds: 1, landed: 1, read: 0 })
  for (const junk of [null, 7, {}, { version: 2 }, { version: 1, stars: { a: { 0: { kind: 'cheese', seed: 1 }, 99: made } }, leads: [5] }]) {
    const other = new Discoveries()
    other.load(junk)
    expect(other.totals.worlds).toBe(0)
    expect(other.leads).toEqual([])
  }
})

test('the map shows the log and its leads', () => {
  const map = new StarMap(stars, SUN), keid = stars.find('Keid')[0]!, vega = stars.find('Vega')[0]!
  map.visited.add(keid)
  map.leads.add(vega)
  map.filter = 'My log'
  expect([map.shows(keid), map.shows(vega), map.shows(5)]).toEqual([true, true, false])
  for (const r of [0, .3, .99]) { map.surprise(r); expect(map.selected).not.toBe(keid); expect(stars.system(map.selected).planets.length).toBeGreaterThan(0) }
  expect(KINDS).toHaveLength(13)
})
