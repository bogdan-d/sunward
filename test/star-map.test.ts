import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { crossTo, lightYears, type System, systemHere, SYSTEMS, towards } from '../src/sim/neighbours.ts'
import { Ship } from '../src/sim/ship.ts'
import { StarCatalogue, StarMap, SUN } from '../src/sim/star-map.ts'
import { AU, World } from '../src/sim/world.ts'

const stars = new StarCatalogue(await Bun.file('public/data/starmap.bin').arrayBuffer(), await Bun.file('public/data/starmap.json').json())
const star = (name: string) => { const i = stars.find(name)[0]!; expect(stars.name(i)).toBe(name); return i }

function visit(system: System, simulation = false) {
  const world = new World()
  world.update(9862, true)
  const ship = new Ship(world, 'earth')
  ship.arcade.enabled = !simulation
  ship.carrier.mode(simulation)
  crossTo(ship, system)
  for (let i = 0; i < 160; i++) ship.step(1 / 72)
  return { world, ship }
}
const named = (world: World, name: string) => world.states.find(({ exists, body }) => exists && body.name === name)!

test('every star has a name, an id that leads back to it and a place that grows with the list', () => {
  expect(stars.count).toBeGreaterThan(20000)
  expect(new Set(stars.names).size).toBe(stars.count)
  let last = 0
  for (let i = 0; i < stars.count; i++) {
    expect(stars.away(i)).toBeGreaterThanOrEqual(last - .15)
    last = stars.away(i)
  }
  for (const i of [0, 1, 500, 9999, stars.count - 1]) {
    expect(stars.id(i).length).toBeLessThan(24)
    expect(stars.index(stars.id(i))).toBe(i)
  }
  expect(stars.index('nonsense')).toBeUndefined()
  // The nine keep their own page, and the map has them where they say they are.
  for (const system of SYSTEMS) {
    const i = stars.index(system.id)!
    expect(stars.system(i)).toBe(system)
    expect(stars.away(i) / lightYears(system)).toBeWithin(.97, 1.03)
    expect(stars.at(i, new Vector3()).angleTo(towards(system))).toBeLessThan(.002)
  }
})

test('known stars come out as the textbooks have them', () => {
  const check = (name: string, away: number, kelvin: number, size: number, slack = .15) => {
    const i = star(name)
    expect(stars.away(i) / away).toBeWithin(.93, 1.07)
    expect(stars.kelvin[i]! / kelvin).toBeWithin(1 - slack, 1 + slack)
    expect(stars.size[i]! / size).toBeWithin(1 - 2 * slack, 1 + 2 * slack)
  }
  check('Sirius', 8.6, 9900, 1.71)
  check('Vega', 25, 9600, 2.6)
  check('Arcturus', 36.7, 4290, 25.4)
  check('Wolf 359', 7.9, 2800, .144)
  check('61 Cygni', 11.4, 4450, .665)
  // Giants far away are less certain.
  check('Betelgeuse', 500, 3600, 640, .2)
  expect(stars.kind(star('Van Maanen’s Star'))).toBe('white')
})

test('search finds the exact name first, other names too, and forgives accents and dashes', () => {
  expect(stars.name(stars.find('kepler-186')[0]!)).toBe('Kepler-186')
  expect(stars.name(stars.find('alpha canis majoris')[0]!)).toBe('Sirius')
  expect(stars.name(stars.find('xi bootis')[0]!)).toBe('Xi Boötis')
  expect(stars.name(stars.find('barnards star')[0]!)).toBe('Barnard’s Star')
  expect(stars.find('sun')[0]).toBe(SUN)
  for (const text of ['kepler 16', 'Kepler16', 'KEPLER-16']) expect(stars.name(stars.find(text)[0]!)).toBe('Kepler-16')
  expect(stars.name(stars.find('GJ 581')[0]!)).toBe('Gliese 581')
  expect(stars.name(stars.find('hd 10700')[0]!)).toBe('Tau Ceti')
  expect(stars.name(stars.find('kepler-90')[0]!)).toBe('Kepler-90')
  expect(stars.name(stars.find('garnet star')[0]!)).toBe('Garnet Star')
  expect(stars.find('no such star')).toEqual([])
  expect(stars.find('  ')).toEqual([])
})

test('no planet is heavier than its size allows, and estimates are not passed off as measured', () => {
  for (const list of Object.values(stars.list.planets)) for (const [name, , , , mass, size, , , flags] of list) {
    if (!name.startsWith('PSR')) expect(mass / size ** 3 * 5.51, name).toBeLessThan(31 + 0.02 * mass)
    expect(flags).toBeWithin(0, 16)
  }
  const planet = (name: string) => stars.system(star(name.replace(/ [b-i]$/, ''))).planets.find((p) => p.name === name)!
  expect(planet('Kepler-80 f')).toMatchObject({ weight: 'guess', measured: true })
  expect(planet('Kepler-186 f').about).toContain('Not all astronomers agree')
})

test('no star is its own companion', () => {
  for (const [i, [name]] of Object.entries(stars.list.second)) expect(name).not.toBe(stars.name(+i))
  const { world } = visit(stars.system(star('Gliese 667 C')))
  expect(world.get('sun').body.name).toBe('Gliese 667 C')
})

test('the ship still knows where it is when the star is gone', () => {
  const vega = stars.system(star('Vega')), { world, ship } = visit(vega)
  ship.lab.run('Replace Sun')
  for (let i = 0; i < 30; i++) ship.step(1 / 72)
  expect(world.get('sun').exists).toBeFalse()
  expect(systemHere(world)).toBe(vega)
})

