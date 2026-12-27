import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { archive, unpack } from '../src/sim/archive.ts'
import { collapsedSun, guest, horizon, orbitAround, PRESETS, SOLAR_GM } from '../src/sim/experiment.ts'
import { MAX_FRAMES, sampleAt } from '../src/sim/history.ts'
import { outcomes, recordedReading } from '../src/sim/compare.ts'
import { acceleration, readings } from '../src/sim/observe.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { World } from '../src/sim/world.ts'

const start = 9856.5
function experiment() {
  const world = new World()
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world)
  const history = sim.record()
  return { world, sim, history }
}

test('replay crosses a collision in either direction and an earlier intervention branches it', () => {
  const { world, sim, history } = experiment()
  // Dense enough to reach the surface intact so this exercises contact itself.
  const object = { ...guest(world, PRESETS[1]!)!, gm: 4.5 }
  const earth = world.get('earth')
  sim.change({ kind: 'add', object, at: earth.position.clone().add(new Vector3(10000, 0, 0)), velocity: world.velocity('earth') })
  world.update(start + 0.1)
  const hit = history.frames.findIndex((f) => f.events.some((e) => e.kind === 'impact' && e.focus === 'earth'))
  expect(hit).toBeGreaterThan(1)
  const at = history.frames[hit]!.ut
  expect(history.frames[hit - 1]!.ut).toBe(at)
  const merged = earth.body.gm!
  expect(sim.has(object.id)).toBeFalse()
  world.update(at - 0.0001, false, true)
  expect(sim.has(object.id)).toBeTrue()
  expect(earth.body.gm).toBeLessThan(merged)
  world.update(at + 0.0001, false, true)
  expect(earth.body.gm).toBe(merged)
  expect(sim.has(object.id)).toBeFalse()
  const originalSetup = history.setup
  sim.restore(history.select(originalSetup))
  sim.change({ kind: 'push', id: object.id, delta: new Vector3(12, 0, 0) })
  world.update(start + 0.1)
  expect(sim.has(object.id)).toBeTrue()
  expect(history.frames.flatMap((f) => f.events).some((e) => e.kind === 'impact')).toBeFalse()
  expect(history.run).toBe(2)
  const saved = unpack(JSON.parse(JSON.stringify(archive(sim, 5)))).history
  const original = saved.branches.get(1)!
  expect(original.cursor).toBe(originalSetup)
  expect(outcomes(original.frames)['Removed or destroyed'].has(object.name)).toBeTrue()
  expect(outcomes(saved.frames)['Removed or destroyed'].has(object.name)).toBeFalse()
  expect(recordedReading(sampleAt(original.frames, at)!, object.id)).toBeUndefined()
  expect(original.frames[hit]!.events.some((e) => e.kind === 'impact')).toBeTrue()
  saved.switchTo(1)
  sim.restore(saved.select(saved.last))
  expect(sim.has(object.id)).toBeFalse()
  expect(sim.find('earth')!.gm).toBe(merged)
  saved.switchTo(2)
  sim.restore(saved.frames[saved.cursor]!)
  expect(sim.has(object.id)).toBeTrue()
})

test('comparison samples reverse time without changing playback, crossing edits or extrapolating', () => {
  const { sim, history } = experiment()
  sim.advance(start - 0.1)
  sim.change({ kind: 'remove', id: 'mars' })
  sim.advance(start - 0.2)
  history.branch(sim.snapshot())
  const original = history.branches.get(1)!
  const before = sampleAt(original.frames, start - 0.05)!
  expect(recordedReading(before, 'mars')).toBeDefined()
  expect(recordedReading(sampleAt(original.frames, start - 0.1)!, 'mars')).toBeUndefined()
  expect(sampleAt(original.frames, start + 0.01)).toBeUndefined()
  expect(sampleAt(original.frames, start - 0.21)).toBeUndefined()
  expect(original.cursor).toBe(original.frames.length - 1)
  const data = archive(sim, -3)
  data.branches[0]!.frames.at(-1)!.state[2] = NaN
  expect(() => unpack(data)).toThrow()
})

