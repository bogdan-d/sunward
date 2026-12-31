import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { Vector3 } from 'three'
import { dateToUt } from '../src/sim/clock.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { AU, World } from '../src/sim/world.ts'

// Years of gravity take several times longer on a busy build machine than on a desktop.
setDefaultTimeout(30_000)

const START = dateToUt(new Date('2027-01-01T00:00:00Z'))
const begin = () => {
  const world = new World()
  world.update(START, true)
  return { world, sandbox: new Sandbox(world) }
}
/** Run in frames, as the app does. */
const run = (s: Sandbox, days: number) => {
  for (let t = START; t !== START + days; ) t = s.advance(Math.min(Math.abs(t - START) + 3, Math.abs(days)) * Math.sign(days) + START)
}

describe('gravity alone', () => {
  test('keeps the planets on their real courses for five years', () => {
    const { world, sandbox } = begin()
    run(sandbox, 5 * 365.25)
    world.update(START + 5 * 365.25, true)
    // the ephemeris is a shortened series that knows Mercury's speed to one part in ten thousand, which adds up over 21 laps
    for (const [id, limit] of [['mercury', 3], ['earth', 0.2], ['jupiter', 0.1], ['neptune', 0.1], ['halley', 0.1]] as const) {
      const p = new Vector3()
      sandbox.position(id, p)
      expect((p.angleTo(world.get(id).position) * 180) / Math.PI).toBeLessThan(limit)
    }
  })

  test('runs backwards to where it started', () => {
    const { world, sandbox } = begin()
    run(sandbox, 400)
    sandbox.advance(START)
    while (sandbox.advance(START) !== START);
    const p = new Vector3()
    sandbox.position('mars', p)
    expect(p.distanceTo(world.get('mars').position) / AU).toBeLessThan(1e-3)
  })
})

