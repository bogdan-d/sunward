import { expect, test } from 'bun:test'
import { lobeRadius, outflowAge, shadowPhase } from '../src/sim/nebula.ts'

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
