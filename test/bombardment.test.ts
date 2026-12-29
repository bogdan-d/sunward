import { MakeTime } from 'astronomy-engine'
import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { body } from '../src/data/bodies.ts'
import { readFrame } from '../src/sim/archive.ts'
import { Bombardment, CLOSE_PASS_KM, type BombardmentEncounter, type BombardmentReading } from '../src/sim/bombardment.ts'
import { dateToUt } from '../src/sim/clock.ts'
import { epoch, prepareScenario, SCENARIOS } from '../src/sim/scenarios.ts'
import { AU, SECONDS_PER_DAY, truePosition } from '../src/sim/world.ts'

const start = dateToUt(Date.UTC(2027, 0, 1, 12))
const model = new Bombardment(start)

test('a later snapshot without a timeline still reconstructs the same swarm and rejects invalid settings', () => {
  const { sim } = prepareScenario(SCENARIOS.find(s => s.study === 'bombardment')!, [2027, 25, 20000, 4, 3])
  const original = new Bombardment(start, 25, 20000, 4, 3)
  sim.advance(start + 10)
  const file = JSON.parse(JSON.stringify(sim.snapshot()))
  const frame = readFrame(file)
  const [year, ...parameters] = frame.layout.bombardment!
  const resumed = new Bombardment(epoch(year!), ...parameters)
  expect(frame.ut).toBe(start + 10)
  expect(resumed.encounters).toEqual(original.encounters)
  file.layout.bombardment[1] = 'invalid'
  expect(() => readFrame(file)).toThrow()
})

test('a retrograde impulse in the belt lowers perihelion at fixed launch position and conserves orbital energy thereafter', () => {
  const harder = new Bombardment(start, 250)
  let innermost = Infinity, earliestReturn = Infinity
  expect(model.particles.length).toBeGreaterThan(300)
  for (const { id, orbit } of model.particles) {
    const r = orbit.position(start), v = orbit.velocity(start).divideScalar(SECONDS_PER_DAY)
    const other = harder.particles[id - 1]!.orbit
    expect(r.length() / AU).toBeWithin(2.1, 3.2)
    expect(r.distanceTo(other.position(start))).toBeLessThan(0.001)
    expect(v.length() - other.velocity(start).length() / SECONDS_PER_DAY).toBeCloseTo(0.25, 8)
    const q = orbit.position(start + orbit.period / 2).length()
    const speed = orbit.velocity(start + orbit.period / 2).length() / SECONDS_PER_DAY
    const lowered = other.position(start + other.period / 2).length()
    expect(lowered).toBeLessThan(q)
    innermost = Math.min(innermost, lowered)
    earliestReturn = Math.min(earliestReturn, other.period + other.inwardCrossing(1.7 * AU))
    expect(speed ** 2 - v.lengthSq()).toBeCloseTo(2 * body('sun').gm! * (1 / q - 1 / r.length()), 7)
  }
  // The acceleration bound and the single inward sweep must still cover these faster orbits.
  expect(innermost).toBeGreaterThan(0.60 * AU)
  expect(start + earliestReturn).toBeGreaterThan(model.endUt)
})

const offset = (run: Bombardment, event: BombardmentEncounter, seconds: number) => {
  const ut = event.ut + seconds / SECONDS_PER_DAY
  return run.position(event.particle, ut).sub(truePosition(event.target, MakeTime(ut), new Vector3()))
}

test('continuous encounters resolve centre-distance minima and inbound surface crossings between clear samples', () => {
  const hit = new Set<number>(), worlds = new Set<string>()
  for (const event of model.encounters) {
    const { particle, target, impact, km, speed } = event
    expect(hit.has(particle)).toBeFalse()
    const before = offset(model, event, -1), after = offset(model, event, 1)
    expect(before.distanceTo(after) / 2).toBeCloseTo(speed, 4)
    expect(offset(model, event, 0).length()).toBeCloseTo(km, 2)
    expect(before.length()).toBeGreaterThan(km)
    if (impact) {
      hit.add(particle)
      worlds.add(target)
      expect(km).toBe(body(target).radius)
      expect(after.length()).toBeLessThan(km)
      expect(offset(model, event, 2 * SECONDS_PER_DAY).length()).toBeGreaterThan(km)
    } else {
      expect(km).toBeGreaterThan(body(target).radius)
      expect(km).toBeLessThanOrEqual(CLOSE_PASS_KM)
      expect(after.length()).toBeGreaterThan(km)
    }
  }
  expect(worlds).toEqual(new Set(['venus', 'earth', 'mars']))
  expect(model.reading(model.endUt).active).toBe(model.particles.length - hit.size)
})

test('a jump across the survey, a rewind by one second and a fresh recipe give the same catalogue and state', () => {
  const copy = new Bombardment(start, 0, 0, 1, 1)
  expect(copy.encounters).toEqual(model.encounters)
  const end = model.reading(model.endUt)
  expect(end.passes).toBe(53)
  expect(end.impacts).toBe(11)
  expect(end.next).toBeUndefined()
  expect(end.closest?.km).toBeCloseTo(6748, 0)
  const first = model.encounters.find(e => e.impact)!
  expect(first.ut - start).toBeCloseTo(327.28424, 4)
  expect(model.reading(first.ut).impacts).toBe(1)
  const before = model.reading(first.ut - 1 / SECONDS_PER_DAY)
  expect(before.impacts).toBe(0)
  expect(before.next).toEqual(first)
  expect(before.passes).toBe(1)
  expect(model.reading(start).passes).toBe(0)
  expect(copy.reading(first.ut)).toEqual(model.reading(first.ut))
  expect(copy.position(first.particle, first.ut)).toEqual(model.position(first.particle, first.ut))
  expect(model.reading(model.endUt + 100)).toEqual(end)
})

test('high-frequency scrubbing reuses a bounded set of readings and caller-owned position storage', () => {
  const states = new Set<BombardmentReading>(), point = new Vector3()
  for (let i = 0; i < 10_000; i++) {
    const ut = start + (model.endUt - start) * ((i * 7919) % 10_000) / 10_000
    states.add(model.reading(ut))
  }
  expect(states.size).toBeLessThanOrEqual(model.encounters.length + 1)
  expect(model.position(1, start, point)).toBe(point)
})

test('aim and dispersion change the outcome, and the search also finds unplanned encounters outside the aimed stream', () => {
  expect(new Bombardment(start, 0, 20_000).reading(model.endUt).impacts).toBe(0)
  expect(new Bombardment(start, 0, 0, 16).reading(model.endUt).passes).toBeLessThan(model.reading(model.endUt).passes)
  const other = new Bombardment(start, 0, 0, 1, 5)
  const crossing = other.encounters.find(e => e.particle === 146)!
  expect(crossing.target).toBe('earth')
  expect(crossing.speed).toBeCloseTo(15.903, 3)
  expect(offset(other, crossing, 0).length()).toBeCloseTo(394527, 0)
})
