import { IcosahedronGeometry, MathUtils, Vector3 } from 'three'
import { CHART, crags, landmarks, noise, rivers, rocks, terrain } from '../sim/shore.ts'

const { clamp, lerp, smoothstep } = MathUtils
const { abs, cos, floor, hypot, max, PI, sin, sqrt } = Math

/** Which way the glow of the sun lies, low over the lake. The shaders use the same. */
export const SUN = new Vector3(-0.3, 0.2, -0.93).normalize()

/**
 * Part of the ground. `bake` holds how much sky a corner sees, how much of the sun's glow, what it is made of (0 ground, half
 * ice, 1 crystal) and how far it has faded into the haze whatever the distance.
 */
export interface Shape {
  position: Float32Array<ArrayBuffer>
  normal: Int16Array<ArrayBuffer>
  bake: Uint8Array<ArrayBuffer>
  index: Uint32Array<ArrayBuffer>
  /** how much of the index is bare ground, which comes first */
  bare: number
}
/** Everything above the surface and everything below it. They meet in exactly the same corners along the shore. */
export interface Land { dry: Shape[]; wet: Shape[] }

class Builder {
  private readonly position: number[] = []
  private readonly normal: number[] = []
  private readonly bake: number[] = []
  private readonly ground: number[] = []
  private readonly things: number[] = []
  readonly known = new Map<number, number>()

  corner(x: number, y: number, z: number, n: ArrayLike<number>, sky: number, sun: number, kind = 0, veil = 0) {
    this.position.push(x, y, z)
    const scale = 32767 / max(1e-6, hypot(n[0]!, n[1]!, n[2]!))
    this.normal.push(n[0]! * scale, n[1]! * scale, n[2]! * scale, 0)
    for (const v of [sky, sun, kind, veil]) this.bake.push(255 * clamp(v, 0, 1))
    return this.position.length / 3 - 1
  }
  face(a: number, b: number, c: number) { this.ground.push(a, b, c) }
  solid(a: number, b: number, c: number) { this.things.push(a, b, c) }

  done(): Shape {
    return {
      position: new Float32Array(this.position), normal: new Int16Array(this.normal), bake: new Uint8Array(this.bake),
      index: new Uint32Array([...this.ground, ...this.things]), bare: this.ground.length,
    }
  }
}

const SIDE = 2 * CHART, ROW = SIDE + 1
const node = (i: number, j: number) => j * ROW + i

/** Heights on a lattice of one metre, worked out where something asks for them. */
class Lattice {
  private readonly y = new Float32Array(ROW * ROW).fill(NaN)
  at(i: number, j: number) {
    const k = node(i, j), y = this.y[k]!
    return y === y ? y : this.y[k] = terrain(i - CHART, j - CHART)
  }
  /** Between lattice points four metres apart. */
  near(x: number, z: number) {
    const u = clamp((x + CHART) / 4, 0, SIDE / 4 - 1e-3), v = clamp((z + CHART) / 4, 0, SIDE / 4 - 1e-3), i = floor(u) * 4, j = floor(v) * 4
    return lerp(lerp(this.at(i, j), this.at(i + 4, j), u % 1), lerp(this.at(i, j + 4), this.at(i + 4, j + 4), u % 1), v % 1)
  }
}

const rays = Array.from({ length: 8 }, (_, i) => {
  const a = i / 8 * 2 * PI, x = cos(a), z = sin(a)
  return { x, z, sunny: max(0, (x * SUN.x + z * SUN.z) / hypot(SUN.x, SUN.z)) ** 2 }
})
const SUNNY = rays.reduce((sum, r) => sum + r.sunny, 0)

/** How open a place is to the sky, and to the part of it where the sun glows. */
function openness(lattice: Lattice, x: number, y: number, z: number): [sky: number, sun: number] {
  let sky = 0, sun = 0
  for (const ray of rays) {
    let rise = 0
    for (const reach of [4, 9, 19, 40]) rise = max(rise, (lattice.near(x + ray.x * reach, z + ray.z * reach) - y) / reach)
    const open = 1 - rise / sqrt(1 + rise * rise)
    sky += open * open / 8
    sun += ray.sunny / SUNNY * (1 - smoothstep(rise, 0.12, 0.85))
  }
  return [sky, sun]
}

