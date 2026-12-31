import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { REACH } from '../src/sim/parked-rover.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { Ship } from '../src/sim/ship.ts'
import { Site } from '../src/sim/site.ts'
import { LocalFrame } from '../src/sim/surface-nav.ts'
import { World } from '../src/sim/world.ts'

// Enceladus has no height map, so its terrain never depends on a download.
const HOST = 'enceladus'

function land(ship: Ship, at?: Vector3) {
  const { target } = ship
  if (at) {
    ship.site = new Site(target, new Vector3(1, 0, 0), at)
    ship.site.searching = false
  }
  ship.rate = 100
  ship.command('Land')
  for (let i = 0; i < 2000 && !ship.landed; i++) ship.step(0.05)
  expect(ship.landed).toBe(true)
}

function fly(ship: Ship, id: 'enceladus' | 'moon' | 'saturn') {
  ship.target = ship.world.get(id)
  ship.jump()
  for (let i = 0; i < 42; i++) ship.step(0.05)
  expect(ship.host.body.id).toBe(id)
}

/** Lynx deployed on Enceladus with a part-used battery and its lights off. The pilot is back at the helm. */
function camp() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, HOST)
  land(ship)
  ship.useRover()
  const rover = ship.ground!.rover!
  rover.charge = 0.39
  rover.lights = false
  ship.walk()
  return { ship, rover, spot: rover.up.clone() }
}

const reload = (ship: Ship) => resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))

test('Lynx stows on departure unless told to stay, and the choice can be withdrawn', () => {
  const { ship } = camp()
  ship.lynx.stay()
  expect(ship.lynx.status!.state).toBe('Staying')
  expect(reload(ship).lynx.status!.state).toBe('Staying')
  ship.lynx.stay()
  expect(ship.lynx.status!.state).toBe('Deployed')
  ship.liftOff()
  expect(ship.lynx.status).toBeUndefined()

  const other = camp().ship
  fly(other, 'moon')
  expect(other.lynx.status).toBeUndefined()
  land(other)
  expect(other.roverAction).toBe('Deploy rover')
})

test('a rover left at takeoff keeps its place and condition across worlds, a save and a new landing', () => {
  const { ship, rover, spot } = camp()
  ship.lynx.stay(true)
  ship.liftOff()
  for (let i = 0; i < 20; i++) ship.step(0.05)
  expect(ship.ground!.rover).toBe(rover)
  fly(ship, 'moon')
  land(ship)
  expect(ship.ground!.rover).toBeUndefined()
  expect(ship.roverAction).toBeUndefined()
  ship.useRover()
  expect(ship.ground!.rover).toBeUndefined()

  const copy = reload(ship)
  const status = copy.lynx.status!
  expect(status).toMatchObject({ state: 'Left', world: copy.world.get(HOST), charge: 0.39, lights: false, range: undefined })
  copy.paused = false
  fly(copy, HOST)
  const pin = new Site(copy.target, new Vector3(1, 0, 0), new Vector3(1, 0, 0))
  pin.locate(status.latitude, status.longitude)
  expect(pin.local.distanceTo(spot)).toBeLessThan(1e-12)
  land(copy, new LocalFrame(spot, copy.target.body.radius).point(0.09, 0))
  const found = copy.ground!.rover!
  expect(found.centre.equals(rover.centre)).toBe(true)
  expect(found.attitude.equals(rover.attitude)).toBe(true)
  expect(found.ground).toBe(copy.ground!)
  expect([found.charge, found.lights]).toEqual([0.39, false])
  copy.walk()
  expect(copy.surfaceLog!.marks.filter(m => m.kind === 'rover').map(m => m.local)).toEqual([found.up])
  copy.walk()

  // It remains an outpost until someone loads it.
  copy.liftOff()
  expect(copy.lynx.status!.state).toBe('Left')
  fly(copy, HOST)
  land(copy, new LocalFrame(spot, copy.target.body.radius).point(0.09, 0))
  copy.useRover()
  expect(copy.lynx.status).toBeUndefined()
  expect(copy.roverAction).toBe('Deploy rover')
})

