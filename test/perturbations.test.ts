import { expect, test } from 'bun:test'
import { body, FRAGMENTS, moonsOf } from '../src/data/bodies.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import type { Mass } from '../src/sim/debris.ts'
import { brokenPlanet, saturnNextDoor, secondMoon, stolenMoon, twoEarths } from '../src/sim/perturbations.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { epoch, YEAR } from '../src/sim/scenarios.ts'
import { blocked, projectShadow } from '../src/sim/shadow.ts'
import { SECONDS_PER_DAY, World } from '../src/sim/world.ts'

function launch(prepare: typeof stolenMoon, values: number[] = [], year = YEAR.initial) {
  const world = new World()
  world.update(epoch(year), true)
  const { changes, focus } = prepare(world, ...values)
  const sim = new Sandbox(world)
  sim.record()
  for (const change of changes) sim.change(change)
  return { world, sim, focus, start: world.ut }
}

const bound = (a: Mass, b: Mass) => a.v.distanceToSquared(b.v) < 2 * (a.gm + b.gm) / a.p.distanceTo(b.p)

test('a prograde pass can take the Moon from Earth at every starting epoch', () => {
  for (const year of YEAR.options) {
    const { sim, start } = launch(stolenMoon, [], year)
    const earth = sim.find('earth')!, moon = sim.find('moon')!, visitor = sim.find('strayplanet')!
    expect(moon.parent).toBe('earth')
    expect(bound(moon, visitor)).toBeFalse()
    sim.advance(start + 5)
    expect(moon.parent).toBe(visitor.id)
    sim.advance(start + 15)
    expect(earth.p.distanceTo(visitor.p)).toBeGreaterThan(3000000)
    expect(bound(moon, visitor)).toBeTrue()
    expect(bound(moon, earth)).toBeFalse()
    expect(sim.find('moon')!.parent).toBe(visitor.id)
  }
})

test('a faster pass or wider offset ejects the Moon, a distant pass leaves it with Earth', () => {
  for (const [speed, offset, retained] of [[6, 0.6, false], [3.5, 1.5, false], [3.5, 4, true]] as const) {
    const { sim, start } = launch(stolenMoon, [speed, offset])
    sim.advance(start + 15)
    const moon = sim.find('moon')!
    expect(bound(moon, sim.find('strayplanet')!)).toBeFalse()
    expect(bound(moon, sim.find('earth')!)).toBe(retained)
    expect(moon.parent).toBe(retained ? 'earth' : undefined)
  }
})

test('the Earths share the original heliocentric state and reach opposite apsides together', () => {
  for (const eccentricity of [0, 0.5]) {
    const separation = 60000
    const { world, sim, start } = launch(twoEarths, [separation, eccentricity])
    const earth = sim.find('earth')!, twin = sim.find('guest11')!
    expect(twin.gm).toBe(earth.gm)
    expect(twin.radius).toBe(earth.radius)
    expect(earth.p.clone().lerp(twin.p, 0.5).distanceTo(world.get('earth').position)).toBeLessThan(1e-6)
    expect(earth.v.clone().lerp(twin.v, 0.5).distanceTo(world.velocity('earth'))).toBeLessThan(1e-12)
    const axis = twin.p.clone().sub(earth.p)
    expect(axis.length()).toBeCloseTo(separation, 5)
    const a = separation / (1 + eccentricity)
    sim.advance(start + Math.PI * Math.sqrt(a ** 3 / (earth.gm + twin.gm)) / SECONDS_PER_DAY)
    const opposite = axis.setLength(-a * (1 - eccentricity))
    expect(twin.p.clone().sub(earth.p).distanceTo(opposite)).toBeLessThan(100)
  }
})

test('the new moon casts successive shadows and changes the original Moon’s orbit', () => {
  const { world, sim, start } = launch(secondMoon)
  const control = new Sandbox(world)
  const earth = sim.find('earth')!, moon = sim.find('moon')!, other = sim.find('guest11')!
  const separation = (run: Sandbox) => run.find('moon')!.p.clone().sub(run.find('earth')!.p)
  expect(moon.v.equals(control.find('moon')!.v)).toBeTrue()
  expect(separation(sim).equals(separation(control))).toBeTrue()
  for (const [day, eclipse] of [[0, false], [0.15, true], [2.5, false], [4.95, true], [9.74, true]] as const) {
    sim.advance(start + day)
    const shadow = projectShadow(earth, sim.find('sun')!, other)
    const fraction = shadow ? blocked(shadow) : 0
    if (eclipse) expect(fraction).toBeGreaterThan(0.1)
    else expect(fraction).toBe(0)
  }
  control.advance(start + 9.74)
  expect(other.parent).toBe('earth')
  expect(separation(sim).distanceTo(separation(control))).toBeGreaterThan(10000)
})

