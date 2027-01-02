import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { landable } from '../src/sim/elevation.ts'
import { EARTH_GM, SOLAR_GM } from '../src/sim/experiment.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { crossTo, homeward, journey, lightYears, planetHere, starBlock, sunFrom, sunlight, SYSTEMS, systemHere, towards } from '../src/sim/neighbours.ts'
import { assay } from '../src/sim/samples.ts'
import { Ship } from '../src/sim/ship.ts'
import { AU, World } from '../src/sim/world.ts'

const find = (id: string) => SYSTEMS.find((system) => system.id === id)!
function visit(id: string) {
  const world = new World()
  world.update(9862, true)
  const ship = new Ship(world, 'earth')
  ship.arcade.enabled = true
  crossTo(ship, find(id))
  for (let i = 0; i < 160; i++) ship.step(1 / 72)
  return { world, ship }
}
const named = (world: World, name: string) => world.states.find((state) => state.exists && state.body.name === name)!

test('every system has its star and planets where they belong, and nothing of ours', () => {
  for (const system of SYSTEMS) {
    const { world, ship } = visit(system.id), sun = world.get('sun')
    expect(systemHere(world)).toBe(system)
    expect(ship.jumpTime).toBe(0)
    expect(world.get('earth').exists).toBeFalse()
    expect(world.states.filter(({ exists }) => exists)).toHaveLength(1 + system.planets.length + +!!system.second)
    expect(sun.body.gm! / SOLAR_GM).toBeCloseTo(system.mass, 6)
    for (const planet of system.planets) {
      const host = planet.around === undefined ? undefined : system.planets[planet.around]!, state = named(world, planet.name), range = state.position.distanceTo((host ? named(world, host.name) : sun).position) / AU
      expect(range).toBeWithin(planet.a * (1 - planet.e) * .999, planet.a * (1 + planet.e) * 1.001)
      // Third law: with the mass of its star, or of its planet for a moon, the distance gives the year to within the rounding of the archive.
      const year = 365.25 * Math.sqrt(planet.a ** 3 / ((host ? host.mass * EARTH_GM / SOLAR_GM : system.mass) + planet.mass * EARTH_GM / SOLAR_GM))
      expect(year / planet.days).toBeWithin(.9, 1.1)
      expect(planetHere(world, state.body.id)).toBe(planet)
    }
  }
})

test('planets go once around in their own year', () => {
  const { world } = visit('trappist'), planet = find('trappist').planets[0]!, state = named(world, planet.name), sun = world.get('sun')
  const from = state.position.clone().sub(sun.position).normalize(), at = new Vector3()
  const start = world.ut
  for (let i = 1; i <= 40; i++) world.update(start + planet.days * i / 40, true)
  expect(at.subVectors(state.position, sun.position).normalize().angleTo(from)).toBeLessThan(.1)
})

test('distances, trips and the Sun in their skies add up', () => {
  expect(lightYears(find('proxima'))).toBeCloseTo(4.24, 2)
  expect(journey(find('proxima')).aboard).toBeCloseTo(3.5, 1)
  expect(journey(find('proxima')).home).toBeCloseTo(5.9, 1)
  for (const system of SYSTEMS) expect(sunFrom(system)).toBeLessThan(6)
  // Alpha and Proxima Centauri are two degrees apart in our sky, and the Sun stands opposite, in Cassiopeia.
  expect(towards(find('alpha')).angleTo(towards(find('proxima'))) * 180 / Math.PI).toBeWithin(2, 2.4)
  const { world } = visit('proxima')
  expect(homeward(world, new Vector3())!.dot(towards(find('proxima')))).toBeCloseTo(-1, 9)
  // Proxima b gets a little over half of Earth's light, and TRAPPIST-1 e about as much.
  expect(sunlight(find('proxima'), find('proxima').planets[1]!)).toBeWithin(.5, .7)
  // Without air, its light is what sets the temperature of a planet: 255 K for Earth, with the air it has not counted.
  for (const system of SYSTEMS) for (const planet of system.planets) if (planet.e < .1 && planet.around === undefined) expect(planet.kelvin / (278 * sunlight(system, planet) ** .25)).toBeWithin(.75, 1.15)
  expect(sunlight(find('trappist'), find('trappist').planets[3]!)).toBeWithin(.55, .75)
})

test('a pilot lands on Proxima b and stands there with almost the weight of home', () => {
  const { world, ship } = visit('proxima'), host = ship.host
  expect(host.body.name).toBe('Proxima b')
  expect(landable(host)).toBeTrue()
  const out = world.get('sun').position.clone().sub(host.position).normalize()
  ship.setArcade(false)
  ship.position.copy(host.position).addScaledVector(out, host.body.radius + 12)
  world.motion(host.body.id, ship.velocity)
  ship.target = host
  ship.step(1 / 72)
  ship.command('Land')
  for (let i = 0; i < 72 * 900 && !ship.landed; i++) ship.step(1 / 72)
  expect(ship.landed).toBeTrue()
  ship.walk(0)
  for (let i = 0; i < 72; i++) ship.step(1 / 72)
  expect(ship.walker!.gravity * 1000).toBeWithin(9.5, 10.5)
  // Gas giants stay out of reach, and so do planets that experiments add at home.
  const giant = visit('gliese')
  expect(landable(named(giant.world, 'Gliese 876 b'))).toBeFalse()
})

test('what belongs to one star does not follow to the next', () => {
  const { world, ship } = visit('ross'), host = ship.host
  ship.logs.set(host, { marks: [{ kind: 'beacon', name: 'Beacon 1', local: new Vector3(1, 0, 0) }] } as never)
  crossTo(ship, find('trappist'))
  for (let i = 0; i < 160; i++) ship.step(1 / 72)
  expect(ship.logs.size).toBe(0)
  expect(world.states.filter(({ exists, body }) => exists && body.system !== 'trappist')).toHaveLength(0)
  expect(ship.orbital.block).toContain('worlds of the Sun')
})

test('a core from a planet that borrows the ground of Mars is not ice, and carries its name', () => {
  const core = { world: 'guest0' as const, site: 'Ross 128 b', look: 'mars' as const, point: [1, 0, 0] as [number, number, number], ut: 9862, height: 0, slope: 3 }
  expect(assay(core).map(({ name }) => name)).toEqual(['Silicates', 'Iron oxides', 'Clay'])
  const { ship } = visit('ross')
  expect(ship.samples.load({ cargo: undefined, records: [core], discoveries: [] })).toBeTrue()
  expect(ship.samples.readings()[0]!.title).toBe('Core · Ross 128 b')
  expect(ship.samples.load({ cargo: undefined, records: [{ ...core, look: 'nowhere' as never }], discoveries: [] })).toBeFalse()
})

test('a flight at another star can be saved, and brings along what waits at home', () => {
  const { ship } = visit('barnard')
  ship.home = '{"version":1}'
  expect(starBlock(ship)).toBe('')
  const copy = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(systemHere(copy.world)?.id).toBe('barnard')
  expect(copy.home).toBe(ship.home)
  expect(copy.host.body.name).toBe('Barnard b')
  // The way home stays open when the star there is gone.
  ship.shatter(ship.world.get('sun'))
  for (let i = 0; i < 10; i++) ship.step(1 / 72)
  expect(systemHere(ship.world)?.id).toBe('barnard')
  // A reset leads home as well.
  ship.lab.run('Reset flight')
  expect(systemHere(ship.world)).toBeUndefined()
  expect(ship.host.body.id).toBe('earth')
})
