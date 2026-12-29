import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { archive, unpack } from '../src/sim/archive.ts'
import { compactCoast } from '../src/sim/compact.ts'
import { horizon, SOLAR_GM } from '../src/sim/experiment.ts'
import { integrate } from '../src/sim/gravity.ts'
import { LIGHT_SPEED as C, orbitSpeed, type Gravity } from '../src/sim/relativity.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

test('Mercury advances about 43 arcseconds per century against a matched two-body control', () => {
  const gm = SOLAR_GM, a = 57909050, e = 0.20563
  const period = 2 * Math.PI * Math.sqrt(a ** 3 / gm)
  const advance = (model: Gravity, intervals = 1) => {
    const sun = { p: new Vector3(), v: new Vector3(), gm, radius: 695700 }
    const p = new Vector3(a * (1 - e), 0, 0), v = new Vector3(0, Math.sqrt(gm * (1 + e) / p.x), 0)
    const pair = [sun, { p, v, gm: 0, radius: 2440 }]
    const momentum = p.x * v.y
    const laps = 10
    for (let i = 0; i < laps * intervals; i++) integrate(pair, period / intervals, Infinity, model)
    const h = p.clone().cross(v)
    expect(h.z / momentum).toBeCloseTo(1, 10)
    // At perihelion the eccentricity vector points along the line of apsides.
    const axis = v.clone().cross(h).divideScalar(gm).sub(p.clone().normalize())
    return Math.atan2(axis.y, axis.x) * (180 / Math.PI) * 3600 * (36525 * 86400 / (laps * period))
  }
  const drift = advance('Fine Newtonian')
  expect(Math.abs(drift)).toBeLessThan(0.02)
  const net = advance('Relativistic') - drift
  expect(net).toBeCloseTo(42.98, 2)
  expect(advance('Relativistic', 1600) - advance('Fine Newtonian', 1600)).toBeCloseTo(net, 3)
})

test('a fast eccentric satellite keeps its orbital energy through repeated periapsis passes', () => {
  const gm = 398600.4418, a = 80000, e = 0.9, r = a * (1 - e)
  const planet = { p: new Vector3(), v: new Vector3(), gm, radius: 6378 }
  for (const model of ['Newtonian', 'Fine Newtonian'] as const) {
    const moon = { p: new Vector3(r, 0, 0), v: new Vector3(0, Math.sqrt(gm * (1 + e) / r), 0), gm: 0, radius: 20 }
    const period = 2 * Math.PI * Math.sqrt(a ** 3 / gm)
    integrate([planet, moon], 120 * period, Infinity, model)
    const size = 1 / (2 / moon.p.length() - moon.v.lengthSq() / gm)
    expect(Math.abs(size / a - 1)).toBeLessThan(model === 'Newtonian' ? 0.001 : 0.0001)
  }
})

test('changing gravity branches a replay and each run restores its own solver', () => {
  const world = new World()
  world.update(9800, true)
  const sim = world.sandbox = new Sandbox(world)
  const recording = sim.record()
  sim.change({ kind: 'gravity', model: 'Relativistic' })
  sim.advance(9801)
  sim.restore(recording.select(1))
  sim.change({ kind: 'gravity', model: 'Fine Newtonian' })
  const file = archive(sim, 0), { history } = unpack(JSON.parse(JSON.stringify(file)))
  expect(history.branches.size).toBe(1)
  sim.restore(history.frames.at(-1)!)
  expect(sim.gravity).toBe('Fine Newtonian')
  sim.restore(history.branches.get(1)!.frames.at(-1)!)
  expect(sim.gravity).toBe('Relativistic')
  delete file.layouts[0]!.gravity
  sim.restore(unpack(file).history.frames[0]!)
  expect(sim.gravity).toBe('Newtonian')
  expect(() => unpack({ ...file, layouts: [{ ...file.layouts[0], gravity: 'unknown' }, ...file.layouts.slice(1)] })).toThrow()
})

test('a marginally bound approach to a black hole plunges below the capture threshold and turns above it', () => {
  const gm = 500000 * SOLAR_GM, radius = horizon(gm)
  for (const j of [1.99, 2.01]) {
    const r = 12, sideways = j / r
    const p = new Vector3(r * radius, 0, 0)
    const v = new Vector3(-Math.sqrt(1 / r - sideways ** 2 * (1 - 1 / r)), sideways, 0).multiplyScalar(C)
    const reading = compactCoast(p, v, gm, radius)
    expect(reading.speed).toBeCloseTo(C / Math.sqrt(r), 6)
    const pair = [{ p: new Vector3(), v: new Vector3(), gm, radius, hole: true }, { p, v, gm: 0, radius: 0 }]
    const result = integrate(pair, 450, Infinity, 'Relativistic')
    if (j < 2) {
      expect(result.hit).toBeDefined()
      expect(Math.abs(reading.hit - result.seconds)).toBeLessThan(0.05)
      expect(p.length() / radius).toBeCloseTo(1, 5)
    } else {
      expect(result.hit).toBeUndefined()
      expect(reading.hit).toBe(Infinity)
      expect(reading.course.near / radius).toBeCloseTo((j ** 2 + j * Math.sqrt(j ** 2 - 4)) / 2, 6)
      expect(p.dot(v)).toBeGreaterThan(0)
    }
  }
  const circle = compactCoast(new Vector3(3 * radius, 0, 0), new Vector3(0, orbitSpeed(gm, 3 * radius, 'Relativistic'), 0), gm, radius)
  expect(circle.course.e).toBeCloseTo(0, 8)
  expect(circle.speed).toBeCloseTo(C / 2, 6)
  expect(circle.hit).toBe(Infinity)
})

test('the same flight can clear the hole under Newtonian gravity and plunge with relativity enabled', () => {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  ship.rate = 100
  ship.paused = true
  ship.lab.cycleSpeed()
  ship.lab.run('Newtonian pass')
  expect(ship.paused).toBeTrue()
  const p = ship.position.clone(), v = ship.velocity.clone()
  ship.paused = false
  for (let i = 0; i < 40; i++) ship.step(0.1)
  expect(ship.impact).toBeNull()
  expect(ship.navigation.course!.inbound).toBeFalse()
  ship.lab.run('Relativistic pass')
  expect(ship.position.equals(p) && ship.velocity.equals(v)).toBeTrue()
  const hit = ship.navigation.hit
  for (let i = 0; i < 40 && !ship.impact; i++) ship.step(0.1)
  expect(ship.impact).toBe(ship.target)
  expect(Math.abs((world.ut - 9800) * 86400 - hit)).toBeLessThan(1)
  expect(ship.rate).toBe(100)
})
