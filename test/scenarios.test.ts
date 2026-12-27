import { expect, test } from 'bun:test'
import { moonsOf } from '../src/data/bodies.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import { SOLAR_GM } from '../src/sim/experiment.ts'
import { defaults, prepareScenario, SCENARIOS } from '../src/sim/scenarios.ts'
import { AU } from '../src/sim/world.ts'
import { recordedReading } from '../src/sim/compare.ts'

const preset = (name: string) => SCENARIOS.find((s) => s.name === name)!

test('each scenario recreates its initial conditions after saving, and an extreme choice remains replayable', () => {
  for (const scenario of SCENARIOS) {
    const { sim } = prepareScenario(scenario)
    const run = unpack(JSON.parse(JSON.stringify(archive(sim, 0)))).history
    const fresh = prepareScenario(scenario).sim.snapshot()
    expect(run.frames.at(-1)!.state.every((x, i) => x === fresh.state[i])).toBeTrue()
    const variant = prepareScenario(scenario, [2100, ...scenario.parameters.map((p) => p.options.at(-1)!)])
    expect(variant.sim.has(variant.view.focus)).toBeTrue()
    const saved = unpack(archive(variant.sim, 5))
    expect(saved.history.start).not.toBe(run.start)
  }
})

test('the black hole mass determines whether Earth is torn apart', () => {
  const scenario = preset('A thousand Suns')
  for (const mass of [1, 1000]) {
    const { sim, start } = prepareScenario(scenario, [2027, mass])
    expect(sim.centreGm).toBe(mass * SOLAR_GM)
    sim.advance(start + 3)
    expect(sim.has('earth')).toBe(mass === 1)
  }
})

test('recorded irradiance follows the supernova flash without changing Earth’s orbit', () => {
  const { sim, start } = prepareScenario(preset('Nearby supernova'))
  for (const days of [0.1, 1]) {
    sim.advance(start + days)
    const reading = recordedReading(sim.snapshot(), 'earth')!
    expect(reading.flux!).toBeCloseTo(sim.climate('earth')!.flux, 3)
    expect(reading.eccentricity!).toBeGreaterThan(0.01)
    expect(reading.eccentricity!).toBeLessThan(0.03)
  }
})

test('same-date variants retain their parameters and evolved solar masses after export', () => {
  const scenario = preset('The dying Sun')
  const { sim, start } = prepareScenario(scenario)
  sim.advance(start + 1, Infinity, 2)
  const expected = sim.find('sun')!.gm
  const changed = prepareScenario(scenario, [2027, 100, 5])
  const history = sim.recording!
  history.addRun(changed.sim.recording!)
  changed.sim.recording = history
  const loaded = unpack(JSON.parse(JSON.stringify(archive(changed.sim, 5)))).history
  expect(loaded.recipe?.values).toEqual([2027, 100, 5])
  loaded.comparison = 1
  expect(recordedReading(loaded.comparisonFrames!.at(-1)!, 'sun')!.mass).toBeCloseTo(expected / changed.sim.find('earth')!.gm, 3)
  loaded.switchTo(1)
  expect(loaded.comparison).toBe(2)
  expect(loaded.recipe?.values).toEqual(defaults(scenario))
  expect(() => loaded.addRun(prepareScenario(scenario, [2050, 100, 1]).sim.recording!)).toThrow()
})

test('the default close encounters generate rings, impact ejecta and accretion through gravity', () => {
  const ring = prepareScenario(preset('Earth with rings'))
  expect(ring.sim.rings).toHaveLength(0)
  ring.sim.advance(ring.start + 0.08)
  expect(ring.sim.ringAt('earth')!.gm).toBeGreaterThan(0)
  const impact = prepareScenario(preset('The giant impact'))
  impact.sim.advance(impact.start + 0.005)
  expect(impact.sim.recording!.frames.some((f) => f.events.some((e) => e.kind === 'impact' && e.text.includes('ejected')))).toBeTrue()
  const feeding = prepareScenario(preset('Feeding the void'))
  feeding.sim.advance(feeding.start + 0.2)
  expect(feeding.sim.accreting(feeding.view.focus)!.luminosity).toBeGreaterThan(0)
})

test('moving Jupiter carries the moons in one step and preserves their relative positions and velocities', () => {
  const scenario = preset('Planetary migration')
  const { sim } = prepareScenario(scenario)
  const history = sim.recording!
  expect(history.last).toBe(1)
  const jupiter = sim.find('jupiter')!
  expect(jupiter.p.length() / AU).toBeCloseTo(1.5)
  const relative = () => moonsOf('jupiter').map(({ id }) => {
    const m = sim.find(id)!, j = sim.find('jupiter')!
    expect(m.parent).toBe('jupiter')
    return [m.p.clone().sub(j.p), m.v.clone().sub(j.v)]
  })
  const after = relative().flat()
  sim.restore(history.select(0))
  relative().flat().forEach((v, i) => expect(v.distanceTo(after[i]!)).toBeLessThan(1e-5))
})