test('Saturn brings its moons intact and can capture Earth or pass by', () => {
  for (const percent of [100, 150]) {
    const { world, sim, start } = launch(saturnNextDoor, [800000, percent])
    const saturn = sim.find('saturn')!, earth = sim.find('earth')!
    expect(saturn.p.distanceTo(earth.p)).toBeCloseTo(800000, 5)
    for (const { id } of moonsOf('saturn')) {
      const moon = sim.find(id)!
      const offset = world.get(id).position.clone().sub(world.get('saturn').position)
      const motion = world.velocity(id).sub(world.velocity('saturn'))
      expect(moon.p.clone().sub(saturn.p).distanceTo(offset)).toBeLessThan(1e-5)
      expect(moon.v.clone().sub(saturn.v).distanceTo(motion)).toBeLessThan(1e-10)
    }
    sim.advance(start + 7)
    if (percent === 100) {
      expect(earth.parent).toBe('saturn')
      expect(Math.abs(saturn.p.distanceTo(earth.p) - 800000)).toBeLessThan(20000)
    } else {
      expect(bound(earth, saturn)).toBeFalse()
      expect(saturn.p.distanceTo(earth.p)).toBeGreaterThan(3000000)
    }
  }
})

test('the requested rocky passage clears a normal Jupiter but leaves a ring and three fragments around a heavier giant', () => {
  const { sim: control, focus: host, start } = launch(brokenPlanet, [82000, 1])
  const giant = control.find(host)!, planet = control.find('strayplanet')!
  const a = (giant.p.distanceTo(planet.p) + 82000) / 2
  control.advance(start + Math.PI * Math.sqrt(a ** 3 / (giant.gm + planet.gm)) / SECONDS_PER_DAY)
  expect(Math.abs(giant.p.distanceTo(planet.p) - 82000)).toBeLessThan(100)
  expect(control.streams).toHaveLength(0)
  const { sim, focus } = launch(brokenPlanet)
  const before = sim.find(focus)!.gm
  sim.advance(start + 1 / 24)
  expect(sim.find('strayplanet')!.remnant).toBeUndefined()
  sim.advance(start + 6 / 24)
  expect(sim.has('strayplanet')).toBeFalse()
  const pieces = FRAGMENTS.flatMap(({ id }) => sim.find(id) ?? [])
  expect(pieces).toHaveLength(3)
  for (const piece of pieces) {
    expect(piece.remnant).toBe('fragment')
    expect(piece.parent).toBe(focus)
  }
  expect(sim.streams.filter(s => s.host === focus)).toHaveLength(2)
  const ring = sim.ringAt(focus)!.ring
  expect(ring.gm).toBeGreaterThan(0)
  // The host carries the ring's gravity, including material already fallen back.
  const deposited = sim.find(focus)!.gm - before
  expect(pieces.reduce((sum, p) => sum + p.gm, deposited)).toBeCloseTo(body('mars').gm!, 5)
  const { history } = unpack(JSON.parse(JSON.stringify(archive(sim, 2))))
  sim.restore(history.select(history.last))
  expect(sim.find(focus)!.name).toBe('Super-Jupiter')
  expect(sim.find('guest12')!.name).toBe('Rocky world fragment 1')
  expect(sim.ringAt(focus)!.ring).toEqual(ring)
})

test('a wider passage strips a layer or spares the rocky world entirely', () => {
  for (const periapsis of [90000, 120000]) {
    const { sim, start } = launch(brokenPlanet, [periapsis])
    sim.advance(start + 3 / 24)
    const rock = sim.find('strayplanet')!
    expect(rock.remnant).toBe(periapsis === 90000 ? 'core' : undefined)
    expect(rock.gm / body('mars').gm!).toBeCloseTo(periapsis === 90000 ? 0.82 : 1, 5)
  }
})
