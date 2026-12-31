import { expect, test } from 'bun:test'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function run(ship: Ship, seconds: number) {
  for (let i = 0; i < Math.round(20 * seconds); i++) ship.step(.05)
}

function start() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  ship.systems.mode(true)
  ship.missions.light.start(ship)
  run(ship, 3)
  const port = ship.missions.light.port!
  expect(ship.contact).toBe(port)
  ship.dock(port)
  run(ship, 23)
  expect(ship.moored).toBe(port)
  return ship
}

function board(ship: Ship) {
  ship.changeSeat()
  const v = ship.interior!
  v.deck = 'Airlock'
  v.position.set(0, .32, 0)
  v.use('Cycle out')
  run(ship, 2)
  v.position.set(3, .32, -14)
  return v
}

test('the falling station and repair state survive a docked save and an orbital burn changes the shared trajectory', () => {
  const s = start()
  const v = board(s)
  v.interact('Pump B · 8 A')
  v.interact('Flood with foam')
  v.position.x = -3
  v.interact('Pour 3 L')
  v.interact('Pour 4 L')
  v.position.x = 3
  v.interact('Start auxiliary')
  expect(s.missions.light.power).toBeTrue()
  v.position.set(0, .32, 0)
  v.use('Cycle in')
  run(s, 2)
  s.changeSeat()
  const ship = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(s)))))
  const light = ship.missions.light
  expect(ship.moored).toBe(light.port!)
  expect(light.power).toBeTrue()
  expect(light.remaining).toBe(s.missions.light.remaining)
  const a = ship.altitude
  ship.paused = false
  run(ship, 20)
  expect(ship.altitude).toBeLessThan(a - 500)
  const visitor = board(ship)
  visitor.position.set(0, .32, -22)
  visitor.interact('Ride to habitat')
  run(ship, 6)
  visitor.position.set(-11, .32, -30.5)
  visitor.interact('Drop shutter now')
  visitor.position.x = 11
  visitor.interact('Lock · 6 to 2')
  visitor.position.set(3, .32, -34)
  visitor.interact('Exhaust from nose')
  run(ship, light.remaining - 195)
  expect(visitor.station.floating).toBeTrue()
  const view = ship.view.clone()
  run(ship, 1)
  expect(view.angleTo(ship.view)).toBeLessThan(.002)
  visitor.interact('Fire engines')
  expect(visitor.station.floating).toBeFalse()
  expect(light.safe).toBeTrue()
  const after = ship.altitude
  ship.rate = 10
  run(ship, 48)
  expect(ship.moored).toBe(light.port!)
  expect(Math.abs(ship.altitude - after)).toBeLessThan(5)
  expect(ship.systems.lost).toBeFalse()
})

test('the deadline respects pause and releases a visitor from a lost station with a short radiation screen', () => {
  const ship = start(), light = ship.missions.light
  const visitor = board(ship)
  visitor.position.set(0, .32, -19.9)
  run(ship, 1)
  expect(visitor.station.gate).toBe(0)
  const left = light.remaining
  ship.paused = true
  run(ship, 3)
  expect(light.remaining).toBe(left)
  ship.paused = false
  ship.rate = 10
  run(ship, left / 10 + .5)
  expect(light.port!.lost).toBeTrue()
  expect(ship.moored).toBeUndefined()
  expect(ship.contact).toBeUndefined()
  expect(ship.interior).toBeUndefined()
  expect(ship.systems.lost).toBeFalse()
  expect(ship.altitude).toBeGreaterThan(1000)
  expect(ship.systems.space.belts).toBe(0)
  expect(ship.paused).toBeTrue()
  expect(ship.rate).toBe(10)
  ship.paused = false
  run(ship, 10)
  expect(ship.systems.space.belts).toBeGreaterThan(1)
})

test('arcade thrust after early separation does not recapture the falling station', () => {
  const ship = start()
  ship.systems.mode(false)
  ship.undock()
  const initial = ship.altitude
  ship.thrust.z = 1
  run(ship, .5)
  ship.thrust.z = 0
  run(ship, 60)
  expect(Math.abs(ship.altitude - initial)).toBeLessThan(100)
})

test('changing gravity in the flight lab preserves a docked rescue across reloads', () => {
  const ship = start()
  ship.lab.cycleGravity()
  const restored = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(restored.moored).toBe(restored.missions.light.port!)
  expect(restored.world.sandbox?.gravity).toBe(ship.world.sandbox!.gravity)
  ship.world.sandbox!.dispose()
  restored.world.sandbox!.dispose()
})

test('the first accelerated frame after jumping into the rescue corridor is protected', () => {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  ship.systems.mode(true)
  ship.missions.light.start(ship)
  ship.rate = 100
  while (ship.jumpTime) ship.step(.1)
  ship.step(.1)
  expect(ship.systems.space.belts).toBe(0)
  expect(ship.systems.hull).toBe(1)
})
