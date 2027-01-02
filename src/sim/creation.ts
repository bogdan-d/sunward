import type { Template } from '../data/bodies.ts'
import type { Air, Look, RingBand } from '../data/looks.ts'

/** What an invented world is like. Everything else about its face follows from the seed. */
export type WorldKind = 'lava' | 'scorched' | 'barren' | 'desert' | 'ocean' | 'living' | 'eyeball' | 'frozen' | 'clouded' | 'haze' | 'giant' | 'hot' | 'ice'
export const KIND_NAMES: Record<WorldKind, string> = { lava: 'Lava world', scorched: 'Scorched world', barren: 'Barren world', desert: 'Desert world', ocean: 'Ocean world', living: 'Living world', eyeball: 'Eyeball world', frozen: 'Frozen world', clouded: 'Clouded world', haze: 'Haze world', giant: 'Gas giant', hot: 'Hot gas world', ice: 'Ice giant' }
export const KINDS: readonly WorldKind[] = ['lava', 'scorched', 'barren', 'desert', 'ocean', 'living', 'eyeball', 'frozen', 'clouded', 'haze', 'giant', 'hot', 'ice']

/** Something rare about a world. */
export type Wonder = 'twins' | 'crown' | 'veil' | 'glow' | 'plumes' | 'marker' | 'ruins'
export const WONDERS: Record<Wonder, { title: string; text: string }> = {
  twins: { title: 'Twin worlds', text: 'Two worlds of almost the same size circle each other.' },
  crown: { title: 'Ringed rock', text: 'Rings around a world of rock. Seen from the ground, they span the sky.' },
  veil: { title: 'Great rings', text: 'Rings several times as wide as those of Saturn.' },
  glow: { title: 'Living light', text: 'The night side shines: what lives here makes its own light.' },
  plumes: { title: 'Ice fountains', text: 'Fountains of ice rise from the south pole and never fall back.' },
  marker: { title: 'Echo from the ground', text: 'Radar finds something tall, smooth and much too straight.' },
  ruins: { title: 'Ruins', text: 'Walls, and streets between them. Somebody lived here.' },
}

/** Plain data, so that it can be saved and sent to a worker. */
export interface Creation {
  seed: number
  kind: WorldKind
  /** how far its heights reach from the mean, in radii */
  rise: number
  /** longitude in radians under the star, where a world always shows it the same face */
  noon?: number
  /** kelvin of the star, which decides what its plants look like */
  star?: number
  ringed?: boolean
  wonder?: Wonder
  /** kelvin on the ground, and the light that keeps it there in W/m² */
  warm?: { kelvin: number; flux: number }
}

type RGB = [number, number, number]
/** Repeatable numbers between 0 and 1. */
export function chance(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clamp = (x: number, a = 0, b = 1) => x < a ? a : x > b ? b : x
const mix = (a: number, b: number, f: number) => a + (b - a) * f
const step = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const hex = (c: string): RGB => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as RGB
const css = (c: RGB) => '#' + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')
/** As it looks from a few steps away, where dust and shade take the edge off a colour. */
const mute = (c: RGB, by = 0.32): RGB => { const grey = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; return [mix(c[0], grey, by), mix(c[1], grey, by), mix(c[2], grey, by)] }
const blend = (a: RGB, b: RGB, f: number): RGB => [mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f)]