/** Squares from 32 m down to 1 m, finer where the ground bends, with neighbours that differ by one step at most. */
function mesh(lattice: Lattice, side: (x: number, z: number, wet: boolean) => Builder) {
  const sizes = new Uint8Array(SIDE * SIDE)
  const mark = (i: number, j: number, s: number) => { for (let k = 0; k < s; k++) sizes.fill(s, (j + k) * SIDE + i, (j + k) * SIDE + i + s) }
  const quarter = (i: number, j: number, s: number, each: (i: number, j: number, s: number) => void) => {
    const h = s / 2
    each(i, j, h); each(i + h, j, h); each(i, j + h, h); each(i + h, j + h, h)
  }
  const refine = (i: number, j: number, s: number) => {
    const x = i + s / 2 - CHART, z = j + s / 2 - CHART, y = terrain(x, z), r = hypot(x, z)
    const shore = abs(y) < 0.3 * s + 1, finest = r < 46 ? 1 : 2
    const loose = y < -4 ? 0.55 : shore ? lerp(0.13, 0.3, smoothstep(r, 150, 330)) : lerp(0.3, 1.8, smoothstep(r, 40, 260))
    let bend = 0
    if (s > finest && s <= 16) {
      const [a, b, c, d] = [lattice.at(i, j), lattice.at(i + s, j), lattice.at(i, j + s), lattice.at(i + s, j + s)], step = s >= 8 ? s / 4 : s / 2
      for (let v = 0; v <= s; v += step) for (let u = 0; u <= s; u += step) {
        bend = max(bend, abs(lattice.at(i + u, j + v) - lerp(lerp(a, b, u / s), lerp(c, d, u / s), v / s)))
      }
    }
    if (s > 16 || bend > loose) quarter(i, j, s, refine)
    else mark(i, j, s)
  }
  for (let j = 0; j < SIDE; j += 32) for (let i = 0; i < SIDE; i += 32) refine(i, j, 32)

  const size = (i: number, j: number) => i < 0 || j < 0 || i >= SIDE || j >= SIDE ? 32 : sizes[j * SIDE + i]!
  for (let calm = false; !calm;) {
    calm = true
    for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
      const s = sizes[j * SIDE + i]!
      if (i % s || j % s) continue
      for (const [x, z] of [[i - 1, j], [i + s, j], [i, j - 1], [i, j + s]] as const) {
        const other = size(x, z)
        if (other <= 2 * s || x < 0 || z < 0 || x >= SIDE || z >= SIDE) continue
        quarter(x - x % other, z - z % other, other, mark)
        calm = false
      }
    }
  }

  const faces: number[] = [], slopes = new Float32Array(ROW * ROW * 3)
  const add = (a: number, b: number, c: number) => {
    const [ax, az, bx, bz, cx, cz] = [a % ROW, floor(a / ROW), b % ROW, floor(b / ROW), c % ROW, floor(c / ROW)]
    const ay = lattice.at(ax, az), by = lattice.at(bx, bz) - ay, cy = lattice.at(cx, cz) - ay
    const n = [by * (cz - az) - (bz - az) * cy, (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * cy - by * (cx - ax)]
    for (const k of [a, b, c]) for (let q = 0; q < 3; q++) slopes[k * 3 + q]! += n[q]!
    faces.push(a, b, c)
  }
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
    const s = sizes[j * SIDE + i]!
    if (i % s || j % s) continue
    const h = s / 2, west = size(i - 1, j) < s, east = size(i + s, j) < s, north = size(i, j - 1) < s, south = size(i, j + s) < s
    const [a, b, c, d] = [node(i, j), node(i + s, j), node(i, j + s), node(i + s, j + s)]
    if (west || east || north || south) {
      const rim = [a, ...west ? [node(i, j + h)] : [], c, ...south ? [node(i + h, j + s)] : [], d, ...east ? [node(i + s, j + h)] : [], b, ...north ? [node(i + h, j)] : []]
      const mid = node(i + h, j + h)
      for (const [k, corner] of rim.entries()) add(mid, corner, rim[(k + 1) % rim.length]!)
    } else {
      const y = (k: number) => lattice.at(k % ROW, floor(k / ROW))
      // fold along the flatter diagonal
      if (abs(y(a) - y(d)) < abs(y(b) - y(c))) { add(a, c, d); add(a, d, b) } else { add(a, c, b); add(b, c, d) }
    }
  }

  const light = new Map<number, [number, number]>()
  const lit = (k: number) => {
    let l = light.get(k)
    if (!l) light.set(k, l = openness(lattice, k % ROW - CHART, lattice.at(k % ROW, floor(k / ROW)), floor(k / ROW) - CHART))
    return l
  }
  const place = (b: Builder, k: number) => {
    let at = b.known.get(k)
    if (at === undefined) {
      const i = k % ROW, j = floor(k / ROW)
      b.known.set(k, at = b.corner(i - CHART, lattice.at(i, j), j - CHART, slopes.subarray(k * 3, k * 3 + 3), ...lit(k)))
    }
    return at
  }
  /** Where the side from a to b meets the surface. */
  const cut = (b: Builder, from: number, to: number) => {
    const [p, q] = from < to ? [from, to] : [to, from], key = -(p * ROW * 2 + q - p) - 1
    let at = b.known.get(key)
    if (at === undefined) {
      const [pi, pj, qi, qj] = [p % ROW, floor(p / ROW), q % ROW, floor(q / ROW)], y = lattice.at(pi, pj), t = y / (y - lattice.at(qi, qj))
      const l = lit(p), m = lit(q)
      b.known.set(key, at = b.corner(lerp(pi, qi, t) - CHART, 0, lerp(pj, qj, t) - CHART, [0, 1, 2].map(n => lerp(slopes[p * 3 + n]!, slopes[q * 3 + n]!, t)), lerp(l[0], m[0], t), lerp(l[1], m[1], t)))
    }
    return at
  }
  for (let f = 0; f < faces.length; f += 3) {
    const corners = [faces[f]!, faces[f + 1]!, faces[f + 2]!], ys = corners.map(k => lattice.at(k % ROW, floor(k / ROW)))
    const x = corners.reduce((sum, k) => sum + k % ROW, 0) / 3 - CHART, z = corners.reduce((sum, k) => sum + floor(k / ROW), 0) / 3 - CHART
    for (const wet of [false, true]) {
      if (!ys.some(y => wet ? y < 0 : y >= 0)) continue
      const b = side(x, z, wet), kept: number[] = []
      for (let k = 0; k < 3; k++) {
        const n = (k + 1) % 3
        if (wet === ys[k]! < 0) kept.push(place(b, corners[k]!))
        if (ys[k]! < 0 !== ys[n]! < 0) kept.push(cut(b, corners[k]!, corners[n]!))
      }
      for (let k = 2; k < kept.length; k++) b.face(kept[0]!, kept[k - 1]!, kept[k]!)
    }
  }
}

