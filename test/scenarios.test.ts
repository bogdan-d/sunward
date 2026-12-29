import { expect, test } from 'bun:test'
import { body, moonsOf } from '../src/data/bodies.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import { guest, PRESETS, SOLAR_GM } from '../src/sim/experiment.ts'
import { defaults, prepareScenario, SCENARIOS } from '../src/sim/scenarios.ts'
import { AU, World } from '../src/sim/world.ts'
import { recordedReading } from '../src/sim/compare.ts'
import { sampleAt } from '../src/sim/history.ts'
import { shellCentre } from '../src/sim/supernova.ts'
import { integrate } from '../src/sim/gravity.ts'
import { trackFor } from '../src/sim/stellar.ts'
import { Vector3 } from 'three'

const preset = (name: string) => SCENARIOS.find((s) => s.name === name)!

test('each scenario recreates its initial conditions after saving, and an extreme choice remains replayable', () => {
  for (const scenario of SCENARIOS) {
    const { sim } = prepareScenario(scenario)
    const run = unpack(JSON.parse(JSON.stringify(archive(sim, 0)))).history
    const fresh = prepareScenario(scenario).sim.snapshot()
    const restarted = run.frames[run.setup]!
    expect(restarted.state.every((x, i) => x === fresh.state[i])).toBeTrue()
    expect(restarted.layout.bodies.map(b => b.radius)).toEqual(fresh.layout.bodies.map(b => b.radius))
    const variant = prepareScenario(scenario, [2100, ...scenario.parameters.map((p) => p.options.at(-1)!)])
    expect(variant.sim.has(variant.view.focus)).toBeTrue()
    const saved = unpack(archive(variant.sim, 5))
    expect(saved.history.start).not.toBe(run.start)
  }
})

test('the black hole mass determines whether Earth is torn apart', () => {
  const scenario = preset('A thousand Suns')
  for (const mass of [1, 1000]) {
    const { sim, start } = prepareScenario(scenario, [2027, mass])
    expect(sim.centreGm).toBe(mass * SOLAR_GM)
    sim.advance(start + 3)
    expect(sim.has('earth')).toBe(mass === 1)
  }
})

test('rocky embryos accrete under their own gravity, with slower encounters growing larger bodies', () => {
  const setup = preset('Planet formation')
  const { sim, start } = prepareScenario(setup)
  expect(sim.has('earth')).toBeFalse()
  const initial = sim.growth!, first = sim.find('guest0')!, second = sim.find('guest1')!
  const radius = Math.cbrt(first.radius ** 3 + second.radius ** 3)
  sim.advance(start + 3)
  const final = sim.growth!
  expect(final.count).toBeLessThan(initial.count)
  expect(final.gm / initial.gm).toBeCloseTo(1, 12)
  expect(sim.find(first.id)!.radius).toBeCloseTo(radius, 5)
  expect(sim.find(first.id)!.gm).toBeCloseTo(first.gm + second.gm, 5)
  const hot = prepareScenario(setup, [2027, 10, 80]).sim
  hot.advance(start + 3)
  expect(hot.growth!.count).toBeGreaterThan(final.count)
  expect(hot.growth!.largest!.gm).toBeLessThan(final.largest!.gm)
  const saved = unpack(JSON.parse(JSON.stringify(archive(sim, 0)))).history
  const hit = saved.frames.findIndex(f => f.events.some(e => e.kind === 'impact'))
  sim.restore(saved.frames[hit - 1]!)
  expect(sim.has(second.id)).toBeTrue()
  sim.restore(saved.frames[hit]!)
  expect(sim.has(second.id)).toBeFalse()
  expect(sim.growth!.count).toBe(initial.count - 1)
})

test('sparse formation replay follows the inner orbit and saves only actual solver samples', () => {
  const { sim, start } = prepareScenario(preset('Planet formation'))
  sim.advance(start + 3)
  sim.advance(start + 3 + 48.7)
  const history = sim.recording!
  const saved = history.frames.length
  const mid = start + 3 + 48.7 / 2
  sim.restore(history.playback(mid)!)
  const ember = recordedReading(sim.snapshot(), 'guest0')!
  expect(ember.radius / AU).toBeCloseTo(0.36, 3)
  expect(ember.eccentricity).toBeLessThan(0.001)
  const restored = unpack(JSON.parse(JSON.stringify(archive(sim, 8)))).history
  expect(restored.frames.length).toBe(saved)
  expect(recordedReading(sampleAt(restored.frames, mid)!, 'guest0')!.position.distanceTo(ember.position)).toBeLessThan(0.001)
})

