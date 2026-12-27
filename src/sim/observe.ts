import { Vector3 } from 'three'
import type { Body } from '../data/bodies.ts'
import { relativeVelocity } from './experiment.ts'
import { tidalRadius } from './gravity.ts'
import { binding } from './debris.ts'
import type { World } from './world.ts'

/** Inertial acceleration in km/s². Positions in a common translating frame suffice. */
export function acceleration(world: World, b: Body) {
  const total = new Vector3(), delta = new Vector3(), at = world.get(b.id).position
  for (const s of world.states) {
    if (!s.exists || !s.body.gm || s.body.id === b.id) continue
    const r = delta.subVectors(s.position, at).length()
    if (r) total.addScaledVector(delta, s.body.gm / r ** 3)
  }
  return total
}

/** Instantaneous two-body elements relative to the current host. Other masses can change them. */
export function readings(world: World, b: Body) {
  const host = world.get(b.parent ?? world.sandbox?.centreId ?? 'sun')
  if (!host.exists || !host.body.gm || host.body.id === b.id) return null
  const p = world.get(b.id).position.clone().sub(host.position), r = p.length()
  if (!r) return null
  const v = relativeVelocity(world, b), mu = host.body.gm + (b.gm ?? 0)
  const orbit = apsides(p, v, mu)
  const limit = tidalRadius(binding(b), host.body.gm)
  return { host: host.body, ...orbit, limit, margin: r - limit }
}

/** Distances from the centre of attraction, km. */
export function apsides(p: Vector3, v: Vector3, mu: number) {
  const r = p.length()
  const h = p.clone().cross(v), parameter = h.lengthSq() / mu
  const e = v.clone().cross(h).divideScalar(mu).addScaledVector(p, -1 / r).length()
  const energy = 2 / r - v.lengthSq() / mu
  const near = parameter / (1 + e)
  return {
    e, near, far: energy > 0 ? 2 / energy - near : Infinity,
    escape: Math.sqrt(2 * mu / r), inbound: p.dot(v) < 0,
    bound: energy > 0,
  }
}