/** A ball with shared corners. */
function ball(detail: number) {
  const at = new IcosahedronGeometry(1, detail).getAttribute('position'), points: number[][] = [], index: number[] = [], known = new Map<string, number>()
  for (let i = 0; i < at.count; i++) {
    const p = [at.getX(i), at.getY(i), at.getZ(i)], key = p.map(v => v.toFixed(4)).join()
    if (!known.has(key)) known.set(key, points.push(p) - 1)
    index.push(known.get(key)!)
  }
  return { points, index }
}
const balls = [0, 1, 2, 3].map(ball)

/** Corners of one solid thing, joined by triangles, with smooth or flat sides. One in the way of the surface can be cut there. */
function solid(b: Builder, points: number[][], index: number[], light: (p: number[]) => [number, number], kind: number, flat = false, wet?: boolean) {
  const normals = points.map(() => [0, 0, 0]), faces: number[][] = []
  for (let i = 0; i < index.length; i += 3) {
    const [p, q, r] = [points[index[i]!]!, points[index[i + 1]!]!, points[index[i + 2]!]!]
    const [ux, uy, uz, vx, vy, vz] = [q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!, r[0]! - p[0]!, r[1]! - p[1]!, r[2]! - p[2]!]
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    faces.push(n)
    for (let k = 0; k < 3; k++) for (let q = 0; q < 3; q++) normals[index[i + k]!]![q]! += n[q]!
  }
  if (flat) for (let i = 0; i < index.length; i += 3) {
    const [p, q, r] = [0, 1, 2].map(k => { const v = points[index[i + k]!]!; return b.corner(v[0]!, v[1]!, v[2]!, faces[i / 3]!, ...light(v), kind) }) as [number, number, number]
    b.solid(p, q, r)
  } else {
    const at = points.map((p, i) => b.corner(p[0]!, p[1]!, p[2]!, normals[i]!, ...light(p), kind))
    for (let i = 0; i < index.length; i += 3) {
      const corners = [index[i]!, index[i + 1]!, index[i + 2]!], kept: number[] = []
      for (let k = 0; k < 3; k++) {
        const [f, t] = [corners[k]!, corners[(k + 1) % 3]!], [p, q] = [points[f]!, points[t]!]
        if (wet === undefined || wet === p[1]! < 0) kept.push(at[f]!)
        if (wet === undefined || p[1]! < 0 === q[1]! < 0) continue
        const u = p[1]! / (p[1]! - q[1]!), cut = p.map((v, n) => lerp(v, q[n]!, u))
        kept.push(b.corner(cut[0]!, 0, cut[2]!, normals[f]!, ...light(cut), kind))
      }
      for (let k = 2; k < kept.length; k++) b.solid(kept[0]!, kept[k - 1]!, kept[k]!)
    }
  }
}