/** Smooth noise between about -1 and 1 that differs from seed to seed, in layers. Written for speed, as a map asks for it millions of times. */
function field(seed: number) {
  const random = chance(seed), perm = new Uint8Array(512), gx = new Float32Array(256), gy = new Float32Array(256), gz = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    perm[i] = i
    const z = random() * 2 - 1, a = random() * 2 * Math.PI, r = Math.sqrt(1 - z * z)
    gx[i] = r * Math.cos(a) * 1.55
    gy[i] = z * 1.55
    gz[i] = r * Math.sin(a) * 1.55
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(random() * (i + 1)), t = perm[i]!
    perm[i] = perm[j]!
    perm[j] = t
  }
  perm.copyWithin(256, 0, 256)
  const noise = (x: number, y: number, z: number) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z)
    x -= i; y -= j; z -= k
    const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10), w = z * z * z * (z * (z * 6 - 15) + 10)
    const a = perm[i & 255]!, b = perm[(i + 1) & 255]!, J = j & 255, K = k & 255, L = (k + 1) & 255
    const aa = perm[a + J]!, ab = perm[a + ((J + 1) & 255)]!, ba = perm[b + J]!, bb = perm[b + ((J + 1) & 255)]!
    let h = perm[aa + K]!
    const n0 = gx[h]! * x + gy[h]! * y + gz[h]! * z
    h = perm[ba + K]!
    const n1 = gx[h]! * (x - 1) + gy[h]! * y + gz[h]! * z
    h = perm[ab + K]!
    const n2 = gx[h]! * x + gy[h]! * (y - 1) + gz[h]! * z
    h = perm[bb + K]!
    const n3 = gx[h]! * (x - 1) + gy[h]! * (y - 1) + gz[h]! * z
    h = perm[aa + L]!
    const n4 = gx[h]! * x + gy[h]! * y + gz[h]! * (z - 1)
    h = perm[ba + L]!
    const n5 = gx[h]! * (x - 1) + gy[h]! * y + gz[h]! * (z - 1)
    h = perm[ab + L]!
    const n6 = gx[h]! * x + gy[h]! * (y - 1) + gz[h]! * (z - 1)
    h = perm[bb + L]!
    const n7 = gx[h]! * (x - 1) + gy[h]! * (y - 1) + gz[h]! * (z - 1)
    const p = n0 + u * (n1 - n0), q = n2 + u * (n3 - n2), r = n4 + u * (n5 - n4), s = n6 + u * (n7 - n6)
    return (p + v * (q - p)) + w * ((r + v * (s - r)) - (p + v * (q - p)))
  }
  /** Layers of noise, each finer and weaker than the last. */
  const fbm = (x: number, y: number, z: number, octaves: number, gain = 0.5) => {
    let sum = 0, weight = 1
    for (let i = 0; i < octaves; i++) {
      sum += weight * noise(x, y, z)
      x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; z = z * 2.03 + 3.3
      weight *= gain
    }
    return sum
  }
  /** Sharp crests, as mountains have. 0 in the valleys, 1 on the highest. */
  const ridges = (x: number, y: number, z: number, octaves: number) => {
    let sum = 0, weight = 0.55, last = 1
    for (let i = 0; i < octaves; i++) {
      let n = 1 - Math.abs(noise(x, y, z)) * 1.5
      n = n < 0 ? 0 : n * n
      sum += weight * n * last
      last = n > 1 ? 1 : n
      x = x * 2.1 + 5.3; y = y * 2.1 + 1.9; z = z * 2.1 - 8.1
      weight *= 0.52
    }
    return sum
  }
  const hash = (i: number, j: number, k: number) => perm[perm[perm[i & 255]! + (j & 255)]! + (k & 255)]!
  /** Bowls with rims, one to a cell and small enough to fit inside it. Returns their depth, and how bright their rays are in `ray`. */
  const bowls = (x: number, y: number, z: number, size: number, share: number) => {
    const s = 1 / size, a = x * s, b = y * s, c = z * s, i = Math.floor(a), j = Math.floor(b), k = Math.floor(c)
    const h = hash(i, j, k)
    ray = 0
    if (h > share * 255) return 0
    const r = 0.165 + 0.033 * gx[(h * 7 + 31) & 255]!, lx = a - i - 0.5 - 0.05 * gx[h]!, ly = b - j - 0.5 - 0.05 * gy[h]!, lz = c - k - 0.5 - 0.05 * gz[h]!
    // The cell's centre is rarely on the ground, so measure along it.
    const off = lx * x + ly * y + lz * z, near = 1 - step(0.08, 0.22, Math.abs(off))
    if (near <= 0) return 0
    const d = Math.sqrt(Math.max(0, lx * lx + ly * ly + lz * lz - off * off)) / r
    if (d > 2) return 0
    if (h % 5 === 0 && Math.abs(off) < 0.1) ray = near * (1 - step(0.8, 1.9, d)) * (d < 1 ? 0.6 : 1)
    if (d > 1.5) return 0
    const floor = d < 1 ? -0.75 * (1 - step(0.4, 1, d)) : 0, rim = 0.4 * (1 - step(0, d < 1 ? 0.28 : 0.5, Math.abs(d - 1)))
    return (floor + rim + (size > 0.1 ? 0.28 * (1 - step(0, 0.2, d)) : 0)) * near * Math.min(1, 1.6 * Math.sqrt(size))
  }
  /** Long arcs that run nearly straight over a world, as cracks in ice do: how far away the nearest is, in radii. */
  const arcs = Array.from({ length: 5 }, (_, i) => ({ x: gx[i * 9 + 3]! / 1.55, y: gy[i * 9 + 3]! / 1.55, z: gz[i * 9 + 3]! / 1.55, n: 2 + (perm[i + 40]! % 50) / 14 }))
  const cracks = (x: number, y: number, z: number, count = 5) => {
    let least = 1
    for (let i = 0; i < count; i++) {
      const c = arcs[i]!, bend = 0.33 * noise(x * 1.7 + i * 4, y * 1.7, z * 1.7), q = (x * c.x + y * c.y + z * c.z + bend) * c.n
      // Each of them begins and ends somewhere.
      const gone = noise(x * 1.3 - i * 7, y * 1.3 + Math.round(q) * 3.1, z * 1.3) < -0.05 ? 1 : 0, d = Math.abs(q - Math.round(q)) / c.n + gone
      if (d < least) least = d
    }
    return least
  }
  let ray = 0
  return { noise, fbm, ridges, bowls, cracks, get ray() { return ray } }
}
type Field = ReturnType<typeof field>

/** The colours of one world, and how its surface comes about. */
export interface Made {
  /** the world of our own system that it behaves like */
  template: Template
  look: Look
  /** straight up and along the horizon, from the ground by day */
  sky?: readonly [zenith: string, haze: string]
  /** what lies underfoot */
  ground: string
  /** open water, with heights below zero under it, and its colours */
  sea: boolean
  deep?: string
  shallow?: string
  /** dunes, which the ground adds on the spot */
  sand: boolean
  /** plants: how many of the best places have one, and their colours */
  /** the colour that its life gives off at night */
  glow?: string
  plants?: { leaf: string; stem: string; form: number; /** how well they do at a point of this height, 0 to 1 */ share(x: number, y: number, z: number, h: number): number }
  solid: boolean
  /** height at a point of the unit sphere, in units of `rise`; below zero is under water where there is any */
  height(x: number, y: number, z: number): number
  /** colour at a point of this height and steepness, into `out`, 0 to 255 in the colours of a screen */
  paint(x: number, y: number, z: number, h: number, steep: number, out: RGB): void
  clouds?(x: number, y: number, z: number): number
  /** how bright it is at night, 0 to 1 */
  lights?(x: number, y: number, z: number): number
}

const EARTH_AIR: Air = { top: 0.030, rayleigh: [0.046, 0.108, 0.265], rayleighHeight: 0.0026, mie: [0.022, 0.022, 0.022], mieAbsorb: [0.002, 0.002, 0.002], mieHeight: 0.0009, ozone: [0.012, 0.034, 0.002], forward: 0.76, bounce: 0.5 }
const made = new Map<string, Made>(), same = new WeakMap<Creation, Made>()

/** The same creation always comes out the same. */
export function madeOf(world: Creation): Made {
  let m = same.get(world)
  if (!m) same.set(world, m = recall(world))
  return m
}
function recall(world: Creation): Made {
  const key = [world.seed, world.kind, world.rise, world.noon, world.star, world.ringed, world.wonder, icy(world)].join()
  let m = made.get(key)
  if (!m) {
    if (made.size > 40) made.clear()
    made.set(key, m = create(world))
  }
  return m
}

const pick = <T>(random: () => number, ...from: readonly T[]) => from[Math.floor(random() * from.length)]!
/** Push a colour a little to one side, so that no two worlds share one. */
const vary = (random: () => number, c: string, by = 16): RGB => hex(c).map((v) => v + (random() - 0.5) * 2 * by) as RGB

