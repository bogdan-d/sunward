import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Heights } from '../src/sim/elevation.ts'
import { jezero } from '../src/sim/expeditions.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { LostExpedition, Rift, targets } from '../src/sim/rift.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

test('the scout has to gain height, and a partial survey survives recall and a reload', () => {
  const mars = new Heights(new Int16Array(gunzipSync(readFileSync('public/data/mars-heights.bin')).buffer))
  const world = new World()
  world.update(9810, true)
  const ship = new Ship(world, 'earth')
  ship.rate = 100
  ship.lost.stage = 'flight'
  ship.finds.add('shelter')
  ship.flyPass(jezero, mars)
  for (let i = 0; i < 42; i++) ship.step(.05)
  const w = ship.walker!
  expect(w.objective?.key).toBe('shelter')
  w.up.copy(w.objective!.local)
  ship.interact()
  const scout = w.rift!
  expect(scout.drone).toBeTrue()
  scout.step(6.25, 0, 1, false, 0)
  scout.step(.65, -1, 0, false, 0)
  ship.interact()
  expect(scout.scans).toBe(0)
  ship.thrust.y = 1
  for (let i = 0; i < 24; i++) ship.step(.05)
  ship.stop()
  ship.interact()
  expect(scout.scans).toBe(1)
  ship.walk()
  ship.walk()
  const data = saveFlight(ship)
  const copy = resumeFlight(new World(), readFlight(data), new Map([['mars', mars]]))
  expect(copy.lost.scans).toBe(1)
  expect(copy.lost.active).toBeFalse()
  expect(copy.rate).toBe(100)
  const again = new Rift(copy.lost)
  again.position.copy(targets[1])
  again.use()
  expect(again.drone).toBeTrue()
  expect(new Rift(copy.lost).drone).toBeFalse()
  const bad = { ...data, lost: { ...data.lost, scans: 3 } }
  expect(() => resumeFlight(new World(), readFlight(bad), new Map([['mars', mars]]))).toThrow()
})

test('the pilot must recover evidence and board before choosing an outcome', () => {
  const trip = new LostExpedition()
  trip.load({ stage: 'descent', scans: 3 })
  trip.start()
  const walk = new Rift(trip)
  walk.step(1, 0, 0, false, 1)
  expect(walk.position.y).toBe(1.68)
  walk.use()
  expect(walk.taken).toBeFalse()
  walk.position.copy(targets[2])
  walk.use()
  trip.decide('relay')
  expect(trip.finished).toBeFalse()
  trip.active = false
  trip.decide('seal')
  trip.decide('relay')
  expect(trip.stage).toBe('seal')
})

test('sliding along the cave wall keeps motion continuous at the shelter', () => {
  for (const stage of ['flight', 'descent'] as const) {
    const trip = new LostExpedition()
    trip.stage = stage
    const rift = new Rift(trip)
    const previous = rift.position.clone()
    let largest = 0
    for (let i = 0; i < 2600; i++) {
      rift.step(1 / 72, -1, 1, true, 0)
      largest = Math.max(largest, rift.position.distanceTo(previous))
      previous.copy(rift.position)
    }
    expect(rift.position.z).toBeLessThan(-93)
    expect(largest).toBeLessThan(.15)
  }
})
