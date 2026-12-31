import { Vector3 } from 'three'

/** Airlock metres. A rail can be gripped anywhere from `a` to `b`. Runs meet at shared points, so a hand never has to let go. */
export interface Rail { readonly a: Vector3, readonly b: Vector3 }

/** A point on the saucer, in degrees around from the bow towards starboard. Every deck is 12% shorter fore and aft. */
export function around(degrees: number, radius: number, y: number) {
  const a = degrees * Math.PI / 180
  return new Vector3(radius * Math.sin(a), y, 17.975 - 0.88 * radius * Math.cos(a))
}

type Foot = (p: Vector3) => Vector3
const at = (x: number, y: number, z: number) => new Vector3(x, y, z)
// Posts run on into the plating, so they meet it whatever its slope.
const deck: Foot = p => at(p.x, p.y - 0.7, p.z)
const keel: Foot = p => at(p.x, p.y + 0.8, p.z)
/** The airlock's own shell is thin. These stop at its plates. */
const flank: Foot = p => at(p.x - 0.2, p.y, p.z)
const floor: Foot = p => at(p.x, p.y + 0.25, p.z)
/** Towards the axis of the saucer. */
const inward = (reach: number): Foot => p => p.clone().lerp(at(0, p.y, 17.975), reach / Math.hypot(p.x, p.z - 17.975))
/** Towards the axis of an engine. */
const pod: Foot = p => p.clone().lerp(at(15.4, 4.6, p.z), 0.9 / Math.hypot(p.x - 15.4, p.y - 4.6))
const belly: Foot = p => at(p.x - 0.55, p.y + 0.77, p.z)

const hull: Rail[] = [], feet: Rail[] = []

/** Lay a run on both sides of the ship, with a post at each corner and halfway along the longer spans. */
function run(points: Vector3[], foot?: Foot) {
  const post = (p: Vector3, x: number) => {
    const a = p.clone().multiply(at(x, 1, 1))
    if (foot && !feet.some(f => f.a.distanceToSquared(a) < 0.01)) feet.push({ a, b: foot(p).multiply(at(x, 1, 1)) })
  }
  for (const side of [-1, 1]) points.forEach((p, i) => {
    post(p, side)
    const next = points[i + 1]
    if (!next) return
    if (p.distanceTo(next) > 3) post(p.clone().lerp(next, 0.5), side)
    hull.push({ a: p.clone().multiply(at(side, 1, 1)), b: next.clone().multiply(at(side, 1, 1)) })
  })
}

const turns = (from: number, to: number, r: number, y: number) =>
  Array.from({ length: (to - from) / 20 + 1 }, (_, i) => around(from + 20 * i, r, y))

// From the hatch around the corner to the flank, then up over the lip of the saucer to the observation dome.
run([at(1.29, 0.3, -3.88), at(2.36, 0.3, -3.88), at(2.36, 0.3, -3.52)])
run([at(2.36, 0.3, 2.45), at(2.36, 1.4, 2.4)], flank)
run([at(2.36, 1.4, 2.4), at(2.36, 1.88, 2.8), at(2.36, 2.4, 4.3)])
run([at(2.36, 2.4, 4.3), at(2.36, 2.7, 6.9), at(2.36, 3.03, 9.3), around(20, 6.9, 3.15)], deck)
// Two rings, at the foot of the dome and beside its glass, with a climb between them fore and aft. The spine closes the lower one.
run(turns(0, 160, 6.9, 3.15), deck)
run(turns(0, 180, 6.22, 5.2), inward(0.36))
for (const a of [20, 160]) run([around(a, 6.9, 3.15), around(a, 6.22, 5.2)])
// Along the spine to the stern.
run([around(160, 6.9, 3.15), at(2.36, 2.98, 26), at(2.36, 2.86, 28.5), at(2.36, 2.9, 31), at(2.36, 2.95, 34.5), at(2.36, 2.92, 38), at(2.36, 2.72, 41), at(2.36, 2.35, 44), at(2.36, 1.86, 47)], deck)
// Abeam, over the rim and back underneath.
run([around(60, 6.9, 3.15), around(60, 10.15, 3.03), around(60, 12.8, 2.7), around(60, 15.5, 2.38), around(60, 16.9, 1.8)], deck)
run([around(60, 17.1, -1.1), around(60, 15.4, -1.12), around(60, 12.8, -1.7), around(60, 9.8, -2.15), around(60, 6.9, -2.5)], keel)
run([around(60, 16.9, 1.8), around(60, 17.76, 1), around(60, 17.6, -0.45), around(60, 17.1, -1.1)], inward(0.7))
// Aft past the antennas and across a gantry to each engine.
run([around(140, 6.9, 3.15), around(140, 10.15, 3.03), around(140, 12.8, 2.7), around(140, 15.5, 2.38)], deck)
run([around(140, 12.8, 2.7), at(9.3, 2.68, 26.1), at(11.2, 2.5, 26)], deck)
run([around(140, 15.5, 2.38), at(13.05, 5.15, 31.6)])
run([at(13.05, 5.15, 31.6), at(12.85, 5.15, 34.5), at(12.42, 5.15, 37.5), at(12.42, 5.15, 42), at(12.42, 5.15, 47), at(12.42, 5.15, 52), at(12.75, 5.15, 56)], pod)
run([at(12.42, 5.15, 37.5), at(12.95, 6.45, 37.5), at(14.1, 7.2, 37.5), at(15.4, 7.45, 37.5), at(16.7, 7.2, 37.5), at(17.85, 6.45, 37.5), at(18.38, 5.15, 37.5), at(18.38, 5.15, 42), at(18.38, 5.15, 47), at(18.38, 5.15, 52)], pod)
// Under the airlock to the ventral ring and along the belly.
run([at(1.29, -1.03, -3.88), at(0.93, -1.62, -3.88), at(0.93, -2.06, -3.62)])
run([at(0.93, -2.06, -3.62), at(0.93, -2.06, -0.3), at(0.93, -2.06, 3.1)], floor)
run([at(0.93, -2.06, 3.1), at(1.29, -1.55, 5.4), at(1.83, -2.12, 8.85), around(20, 6.9, -2.5)], keel)
run(turns(0, 140, 6.9, -2.5), keel)
run([around(140, 6.9, -2.5), at(4.3, -2.98, 26), at(3.9, -3.92, 29), at(3.5, -4.68, 33), at(3.5, -4.78, 37), at(3.5, -4.58, 41), at(3.3, -4.08, 45)], belly)

/** Rails the airlock module already carries: one either side of the hatch, one along its foot and one down each flank. */
const collar: Rail[] = [
  { a: at(-0.93, -1.62, -3.88), b: at(0.93, -1.62, -3.88) },
  ...[-1, 1].flatMap(s => [
    { a: at(s * 1.29, -1.03, -3.88), b: at(s * 1.29, 1.07, -3.88) },
    { a: at(s * 2.36, 0.3, -3.52), b: at(s * 2.36, 0.3, 2.45) },
  ]),
]

export const rails: readonly Rail[] = [...collar, ...hull]
/** What is left for the hull to draw: its own rails, and the posts from each rail down to the plating. */
export const fittings: { readonly rails: readonly Rail[], readonly posts: readonly Rail[] } = { rails: hull, posts: feet }
