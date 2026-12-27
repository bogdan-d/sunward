import type { Vector3 } from 'three'
import type { Body } from '../data/bodies.ts'
import { LOOKS } from '../data/looks.ts'
import type { State } from './world.ts'

/** Only catalogue worlds with a solid, approximately ellipsoidal surface. */
export function landable({ body, exists }: State) {
  const look = LOOKS[body.id]
  return !!(exists && body.gm && !body.remnant && !look?.shape && (look?.shader === 'rock' || look?.shader === 'earth' || look?.surface)
    && (body.temperature ?? 0) < 1500)
}

/** The same north-up, east-positive, centred longitude convention as the orbital maps.
 * Each sample covers a cell, so longitude ±180° lies between the first and last columns. */
export class Heights {
  private readonly width: number
  constructor(readonly samples: Int16Array) {
    this.width = Math.sqrt(samples.length * 2)
    if (!Number.isInteger(this.width) || !this.width) throw new Error('Invalid elevation grid')
  }

  at(p: Vector3) {
    const w = this.width, h = w / 2
    const u = (1.5 + Math.atan2(-p.z, p.x) / (Math.PI * 2)) * w - 0.5
    const v = Math.max(0, Math.min(h - 1, (0.5 - Math.asin(Math.min(1, Math.max(-1, p.y))) / Math.PI) * h - 0.5))
    const x = Math.floor(u) % w, right = (x + 1) % w, y = Math.floor(v) * w, below = Math.min(w * (h - 1), y + w)
    const fx = u - Math.floor(u), fy = v - Math.floor(v), a = this.samples
    return 0.002 * ((a[y + x]! * (1 - fx) + a[y + right]! * fx) * (1 - fy)
      + (a[below + x]! * (1 - fx) + a[below + right]! * fx) * fy)
  }
}

// Continuous, body-fixed 3D noise has neither a seam nor a pole singularity.
function hash(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1
}

const curve = (x: number) => x * x * (3 - 2 * x)
const mix = (a: number, b: number, f: number) => a + f * (b - a)
function layer(n: number, u: number, v: number) {
  return mix(mix(hash(n), hash(n + 1), u), mix(hash(n + 271), hash(n + 272), u), v)
}

function noise(p: Vector3, scale: number) {
  const x = p.x * scale, y = p.y * scale, z = p.z * scale
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), n = i + j * 271 + k * 132491
  const u = curve(x - i), v = curve(y - j)
  return mix(layer(n, u, v), layer(n + 132491, u, v), curve(z - k))
}

/** Centre-to-datum range at this latitude. Air pressure is referenced to the datum, not to mountaintops. */
export function datum(body: Body, p: Vector3) {
  const ratio = 1 - (body.flattening ?? 0)
  // The MESSENGER grid is measured from a sphere 1.1 km below Mercury's equatorial radius.
  return body.id === 'mercury' ? body.radius - 1.1 : body.radius / Math.sqrt(1 + p.y ** 2 * (1 / (ratio * ratio) - 1))
}

/** Centre-to-ground range in km. Both the landing sensors and the mesh use this function.
 * The short wavelengths supplement the measured regional relief with invented local terrain. */
export function groundRadius(body: Body, p: Vector3, heights?: Heights, spacing = 0) {
  const r = body.radius, base = datum(body, p)
  const height = heights?.at(p) ?? 0
  if (body.id === 'earth' && heights && !height) return base
  const hills = 0.65 + 0.45 * noise(p, r / 7)
  let detail = noise(p, r / 2.8) * 0.22
  if (spacing < 1) detail += noise(p, r / 0.49) * 0.045
  if (spacing < 0.24) detail += noise(p, r / 0.096) * 0.005
  if (spacing < 0.05) detail += noise(p, r / 0.022) * 0.00085
  if (spacing < 0.007) detail += noise(p, r / 0.004) * 0.00014
  if (spacing < 0.001) detail += noise(p, r / 0.00076) * 0.000023
  return base + height + detail * hills * (body.id === 'earth' ? Math.min(1, height * 5) : 1)
}
