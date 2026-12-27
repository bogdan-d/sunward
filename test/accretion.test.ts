import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { body } from '../src/data/bodies.ts'
import { diskAt } from '../src/sim/accretion.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import { feed } from '../src/sim/debris.ts'
import { collapsedSun, guest, horizon, PRESETS, SOLAR_GM } from '../src/sim/experiment.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { World } from '../src/sim/world.ts'
import { lightsAt } from '../src/view/lighting.ts'

const start = 9856.5
function setup() {
  const world = new World()
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world)
  const history = sim.record()
  return { world, sim, history }
}

test('draining a disk grows the horizon once, and opposed streams cancel the jets', () => {
  const hole = { ...body('blackhole'), gm: 10 * SOLAR_GM, p: new Vector3(), v: new Vector3() }
  const m = { ...body('earth'), gm: 398600, p: new Vector3(1e6, 0, 0), v: new Vector3(0, 900, 0) }
  const disk = feed(hole, m, start, 1)
  hole.gm += m.gm
  const fresh = diskAt(disk, hole.gm, start), old = diskAt(disk, hole.gm, start + 10)
  expect(fresh.jet).toBeGreaterThan(0)
  expect(fresh.hole).toBe(10 * SOLAR_GM)
  expect(old.hole).toBeGreaterThan(fresh.hole)
  expect(old.hole + old.gas).toBe(hole.gm)
  expect(old.radius).toBeGreaterThan(fresh.radius)
  expect(old.luminosity).toBeLessThan(fresh.luminosity)
  expect(old.kelvin).toBeLessThan(fresh.kelvin)
  m.v.negate()
  const opposed = feed(hole, m, start, 1, disk)
  expect(diskAt(opposed, hole.gm + m.gm, start).jet).toBe(0)
  const later = feed(hole, m, start + 10, 1, disk)
  expect(later.gm).toBe(old.gas + m.gm)
  expect(diskAt({ ...disk, direction: -1 }, hole.gm, start - 10).gas).toEqual(old.gas)
})

test('the original Sun feeds a hot disk, and replay restores the same heat and horizon', () => {
  const { world, sim, history } = setup()
  const hole = guest(world, PRESETS[9]!)!
  sim.change({ kind: 'add', object: hole, at: new Vector3(4.5e6, 0, 0), velocity: new Vector3(0, 0, -74) })
  const before = sim.climate('earth')!
  world.update(start + 0.18)
  const hot = sim.climate('earth')!, d = sim.accreting(hole.id)!
  expect(sim.has('sun')).toBeFalse()
  expect(hot.flux).toBeGreaterThan(before.flux * 1000)
  expect(hot.kelvin).toBeGreaterThan(before.kelvin)
  expect(sim.find(hole.id)!.radius).toBeCloseTo(horizon(d.hole), 8)
  const file = archive(sim, 5, hole.id)
  const saved = unpack(JSON.parse(JSON.stringify(file)))
  sim.restore(history.select(1))
  expect(sim.accretion).toHaveLength(0)
  expect(sim.climate('earth')).toEqual(before)
  sim.restore(saved.history.select(saved.history.last))
  expect(sim.accreting(hole.id)).toEqual(d)
  expect(sim.climate('earth')).toEqual(hot)
  expect(sim.find(hole.id)!.radius).toBeCloseTo(horizon(d.hole), 8)
  file.layouts.find((l) => l.disks?.length)!.disks![0]!.radius = -2
  expect(() => unpack(file)).toThrow()
})

test('stellar stripping leaves a luminous core, then feeds the hole without creating rocky fragments', () => {
  const { world, sim, history } = setup()
  const hole = collapsedSun(world)!
  sim.change({ kind: 'collapse', id: 'sun', object: hole })
  sim.change({ kind: 'edit', id: hole.id, values: { gm: SOLAR_GM * 10, radius: horizon(SOLAR_GM * 10) } })
  world.update(start)
  const star = guest(world, PRESETS[7]!)!
  sim.change({ kind: 'add', object: star, at: new Vector3(2.2e6, 0, 0), velocity: new Vector3(-175, 0, -180) })
  world.update(start + 0.11)
  const index = history.frames.findIndex((f) => f.events.some((e) => e.text.includes('stripped')))
  expect(index).toBeGreaterThan(0)
  expect(sim.has(star.id)).toBeFalse()
  expect(sim.streams).toHaveLength(0)
  expect(sim.centreGm / SOLAR_GM).toBeCloseTo(11, 8)
  expect(sim.accreting(hole.id)!.gas).toBeGreaterThan(0)
  sim.restore(history.select(index))
  world.update(history.frames[index]!.ut)
  expect(sim.stars[0]!.gm / SOLAR_GM).toBeCloseTo(0.82, 8)
  expect(sim.diskGm(hole.id) / SOLAR_GM).toBeCloseTo(0.18, 8)
  expect(lightsAt(world, world.get('earth').position).map((l) => l.source.body.id)).toEqual([hole.id, star.id])
})
