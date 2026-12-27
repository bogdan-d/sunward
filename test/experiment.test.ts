import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { body } from '../src/data/bodies.ts'
import { collapsedSun, guest, orbitAround, PRESETS, relativeVelocity } from '../src/sim/experiment.ts'
import { integrate } from '../src/sim/gravity.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { World } from '../src/sim/world.ts'

const start = 9855.5
function experiment() {
  const world = new World()
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world)
  world.update(start)
  return { world, sim }
}

test('the Moon escapes after a prograde push and survives the removal of Earth', () => {
  const { world, sim } = experiment()
  const moon = world.get('moon'), earth = world.get('earth')
  const initial = moon.position.distanceTo(earth.position)
  const delta = relativeVelocity(world, moon.body).setLength(1)
  sim.change({ kind: 'push', id: 'moon', delta })
  world.update(start + 10)
  expect(moon.body.parent).toBeUndefined()
  expect(moon.position.distanceTo(earth.position)).toBeGreaterThan(3 * initial)
  const v = world.velocity('moon')
  sim.change({ kind: 'remove', id: 'earth' })
  world.update(world.ut)
  expect(moon.exists).toBe(true)
  expect(earth.exists).toBe(false)
  expect(world.velocity('moon').distanceTo(v)).toBe(0)
  world.sandbox = null
  world.update(start, true)
  expect(moon.body.parent).toBe('earth')
  expect(moon.position.distanceTo(earth.position)).toBeCloseTo(initial, 5)
})

test('coexisting moons inherit the host velocity and orbit their hosts independently', () => {
  const { world, sim } = experiment()
  const add = (host: 'earth' | 'jupiter', distance: number) => {
    const object = guest(world, PRESETS.find((p) => p.name === 'Moon')!)!
    const { at, velocity } = orbitAround(world, host, object, distance, 67, 45)
    sim.change({ kind: 'add', object, at, velocity })
    world.update(start)
    const b = world.get(object.id).body
    expect(b.parent).toBe(host)
    expect(relativeVelocity(world, b).length()).toBeCloseTo(Math.sqrt((b.gm! + body(host).gm!) / distance), 9)
    return world.get(b.id)
  }
  const first = add('earth', 100000), second = add('jupiter', 230000)
  world.update(start + 5)
  expect(first.body.name).not.toBe(second.body.name)
  expect(first.position.distanceTo(world.get('earth').position)).toBeWithin(98000, 102000)
  expect(second.position.distanceTo(world.get('jupiter').position)).toBeWithin(228000, 232000)
  const { at, velocity } = orbitAround(world, 'saturn', first.body, 700000, 180, 0)
  sim.change({ kind: 'move', id: first.body.id, at, velocity })
  world.update(world.ut)
  expect(first.body.parent).toBe('saturn')
  expect(world.orbit(first.body.id)?.closed).toBe(true)
})

test('a fast crossing hits the surface, even between frames, and a near miss stays clear', () => {
  const fire = (y: number) => {
    const target = { p: new Vector3(), v: new Vector3(), gm: 0.0001, radius: 5 }
    const projectile = { p: new Vector3(-10000, y, 0), v: new Vector3(1000, 0, 0), gm: 0, radius: 1 }
    return integrate([target, projectile], 20)
  }
  const impact = fire(0)
  expect(impact.hit).toBeDefined()
  expect(impact.seconds).toBeCloseTo(9.994, 6)
  expect(fire(6.01).hit).toBeUndefined()
})

test('two equal Earths orbit their common centre with one stable reference for the display', () => {
  const { world, sim } = experiment()
  const earth = world.get('earth'), copy = guest(world, earth.body)!
  const distance = 85000
  sim.change({ kind: 'add', object: copy, ...orbitAround(world, 'earth', copy, distance, 0, 0) })
  const halfPeriod = Math.PI * Math.sqrt(distance ** 3 / (2 * earth.body.gm!))
  world.update(start)
  expect(world.orbit(copy.id)!.period * 86400).toBeCloseTo(2 * halfPeriod, 5)
  // The Sun and original Moon also pull on both Earths during the half turn.
  world.update(start + halfPeriod / 86400)
  const other = world.get(copy.id)
  expect(other.body.parent).toBe('earth')
  expect(earth.body.parent).toBeUndefined()
  expect(other.position.x - earth.position.x).toBeWithin(-1.001 * distance, -0.999 * distance)
})

test('a drop from rest cannot pass through a planet during fast forward', () => {
  const planet = { p: new Vector3(), v: new Vector3(), gm: 398600, radius: 6378 }
  const rock = { p: new Vector3(10000, 0, 0), v: new Vector3(), gm: 0, radius: 1 }
  const fall = integrate([planet, rock], 86400)
  expect(fall.hit).toBeDefined()
  expect(rock.p.x).toBeCloseTo(6379, 1)
  const fraction = 6379 / 10000
  const exact = Math.sqrt(10000 ** 3 / (2 * planet.gm)) * (Math.acos(Math.sqrt(fraction)) + Math.sqrt(fraction * (1 - fraction)))
  expect(Math.abs(fall.seconds - exact)).toBeLessThan(0.1)
})

test('opposite gravitational kicks preserve momentum and keep a close binary bound', () => {
  const a = { p: new Vector3(-20000, 0, 0), v: new Vector3(0, 0, 1.5), radius: 500, gm: 40000 }
  const b = { p: a.p.clone().negate(), v: new Vector3(0, 0, -0.5), radius: 500, gm: 120000 }
  const energy = () => a.v.distanceToSquared(b.v) / 2 - (a.gm + b.gm) / a.p.distanceTo(b.p)
  const before = energy()
  const duration = 100 * 2 * Math.PI * 40000 / 2
  expect(integrate([a, b], duration).seconds).toBe(duration)
  expect(a.v.clone().addScaledVector(b.v, 3).length()).toBeLessThan(1e-10)
  expect(Math.abs((energy() - before) / before)).toBeLessThan(1e-6)
})

test('mass and spin changes stay local to the experiment, including when started with display lag', () => {
  const world = new World()
  world.update(start)
  world.update(start + 60)
  const exact = new World()
  exact.update(world.ut, true)
  expect(world.get('io').lag).not.toBe(0)
  const sim = world.sandbox = new Sandbox(world)
  sim.change({ kind: 'edit', id: 'earth', values: { gm: body('earth').gm! * 2, radius: 9000, day: 0, tilt: 90 } })
  world.update(world.ut)
  expect(world.get('io').position.distanceTo(exact.get('io').position)).toBeLessThan(0.001)
  expect(world.get('earth').body.radius).toBe(9000)
  expect(new Vector3(0, 1, 0).applyQuaternion(world.get('earth').spin).x).toBeCloseTo(1, 9)
  expect(exact.get('earth').body.radius).toBe(6378.14)
  sim.change({ kind: 'remove', id: 'sun' })
  world.update(world.ut + 0.5)
  expect(world.sunlight).toBe(0)
  expect(world.orbit('earth')).toBeNull()
  expect(world.get('moon').body.parent).toBe('earth')
})

test('replacing the Sun with an equal-mass black hole changes light without changing the orbit', () => {
  const { world, sim } = experiment()
  const control = experiment().world
  const object = collapsedSun(world)!
  sim.change({ kind: 'collapse', id: 'sun', object })
  world.update(start + 14)
  control.update(start + 14)
  expect(sim.centreId).toBe(object.id)
  expect(world.sunlight).toBe(0)
  expect(world.get('earth').position.distanceTo(control.get('earth').position)).toBeLessThan(0.01)
})
