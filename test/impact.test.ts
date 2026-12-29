import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { body, FRAGMENTS } from '../src/data/bodies.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import type { Mass } from '../src/sim/debris.ts'
import { guest, PRESETS } from '../src/sim/experiment.ts'
import { integrate } from '../src/sim/gravity.ts'
import { GRAVITY, type Gravity } from '../src/sim/relativity.ts'
import { impact } from '../src/sim/impact.ts'
import { impactRecord } from '../src/sim/impact-record.ts'
import { Orbit } from '../src/sim/kepler.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { AU, World } from '../src/sim/world.ts'

test('fast forward resolves the first collision even when counter-orbiting planets start with zero relative speed', () => {
  const r = 1.5e6, gm = body('sun').gm!
  const run = (model: Gravity, step: number) => {
    const planets = [-1, 1].map(side => ({
      p: new Vector3(side * r, 0, 0), v: new Vector3(0, 0, Math.sqrt(gm / r)), gm: 1.2e6, radius: 9600,
    }))
    const system = [{ p: new Vector3(), v: new Vector3(), gm, radius: body('sun').radius }, ...planets]
    for (let t = 0; t < 9000; t += step) {
      const progress = integrate(system, step, Infinity, model)
      if (!progress.hit) continue
      expect(planets[0]!.p.distanceTo(planets[1]!.p)).toBeCloseTo(19200, 2)
      return t + progress.seconds
    }
    throw new Error('missed first conjunction')
  }
  for (const model of GRAVITY) {
    const first = run(model, 300)
    expect(first).toBeWithin(7800, 7900)
    expect(Math.abs(run(model, 21600) - first)).toBeLessThan(0.1)
  }
})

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
  for (const [normal, tangent] of [[4, 1], [8, 24], [30, 2], [100, 4]] as const) {
    b.v.copy(a.v).add(new Vector3(-normal, 0, tangent))
    const { parts } = impact(a, b, [a, b], 0, 1)!
    expect(parts.reduce((sum, m) => sum + m.gm, 0)).toBeCloseTo(a.gm + b.gm, 7)
    for (const field of ['p', 'v'] as const) expect(centre(parts, field).distanceTo(centre([a, b], field))).toBeLessThan(1e-8)
    const kinetic = (ms: Mass[]) => ms.reduce((e, m) => e + m.gm * m.v.lengthSq(), 0)
    expect(kinetic(parts)).toBeLessThan(kinetic([a, b]))
    const angular = (ms: Mass[]) => {
      const p = centre(ms, 'p'), v = centre(ms, 'v')
      return ms.reduce((l, m) => {
        const pole = new Vector3().fromArray(m.spinAxis ?? [0, 1, 0])
        if (m.day) l.addScaledVector(pole, 0.4 * m.gm * m.radius ** 2 * 2 * Math.PI / (m.day * 86400))
        return l.addScaledVector(m.p.clone().sub(p).cross(m.v.clone().sub(v)), m.gm)
      }, new Vector3())
    }
    const initial = angular([a, b])
    expect(angular(parts).distanceTo(initial) / initial.length()).toBeLessThan(1e-8)
  }
})

test('a steep high-speed graze erodes the projectile while a glancing pass stays intact', () => {
  const a: Mass = { ...body('earth'), gm: 398600, p: new Vector3(), v: new Vector3() }
  const b: Mass = { ...a, id: 'guest4', p: new Vector3(a.radius * 2, 0, 0), v: new Vector3(-26.5, 0, 46) }
  const result = impact(a, b, [a, b], 0, 1)!
  expect(result.graze).toBeTrue()
  expect(result.parts[0]!.gm).toBe(a.gm)
  expect(result.parts[1]!.gm).toBeLessThan(b.gm)
  expect(result.parts[2]!.remnant).toBe('fragment')
  b.v.set(-2, 0, 53)
  expect(impact(a, b, [a, b], 0, 1)!.parts[1]!.gm).toBe(b.gm)
})

const start = 9856.5

test('a hand throw from the orbital plane intercepts a moving Earth in the full simulation', () => {
  for (const direction of [1, -1]) {
    const world = new World()
    world.update(start, true)
    const sim = world.sandbox = new Sandbox(world), history = sim.record()
    const object = guest(world, PRESETS.find(p => p.name === 'Rocky planet')!)!
    const at = world.get('earth').position.clone().setY(0).add(new Vector3(.4 * AU, 0, 0))
    const initial = sim.snapshot()
    const shot = sim.intercept(object, at, 'earth', direction)!
    expect(shot.targetPath.at(-1)!.distanceTo(shot.targetPath[0]!)).toBeGreaterThan(.1 * AU)
    expect(sim.snapshot().state).toEqual(initial.state)
    sim.change({ kind: 'add', object, at, velocity: shot.velocity })
    sim.advance(start + direction * shot.seconds * 1.03 / 86400)
    const hit = impactRecord(history.frames, history.lastImpact)!
    expect(hit.a.id).toBe(object.id)
    expect(hit.b.id).toBe('earth')
    expect(hit.direction).toBe(direction)
    expect(Math.abs(hit.ut - start) * 86400 / shot.seconds).toBeCloseTo(1, 2)
    expect(hit.b.v.clone().sub(hit.a.v).dot(hit.axis)).toBeLessThan(0)
  }
})

test('the freehand preview resolves the Moon even when a fast shot crosses it between dots', () => {
  const world = new World()
  world.update(start, true)
  const sim = new Sandbox(world), moon = world.get('moon')
  const object = guest(world, PRESETS.find(p => p.name === 'Asteroid')!)!
  const at = moon.position.clone().add(new Vector3(0, 30000, 0))
  const velocity = world.velocity('moon').add(new Vector3(0, -70, 0))
  const { closest } = sim.preview(object, at, velocity)
  expect(closest?.body.id).toBe('moon')
  expect(closest?.clearance).toBe(0)
  expect(Math.abs(closest!.seconds - (30000 - object.radius - moon.body.radius) / 70)).toBeLessThan(1)
})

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
  const clumps = FRAGMENTS.flatMap(m => fast.sim.find(m.id) ?? [])
  expect(clumps.length).toBeGreaterThan(2)
  expect(clumps.reduce((sum, m) => sum + m.gm, 0)).toBeCloseTo(2 * fast.copy.gm!, 6)
  expect(fast.sim.find(fast.event.focus)!.remnant).toBe('fragment')
  const { history } = unpack(JSON.parse(JSON.stringify(archive(fast.sim, 3, fast.event.focus))))
  const i = history.frames.findIndex((f) => f.events.some((e) => e.kind === 'impact'))
  const hit = impactRecord(history.frames, i)!
  expect(hit.parts.map(p => p.id)).toEqual(clumps.map(p => p.id))
  expect(hit.a.p.distanceTo(hit.b.p)).toBeCloseTo(2, 4)
  expect(hit.speed).toBeCloseTo(40, 0)
  expect(hit.parts.reduce((sum, p) => sum.addScaledVector(p.v, p.gm), new Vector3()).length()).toBeLessThan(1e-8)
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
