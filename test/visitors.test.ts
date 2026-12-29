import { expect, test } from 'bun:test'
import { body } from '../src/data/bodies.ts'
import { dateToUt } from '../src/sim/clock.ts'
import { liveReading } from '../src/sim/compare.ts'
import { SOLAR_GM } from '../src/sim/experiment.ts'
import { sampleAt } from '../src/sim/history.ts'
import { prepareScenario, SCENARIOS } from '../src/sim/scenarios.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { awaken, intruder, wander } from '../src/sim/visitors.ts'
import { AU, World } from '../src/sim/world.ts'

const start = dateToUt(Date.UTC(2027, 0, 1, 12))
function sky() {
  const world = new World()
  world.update(start, true)
  return world
}

test('a six-hour jump still resolves Io’s position on replay between the solver samples', () => {
  const preset = SCENARIOS.find(s => s.study === 'awakening')!
  const jump = prepareScenario(preset).sim, dense = prepareScenario(preset).sim
  const replay = new Sandbox(sky())
  const end = start + 0.25
  let ut = start
  for (let n = 0; ut < end && n < 1000; n++) ut = jump.tick(end, 0, end)
  expect(ut).toBe(end)
  const position = (s: Sandbox) => s.find('io')!.p.clone().sub(s.find('reddwarf')!.p)
  let worst = 0
  for (let i = 1; i < 211; i++) {
    const time = start + 0.25 * i / 211
    dense.advance(time)
    replay.restore(sampleAt(jump.recording!.frames, time)!)
    worst = Math.max(worst, position(dense).distanceTo(position(replay)))
  }
  expect(worst).toBeLessThan(100)
})

test('the dwarf changes Callisto’s heat input and the optional boost preserves its orbital shape', () => {
  const world = sky()
  const orbit = (sim: Sandbox, host: 'reddwarf' | 'jupiter') => {
    const moon = sim.find('callisto')!, planet = sim.find(host)!
    return moon.p.distanceTo(planet.p) * moon.v.distanceToSquared(planet.v) / (moon.gm + planet.gm)
  }
  const control = new Sandbox(world), cold = new Sandbox(world), bright = new Sandbox(world)
  for (const change of awaken(world, 16, 0).changes) cold.change(change)
  for (const change of awaken(world, 84, 100).changes) bright.change(change)
  expect(bright.has('jupiter')).toBeFalse()
  expect(orbit(bright, 'reddwarf')).toBeCloseTo(orbit(control, 'jupiter'), 10)
  expect(orbit(cold, 'reddwarf')).toBeLessThan(0.1)
  expect(bright.climate('callisto')!.flux).toBeGreaterThan(30 * cold.climate('callisto')!.flux)
  const before = bright.climate('callisto')!.kelvin
  bright.advance(start + 0.25)
  expect(bright.find('callisto')!.parent).toBe('reddwarf')
  expect(bright.climate('callisto')!.kelvin).toBeGreaterThan(before + 5)
})

test('the kick changes Earth’s solar energy but preserves its lunar orbit at launch', () => {
  for (const [speed, elevation, escapes] of [[11, 0, false], [15, 0, true], [15, 90, false]] as const) {
    const world = sky(), sim = new Sandbox(world)
    const v = world.velocity('moon').sub(world.velocity('earth'))
    for (const change of wander(world, speed, elevation).changes) sim.change(change)
    world.sandbox = sim
    world.update(start, true)
    expect(world.velocity('moon').sub(world.velocity('earth')).distanceTo(v)).toBeLessThan(1e-10)
    expect(liveReading(world, 'earth')!.eccentricity! > 1).toBe(escapes)
    if (escapes) {
      const initial = sim.climate('earth')!
      world.update(start + 90, true)
      expect(sim.climate('earth')!.flux).toBeLessThan(initial.flux / 3)
      expect(sim.climate('earth')!.kelvin).toBeLessThan(initial.kelvin)
    }
  }
})

test('the intruder starts on the requested incoming hyperbola relative to the moving Sun', () => {
  for (const [mass, perihelion, excess] of [[3, 1.5, 60], [30, 0.25, 35], [1, 4, 160]] as const) {
    const world = sky(), sim = new Sandbox(world)
    for (const change of intruder(world, mass, perihelion, excess).changes) sim.change(change)
    const hole = sim.find('blackhole')!
    const mu = SOLAR_GM + hole.gm
    const h2 = hole.p.clone().cross(hole.v).lengthSq()
    const v2 = hole.v.lengthSq() - 2 * mu / hole.p.length()
    const eccentricity = Math.sqrt(1 + h2 * v2 / (mu * mu))
    expect(hole.p.dot(hole.v)).toBeLessThan(0)
    expect(Math.sqrt(v2)).toBeCloseTo(excess, 8)
    expect(h2 / (mu * (1 + eccentricity)) / AU).toBeCloseTo(perihelion, 10)
    expect(hole.gm / body('sun').gm!).toBeCloseTo(mass, 10)
  }
})
