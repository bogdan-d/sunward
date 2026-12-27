import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { body, FRAGMENTS } from '../src/data/bodies.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import type { Mass } from '../src/sim/debris.ts'
import { guest } from '../src/sim/experiment.ts'
import { impact } from '../src/sim/impact.ts'
import { Orbit } from '../src/sim/kepler.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { World } from '../src/sim/world.ts'

test('radial ejecta start at the impact site and move at the launch speed on both sides of escape', () => {
  const at = new Vector3(6384.51, 0, 0)
  for (const speed of [-12, -6, 6, 12]) {
    const orbit = Orbit.fromState(at, new Vector3(speed, 0, 0), 398600.44, 0)
    expect(orbit.position(0).distanceTo(at)).toBeLessThan(0.01)
    expect(orbit.position(1).x - orbit.position(0).x).toBeCloseTo(speed - 0.005, 3)
  }
})

test('impacts conserve mass and momentum without adding kinetic energy in a moving frame', () => {
  const a: Mass = { ...body('earth'), gm: 398600, p: new Vector3(1e6, 3e6, 1e5), v: new Vector3(17, 15, 23) }
  const b: Mass = { ...body('mars'), gm: 42828, p: a.p.clone().add(new Vector3(a.radius + body('mars').radius, 0, 0)), v: new Vector3() }
  const centre = (parts: Mass[], field: 'p' | 'v') =>
    parts.reduce((v, m) => v.addScaledVector(m[field], m.gm / (a.gm + b.gm)), new Vector3())
  for (const [normal, tangent] of [[4, 0], [8, 24], [30, 2], [100, 4]] as const) {
    b.v.copy(a.v).add(new Vector3(-normal, 0, tangent))
    const { parts } = impact(a, b, [a, b], 0, 1)!
    expect(parts.reduce((sum, m) => sum + m.gm, 0)).toBeCloseTo(a.gm + b.gm, 7)
    for (const field of ['p', 'v'] as const) expect(centre(parts, field).distanceTo(centre([a, b], field))).toBeLessThan(1e-8)
    const kinetic = (ms: Mass[]) => ms.reduce((e, m) => e + m.gm * m.v.lengthSq(), 0)
    expect(kinetic(parts)).toBeLessThan(kinetic([a, b]))
  }
})

const start = 9856.5
function collide(normal: number, tangent = 0, direction = 1) {
  const world = new World()
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world), history = sim.record()
  const earth = world.get('earth'), copy = guest(world, earth.body)!
  sim.change({
    kind: 'add', object: copy, at: earth.position.clone().add(new Vector3(2 * copy.radius + 100, 0, 0)),
    velocity: world.velocity('earth').add(new Vector3(-normal, 0, tangent).multiplyScalar(direction)),
  })
  world.update(start + direction * 120 / 86400)
  const events = history.frames.flatMap((f) => f.events.filter((e) => e.kind === 'impact'))
  expect(events).toHaveLength(1)
  return { sim, history, copy, event: events[0]! }
}

test('only dissipated kinetic energy heats an impact, even in a moving frame', () => {
  const a: Mass = { ...body('earth'), gm: 398600, temperature: 280, p: new Vector3(), v: new Vector3(30, 0, 0) }
  const b: Mass = { ...a, id: 'guest4', temperature: 300, p: new Vector3(2 * a.radius, 0, 0), v: a.v.clone() }
  const hit = (normal: number, tangent: number) => {
    b.v.copy(a.v).add(new Vector3(-normal, tangent, 0))
    return impact(a, b, [a, b], 0, 1)!.parts
  }
  expect(hit(0, 0)[0]!.temperature).toBe(290)
  expect(hit(6, 0)[0]!.temperature).toBeCloseTo(290 + 120 * 6 ** 2 / 8)
  const graze = hit(2, 20)
  expect(graze).toHaveLength(2)
  expect(graze[0]!.temperature).toBeCloseTo(280 + 120 * (2 ** 2 - 0.9 ** 2) / 8)
  const split = hit(14, 0)
  expect(split).toHaveLength(2)
  for (const piece of split) expect(piece.temperature).toBeCloseTo(290 + 120 * 14 ** 2 / 16)
})

