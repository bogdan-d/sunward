import { MathUtils } from 'three'

const { lerp, smoothstep } = MathUtils
const { abs, cos, exp, hypot, max, min, PI, sin, sqrt } = Math

/** Half the width of the charted square around the landing site, in metres. The hills at its edge close the view. */
export const CHART = 384

/** Places worth a stop, as x and z in metres. North is -z. */
export const landmarks = {
  /** the arch the submersible starts under, with the station behind it */
  dock: [0, 9],
  /** the lamp at the end of the pier */
  beacon: [17, -31],
  /** a bright crust that the lake left on the bank as it dried */
  crust: [-24, -7],
  /** the river enters the lake between two cliffs */
  mouth: [86, -51],
  /** an arch of ice spans the river */
  arch: [151, -14],
  /** a pool where the river divides */
  fork: [139, 21],
  /** the west and north branches end at a small beach in a closed canyon */
  spring: [71, 131], gorge: [257, -96],
  /** nitrogen comes out of solution at the bottom of the lake and rises to the surface */
  seep: [30, -101],
  /** tall crystals on the floor of the basin */
  garden: [-27, -109],
  island: [58, -178],
} as const satisfies Record<string, readonly [x: number, z: number]>

const [GX, GZ] = [cos, sin].map(f => Array.from({ length: 16 }, (_, i) => f((i + 0.5) * PI / 8))) as [number[], number[]]

function corner(i: number, j: number, x: number, z: number) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263)
  h = Math.imul(h ^ h >>> 13, 1274126177)
  const turn = (h ^ h >>> 15) >>> 28
  return GX[turn]! * x + GZ[turn]! * z
}

/** Smooth noise, about -1..1. */
export function noise(x: number, z: number) {
  const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j
  const u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b)
  return 1.5 * lerp(lerp(corner(i, j, a, b), corner(i + 1, j, a - 1, b), u), lerp(corner(i, j + 1, a, b - 1), corner(i + 1, j + 1, a - 1, b - 1), u), v)
}

/** Sharp crests, 0..1. */
export const crags = (x: number, z: number) => 1 - (abs(noise(x, z)) * 0.6 + abs(noise(x * 2.1 + 7, z * 2.1)) * 0.28 + abs(noise(x * 4.3, z * 4.3 + 5)) * 0.12)

type Channel = { points: number[][]; wide: [mouth: number, head: number]; deep: [mouth: number, head: number]; box: number[] }

/** A winding course through a few points, in steps of about 5 m. */
function course(through: [number, number][], wide: Channel['wide'], deep: Channel['deep']): Channel {
  const points: number[][] = []
  const at = (i: number) => through[MathUtils.clamp(i, 0, through.length - 1)]!
  for (let i = 0; i < through.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], steps = Math.ceil(hypot(c[0] - b[0], c[1] - b[1]) / 5)
    for (let k = 0; k < steps; k++) points.push([0, 1].map(n => spline(a[n]!, b[n]!, c[n]!, d[n]!, k / steps)))
  }
  points.push([...through.at(-1)!])
  const xs = points.map(p => p[0]!), zs = points.map(p => p[1]!)
  return { points, wide, deep, box: [min(...xs), max(...xs), min(...zs), max(...zs)] }
}

const spline = (a: number, b: number, c: number, d: number, t: number) =>
  b + t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))) / 2

export const rivers = [
  course([[62, -62], [86, -51], [106, -28], [132, -36], [151, -14], [139, 21], [163, 45], [196, 39], [222, 66], [252, 60], [284, 86]], [9.5, 5], [-5, 0.5]),
  course([[132, -36], [156, -54], [181, -48], [203, -73], [232, -70], [257, -96]], [6.6, 4.6], [-4, 0.5]),
  course([[139, 21], [116, 39], [119, 66], [91, 83], [97, 112], [71, 131]], [6.6, 4.6], [-3.8, 0.5]),
]
/** How far from a river its canyon still shapes the land, in metres. */
const REACH = 90
/** The river cut this when the lake was lower. */
const drowned = course([[86, -51], [62, -62], [46, -58], [31, -74], [10, -84]], [7, 7], [0, 0])

/** How far a place is from the middle of a channel, and how far up the channel that is, 0..1. */
function along({ points, box }: Channel, x: number, z: number, reach: number): [distance: number, up: number] {
  if (x < box[0]! - reach || x > box[1]! + reach || z < box[2]! - reach || z > box[3]! + reach) return [Infinity, 0]
  let best = Infinity, up = 0
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1] as [number, number], [bx, bz] = points[i] as [number, number], dx = bx - ax, dz = bz - az
    const t = MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
    const d = (x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2
    if (d < best) { best = d; up = (i - 1 + t) / (points.length - 1) }
  }
  return [sqrt(best), up]
}

