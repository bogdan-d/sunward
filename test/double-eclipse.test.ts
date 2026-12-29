import { expect, test } from 'bun:test'
import { body } from '../src/data/bodies.ts'
import { doubleEclipse, doubleEclipseAt } from '../src/sim/double-eclipse.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { epoch } from '../src/sim/scenarios.ts'
import { sharedCoverage, transmission } from '../src/sim/shadow.ts'
import { World } from '../src/sim/world.ts'
import { Lighting } from '../src/view/lighting.ts'

const start = epoch(2027), minute = 1 / 1440

function launch(...parameters: number[]) {
  const world = new World()
  world.update(start, true)
  const { changes } = doubleEclipse(world, ...parameters)
  const sim = world.sandbox = new Sandbox(world)
  sim.record()
  for (const change of changes) sim.change(change)
  const at = (minutes: number) => {
    world.update(start + minutes * minute, true)
    return doubleEclipseAt(world)
  }
  const initial = at(0)
  return { world, sim, at, initial, iris: world.states.find(s => s.exists && s.body.name === 'Iris')!.body.id }
}

test('opposing bound orbits cast two shadows before the silhouettes cross at sea level', () => {
  const { at, initial, world, iris } = launch()
  const moonOrbit = world.orbit('moon')!, irisOrbit = world.orbit(iris)!
  expect(moonOrbit.closed && irisOrbit.closed).toBe(true)
  expect(moonOrbit.normal.dot(irisOrbit.normal)).toBeLessThan(-0.99)
  const light = new Lighting(body('earth'))
  light.update(world)
  expect(light.uniforms.uOccluderCount.value[0]).toBe(2)
  expect(initial.moon.obscuration).toBeGreaterThan(0.5)
  expect(initial.iris.obscuration).toBe(0)
  const ingress = at(10)
  expect(ingress.iris.obscuration).toBeGreaterThan(0)
  expect(ingress.shared).toBe(0)
  const crossing = at(25)
  expect(crossing.altitude).toBeGreaterThan(70)
  expect(crossing.shared).toBeCloseTo(0.288, 3)
  expect(crossing.obscuration).toBeCloseTo(0.875, 3)
  expect(at(45).iris.obscuration).toBe(0)
})

test('the two phases and offsets independently aim a delayed crossing or a miss', () => {
  const early = launch(25, 4000, 70, -400)
  expect(early.at(25).obscuration).toBe(0)
  const iris = early.at(70)
  expect(iris.obscuration).toBeCloseTo(0.49, 2)
  expect(iris.moon.obscuration).toBe(0)
  const late = launch(120, 0, 25, 4000)
  expect(late.at(25).iris.obscuration).toBe(0)
  expect(late.at(120).moon.distance).toBeLessThan(0.001)
})

test('a sparse rewind and a private flight snapshot keep the rotating observer, even after an edit', () => {
  const { world, sim, at, initial, iris } = launch()
  at(70)
  world.update(start + 25 * minute, false, true)
  const replay = doubleEclipseAt(world)
  expect(replay.normal.angleTo(initial.normal)).toBeCloseTo(0.108, 3)
  expect(replay.obscuration).toBeCloseTo(0.875, 3)

  const ship = new World()
  ship.update(world.ut, true)
  const copy = ship.sandbox = new Sandbox(ship)
  copy.restore(sim.snapshot())
  ship.update(world.ut, true)
  expect(doubleEclipseAt(ship).iris).toEqual(replay.iris)
  copy.change({ kind: 'remove', id: iris })
  ship.update(world.ut, true)
  expect(doubleEclipseAt(ship).obscuration).toBe(replay.moon.obscuration)
  expect(doubleEclipseAt(world).obscuration).toBe(replay.obscuration)
})

test('clip the common lens to the Sun, including a three-cornered intersection and a lens entirely off the limb', () => {
  // Three unit circles at the vertices of an equilateral triangle bound a Reuleaux triangle.
  expect(sharedCoverage(1, 1, 1, 1, 1)).toBeCloseTo((Math.PI - Math.sqrt(3)) / (2 * Math.PI), 12)
  const d = Math.hypot(1.7, 0.8)
  expect(sharedCoverage(1, 1, d, d, 1.6)).toBe(0)
  const { initial } = launch(0, 0, 0, 0)
  expect(initial.obscuration).toBeCloseTo(initial.moon.obscuration, 10)
})

test('Earth heating counts coincident shadows once and disjoint shadows additively', () => {
  const sphere = (x: number, y: number, radius: number) => ({ p: { x, y, z: 0 }, radius })
  const earth = sphere(0, 0, 10), sun = sphere(10000, 0, 10)
  const left = sphere(1000, -3, 1.8), right = sphere(1000, 3, 1.8)
  expect(transmission(earth, sun, [left, { ...left }])).toBeCloseTo(0.96, 12)
  expect(transmission(earth, sun, [left, right])).toBeCloseTo(0.92, 12)

  // The shadow footprints touch the planet separately, overlapping only outside the limb.
  const limb = (z: number) => ({ p: { x: 5000, y: 8.5, z }, radius: 5 })
  const star = sphere(10000, 0, 0.1)
  const single = transmission(earth, star, [limb(4)])
  expect(single).toBeLessThan(1)
  expect(transmission(earth, star, [limb(4), limb(-4)])).toBeCloseTo(2 * single - 1, 10)
})
