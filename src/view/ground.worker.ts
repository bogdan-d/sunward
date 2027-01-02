import { Matrix4, Vector3 } from 'three'
import type { Body } from '../data/bodies.ts'
import { type Made, madeOf } from '../sim/creation.ts'
import { groundRadius, hasSea, Heights, submerged } from '../sim/elevation.ts'
import { fieldSites } from '../sim/expeditions.ts'
import { topography, type MapSurvey } from './topography.ts'

export interface Survey {
  body: Body
  up: number[]
  altitude: number
  segments: number
  rings: number
  samples?: Int16Array | null
}

export interface Patch {
  anchor: number[]
  position: Float32Array<ArrayBuffer>
  normal: Float32Array<ArrayBuffer>
  stones: Float32Array<ArrayBuffer>
  plants?: Float32Array<ArrayBuffer>
  /** where there is water, or for an invented world how high its ground is in km, also below the sea */
  ocean?: Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer>
}

let heights: Heights | undefined

// Earth's samples are non-negative. Heights.at is zero where all four corners of a cell
// are zero. Bake that test once per map so the shoreline never follows the moving rings.
function oceanMask(samples: Int16Array) {
  const width = Math.sqrt(samples.length * 2)
  const mask = new Uint8Array(samples.length)
  for (let row = 0; row < samples.length; row += width) {
    const below = Math.min(row + width, samples.length - width)
    for (let x = 0; x < width; x++) {
      const right = (x + 1) % width
      if (!samples[row + x] && !samples[row + right] && !samples[below + x] && !samples[below + right]) mask[row + x] = 255
    }
  }
  return mask
}

function depths(samples: Int16Array) {
  const km = new Float32Array(samples.length)
  for (let i = 0; i < km.length; i++) km[i] = samples[i]! * 0.002
  return km
}

// Seed stones by geographic cell, then rest them on the actual triangles of the current level of detail.
function scatter(data: Survey, up: Vector3, east: Vector3, south: Vector3, position: Float32Array, inner: number, spacing: number, flora?: Made['plants']) {
  const { body, segments, altitude } = data, r = body.radius, km = (body.world?.rise ?? 1) * r
  const matrices: number[] = []
  // Keep the procedural stones out of the landing hardware and cave entrances.
  const sites = fieldSites(body.id).filter(site => up.distanceTo(site.local) * r < .45)
  const lat = Math.asin(up.y), lon = Math.atan2(up.z, up.x)
  const p = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3()
  const x = new Vector3(), y = new Vector3(), z = new Vector3(), m = new Matrix4()
  const index = (j: number, i: number) => j ? 3 * (1 + (j - 1) * segments + i % segments) : 0
  for (const cell of flora ? [0.0045, 0.021] : [0.002, 0.008, 0.032]) {
    const reach = 13 * cell
    if (altitude > reach) continue
    const row = Math.floor(lat * r / cell)
    for (let j = row - 13; j <= row + 13; j++) {
      const count = Math.max(1, Math.round(2 * Math.PI * r * Math.cos((j + 0.5) * cell / r) / cell))
      const column = Math.floor(lon * count / (2 * Math.PI))
      for (let i = column - 13; i < column - 13 + Math.min(count, 27); i++) {
        let seed = Math.imul((i % count + count) % count, 73856093) ^ Math.imul(j, 19349663) ^ (flora ? 0x3c6ef372 : 0)
        const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
        if (random() < 0.37) continue
        const phi = (j + random()) * cell / r, theta = (i + random()) * 2 * Math.PI / count
        p.set(Math.cos(phi) * Math.cos(theta), Math.sin(phi), Math.cos(phi) * Math.sin(theta))
        const d = p.distanceTo(up) * r, range = Math.hypot(d, altitude)
        if (range >= reach || submerged(body, p, heights)) continue
        if (sites.length && sites.some(site => site.local.distanceToSquared(p) * r * r < .014 ** 2)) continue
        if (flora && random() > flora.share(p.x, p.y, p.z, (heights?.at(p) ?? 0) / km)) continue
        const ring = Math.asinh(d / inner) / spacing, spoke = (1 + Math.atan2(p.dot(south), p.dot(east)) / (2 * Math.PI)) * segments
        const k = Math.floor(ring), h = Math.floor(spoke), u = ring - k, v = spoke - h
        a.fromArray(position, index(k, h))
        b.fromArray(position, u > v ? index(k + 1, h) : index(k, h + 1))
        c.fromArray(position, index(k + 1, h + 1))
        p.copy(a).multiplyScalar(1 - Math.max(u, v)).addScaledVector(b, Math.abs(u - v)).addScaledVector(c, Math.min(u, v))
        y.crossVectors(b.sub(a), c.sub(a)).normalize()
        if (y.dot(up) < 0) y.negate()
        if (y.dot(up) < 0.5) y.copy(up)
        if (flora) {
          // Nothing holds on to a cliff, and everything grows straight up.
          if (y.dot(up) < 0.86) continue
          y.copy(up)
        }
        x.copy(east).applyAxisAngle(y, random() * Math.PI * 2)
        z.crossVectors(x, y).normalize()
        x.crossVectors(y, z)
        const size = cell * (flora ? 0.16 + 0.42 * random() ** 2 : 0.012 + 0.075 * random() ** 3) * Math.min(1, 4 * (1 - range / reach))
        m.makeBasis(x, y, z).setPosition(p)
        if (flora) m.scale(a.set(size * (0.8 + 0.5 * random()), size, size * (0.8 + 0.5 * random())))
        else m.scale(a.set(size, size * (0.4 + random() * 0.6), size * (0.6 + random() * 0.6)))
        m.toArray(matrices, matrices.length)
      }
    }
  }
  return new Float32Array(matrices)
}