test('paused edits at the same instant survive JSON export, slot reuse and out-of-order seeking', () => {
  const { sim, history, world } = experiment()
  const first = guest(world, PRESETS[2]!)!
  sim.change({ kind: 'add', object: first, ...orbitAround(world, 'earth', first, 80000, 38, 22) })
  sim.change({ kind: 'remove', id: first.id })
  const second = guest(world, PRESETS[4]!)!
  expect(second.id).toBe(first.id)
  sim.change({ kind: 'add', object: second, ...orbitAround(world, 'sun', second, 2e8, -50, 0) })
  sim.change({ kind: 'remove', id: 'sun' })
  world.update(start - 2)
  const saved = archive(sim, -6, first.id)
  const loaded = unpack(JSON.parse(JSON.stringify(saved)))
  const other = experiment().sim
  other.recording = loaded.history
  other.restore(loaded.history.select(1))
  expect(other.find(first.id)?.name).toBe(first.name)
  other.restore(loaded.history.select(2))
  expect(other.has(first.id)).toBeFalse()
  other.restore(loaded.history.select(history.last))
  expect(other.find(second.id)?.name).toBe(second.name)
  // JSON serializes negative zero as zero. All other coordinates must match exactly.
  const checkState = (expected: number[]) => {
    const state = other.snapshot().state
    expect(state.length).toBe(expected.length)
    expect(state.every((x, i) => x === expected[i])).toBeTrue()
  }
  checkState(sim.snapshot().state)
  expect(other.has('sun')).toBeFalse()
  expect(loaded.history.direction).toBe(-1)
  expect(loaded.gear).toBe(-6)
  expect(loaded.history.setup).toBe(4)
  // In a backwards run, moving toward later dates rewinds the recording.
  expect(other.tick(start + 1)).toBe(start)
  checkState(history.frames[history.setup]!.state)
  expect(other.tick(start - 2)).toBe(start - 2)
  checkState(sim.snapshot().state)
  saved.frames[1]!.state[2] = NaN
  expect(() => unpack(saved)).toThrow()
})

test('a thousand solar masses strip Earth, disrupt the core and feed the disk even in fast forward', () => {
  const { sim, world, history } = experiment()
  const hole = collapsedSun(world)!, gm = SOLAR_GM * 1000
  sim.change({ kind: 'collapse', id: 'sun', object: hole })
  sim.change({ kind: 'edit', id: hole.id, values: { gm, radius: horizon(gm) } })
  world.update(start)
  const earth = world.get('earth').body, metrics = readings(world, earth)!
  expect(metrics.e).toBeWithin(0.998, 1)
  expect(metrics.near).toBeWithin(74000, 76000)
  expect(metrics.limit).toBeWithin(5.5e6, 5.6e6)
  expect(acceleration(world, earth).length() * 1000).toBeWithin(6, 6.3)
  world.update(start + 2.21)
  const events = history.frames.flatMap((f) => f.events)
  expect(events.some((e) => e.text.startsWith('Earth crossed the tidal limit'))).toBeTrue()
  expect(sim.has('earth')).toBeFalse()
  expect(events.filter((e) => e.text.startsWith('Earth fragment') && e.text.includes('joined the disk'))).toHaveLength(3)
  const saved = unpack(JSON.parse(JSON.stringify(archive(sim, 5, hole.id))))
  const other = experiment().sim
  const r = other.recording = saved.history
  const torn = r.frames.findIndex((f) => f.events.some((e) => e.text.includes('tore Earth apart')))
  expect(torn).toBeGreaterThan(0)
  other.restore(r.select(torn - 1))
  expect(other.find('earth')?.remnant).toBe('core')
  expect(other.find('earth')?.gm).toBeCloseTo(0.82 * earth.gm!, 6)
  other.restore(r.select(torn))
  expect(other.has('earth')).toBeFalse()
  expect(other.find(r.frames[torn]!.events[0]!.focus)?.remnant).toBe('fragment')
  expect(r.frames[torn - 1]!.ut).toBe(r.frames[torn]!.ut)
  other.restore(r.select(r.last))
  expect(other.diskGm(hole.id)).toBeGreaterThan(0)
  expect(other.diskGm(hole.id)).toEqual(sim.diskGm(hole.id))
  expect(other.streams).toEqual(sim.streams)
})

test('long recordings retain setup and a moving tip within a bounded sample count', () => {
  const { sim, history } = experiment()
  sim.change({ kind: 'remove', id: 'mars' })
  const sample = sim.snapshot()
  for (let i = 1; i <= 8 * MAX_FRAMES; i++) history.append({ ...sample, ut: start + i / 30 })
  expect(history.frames.length).toBeLessThanOrEqual(MAX_FRAMES)
  expect(history.setup).toBe(1)
  expect(history.end).toBe(start + 8 * MAX_FRAMES / 30)
  expect(history.frames.every((f, i) => !i || f.ut >= history.frames[i - 1]!.ut)).toBeTrue()
})
