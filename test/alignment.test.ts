import { expect, test } from 'bun:test'
import { BODIES, moonsOf } from '../src/data/bodies.ts'
import { MOMENTS } from '../src/data/moments.ts'
import { sector } from '../src/sim/alignment.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import { dateToUt } from '../src/sim/clock.ts'
import { alignment, prepareScenario } from '../src/sim/scenarios.ts'
import { World } from '../src/sim/world.ts'

test('the 2161 gathering spans about 69°, including across the longitude seam', () => {
  const world = new World()
  world.update(dateToUt(Date.parse(MOMENTS.find(m => m.title === 'The Great Gathering')!.peak!)), true)
  const arc = sector(world)!
  expect(arc.width * 180 / Math.PI).toBeCloseTo(68.96, 2)
  for (const s of world.states) s.position.set(-s.position.z, s.position.y, s.position.x)
  expect(sector(world)!.width).toBeCloseTo(arc.width, 12)
})

test('alignment preserves heliocentric speeds, radial motion and local moon orbits through replay', () => {
  const instant = dateToUt(Date.parse('2161-05-19T10:50:26Z'))
  const world = new World()
  world.update(instant, true)
  const { sim } = prepareScenario(alignment, [2161], instant)
  const history = unpack(JSON.parse(JSON.stringify(archive(sim, 3)))).history
  expect(history.recipe?.name).toBe('Perfect Alignment')
  expect(history.start).toBe(instant)
  for (const { id } of BODIES.filter(b => b.kind === 'planet')) {
    const { p, v } = sim.find(id)!, before = world.get(id).position, velocity = world.velocity(id)
    expect(p.length() / before.length()).toBeCloseTo(1, 12)
    expect(p.dot(sim.find('earth')!.p)).toBeGreaterThan(0)
    expect(p.y).toBe(0)
    expect(v.length()).toBeCloseTo(velocity.length(), 10)
    expect(p.dot(v) / p.length()).toBeCloseTo(before.dot(velocity) / before.length(), 10)
    for (const moon of moonsOf(id)) {
      const satellite = sim.find(moon.id)!
      expect(satellite.p.distanceTo(p)).toBeCloseTo(world.get(moon.id).position.distanceTo(before), 5)
      expect(satellite.v.distanceTo(v)).toBeCloseTo(world.velocity(moon.id).distanceTo(velocity), 10)
    }
  }
  world.sandbox = sim
  world.update(instant + 1, true)
  expect(sector(world)!.width).toBeGreaterThan(0.04)
  sim.restore(history.select(history.setup))
  world.update(instant, true)
  expect(sector(world)!.width).toBeLessThan(1e-12)
  world.sandbox = null
  world.update(instant, true)
  expect(sector(world)!.width * 180 / Math.PI).toBeCloseTo(68.96, 2)
})