/** Concentric spherical rings extend past the horizon. Keep metre-scale heights precise by
 * subtracting a nearby surface point in double precision before writing the vertex buffer. */
addEventListener('message', ({ data }: MessageEvent<Survey | MapSurvey>) => {
  if ('span' in data) {
    const relief = topography(data, heights)
    postMessage(relief, { transfer: [relief.pixels.buffer] })
    return
  }
  const { body, altitude, segments, rings, samples } = data
  if (samples !== undefined) heights = samples ? new Heights(samples) : undefined
  const up = new Vector3().fromArray(data.up)
  const east = new Vector3(0, 1, 0).cross(up)
  if (east.lengthSq() < 1e-12) east.set(1, 0, 0)
  east.normalize()
  const south = east.clone().cross(up)
  const anchor = up.clone().multiplyScalar(groundRadius(body, up, heights))
  const position = new Float32Array((rings * segments + 1) * 3)
  const normal = new Float32Array(position.length)
  const spokes = Array.from({ length: segments }, (_, i) => {
    const a = i * 2 * Math.PI / segments
    return east.clone().multiplyScalar(Math.cos(a)).addScaledVector(south, Math.sin(a))
  })
  const r = body.radius
  const extent = 1.45 * r * Math.acos(r / (r + altitude + 20))
  const inner = Math.max(0.002, altitude * 0.6)
  const spacing = Math.asinh(extent / inner) / rings
  const p = new Vector3(), q = new Vector3(), edge = new Vector3()
  up.toArray(normal, 0)
  for (let ring = 1; ring <= rings; ring++) {
    const d = inner * Math.sinh(spacing * ring)
    const a = Math.cos(d / r), b = Math.sin(d / r)
    for (let i = 0; i < segments; i++) {
      p.copy(up).multiplyScalar(a).addScaledVector(spokes[i]!, b)
      const radius = groundRadius(body, p, heights, d * 2 * Math.PI / segments)
      p.multiplyScalar(radius).sub(anchor).toArray(position, 3 * (1 + (ring - 1) * segments + i))
    }
  }
  for (let ring = 0; ring < rings; ring++) {
    const first = 1 + ring * segments
    for (let i = 0; i < segments; i++) {
      const here = first + i, a = first + (i + segments - 1) % segments, b = first + (i + 1) % segments
      edge.fromArray(position, 3 * b).sub(q.fromArray(position, 3 * a))
      p.fromArray(position, 3 * (ring === rings - 1 ? here : here + segments))
      p.sub(q.fromArray(position, ring ? 3 * (here - segments) : 0))
      edge.cross(p).normalize().toArray(normal, 3 * here)
    }
  }
  const stones = scatter(data, up, east, south, position, inner, spacing)
  const flora = body.world && madeOf(body.world).plants, plants = flora && altitude < 0.27 ? scatter(data, up, east, south, position, inner, spacing, flora) : undefined
  const ocean = !samples ? undefined : body.id === 'earth' ? oceanMask(samples) : body.world && hasSea(body) ? depths(samples) : undefined
  const transfer = [position.buffer, normal.buffer, stones.buffer]
  if (ocean) transfer.push(ocean.buffer)
  if (plants) transfer.push(plants.buffer)
  postMessage({ anchor: anchor.toArray(), position, normal, stones, plants, ocean } satisfies Patch, { transfer })
})