test('the twins share one stable outer orbit but an aimed throw targets an individual Earth', () => {
  const { sim, start } = prepareScenario(preset('Two Earths'))
  const world = new World()
  world.sandbox = sim
  const centre = new Vector3()
  world.update(start, true)
  const year = world.orbit('earth', centre)!.period
  const object = guest(world, PRESETS.find(p => p.name === 'Rocky planet')!)!
  const at = world.get('earth').position.clone().setY(0).add(new Vector3(.02 * AU, 0, 0))
  const shot = sim.intercept(object, at, 'earth')!
  world.update(start + 5, true)
  expect(Math.abs(world.orbit('earth', centre)!.period - year)).toBeLessThan(.01)
  sim.restore(sim.recording!.select(sim.recording!.setup))
  sim.change({ kind: 'add', object, at, velocity: shot.velocity })
  sim.advance(start + 1.05 * shot.seconds / 86400)
  const first = sim.recording!.frames.flatMap(f => f.events).find(e => e.contact)
  expect(first?.contact).toContain('earth')
})

test('long orbits carry moon mass and a fixed conservation baseline across saves and interventions', () => {
  const { sim, start } = prepareScenario(preset('Long orbits'))
  expect(sim.snapshot().layout.bodies).toHaveLength(9)
  expect(sim.has('moon')).toBeFalse()
  expect(sim.find('earth')!.gm).toBeCloseTo(body('earth').gm! + body('moon').gm!, 3)
  sim.advance(start + 3652.5)
  const drift = sim.drift!
  expect(drift.years).toBe(10)
  expect(drift.energy).toBeLessThan(1e-9)
  expect(drift.angular).toBeLessThan(1e-9)
  const { history } = unpack(JSON.parse(JSON.stringify(archive(sim, 8))))
  sim.restore(history.select(0))
  expect(sim.drift!.energy).toBe(0)
  sim.restore(history.select(history.last))
  expect(sim.drift).toEqual(drift)
  sim.change({ kind: 'remove', id: 'jupiter' })
  expect(sim.drift!.energy).toBeGreaterThan(0.1)
})

test('a sparse century replay follows Mercury around the Sun between distant samples', () => {
  const { sim, start } = prepareScenario(preset('Long orbits'))
  const time = start + 182.625
  const first = sim.snapshot()
  sim.advance(time)
  const actual = sim.find('mercury')!.p.clone().sub(sim.origin)
  sim.advance(start + 365.25)
  const sample = sampleAt([first, sim.snapshot()], time)!
  sim.restore(sample)
  const estimate = sim.find('mercury')!.p.clone().sub(sim.origin)
  expect(estimate.distanceTo(actual)).toBeLessThan(1000)
})

test('recorded irradiance follows the supernova flash without changing Earth’s orbit', () => {
  const { sim, start } = prepareScenario(preset('Nearby supernova'))
  for (const days of [0.1, 1]) {
    sim.advance(start + days)
    const reading = recordedReading(sim.snapshot(), 'earth')!
    expect(reading.flux!).toBeCloseTo(sim.climate('earth')!.flux, 3)
    expect(reading.eccentricity!).toBeGreaterThan(0.01)
    expect(reading.eccentricity!).toBeLessThan(0.03)
  }
})

test('a fast run stops at the moving Earth once, including across saved shock boundaries', () => {
  const { sim, start } = prepareScenario(preset('Nearby supernova'))
  const star = sim.blasts[0]!, blast = star.blast!, earth = sim.find('earth')!
  const fixed = (star.p.distanceTo(earth.p) - blast.radius - earth.radius) / blast.speed
  sim.advance(start + 36)
  const file = archive(sim, 6), history = unpack(JSON.parse(JSON.stringify(file))).history
  const arrivals = history.frames.filter(f => f.events.some(e => e.focus === 'earth' && e.text.includes('ejecta')))
  expect(arrivals).toHaveLength(1)
  const at = history.frames.indexOf(arrivals[0]!)
  sim.recording = null
  sim.restore(history.select(at - 1))
  expect(sim.snapshot().ut).toBe(arrivals[0]!.ut)
  const seconds = (arrivals[0]!.ut - start) * 86400
  const gap = sim.find(star.id)!.p.distanceTo(sim.find('earth')!.p) - blast.radius - earth.radius
  expect(Math.abs(gap / blast.speed - seconds)).toBeLessThan(0.002)
  expect(Math.abs(fixed - seconds)).toBeGreaterThan(3600)
  expect(sim.blasts[0]!.blast!.reached).not.toContain('earth')
  sim.restore(history.select(at))
  expect(sim.blasts[0]!.blast!.reached).toContain('earth')
  sim.advance(start + 38)
  expect(sim.blasts[0]!.blast!.reached!.filter(id => id === 'earth')).toHaveLength(1)
  const saved = file.layouts.at(-1)!.bodies.find(b => b.id === star.id)!.blast!
  saved.reached = ['earth', 'earth']
  expect(() => unpack(file)).toThrow()
})

