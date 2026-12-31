import { Vector3 } from 'three'

/*
 * The interstellar visitor, in metres about its middle: some 26 m long on X and 14 m across. It is a chain of tapered
 * capsules, melted together and then scoured by others. The model and its shadows are made from this same list, so what
 * the eye sees is what the boots touch.
 */

/** Both ends, the radius at each, and over how many metres it blends in. A negative blend carves. */
export type Piece = readonly [ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number, blend: number]

export const ROCK: readonly Piece[] = [
  [-4.6, -.5, 1.1, 3.5, 0, 1.5, 4.7, 5.4, 1], // body
  [3, .2, 1, 11.9, 5.4, -1.7, 4.8, .85, 1.6], // prow
  [-4.4, -.5, .7, -11.7, -4.5, 1.5, 4.6, 1.05, 1.6], // tail
  [-6, -2, -1.4, 3.6, -5.9, -1.5, 2.6, .85, 1.5], // keel
  [-10.6, 2.2, -.8, -2.7, 5.9, -1.5, 1, 1.05, 1.3], // crest
  [-2.7, 5.9, -1.5, 2.6, 4, -2, 1.05, .8, 1],
  [-11.5, -3.6, 1.2, -10.6, 2.3, -.8, .8, .95, 1.1], // the rib that closes the window
  [-10, 7.4, 4.2, 2.4, 8.4, 4, 3.1, 4, -.3], // flute below the crest
  [-1.6, 5, 9.8, .6, 5.6, 9.6, 5.3, 5.1, -.3], // facet over the seam
  [-11, -7.4, 6.4, 2.6, -8.2, 7.8, 3.6, 4.6, -.35], // undercut
  [4.4, 8.3, 2.4, 6.7, 9, -1.2, 4.3, 4, -.35], // saddle
  [6.8, 6.6, 5.6, 10.6, 7.2, 3.2, 3.5, 3.2, -.35], // brow
  [7.6, -8, 2, 9.4, -6.6, -3, 4.4, 4.2, -.4], // belly
  [-7.7, 1.3, 9, -8.4, 1.1, -9, 1.5, 1.7, -.6], // window
  [-6.3, .9, 9, -6.7, .3, -9, 1.35, 1.5, -.6],
  [-5.6, 2.3, 10.2, -9.4, 2, 8.6, 4.1, 4.2, -.4], // its porch
  [-9, -1, -8.8, -3, .8, -9.8, 4.2, 5.1, -.4], // and its back door
  [3.4, .2, -10.4, 9.6, 2.4, -8.2, 5.7, 4.7, -.35], // lee side
  [8.6, -3.8, 5.6, 12.4, -.9, 3.4, 3.4, 2.6, -.35], // bite below the prow
  [-3.8, -4.6, 10.6, -1.2, -5.8, 10.8, 4.9, 5.1, -.3], // the hollow under the seam
]

/** Where the copper grew out of the rock. */
export const MOUND: Piece = [4.2, -1.55, 6, 5.75, -.6, 5.75, 1.25, 1.05, .5]

/** The surface rolls by so many metres, in waves that long. */
export const SWELL = .1, WAVES = [1.31, 1.73, 1.57] as const

const { abs, max, min, sin, sqrt } = Math

function melt(d: number, x: number, y: number, z: number, [ax, ay, az, bx, by, bz, ra, rb, blend]: Piece) {
  const ux = bx - ax, uy = by - ay, uz = bz - az
  x -= ax
  y -= ay
  z -= az
  const t = max(0, min(1, (x * ux + y * uy + z * uz) / (ux * ux + uy * uy + uz * uz)))
  x -= ux * t
  y -= uy * t
  z -= uz * t
  const gap = sqrt(x * x + y * y + z * z) - ra - (rb - ra) * t
  if (blend > 0) {
    const h = max(0, blend - abs(d - gap))
    return min(d, gap) - h * h / (4 * blend)
  }
  const h = max(0, -blend - abs(d + gap))
  return max(d, -gap) - h * h / (4 * blend)
}

/** Signed metres to the bare rock, as if no copper grew on it. */
export function rockDistance(x: number, y: number, z: number) {
  let d = 1e3
  for (let i = 0; i < ROCK.length; i++) d = melt(d, x, y, z, ROCK[i]!)
  return d + SWELL * sin(x * WAVES[0] + 1) * sin(y * WAVES[1] + 2) * sin(z * WAVES[2] + .6)
}

const surface = (x: number, y: number, z: number) => melt(rockDistance(x, y, z), x, y, z, MOUND)

/** Signed metres to the visitor from a point in its own frame. */
export function visitorDistance({ x, y, z }: Vector3, normal?: Vector3): number {
  if (normal) {
    // Four corners of a tetrahedron give the slope for the price of four.
    const e = .02
    const a = surface(x + e, y - e, z - e), b = surface(x - e, y - e, z + e), c = surface(x - e, y + e, z - e), d = surface(x + e, y + e, z + e)
    normal.set(a - b - c + d, c + d - a - b, b + d - a - c).normalize()
    if (!normal.lengthSq()) normal.z = 1
  }
  return surface(x, y, z)
}

/** The point of the surface that faces +Z here. */
function face(x: number, y: number) {
  const p = new Vector3(x, y, 12)
  for (let i = 0; i < 60; i++) p.z -= visitorDistance(p) * .8
  return p
}

/** Where to take samples: the middle of the blue seam, and the copper to its right. */
export const VEIN = face(0, 0), CRUST = face(5.05, -1)
