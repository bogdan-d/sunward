import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { body, FRAGMENTS } from '../src/data/bodies.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import { collapsedSun, guest, PRESETS } from '../src/sim/experiment.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { equilibrium, evolve, radiation, reservoir, SOLAR_TEMPERATURE } from '../src/sim/thermal.ts'
import { AU, World } from '../src/sim/world.ts'
import { Lighting } from '../src/view/lighting.ts'
import { Scale } from '../src/view/scale.ts'

const start = 9856.5
function experiment() {
  const world = new World()
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world)
  const history = sim.record()
  return { world, sim, history }
}

test('solar flux, thermal inertia and bounded radiative cooling', () => {
  const solar = radiation(body('sun').radius, SOLAR_TEMPERATURE) / AU ** 2
  expect(solar).toBeCloseTo(1361, 0)
  const earth = { ...reservoir(body('earth'))!, kelvin: 288 }
  expect(equilibrium(earth, solar)).toBeCloseTo(288, 0)
  const rock = { ...reservoir(body('moon'))!, kelvin: 288 }
  evolve(rock, 0, 86400)
  evolve(earth, 0, 86400)
  expect(rock.kelvin).toBeLessThan(earth.kelvin)
  expect(earth.kelvin).toBeCloseTo(287.90, 2)
  rock.kelvin = 1e9
  evolve(rock, 0, 3600)
  expect(rock.kelvin).toBeGreaterThan(300)
  expect(rock.kelvin).toBeLessThan(2000)
  evolve(rock, 1000 * solar, 1e9)
  expect(rock.kelvin).toBeCloseTo(equilibrium(rock, 1000 * solar), 5)
})

test('all stars heat the world, two illuminate it, and an eclipse masks only its own source', () => {
  const { world, sim } = experiment()
  const earth = world.get('earth'), scale = new Scale(world), size = scale.radius(earth.body)
  const initial = sim.climate('earth')!
  const addStar = (radius: number, temperature: number, at: Vector3) => {
    const object = { ...guest(world, body('sun'))!, radius, temperature }
    sim.change({ kind: 'add', object, at, velocity: world.velocity('earth') })
    world.update(start)
  }
  addStar(body('sun').radius, SOLAR_TEMPERATURE, earth.position.clone().multiplyScalar(2))
  expect(sim.climate('earth')!.flux).toBeCloseTo(2 * initial.flux, 6)
  expect(scale.radius(earth.body)).toBeCloseTo(size, 8)
  const side = earth.position.clone().cross(new Vector3(0, 1, 0))
  addStar(body('sun').radius * 2, SOLAR_TEMPERATURE / 2, earth.position.clone().add(side.setLength(earth.position.length())))
  expect(sim.climate('earth')!.flux).toBeCloseTo(2.25 * initial.flux, 6)
  sim.change({ kind: 'move', id: 'moon', at: earth.position.clone().multiplyScalar(0.998) })
  world.update(start)
  const lighting = new Lighting(earth.body)
  lighting.update(world)
  const u = lighting.uniforms
  expect(u.uStarCount.value).toBe(2)
  expect(u.uDirection.value[0]!.dot(u.uDirection.value[1]!)).toBeCloseTo(-1, 8)
  expect([...u.uOccluderCount.value].sort()).toEqual([0, 1])
  expect(sim.climate('earth')!.kelvin).toBe(initial.kelvin)
  world.update(start + 0.1)
  expect(sim.climate('earth')!.kelvin).toBeGreaterThan(initial.kelvin)
})

test('replacing the Sun cuts heat immediately, while temperatures cool, replay, and branch continuously', () => {
  const { world, sim, history } = experiment()
  const before = sim.climate('earth')!.kelvin
  sim.change({ kind: 'collapse', id: 'sun', object: collapsedSun(world)! })
  expect(sim.climate('earth')).toEqual({ kelvin: before, target: 3, flux: 0, trend: 'Cooling' })
  world.update(start + 20)
  const after = sim.climate('earth')!.kelvin
  expect(after).toBeLessThan(before - 1)
  const file = archive(sim, 5, 'earth')
  const loaded = unpack(JSON.parse(JSON.stringify(file)))
  const other = experiment().sim
  other.recording = loaded.history
  other.restore(loaded.history.select(loaded.history.last))
  expect(other.climate('earth')!.kelvin).toBe(after)
  other.tick(start + 10)
  expect(other.climate('earth')!.kelvin).toBeCloseTo((before + after) / 2, 1)
  sim.restore(history.select(history.setup))
  expect(sim.climate('earth')!.kelvin).toBe(before)
  sim.change({ kind: 'edit', id: 'earth', values: { gm: body('earth').gm, radius: body('earth').radius, temperature: 320 } })
  expect(history.end).toBe(start)
  expect(sim.climate('earth')!.kelvin).toBe(320)
  file.frames[0]!.temperatures![1] = -1
  expect(() => unpack(file)).toThrow()
  for (const frame of file.frames) delete frame.temperatures
  for (const layout of file.layouts) for (const b of layout.bodies) delete b.temperature
  other.restore(unpack(file).history.select(0))
  expect(other.climate('earth')!.kelvin).toBe(before)
})

test('tidal fragments inherit the actual temperature of their source', () => {
  const { world, sim } = experiment()
  const moon = { ...guest(world, PRESETS[2]!)!, temperature: 417 }
  sim.change({ kind: 'add', object: moon, at: world.get('earth').position.clone().add(new Vector3(9200, 0, 0)), velocity: world.velocity('earth') })
  world.update(start + 1 / 86400)
  expect(sim.climate(FRAGMENTS[0]!.id)!.kelvin).toBeCloseTo(417, 1)
})
