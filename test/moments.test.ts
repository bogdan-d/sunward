import { expect, test } from 'bun:test'
import { AstroTime } from 'astronomy-engine'
import { MOMENTS } from '../src/data/moments.ts'
import { Clock, dateToUt, utToDate } from '../src/sim/clock.ts'
import { paradeAt } from '../src/sim/parade.ts'
import { sector } from '../src/sim/alignment.ts'
import { shadowAxis } from '../src/sim/solar-eclipse.ts'
import { coordinates } from '../src/sim/surface-nav.ts'
import { closestApproach, TRACKS, World } from '../src/sim/world.ts'

test('the date display round-trips exact UTC openings, photos and eclipse waypoints', () => {
  for (const m of MOMENTS) {
    const times = [m.when, m.peak, ...(m.track ?? []).map(([, t]) => m.when.slice(0, 11) + t + ':00Z')]
    for (const time of times) if (time) {
      const ms = Date.parse(time)
      expect(+utToDate(dateToUt(ms))).toBe(ms)
    }
  }
})

// Independent JPL Horizons DE441, heliocentric J2000 ecliptic vectors (targets 1, 2, 399, 4–8).
// The mixed-calendar table dates JD 2133160.64446759 to 11 April 1128 Julian.
test('the clock reaches each gathering and the bounding longitudes agree with Horizons', () => {
  const clock = new Clock(), world = new World()
  const gatherings = MOMENTS.filter(m => m.gathering)
  for (const [year, jd, first, last, width] of [
    [1128, 2133160.64446759, 'uranus', 'earth', 40.215859],
    [1666, 2329816.06407407, 'venus', 'earth', 84.641149],
    [1817, 2384865.44535880, 'jupiter', 'saturn', 83.200662],
    [2161, 2510487.95168981, 'saturn', 'neptune', 68.960440],
  ] as const) {
    const event = gatherings.find(m => m.when.startsWith(String(year)))!
    clock.set(dateToUt(Date.parse(event.peak!)))
    expect(clock.ut + 2451545).toBeCloseTo(jd, 6)
    world.update(clock.ut, true)
    const arc = sector(world)!
    expect([arc.first, arc.last]).toEqual([first, last])
    expect(arc.width * 180 / Math.PI).toBeCloseTo(width, 2)
  }
})

test('spacecraft jumps land on the minimum of each local JPL track', () => {
  for (const m of MOMENTS.filter(m => m.flyby)) {
    const track = TRACKS[m.focus]!.flybys.find(f => f.planet === m.flyby)!
    const { tt } = closestApproach(m.focus, track.nodes)
    const closest = AstroTime.FromTerrestrialTime(tt)
    expect(Math.abs(Date.parse(m.peak!) - closest.date.getTime())).toBeLessThan(1000)
    expect(Date.parse(m.when)).toBeLessThan(Date.parse(m.peak!))
    const world = new World()
    world.update(dateToUt(Date.parse(m.when)), true)
    expect(world.get(m.focus).passing?.planet).toBe(m.flyby)
  }
})

test('the Teide parade spans the evening sky, with the Sun down and Saturn about to set', () => {
  const m = MOMENTS.find(m => m.scene === 'parade')!
  const ut = dateToUt(Date.parse(m.peak!)), { planets, sun } = paradeAt(ut)
  expect(planets.filter(p => p.altitude > 0)).toHaveLength(7)
  expect(sun.altitude).toBeCloseTo(-5.1, 1)
  expect(planets.find(p => p.name === 'Mars')!.azimuth).toBeLessThan(90)
  expect(planets.find(p => p.name === 'Saturn')!.azimuth).toBeGreaterThan(250)
  expect(paradeAt(ut + 30 / 1440).planets.find(p => p.name === 'Saturn')!.altitude).toBeLessThan(0)
})

test('orbital stops track the near-side shadow along each GSFC path, even low over Spain', () => {
  const world = new World()
  // Centre-line coordinates from the GSFC time tables linked in docs/exploration.md.
  const paths = [
    [[25.48, -103.95], [32.28, -96.7], [45.37, -71.33]],
    [[74.84, -27.9], [65.17, -25.21], [41.82, -3.18]],
    [[35.72, -5.01], [25.64, 32.98], [17.0, 43.99]],
  ] as const
  for (const [i, m] of MOMENTS.filter(m => m.track).entries()) {
    for (const [j, [, time]] of m.track!.entries()) {
      world.update(dateToUt(Date.parse(m.when.slice(0, 11) + time + ':00Z')), true)
      const earth = world.get('earth'), axis = shadowAxis(world)!
      expect(axis.dot(earth.position)).toBeLessThan(0)
      const [lat, lon] = paths[i]![j]!
      const offset = axis.angleTo(coordinates(lat, lon).applyQuaternion(earth.spin)) * earth.body.radius
      expect(offset).toBeLessThan(i === 1 && j === 2 ? 190 : 90)
    }
  }
})
