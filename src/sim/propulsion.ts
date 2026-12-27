import { Vector3 } from 'three'
import type { State, World } from './world.ts'

export const G = 0.00980665, IMPULSE = 2 // km/s²
export type Assist = 'coast' | 'damp' | 'hold' | 'orbit'

/** One quarter of the dial is one g. Most of the travel is logarithmic so trim burns stay possible. */
export function accelerationAt(power: number) {
  return power <= 25 ? G * power / 25 : G * (IMPULSE / G) ** ((power - 25) / 75)
}

const delta = new Vector3(), radial = new Vector3()
/** The ephemeris is Sun-relative. In experiments we integrate inertially and subtract the actual motion of the origin. */
export function gravityAt(world: World, at: Vector3, out: Vector3) {
  out.setScalar(0)
  for (const { body, exists, position } of world.states) {
    if (!exists || !body.gm) continue
    const r = delta.subVectors(position, at).length()
    if (r) out.addScaledVector(delta, body.gm / r ** 3)
    const d = position.length()
    if (d && !world.sandbox) out.addScaledVector(position, -body.gm / d ** 3)
  }
  return out
}

/** Preserve the pilot's orbit plane and sense of motion. Choose a plane if starting from rest. */
export function circularVelocity(host: State, at: Vector3, relative: Vector3, out: Vector3) {
  const r = radial.subVectors(at, host.position).length()
  radial.normalize()
  out.copy(relative).addScaledVector(radial, -relative.dot(radial))
  if (out.lengthSq() < 1e-12) {
    if (Math.abs(radial.y) > 0.95) out.set(1, 0, 0)
    else out.set(0, 1, 0)
    out.cross(radial)
  }
  return out.setLength(Math.sqrt((host.body.gm ?? 0) / r))
}
