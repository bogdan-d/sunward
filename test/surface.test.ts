import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { Heights, landable } from '../src/sim/elevation.ts'
import { surfaceMotion } from '../src/sim/hazards.ts'
import { Ship } from '../src/sim/ship.ts'
import { KEEL, STAND } from '../src/sim/surface.ts'
import { World } from '../src/sim/world.ts'

function map(id: string) {
  const grid = gunzipSync(readFileSync(new URL('../public/data/' + id + '-heights.bin', import.meta.url)))
  return new Heights(new Int16Array(grid.buffer, grid.byteOffset, grid.byteLength / 2))
}

function at(lat: number, lon: number) {
  const a = lat * Math.PI / 180, b = lon * Math.PI / 180
  return new Vector3(Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b))
}

function launch(from: 'moon' | 'earth') {
  const world = new World()
  world.update(9856.5, true)
  const ship = new Ship(world, from)
  ship.systems.mode(true)
  return ship
}

test('the packed grids place Olympus Mons, Hellas and the Pacific in the correct hemispheres', () => {
  const mars = map('mars'), earth = map('earth')
  expect(mars.at(at(18.65, -133.8))).toBeGreaterThan(18)
  expect(mars.at(at(-42.4, 70.5))).toBeLessThan(-5)
  expect(mars.at(at(0, -180))).toBeCloseTo(mars.at(at(0, 180)), 6)
  expect(earth.at(at(0, -160))).toBe(0)
  expect(earth.at(at(37, -109))).toBeGreaterThan(1)
})

test('the gear can settle on a rotating world only within touchdown limits', () => {
  const attempt = (gear: boolean, down: number, drift: number, tilt: number) => {
    const ship = launch('earth'), g = ship.ground!, earth = g.host
    const site = at(37, -109), up = site.clone().applyQuaternion(earth.spin)
    const offset = up.clone().multiplyScalar(g.radius(site) + (gear ? STAND : KEEL) + 0.00004)
    ship.gear = gear
    ship.position.copy(earth.position).add(offset)
    ship.attitude.setFromUnitVectors(new Vector3(0, 1, 0), up)
    ship.steer(tilt, 0)
    surfaceMotion(ship.world, earth, offset, ship.velocity)
    ship.velocity.addScaledVector(up, -down).addScaledVector(new Vector3(1, 0, 0).cross(up).normalize(), drift)
    g.sample(ship)
    ship.step(0.05)
    return ship
  }
  expect(attempt(true, 0.0014, 0, 0).landed).toBe(true)
  expect(attempt(false, 0.0014, 0, 0).systems.lost).toBe(true)
  expect(attempt(true, 0.006, 0, 0).systems.lost).toBe(true)
  expect(attempt(true, 0.0014, 0.004, 0).systems.lost).toBe(true)
  expect(attempt(true, 0.0014, 0, 0.4).systems.lost).toBe(true)
})

test('a lunar landing stays fixed to the terrain while walking, lifting off and settling manually at 100×', () => {
  const ship = launch('moon'), g = ship.ground!
  g.heights = map('moon')
  ship.rate = 100
  ship.command('Land')
  for (let i = 0; i < 1000 && ship.autopilot; i++) ship.step(0.05)
  expect(ship.landed).toBe(true)
  expect(ship.gear).toBe(true)
  const start = ship.position.clone(), local = g.local.clone()
  ship.walk()
  const distance = ship.walker!.distance
  ship.thrust.z = -1
  for (let i = 0; i < 40; i++) ship.step(0.05)
  expect(distance - ship.walker!.distance).toBeCloseTo(0.0033, 5)
  expect(ship.position.distanceTo(start)).toBeGreaterThan(1000)
  const station = ship.position.clone().sub(g.host.position).applyQuaternion(g.host.spin.clone().invert())
  expect(station.length() - g.radius(local)).toBeCloseTo(STAND, 6)
  expect(station.normalize().distanceTo(local)).toBeLessThan(1e-8)
  ship.walk()
  ship.liftOff()
  for (let i = 0; i < 100; i++) ship.step(0.05)
  expect(ship.hovering).toBe(true)
  expect(g.height).toBeCloseTo(0.06, 2)
  ship.thrust.y = -1
  for (let i = 0; i < 20 && !ship.landed; i++) ship.step(0.05)
  expect(ship.landed).toBe(true)
  expect(ship.rate).toBe(100)
  expect(ship.impact).toBeNull()
})

test('autoland transfers to a solid destination and waits above the terrain during a survey', () => {
  const ship = launch('earth')
  for (const id of ['sun', 'jupiter', 'phobos', 'voyager1'] as const) expect(landable(ship.world.get(id))).toBe(false)
  ship.target = ship.world.get('mars')
  ship.command('Land')
  ship.rate = 100
  for (let i = 0; i < 3000 && ship.ground?.host !== ship.target; i++) ship.step(0.05)
  const g = ship.ground!
  expect(g.host).toBe(ship.target)
  g.surveying = true
  for (let i = 0; i < 500; i++) ship.step(0.05)
  expect(g.height).toBeGreaterThan(35)
  g.heights = map('mars')
  g.surveying = false
  for (let i = 0; i < 1000 && ship.autopilot; i++) ship.step(0.05)
  expect(ship.landed).toBe(true)
  expect(ship.reference.body.id).toBe('mars')
  expect(ship.systems.lost).toBe(false)
})

test('a fast transfer to a small moon leaves room and power for the final burn', () => {
  const ship = launch('earth')
  ship.target = ship.world.get('miranda')
  ship.command('Land')
  ship.rate = 100
  for (let i = 0; i < 2400 && ship.autopilot; i++) ship.step(0.05)
  expect(ship.landed).toBe(true)
  expect(ship.reference.body.id).toBe('miranda')
  expect(ship.systems.offline).toBe(false)
})