test('a direct jump also leaves Lynx, and only a nearby ship can load it', () => {
  const { ship, spot } = camp()
  ship.lynx.stay(true)
  fly(ship, HOST)
  expect(ship.lynx.status!.state).toBe('Left')
  land(ship, new LocalFrame(spot, ship.target.body.radius).point(2, 0))
  expect(ship.lynx.status!.range).toBeGreaterThan(REACH)
  expect(ship.lynx.remains).toBe(true)
  expect(ship.roverAction).toBeUndefined()
  const copy = reload(ship)
  expect(copy.ground!.rover!.up.distanceTo(spot)).toBeLessThan(1e-12)
  expect(copy.roverAction).toBeUndefined()
})

test('landing on top of Lynx moves it clear of the hull in the same condition', () => {
  const { ship, spot } = camp()
  ship.lynx.stay(true)
  ship.liftOff()
  fly(ship, HOST)
  land(ship, spot)
  const { status } = ship.lynx, rover = ship.ground!.rover!
  expect(status!.range).toBeGreaterThan(0.024)
  expect(status!.range).toBeLessThan(0.1)
  expect(status!.charge).toBe(0.39)
  expect(rover.canExit).toBe(true)
  expect(ship.roverAction).toBe('Retrieve rover')
})

test('a Kestrel crew can drive Lynx but not load it or deploy another', () => {
  const { ship, spot } = camp()
  ship.lynx.stay(true)
  fly(ship, HOST)
  ship.launch()
  expect(ship.name).toBe('Kestrel')
  land(ship, new LocalFrame(spot, ship.target.body.radius).point(0.04, 0))
  expect(ship.roverAction).toBeUndefined()
  ship.walk()
  ship.walker!.up.copy(ship.ground!.rover!.up)
  expect(ship.roverAction).toBe('Enter rover')
  ship.useRover()
  expect(ship.driving).toBe(ship.ground!.rover!)
  ship.walk()
  ship.walk()
  ship.liftOff()
  expect(ship.lynx.status!.state).toBe('Left')
})

test('a destroyed flight reference blocks saving until navigation catches up', () => {
  const { ship } = camp(), { world } = ship
  world.sandbox = new Sandbox(world)
  world.sandbox.change({ kind: 'remove', id: HOST })
  world.update(world.ut, true)
  expect(() => saveFlight(ship)).toThrow('navigation reference')
})

test('Lynx is lost with its world and Reset flight returns it to the hold', () => {
  const { ship } = camp()
  ship.lynx.stay(true)
  fly(ship, 'moon')
  const { world } = ship, sim = world.sandbox = new Sandbox(world)
  sim.change({ kind: 'remove', id: HOST })
  world.update(world.ut, true)
  expect(ship.lynx.status!.state).toBe('Lost')
  expect(reload(ship).lynx.status!.state).toBe('Lost')
  land(ship)
  expect(ship.roverAction).toBeUndefined()
  ship.lab.run('Reset flight')
  expect(ship.lynx.status).toBeUndefined()
  land(ship)
  expect(ship.roverAction).toBe('Deploy rover')
})

test('saves reject two rovers or a damaged record, and still accept files from before Lynx could stay', () => {
  const { ship } = camp()
  const file = JSON.parse(JSON.stringify(saveFlight(ship)))
  const { rover } = file.exploration
  const twice = structuredClone(file)
  twice.exploration.left = { ...rover, id: 'moon' }
  expect(() => resumeFlight(new World(), readFlight(twice))).toThrow('Invalid flight save')
  const damaged = structuredClone(file)
  delete damaged.exploration.rover
  damaged.exploration.left = { ...rover, id: HOST, charge: 2 }
  expect(() => resumeFlight(new World(), readFlight(damaged))).toThrow('Invalid flight save')
  delete file.exploration.rover.staying
  expect(resumeFlight(new World(), readFlight(file)).lynx.status!.state).toBe('Deployed')
})

test('resetting on foot does not shift the saved surface target', () => {
  const { ship } = camp()
  ship.walk()
  ship.walker!.plant()
  const log = ship.surfaceLog!
  log.rename('Vent')
  ship.lab.run('Reset flight')
  const copy = reload(ship)
  expect(copy.logs.get(copy.world.get(HOST))!.target?.name).toBe('Vent')
})