function ellipse(x: number, z: number, rx: number, rz: number) {
  const k = hypot(x / rx, z / rz)
  return k * (1 - k) / max(1e-4, hypot(x / rx ** 2, z / rz ** 2))
}

const islands = [[58, -178, 23], [-88, -164, 14], [-47, -57, 4.5], [-39, -50, 2.4], [-54, -66, 3], [98, -128, 8], [-18, -232, 17]] as const

/** How far out on the lake a place is, in metres. Negative ashore. */
function offshore(x: number, z: number) {
  const jagged = smoothstep(hypot(x, z + 6), 15, 62)
  const px = x + jagged * 12 * noise(x / 37 + 3, z / 37), pz = z + jagged * 12 * noise(x / 37, z / 37 - 9)
  let c = ellipse(px, pz + 120, 104, 108)
  // The lake opens into a sea to the north. A bay lies to the west behind a long headland.
  for (const [cx, cz, r] of [[-30, -520, 370], [-116, -36, 42]] as const) {
    const d = r - hypot(px - cx, pz - cz), blend = max(0, 1 - abs(c - d) / 26)
    c = max(c, d) + blend * blend * 6.5
  }
  // Beyond the headlands the coast falls away, so that no land reaches the northern edge of the chart.
  c = max(c, -298 - pz, abs(px) - 326 - 1.6 * max(0, pz + 215))
  const t = MathUtils.clamp((px + 62) / -92, 0, 1)
  c = min(c, hypot(px + 62 + 92 * t, pz + 74 + 14 * t) - 5 - 19 * t)
  for (const [ix, iz, r] of islands) c = min(c, hypot(px - ix, pz - iz) - r)
  return c + jagged * (5 * noise(x / 17, z / 17) + 3 * abs(noise(x / 7.3, z / 7.3)) - 1)
}

/** The height of bare ground, without anything that stands on it. */
export function terrain(x: number, z: number): number {
  const c = offshore(x, z), r = hypot(x, z), jagged = smoothstep(hypot(x, z + 6), 15, 62)
  let y: number
  if (c > 0) {
    const out = min(1, c / 26), swell = noise(x / 34 + 20, z / 34)
    y = -0.03 * c - 24 * c * c / (c * c + 700) - 33 * smoothstep(c, 0, 32) * exp(-((x * x + (z + 86) ** 2) / 46 ** 2))
    y += out * (4.5 * swell + 3.6 * crags(x / 27, z / 27 + 40) - 2.4 + 0.5 * noise(x / 6, z / 6))
    const [d] = along(drowned, x, z, 22)
    if (d < 22) y -= 5 * out * exp(-((d / 7) ** 2))
    y = min(y, -0.05 * c)
  } else {
    const inland = -c, crest = crags(x / 58 + 11, z / 58)
    const face = smoothstep(inland, 0, 4.5) * (0.6 + 4.6 * max(0, 0.32 + noise(x / 31, z / 31 + 60)))
    y = 0.085 * min(inland, 70) + jagged * (face + min(inland, 42) * 0.44 * crest * crest) + 0.12 * noise(x / 5, z / 5) * min(1, inland / 4)
    y += 24 * smoothstep(inland, 38, 170) * (0.25 + crest * crest) + 46 * smoothstep(r, 235, 370) * smoothstep(inland, 6, 95) * (0.35 + 0.65 * crags(x / 90, z / 90 + 3))
  }
  // Level ground for the station.
  y = lerp(y, 1.75, 1 - smoothstep(hypot(x - 2, z - 27), 15, 27))

  // The rivers have cut down through a plateau of bedded ice, in steps where the beds are hard.
  const cuts = rivers.map(river => along(river, x, z, REACH))
  if (c < 0) y += 16 * smoothstep(-c, 3, 46) * smoothstep(hypot(x - landmarks.mouth[0], z - landmarks.mouth[1]), 14, 72) * max(...cuts.map(([far]) => far > REACH ? 0 : (1 - (far / REACH) ** 2) ** 3))
  for (const [i, [far, up]] of cuts.entries()) {
    if (far > REACH) continue
    const { wide, deep } = rivers[i]!, end = smoothstep(up, 0.93, 1)
    const half = lerp(...wide, up) * (1 + 0.24 * noise(x / 19 + 5, z / 19))
    // Here and there a low bar of gravel lies between the river and its wall.
    const out = max(0, far - half + 1.5 * noise(x / 6.5, z / 6.5 + 8)), bar = 7 * smoothstep(noise(x / 25 - 30, z / 25), 0.12, 0.5)
    const d = max(0, out - bar), bed = d * 0.82 + 1.6 * noise(x / 27, z / 27 + 30)
    const floor = lerp(...deep, up ** 1.5 * (1 - end) + end), step = 0.5 + 0.5 * noise(x / 22 - 7, z / 22)
    y = min(y, out > 0 ? 0.13 * min(out, bar) + 1.75 * d - 1.9 * step * (sin(bed) - sin(bed - d * 0.82)) + max(0, floor) : floor * min(1, 1.6 * (1 - (far / half) ** 2)))
  }
  return y
}

