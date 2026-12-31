import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { iceCamp } from '../src/sim/expeditions.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight() {
  const world = new World()
  world.update(9810, true)
  const ship = new Ship(world, 'earth')
  ship.rate = 100
  return ship
}

function run(ship: Ship, seconds: number) {
  for (let i = 0; i < Math.round(20 * seconds); i++) ship.step(.05)
}

function enter(ship: Ship) {
  ship.flyPass(iceCamp)
  run(ship, 2.1)
  expect(ship.walker?.dive).toBe(ship.europa)
  expect(ship.landed).toBeTrue()
  expect(ship.rate).toBe(100)
  return ship.europa
}

function survey(ship: Ship) {
  const d = enter(ship)
  for (const point of [new Vector3(-6, 0, 4), new Vector3(6, 0, 4), new Vector3()]) {
    d.look(0, d.bearing(point))
    ship.thrust.z = -1
    run(ship, (Math.hypot(point.x - d.position.x, point.z - d.position.z) - 2) / 1.7)
    ship.stop()
    if (!point.x) {
      for (let i = 0; i < 80 && d.stress < .5; i++) run(ship, .05)
      ship.interact()
      expect(d.drilling).toBeFalse()
      for (let i = 0; i < 80 && d.stress >= .5; i++) run(ship, .05)
    }
    ship.interact()
  }
  expect(d.drilling).toBeTrue()
  run(ship, 1)
  expect(d.progress).toBeCloseTo(.2)
  return d
}

test('the drill waits out ice motion and retains its progress after a flight save', () => {
  const ship = flight(), d = survey(ship)
  run(ship, 3)
  expect(d.drilling).toBeFalse()
  const atRest = d.progress
  run(ship, 1)
  expect(d.progress).toBe(atRest)
  ship.walk()
  const file = JSON.parse(JSON.stringify(saveFlight(ship)))
  const copy = resumeFlight(new World(), readFlight(file))
  const restored = enter(copy)
  expect(restored.progress).toBe(atRest)
  expect(restored.scans).toBe(3)
  expect(restored.flex).toEqual(d.flex)
  file.europa.scans = 1
  expect(() => resumeFlight(new World(), readFlight(file))).toThrow()
})

test('the pilot can follow successive returns, head home and bring a dive log back to the helm', () => {
  const ship = flight(), d = survey(ship)
  run(ship, 12)
  ship.interact()
  expect(d.inTransit).toBeTrue()
  ship.thrust.z = -1
  run(ship, 3)
  expect(d.position.z).toBe(0)
  ship.stop()
  run(ship, 2.1)
  expect(d.submerged).toBeTrue()
  ship.interact()
  expect(d.listening).toBeTrue()
  run(ship, 1.4)
  const fix = d.echo.clone()
  run(ship, 2)
  expect(d.echo.equals(fix)).toBeTrue()
  expect(d.contact.distanceTo(fix)).toBeGreaterThan(1)
  ship.paused = true
  const p = d.position.clone()
  run(ship, 1)
  expect(d.position.equals(p)).toBeTrue()
  ship.paused = false
  for (let i = 0; i < 16 && !d.witnessed; i++) {
    d.look(0, d.bearing(d.target))
    ship.thrust.z = -1
    run(ship, Math.min(1.7, Math.max(0, (d.distance - 6) / 5)))
    ship.stop()
    ship.interact()
    run(ship, 1.2)
  }
  expect(d.witnessed).toBeTrue()
  // Either button may still be pressed while waiting for the last echo.
  ship.interact()
  ship.interact(true)
  expect(d.choosing).toBeTrue()
  expect(d.home).toBeFalse()
  run(ship, 2)
  ship.interact(true)
  expect(d.home).toBeTrue()
  d.look(0, d.bearing(d.target))
  ship.thrust.z = -1
  for (let i = 0; i < 500 && !d.dock; i++) run(ship, .05)
  ship.stop()
  expect(d.dock).toBeTrue()
  ship.interact()
  run(ship, 7.6)
  expect(d.submerged).toBeFalse()
  expect(d.log).toBeTruthy()
  ship.walk()
  const copy = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(copy.europa.log).toBe(d.log)
  copy.liftOff()
  expect(copy.landed).toBeFalse()
})

test('an early recall keeps the shaft accessible without granting an unearned recording', () => {
  const ship = flight(), d = survey(ship)
  run(ship, 12)
  d.beacon = new Vector3(15, -12, 4)
  ship.interact()
  run(ship, 5.2)
  ship.thrust.z = -1
  run(ship, 2)
  ship.walk()
  expect(ship.thrust.length()).toBe(0)
  expect(d.submerged).toBeFalse()
  expect(d.log).toBe('')
  ship.interact()
  expect(d.submerged).toBeTrue()
  expect(d.fix).toBeFalse()
  ship.walk()
  ship.walk()
  const copy = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(enter(copy).beacon?.toArray()).toEqual([15, -12, 4])
})