describe('things thrown in', () => {
  test('a body at circular speed stays on a circle, as predicted', () => {
    const { sandbox } = begin()
    const at = new Vector3(0, 0.6 * AU, 0) // over the pole, away from the planets
    const v = new Vector3(Math.sqrt(1.32712440018e11 / (0.6 * AU)), 0, 0)
    const path = sandbox.predict('straycomet', at, v, 160)
    for (const p of path) expect(p.length() / (0.6 * AU)).toBeCloseTo(1, 2)
    sandbox.add('straycomet', at, v)
    run(sandbox, 160)
    const p = new Vector3()
    sandbox.position('straycomet', p)
    expect(p.distanceTo(path.at(-1)!) / AU).toBeLessThan(0.02)
  })

  test('a black hole tears Earth off its orbit', () => {
    const { sandbox } = begin()
    sandbox.add('blackhole', new Vector3(3 * AU, 0, 0), new Vector3(-20, 0, 0))
    run(sandbox, 500)
    const p = new Vector3()
    expect(!sandbox.position('earth', p) || Math.abs(p.length() / AU - 1) > 0.3).toBe(true)
  })

  test('a planet falling towards a black hole does not cut short this preview or the next one', () => {
    const { world, sandbox } = begin()
    const at = world.get('earth').position.clone().add(new Vector3(0, 0.08 * AU, 0))
    const hole = sandbox.predict('blackhole', at, new Vector3(), 10)
    sandbox.add('blackhole', at, new Vector3())
    const from = new Vector3(AU, 0, 0), velocity = new Vector3(0, 0, -18)
    const comet = sandbox.predict('straycomet', from, velocity, 10)
    sandbox.add('straycomet', from, velocity)
    run(sandbox, 10)
    const end = new Vector3()
    sandbox.position('blackhole', end)
    expect(hole.at(-1)!.distanceTo(end) / AU).toBeLessThan(0.001)
    sandbox.position('straycomet', end)
    expect(comet.at(-1)!.distanceTo(end) / AU).toBeLessThan(0.001)
  })

  test('a black hole that swallows the Sun takes its place', () => {
    const { world, sandbox } = begin()
    world.sandbox = sandbox
    sandbox.add('blackhole', new Vector3(0, 0.3 * AU, 0), new Vector3())
    for (let d = 1; d <= 30; d++) world.update(START + d)
    expect(sandbox.takeCollisions()).toContainEqual({ lost: 'sun', into: 'blackhole' })
    expect(world.get('sun').exists).toBe(false)
    expect(world.get('blackhole').position.length()).toBe(0)
    expect(sandbox.centreId).toBe('blackhole')
    expect(sandbox.tide!.spin).toBeLessThan(0.01)
    expect(sandbox.tide!.pole.length()).toBeCloseTo(1)
    expect(sandbox.predict('straycomet', new Vector3(AU, 0, 0), new Vector3(0, 0, 100), 30).every((p) => Number.isFinite(p.x))).toBe(true)
  })

  test('a disruption keeps the orbital plane and can be rewound across contact', () => {
    const { sandbox } = begin()
    const at = new Vector3(4.46e6, 0, 0), v = new Vector3(0, 0, -74.8759)
    sandbox.add('blackhole', at, v)
    const tide = sandbox.tide!, before = sandbox.centreGm
    run(sandbox, 2.25 / 24)
    expect(tide.pull).toBeGreaterThan(0.5)
    expect(sandbox.has('sun')).toBe(true)
    run(sandbox, 0.6)
    expect(sandbox.centreId).toBe('blackhole')
    expect(tide.pole.y).toBeCloseTo(1)
    expect(tide.pole.dot(tide.radial)).toBeCloseTo(0)
    const hours = tide.hours
    expect(hours).toBeCloseTo(12, 0)
    run(sandbox, 0.6)
    expect(tide.hours).toBe(hours)
    expect(sandbox.advance(START)).toBe(START)
    expect(sandbox.centreId).toBe('sun')
    expect(sandbox.centreGm / before).toBeCloseTo(1, 10)
    expect(sandbox.velocity('blackhole', new Vector3()).distanceTo(v)).toBeLessThan(1)
    run(sandbox, 0.6)
    expect(tide.hours).toBeCloseTo(hours, 1)
  })

  test('a close flyby raises a tide without swallowing the Sun', () => {
    const { sandbox } = begin()
    sandbox.add('blackhole', new Vector3(0.3 * AU, 0, 0), new Vector3(0, 0, 60))
    run(sandbox, 3.48)
    expect(sandbox.tide!.pull).toBeGreaterThan(0.1)
    run(sandbox, 6)
    expect(sandbox.tide!.pull).toBe(0)
    expect(sandbox.tide!.hours).toBe(0)
    expect(sandbox.has('sun')).toBe(true)
  })

  test('something let go at rest has an orbit that can be drawn', () => {
    const { world, sandbox } = begin()
    world.sandbox = sandbox
    sandbox.add('straycomet', new Vector3(0.5 * AU, 0, 0), new Vector3())
    for (let d = 0; d < 20; d++) {
      world.update(START + d / 60)
      const orbit = world.orbit('straycomet')!
      expect(orbit.closed).toBe(true)
      expect(orbit.position(world.ut + 0.0008).distanceTo(world.get('straycomet').position) / AU).toBeLessThan(0.01)
    }
  })

  test('a comet falling into the Sun breaks up and its fragments reach the surface', () => {
    const { sandbox } = begin()
    sandbox.add('straycomet', new Vector3(0, 0.3 * AU, 0), new Vector3(0, -30, 0))
    run(sandbox, 40)
    expect(sandbox.has('straycomet')).toBe(false)
    const news = sandbox.takeCollisions()
    expect(news.some((e) => e.message?.includes('tore Your comet apart'))).toBeTrue()
    expect(news.filter((e) => e.into === 'sun')).toHaveLength(3)
    expect(sandbox.snapshot().layout.bodies.some((b) => b.remnant)).toBeFalse()
  })
})
