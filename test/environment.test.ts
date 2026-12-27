import { expect, test } from 'bun:test'
import { body } from '../src/data/bodies.ts'
import { SIGMA } from '../src/sim/accretion.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import { recordedReading } from '../src/sim/compare.ts'
import { adjustEnvironment, dryPressure, environmentFor, environmentState, evolveEnvironment } from '../src/sim/environment.ts'
import { guest } from '../src/sim/experiment.ts'
import { prepareScenario, SCENARIOS } from '../src/sim/scenarios.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { World } from '../src/sim/world.ts'
import { terrain } from '../src/view/terrain.ts'

const earth = body('earth'), air = environmentFor(earth)!
const day = 86400

test('present climates, CO₂ insulation and the ice feedback respond to independent edits', () => {
  const mars = body('mars'), venus = body('venus')
  const warm = environmentState(earth, air, 288, 'earth')
  const cold = environmentState(earth, air, 250, 'earth')
  expect(warm.pressure).toBeCloseTo(1.01, 2)
  expect((1361 * (1 - warm.albedo) / (4 * SIGMA * warm.emission)) ** 0.25).toBeCloseTo(288, 0)
  expect(cold.albedo).toBeGreaterThan(warm.albedo)
  expect(cold.vapour).toBeLessThan(warm.vapour)
  expect(dryPressure(venus, environmentFor(venus)!)).toBeCloseTo(92, 0)
  const thin = environmentFor(mars)!
  const dense = adjustEnvironment(mars, mars, { pressure: 1 })!
  const inert = { ...dense, co2: 0 }
  const heat = (env: typeof thin) => evolveEnvironment(mars, 'mars', env, 215, 590, day).kelvin
  expect(heat(dense)).toBeGreaterThan(heat(thin))
  expect(heat(dense)).toBeGreaterThan(heat(inert))
})

test('freezing, thawing and boiling account for latent heat and conserve the water inventory', () => {
  const wet = { ...air, water: 1000 }
  for (const [t, flux] of [[275, 0], [265, 3000], [350, 1e5], [400, 0]] as const) {
    const before = environmentState(earth, wet, t, 'earth')
    const { kelvin, environment } = evolveEnvironment(earth, 'earth', wet, t, flux, day)
    const after = environmentState(earth, environment, kelvin, 'earth')
    expect(after.ice + after.liquid + after.vapour).toBeCloseTo(wet.water, 5)
    expect(Math.sign(kelvin - t)).toBe(flux ? 1 : -1)
    const stored = (kelvin - t) * (1.5e6 + wet.gas * 1000 + wet.water * 4000)
      + (after.vapour - before.vapour) * 2256000 - (after.ice - before.ice) * 334000
    const input = day * (flux * (1 - before.albedo) / 4 - SIGMA * before.emission * (kelvin ** 4 - 81))
    expect(Math.abs((stored - input) / input)).toBeLessThan(1e-6)
  }
})

test('escaping vapour never returns on cooling and a deeper gravity well retains more', () => {
  const hot = (gm: number) => evolveEnvironment({ ...earth, gm }, 'earth', air, 2000, 1e8, day)
  const light = hot(earth.gm!), heavy = hot(earth.gm! * 2)
  expect(light.environment.water).toBeLessThan(heavy.environment.water)
  expect(heavy.environment.gas).toBeLessThan(air.gas)
  const cooled = evolveEnvironment(earth, 'earth', light.environment, light.kelvin, 0, day * 365)
  expect(cooled.environment.water).toBe(light.environment.water)
})

test('edited atmospheres survive resizing and duplication without changing the saved branch', () => {
  const world = new World()
  world.update(9856.5, true)
  const sim = world.sandbox = new Sandbox(world)
  const history = sim.record()
  const environment = adjustEnvironment(earth, earth, { pressure: 2, co2: 7, water: 0 })!
  sim.change({ kind: 'edit', id: 'earth', values: { gm: earth.gm, radius: earth.radius, environment } })
  sim.change({ kind: 'edit', id: 'earth', values: { gm: earth.gm, radius: earth.radius * 2 } })
  const enlarged = sim.find('earth')!
  expect(enlarged.environment!.gas).toBeCloseTo(environment.gas / 4)
  expect(guest(world, enlarged)!.environment).toEqual(enlarged.environment)
  sim.restore(history.select(1))
  sim.change({ kind: 'edit', id: 'earth', values: { gm: earth.gm, radius: earth.radius, temperature: 288 } })
  const loaded = unpack(JSON.parse(JSON.stringify(archive(sim, 0)))).history
  expect(recordedReading(loaded.frames.at(-1)!, 'earth')!.pressure).toBeCloseTo(2)
  expect(recordedReading(loaded.branches.get(1)!.frames.at(-1)!, 'earth')!.pressure).toBeCloseTo(0.125)
  expect(recordedReading(loaded.frames.at(-1)!, 'earth')!.water).toBe(0)
})

test('flash losses rewind, older saves seed defaults, and import rejects damaged inventories', () => {
  const { sim, start } = prepareScenario(SCENARIOS.find((s) => s.name === 'Nearby supernova')!)
  sim.advance(start + 3)
  const last = sim.find('earth')!.environment!
  const file = archive(sim, 1)
  expect(last.water).toBeLessThan(air.water)
  sim.restore(sim.recording!.select(0))
  expect(sim.find('earth')!.environment).toEqual(air)
  const loaded = unpack(JSON.parse(JSON.stringify(file))).history
  sim.restore(loaded.select(loaded.last))
  expect(sim.find('earth')!.environment).toEqual(last)
  file.frames[0]!.environments!.earth = { ...air, water: -1 }
  expect(() => unpack(file)).toThrow()
  for (const frame of file.frames) delete frame.environments
  sim.restore(unpack(file).history.select(0))
  expect(sim.find('earth')!.environment).toEqual(air)
})

test('cooling returns condensed water only if the planet still has some, including after a rewind', () => {
  const world = new World()
  world.update(9856.5, true)
  const sim = new Sandbox(world), history = sim.record()
  const set = (temperature: number, water: number) => sim.change({ kind: 'edit', id: 'earth', values: {
    gm: earth.gm, radius: earth.radius, temperature, environment: { ...air, water, gas: water ? air.gas : 0 },
  } })
  set(680, air.water)
  expect(terrain(sim.find('earth')!).dry).toBe(1)
  set(240, air.water)
  expect(terrain(sim.find('earth')!).ice).toBeGreaterThan(0.9)
  set(240, 0)
  const dry = terrain(sim.find('earth')!)
  expect(dry.clouds + dry.air).toBe(0)
  expect(dry.dry).toBe(1)
  expect(dry.ice).toBeLessThanOrEqual(0)
  expect(history.frames[1]!.events.some((e) => e.kind === 'climate')).toBeTrue()
  sim.restore(history.select(0))
  expect(terrain(sim.find('earth')!).dry).toBe(0)
})