test('a star with a companion keeps all its planets', () => {
  let pairs = 0
  for (const i of Object.keys(stars.list.second).map(Number)) {
    if (!stars.hosts[i] || stars.list.own.alpha === i) continue
    pairs++
    const system = stars.system(i), { world } = visit(system)
    for (const { name } of [system.second!, ...system.planets]) expect(named(world, name), name).toBeDefined()
    expect(new Set(world.states.filter(({ exists }) => exists).map(({ body }) => body.id)).size).toBe(2 + system.planets.length)
  }
  expect(pairs).toBeGreaterThan(20)
})

test('a planet of two suns circles them both', () => {
  const { world } = visit(stars.system(star('Kepler-16'))), planet = named(world, 'Kepler-16 b'), a = named(world, 'Kepler-16 A'), b = named(world, 'Kepler-16 B')
  const start = world.ut
  for (let day = 0; day <= 460; day += 5) {
    world.update(start + day, true)
    const middle = a.position.clone().multiplyScalar(a.body.gm!).addScaledVector(b.position, b.body.gm!).divideScalar(a.body.gm! + b.body.gm!)
    expect(planet.position.distanceTo(middle) / AU).toBeWithin(.62, .80)
    expect(a.position.distanceTo(b.position) / AU).toBeWithin(.18, .27)
  }
})

test('systems of every sort hold together: nothing starts inside its star or is torn apart', () => {
  const hosts = Array.from({ length: stars.count }, (_, i) => i).filter((i) => stars.hosts[i])
  const some = [...hosts.filter((_, k) => k % 60 === 0), star('PSR B1257+12'), star('PSR J1719-1438'), star('Kepler-32'), star('Kepler-80'), star('Kepler-186'), star('Helvetios'), star('Aldebaran')]
  for (const i of some) {
    const system = stars.system(i), { world, ship } = visit(system)
    expect(systemHere(world)).toBe(system)
    expect(ship.systems.hull).toBe(1)
    world.update(world.ut + 2, true)
    expect(world.states.filter(({ exists }) => exists), system.name).toHaveLength(1 + system.planets.length + +!!system.second)
  }
})

test('stars without planets can be visited, from a pulsar to a supergiant', () => {
  for (const name of ['Rigel', 'Betelgeuse', 'Van Maanen’s Star', 'PSR B1257+12', 'Wolf 359']) {
    const { world, ship } = visit(stars.system(star(name)))
    expect(ship.jumpTime).toBe(0)
    expect(ship.impact).toBeNull()
    expect(world.get('sun').body.system).toBe(stars.id(star(name)))
    for (let i = 0; i < 300; i++) ship.step(1 / 72)
    expect(ship.systems.lost).toBeFalse()
  }
})

test('in Simulation the ship arrives where its hull can take the heat', () => {
  for (const name of ['Rigel', 'Sirius', 'Mu Columbae', 'Betelgeuse', 'Helvetios', 'Kepler-80', 'Kepler-186', 'TRAPPIST-1']) {
    const { ship } = visit(stars.system(star(name)), true)
    for (let i = 0; i < 72 * 60; i++) ship.step(1 / 72)
    expect(ship.systems.hull, name).toBe(1)
  }
})

test('nobody calls and no survey finds anything of ours at another star', () => {
  const { ship } = visit(stars.system(star('Vega')))
  ship.events.setFrequency('Frequent')
  for (let i = 0; i < 72 * 400; i++) ship.step(1 / 72)
  expect(ship.events.active).toBeUndefined()
  expect(ship.events.records).toHaveLength(0)
  expect(ship.visitor.page(ship).entries).toHaveLength(0)
})

test('a flight at a star of the map is saved and comes back the same', () => {
  const system = stars.system(star('Kepler-186')), { world, ship } = visit(system)
  const file = JSON.parse(JSON.stringify(saveFlight(ship))), next = new World()
  const again = resumeFlight(next, readFlight(file))
  expect(systemHere(next)).toBe(system)
  expect(again.position.distanceTo(ship.position)).toBeLessThan(1e-3)
  expect(next.states.filter(({ exists }) => exists).map(({ body }) => body.name)).toEqual(world.states.filter(({ exists }) => exists).map(({ body }) => body.name))
})

test('the map opens where the ship is, holds the flight and glides to what is picked', () => {
  const world = new World(), ship = new Ship(world, 'earth'), map = new StarMap(stars, SUN), vega = star('Vega')
  ship.openAtlas(map)
  const at = ship.position.clone()
  for (let i = 0; i < 30; i++) ship.step(1 / 72)
  expect(ship.position).toEqual(at)
  map.pick(vega, true)
  for (let i = 0; i < 300; i++) map.step(1 / 72)
  expect(map.centre.distanceTo(stars.at(vega, new Vector3()))).toBeLessThan(.01)
  // Where the pilot is stays in sight.
  expect(map.range).toBeGreaterThan(map.trip(vega))
  map.filter = 'With planets'
  expect([map.shows(vega), map.shows(star('Tau Ceti')), map.shows(star('Kepler-186')), map.shows(stars.index('trappist')!)]).toEqual([true, true, true, true])
  expect(map.shows(star('Wolf 359'))).toBeFalse()
  map.surprise(.5)
  expect(stars.system(map.selected).planets.length).toBeGreaterThan(0)
  ship.closeSurvey()
  expect(ship.surveying).toBeFalse()
  ship.step(1 / 72)
  expect(ship.position).not.toEqual(at)
})