test('a retrograde kick can hold either remnant in orbit, with the opposite momentum in the gas', () => {
  for (const mass of [12, 30]) for (const kick of [-150, 0, 150]) {
    const { sim, start } = prepareScenario(preset('Binary recoil'), [2027, mass, kick])
    const core = sim.blasts[0]!, sun = sim.find('sun')!, blast = core.blast!
    const initial = sim.recording!.frames.at(-2)!
    const k = 6 * (1 + initial.layout.bodies.findIndex(b => b.id === core.id))
    const before = new Vector3().fromArray(initial.state, k + 3).multiplyScalar(mass * SOLAR_GM)
    const after = new Vector3().fromArray(blast.launch!.v).multiplyScalar(blast.ejecta).addScaledVector(core.v, core.gm)
    expect(after.distanceTo(before) / before.length()).toBeLessThan(1e-14)
    sim.advance(start + 1.5)
    const escape2 = 2 * (sun.gm + core.gm) / sun.p.distanceTo(core.p)
    expect(core.v.distanceToSquared(sun.v) < escape2).toBe(kick < 0)
    const { history } = unpack(JSON.parse(JSON.stringify(archive(sim, 4))))
    const hit = history.frames.find(f => f.events.some(e => e.focus === 'earth' && e.text.includes('ejecta')))!
    sim.restore(hit)
    const earth = sim.find('earth')!, saved = sim.blasts[0]!.blast!
    const range = earth.p.distanceTo(shellCentre(saved, hit.ut)!) - earth.radius - saved.radius
    expect(Math.abs(range / saved.speed - (hit.ut - start) * 86400)).toBeLessThan(0.002)
    expect(recordedReading(hit, 'earth')!.flux).toBeCloseTo(sim.climate('earth')!.flux, 1)
  }
})

test('a close pair exchanges gas without changing its total mass, barycentre motion or orbital angular momentum', () => {
  const { sim } = prepareScenario(preset('Mass transfer'))
  const stars = sim.stars.map(m => ({ ...m, star: { track: trackFor(m)!, pace: 0 } }))
  const a = stars[0]!, b = stars[1]!, total = a.gm + b.gm
  const mean = (key: 'p' | 'v') => a[key].clone().lerp(b[key], b.gm / (a.gm + b.gm))
  const angular = () => a.p.clone().sub(b.p).cross(a.v.clone().sub(b.v)).multiplyScalar(a.gm * b.gm / total)
  const centre = mean('p'), v = mean('v'), h = angular(), start = a.p.distanceTo(b.p)
  const first = integrate(stars, 7200)
  expect(first.overflow).toEqual([1, 0])
  integrate(stars, 7200 - first.seconds)
  expect(a.gm).toBeGreaterThan(SOLAR_GM)
  expect(a.p.distanceTo(b.p)).toBeLessThan(start)
  const tight = a.p.distanceTo(b.p)
  integrate(stars, 36000)
  expect(a.gm).toBeGreaterThan(b.gm)
  expect(a.p.distanceTo(b.p)).toBeGreaterThan(tight)
  expect((a.gm + b.gm) / total).toBeCloseTo(1, 13)
  expect(mean('v').distanceTo(v)).toBeLessThan(1e-10)
  expect(mean('p').distanceTo(centre.addScaledVector(v, 43200))).toBeLessThan(1e-5)
  expect(angular().distanceTo(h) / h.length()).toBeLessThan(1e-12)
})

test('detached stars keep their mass and a recording restores a flowing binary on either side of onset', () => {
  const scenario = preset('Mass transfer')
  const { sim, start } = prepareScenario(scenario, [2027, 0.8, 112])
  const control = prepareScenario(scenario, [2027, 0.8, 100]).sim
  control.advance(start + 1)
  expect(control.find('sun')!.gm).toBe(SOLAR_GM)
  const orbit = sim.binary!.axis
  sim.advance(start + 0.1)
  sim.advance(start + 0.2)
  expect(sim.binary!.axis).toBeGreaterThan(orbit)
  const file = archive(sim, 3), { history } = unpack(JSON.parse(JSON.stringify(file)))
  const after = sim.find('sun')!.gm
  expect(history.frames.flatMap(f => f.events).filter(e => e.text.includes('Roche lobe'))).toHaveLength(1)
  sim.restore(history.select(history.setup))
  expect(sim.find('sun')!.gm).toBe(SOLAR_GM)
  const middle = sampleAt(history.frames, start + 0.15)!
  sim.restore(middle)
  expect(sim.find('sun')!.gm).toBeGreaterThan(SOLAR_GM)
  expect(sim.find('sun')!.gm).toBeLessThan(after)
  expect(recordedReading(middle, 'sun')!.body.gm).toBe(sim.find('sun')!.gm)
  sim.restore(history.select(history.last))
  expect(sim.find('sun')!.gm).toBe(after)
  file.frames.at(-1)!.exchanges![0] = -SOLAR_GM
  expect(() => unpack(file)).toThrow()
})