test('speed distinguishes merging, ejection and breakup for the same head-on encounter', () => {
  const slow = collide(6)
  expect(slow.sim.find('earth')!.gm).toBeCloseTo(2 * slow.copy.gm!, 6)
  expect(slow.sim.has(slow.copy.id)).toBeFalse()
  const saved = unpack(JSON.parse(JSON.stringify(archive(slow.sim, 3, 'earth'))))
  const frame = saved.history.frames.find((f) => f.events.some((e) => e.kind === 'impact'))!
  const site = frame.layout.streams![0]!.site!
  slow.sim.restore(frame)
  const world = new World()
  world.sandbox = slow.sim
  world.update(frame.ut, true)
  const direction = new Vector3().fromArray(site).applyQuaternion(world.get('earth').spin)
  expect(direction.distanceTo(new Vector3(1, 0, 0))).toBeLessThan(0.001)
  expect(slow.sim.climate('earth')!.kelvin).toBeGreaterThan(800)
  const partial = collide(14)
  expect(partial.sim.find('earth')!.remnant).toBe('core')
  expect(partial.sim.find(FRAGMENTS[0]!.id)!.remnant).toBe('fragment')
  expect(partial.sim.has(partial.copy.id)).toBeFalse()
  const fast = collide(40)
  expect(fast.sim.has('earth')).toBeFalse()
  expect(fast.sim.has(fast.copy.id)).toBeFalse()
  expect(FRAGMENTS.filter((m) => fast.sim.has(m.id))).toHaveLength(2)
  expect(fast.sim.find(fast.event.focus)!.remnant).toBe('fragment')
  const { history } = unpack(JSON.parse(JSON.stringify(archive(fast.sim, 3, fast.event.focus))))
  const i = history.frames.findIndex((f) => f.events.some((e) => e.kind === 'impact'))
  fast.sim.restore(history.select(i - 1))
  expect(fast.sim.has('earth') && fast.sim.has(fast.copy.id)).toBeTrue()
  expect(fast.sim.streams).toHaveLength(0)
  fast.sim.restore(history.select(i))
  expect(fast.sim.streams[0]?.host).toBe(fast.event.focus)
  expect(fast.sim.streams[0]?.plume).toBe(1)
  expect(fast.sim.has('earth')).toBeFalse()
})

test('fast glancing shots separate once in either time direction and retain both identities', () => {
  for (const direction of [1, -1]) {
    const { sim, copy } = collide(8, 18, direction)
    const a = sim.find('earth')!, b = sim.find(copy.id)!
    expect(a.gm).toBe(b.gm)
    expect(b.p.distanceTo(a.p)).toBeGreaterThan(a.radius + b.radius)
    expect(b.v.clone().sub(a.v).dot(b.p.clone().sub(a.p)) * direction).toBeGreaterThan(0)
  }
})

test('a merger loses atmosphere, retains condensed water and leaves a replayable impact basin', () => {
  const { sim, copy } = collide(6)
  const saved = archive(sim, 3)
  const { history } = unpack(JSON.parse(JSON.stringify(saved)))
  const i = history.frames.findIndex((f) => f.events.some((e) => e.kind === 'impact'))
  sim.restore(history.select(i - 1))
  const a = sim.find('earth')!, b = sim.find(copy.id)!
  expect(a.scar).toBeUndefined()
  const gas = a.environment!.gas * a.radius ** 2 + b.environment!.gas * b.radius ** 2
  const water = a.environment!.water * a.radius ** 2 + b.environment!.water * b.radius ** 2
  sim.restore(history.select(i))
  const survivor = sim.find('earth')!
  const retained = survivor.environment!.gas * survivor.radius ** 2 / gas
  expect(retained).toBeGreaterThan(0)
  expect(retained).toBeLessThan(0.99)
  expect(survivor.environment!.water * survivor.radius ** 2 / water).toBeCloseTo(1, 4)
  expect(history.frames[i]!.events.some((e) => e.kind === 'climate' && e.text.includes('stripped'))).toBeTrue()
  expect(survivor.scar!.site).toEqual(sim.streams[0]!.site!)
  const scar = saved.layouts.flatMap((l) => l.bodies).find((b) => b.scar)!.scar!
  scar.radius = NaN
  expect(() => unpack(saved)).toThrow()
})

test('cohesion matters for slow collisions between small objects of equal size and mass', () => {
  function ejecta(material: string) {
    const a: Mass = { ...body('vesta'), gm: 0.00008, material, radius: 5, p: new Vector3(), v: new Vector3() }
    const b: Mass = { ...a, id: 'guest4', p: new Vector3(10, 0, 0), v: new Vector3(-0.03, 0, 0) }
    return impact(a, b, [a, b], 0, 1)!.parts[1]?.gm ?? 0
  }
  expect(ejecta('Ice')).toBeGreaterThan(ejecta('Rock'))
  expect(ejecta('Rock')).toBeGreaterThan(ejecta('Iron'))
})
