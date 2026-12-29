import { expect, test } from 'bun:test'
import { ANGLES, CRITICAL, impact, RAYS, trace } from '../src/sim/light-rays.ts'

const orbit = new Float32Array(ANGLES * 4)
test('rays either side of the photon sphere fall in or turn back, and weak deflection tends to 2/b', () => {
  const critical = (RAYS - 1) / 3
  trace(critical - 12, orbit)
  expect(orbit.at(-4)).toBe(1)
  trace(critical, orbit)
  expect(orbit.at(-4)).toBeCloseTo(2 / 3, 3)
  trace(critical + 1, orbit)
  expect(orbit.at(-4)).toBeLessThan(2 / 3)
  expect(orbit[2]).toBeGreaterThan(2 * Math.PI)
  const far = RAYS - 10
  trace(far, orbit)
  expect((2 * orbit[2]! - Math.PI) * impact(far)).toBeCloseTo(2, 2)
})

test('inverting the viewing angle places finite observers on the same ray before and after closest approach', () => {
  for (let row = 211; row < RAYS; row += 20) {
    trace(row, orbit)
    const b = impact(row)
    for (const fraction of [0.1, 0.35, 0.55, 0.85, 1]) {
      const col = Math.round(fraction * (ANGLES - 1))
      const alpha = Math.PI / 2 * col / (ANGLES - 1)
      if (Math.sin(alpha) > b / CRITICAL) continue
      const x = orbit[col * 4 + 1]! / (3 * Math.PI) * (ANGLES - 1)
      const low = Math.floor(x)
      const u = orbit[low * 4]! * (1 - (x - low)) + orbit[(low + 1) * 4]! * (x - low)
      expect(b * u * Math.sqrt(1 - u)).toBeCloseTo(Math.sin(alpha), 3)
      expect(orbit[2]! * 2 - x * 3 * Math.PI / (ANGLES - 1)).toBeGreaterThanOrEqual(0)
    }
  }
})