function plain(world: Creation): Made {
  const random = chance(world.seed), f = field(world.seed ^ 0x5bd1e995)
  switch (world.kind) {
    case 'lava': return lava(random, f)
    case 'scorched': case 'barren': return cratered(random, f, world.kind === 'scorched')
    case 'desert': return desert(random, f, icy(world))
    case 'ocean': case 'living': case 'eyeball': return watery(world, random, f)
    case 'frozen': return frozen(random, f)
    case 'clouded': case 'haze': return veiled(world.kind, random, f)
    default: return giant(world, random, f)
  }
}

/** Its own face, and what makes it rare. */
function create(world: Creation): Made {
  const made = plain(world)
  if (world.wonder === 'crown') made.look.rings = hoops(chance(world.seed ^ 77), 1)
  if (world.wonder === 'veil') made.look.rings = hoops(chance(world.seed ^ 77), 3.4)
  return made
}

const rock = (color: RGB, more: Partial<Look> = {}): Look => ({ shader: 'rock', map: '', size: 4096, color: css(color), reliefMap: 'made', rough: 0.9, imagined: true, ...more })

function cratered(random: () => number, f: Field, hot: boolean): Made {
  const [dark, main, pale] = hot
    ? pick(random, ['#3a322c', '#7d6a58', '#b7a186'], ['#2c2a2e', '#6b5f5c', '#a89486'], ['#46301f', '#8a6440', '#c9a06a'], ['#3b3a36', '#86806c', '#bdb38f'])
    : pick(random, ['#3f3d3c', '#83807b', '#c2beb6'], ['#35373d', '#747a84', '#b4bac2'], ['#47392f', '#8b7460', '#c4ab90'], ['#33302f', '#6f6460', '#a99c94'])
  const A = vary(random, dark, 8), B = vary(random, main), C = vary(random, pale), plains = -0.05 + random() * 0.35
  return {
    template: hot ? 'mercury' : 'moon', look: rock(B), ground: css(blend(B, A, 0.25)), sea: false, sand: false, solid: true,
    height(x, y, z) {
      const broad = f.fbm(x * 1.7, y * 1.7, z * 1.7, 3), rough = step(-0.5, 0.35, broad + plains)
      let h = 0.42 * broad + 0.16 * f.fbm(x * 9, y * 9, z * 9, 4) * rough
      h += 0.75 * f.bowls(x, y, z, 0.9, 0.8) + 0.7 * f.bowls(x, y, z, 0.57, 0.8)
      const old = 0.25 + 0.75 * rough
      for (let size = 0.36, i = 1; i < 8; size *= 0.66, i++) h += 0.62 * old * f.bowls(x, y, z, size, 0.9)
      return clamp(h, -1, 1)
    },
    paint(x, y, z, h, steep, out) {
      const broad = f.fbm(x * 1.7, y * 1.7, z * 1.7, 3), grain = f.fbm(x * 31, y * 31, z * 31, 3)
      let rays = 0
      for (let size = 0.36, i = 1; i < 6; size *= 0.66, i++) { f.bowls(x, y, z, size, 0.9); rays = Math.max(rays, f.ray) }
      rays *= 0.6 + 0.6 * f.noise(x * 40, y * 40, z * 40)
      const t = clamp(0.5 + 0.55 * (broad + plains) + 0.2 * h + 0.22 * grain)
      for (let i = 0; i < 3; i++) out[i] = mix(t < 0.5 ? mix(A[i]!, B[i]!, t * 2) : mix(B[i]!, C[i]!, t * 1.3 - 0.65), C[i]! * 1.12, clamp(rays * 0.8 + steep * 0.35))
    },
  }
}

function lava(random: () => number, f: Field): Made {
  const A = vary(random, '#17130f', 5), B = vary(random, pick(random, '#3a2f2a', '#2e2c33', '#41332a'), 8), C = vary(random, pick(random, '#8a7338', '#7c4a2a', '#96948a'), 12), scale = 2.2 + random() * 2
  return {
    template: 'io', look: rock(blend(B, [255, 90, 20], 0.35), { rough: 0.8 }), ground: css(B), sea: false, sand: false, solid: true,
    sky: ['#2c1410', '#a8512c'],
    height(x, y, z) {
      const wx = x + 0.25 * f.noise(x * 3, y * 3, z * 3), plates = f.ridges(wx * scale, y * scale, z * scale, 4)
      return clamp(0.35 - 1.1 * Math.max(0, plates - 0.42) + 0.5 * f.fbm(x * 4, y * 4, z * 4, 5) - 0.5 * f.bowls(x, y, z, 0.17, 0.3), -1, 1)
    },
    paint(x, y, z, h, _steep, out) {
      const ash = step(0.05, 0.5, f.fbm(x * 3.3 + 7, y * 3.3, z * 3.3, 4)), t = clamp(0.35 + h * 0.5 + 0.25 * f.fbm(x * 24, y * 24, z * 24, 3)), hot = step(-0.1, -0.42, h)
      for (let i = 0; i < 3; i++) out[i] = mix(mix(mix(A[i]!, B[i]!, t), C[i]!, ash * 0.55), [255, 110, 18][i]!, hot * 0.85)
    },
  }
}

