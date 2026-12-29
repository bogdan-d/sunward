import { expect, test } from 'bun:test'
import { dateToUt } from '../src/sim/clock.ts'
import { PHOBOS_LIMB, PHOBOS_TRANSIT, phobosAt } from '../src/sim/phobos-transit.ts'
import { LUXOR, SPAIN, TEXAS, solarEclipseAt } from '../src/sim/solar-eclipse.ts'

const second = 1 / 86400

for (const [site, altitude] of [[LUXOR, 81.8], [TEXAS, 64.6], [SPAIN, 8.1]] as const) {
  test(`${site.name} jumps straddle all four local contacts and peak at closest approach`, () => {
    const { firstContact, totalityStart, peak, sunlightReturn, lastContact } = site
    const at = (ut: number) => solarEclipseAt(ut, site)
    const distance = (ut: number) => { const { right, up } = at(ut); return Math.hypot(right, up) }
    expect(at(firstContact - second).obscuration).toBe(0)
    expect(at(firstContact + second).obscuration).toBeGreaterThan(0)
    expect(at(totalityStart - second).obscuration).toBeLessThan(1)
    expect(at(totalityStart).total).toBe(true)
    expect(at(totalityStart).right).toBeGreaterThan(0)
    expect(at(peak).obscuration).toBe(1)
    expect(distance(peak)).toBeLessThan(Math.min(distance(peak - second), distance(peak + second)))
    expect(at(peak).altitude).toBeCloseTo(altitude, 1)
    expect(at(sunlightReturn - second).total).toBe(true)
    expect(at(sunlightReturn).total).toBe(false)
    expect(at(sunlightReturn).right).toBeLessThan(0)
    expect(at(lastContact - second).obscuration).toBeGreaterThan(0)
    expect(at(lastContact + second).obscuration).toBe(0)
    expect(at(lastContact).altitude < 0).toBe(site === SPAIN)
  })
}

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
test('the 2024 and 2026 shadow axes cross the NASA centre lines high in Texas and low in Spain', () => {
  const texas = solarEclipseAt(dateToUt(Date.UTC(2024, 3, 8, 18, 42)), { latitude: 32 + 17 / 60, longitude: -96.7, height: 0 })
  const spain = solarEclipseAt(dateToUt(Date.UTC(2026, 7, 12, 18, 30)), { latitude: 41 + 49 / 60, longitude: -3 - 11.1 / 60, height: 0 })
  expect(Math.hypot(texas.right, texas.up)).toBeLessThan(0.001)
  expect(texas.moonRatio).toBeCloseTo(1.056, 3)
  expect(Math.round(texas.altitude)).toBe(65)
  expect(Math.round(texas.azimuth)).toBe(188)
  expect(Math.hypot(spain.right, spain.up)).toBeLessThan(0.001)
  expect(spain.moonRatio).toBeCloseTo(1.033, 3)
  expect(Math.round(spain.altitude)).toBe(8)
  expect(Math.round(spain.azimuth)).toBe(283)
})

test('the irregular Phobos limb crosses the Sun on the Mastcam-Z clock without reaching totality', () => {
  const { start, peak, end } = PHOBOS_TRANSIT
  const limb = (ut: number) => {
    const { right, up } = phobosAt(ut)
    return PHOBOS_LIMB.map(([x, y]) => Math.hypot(right + x, up + y))
  }
  expect(Math.min(...limb(start - second))).toBeGreaterThan(1)
  expect(Math.min(...limb(start + second))).toBeLessThan(1)
  expect(Math.max(...limb(peak))).toBeLessThan(1)
  expect(Math.min(...limb(end - second))).toBeLessThan(1)
  expect(Math.min(...limb(end + second))).toBeGreaterThan(1)
  // SCLK 702168514.167, approximately 10:54:42 UTC. Measured offset of the silhouette in solar radii.
  const frame = phobosAt(dateToUt(Date.UTC(2022, 3, 2, 10, 54, 42)))
  expect(frame.right).toBeCloseTo(0.45, 1)
  expect(frame.up).toBeCloseTo(0.11, 1)
})
