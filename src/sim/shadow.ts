import type { Particle } from './gravity.ts'

type Sphere = Pick<Particle, 'p' | 'radius'>
export const BLACKOUT_GIANT = 'Passing giant'

/** Project both luminous and receiving discs into the plane of the intervening body.
 * The transverse displacement is in km, in the same inertial axes as the inputs. */
export function projectShadow(target: Sphere, star: Sphere, blocker: Sphere) {
  const sx = star.p.x - target.p.x, sy = star.p.y - target.p.y, sz = star.p.z - target.p.z
  const bx = blocker.p.x - target.p.x, by = blocker.p.y - target.p.y, bz = blocker.p.z - target.p.z
  const k = (bx * sx + by * sy + bz * sz) / (sx * sx + sy * sy + sz * sz)
  if (!(k > 0 && k < 1)) return
  const x = bx - k * sx, y = by - k * sy, z = bz - k * sz
  return { x, y, z, k, distance: Math.sqrt(x * x + y * y + z * z), target: (1 - k) * target.radius, star: k * star.radius, blocker: blocker.radius }
}

type Projection = NonNullable<ReturnType<typeof projectShadow>>

/** Fraction of a disc of radius r covered by one of radius b, centres d apart. */
export function overlap(r: number, b: number, d: number) {
  if (b <= 0 || d >= r + b) return 0
  if (d <= b - r) return 1
  if (d <= r - b) return (b / r) ** 2
  const x = (d * d + r * r - b * b) / (2 * d)
  const angle = (v: number) => Math.acos(Math.max(-1, Math.min(1, v)))
  const area = r * r * angle(x / r) + b * b * angle((d - x) / b) - d * Math.sqrt(Math.max(0, r * r - x * x))
  return Math.max(0, Math.min(1, area / (Math.PI * r * r)))
}

/** Fraction of a unit disc hidden by BOTH silhouettes. Centres A and B are da, db
 * from the origin and d apart. Use the same geometry for surface light in light.glsl. */
export function sharedCoverage(a: number, b: number, da: number, db: number, d: number, fa = overlap(1, a, da), fb = overlap(1, b, db)) {
  if (!fa || !fb || d >= a + b) return 0
  if (fa === 1 || fb === 1 || d <= Math.abs(a - b)) return Math.min(fa, fb)
  const aa = a * a, bb = b * b, lens = aa * overlap(a, b, d)
  const upper = Math.min(fa, fb, lens)
  if (da + a <= 1 || db + b <= 1) return upper

  // The three common chords meet at the radical centre. Solve for its weights
  // on A, B and the origin, leaving the common divisor 2 * det factored out.
  const xx = da * da, yy = db * db, xy = (xx + yy - d * d) / 2, det = Math.max(0, xx * yy - xy * xy)
  const x = xx + 1 - aa, y = yy + 1 - bb
  const u = x * yy - y * xy, v = y * xx - x * xy, w = 2 * det - u - v
  const lower = Math.min(upper, Math.max(0, fa + fb - 1, fa + lens - aa, fb + lens - bb))
  if (!det || x * u + y * v >= 4 * det) {
    // Outside the discs, each lens has both corners or neither in the third
    // disc. One negative weight means a whole lens fits inside the third.
    return u * v * w <= 0 ? upper : lower
  }
  // One corner per pair. Half the sum of the lenses counts the three sectors
  // of the triangle of centres in excess of the triangle itself.
  const sun = Math.acos(Math.max(-1, Math.min(1, xy / (da * db))))
  const atA = Math.acos(Math.max(-1, Math.min(1, (xx - xy) / (da * d))))
  const sectors = sun + aa * atA + bb * (Math.PI - sun - atA)
  const area = (fa + fb + lens + (Math.sqrt(det) - sectors) / Math.PI) / 2
  return Math.max(lower, Math.min(upper, area))
}

/** Average over projected area, so rays near the limb carry the right weight for heating.
 * The two discs enter symmetrically. Divide the penumbra into concentric bands,
 * weighting each by the exact area it covers on the smaller disc. */
export function blocked(s: Pick<Projection, 'distance' | 'blocker' | 'target' | 'star'>) {
  const { distance: d, blocker: b } = s
  const small = Math.min(s.target, s.star), large = Math.max(s.target, s.star)
  if (d >= small + large + b) return 0
  if (d + small + large <= b) return 1
  if (d + small + b <= large) return (b / large) ** 2
  if (!small) return overlap(large, b, d)
  const inner = Math.abs(large - b), start = Math.max(inner, d - small)
  const width = (Math.min(large + b, d + small) - start) / 32
  let area = overlap(small, inner, d), sum = area * Math.min(1, (b / large) ** 2)
  for (let i = 1; i <= 32; i++) {
    const edge = start + i * width, next = overlap(small, edge, d)
    sum += (next - area) * overlap(large, b, edge - 0.5 * width)
    area = next
  }
  return Math.min(1, Math.max(0, sum))
}

// Two Gaussian nodes in squared solar radius, six staggered azimuths on each ring.
const rays = Array.from({ length: 12 }, (_, i) => {
  const radius = Math.sqrt(0.5 + (i % 2 ? 1 : -1) / Math.sqrt(12)), angle = i * Math.PI / 6
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
})

