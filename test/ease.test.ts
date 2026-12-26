import { expect, test } from 'bun:test'
import { ease } from '../src/ease.ts'

test('never overshoots, so that what is left of the way is never negative', () => {
  let rounding = 0
  for (let t = 1; t > 0.9999; t -= 1e-8) {
    expect(ease(t)).toBeLessThanOrEqual(1)
    if (t * t * t * (t * (t * 6 - 15) + 10) > 1) rounding++
  }
  expect(rounding).toBeGreaterThan(0) // the plain formula does overshoot, which once hid every orbit for good
})
