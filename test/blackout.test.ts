import { expect, test } from 'bun:test'
import { body } from '../src/data/bodies.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import { blackout, blackoutMetrics } from '../src/sim/blackout.ts'
import { recordedReading } from '../src/sim/compare.ts'
import { guest, orbitAround, PRESETS } from '../src/sim/experiment.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { epoch } from '../src/sim/scenarios.ts'
import { transmission } from '../src/sim/shadow.ts'
import { SECONDS_PER_DAY, World } from '../src/sim/world.ts'
import { Lighting } from '../src/view/lighting.ts'

const start = epoch(2027)

function encounter(radius = 1, distance = 5, speed = 50, offset = 0) {
  const world = new World()
  world.update(start, true)
  const setup = blackout(world, radius, distance, speed, offset)
  const sim = world.sandbox = new Sandbox(world), history = sim.record()
  for (const change of setup.changes) sim.change(change)
  const read = () => blackoutMetrics(history.frames)!
  const peak = read().peakUt
  return { world, sim, history, read, peak, end: 2 * peak - start }
}

test('only an intervening disc blocks light, with parallax across the receiving disc', () => {
  const sphere = (x: number, radius: number) => ({ p: { x, y: 0, z: 0 }, radius })
  const target = sphere(0, 4), star = sphere(10000, 10)
  expect(transmission(target, star, [sphere(-1000, 100), sphere(11000, 100)])).toBe(1)
  // Halfway to the source, the projected radii are 2 and 5. A central
  // 2.5-unit blocker lies wholly inside every observer's solar disc.
  expect(transmission(target, star, [sphere(5000, 2.5)])).toBeCloseTo(0.75, 12)
  expect(transmission(target, star, [sphere(5000, 5)])).toBeGreaterThan(0)
  expect(transmission(target, star, [sphere(5000, 7)])).toBe(0)
})

test('the giant sweeps from clear light through penumbra, global darkness and back into daylight', () => {
  const { world, sim, read, peak, end } = encounter()
  const initial = sim.climate('earth')!.flux, lighting = new Lighting(body('earth'))
  expect(read().blocked).toBe(0)
  expect(read().deltaV).toBe(0)
  world.update(start + 0.4 * (peak - start))
  const partial = read()
  expect(partial.blocked).toBeGreaterThan(0.3)
  expect(partial.blocked).toBeLessThan(0.6)
  expect(partial.total).toBe(0)
  lighting.update(world)
  const u = lighting.uniforms
  expect(u.uOccluderCount.value[0]).toBe(1)
  expect(u.uOccluders.value[0]!.w * body('earth').radius).toBeCloseTo(body('jupiter').radius, 6)
  expect(u.uStarParallax.value[0]).toBeCloseTo(body('earth').radius / world.get('earth').position.length(), 9)
  expect(sim.climate('earth')!.flux / initial).toBeCloseTo(1 - partial.blocked, 5)
  expect(recordedReading(sim.snapshot(), 'earth')!.flux).toBeCloseTo(sim.climate('earth')!.flux, 6)

  world.update(peak)
  expect(read().blocked).toBe(1)
  expect(read().total).toBe(1)
  expect(sim.climate('earth')!.flux).toBe(0)
  expect(world.get(read().giant).position.distanceTo(world.get('earth').position)).toBeCloseTo(5e6, -2)
  world.update(end)
  lighting.update(world)
  expect(u.uOccluderCount.value[0]).toBe(0)
  expect(read().blocked).toBe(0)
  expect(sim.climate('earth')!.flux).toBeCloseTo(initial, 1)
  expect(read().deltaK).toBeCloseTo(-0.0031, 4)
  expect(read().deltaV).toBeCloseTo(24.5, 1)
})

test('fast forward and sparse replay retain the cooling and the time spent fully dark', () => {
  const { sim, peak, end } = encounter()
  sim.advance(start + 30)
  const { history } = unpack(JSON.parse(JSON.stringify(archive(sim, 1))))
  const before = history.cursor, atPeak = blackoutMetrics(history.frames, peak)!
  const after = blackoutMetrics(history.frames)!
  expect(atPeak.total).toBe(1)
  expect(atPeak.deltaK).toBeCloseTo(-0.0015, 4)
  expect(blackoutMetrics(history.frames, end)!.deltaK).toBeLessThan(-0.003)
  expect(after.darkSeconds).toBeCloseTo(1667, 0)
  expect(atPeak.darkSeconds).toBeCloseTo(after.darkSeconds / 2, 1)
  expect(blackoutMetrics(history.frames, start)!.darkSeconds).toBe(0)
  expect(blackoutMetrics(history.frames, history.end + 1)).toBeUndefined()
  expect(history.cursor).toBe(before)
})

test('a grazing umbra and a penumbra-only pass give distinct readings across runs', () => {
  const a = encounter(1, 5, 50, 50000), b = encounter(1, 5, 50, 70000)
  a.sim.advance(a.peak)
  b.sim.advance(b.peak)
  a.history.addRun(b.history)
  a.history.comparison = 1
  const graze = blackoutMetrics(a.history.comparisonFrames!)!, partial = blackoutMetrics(a.history.frames)!
  expect(graze.total).toBeCloseTo(0.27, 2)
  expect(graze.blocked).toBeGreaterThan(0.95)
  expect(graze.darkSeconds).toBe(0)
  expect(partial.total).toBe(0)
  expect(partial.blocked).toBeCloseTo(0.5, 2)
  expect(partial.deltaK).toBeGreaterThan(graze.deltaK)
  const fast = encounter(1, 5, 100)
  fast.sim.advance(fast.end)
  expect((fast.peak - start) * SECONDS_PER_DAY).toBeCloseTo(1207, 0)
  expect(fast.read().darkSeconds).toBeCloseTo(834, 0)
})

test('a same-time edit only changes the blackout reading after the edit', () => {
  const { sim, history, peak, read } = encounter()
  sim.advance(peak)
  const cursor = history.cursor, id = read().giant
  const at = sim.find(id)!.p.clone()
  at.y += 1e6
  sim.change({ kind: 'move', id, at })
  expect(read().blocked).toBe(0)
  expect(blackoutMetrics(history.frames, peak, cursor)!.blocked).toBe(1)
})

test('a sparse partial-eclipse replay retains the warming before peak cooling', () => {
  const quick = encounter(1, 5, 50, 70000), direct = encounter(1, 5, 50, 70000)
  const ut = start + 1207 / SECONDS_PER_DAY
  quick.sim.advance(quick.end)
  direct.sim.advance(ut)
  const comparison = blackoutMetrics(quick.history.frames, ut)!
  expect(comparison.deltaK).toBeGreaterThan(0)
  expect(comparison.deltaK).toBeCloseTo(direct.read().deltaK, 5)
})

test('ordinary repeated eclipses affect heating without crowding out the recording', () => {
  const world = new World()
  world.update(start, true)
  const earth = world.get('earth'), object = guest(world, PRESETS.find(p => p.name === 'Rocky planet')!)!
  const sim = new Sandbox(world), history = sim.record()
  const orbit = orbitAround(world, 'earth', object, earth.body.radius * 16, 0, 0)
  const before = sim.climate('earth')!.kelvin
  sim.change({ kind: 'add', object, ...orbit })
  sim.advance(start + 10)
  expect(sim.climate('earth')!.kelvin).toBeLessThan(before)
  expect(history.frames.flatMap(f => f.events).filter(e => /eclipse|dayside|sunlight/i.test(e.text))).toHaveLength(0)
})
