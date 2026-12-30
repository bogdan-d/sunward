import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { ENCOUNTERS } from '../src/data/encounters.ts'
import { BINARIES, danceAt, dipole, FLARES, magnetarAt, orbitalPhase, pulsarAt, RADIUS } from '../src/sim/neutron.ts'

test('a pulse requires the observer to be in one of the moving cones', () => {
  const eye = new Vector3(0, 5, 5 * Math.sqrt(3))
  expect(pulsarAt(2, eye).signal).toBeCloseTo(1)
  expect(pulsarAt(2, eye).pole).toBe('North')
  expect(pulsarAt(6, eye).pole).toBeNull()
  expect(pulsarAt(0, eye).pole).toBeNull()
  expect(pulsarAt(26, eye)).toEqual(pulsarAt(2, eye))
  expect(pulsarAt(2, eye.clone().negate()).pole).toBe('South')
  expect(pulsarAt(2, eye.clone().setLength(0.5)).pole).toBeNull()
  for (const degrees of [11, 13]) {
    const side = new Vector3().setFromSphericalCoords(7, (60 + degrees) * Math.PI / 180, Math.PI / 2)
    expect(pulsarAt(4, side).pole).toBe(degrees < 12 ? 'North' : null)
  }
})

test('both flares follow the dipole field from crust to crust and subside before the next eruption', () => {
  for (const { apex, longitude } of FLARES) {
    const point = (t: number) => dipole(apex, longitude, t)
    expect(point(0).length()).toBeCloseTo(1, 10)
    expect(point(1).length()).toBeCloseTo(1, 10)
    expect(point(0.5).length()).toBeCloseTo(apex, 10)
    for (const t of [0.1, 0.4, 0.6, 0.9]) {
      const n = point(t).normalize(), field = n.multiplyScalar(3 * n.y).sub(new Vector3(0, 1, 0))
      const tangent = point(t + 1e-5).sub(point(t - 1e-5))
      expect(tangent.angleTo(field)).toBeLessThan(1e-6)
    }
  }
  expect(magnetarAt(5).active).not.toBe(magnetarAt(17).active)
  expect(magnetarAt(12).light).toBe(0)
  expect(magnetarAt(24)).toEqual(magnetarAt(0))
})

test('quadrupole decay chirps at twice the orbital frequency and stops at surface contact', () => {
  const start = danceAt(0), mid = danceAt(10), end = danceAt(20)
  expect(mid.km ** 4).toBeCloseTo((start.km ** 4 + end.km ** 4) / 2, 6)
  expect(end.km).toBe(24)
  expect(start.hz).toBeCloseTo(583.48, 1)
  expect(end.hz).toBeCloseTo(1650.32, 1)
  const rate = 0.018349354 / 20 // physical seconds per playback second at 1.4 solar masses per star
  for (const t of [1, 12, 19.9]) {
    const radians = (orbitalPhase(t + 1e-4) - orbitalPhase(t - 1e-4)) / 2e-4
    expect(radians / Math.PI / rate).toBeCloseTo(danceAt(t).hz, 3)
  }
  expect(danceAt(22).km).toBe(0)
  expect(danceAt(22).hz).toBe(0)
  expect(danceAt(26).spread).toBeLessThan(danceAt(37).spread)
  expect(danceAt(26).red).toBeLessThan(danceAt(37).red)
  expect(danceAt(60)).toEqual(danceAt(40))
})

test('all pairs orbit the barycentre and chirp on the same clock up to contact', () => {
  const rate = 0.018349354 / 20
  const boundary = ENCOUNTERS.find(e => e.id === 'dance')!.radius
  for (const pair of BINARIES) {
    const start = danceAt(0, pair)
    expect(Math.max(Math.abs(start.first), Math.abs(start.second)) / RADIUS + 1).toBeLessThanOrEqual(boundary)
    const plunge = danceAt(19.5, pair), contact = danceAt(20, pair)
    expect(plunge.first - plunge.second).toBeCloseTo(plunge.km, 10)
    expect(pair.a * plunge.first + pair.b * plunge.second).toBeCloseTo(0, 10)
    expect(contact.km).toBe(24)
    expect(contact.hz).toBeGreaterThan(plunge.hz)
    const radians = (orbitalPhase(19.5001, pair) - orbitalPhase(19.4999, pair)) / 2e-4
    expect(radians / Math.PI / rate).toBeCloseTo(plunge.hz, 3)
  }
  expect(danceAt(0, BINARIES[1]).km).toBeLessThan(48)
  expect(danceAt(0, BINARIES[2]).km).toBeGreaterThan(48)
})

test('the three remnant histories give distinct ejecta light curves at the same age', () => {
  const [delayed, survivor, prompt] = BINARIES
  expect(danceAt(22, prompt).collapse).toBe(1)
  expect(danceAt(22, delayed).collapse).toBe(0)
  expect(danceAt(24, delayed).collapse).toBe(1)
  expect(danceAt(40, survivor).collapse).toBe(0)

  const normal = danceAt(34, delayed), bright = danceAt(34, survivor), faint = danceAt(34, prompt)
  expect(normal.days).toBe(5)
  expect(bright.luminosity).toBeGreaterThan(normal.luminosity)
  expect(normal.luminosity).toBeGreaterThan(faint.luminosity)
  expect(faint.luminosity).toBeGreaterThan(0)
  expect(bright.red).toBeLessThan(normal.red)
  expect(danceAt(26, prompt).red).toBeGreaterThan(danceAt(26, delayed).red)
  expect(danceAt(40, survivor).luminosity).toBeLessThan(bright.luminosity)
})
