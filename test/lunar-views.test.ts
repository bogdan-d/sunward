import { expect, test } from 'bun:test'
import { dateToUt } from '../src/sim/clock.ts'
import { EARTHRISE, SUNSETS, earthriseAt, sunsetsAt } from '../src/sim/lunar-views.ts'
import { World } from '../src/sim/world.ts'

const second = 1 / 86400

test('Apollo 8 crosses the limb westbound between the start and the first colour exposure', () => {
  const world = new World()
  function at(ut: number) {
    world.update(ut, true)
    return earthriseAt(world)
  }
  const before = at(EARTHRISE.start), mono = at(EARTHRISE.monochrome), colour = at(EARTHRISE.peak)
  expect(before.clearance).toBeLessThan(-before.earthRadius)
  expect(mono.clearance).toBeGreaterThan(0)
  expect(mono.clearance).toBeLessThan(mono.earthRadius)
  expect(colour.clearance).toBeGreaterThan(colour.earthRadius)
  // Independent NASA SVS display readings at the other two exposures.
  expect(mono.longitude).toBeCloseTo(116.76, 2)
  expect(Math.abs(mono.latitude + 11.41)).toBeLessThan(.01)
  const last = at(EARTHRISE.end)
  expect(last.longitude).toBeCloseTo(112.54, 2)
  expect(Math.abs(last.latitude + 11.04)).toBeLessThan(.01)
  // JPL Horizons, Earth from 113.8° E, 11.15° S, 110 km up at 16:39:39.7 UT.
  expect(colour.azimuth).toBeCloseTo(269.636, 2)
  expect(colour.elevation * 180 / Math.PI).toBeCloseTo(-16.469, 2)
  expect(colour.illuminated).toBeCloseTo(.69649, 3)
  expect(colour.earthRadius * 360 / Math.PI).toBeCloseTo(6949.683 / 3600, 3)
  expect(colour.clearance * 180 / Math.PI).toBeCloseTo(3.40, 2)
})

test('the Sun crosses above Earth from left to right at the lunar prime meridian', () => {
  // Horizons apparent angular diameters in arcseconds and elongation in degrees.
  const sky = (hour: number) => sunsetsAt(dateToUt(Date.UTC(2028, 11, 31, hour, 52)))
  const early = sky(14), high = sky(16), late = sky(18)
  expect(early.right).toBeLessThan(0)
  expect(early.separation).toBeCloseTo(1.1217, 4)
  expect(high.earthRadius * 7200).toBeCloseTo(7000.691, 2)
  expect(high.sunRadius * 7200).toBeCloseTo(1946.062, 2)
  expect(high.up).toBeCloseTo(.3142, 4)
  expect(high.separation).toBeCloseTo(.3146, 4)
  expect(late.right).toBeGreaterThan(0)
  expect(late.separation).toBeCloseTo(1.0795, 4)
})

test('local totality spans the whole-Moon event, with a later closest approach', () => {
  const { firstContact, totalityStart, peak, closest, sunlightReturn, lastContact } = SUNSETS
  expect(sunsetsAt(firstContact - second).obscuration).toBe(0)
  expect(sunsetsAt(firstContact + second).obscuration).toBeGreaterThan(0)
  expect(sunsetsAt(totalityStart - second).total).toBe(false)
  expect(sunsetsAt(totalityStart).total).toBe(true)
  expect(sunsetsAt(peak).obscuration).toBe(1)
  expect(peak).toBe(dateToUt(Date.UTC(2028, 11, 31, 16, 51, 58)))
  expect(closest).toBeGreaterThan(peak)
  for (const sign of [-1, 1]) expect(sunsetsAt(closest + sign * 60 * second).separation).toBeGreaterThan(sunsetsAt(closest).separation)
  expect(sunsetsAt(sunlightReturn - second).total).toBe(true)
  expect(sunsetsAt(sunlightReturn).total).toBe(false)
  expect(sunsetsAt(lastContact - second).obscuration).toBeGreaterThan(0)
  expect(sunsetsAt(lastContact + second).obscuration).toBe(0)
})
