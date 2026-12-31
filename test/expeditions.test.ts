import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Heights } from '../src/sim/elevation.ts'
import { fieldSites, trips } from '../src/sim/expeditions.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { surfaceMotion } from '../src/sim/hazards.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight() {
  const world = new World()
  world.update(9810, true)
  return new Ship(world, 'earth')
}

function map(id: string) {
  const file = readFileSync(new URL('../public/data/' + id + '-heights.bin', import.meta.url))
  return new Heights(new Int16Array(gunzipSync(file).buffer))
}

function approach(ship: Ship) {
  ship.thrust.z = -1
  ship.boost = true
  for (let i = 0; i < 500 && !ship.walker!.action; i++) ship.step(.05)
  ship.stop()
}

test('the terrain shortcuts land safely with a walkable approach and preserve field records across trips and saves', () => {
  const maps = new Map([['moon', map('moon')], ['mars', map('mars')]] as const)
  const ship = flight()
  ship.rate = 10
  for (const trip of trips) {
    ship.flyPass(trip, maps.get(trip.id))
    for (let i = 0; i < 42; i++) ship.step(.05)
    expect(ship.landed).toBeTrue()
    expect(ship.rate).toBe(10)
    expect(ship.walker!.objective).toBe(trip.site)
    approach(ship)
    ship.walker!.inspect()
    expect(ship.finds.has(trip.site.key)).toBeTrue()
    ship.walk()
  }
  const file = JSON.parse(JSON.stringify(saveFlight(ship)))
  const copy = resumeFlight(new World(), readFlight(file), maps)
  expect(copy.finds).toEqual(ship.finds)
  expect(copy.landed).toBeTrue()
  file.exploration.finds.push('unknown')
  expect(() => resumeFlight(new World(), readFlight(file), maps)).toThrow()
})

test('crossing into a lava tube keeps the ground position and returns on foot before boarding', () => {
  const ship = flight()
  ship.flyPass(trips.find(t => t.title === 'Marius Hills')!, map('moon'))
  for (let i = 0; i < 42; i++) ship.step(.05)
  const w = ship.walker!
  approach(ship)
  w.inspect()
  const site = w.objective!
  // Walk past the probe before turning north to the tube entrance.
  ship.thrust.x = 1
  ship.boost = true
  for (let i = 0; i < 110; i++) ship.step(.05)
  ship.stop()
  w.face(site.local)
  approach(ship)
  expect(w.nearby?.key).toBe(site.key)
  const entrance = w.up.clone()
  w.inspect()
  expect(w.gallery?.kind).toBe('tube')
  ship.toggleMap()
  ship.useRover()
  w.plant()
  expect(w.map).toBeUndefined()
  expect(w.ground.rover).toBeUndefined()
  expect(w.log.editable).toBeFalse()
  ship.thrust.z = -1
  ship.step(.2)
  expect(w.gallery!.position.z).toBeLessThan(0)
  ship.walk()
  expect(ship.walker!.up).toEqual(entrance)
  expect(ship.walker!.gallery).toBeUndefined()
  ship.walk()
  expect(ship.walker).toBeNull()
})

test('a saved final descent onto newly occupied ground and an automatic landing both divert safely', () => {
  const ship = flight(), trip = trips[0]!, heights = map(trip.id)
  ship.flyPass(trip, heights)
  for (let i = 0; i < 42; i++) ship.step(.05)
  ship.walk()
  const g = ship.ground!, site = trip.site.local
  g.parked = null
  const up = site.clone().applyQuaternion(g.host.spin)
  const offset = up.clone().multiplyScalar(g.radius(site) + g.stand + .005)
  ship.position.copy(g.host.position).add(offset)
  surfaceMotion(ship.world, g.host, offset, ship.velocity)
  ship.velocity.addScaledVector(up, -.002)
  g.sample(ship)
  ship.planLanding()
  ship.planner!.pick(site, trip.title)
  ship.finishPlan('Guide')
  const old = saveFlight(ship)
  old.command = 'Land'
  const restored = resumeFlight(new World(), readFlight(old), new Map([[trip.id, heights]]))
  restored.paused = false
  ship.site = null
  ship.command('Land')
  for (const pilot of [restored, ship]) {
    expect(pilot.autopilot?.command).toBe('Land')
    for (let i = 0; pilot.autopilot && i < 1200; i++) pilot.step(.05)
    expect(pilot.landed).toBeTrue()
    expect(pilot.ground!.local.distanceTo(site) * g.host.body.radius).toBeGreaterThan(.034)
  }
})

test('deployment beside the crawler leaves space for Lynx and its driver', () => {
  const ship = flight()
  ship.flyPass(trips.find(t => t.id === 'mars')!, map('mars'))
  for (let i = 0; i < 42; i++) ship.step(.05)
  approach(ship)
  const w = ship.walker!, crawler = fieldSites('mars').find(s => s.kind === 'rover')!
  const metres = ship.host.body.radius * 1000
  ship.useRover()
  expect(w.ground.rover!.up.distanceTo(crawler.local) * metres).toBeGreaterThan(4.6)
  ship.useRover()
  expect(ship.driving).toBeDefined()
  ship.useRover()
  expect(ship.driving).toBeUndefined()
  expect(w.up.distanceTo(crawler.local) * metres).toBeGreaterThan(2.6)
})
