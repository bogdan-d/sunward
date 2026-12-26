import { expect, test } from 'bun:test'
import { cover } from '../src/view/cover.ts'

test('a disc in front of the Sun hides as much of it as it covers', () => {
  expect(cover(2.1, 1)).toEqual({ seen: 1, aside: 0 })
  // Mercury crossing hardly dims it, and does not push the middle of the light about
  const mercury = cover(0.4, 0.07)
  expect(mercury.seen).toBeCloseTo(1 - 0.07 ** 2, 2)
  expect(Math.abs(mercury.aside)).toBeLessThan(0.01)
  // two equal discs whose edges pass through each other's centres
  expect(cover(1, 1).seen).toBeCloseTo(1 - (2 * Math.PI / 3 - Math.sqrt(3) / 2) / Math.PI, 2)
  expect(cover(1, 1).aside).toBeGreaterThan(0.3)
  // half behind a planet's edge, and then all of it
  expect(cover(100, 100).seen).toBeCloseTo(0.5, 1)
  expect(cover(0, 3).seen).toBe(0)
})
