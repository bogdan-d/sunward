import type { Vector3 } from 'three'
import { LIGHT_SPEED as C } from './relativity.ts'

/** Turning points of the Schwarzschild effective potential. Work in horizon radii and c.
 * Inbound paths on the inner side of the angular momentum barrier plunge. */
function turningPoints(r: number, j2: number, energy: number) {
  const radial2 = (x: number) => energy + 1 / x - j2 * (1 - 1 / x) / x ** 2
  function root(outside: number) {
    let inside = r
    for (let i = 0; i < 54; i++) {
      const mid = (outside + inside) / 2
      if (radial2(mid) >= 0) inside = mid
      else outside = mid
    }
    return inside
  }
  const barrier = j2 >= 3 ? 3 / (1 + Math.sqrt(1 - 3 / j2)) : 0
  const blocked = barrier > 0 && radial2(barrier) <= 0
  const near = blocked && r >= barrier ? root(barrier) : 0
  const far = blocked && r < barrier ? root(barrier) : energy < -1e-13 ? root(-1 / energy) : Infinity
  return { near, far }
}

/** Short local prediction for the helm. Use the same radial force as the orbital solver.
 * Integrate in the plane of motion through one turn, a horizon crossing or the edge of the plot. */
export function compactCoast(p: Vector3, v: Vector3, gm: number, radius: number) {
  const unit = 2 * gm / C ** 2
  const start = p.length() / unit, surface = radius / unit
  const radial = p.dot(v) / (p.length() * C)
  const j2 = p.clone().cross(v).lengthSq() / (unit * C) ** 2
  const energy = v.lengthSq() / C ** 2 - 1 / start - j2 / start ** 3
  // At a circular orbit the roots coincide. Roundoff must not turn a double root into a plunge.
  const circle = Math.abs(radial) < 1e-13 && Math.abs(j2 * (2 * start - 3) / start ** 2 - 1) < 1e-12
  const { near, far } = circle ? { near: start, far: start } : turningPoints(start, j2, energy)
  const bound = Number.isFinite(far)
  const course = {
    near: near * unit, far: far * unit, bound, inbound: radial < 0,
    e: bound ? (far - near) / (far + near) : 1,
    escape: C / Math.sqrt(start),
  }
  const points: [number, number][] = [[start * unit, 0]]
  let x = start, y = 0, u = radial, w = Math.sqrt(j2) / start
  let time = 0, r = start, angle = 0, hit = start <= surface ? 0 : Infinity
  const force = (r: number) => -0.5 * (1 + 3 * j2 / r ** 2) / r ** 3
  let f = force(r)
  for (let i = 1; i <= 2400 && r > surface; i++) {
    const dt = 0.012 * r / Math.sqrt(u * u + w * w - f * r * r)
    u += 0.5 * dt * f * x
    w += 0.5 * dt * f * y
    const a = x, b = y, before = r
    x += dt * u
    y += dt * w
    r = Math.hypot(x, y)
    if (r <= surface) {
      const t = (before - surface) / (before - r)
      points.push([(a + t * (x - a)) * unit, (b + t * (y - b)) * unit])
      hit = (time + dt * t) * unit / C
      break
    }
    time += dt
    angle += Math.atan2(a * y - b * x, a * x + b * y)
    if (i % 6 === 0) points.push([x * unit, y * unit])
    if (r > 5 * start || angle > 2 * Math.PI && near >= surface) break
    f = force(r)
    u += 0.5 * dt * f * x
    w += 0.5 * dt * f * y
  }
  // The coordinate derivatives used to draw the path can exceed c. Show the speed
  // measured by a hovering observer instead. No such observer exists on the horizon.
  const lapse2 = 1 - 1 / start
  const motion = radial ** 2 + lapse2 * j2 / start ** 2
  const speed = start > 1 ? C * Math.sqrt(motion / (lapse2 + motion)) : null
  const circular = start >= 3 ? C / Math.sqrt(2 * (start - 1)) : 0
  return { course, points, hit, circular, speed }
}
