import { expect, test } from 'bun:test'
import { dateToUt } from '../src/sim/clock.ts'
import { LUXOR, solarEclipseAt } from '../src/sim/solar-eclipse.ts'

const second = 1 / 86400

test('Luxor jumps straddle the four contacts and the Moon changes sides across totality', () => {
  const { firstContact, totalityStart, peak, sunlightReturn, lastContact } = LUXOR
  expect(solarEclipseAt(firstContact - second).obscuration).toBe(0)
  expect(solarEclipseAt(firstContact + second).obscuration).toBeGreaterThan(0)
  expect(solarEclipseAt(totalityStart - second).obscuration).toBeLessThan(1)
  expect(solarEclipseAt(totalityStart).total).toBe(true)
  expect(solarEclipseAt(totalityStart).right).toBeGreaterThan(0)
  const maximum = solarEclipseAt(peak)
  expect(maximum.obscuration).toBe(1)
  expect(Math.hypot(maximum.right, maximum.up)).toBeLessThan(0.01)
  expect(maximum.altitude).toBeCloseTo(81.8, 1)
  expect(solarEclipseAt(sunlightReturn - second).total).toBe(true)
  expect(solarEclipseAt(sunlightReturn).total).toBe(false)
  expect(solarEclipseAt(sunlightReturn).right).toBeLessThan(0)
  expect(solarEclipseAt(lastContact - second).obscuration).toBeGreaterThan(0)
  expect(solarEclipseAt(lastContact + second).obscuration).toBe(0)
})

// Eclipse predictions by Fred Espenak, NASA's GSFC, at the central line and outside the shadow.
// https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2027Aug02Tpath.html
test('the 10:06 UT central line in Egypt has 6m22.7s of totality while Cairo sees a partial eclipse', () => {
  const ut = dateToUt(Date.UTC(2027, 7, 2, 10, 6))
  const centre = { latitude: 25 + 38.3 / 60, longitude: 32 + 58.8 / 60, height: 0 }
  const sky = solarEclipseAt(ut, centre)
  expect(Math.hypot(sky.right, sky.up)).toBeLessThan(0.001)
  expect(sky.moonRatio).toBeCloseTo(1.079, 3)
  expect(Math.round(sky.altitude)).toBe(82)
  expect(Math.round(sky.azimuth)).toBe(199)
  for (const sign of [-1, 1]) {
    expect(solarEclipseAt(ut + sign * 191 * second, centre).total).toBe(true)
    expect(solarEclipseAt(ut + sign * 192 * second, centre).total).toBe(false)
  }
  const cairo = solarEclipseAt(ut, { latitude: 30.04, longitude: 31.24, height: 0 })
  expect(cairo.obscuration).toBeGreaterThan(0.8)
  expect(cairo.obscuration).toBeLessThan(0.95)
})

// https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2024Apr08Tpath.html
// https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2026Aug12Tpath.html
test('the general ephemeris sees totality high in Texas and low in Spain', () => {
  const texas = solarEclipseAt(dateToUt(Date.UTC(2024, 3, 8, 18, 42)), { latitude: 32 + 17 / 60, longitude: -96.7, height: 0 })
  const spain = solarEclipseAt(dateToUt(Date.UTC(2026, 7, 12, 18, 30)), { latitude: 41 + 49 / 60, longitude: -3 - 11.1 / 60, height: 0 })
  expect(texas.total).toBe(true)
  expect(Math.round(texas.altitude)).toBe(65)
  expect(spain.total).toBe(true)
  expect(Math.round(spain.altitude)).toBe(8)
})
