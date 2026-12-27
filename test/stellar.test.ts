import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { body } from '../src/data/bodies.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import { guest, horizon, isHole, PRESETS, SOLAR_GM } from '../src/sim/experiment.ts'
import { readings } from '../src/sim/observe.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { DWARF, luminosity, PEAK, phase, trackFor } from '../src/sim/stellar.ts'
import { AU, World } from '../src/sim/world.ts'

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

function companion(suns: number) {
  const { world, sim } = setup()
  const object = { ...guest(world, PRESETS.find((p) => p.name === 'Star')!)!, gm: suns * SOLAR_GM, radius: 5.2e6, temperature: 25000 }
  sim.change({ kind: 'add', object, at: new Vector3(60 * AU, 0, 0), velocity: new Vector3() })
  return { sim, id: object.id }
}

test('collapse loses mass immediately, heats Earth after the flash arrives and rewinds across the explosion', () => {
  const { sim, id } = companion(12)
  sim.change({ kind: 'supernova', id })
  const core = sim.find(id)!
  expect(isHole(core)).toBeFalse()
  expect(core.gm / SOLAR_GM).toBeCloseTo(1.4)
  expect((core.blast!.ejecta + core.gm) / SOLAR_GM).toBeCloseTo(12)
  expect(trackFor(core)).toBeUndefined()
  sim.advance(start + 0.3)
  const before = sim.climate('earth')!
  expect(before.flux).toBeLessThan(1500)
  sim.advance(start + 1)
  const after = sim.climate('earth')!
  expect(after.flux).toBeGreaterThan(1e8)
  expect(after.kelvin).toBeGreaterThan(before.kelvin + 100)
  const file = archive(sim, 4)
  const { history } = unpack(JSON.parse(JSON.stringify(file)))
  sim.restore(history.select(1))
  expect(sim.blasts).toHaveLength(0)
  expect(sim.find(id)!.gm).toBe(12 * SOLAR_GM)
  sim.restore(history.select(history.last))
  expect(sim.blasts[0]!.blast).toEqual(core.blast)
  expect(sim.climate('earth')!.kelvin).toBeCloseTo(after.kelvin)
  file.layouts.at(-1)!.bodies.find((b) => b.id === id)!.blast!.speed = -1
  expect(() => unpack(file)).toThrow()
})

test('aging a massive star across core collapse leaves a black hole and excludes prior wind losses from its ejecta', () => {
  const { sim, id } = companion(35)
  sim.change({ kind: 'evolve', id, age: PEAK - 0.001, rate: 0.01 })
  sim.advance(start + 1 / 86400, Infinity, 1)
  const core = sim.find(id)!
  expect(isHole(core)).toBeTrue()
  expect(core.radius).toBeCloseTo(horizon(core.gm))
  expect((core.gm + core.blast!.ejecta) / SOLAR_GM).toBeCloseTo(35 * 0.67)
  expect(sim.recording!.frames.flatMap((f) => f.events).filter((e) => e.text.includes('went supernova'))).toHaveLength(1)
})

test('sudden mass loss unbinds a circular orbit without changing its instantaneous velocity', () => {
  const { world, sim } = setup()
  sim.change({ kind: 'edit', id: 'sun', values: { gm: 12 * SOLAR_GM, radius: 5.2e6 } })
  sim.change({ kind: 'move', id: 'earth', at: new Vector3(AU, 0, 0), velocity: new Vector3(0, 0, Math.sqrt(12 * SOLAR_GM / AU)) })
  world.update(start)
  const earth = sim.find('earth')!, velocity = earth.v.clone()
  expect(readings(world, earth)?.bound).toBeTrue()
  sim.change({ kind: 'supernova', id: 'sun' })
  world.update(start)
  expect(sim.find(sim.centreId)!.blast).toBeDefined()
  expect(earth.v.equals(velocity)).toBeTrue()
  expect(readings(world, earth)?.bound).toBeFalse()
  expect(unpack(archive(sim, 0)).history.frames.at(-1)!.layout.centre).toBe(sim.centreId)
})

test('a bound companion captures some of the giant wind, gains momentum and keeps its mass across replay', () => {
  const { sim, id } = companion(1)
  sim.change({ kind: 'move', id, at: new Vector3(3 * AU, 0, 0), velocity: new Vector3(0, 0, 24) })
  sim.change({ kind: 'evolve', id: 'sun', age: 1.17, rate: 0.01 })
  const partner = sim.find(id)!, first = partner.stellar!.wind!
  expect(first).toBeGreaterThan(0)
  expect(partner.v.x).toBeGreaterThan(sim.find('sun')!.v.x)
  sim.advance(start + 0.01, Infinity, 2)
  const last = partner.stellar!.wind!
  expect(last).toBeGreaterThan(first)
  expect(last).toBeLessThan(0.1 * SOLAR_GM)
  expect(partner.gm).toBeCloseTo(SOLAR_GM + last, 3)
  const { history } = unpack(JSON.parse(JSON.stringify(archive(sim, 0))))
  sim.restore(history.select(history.setup))
  expect(sim.find(id)!.gm).toBeCloseTo(SOLAR_GM + first, 3)
  sim.restore(history.select(history.last))
  expect(sim.find(id)!.gm).toBeCloseTo(SOLAR_GM + last, 3)
  expect(history.frames.flatMap((f) => f.events).filter((e) => e.text.includes('capturing stellar wind'))).toHaveLength(1)
})
