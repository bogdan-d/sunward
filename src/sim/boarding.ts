import { Vector3 } from 'three'
import { instruments } from './investigation.ts'
import { rails } from './rails.ts'

/** In airlock metres when the two craft are keeping station. */
export const breach = new Vector3(0, 0, -24)
export const wreckRails = [-1, 1].flatMap(s => {
  const at = (x: number, z: number, y = -.6) => new Vector3(s * x, y, z)
  const path = [at(1.85, .24), at(1.3, -.08), at(1.3, -.84), at(2.22, -1.9), at(2.22, -16)]
  return [{ a: at(1.85, .24, -1.25), b: at(1.85, .24, 1.25) },
    ...path.slice(1).map((b, i) => ({ a: path[i]!, b }))]
})
export const boardingRails = [...rails, ...wreckRails.map(({ a, b }) => ({
  a: a.clone().add(breach), b: b.clone().add(breach),
}))]
const offset = new Vector3()

export function instrumentHit(origin: Vector3, ray: Vector3) {
  for (const [station, point] of instruments) {
    offset.subVectors(point, origin).add(breach)
    const range = ray.dot(offset)
    if (range > 0 && range < 3.5 && offset.addScaledVector(ray, -range).lengthSq() < .72 ** 2) return { station, range }
  }
}

// Subtract the breach, passage and hold from one shell. This also supplies
// line of sight for the tether when it rounds the lip of the breach.
function shell(x: number, y: number, z: number) {
  x = Math.abs(x)
  y = Math.abs(y)
  const outside = Math.max(x - 6, y - 4, z, -28 - z)
  // Overlap by more than two boot heights so the joins never look like floors.
  const mouth = Math.max(x - 1.65, y - 1.65, -5 - z)
  const passage = Math.max(x - 2.4, y - 2.2, z + .55, -21 - z)
  const hold = Math.max(x - 5, y - 3.4, z + 16, -27 - z)
  let gap = Math.max(outside, -Math.min(mouth, passage, hold))
  if (hold >= 0 || gap <= 0) return gap
  // Keep the suits and the tether out of the full sweep of the closing jaws.
  const dz = z + 24
  gap = Math.min(gap, Math.sqrt(y*y + dz*dz) - 1.55, Math.max(3.96 - x, 1.78 - y, Math.abs(z + 19.8) - 2.5))
  for (const end of [3.4, -2.6]) {
    const t = Math.min(1, (4.72*x + 3.12*y + end*dz) / (4.72**2 + 3.12**2 + end**2))
    if (t > 0) gap = Math.min(gap, Math.sqrt((x - 4.72*t)**2 + (y - 3.12*t)**2 + (dz - end*t)**2) - .025)
  }
  return gap
}

export function wreckDistance(p: Vector3, normal?: Vector3) {
  const x = p.x, y = p.y, z = p.z - breach.z
  const gap = shell(x, y, z)
  if (normal) {
    const e = .01
    normal.set(shell(x+e,y,z) - shell(x-e,y,z), shell(x,y+e,z) - shell(x,y-e,z), shell(x,y,z+e) - shell(x,y,z-e)).normalize()
    if (!normal.lengthSq()) normal.z = 1
  }
  return gap
}
