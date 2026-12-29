import { expect, test } from 'bun:test'
import { MOMENTS, momentPeak, type Moment } from '../src/data/moments.ts'
import { dateToUt } from '../src/sim/clock.ts'
import { telescopeAt, telescopeReading } from '../src/sim/telescope-sky.ts'
import { World } from '../src/sim/world.ts'

const arcsec = 180 * 3600 / Math.PI
const at = (moment: Moment, ut: number) => {
  const world = new World()
  world.update(ut, true)
  return telescopeAt(world, moment)!
}

test('Voyager sees an unresolved Earth on the exposure date, with the Sun outside the frame', () => {
  // https://science.nasa.gov/mission/voyager/voyager-1s-pale-blue-dot/
  const m = MOMENTS.find(m => m.from === 'voyager1')!
  const peak = momentPeak(m), sky = at(m, peak)
  expect(peak).toBe(dateToUt(Date.UTC(1990, 1, 14, 4, 48)))
  expect(sky.km / 1e9).toBeCloseTo(6.05, 2)
  expect(2 * sky.radius * arcsec).toBeCloseTo(0.43, 2)
  expect(sky.other.separation * arcsec / 3600).toBeGreaterThan(m.fov!)
})

test('Venus enters at the upper left and crosses the northern half of the Sun at true relative size', () => {
  const m = MOMENTS.find(m => m.from && m.focus === 'sun')!
  const peak = momentPeak(m), start = at(m, dateToUt(Date.parse(m.when)))
  expect(start.other.x).toBeLessThan(0)
  expect(start.other.y).toBeGreaterThan(0)
  expect(Math.abs(start.other.separation - start.radius)).toBeLessThan(start.other.radius)
  const { radius, other } = at(m, peak)
  // https://eclipse.gsfc.nasa.gov/OH/transit12.html gives 554″ at 01:29:36 UT and a diameter of 58″.
  expect(Math.abs(peak - dateToUt(Date.UTC(2012, 5, 6, 1, 29, 36))) * 1440).toBeLessThan(7)
  expect(Math.abs(other.separation * arcsec - 554)).toBeLessThan(3)
  expect(2 * other.radius * arcsec).toBeCloseTo(58, 0)
  expect(other.radius / radius).toBeCloseTo(1 / 32.6, 3)
  expect(other.nearer).toBe(true)
  expect(other.y).toBeGreaterThan(0)
  for (const sign of [-1, 1]) expect(at(m, peak + sign / 1440).other.separation).toBeGreaterThan(other.separation)
  const after = at(m, peak + 4 / 24)
  expect(after.other.x).toBeGreaterThan(0)
  expect(after.other.separation).toBeGreaterThan(after.radius + after.other.radius)
})

test('the giant planets pass about six arcminutes apart and the moons return when the clock reverses', () => {
  const m = MOMENTS.find(m => m.from && m.focus === 'jupiter')!
  const world = new World(), peak = momentPeak(m)
  world.update(peak, true)
  const sky = telescopeAt(world, m)!, { other } = sky
  // JPL WebGeocalc, pp. 34–35. https://naif.jpl.nasa.gov/naif/wgc_easy_usage_example.pdf#page=34
  expect(Math.abs(peak - dateToUt(Date.UTC(2020, 11, 21, 18, 11, 14))) * 1440).toBeLessThan(7)
  expect(Math.abs(other.separation * arcsec / 3600 - 0.10174086)).toBeLessThan(0.004)
  for (const sign of [-1, 1]) expect(at(m, peak + sign / 1440).other.separation).toBeGreaterThan(other.separation)
  expect(other.y).toBeGreaterThan(0)
  expect(other.radius / sky.radius).toBeCloseTo(0.46, 2)
  expect(sky.project('callisto').x).toBeLessThan(-sky.radius)
  expect(sky.project('europa').x).toBeGreaterThan(sky.radius)
  const reading = telescopeReading(world, m), io = sky.project('io')
  world.update(peak + 1, true)
  expect(telescopeAt(world, m)!.project('io').x).toBeGreaterThan(sky.radius)
  expect(telescopeReading(world, m)).not.toBe(reading)
  world.update(peak, true)
  expect(telescopeAt(world, m)!.project('io')).toEqual(io)
  expect(telescopeReading(world, m)).toBe(reading)
})
