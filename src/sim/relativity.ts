export const LIGHT_SPEED = 299792.458 // km/s
export const GRAVITY = ['Newtonian', 'Relativistic', 'Fine Newtonian'] as const
export type Gravity = typeof GRAVITY[number]

export const nextGravity = (model: Gravity = 'Newtonian') => GRAVITY[(GRAVITY.indexOf(model) + 1) % GRAVITY.length]!

/** Restrict the test-particle approximation to pairs with a dominant primary. */
export const hierarchical = (a: number, b: number) => a >= 100 * b || b >= 100 * a

export function orbitSpeed(gm: number, r: number, model?: Gravity) {
  const scale = model === 'Relativistic' ? 3 * gm / LIGHT_SPEED ** 2 : 0
  // There is no circular solution at or inside the photon sphere.
  return r > scale ? Math.sqrt(gm / (r - scale)) : 0
}

interface Velocity { x: number; y: number; z: number }

/** Schwarzschild orbit shape, with the simulation clock standing in for proper time.
 * The radial kick changes neither transverse speed nor specific angular momentum. */
export function orbitFactor(x: number, y: number, z: number, r2: number, a: Velocity, b: Velocity) {
  const u = b.x - a.x, v = b.y - a.y, w = b.z - a.z
  const h2 = (y * w - z * v) ** 2 + (z * u - x * w) ** 2 + (x * v - y * u) ** 2
  return 1 + (3 / LIGHT_SPEED ** 2) * (h2 / r2)
}
