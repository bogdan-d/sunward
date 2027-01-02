import { Vector3 } from 'three'
import { chance, type Creation } from './creation.ts'

/** One block, pillar or dome, in metres from the middle of the site. */
export interface Piece { shape: 0 | 1 | 2; x: number; z: number; wide: number; tall: number; deep: number; turn: number; lean: number; kind: number }

/** Streets around a square, with towers that time has broken off at every height. */
function city(random: () => number): Piece[] {
  const list: Piece[] = []
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
    const x = i * 34 + (random() - 0.5) * 8, z = j * 34 + (random() - 0.5) * 8, r = Math.hypot(x, z)
    if (r < 30 || r > 215 || random() < 0.24) continue
    const tall = (8 + 62 * random() ** 2.2) * (1.2 - r / 260), wide = 9 + 9 * random()
    list.push({ shape: 0, x, z, wide, tall, deep: 9 + 9 * random(), turn: 0, lean: random() < 0.2 ? (random() - 0.5) * 0.35 : 0, kind: 0 })
    // Rubble at the foot
    for (let k = 0; k < 2; k++) list.push({ shape: 0, x: x + (random() - 0.5) * 24, z: z + (random() - 0.5) * 24, wide: 1.5 + 3 * random(), tall: 1 + 2 * random(), deep: 1.5 + 3 * random(), turn: random() * 3, lean: (random() - 0.5), kind: 0 })
  }
  for (let k = 0; k < 12; k++) { const a = k / 12 * 2 * Math.PI; list.push({ shape: 1, x: 24 * Math.cos(a), z: 24 * Math.sin(a), wide: 1.5, tall: random() < 0.3 ? 4 : 13, deep: 1.5, turn: 0, lean: 0, kind: 0 }) }
  return list
}
/** Ribs of domes that once held air, and the masts between. */
function domes(random: () => number): Piece[] {
  const list: Piece[] = [{ shape: 2, x: 0, z: 0, wide: 34, tall: 30, deep: 34, turn: 0, lean: 0, kind: 1 }]
  for (let k = 0; k < 11; k++) {
    const a = k * 2.4, r = 52 + k * 11, size = 11 + 15 * random()
    list.push({ shape: 2, x: r * Math.cos(a), z: r * Math.sin(a), wide: size, tall: size * 0.85, deep: size, turn: a, lean: 0, kind: 1 })
    list.push({ shape: 1, x: (r - size - 6) * Math.cos(a + 0.2), z: (r - size - 6) * Math.sin(a + 0.2), wide: 0.5, tall: 16 + 12 * random(), deep: 0.5, turn: 0, lean: (random() - 0.5) * 0.2, kind: 1 })
    list.push({ shape: 0, x: (r + size + 5) * Math.cos(a), z: (r + size + 5) * Math.sin(a), wide: 6 + 5 * random(), tall: 3 + 2 * random(), deep: 5, turn: a, lean: 0, kind: 1 })
  }
  return list
}
/** An avenue between lights, up to a door that is cut for giants. Behind the pillars the seeds sleep in rows. */
function shelter(random: () => number): Piece[] {
  const list: Piece[] = []
  for (let k = 0; k < 14; k++) for (const s of [-1, 1]) {
    list.push({ shape: 0, x: s * 13, z: 16 + k * 11, wide: 2.6, tall: 17, deep: 2.6, turn: 0, lean: 0, kind: 2 })
    for (let n = 0; n < 2; n++) list.push({ shape: 1, x: s * (22 + n * 7), z: 16 + k * 11 + 5 * random(), wide: 1.9, tall: 5.2, deep: 1.9, turn: 0, lean: 0, kind: 3 })
  }
  list.push({ shape: 0, x: 0, z: -26, wide: 46, tall: 44, deep: 12, turn: 0, lean: 0, kind: 4 })
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) list.push({ shape: 0, x: s * (30 + 14 * k), z: -24 + 5 * k, wide: 15, tall: 34 - 9 * k, deep: 13, turn: 0, lean: 0, kind: 2 })
  return list
}
const PLANS: Record<string, (random: () => number) => Piece[]> = { scorched: city, desert: domes, living: domes, frozen: shelter }

const made = new WeakMap<Creation, Piece[]>()
/** What stands at the site of a world, if it has one. The same plan is drawn and walked through. */
export function ruinsOf(world: Creation): Piece[] | undefined {
  if (world.wonder !== 'ruins') return
  let list = made.get(world)
  if (!list) made.set(world, list = PLANS[world.kind]?.(chance(world.seed)) ?? [])
  return list
}
/** East and north at a place, as the plans have them. */
export function axes(spot: Vector3, east: Vector3, north: Vector3) {
  east.set(spot.z, 0, -spot.x).normalize()
  north.crossVectors(spot, east)
}

const east = new Vector3(), north = new Vector3()
/** Push somebody of this width, in metres, out of the walls. Returns whether they touched one. */
export function keepOut(world: Creation, spot: Vector3, up: Vector3, radius: number, wide: number) {
  const list = ruinsOf(world)
  if (!list) return false
  axes(spot, east, north)
  const metres = radius * 1000
  let x = up.dot(east) * metres, z = up.dot(north) * metres, hit = false
  if (Math.hypot(x, z) > 320 || up.dot(spot) < 0) return false
  for (const p of list) {
    // Domes are open, and nobody stumbles over what is lower than a step.
    if (p.shape === 2 || p.tall < 1.2) continue
    const dx = x - p.x, dz = z - p.z
    if (p.shape === 1 || p.turn) {
      const reach = Math.max(p.wide, p.deep) / 2 + wide, d = Math.hypot(dx, dz)
      if (d >= reach) continue
      const k = reach / (d || 1)
      x = p.x + (d ? dx : 1) * k
      z = p.z + dz * k
    } else {
      const w = p.wide / 2 + wide - Math.abs(dx), h = p.deep / 2 + wide - Math.abs(dz)
      if (w <= 0 || h <= 0) continue
      if (w < h) x += Math.sign(dx || 1) * w
      else z += Math.sign(dz || 1) * h
    }
    hit = true
  }
  if (hit) up.copy(spot).addScaledVector(east, x / metres).addScaledVector(north, z / metres).normalize()
  return hit
}
