import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { body } from '../src/data/bodies.ts'
import { AXES, banded, bandsAt, Climb, COLLECTOR_KELVIN, coverage, FULL, kardashev, power, RADIUS, TODAY, TYPE_ONE, TYPE_TWO, whenCovered, WINDOW } from '../src/sim/climb.ts'
import { CELL } from '../src/sim/collectors.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { sourcesAt } from '../src/sim/light.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

const at = (ut: number, climb = new Climb()) => {
  const world = new World()
  world.climb = climb
  world.update(ut, true)
  return world
}

test('sixty years lead from today through Type I to the whole Sun, without a step on the way', () => {
  expect([TODAY, TYPE_ONE, TYPE_TWO].map(kardashev).map((k) => +k.toFixed(3))).toEqual([.73, 1, 2])
  expect(power(TYPE_TWO)).toBeCloseTo(FULL * 3.828e26, -24)
  for (const t of [TODAY, TYPE_ONE, TYPE_TWO]) expect(power(t + 1e-3) / power(t - 1e-3)).toBeCloseTo(1, 4)
  expect(coverage(whenCovered(.5))).toBeCloseTo(.5, 6)
  // Half of all the work falls into about the last year.
  expect(TYPE_TWO - whenCovered(.5)).toBeGreaterThan(300)
  expect(TYPE_TWO - whenCovered(.5)).toBeLessThan(500)
})

test('rings are laid one after another, each growing along its circle', () => {
  const arcs = (year: number) => bandsAt(TODAY + (year - 2027) * 365.25).map((b) => b.arc)
  expect(arcs(2047).every((a) => a === 0)).toBeTrue()
  expect(arcs(2050)[0]).toBeWithin(.2, .5)
  expect(arcs(2050)[1]).toBe(0)
  expect(arcs(2062).map((a) => a === 1 ? 'done' : a ? 'begun' : 'none')).toEqual(['done', 'done', 'done', 'done', 'begun', 'begun', 'none', 'none', 'none'])
  // The end of an unfinished ring is where its angle runs out.
  const [across, along] = AXES[0]!, on = (turn: number) => across.clone().multiplyScalar(Math.cos(turn)).addScaledVector(along, Math.sin(turn))
  const ut = TODAY + 23 * 365.25, end = arcs(2050)[0]! * 2 * Math.PI
  expect([banded(ut, on(end - .02)), banded(ut, on(end + .02)), banded(ut, on(end + .02), .05), banded(ut, on(end - .02), -.05)]).toEqual([true, false, true, false])
})

test('the widths of the bands add up to the share of the sky that is captured', () => {
  const p = new Vector3(), n = 20_000
  for (const share of [.12, .3, .5, .8]) {
    const ut = whenCovered(share)
    let hit = 0
    // A different spread of places from the one the widths were worked out with.
    for (let i = 0; i < n; i++) {
      const y = 2 * ((i * .7548776662) % 1) - 1, a = 2 * Math.PI * ((i * .5698402910) % 1), r = Math.sqrt(1 - y * y)
      if (banded(ut, p.set(r * Math.cos(a), y, r * Math.sin(a)))) hit++
    }
    // The thin threads of the youngest bands add a little.
    expect(hit / n).toBeGreaterThan(share / FULL - .01)
    expect(hit / n).toBeLessThan(share / FULL + .06)
  }
})

test('the finished swarm darkens every planet but Earth, whose daylight can be taken away too', () => {
  const world = at(TYPE_TWO), light = (id: 'earth' | 'moon' | 'mars' | 'jupiter' | 'mercury') => sourcesAt(world, world.get(id).position)[0]!.intensity
  expect(light('earth')).toBe(1)
  expect(light('moon')).toBe(1)
  expect(light('mercury')).toBeCloseTo(1 - FULL, 6)
  expect(light('jupiter')).toBeCloseTo(1 - FULL, 6)
  // On this very day Mars stands within 3° of the line from the Sun through Earth, in the same shaft of light.
  expect(light('mars')).toBe(1)
  // The gap is only as wide as it claims to be, and closer to the Sun than the swarm nothing changes.
  const beside = world.get('earth').position.clone().applyAxisAngle(new Vector3(0, 1, 0), WINDOW * 1.05)
  expect(sourcesAt(world, beside)[0]!.intensity).toBeCloseTo(1 - FULL, 6)
  expect(sourcesAt(world, beside.setLength(RADIUS * .9))[0]!.intensity).toBe(1)
  world.climb = new Climb(false)
  expect(light('earth')).toBeCloseTo(1 - FULL, 6)
})

test('Earth freezes only when both daylight and the waste heat pass it by', () => {
  const celsius = (window: boolean, steered: boolean, years: number) => new Climb(window, steered).earth(TYPE_TWO + years * 365.25) - 273.15
  expect(celsius(true, true, 50)).toBeCloseTo(15, 0)
  expect(celsius(false, true, 3)).toBeLessThan(-40)
  // All the captured power leaves the swarm as infrared, so a dark Earth stays warm and a lit one gets twice the heat.
  expect(celsius(false, false, 50)).toBeGreaterThan(25)
  expect(celsius(true, false, 50)).toBeGreaterThan(70)
  // Radiating the Sun's output from a sphere of this size takes about this temperature.
  expect(COLLECTOR_KELVIN).toBeCloseTo(278.6 * Math.SQRT2 / Math.sqrt(.25), -1)
})

