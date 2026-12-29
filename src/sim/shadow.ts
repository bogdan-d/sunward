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

/** Average over projected area, so rays near the limb carry the right weight for heating.
 * The two discs enter symmetrically. Divide the penumbra into concentric bands,
 * weighting each by the exact area it covers on the smaller disc. */
export function blocked(s: Projection) {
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

export function transmission(target: Sphere, star: Sphere, bodies: readonly Sphere[]) {
  let light = 1
  for (const other of bodies) {
    if (other === target || other === star) continue
    const s = projectShadow(target, star, other)
    if (s) light *= 1 - blocked(s)
    if (!light) break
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
