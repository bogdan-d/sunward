import { expect, test } from 'bun:test'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function pilot() {
  const world = new World()
  world.update(9800, true)
  const sim = world.sandbox = new Sandbox(world)
  sim.change({ kind: 'remove', id: 'mars' })
  world.update(world.ut, true)
  return new Ship(world, 'moon')
}

test('resuming a shuttle restores the moving carrier, systems and pending impulse on a private world', () => {
  const ship = pilot()
  ship.rockets = true
  ship.rate = 10
  ship.systems.mode(true)
  ship.systems.hull = 0.62
  ship.launch()
  ship.systems.shields = false
  ship.thrust.z = -1
  ship.step(0.05)
  ship.steer(0.3, -0.5)
  ship.planBurn()
  ship.planning!.set('Delay', 2)
  ship.planning!.set('Radial', 20)
  ship.finishBurn(true)
  const raw = JSON.parse(JSON.stringify(saveFlight(ship)))
  const loaded = resumeFlight(new World(), readFlight(raw))
  expect(loaded.paused).toBe(true)
  expect(loaded.attitude.equals(ship.attitude)).toBe(true)
  expect(loaded.shuttle.tank.fuel).toBe(ship.shuttle.tank.fuel)
  expect(loaded.carrier.hull).toBe(ship.carrier.hull)
  expect(loaded.shuttle.shields).toBe(false)
  expect(loaded.world.get('mars').exists).toBe(false)
  expect(loaded.world.sandbox?.recording).toBeFalsy()
  loaded.paused = false
  for (let i = 0; i < 10; i++) {
    ship.step(0.05)
    loaded.step(0.05)
  }
  expect(loaded.burn).toBeUndefined()
  expect(loaded.position.distanceTo(ship.position)).toBeLessThan(1e-6)
  expect(loaded.velocity.distanceTo(ship.velocity)).toBeLessThan(1e-8)
  expect(loaded.mothership!.position.distanceTo(ship.mothership!.position)).toBeLessThan(1e-6)
  loaded.lab.run('Reset flight')
  expect(loaded.world.ut).toBe(9800)
  expect(loaded.world.get('mars').exists).toBe(false)
  expect(ship.world.ut).toBeGreaterThan(9800)
})

test('a surface save recovers a parked rover, battery and the selected beacon without duplicating landmarks', () => {
  const ship = pilot()
  ship.rate = 100
  ship.command('Land')
  for (let i = 0; i < 500 && ship.autopilot; i++) ship.step(0.05)
  ship.useRover()
  ship.walker!.plant()
  ship.surfaceLog!.rename('South rim')
  const buggy = ship.ground!.rover!
  buggy.charge = 0.39
  ship.walk()
  const loaded = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(loaded.landed).toBe(true)
  expect(loaded.ground!.rover!.centre.equals(buggy.centre)).toBe(true)
  expect(loaded.ground!.rover!.attitude.equals(buggy.attitude)).toBe(true)
  expect(loaded.ground!.rover!.charge).toBe(0.39)
  expect(loaded.surfaceLog!.marks.length).toBe(ship.surfaceLog!.marks.length)
  loaded.walk()
  expect(loaded.surfaceLog!.target?.name).toBe('South rim')
  expect(loaded.surfaceLog!.marks.filter(m => m.kind === 'rover').length).toBe(1)
})

test('incompatible or damaged saves leave the active world and systems intact', () => {
  const ship = pilot()
  const { world } = ship, sim = world.sandbox, ut = world.ut, where = world.get('moon').position.clone()
  const copy = saveFlight(ship)
  expect(() => readFlight({ ...copy, version: 72 })).toThrow()
  const another = new World()
  another.update(13000, true)
  const invalid = saveFlight(new Ship(another, 'earth'))
  invalid.carrier.fuel = -1
  expect(() => resumeFlight(world, readFlight(invalid))).toThrow()
  expect(world.sandbox).toBe(sim)
  expect(world.get('mars').exists).toBe(false)
  expect(world.ut).toBe(ut)
  expect(world.get('moon').position.equals(where)).toBe(true)
  expect(ship.carrier.tank.fraction).toBe(1)
})