test('a closer shell delivers a stronger outward impulse, more heating and more atmospheric loss', () => {
  function response(au: number) {
    const { sim, start } = prepareScenario(preset('Nearby supernova'), [2027, 12, au])
    sim.advance(start + 36)
    const { history } = unpack(JSON.parse(JSON.stringify(archive(sim, 6))))
    const at = history.frames.findIndex(f => f.events.some(e => e.focus === 'earth' && e.text.includes('ejecta')))
    sim.restore(history.select(at - 1))
    const before = sim.find('earth')!, radial = before.p.clone().sub(sim.blasts[0]!.p).normalize()
    sim.restore(history.select(at))
    const after = sim.find('earth')!, push = after.v.clone().sub(before.v).dot(radial)
    return { push, rise: after.temperature! - before.temperature!, loss: 1 - after.environment!.gas / before.environment!.gas }
  }
  const near = response(30), far = response(60)
  expect(far.push).toBeGreaterThan(0)
  expect(far.rise).toBeGreaterThan(0)
  expect(far.loss).toBeGreaterThan(0)
  expect(near.push / far.push).toBeCloseTo(4, 0)
  expect(near.rise).toBeGreaterThan(far.rise)
  expect(near.loss).toBeGreaterThan(far.loss)
  expect(near.loss).toBeLessThan(1)
})

test('same-date variants retain their parameters and evolved solar masses after export', () => {
  const scenario = preset('The dying Sun')
  const { sim, start } = prepareScenario(scenario)
  sim.advance(start + 1, Infinity, 2)
  const expected = sim.find('sun')!.gm
  const changed = prepareScenario(scenario, [2027, 100, 5])
  const history = sim.recording!
  history.addRun(changed.sim.recording!)
  changed.sim.recording = history
  const loaded = unpack(JSON.parse(JSON.stringify(archive(changed.sim, 5)))).history
  expect(loaded.recipe?.values).toEqual([2027, 100, 5])
  loaded.comparison = 1
  expect(recordedReading(loaded.comparisonFrames!.at(-1)!, 'sun')!.mass).toBeCloseTo(expected / changed.sim.find('earth')!.gm, 3)
  loaded.switchTo(1)
  expect(loaded.comparison).toBe(2)
  expect(loaded.recipe?.values).toEqual(defaults(scenario))
  expect(() => loaded.addRun(prepareScenario(scenario, [2050, 100, 1]).sim.recording!)).toThrow()
})

test('the default close encounters generate rings, impact ejecta and accretion through gravity', () => {
  const ring = prepareScenario(preset('Earth with rings'))
  expect(ring.sim.rings).toHaveLength(0)
  ring.sim.advance(ring.start + 0.08)
  expect(ring.sim.ringAt('earth')!.gm).toBeGreaterThan(0)
  const impact = prepareScenario(preset('The giant impact'))
  impact.sim.advance(impact.start + 0.005)
  expect(impact.sim.recording!.frames.some((f) => f.events.some((e) => e.kind === 'impact' && e.text.includes('ejected')))).toBeTrue()
  const feeding = prepareScenario(preset('Feeding the void'))
  feeding.sim.advance(feeding.start + 0.2)
  expect(feeding.sim.accreting(feeding.view.focus)!.luminosity).toBeGreaterThan(0)
})

test('moving Jupiter carries the moons in one step and preserves their relative positions and velocities', () => {
  const scenario = preset('Planetary migration')
  const { sim } = prepareScenario(scenario)
  const history = sim.recording!
  expect(history.last).toBe(1)
  const jupiter = sim.find('jupiter')!
  expect(jupiter.p.length() / AU).toBeCloseTo(1.5)
  const relative = () => moonsOf('jupiter').map(({ id }) => {
    const m = sim.find(id)!, j = sim.find('jupiter')!
    expect(m.parent).toBe('jupiter')
    return [m.p.clone().sub(j.p), m.v.clone().sub(j.v)]
  })
  const after = relative().flat()
  sim.restore(history.select(0))
  relative().flat().forEach((v, i) => expect(v.distanceTo(after[i]!)).toBeLessThan(1e-5))
})
