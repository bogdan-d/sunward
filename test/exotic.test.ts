import { expect, test } from 'bun:test'
import { archive, unpack } from '../src/sim/archive.ts'
import type { Sandbox } from '../src/sim/sandbox.ts'
import { prepareScenario, SCENARIOS } from '../src/sim/scenarios.ts'
import { SECONDS_PER_DAY, World } from '../src/sim/world.ts'

const preset = (name: string) => SCENARIOS.find(s => s.name === name)!
const added = (sim: Sandbox, name: string) => sim.find(sim.snapshot().layout.bodies.find(b => b.name === name)!.id)!

test('Neptune strips Rime into an arc that spreads around the planet, while a wider orbit survives', () => {
  const scenario = preset('Neptune’s ice ring')
  const { sim, start } = prepareScenario(scenario)
  const { id, gm } = added(sim, 'Rime')
  expect(sim.ringAt('neptune')).toBeUndefined()
  sim.advance(start + 4 / 24)
  expect(sim.has(id)).toBeFalse()
  const arc = sim.ringAt('neptune')!
  expect(arc.ring.ice).toBeTrue()
  expect(arc.coverage).toBeLessThan(0.1)
  expect(sim.streams.some(s => s.host === 'neptune')).toBeTrue()
  sim.advance(start + 1.5)
  const history = unpack(JSON.parse(JSON.stringify(archive(sim, scenario.gear)))).history
  sim.restore(history.select(history.last))
  const ring = sim.ringAt('neptune')!
  expect(ring.coverage).toBe(1)
  expect(ring.opacity).toBeGreaterThan(0.5)
  expect(ring.inner).toBeGreaterThan(sim.find('neptune')!.radius)
  sim.restore(history.select(history.setup))
  expect(sim.has(id)).toBeTrue()
  expect(sim.ringAt('neptune')).toBeUndefined()

  const wide = prepareScenario(scenario, [2027, 55000, 0.8]).sim
  wide.advance(start + 1.5)
  expect(wide.find(id)?.parent).toBe('neptune')
  expect(wide.find(id)?.gm).toBe(gm)
  expect(wide.ringAt('neptune')).toBeUndefined()
})

test('both planets orbit the original Venus trajectory as the mass ratio moves the barycentre across the surface', () => {
  const scenario = preset('Binary Venus')
  for (const outside of [true, false]) {
    const { sim, start } = prepareScenario(scenario, outside ? undefined : [2027, 5, 40000])
    const sky = new World()
    sky.update(start, true)
    const venus = sim.find('venus')!, cinder = added(sim, 'Cinder')
    expect(cinder.gm / venus.gm).toBeCloseTo(outside ? 0.4 : 0.05)
    const mu = venus.gm + cinder.gm, share = cinder.gm / mu
    const centre = () => venus.p.clone().lerp(cinder.p, share)
    expect(centre().distanceTo(sky.get('venus').position)).toBeLessThan(1e-6)
    expect(venus.v.clone().lerp(cinder.v, share).distanceTo(sky.velocity('venus'))).toBeLessThan(1e-9)
    const offset = venus.p.clone().sub(centre())
    expect(offset.length() > venus.radius).toBe(outside)
    const separation = venus.p.distanceTo(cinder.p)
    const period = 2 * Math.PI * Math.sqrt(separation ** 3 / mu) / SECONDS_PER_DAY
    sim.advance(start + period / 2)
    expect(venus.p.clone().sub(centre()).angleTo(offset)).toBeGreaterThan(3.13)
    sim.advance(start + 20 * period)
    expect(cinder.parent).toBe('venus')
    expect(venus.p.distanceTo(cinder.p) / separation).toBeCloseTo(1, 3)
  }
})

test('Nomad slingshots Mars onto an escape orbit only on the close pass', () => {
  const scenario = preset('Rogue gas giant')
  for (const close of [true, false]) {
    const { sim, start } = prepareScenario(scenario, close ? undefined : [2027, 2, 3000000, 45])
    const sun = sim.find('sun')!, mars = sim.find('mars')!
    const nomad = added(sim, 'Nomad')
    const escaping = (m: typeof mars) => m.v.distanceToSquared(sun.v) * m.p.distanceTo(sun.p) > 2 * (sun.gm + m.gm)
    expect(escaping(nomad)).toBeTrue()
    expect(escaping(mars)).toBeFalse()
    let closest = Infinity
    for (let step = 1; step <= 40; step++) {
      sim.advance(start + step / 96)
      closest = Math.min(closest, mars.p.distanceTo(nomad.p))
    }
    expect(closest / (close ? 220000 : 3000000)).toBeCloseTo(1, 2)
    sim.advance(start + 10)
    expect(escaping(mars)).toBe(close)
    for (const id of ['phobos', 'deimos'] as const) expect(sim.find(id)?.parent === 'mars').toBe(!close)
  }
})