/** Cold enough for ice at the poles. */
const icy = ({ warm }: Creation) => !warm || warm.kelvin < 265
function desert(random: () => number, f: Field, cold: boolean): Made {
  const [dark, main, pale, zenith, haze] = pick(random,
    ['#4a2618', '#b5683a', '#e3b184', '#8a5d4c', '#e8b48a'], ['#4d3a22', '#c09a5c', '#efdcae', '#6f86a0', '#e6d3ae'], ['#3c2a34', '#a5687a', '#e2b6b4', '#7d5a78', '#e9bcc0'],
    ['#2f3836', '#7f9488', '#cfd8c4', '#5f8a94', '#cfe0d2'], ['#3b2a20', '#8f5a3c', '#f0e6d6', '#9a7458', '#edd2b0'], ['#57401a', '#d2a23e', '#f3dc8e', '#a58b4e', '#f0dba0']) as [string, string, string, string, string]
  const A = vary(random, dark, 8), B = vary(random, main), C = vary(random, pale), canyons = 0.35 + random() * 0.6, ice = random() < 0.6 ? 0.80 + random() * 0.14 : 2, caps = cold ? ice : 2, wind = 0.5 + random()
  return {
    template: 'mars', ground: css(mute(B, 0.22)), sea: false, sand: true, solid: true, sky: [zenith, haze],
    look: rock(B, { rough: 0.8, air: { top: 0.036, rayleigh: hex(zenith).map((v) => v / 255 * 0.03) as RGB, rayleighHeight: 0.0042, mie: hex(haze).map((v) => v / 255 * 0.10) as RGB, mieAbsorb: [0.004, 0.012, 0.026], mieHeight: 0.0038, forward: 0.68, bounce: 0.8 } }),
    height(x, y, z) {
      const wx = x + 0.3 * f.noise(x * 2.1, y * 2.1, z * 2.1), wz = z + 0.3 * f.noise(x * 2.1 + 9, y * 2.1, z * 2.1)
      const broad = f.fbm(wx * 1.5, y * 1.5, wz * 1.5, 4), cut = f.ridges(wx * 2.3 + 4, y * 2.3, wz * 2.3, 3)
      let h = 0.5 * broad + 0.34 * step(-0.1, 0.5, broad) * f.ridges(x * 5, y * 5, z * 5, 5)
      h -= canyons * step(0.62, 0.86, cut) * step(-0.35, 0.1, broad)
      return clamp(h + 0.35 * f.bowls(x, y, z, 0.42, 0.35) + 0.35 * f.bowls(x, y, z, 0.2, 0.35) + 0.1 * f.fbm(x * 17, y * 17, z * 17, 3), -1, 1)
    },
    paint(x, y, z, h, steep, out) {
      // Sand gathers low and is drawn out along the wind. Bare rock shows where it is steep or high.
      const streak = f.fbm(x * 7 * wind, y * 26, z * 7 * wind, 4), t = clamp(0.5 - 0.5 * h + 0.34 * streak + 0.16 * f.noise(x * 2.2, y * 2.2, z * 2.2)), bare = clamp(steep * 1.5 + step(0.3, 0.75, h) * 0.7), cap = step(caps, caps + 0.03, Math.abs(y) + 0.10 * f.fbm(x * 5, y * 5, z * 5, 4) + 0.04 * h)
      for (let i = 0; i < 3; i++) out[i] = mix(mix(t < 0.5 ? mix(A[i]!, B[i]!, 0.35 + t * 1.3) : mix(B[i]!, C[i]!, t * 2 - 1), A[i]!, bare * 0.72), 236 + 6 * i, cap)
    },
  }
}

function frozen(random: () => number, f: Field): Made {
  const [deep, ice, crack] = pick(random, ['#8fb4cc', '#e9f2f6', '#8a5a44'], ['#7fa8b8', '#dff0f0', '#3f7f8c'], ['#b9a88f', '#f2e9dc', '#7a4636'], ['#8c93c4', '#e6e6f6', '#4b4a8e'], ['#a8b8b4', '#eef4ee', '#5d7c5a']) as [string, string, string]
  const A = vary(random, deep), B = vary(random, ice, 6), C = vary(random, crack), lines = 2.6 + random() * 3.5, air = random() < 0.35
  return {
    template: air ? 'triton' : 'europa', ground: css(blend(A, B, 0.6)), sea: false, sand: false, solid: true, sky: air ? ['#1b2a44', '#7f9dbd'] : undefined,
    look: rock(blend(A, B, 0.7), { rough: 0.55, ...(air && { air: { top: 0.045, rayleigh: [0.002, 0.005, 0.012] as RGB, rayleighHeight: 0.010, mie: [0.006, 0.007, 0.009] as RGB, mieAbsorb: [0, 0, 0] as RGB, mieHeight: 0.007, forward: 0.7, bounce: 0.4 } }) }),
    height(x, y, z) {
      // Ridges run along both sides of a crack.
      const line = f.cracks(x, y, z), seam = 1 - step(0, 0.006, line), side = (1 - step(0.004, 0.02, line)) * 0.3
      return clamp(0.36 * f.fbm(x * 2.2, y * 2.2, z * 2.2, 5) + side - 0.5 * seam + 0.4 * f.bowls(x, y, z, 0.3, 0.3) + 0.3 * f.bowls(x, y, z, 0.14, 0.4) + 0.1 * f.fbm(x * 21, y * 21, z * 21, 3), -1, 1)
    },
    paint(x, y, z, h, steep, out) {
      const broad = f.fbm(x * 2.9, y * 2.9, z * 2.9, 4), fine = Math.abs(f.noise(x * lines * 4 + broad, y * lines * 4, z * lines * 4))
      const stain = (1 - step(0.002, 0.026, f.cracks(x, y, z))) * 0.95 + (1 - step(0, 0.10, fine)) * 0.3
      const t = clamp(0.62 + 0.4 * broad + 0.35 * h + 0.12 * f.noise(x * 50, y * 50, z * 50)), chaos = step(0.1, 0.45, f.fbm(x * 1.9 + 11, y * 1.9, z * 1.9, 4))
      for (let i = 0; i < 3; i++) out[i] = mix(mix(A[i]!, B[i]!, t), C[i]!, clamp(stain * (0.45 + 0.45 * chaos) + chaos * (0.2 + 0.2 * f.noise(x * 14, y * 14, z * 14)) + steep * 0.1))
    },
  }
}

/** What plants would reflect, by the light they live on: green under a sun, dark under a red dwarf, warm under a white star. */
function foliage(star: number, random: () => number): [string, string] {
  if (star < 3300) return pick(random, ['#241a2c', '#3a2b44'], ['#1c1f22', '#33383a'], ['#2e1420', '#4a2434'])
  if (star < 4600) return pick(random, ['#4a2440', '#6a3a58'], ['#5c2a24', '#7c4030'], ['#33452a', '#50623a'])
  if (star < 6300) return pick(random, ['#2c5a26', '#55803a'], ['#3a6a30', '#6c8c3c'], ['#1f5c48', '#3c7c5c'])
  return pick(random, ['#9a6a1e', '#c8952e'], ['#2a6c86', '#4a94a4'], ['#a04a20', '#c87434'])
}

