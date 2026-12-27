import { expect, test } from 'bun:test'
import { CELLS, SAMPLES, tables } from '../src/view/tables.ts'

test('the noise a headset looks up is nothing at the corners of its lattice, both ways beside them, and as steep as it says', () => {
  const { noise, slopes } = tables(), n = CELLS * SAMPLES, at = (x: number, y: number, z: number) => x + n * (y + n * z)
  for (const [x, y, z] of [[0, 0, 0], [3, 7, 11], [15, 15, 15]] as const) expect(noise[at(x * SAMPLES, y * SAMPLES, z * SAMPLES)]).toBe(128)
  const values = noise.map((v) => Math.abs(v - 128))
  expect(Math.max(...values.subarray(0, 50000))).toBeWithin(60, 127)
  expect(noise.reduce((sum, v) => sum + v - 128, 0) / noise.length).toBeWithin(-2, 2)
  const i = at(20, 33, 50), step = ((noise[i + 1]! - noise[i - 1]!) * 1.1 * SAMPLES) / 2 / 4
  expect(Math.abs(slopes[i * 4 + 1]! - 128 - step)).toBeLessThan(2)
})
