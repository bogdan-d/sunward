import { expect, test } from 'bun:test'
import { body } from '../src/data/bodies.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import { SOLAR_GM } from '../src/sim/experiment.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { DWARF, luminosity, PEAK, phase, trackFor } from '../src/sim/stellar.ts'
import { World } from '../src/sim/world.ts'

const start = 9856.5
function setup() {
  const world = new World()
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world)
  const history = sim.record()
  return { world, sim, history }
}

test('aging runs at its own rate across different orbital speeds, and holding it leaves the orbits moving', () => {
  for (const days of [1 / 86400, 0.6]) {
    const { sim } = setup()
    const earth = sim.find('earth')!, sun = sim.find('sun')!
    sim.change({ kind: 'evolve', id: 'sun', rate: 0.05 })
    expect(luminosity(sun)).toBeCloseTo(1)
    sim.advance(start + days, Infinity, 4)
    expect(sun.stellar!.age).toBeCloseTo(0.66, 8)
    expect(luminosity(sun)).toBeGreaterThan(1)
    const at = earth.p.clone()
    sim.change({ kind: 'evolve', id: 'sun', rate: 0 })
    sim.advance(start + days * 2, Infinity, 2)
    expect(sun.stellar!.age).toBeCloseTo(0.66, 8)
    expect(earth.p.distanceTo(at)).toBeGreaterThan(1)
  }
  expect(trackFor(body('earth'))).toBeUndefined()
})

test('expansion engulfs the inner planets and the cooling remnant survives save, rewind and branching', () => {
  const { sim } = setup()
  sim.change({ kind: 'evolve', id: 'sun', rate: 0.05 })
  sim.advance(start + 1, Infinity, 17)
  const sun = sim.find('sun')!
  expect(phase(sun.stellar!)).toBe('White dwarf')
  expect(sun.radius).toBeLessThan(9000)
  expect(sun.gm / SOLAR_GM).toBeCloseTo(0.54, 3)
  expect(sim.has('earth')).toBeFalse()
  expect(sim.has('mars')).toBeTrue()
  const file = archive(sim, 5)
  const { history } = unpack(JSON.parse(JSON.stringify(file)))
  const peak = history.frames.findIndex((f) => f.ages?.[0] === PEAK)
  expect(peak).toBeGreaterThan(0)
  sim.restore(history.select(peak))
  expect(sim.find('sun')!.radius).toBeGreaterThan(1.5e8)
  sim.restore(history.select(history.last))
  expect(sim.find('sun')!.stellar).toEqual(sun.stellar)
  expect(sim.find('sun')!.gm).toBe(sun.gm)
  sim.recording = history
  sim.restore(history.select(1))
  expect(sim.has('earth')).toBeTrue()
  sim.change({ kind: 'evolve', id: 'sun', age: DWARF, rate: 0 })
  expect(sim.has('earth')).toBeFalse()
  expect(sim.has('mars')).toBeTrue()
  expect(history.frames.at(-1)!.events.some((e) => e.text === 'Sun engulfed Earth')).toBeTrue()
  file.frames.at(-1)!.ages![0] = -1
  expect(() => unpack(file)).toThrow()
})