/** How high the ice of a frozen sea stands out of the water */
const SHEET = Math.fround(0.0013)
function watery(world: Creation, random: () => number, f: Field): Made {
  const { kind, noon } = world, living = kind === 'living', eye = kind === 'eyeball' && noon !== undefined
  const [deep, shallow] = pick(random, ['#05203c', '#2f9fb0'], ['#041a34', '#3a86b8'], ['#06282e', '#3fb49a'], ['#0d1c3e', '#5b7fc4'], ['#08221a', '#5aa67c']) as [string, string]
  const [leaf, bush] = foliage(world.star ?? 5772, random)
  const D = vary(random, deep, 5), S = vary(random, shallow, 14), L = vary(random, leaf, 8), G = vary(random, bush, 10)
  const soil = vary(random, pick(random, '#a88a5c', '#8c6a4a', '#b49c7c', '#9a5c40', '#7c7468')), stone = vary(random, pick(random, '#6a625a', '#5c5660', '#74604e')), beach = vary(random, pick(random, '#e2d2a4', '#d9c9b2', '#4a4644', '#e8b8a4'), 8)
  // From a few islands to broad continents
  const level = living ? 0.02 + random() * 0.18 : pick(random, 0.06, 0.2, 0.34) + random() * 0.08, scale = 1.15 + random() * 0.9, cold = 0.9 + random() * 0.22
  const nx = eye ? Math.cos(noon) : 0, nz = eye ? -Math.sin(noon) : 0
  /** 1 where it is warmest, below 0 in lasting frost */
  const warmth = (x: number, y: number, z: number, h: number) => (eye ? (x * nx + z * nz) * 1.25 - 0.42 : 1.1 - Math.abs(y) / cold * 1.1) - Math.max(0, h) * 0.5 + 0.16 * f.fbm(x * 4, y * 4, z * 4, 3)
  const wetness = (x: number, y: number, z: number, h: number, grain: number) => clamp(0.5 + 0.9 * f.fbm(x * 2.4 + 13, y * 2.4, z * 2.4, 4) + 0.25 * grain - h * 0.6)
  const green = (wet: number, warm: number) => living ? step(0.16, 0.42, wet) * step(0.02, 0.22, warm) : eye ? step(0.35, 0.6, wet) * step(0.05, 0.15, warm) * step(0.55, 0.3, warm) : 0
  const cloudy = 0.05 + random() * 0.3, curl = 1.5 + random() * 1.5
  const [zenith, haze] = pick(random, ['#327adc', '#b9dbff'], ['#2f8fc4', '#bfe8ee'], ['#5b6ad0', '#d2d0f6'], ['#3d84b0', '#e6dcc0'], ['#7a5cc0', '#e2c8ee']) as [string, string]
  const blue = hex(zenith).map((v) => v / 255), sum = blue[0]! + blue[1]! + blue[2]!
  const this_: Made = {
    template: 'earth', ground: css(mute(living ? blend(G, soil, 0.5) : soil)), sea: true, deep: css(D), shallow: css(S), sand: false, solid: true, sky: [zenith, haze],
    plants: living || eye ? { leaf: css(mute(blend(G, L, 0.45), 0.18)), stem: css(blend(L, stone, 0.5)), form: random(), share: (x, y, z, h) => h > 0.0015 ? green(wetness(x, y, z, h, 0), warmth(x, y, z, h * 1.8)) : 0 } : undefined,
    look: { shader: 'earth', map: '', size: 4096, color: css(blend(S, D, 0.35)), reliefMap: undefined, imagined: true, air: { ...EARTH_AIR, rayleigh: blue.map((v) => (v / sum) ** 1.5 * 0.9 * 0.62) as RGB } },
    height(x, y, z) {
      const wx = x + 0.22 * f.noise(x * 2.3 + 5, y * 2.3, z * 2.3), wy = y + 0.22 * f.noise(x * 2.3, y * 2.3 + 5, z * 2.3)
      const land = f.fbm(wx * scale, wy * scale, z * scale, 7, 0.54) - level
      // Where it is always cold the sea is a sheet of ice, which bears a ship.
      if (land < 0) return warmth(x, y, z, 0) < 0 ? SHEET : Math.max(-1, land * 1.3)
      const range = f.ridges(x * 3.4, y * 3.4, z * 3.4, 6) * step(0.02, 0.3, land) * step(-0.25, 0.35, f.noise(x * 1.6 + 8, y * 1.6, z * 1.6))
      return Math.min(1, land * 0.45 + range * 0.85)
    },
    paint(x, y, z, h, steep, out) {
      const sheet = Math.abs(h - SHEET) < 1e-6, warm = warmth(x, y, z, sheet ? 0 : h * 1.8), grain = f.fbm(x * 22, y * 22, z * 22, 4)
      if (h < 0 || sheet) {
        // Slush along the edge of the ice
        const t = step(-0.34, 0, h), frost = sheet ? 1 : 0.8 * step(0.05, 0, warm + grain * 0.03), crack = frost * (1 - step(0.001, 0.014, f.cracks(x, y, z))) * 0.9
        for (let i = 0; i < 3; i++) out[i] = mix(mix(D[i]!, S[i]!, t * t * t), mix(206 + 16 * i + 26 * f.noise(x * 7, y * 7, z * 7), S[i]!, crack * 0.75), frost)
        return
      }
      const wet = wetness(x, y, z, h, grain), snow = clamp(step(0.05, -0.08, warm) + step(0.45, 0.75, h + 0.15 * grain)), shore = 1 - step(0, 0.012, h)
      const grown = green(wet, warm)
      const bare = clamp(steep * 1.4 + step(0.2, 0.5, h))
      for (let i = 0; i < 3; i++) {
        let c = mix(soil[i]! * (0.86 + 0.28 * wet), stone[i]!, bare * 0.8) + grain * 16
        c = mix(c, mix(L[i]!, G[i]!, clamp(0.5 + grain)), grown * (1 - bare * 0.7))
        out[i] = mix(mix(c, beach[i]!, shore * 0.8), 236 + 5 * i, snow)
      }
    },
    glow: world.wonder === 'glow' ? pick(chance(world.seed ^ 31), '#3fe0c8', '#5a9bff', '#9a6bff', '#7dff8a') : undefined,
    lights: world.wonder !== 'glow' ? undefined : (x, y, z) => {
      // Bays and banks at sea, and the forests on land
      const wx = x + 0.2 * f.noise(x * 3, y * 3, z * 3), h = this_.height(x, y, z), swirl = clamp(f.ridges(wx * 7, y * 7, z * 7, 4) * 1.5 - 0.55)
      return h < 0 ? swirl * step(-0.35, -0.02, h) : (living || eye ? green(wetness(x, y, z, h, 0), warmth(x, y, z, h * 1.8)) : 0) * (0.25 + 0.9 * clamp(f.noise(x * 26, y * 26, z * 26) + swirl))
    },
    clouds(x, y, z) {
      const wx = x + 0.35 * f.noise(x * curl, y * curl * 2, z * curl), wy = y + 0.16 * f.noise(x * curl + 4, y * curl * 2, z * curl), wz = z + 0.35 * f.noise(x * curl, y * curl * 2, z * curl + 4)
      let c = f.fbm(wx * 3.1, wy * 5.2, wz * 3.1, 6, 0.56) + cloudy - 0.25 + 0.22 * Math.cos(y * 9)
      // The air rises under a star that never moves, and a great bank of cloud stays there.
      if (eye) c += 0.55 * step(0.55, 0.98, x * nx + z * nz) - 0.25 * step(0.1, -0.6, x * nx + z * nz)
      return clamp(c * 1.5) * 235
    },
  }
  return this_
}

