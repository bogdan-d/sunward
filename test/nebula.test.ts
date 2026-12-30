import { expect, test } from 'bun:test'
import { coreAt, lobeRadius, outflowAge, shadowPhase } from '../src/sim/nebula.ts'

test('a larger core at fixed mass and rim speed falls later and circularises farther out', () => {
  const normal = coreAt(48), dense = coreAt(48, 1), diffuse = coreAt(48, 2)
  expect(dense.radius).toBeLessThan(normal.radius)
  expect(diffuse.radius).toBeGreaterThan(normal.radius)
  for (const core of [normal, dense, diffuse]) {
    // Free fall takes half a Kepler period on a radial orbit of semimajor axis R/2.
    expect(core.freeFall).toBeCloseTo(0.5 * Math.sqrt((core.radius / 2) ** 3 / 0.2), 6)
    const angularMomentum = 2 * Math.PI * Math.sqrt(0.2 * core.disk)
    expect(angularMomentum / core.radius).toBeCloseTo(0.095, 6)
  }
})

test('the 48-second history separates flattening, protostar light and clearing for every core', () => {
  for (const choice of [0, 1, 2]) {
    const at = (seconds: number) => coreAt(seconds, choice)
    const start = at(0), birth = start.freeFall / 100
    expect(at(-1)).toEqual(start)
    expect(start.disk).toBe(0)
    expect(at(birth - 1).disk).toBeGreaterThan(0)
    expect(at(birth - 1).light).toBe(0)
    expect(at(birth + 0.5).light).toBeGreaterThan(0)
    expect(at(birth + 0.5).wind).toBe(0)
    expect(at(48).wind).toBe(1)
    expect(at(90)).toEqual(at(48))
  }
})

test('the disk shadow stays continuous when seeking across the loop in either direction', () => {
  for (const seconds of [-12, 0, 7.5, 47.99]) {
    expect(shadowPhase(seconds + 48)).toBeCloseTo(shadowPhase(seconds), 10)
  }
  expect(shadowPhase(-12)).toBe(0.75)
  expect(shadowPhase(48)).toBe(0)
})

test('the polar wind coasts at 30 km/s for the finite timeline and the later shell starts at the star', () => {
  const start = outflowAge(0), end = outflowAge(48)
  const km = (lobeRadius(end) - lobeRadius(start)) * 0.1 * 9.46073e12
  expect(km / ((end - start) * 365.25 * 86400)).toBeCloseTo(30, 4)
  expect(outflowAge(90)).toBe(end)
  expect(outflowAge(-1)).toBe(start)
  expect(lobeRadius(start, 19, 6200)).toBe(0)
  expect(lobeRadius(outflowAge(6), 19, 6200)).toBe(0)
  expect(lobeRadius(end, 19, 6200)).toBeGreaterThan(0)
})
