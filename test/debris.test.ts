import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { body, FRAGMENTS } from '../src/data/bodies.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import { binding, particle, split, type Mass } from '../src/sim/debris.ts'
import { guest, orbitAround, PRESETS } from '../src/sim/experiment.ts'
import { integrate } from '../src/sim/gravity.ts'
import { formRing } from '../src/sim/rings.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { World } from '../src/sim/world.ts'

test('stripping and deep disruption conserve mass, centre of mass and momentum with finite fragment slots', () => {
  const parent: Mass = { ...body('earth'), gm: 398600, p: new Vector3(45213, 135, 2422), v: new Vector3(2, 7, 11) }
  const axis = new Vector3(1, -3, 5).normalize()
  const speed = 1.35 * Math.sqrt(binding(parent)) * parent.radius
  const [core, outer] = split(parent, [parent], axis, speed, 0.18, false)
  const pieces = split(core!, [core!, outer!], axis, speed, 0.44, true)
  pieces.push(outer!)
  expect(pieces).toHaveLength(3)
  for (const a of pieces) for (const b of pieces) if (a !== b)
    expect(a.p.distanceTo(b.p)).toBeGreaterThan(a.radius + b.radius)
  const full = FRAGMENTS.map((f) => ({ ...parent, id: f.id }))
  for (const result of [pieces, split(parent, full, axis, speed, 0.44, true), split(parent, full.slice(1), axis, speed, 0.44, true)]) {
    expect(result.reduce((sum, m) => sum + m.gm, 0)).toBeCloseTo(parent.gm, 8)
    for (const k of ['p', 'v'] as const) {
      const centre = result.reduce((v, m) => v.addScaledVector(m[k], m.gm / parent.gm), new Vector3())
      expect(centre.distanceTo(parent[k])).toBeLessThan(1e-10)
    }
  }
})

test('a moon near Earth sheds an outer layer while a fast flyby at the same distance survives', () => {
  const world = new World(), start = 9856.5
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world)
  const moon = guest(world, PRESETS[2]!)!, distance = 9200
  sim.change({ kind: 'add', object: moon, ...orbitAround(world, 'earth', moon, distance, 20, 0) })
  world.update(start + 60 / 86400)
  expect(sim.find(moon.id)?.remnant).toBe('core')
  expect(sim.streams[0]?.host).toBe('earth')
  const target = particle(body('earth'), new Vector3(), new Vector3())
  const fast = particle(moon, new Vector3(-20000, distance, 0), new Vector3(100, 0, 0))
  const result = integrate([target, fast], 400)
  expect(result.seconds).toBe(400)
  expect(fast.p.x).toBeGreaterThan(19000)
})

test('only bound debris that clears the surface feeds a ring, with no extra mass or momentum', () => {
  const earth = { ...body('earth'), gm: 398600, p: new Vector3(), v: new Vector3() }
  const moon = { ...body('moon'), gm: 4903, p: new Vector3(9200, 0, 0), v: new Vector3(-2, 0, 0) }
  const piece = { ...moon, gm: 800, p: new Vector3(11000, 0, 0), v: new Vector3(2, 6, 1) }
  expect(formRing(moon, earth, piece, 0, 1)).toBeUndefined()
  moon.v.set(0, 10, 0)
  expect(formRing(moon, earth, piece, 0, 1)).toBeUndefined()
  expect(earth.gm).toBe(398600)
  moon.v.set(0, 0, Math.sqrt((earth.gm + moon.gm) / 9200))
  const ring = formRing(moon, earth, piece, 0, 1)!
  expect(ring.radius).toBeCloseTo(9200, 6)
  expect(ring.pole[1]).toBeCloseTo(-1, 8)
  expect(earth.gm).toBe(398600 + ring.gm)
  expect(earth.gm + piece.gm).toBe(398600 + 800)
  for (const k of ['p', 'v'] as const) {
    const balance = earth[k].clone().multiplyScalar(earth.gm).addScaledVector(piece[k], piece.gm - 800)
    expect(balance.length()).toBeLessThan(1e-8)
  }
})

test('a lunar ring spreads after the core falls in and survives saving and rewinding', () => {
  const world = new World(), start = 9856.5
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world)
  sim.record()
  sim.change({ kind: 'move', id: 'moon', ...orbitAround(world, 'earth', body('moon'), 9200, 20, 30) })
  world.update(start + 60 / 86400)
  const arc = sim.ringAt('earth')!
  expect(arc.coverage).toBeLessThan(1)
  world.update(start + 1)
  const belt = sim.ringAt('earth')!
  expect(sim.has('moon')).toBeFalse()
  expect(belt.coverage).toBe(1)
  expect(belt.outer - belt.inner).toBeGreaterThan(arc.outer - arc.inner)
  expect(belt.inner).toBeGreaterThan(sim.find('earth')!.radius)
  expect(belt.gm).toBeLessThan(arc.gm)
  const file = archive(sim, 3, 'earth')
  const { history } = unpack(JSON.parse(JSON.stringify(file)))
  sim.restore(history.select(1))
  expect(sim.ringAt('earth')).toBeUndefined()
  sim.restore(history.select(history.last))
  expect(sim.ringAt('earth')).toEqual(belt)
  sim.change({ kind: 'remove', id: 'earth' })
  expect(sim.rings).toHaveLength(0)
  const ring = file.layouts.find((l) => l.rings?.length)!.rings![0]!
  ring.pole = ring.radial
  expect(() => unpack(file)).toThrow()
})