/** A ladder of cloud bands from pole to pole, with storms. */
function bands(random: () => number, colours: readonly RGB[], count: number, soft: number) {
  const table = new Float32Array(3 * 512), edges = Array.from({ length: count }, () => ({ c: colours[Math.floor(random() * colours.length)]!, w: 0.35 + random() }))
  const total = edges.reduce((s, { w }) => s + w, 0)
  let at = 0
  const stops = edges.map(({ c, w }) => { const mid = (at + w / 2) / total; at += w; return { mid, c } })
  for (let i = 0; i < 512; i++) {
    const t = i / 511
    let k = stops.findIndex(({ mid }) => mid > t)
    if (k < 0) k = stops.length
    const a = stops[Math.max(0, k - 1)]!, b = stops[Math.min(stops.length - 1, k)]!, span = b.mid - a.mid || 1, s = clamp(((t - a.mid) / span - 0.5) / soft + 0.5)
    for (let c = 0; c < 3; c++) table[3 * i + c] = mix(a.c[c]!, b.c[c]!, s * s * (3 - 2 * s))
  }
  return table
}

const FLAT = () => 0
function giant(world: Creation, random: () => number, f: Field): Made {
  const { kind } = world, hot = kind === 'hot', ice = kind === 'ice'
  const set = (hot ? pick(random, ['#1a1420', '#3a2230', '#7a3a2a', '#c4612a'], ['#141a2e', '#26335c', '#4a5a8c', '#8c94b4'], ['#201814', '#4a3226', '#8c5636', '#d08a4a'])
    : ice ? pick(random, ['#3f6fc4', '#5b8fdc', '#86b4ee', '#b4d6f6'], ['#5fb0b4', '#86ccca', '#aee2dc', '#d2f2ea'], ['#6a5cb4', '#8c80cc', '#b0a6e2', '#d6d0f2'], ['#3c8a7c', '#5cab98', '#8acab4', '#c0e6d2'])
      : pick(random, ['#8a5a3a', '#c4946a', '#e8d2ac', '#f4ead6', '#a86a44'], ['#a08a6a', '#d6c090', '#f0e0b4', '#c8a66c', '#e6d2a0'], ['#6a3c3c', '#a8645a', '#dca68c', '#f0d8c4', '#874a48'],
        ['#4a5a6c', '#7c92a4', '#b6c6cc', '#e6ecea', '#94785c'], ['#5c6a3c', '#98a468', '#d2d6a4', '#eef0d2', '#7c6a44'], ['#6c4a7c', '#a07cac', '#d4b6d2', '#f2e2ec', '#8c5c74'])).map((c) => vary(random, c, 10))
  const table = bands(random, set, ice ? 5 + Math.floor(random() * 4) : 10 + Math.floor(random() * 12), ice ? 1.6 : 0.6 + random() * 0.6), wild = ice ? 0.010 : 0.012 + random() * 0.028
  const storms = Array.from({ length: ice ? Math.floor(random() * 2.4) : Math.floor(random() * 6) }, () => {
    const lat = (random() - 0.5) * 1.5, lon = random() * 2 * Math.PI
    return { x: Math.cos(lat) * Math.cos(lon), y: Math.sin(lat), z: Math.cos(lat) * Math.sin(lon), r: 0.03 + 0.12 * random() ** 2, c: blend(set[Math.floor(random() * set.length)]!, random() < 0.5 ? [245, 232, 214] : [176, 70, 40], hot ? 0.15 : ice ? 0.3 : 0.5), spin: random() < 0.5 ? 3 : -3 }
  })
  const mean = set[Math.floor(set.length / 2)]!, tone = (k: number): RGB => mean.map((v) => v / 255 * k) as RGB
  return {
    template: ice ? pick(random, 'neptune', 'uranus') : hot ? 'jupiter' : pick(random, 'jupiter', 'saturn'), ground: css(mean), sea: false, sand: false, solid: false,
    look: {
      shader: 'gas', map: '', size: 2048, color: css(blend(mean, [255, 255, 255], 0.15)), flow: ice ? 0.5 : 0.6 + random() * 0.5, stormy: random() < 0.5 ? 0.8 : 0, imagined: true,
      air: { top: ice ? 0.026 : 0.014, rayleigh: tone(0.07), rayleighHeight: ice ? 0.0040 : 0.0015, mie: tone(0.06), mieAbsorb: [0.012, 0.016, 0.02], mieHeight: ice ? 0.0028 : 0.0011, forward: 0.6, bounce: 0.8 },
      ...(world.ringed && { rings: hoops(random) }),
    },
    height: FLAT,
    paint(x, y, z, _h, _steep, out) {
      let lat = y, swirl = 0, c: RGB | undefined
      for (const s of storms) {
        const d = Math.hypot(x - s.x, (y - s.y) * 1.7, z - s.z) / s.r
        if (d > 2.2) continue
        lat += 0.05 * s.r * (1 - step(0.8, 2.2, d)) * Math.sign(y - s.y) * 6
        if (d < 1.15) { swirl = (1 - step(0.82, 1.15, d + 0.1 * f.noise(x * 30, y * 30, z * 30))) * (0.72 + 0.28 * Math.sin(d * 13 + s.spin * Math.atan2(y - s.y, x * s.z - z * s.x))); c = s.c }
      }
      const big = f.fbm(x * 2.5, lat * 9, z * 2.5, 3), small = f.fbm(x * 11 + big * 2, lat * 46 + big * 3, z * 11, 4)
      const t = clamp(0.5 + Math.asin(clamp(lat, -1, 1)) / Math.PI + wild * (big + 0.45 * small)) * 510, i = Math.floor(t), u = t - i, bright = 1 + small * (ice ? 0.05 : 0.13)
      for (let k = 0; k < 3; k++) {
        const band = mix(table[3 * i + k]!, table[3 * i + 3 + k]!, u) * bright
        out[k] = c ? mix(band, c[k]! * bright, swirl * 0.75) : band
      }
    },
  }
}