/** Something solid on the ground. It is round, and as wide and as tall as given. */
export interface Rock { x: number; y: number; z: number; size: number; tall: number; crystal?: boolean }

/** Large boulders and crystals, all well clear of the course due north from the station. */
export const rocks: readonly Rock[] = (() => {
  let seed = 4127
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const found: Omit<Rock, 'y'>[] = []
  for (let i = 0; i < 1300 && found.length < 300; i++) {
    const a = random() * 2 * PI, r = 24 + 190 * random() ** 0.8, x = r * cos(a), z = -84 + r * sin(a)
    const c = offshore(x, z), size = c > 5 ? 0.9 + 3.6 * random() ** 3 : 0.7 + 1.3 * random() ** 2
    if (abs(x) < 9 + 2 * size && z < 20 && z > -128 || hypot(x, z - 24) < 34 || abs(x - 14) < 7 && z > -38 || c < -9 || c > 0 && c < 4) continue
    if (rivers.some(river => along(river, x, z, 14)[0] < 12)) continue
    if (Object.values(landmarks).some(([mx, mz]) => hypot(x - mx, z - mz) < 3 + 2 * size)) continue
    found.push({ x, z, size, tall: size * (0.7 + 0.5 * random()) })
  }
  const [gx, gz] = landmarks.garden
  for (let i = 0; i < 17; i++) {
    const a = i * 2.4, r = 2.6 * sqrt(i + 0.4), tall = max(2, 10.5 - 0.62 * r) * (0.55 + 0.55 * random())
    found.push({ x: gx + r * cos(a), z: gz + r * sin(a), size: 0.45 + tall * 0.085, tall, crystal: true })
  }
  return found.map(r => ({ ...r, y: terrain(r.x, r.z) }))
})()

/** What people built, as boxes from the ground up to a height: a middle, half of each side, a turn and the top. */
const walls = [
  // the piers of the arch, the two huts, the garage between them and the pad
  { x: -4.1, z: 9, w: 0.7, d: 1.6, turn: 0, top: 6.6 }, { x: 4.1, z: 9, w: 0.7, d: 1.6, turn: 0, top: 6.6 },
  { x: 14, z: 22, w: 2.6, d: 6.4, turn: 0.5, top: 6.4 }, { x: -13, z: 20, w: 5.4, d: 5.4, turn: 0.4, top: 3.1 }, { x: 3, z: 33, w: 7, d: 2.6, turn: 0, top: 6.4 },
  // the pier, which a craft cannot pass below
  { x: 14, z: -14.5, w: 1.5, d: 16.8, turn: 0.18, top: 1.15 },
].map(({ turn, ...wall }) => ({ ...wall, c: cos(turn), s: sin(turn) }))

const CELL = 16, cells = new Map<number, Rock[]>()
const cell = (x: number, z: number) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)
for (const rock of rocks) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
  const key = cell(rock.x + i * CELL, rock.z + j * CELL), list = cells.get(key)
  if (list) list.push(rock)
  else cells.set(key, [rock])
}

/**
 * The height in metres of whatever a craft would come to rest on: ground, the bed of the lake, a boulder or the station. The
 * lake's surface is at 0. x and z are metres from the landing site, with -z ahead of it.
 */
export function lakeFloor(x: number, z: number): number {
  let y = terrain(x, z)
  const near = cells.get(cell(x, z))
  if (near) for (const { x: rx, z: rz, y: base, size, tall } of near) {
    // a dome a little wider than the rock itself, so that a craft slides over or around it
    const d2 = ((x - rx) ** 2 + (z - rz) ** 2) / (1.7 * size) ** 2
    // On a slope, the downhill face still rests at the centre elevation.
    if (d2 < 1) y = max(y, base + tall * (1 - d2) ** 2)
  }
  if (abs(x) < 24 && z > -34 && z < 40) for (const { x: wx, z: wz, w, d, c, s, top } of walls) {
    const dx = x - wx, dz = z - wz, out = max(abs(dx * c + dz * s) - w, abs(dz * c - dx * s) - d)
    if (out < 0.6) y = max(y, lerp(top, y, smoothstep(out, 0, 0.6)))
  }
  return y
}
