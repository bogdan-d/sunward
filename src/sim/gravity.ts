/** Kilometres, seconds and GM in km³/s². Plain coordinates also cross the worker boundary. */
export interface Particle {
  p: { x: number; y: number; z: number }
  v: { x: number; y: number; z: number }
  gm: number
  radius: number
  hole?: boolean
}

interface Pair {
  a: Particle
  b: Particle
  step: number
}

export interface Progress {
  seconds: number
  hit?: [number, number]
  /** Body, black hole, true at closest approach or false on entering the tidal radius. */
  approach?: [number, number, boolean]
}

export const tidalRadius = (radius: number, gm: number, source: number) => gm > 0 ? radius * Math.cbrt(source / gm) : 0

/**
 * Split the gravitational kicks by pair. Phobos and Mars can take hundreds of small steps
 * without recomputing Neptune's pull on Earth at every one. All bodies drift on the same
 * clock, and the two ends of a kick always receive equal and opposite momentum.
 */
export function integrate<T extends Particle>(input: T[], seconds: number, budget = Infinity, hole = (m: T) => !!m.hole): Progress {
  const all = input.map(({ p, v, gm, radius }) => ({ p, v, gm, radius }))
  const end = performance.now() + budget
  const pairs: Pair[] = [], bins: Pair[][] = []
  for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++)
    pairs.push({ a: all[i]!, b: all[j]!, step: 0 })

  let elapsed = 0
  const direction = Math.sign(seconds)
  // A fast pass can enter and leave the tidal zone between two rendered frames.
  const watches = input.flatMap((h, j) => !hole(h) ? [] : input.flatMap((m, i) => {
    if (!m.gm || hole(m) || m.gm >= h.gm) return []
    const limit = tidalRadius(m.radius, m.gm, h.gm)
    const range = () => Math.hypot(m.p.x - h.p.x, m.p.y - h.p.y, m.p.z - h.p.z)
    const closing = () => direction * ((m.p.x - h.p.x) * (m.v.x - h.v.x) + (m.p.y - h.p.y) * (m.v.y - h.v.y) + (m.p.z - h.p.z) * (m.v.z - h.v.z)) < 0
    return [{ i, j, limit, range, closing, r: range(), inbound: closing() }]
  }))
  do {
    // Reassess the hierarchy at least four times a day, sooner for a fast approach.
    let span = Math.min(21600, Math.abs(seconds - elapsed))
    for (const pair of pairs) {
      const { a, b } = pair
      const x = b.p.x - a.p.x, y = b.p.y - a.p.y, z = b.p.z - a.p.z
      const r2 = x * x + y * y + z * z, radius = a.radius + b.radius
      if (r2 <= radius * radius) return { seconds: elapsed, hit: [all.indexOf(a), all.indexOf(b)] }
      const u = b.v.x - a.v.x, v = b.v.y - a.v.y, w = b.v.z - a.v.z
      const r = Math.sqrt(r2), speed2 = u * u + v * v + w * w, circular2 = (a.gm + b.gm) / r
      const inward = -(x * u + y * v + z * w) * direction / r
      const timescale = r / Math.sqrt(circular2)
      const precision = timescale > 86400 || (r < 10 * radius && inward ** 2 > 0.04 * circular2) ? 0.005 : 0.012
      pair.step = Math.min(precision * timescale, 0.18 * r / Math.sqrt(speed2))
      // A drop from rest has no crossing speed until the first kick.
      if (speed2 < 0.9 * circular2) span = Math.min(span, 0.12 * timescale)
      if (inward > 0.2 * Math.sqrt(circular2)) span = Math.min(span, 0.15 * r / inward)
      // A very fast projectile can cross the whole target in a single free-fall step.
      // Within range, solve first contact along the relative drift and refine on approach.
      if (r < 1.5 * radius) {
        span = Math.min(span, Math.max(0.002 * r, 0.6 * (r - radius)) / Math.sqrt(speed2 + circular2))
        const disc = (r * inward) ** 2 - speed2 * (r2 - radius * radius)
        if (inward > 0 && disc >= 0)
          span = Math.min(span, (r2 - radius * radius) / (r * inward + Math.sqrt(disc)) * 1.000001 + 1e-8)
      }
      // Limit each block's work even for a tight orbit around a compact object.
      span = Math.min(span, pair.step * 512)
    }
    if (!span) break
    for (const w of watches) {
      if (w.inbound && w.r < 1.3 * w.limit) span = Math.min(span, 0.035 * Math.sqrt(w.r ** 3 / input[w.j]!.gm))
    }
    let deepest = 0
    for (const bin of bins) if (bin) bin.length = 0
    for (const pair of pairs) {
      if (!pair.a.gm && !pair.b.gm) continue
      let level = 0
      for (let h = span; h > pair.step; h *= 0.5) level++
      const bin = bins[level] ??= []
      bin.push(pair)
      deepest = Math.max(deepest, level)
    }
    const n = 1 << deepest, dt = direction * span / n
    for (let i = 0; i <= n; i++) {
      if (i) for (const { p, v } of all) {
        p.x += v.x * dt
        p.y += v.y * dt
        p.z += v.z * dt
      }
      // Adjacent half kicks combine, except at the ends of the block.
      const kick = i === 0 || i === n ? dt / 2 : dt
      for (let level = deepest, stride = 1; level >= 0 && i % stride === 0; level--, stride *= 2) {
        const bin = bins[level]
        if (bin) apply(bin, kick * stride)
      }
    }
    elapsed = span === Math.abs(seconds - elapsed) ? seconds : elapsed + direction * span
    for (const w of watches) {
      const r = w.range(), inbound = w.closing()
      if (r <= w.limit && (w.r > w.limit || (w.inbound && !inbound)))
        return { seconds: elapsed, approach: [w.i, w.j, w.r <= w.limit] }
      w.r = r
      w.inbound = inbound
    }
  } while (performance.now() < end)
  return { seconds: elapsed }
}

function apply(bin: Pair[], h: number) {
  for (const { a, b } of bin) {
    const x = b.p.x - a.p.x, y = b.p.y - a.p.y, z = b.p.z - a.p.z
    const r2 = x * x + y * y + z * z
    const f = h / (r2 * Math.sqrt(r2))
    const fa = f * b.gm, fb = f * a.gm
    a.v.x += fa * x
    a.v.y += fa * y
    a.v.z += fa * z
    b.v.x -= fb * x
    b.v.y -= fb * y
    b.v.z -= fb * z
  }
}