/** Rings of bands and gaps, in radii of the planet. */
function hoops(random: () => number, wide = 1): Look['rings'] {
  const inner = 1.2 + random() * 0.35, outer = inner + (0.35 + random() * 1.1) * wide, source: RingBand[] = [], thick = 0.25 + random() * 0.65
  // A few broad rings with gaps between, each of them many fine ringlets
  const gaps = Array.from({ length: 1 + Math.floor(random() * 4) }, () => ({ at: random(), wide: 0.008 + 0.05 * random() ** 2 })), waves = Array.from({ length: 4 }, (_, i) => ({ n: (3 + 9 * random()) * 2.3 ** i, turn: random() * 6.3 }))
  for (let i = 0; i < 90; i++) {
    const t = (i + 0.5) / 90, full = waves.reduce((sum, { n, turn }, k) => sum + Math.sin(t * n * 2 * Math.PI + turn) / (k + 1.5), 0), edge = step(0, 0.06, t) * step(1, 0.93, t)
    if (gaps.some(({ at, wide }) => Math.abs(t - at) < wide)) continue
    source.push({ inner: mix(inner, outer, i / 90), outer: mix(inner, outer, (i + 1) / 90), opacity: clamp(thick * (0.62 + 0.3 * full) * (0.8 + 0.4 * random()), 0.02, 0.96) * edge })
  }
  const color = pick(random, [0.86, 0.79, 0.66], [0.72, 0.76, 0.82], [0.78, 0.60, 0.48], [0.9, 0.9, 0.9]) as RGB
  return { source, span: [inner * 0.98, outer * 1.02], color, ice: 0.6, bright: 1.1, grain: 0.5 }
}

function veiled(kind: 'clouded' | 'haze', random: () => number, f: Field): Made {
  const haze = kind === 'haze', main = vary(random, haze ? pick(random, '#d89a44', '#8a7cc0', '#c46a50', '#7c9a8c') : pick(random, '#eed9a6', '#e6c8b4', '#dfe2d0', '#d8d0e8', '#e8d078'), 10)
  const dark = blend(main, [70, 50, 40], 0.3), pale = blend(main, [255, 252, 240], 0.5), twist = haze ? 0.3 : 1 + random() * 1.5, n = main.map((v) => v / 255)
  return {
    template: haze ? 'titan' : 'venus', ground: css(blend(main, [60, 40, 30], 0.55)), sea: false, sand: haze, solid: true, sky: [css(blend(main, [90, 50, 30], 0.35)), css(blend(main, [255, 240, 210], 0.25))],
    look: {
      shader: 'gas', map: '', size: 2048, color: css(main), flow: haze ? 0.1 : 0.55, imagined: true, surface: { map: 'made', label: 'Radar view' },
      air: haze ? { top: 0.14, rayleigh: [0.006, 0.012, 0.022], rayleighHeight: 0.03, mie: n.map((v) => v * 0.42) as RGB, mieAbsorb: n.map((v) => (1 - v) * 0.5 + 0.02) as RGB, mieHeight: 0.014, forward: 0.62, bounce: 0.75 }
        : { top: 0.022, rayleigh: [0.02, 0.03, 0.05], rayleighHeight: 0.0022, mie: n.map((v) => v * 0.55) as RGB, mieAbsorb: n.map((v) => (1 - v) * 0.25 + 0.01) as RGB, mieHeight: 0.0019, forward: 0.72, bounce: 0.55 },
    },
    height(x, y, z) { return clamp(0.5 * f.fbm(x * 1.9, y * 1.9, z * 1.9, 5) + 0.4 * f.ridges(x * 4, y * 4, z * 4, 4) - 0.25 + 0.35 * f.bowls(x, y, z, 0.13, 0.2), -1, 1) },
    paint(x, y, z, _h, _steep, out) {
      const wind = Math.abs(y) * twist, c = Math.cos(wind), s = Math.sin(wind), a = x * c - z * s, b = x * s + z * c
      const big = f.fbm(a * 1.8, y * 4.5, b * 1.8, 4), t = clamp(0.5 + big * (haze ? 0.25 : 0.62) + 0.22 * f.fbm(a * 7 + big * 2, y * 22, b * 7, 4))
      for (let i = 0; i < 3; i++) out[i] = t < 0.5 ? mix(dark[i]!, main[i]!, t * 2) : mix(main[i]!, pale[i]!, t * 2 - 1)
    },
  }
}