/** Project both shadows into receiver radii. Moving across the star translates
 * them together, so only the difference in penumbra radii blurs their intersection. */
function sharedShadow(a: Projection, b: Projection, fa: number, fb: number) {
  if (!a.target || !b.target) {
    const d = Math.hypot(a.x / a.star - b.x / b.star, a.y / a.star - b.y / b.star, a.z / a.star - b.z / b.star)
    return sharedCoverage(a.blocker / a.star, b.blocker / b.star, a.distance / a.star, b.distance / b.star, d, fa, fb)
  }
  const d = Math.hypot(a.x / a.target - b.x / b.target, a.y / a.target - b.y / b.target, a.z / a.target - b.z / b.target)
  const ra = a.blocker / a.target, rb = b.blocker / b.target
  const sa = a.star / a.target, sb = b.star / b.target, blur = Math.abs(sa - sb)
  if (d >= ra + rb + blur) return 0
  if (d + blur <= Math.abs(ra - rb)) return Math.min(fa, fb)
  const da = a.distance / a.target, db = b.distance / b.target
  if (da + ra + sa <= 1 || db + rb + sb <= 1) {
    const lens = blocked({ target: ra, blocker: rb, distance: d, star: blur })
    return Math.min(fa, fb, ra * ra * lens)
  }
  // Both penumbras reach the limb. Align X with their centres and clip their
  // common lens to the planet separately at each sample on the star.
  const ax = d ? (da * da - db * db + d * d) / (2 * d) : 0
  const bx = ax - d, y = Math.sqrt(Math.max(0, da * da - ax * ax))
  let sum = 0
  for (const ray of rays) {
    const xa = ax - sa * ray.x, ya = y - sa * ray.y
    const xb = bx - sb * ray.x, yb = y - sb * ray.y
    sum += sharedCoverage(ra, rb, Math.hypot(xa, ya), Math.hypot(xb, yb), Math.hypot(xa - xb, ya - yb))
  }
  return Math.min(fa, fb, sum / rays.length)
}

export function transmission(target: Sphere, star: Sphere, bodies: readonly Sphere[]) {
  let light = 1
  let first: Projection | undefined
  for (const other of bodies) {
    if (other === target || other === star) continue
    const s = projectShadow(target, star, other)
    if (!s) continue
    const fraction = blocked(s)
    if (!fraction) continue
    if (fraction === 1) return 0
    if (first) {
      light = Math.max(0, light - fraction + sharedShadow(first, s, 1 - light, fraction))
      first = undefined
    } else {
      if (light === 1) first = s
      light *= 1 - fraction
    }
    if (!light) return 0
  }
  return light
}

/** A fast-forward gravity block can otherwise jump across an entire eclipse.
 * Only shorten it when an intervening body can reach the penumbra in this step. */
function shadowStep(target: Particle, star: Particle, bodies: Particle[], span: number) {
  for (const other of bodies) {
    if (other === target || other === star) continue
    const s = projectShadow(target, star, other)
    if (!s) continue
    const vx = other.v.x - target.v.x - s.k * (star.v.x - target.v.x)
    const vy = other.v.y - target.v.y - s.k * (star.v.y - target.v.y)
    const vz = other.v.z - target.v.z - s.k * (star.v.z - target.v.z)
    const speed = Math.sqrt(vx * vx + vy * vy + vz * vz)
    const gap = Math.abs(s.distance - s.blocker) - s.target - s.star
    if (!speed || speed * span <= gap) continue
    // Inside the penumbra resolve its gradient, slowing to a second near contact.
    const step = gap > 0 ? gap : Math.min(-gap, Math.max(s.target, s.star) / 8)
    span = Math.min(span, Math.max(1, step / speed))
  }
  return span
}

export type Eclipse = 'partial' | 'total' | 'clear' | 'sample'

/** Resolve the heat budget for every eclipse. Only interrupt gravity to record the blackout transit. */
export function eclipseWatch(bodies: Particle[]) {
  const earth = bodies.find(b => b.id === 'earth' && b.heat)
  if (!earth) return
  const lights = bodies.filter(b => b.power && !b.disk)
  const sun = lights.find(b => b.solar)
  const giant = bodies.find(b => b.recordTransit)
  // +1 at first/last contact, −1 when the entire dayside enters the umbra.
  const edge = () => {
    const s = sun && giant && projectShadow(earth, sun, giant)
    return s ? (s.distance - s.blocker) / (s.star + s.target) : 1
  }
  const phase = (d: number) => d >= 1 ? 'clear' : d <= -1 ? 'total' : 'partial'
  const before = edge()
  return {
    limit(span: number) {
      for (const light of lights) span = shadowStep(earth, light, bodies, span)
      return span
    },
    contact(): Eclipse | undefined {
      if (!giant) return
      const now = edge()
      if (phase(now) !== phase(before)) return phase(now)
      // Preserve the curved heating profile through the penumbra even in one long advance.
      if (phase(now) === 'partial' && Math.abs(now - before) >= 0.12) return 'sample'
    },
  }
}
