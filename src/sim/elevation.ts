import type { Vector3 } from 'three'
import type { Body, BodyId } from '../data/bodies.ts'
import { LOOKS } from '../data/looks.ts'
import { madeOf } from './creation.ts'
import type { State } from './world.ts'

/** Only catalogue worlds with a solid, approximately ellipsoidal surface. */
export function landable({ body, exists }: State) {
  // An invented world is as solid as it was made, and the hull bears a crust that is still hot.
  if (body.world) return !!(exists && body.gm && !body.remnant && madeOf(body.world).solid && (body.temperature ?? 0) < Math.max(2000, 1.4 * (body.world.warm?.kelvin ?? 0)))
  // Other systems borrow the looks of our worlds, and the ground of any that is solid is made up.
  const look = LOOKS[body.system ? body.template ?? body.id : body.id]
  return !!(exists && body.gm && !body.remnant && !look?.shape && (look?.shader === 'rock' || look?.shader === 'earth' || look?.surface)
    && (body.temperature ?? 0) < 1500)
}

/** The same north-up, east-positive, centred longitude convention as the orbital maps.
 * Each sample covers a cell, so longitude ±180° lies between the first and last columns. */
export class Heights {
  private readonly width: number
  private readonly north: number
  private readonly south: number
  constructor(readonly samples: Int16Array) {
    this.width = Math.sqrt(samples.length * 2)
    if (!Number.isInteger(this.width) || !this.width || this.width % 2) throw new Error('Invalid elevation grid')
    // Each end of a cylindrical grid converges to a single point. Do not leave a cliff at the pole.
    const mean = (row: Int16Array) => row.reduce((sum, h) => sum + h, 0) / this.width
    this.north = mean(samples.subarray(0, this.width))
    this.south = mean(samples.subarray(-this.width))
  }

  at(p: Vector3) {
    const w = this.width, h = w / 2
    const u = (1.5 + Math.atan2(-p.z, p.x) / (Math.PI * 2)) * w - 0.5
    const row = (0.5 - Math.asin(Math.min(1, Math.max(-1, p.y))) / Math.PI) * h - 0.5
    const v = Math.max(0, Math.min(h - 1, row))
    const x = Math.floor(u) % w, right = (x + 1) % w, y = Math.floor(v) * w, below = Math.min(w * (h - 1), y + w)
    const fx = u - Math.floor(u), fy = v - Math.floor(v), a = this.samples
    const value = (a[y + x]! * (1 - fx) + a[y + right]! * fx) * (1 - fy)
      + (a[below + x]! * (1 - fx) + a[below + right]! * fx) * fy
    // Longitude cells shrink to zero width. Fade their gradient too, or adjacent pads can see wildly different slopes.
    return 0.002 * (row === v ? value : mix(value, row < 0 ? this.north : this.south, curve(2 * Math.abs(row - v))))
  }
}

/** Where water stands open. On Earth heights end at the shore, and on invented worlds they go on below it. */
export const hasSea = (b: Body) => b.id === 'earth' || !!b.world && madeOf(b.world).sea
/** Too close to open water to land. The ice of a frozen sea stands high enough above it. */
export const shore = (b: Body, height: number) => hasSea(b) && height < (b.world ? 0.005 : 0.02)
export function submerged(b: Body, p: Vector3, heights?: Heights) {
  if (!heights || !hasSea(b)) return false
  const height = heights.at(p)
  return b.world ? height <= 0 : height === 0
}

/** Keeps the details of one invented world from being those of the next. */
let salt = 0
// Continuous, body-fixed 3D noise has neither a seam nor a pole singularity.
function hash(n: number) {
  n += salt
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

const step = (a: number, b: number, x: number) => curve(Math.min(1, Math.max(0, (x - a) / (b - a))))

export function groundKind(id: BodyId) {
  switch (id) {
    case 'io': case 'venus': return 'volcanic'
    case 'mercury': case 'moon': case 'mars': case 'earth': case 'ceres': return 'rock'
    default: return 'ice'
  }
}

/** Scatter bowls in 3D cells, projecting each centre onto the local tangent plane. Even the widest
 * ejecta apron fits inside its cell, so no search of neighbouring cells or seam fixes are needed. */
function crater(p: Vector3, r: number, size: number, spacing: number, volcanic: boolean) {
  if (spacing >= size * 0.15) return 0
  const x = p.x * r / size, y = p.y * r / size, z = p.z * r / size
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z)
  const n = Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)
  const a = x - i - 0.5 + 0.1 * hash(n), b = y - j - 0.5 + 0.1 * hash(n + 51), c = z - k - 0.5 + 0.1 * hash(n + 81)
  const d2 = a * a + b * b + c * c
  if (d2 >= 0.16) return 0
  const off = a * p.x + b * p.y + c * p.z
  const radius = 0.164 + 0.052 * hash(n + 121)
  const d = Math.sqrt(Math.max(0, d2 - off * off)) / radius
  if (d > 1.4 || Math.abs(off) > 0.22) return 0
  const scale = size * radius * (1 - step(0.06, 0.22, Math.abs(off))) * (1 - step(0.04, 0.15, spacing / size))
  if (volcanic) return scale * (0.4 * (1 - step(0.18, 1.4, d)) - 0.13 * (1 - step(0, 0.3, d)))
  const bowl = 0.23 * (step(0.23, 1, d) - 1)
  const rim = 0.058 * (1 - step(0, d < 1 ? 0.22 : 0.4, Math.abs(d - 1)))
  const peak = size > 1 ? 0.063 * (1 - step(0, 0.25, d)) : 0
  return scale * (bowl + rim + peak)
}

