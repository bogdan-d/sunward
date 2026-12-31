import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { Heights } from '../src/sim/elevation.ts'
import { polar } from '../src/sim/expeditions.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { Umbra, stations } from '../src/sim/umbra.ts'
import { World } from '../src/sim/world.ts'

test('three separated surface receivers locate the same signal from different baselines', () => {
  for (const offset of [-.35, 0, .35]) {
    const u = new Umbra().visit()
    u.use()
    expect(u.instruments).toHaveLength(0)
    for (let i = 0; i < 3; i++) {
      const angle = 2 * Math.PI * i / 3 + offset
      const r = 17 + 3 * i
      u.position.set(Math.sin(angle) * r, 1.68, Math.cos(angle) * r + 1.6)
      u.use()
      u.use()
      expect(u.instruments).toHaveLength(i + 1)
    }
    expect(u.source!.distanceTo(new Vector3(13, 0, -9))).toBeLessThan(1e-8)
  }
  expect(new Umbra().load({ probes: [[0, 20], [0, 20], [0, 20]], open: true, tuned: 1 })).toBeFalse()
  expect(new Umbra().load({ probes: [], open: false, tuned: 2 })).toBeFalse()
})

test('the lunar survey survives the return up the shaft and a helm save without changing flight rate', () => {
  const heights = new Heights(new Int16Array(gunzipSync(readFileSync('public/data/moon-heights.bin')).buffer))
  const world = new World()
  world.update(9907, true)
  const ship = new Ship(world, 'earth')
  ship.rate = 100
  ship.flyPass(polar, heights)
  for (let i = 0; i < 42; i++) ship.step(.05)
  const u = ship.walker!.polar!
  for (const [x, z] of [[0, 24], [21, -11], [-19, -10]] as const) {
    u.position.set(x, 1.68, z)
    ship.interact()
  }
  u.position.copy(u.source!).add(new Vector3(0, 1.68, 3))
  ship.interact()
  ship.interact()
  expect(u.inside).toBeFalse()
  for (let j = 0; j < 65; j++) ship.step(.05)
  ship.interact()
  expect(u.inside).toBeTrue()
  for (const [i, station] of stations.entries()) {
    u.position.copy(station).multiplyScalar(.8)
    if (i === 0) {
      ship.interact()
      expect(u.tuned).toBe(0)
      for (let j = 0; j < 30; j++) ship.step(.05)
    }
    for (let turn = 0; turn < 3 && u.dial !== u.channel; turn++) ship.interact(true)
    ship.interact()
    for (let j = 0; j < 75; j++) ship.step(.05)
  }
  expect(u.tuned).toBe(3)
  ship.paused = true
  ship.interact()
  expect(u.choice).toBeUndefined()
  ship.paused = false
  ship.interact(true)
  expect(u.choice).toBe('rest')
  ship.walk()
  expect(ship.walker?.polar?.inside).toBeFalse()
  ship.walk()
  const file = JSON.parse(JSON.stringify(saveFlight(ship)))
  const maps = new Map([['moon', heights]] as const)
  const loaded = resumeFlight(new World(), readFlight(file), maps)
  expect(loaded.rate).toBe(100)
  expect(loaded.umbra.snapshot()).toEqual(u.snapshot())
  file.umbra.tuned = 2
  expect(() => resumeFlight(new World(), readFlight(file), maps)).toThrow()
})