export const isMade = (kind: unknown): kind is WorldKind => KINDS.includes(kind as WorldKind)

export interface Maps { lights?: Uint8ClampedArray<ArrayBuffer>; width: number; color: Uint8ClampedArray<ArrayBuffer>; relief?: Uint8ClampedArray<ArrayBuffer>; clouds?: Uint8ClampedArray<ArrayBuffer>; ground?: Uint8ClampedArray<ArrayBuffer> }
/** How much steeper slopes are drawn than they are, as on the maps of our own worlds. */
const STEEPER = 2

/** Draw a world as maps twice as wide as high, south first and four bytes a pixel, as the graphics card takes them. All of them, or only some rows. */
export function bake(world: Creation, width: number, from = 0, to = width / 2): Maps {
  const m = madeOf(world), h = width / 2, color = new Uint8ClampedArray(4 * width * (to - from)), out: RGB = [0, 0, 0], { solid, sea } = m, veil = m.look.shader === 'gas'
  const sin = new Float32Array(width), cos = new Float32Array(width)
  for (let i = 0; i < width; i++) { const lon = ((i + 0.5) / width * 2 - 1) * Math.PI; cos[i] = Math.cos(lon); sin[i] = -Math.sin(lon) }
  // One row more on either side, to tell how steep the ones at the edge are.
  const low = Math.max(0, from - 1), high = Math.min(h, to + 1), heights = solid && !veil ? new Float32Array(width * (high - low)) : undefined
  if (heights) for (let j = low; j < high; j++) {
    const lat = ((j + 0.5) / h - 0.5) * Math.PI, y = Math.sin(lat), r = Math.cos(lat)
    for (let i = 0; i < width; i++) heights[(j - low) * width + i] = m.height(r * cos[i]!, y, r * sin[i]!)
  }
  const relief = heights && new Uint8ClampedArray(color.length), scale = world.rise * STEEPER * h / Math.PI
  for (let j = from; j < to; j++) {
    const lat = ((j + 0.5) / h - 0.5) * Math.PI, y = Math.sin(lat), r = Math.cos(lat), row = (j - low) * width, up = (Math.min(h - 1, j + 1) - low) * width, down = (Math.max(0, j - 1) - low) * width
    for (let i = 0; i < width; i++) {
      const at = 4 * ((j - from) * width + i)
      let here = 0, steep = 0
      if (heights && relief) {
        here = heights[row + i]!
        const wet = sea && here < 0, left = heights[row + (i + width - 1) % width]!, right = heights[row + (i + 1) % width]!
        // Slopes to the east and north lean the other way.
        const east = wet ? 0 : (left - right) / 2 * scale / Math.max(r, 0.03), north = wet ? 0 : (heights[down + i]! - heights[up + i]!) / 2 * scale
        steep = Math.min(1, Math.hypot(east, north))
        relief[at] = 128 + 127 * clamp(east, -0.9, 0.9)
        relief[at + 1] = 128 + 127 * clamp(north, -0.9, 0.9)
        relief[at + 2] = sea ? (wet ? 255 : 0) : 127.5 + 127.5 * here
        relief[at + 3] = 255
      }
      m.paint(r * cos[i]!, y, r * sin[i]!, here, steep, out)
      color[at] = out[0]
      color[at + 1] = out[1]
      color[at + 2] = out[2]
      color[at + 3] = 255
    }
  }
  return { width, color, relief, ground: veil && solid ? radar(m, width, from, to) : undefined, clouds: m.clouds && shroud(m.clouds, width / 2, from / 2, to / 2), lights: m.lights && shroud((x, y, z) => m.lights!(x, y, z) * 255, width / 2, from / 2, to / 2) }
}

/** What radar sees of the ground under thick cloud: high is bright. */
function radar(m: Made, width: number, from: number, to: number) {
  const out = new Uint8ClampedArray(4 * width * (to - from)), tone = hex(m.ground)
  for (let j = from; j < to; j++) {
    const lat = ((j + 0.5) / width * 2 - 0.5) * Math.PI, y = Math.sin(lat), r = Math.cos(lat)
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width * 2 - 1) * Math.PI, h = m.height(r * Math.cos(lon), y, -r * Math.sin(lon)), at = 4 * ((j - from) * width + i)
      for (let k = 0; k < 3; k++) out[at + k] = tone[k]! * (0.85 + 0.75 * h)
      out[at + 3] = 255
    }
  }
  return out
}

function shroud(clouds: NonNullable<Made['clouds']>, width: number, from: number, to: number) {
  const h = width / 2, out = new Uint8ClampedArray(4 * width * (to - from))
  for (let j = from; j < to; j++) {
    const lat = ((j + 0.5) / h - 0.5) * Math.PI, y = Math.sin(lat), r = Math.cos(lat)
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width * 2 - 1) * Math.PI, v = clouds(r * Math.cos(lon), y, -r * Math.sin(lon)), at = 4 * ((j - from) * width + i)
      out[at] = out[at + 1] = out[at + 2] = v
      out[at + 3] = 255
    }
  }
  return out
}

/** Height of the relief map from its lowest to its highest, in radii and as steep as it is drawn. */
export const depthOf = (world: Creation) => world.rise * STEEPER * 2

/** The ground that a ship lands on: the same heights, north first and in steps of two metres, as the measured grids have them. */
export function survey(world: Creation, radius: number, width = 1440): Int16Array<ArrayBuffer> {
  const m = madeOf(world), h = width / 2, out = new Int16Array(width * h), km = world.rise * radius
  for (let j = 0; j < h; j++) {
    const lat = (0.5 - (j + 0.5) / h) * Math.PI, y = Math.sin(lat), r = Math.cos(lat)
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width * 2 - 1) * Math.PI
      out[j * width + i] = clamp(Math.round(m.height(r * Math.cos(lon), y, -r * Math.sin(lon)) * km * 500), -32767, 32767)
    }
  }
  return out
}
