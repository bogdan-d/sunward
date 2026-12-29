import { DataUtils } from 'three'

/** Schwarzschild rays in units of the event horizon. Each orbital plane is a great circle in the viewer's sky. */
export const CRITICAL = 1.5 * Math.sqrt(3)
export const ANGLES = 385, RAYS = 769
const STEP = 3 * Math.PI / (ANGLES - 1), ANGLE = Math.PI / 2 / (ANGLES - 1)

/** Logarithmic spacing either side of the critical impact parameter resolves the thin secondary image. */
export function impact(row: number) {
  const x = 21 * row / (RAYS - 1) - 7
  return Math.max(0.01, CRITICAL + Math.sign(x) * 0.005 * Math.expm1(Math.abs(x)))
}

export function lightTable() {
  const row = new Float32Array(ANGLES * 4)
  const samples = new Uint16Array(row.length * RAYS)
  for (let i = 0; i < RAYS; ++i) {
    trace(i, row)
    for (let j = 0; j < row.length; ++j) samples[i * row.length + j] = DataUtils.toHalfFloat(row[j]!)
  }
  return samples
}

/**
 * Trace backwards from infinity to closest approach or capture once. R gives inverse radius at angle φ.
 * G inverts the local viewing angle to find the observer's φ. B gives the angle at closest approach,
 * so the escaping half of the same orbit can be read in reverse. No integration in the render loop.
 * See Bruneton, A Real-Time High-Quality Black Hole Shader, eq. 8.
 */
export function trace(row: number, out: Float32Array) {
  const b = impact(row)
  let u = 0, v = 1 / b, alpha = 0, index = 1, turn = 3 * Math.PI
  out[0] = out[1] = 0
  const gravity = (r: number) => r * (1.5 * r - 1)
  for (let i = 1; i < ANGLES; ++i) {
    // u = 1 / r, v = du / dφ. Fourth-order Runge–Kutta.
    const a = gravity(u), c = gravity(u + STEP / 2 * v)
    const d = gravity(u + STEP / 2 * (v + STEP / 2 * a))
    const e = gravity(u + STEP * (v + STEP / 2 * c))
    u += STEP * (v + STEP / 6 * (a + c + d))
    const prior = v
    v += STEP / 6 * (a + 2 * (c + d) + e)
    const angle = Math.atan2(u * Math.sqrt(Math.max(0, 1 - u)), v)
    while (index < ANGLES && index * ANGLE <= angle) {
      out[4 * index + 1] = STEP * (i - 1 + (index * ANGLE - alpha) / (angle - alpha))
      ++index
    }
    alpha = angle
    out[4 * i] = Math.min(1, u)
    if (v <= 0 || u >= 1) {
      if (v <= 0) turn = STEP * (i - 1 + prior / (prior - v))
      for (++i; i < ANGLES; ++i) out[4 * i] = Math.min(1, u)
      break
    }
  }
  for (; index < ANGLES; ++index) out[4 * index + 1] = turn
  for (let i = 0; i < ANGLES; ++i) out[4 * i + 2] = turn
}