export function build(): Land {
  const lattice = new Lattice()
  // Nine parts, so that most of what lies behind the pilot is not drawn. The far ranges are a part of their own.
  const parts = () => Array.from({ length: 9 }, () => new Builder()), dry = parts(), wet = parts(), ranges = new Builder()
  const third = (v: number) => clamp(floor((v + CHART) / SIDE * 3), 0, 2)
  const side = (x: number, z: number, below: boolean) => (below ? wet : dry)[third(x) + 3 * third(z)]!
  mesh(lattice, side)

  let seed = 90127
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const boulder = (x: number, y: number, z: number, size: number, tall: number, detail: number) => {
    const [sky, sun] = openness(lattice, x, y + 0.3, z), { points, index } = balls[detail]!
    const turn = random() * 6.3, long = 1 + 0.45 * random(), lean = 0.5 * (random() - 0.5), rough = 0.2 + 0.2 * random(), odd = random() * 90
    const shaped = points.map(([a, b, c]) => {
      // chipped faces on a worn block
      const swell = 1 + rough * noise(a! * 1.3 + odd, c! * 1.3 + b! * 1.7) - 0.34 * rough * abs(noise(a! * 3.1 + b! * 2 + odd, c! * 3.1 - b! * 2))
      const u = a! * swell * long, v = c! * swell / long, up = (b! + lean * a!) * swell
      return [x + size * (u * cos(turn) - v * sin(turn)), y + tall * (up * (up > 0 ? 1 : 0.4) - 0.04), z + size * (u * sin(turn) + v * cos(turn))]
    })
    const shade = (p: number[]): [number, number] => { const lift = smoothstep((p[1]! - y) / tall, -0.1, 0.75); return [sky * (0.3 + 0.7 * lift), sun * (0.35 + 0.65 * lift)] }
    // One that breaks the surface is cut there, as the ground is, or its foot would hide what the lake mirrors.
    const low = Math.min(...shaped.map(p => p[1]!)), high = max(...shaped.map(p => p[1]!)), cut = low < 0 && high > 0
    for (const wet of [false, true]) if (wet ? low < 0 && y < 0 : high > 0) solid(side(x, z, wet), shaped, index, shade, 0.5, false, cut ? wet : undefined)
  }

  for (const { x, y, z, size, tall, crystal } of rocks) {
    if (!crystal) { boulder(x, y, z, size, tall, size > 1.5 ? 3 : 2); continue }
    const b = side(x, z, true)
    for (let i = 0; i < 7; i++) {
      const lean = i ? 0.16 + 0.55 * random() : 0.06, a = i * 0.9 + random(), long = i ? tall * (0.3 + 0.45 * random()) : tall, wide = size * (i ? 0.34 + 0.24 * random() : 0.56)
      const points: number[][] = [], index: number[] = [], axis = new Vector3(lean * cos(a), 1, lean * sin(a)).normalize()
      const across = new Vector3(0, 0, 1).cross(axis).normalize(), other = new Vector3().crossVectors(axis, across)
      for (const [up, r] of [[-0.3, 1], [long * (0.82 + 0.1 * random()), 0.78]] as const) for (let k = 0; k < 6; k++) {
        const t = k / 3 * PI + a, w = wide * r
        points.push([x, y, z].map((v, n) => v + axis.getComponent(n) * up + w * (cos(t) * across.getComponent(n) + sin(t) * other.getComponent(n)) + (n === 1 ? 0 : 0.3 * size * (n ? sin(a) : cos(a)))))
      }
      points.push([x + axis.x * long + 0.3 * size * cos(a), y + axis.y * long, z + axis.z * long + 0.3 * size * sin(a)])
      for (let k = 0; k < 6; k++) {
        const n = (k + 1) % 6
        index.push(k, n, k + 6, k + 6, n, n + 6, k + 6, n + 6, 12)
      }
      // sunken light: brighter towards the tip
      solid(b, points, index, p => [smoothstep(p[1]! - y, -0.5, tall), 1], 1, true)
    }
  }

  // Rounded cobbles of ice lie on the beach, the bars of the river and the bed.
  const cobble = (x: number, z: number, size: number) => boulder(x, terrain(x, z), z, size, size * (0.5 + 0.35 * random()), size > 0.42 ? 1 : 0)
  for (let i = 0; i < 430; i++) {
    const a = random() * 2 * PI, r = 3.5 + 34 * random() ** 0.8, x = r * cos(a), z = r * sin(a) - 4
    if (noise(x / 5, z / 5) < -0.25 || z > 8 || abs(x) < 2.4 || terrain(x, z) < -1) continue
    cobble(x, z, 0.06 + 0.3 * random() ** 4)
  }
  for (const { points } of rivers) for (let i = 0; i < 230; i++) {
    const p = points[floor(random() * points.length)]!, x = p[0]! + 30 * (random() - 0.5), z = p[1]! + 30 * (random() - 0.5), y = terrain(x, z)
    if (y > -0.3 && y < 1.5) cobble(x, z, 0.09 + 0.55 * random() ** 3)
  }
  for (let i = 0; i < 950; i++) {
    const a = random() * 2 * PI, r = 95 * random() ** 0.7, x = r * cos(a), z = -76 + r * sin(a)
    if (noise(x / 13 + 4, z / 13) > -0.15 && terrain(x, z) < -1) cobble(x, z, 0.15 + 0.75 * random() ** 3)
  }

  // The arch: a bed that the river has undercut, with its feet deep in both walls.
  {
    const [ax, az] = landmarks.arch, points: number[][] = [], index: number[] = [], around = 12, long = 26
    for (let i = 0; i <= long; i++) for (let k = 0; k < around; k++) {
      const u = 2 * i / long - 1, t = k / around * 2 * PI, thick = (1.5 + 2.6 * u * u) * (1 + 0.3 * noise(u * 6, sin(t) * 1.4 + 9) + 0.16 * noise(u * 14, cos(t) * 3))
      points.push([ax + 1 + 24 * u, 16.4 - 6 * u * u + thick * 0.8 * sin(t) + 0.5 * noise(u * 4, 3), az + 5 * u + thick * 1.5 * cos(t) + 2 * noise(u * 2, 7)])
      if (i < long) {
        const at = i * around + k, on = i * around + (k + 1) % around
        index.push(at, at + around, on, on, at + around, on + around)
      }
    }
    solid(side(ax, az, false), points, index, () => [0.6, 0.5], 0)
  }

  // Ranges beyond the chart, already half lost in the haze.
  for (const [layer, [radius, high, veil]] of ([[455, 62, 0.8], [640, 100, 0.89], [960, 165, 0.945]] as const).entries()) for (let i = 0; i < 320; i++) {
    const [p, q] = [i, i + 1].map(k => {
      const a = k / 160 * PI, x = radius * cos(a), z = radius * sin(a), open = smoothstep(cos(a + PI / 2 + 0.12), 0.35, 0.8)
      const crest = crags(k / 11 + layer * 17, layer * 5) ** 2 * (0.7 + 0.5 * noise(k / 29, layer * 9 + 2)) - 0.12
      const y = max(-1, high * crest * (1 - open * (layer < 2 ? 1.6 : 0.72)))
      return [ranges.corner(x, -1, z, [-cos(a), 0.4, -sin(a)], 1, 1, 0, veil), ranges.corner(x, y, z, [-cos(a), 0.4, -sin(a)], 1, 1, 0, veil)]
    }) as [[number, number], [number, number]]
    ranges.solid(p[0], q[0], p[1])
    ranges.solid(q[0], q[1], p[1])
  }
  const done = (all: Builder[]) => all.map(b => b.done()).filter(s => s.index.length)
  return { dry: done([...dry, ranges]), wet: done(wet) }
}