/** Centre-to-datum range at this latitude. Air pressure is referenced to the datum, not to mountaintops. */
export function datum(body: Body, p: Vector3) {
  const ratio = 1 - (body.flattening ?? 0)
  // The MESSENGER grid is measured from a sphere 1.1 km below Mercury's equatorial radius.
  return body.id === 'mercury' ? body.radius - 1.1 : body.radius / Math.sqrt(1 + p.y ** 2 * (1 / (ratio * ratio) - 1))
}

/** Long dunes across the wind, in km: a gentle side and a steep one. They come and go over a few kilometres. */
function dunes(p: Vector3, r: number, seed: number) {
  const cover = step(-0.15, 0.35, noise(p, r / 2.9))
  if (!cover) return 0
  const a = seed % 628 / 100, wind = (p.x * Math.cos(a) + p.y * 0.5 + p.z * Math.sin(a)) * r
  const x = wind / 0.17 + 1.7 * noise(p, r / 0.62) + 0.5 * noise(p, r / 0.14), t = x - Math.floor(x)
  return cover * 0.011 * (t < 0.72 ? curve(t / 0.72) : 1 - curve((t - 0.72) / 0.28))
}

/** Centre-to-ground range in km. Both the landing sensors and the mesh use this function.
 * The short wavelengths supplement the measured regional relief with invented local terrain. */
export function groundRadius(body: Body, p: Vector3, heights?: Heights, spacing = 0) {
  const r = body.radius, base = datum(body, p)
  const height = heights?.at(p) ?? 0, sea = hasSea(body), { world } = body
  if (sea && heights && (world ? height <= 0 : !height)) return base
  salt = world?.seed ?? 0
  const coast = sea ? Math.min(1, height * 5) : 1
  if (!coast || spacing >= 6) return base + height
  const kind = groundKind(body.template ?? body.id), ice = kind === 'ice', volcanic = kind === 'volcanic'
  const province = noise(p, r / 11)
  const hills = 0.55 + 0.4 * province
  // Fold belts with a steep scarp on one side and a branching valley along the fracture.
  const fold = noise(p, r / 3.8) + 0.09 * noise(p, r / 0.94)
  const ridge = (1 - Math.min(1, Math.abs(fold))) ** 3
  const mountain = ridge * step(-0.2, 0.65, province) * 1.1
  const cliff = step(-0.045, 0.052, fold - 0.29) * (ice ? 0.105 : 0.18)
  const valley = (1 - step(0.015, ice ? 0.064 : 0.16, Math.abs(fold + 0.29))) * (ice ? 0.06 : 0.19)
  // Surveyed worlds already contain their large landforms. Leave their measured slopes dominant.
  const relief = (mountain + cliff - valley - 0.08) * (heights ? 0.14 : 1)
  let detail = (relief + fold * (heights ? 0.13 : 0.21)) * (1 - step(1, 6, spacing))
  if (!sea) {
    const basins = (heights ? 0 : crater(p, r, 13, spacing, volcanic)) + crater(p, r, 1.55, spacing, volcanic)
    const pits = crater(p, r, 0.226, spacing, false) + crater(p, r, 0.036, spacing, false)
    detail += (basins + pits) * (ice ? 0.52 : 1)
  }
  if (world && spacing < 0.06 && madeOf(world).sand) detail += dunes(p, r, world.seed) * (1 - step(0.02, 0.06, spacing))
  if (spacing < 0.5) {
    const fault = noise(p, r / 0.47)
    const ledge = ice ? 0.012 * step(0.06, 0.01, Math.abs(fault)) : 0.008 * step(-0.11, 0.06, fault)
    detail += hills * (fault * 0.05 + ledge) * (1 - step(0.1, 0.5, spacing))
  }
  if (spacing < 0.15) detail += hills * noise(p, r / 0.096) * 0.006 * (1 - step(0.03, 0.15, spacing))
  if (spacing < 0.04) detail += hills * noise(p, r / 0.022) * 0.001 * (1 - step(0.006, 0.04, spacing))
  if (spacing < 0.007) detail += hills * noise(p, r / 0.004) * 0.00015 * (1 - step(0.001, 0.007, spacing))
  if (spacing < 0.001) detail += hills * noise(p, r / 0.00076) * 0.000024 * (1 - step(0.0002, 0.001, spacing))
  return base + height + detail * coast
}