function aboard(ut = TYPE_TWO) {
  const world = at(ut), ship = new Ship(world, 'earth'), sun = world.get('sun')
  const out = new Vector3(1, 0, 0), ahead = new Vector3(0, 0, -1)
  ship.arrive(sun, out.multiplyScalar(RADIUS - 400), ahead.multiplyScalar(Math.sqrt(body('sun').gm! / RADIUS)))
  ship.arcade.enabled = true
  return { world, ship }
}

/** Where the ship is over the honeycomb, in cells. */
const over = (ship: Ship) => {
  const { anchor, phase, east, north } = ship.collectors, d = ship.position.clone().sub(anchor!.position)
  return [d.dot(east) / CELL + phase.x, d.dot(north) / CELL + phase.y] as const
}

test('a ship that stops among the collectors stays beside the same one as they circle the Sun', () => {
  const { ship } = aboard()
  ship.step(1 / 72)
  ship.arcade.hold()
  ship.step(1 / 72)
  const [x, y] = over(ship), height = ship.collectors.height(ship), start = ship.position.clone()
  ship.rate = 100
  for (let i = 0; i < 720; i++) ship.step(1 / 72)
  expect(ship.position.distanceTo(start)).toBeGreaterThan(50_000)
  expect(Math.hypot(over(ship)[0] - x, over(ship)[1] - y)).toBeLessThan(.01)
  expect(Math.abs(ship.collectors.height(ship) - height)).toBeLessThan(1)
})

test('a pilot can fly through the mirrors in seconds, and is not held up where there are none', () => {
  const { ship } = aboard()
  ship.step(1 / 72)
  ship.attitude.setFromUnitVectors(new Vector3(0, 0, -1), new Vector3(1, 0, 0))
  ship.thrust.set(0, 0, -1)
  for (let i = 0; i < 72 * 6; i++) ship.step(1 / 72)
  expect(ship.collectors.height(ship)).toBeGreaterThan(500)
  // Over the pole of the first ring there is nothing yet in 2050, nor in the gap for Earth once all is finished.
  const above = aboard(TODAY + 23 * 365.25), clear = (s: Ship, d: Vector3) => {
    s.position.copy(d.normalize().multiplyScalar(RADIUS - 400))
    s.step(1 / 72)
    return [s.collectors.anchor, s.collectors.gap(s)]
  }
  expect(clear(above.ship, new Vector3(0, 1, 0))).toEqual([undefined, Infinity])
  const gap = aboard()
  expect(clear(gap.ship, gap.world.get('earth').position.clone())).toEqual([undefined, Infinity])
})

test('the heat of the swarm replaces the light it takes, except where it is steered away', () => {
  const world = at(TYPE_TWO + 3650, new Climb(false, true)), share = (id: 'earth' | 'jupiter') => world.climb!.irradiance(world, world.get(id).position)
  expect(share('jupiter')).toBeCloseTo(1, 6)
  expect(share('earth')).toBeCloseTo(1 - FULL, 6)
  world.climb = new Climb(true, false)
  expect(share('earth')).toBeCloseTo(1 + FULL, 6)
})

test('lab encounters leave the timeline and resetting the flight returns to it', () => {
  const { world, ship } = aboard(), { climb } = world
  ship.lab.run('Planet formation')
  expect(world.climb).toBeNull()
  ship.lab.run('Reset flight')
  expect(world.climb).toBe(climb)
})

test('flying far along the swarm never makes the honeycomb jump', () => {
  const { ship } = aboard()
  ship.step(1 / 72)
  ship.thrust.set(1, 0, 0)
  let last = over(ship), anchor = ship.collectors.anchor!.position.clone(), moved = 0
  ship.arcade.speed = 4
  ship.boost = true
  for (let i = 0; i < 72 * 90; i++) {
    ship.step(1 / 72)
    const now = over(ship), step = Math.hypot(...now.map((v, k) => {
      const d = Math.abs(v - last[k]!), wrap = k ? 4096 * Math.sqrt(3) / 2 : 4096
      return Math.min(d, Math.abs(d - wrap))
    }))
    moved = Math.max(moved, step)
    last = now
    if (step > 1) break
  }
  expect(ship.position.distanceTo(anchor)).toBeGreaterThan(60_000)
  expect(moved).toBeLessThan(1)
})

test('a flight among the collectors comes back with the swarm and the choices about Earth', () => {
  const { world, ship } = aboard()
  world.climb = new Climb(false, true)
  ship.step(1 / 72)
  const raw = JSON.parse(JSON.stringify(saveFlight(ship)))
  const other = new World(), copy = resumeFlight(other, readFlight(raw))
  expect([other.climb?.window, other.climb?.steered]).toEqual([false, true])
  copy.paused = false
  copy.step(1 / 72)
  expect(copy.collectors.anchor).toBeDefined()
  // Flights saved before there was a swarm open without one.
  delete raw.climb
  resumeFlight(other, readFlight(raw))
  expect(other.climb).toBeNull()
})
