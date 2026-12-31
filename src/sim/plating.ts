import { wreckDistance } from './boarding.ts'
import { Vector3 } from 'three'
import type { Interior } from './interior.ts'

export const HATCH = -3.6
export const BOW = 30.4
const scale = 17.5
const { abs, max, min, sqrt } = Math

// Outline of a solid of revolution, from one end of the axis to the other.
// Horizontal steps are real terraces. Bake the segments once for tether probes.
function profile(...outline: [radius: number, along: number][]) {
  const segments = outline.slice(1).map(([r, h], i) => {
    const [x, y] = outline[i]!, dx = r - x, dy = h - y
    return { x, y, dx, dy, end: h, inv: 1 / (dx * dx + dy * dy) }
  })
  return (radius: number, along: number, stretch = 1) => {
    let best = Infinity, inside = false
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i]!
      const x = radius - s.x, y = along - s.y
      if (y >= 0 && along < s.end && x * s.dy < y * s.dx) inside = true
      const t = max(0, min(1, (x * s.dx + y * s.dy) * s.inv))
      const dr = (x - t * s.dx) * stretch, dh = y - t * s.dy
      best = min(best, dr * dr + dh * dh)
    }
    return inside ? -sqrt(best) : sqrt(best)
  }
}

// Cruiser mesh coordinates. Include the rings in the envelope of each deck.
const saucer = profile(
  [0, -.192], [.15, -.192], [.224, -.174], [.284, -.148], [.368, -.136],
  [.56, -.111], [.73, -.085], [.82, -.072], [.88, -.051], [.98, -.051],
  [1, .0475], [.97, .089], [.89, .124], [.73, .142], [.58, .162],
  [.372, .178], [.343, .226], [.34, .303], [.322, .31], [.273, .399], [.183, .455], [.083, .48], [0, .491],
)
const keel = profile(
  [0, -.74], [.149, -.6], [.22, -.4], [.27, -.12], [.29, .23], [.29, .43],
  [.269, .73], [.228, .965], [.21, 1.12], [.215, 1.16], [.207, 1.29], [.174, 1.32], [0, 1.36],
)
const pod = profile(
  [0, -.17], [.065, -.136], [.092, -.08], [.107, -.02], [.124, .089], [.143, .308],
  [.16, .59], [.16, 1.14], [.134, 1.49], [.134, 1.66], [.116, 1.73],
  [.088, 1.79], [.057, 1.83], [0, 1.83],
)

function box(x: number, y: number, z = -Infinity) {
  const a = max(x, 0), b = max(y, 0), c = max(z, 0)
  return min(0, max(x, y, z)) + sqrt(a * a + b * b + c * c)
}

// Round the inside of a joint so a walker can turn from one plate onto the next.
function join(a: number, b: number, width = .05) {
  const overlap = max(0, width - abs(a - b))
  return min(a, b) - overlap * overlap / (4 * width)
}

const cy = Math.cos(.34), sy = Math.sin(.34), cr = Math.cos(.36), sr = Math.sin(.36)

function clearance(px: number, py: number, pz: number) {
  const x = abs(px) / scale, y = py / scale, z = (pz - BOW) / scale
  const fore = z + .71, r = sqrt(x * x + (fore / .88) ** 2)
  // Correct the radial part of the gap for the saucer's shorter fore-aft axis.
  let d = saucer(r, y, r ? sqrt(x * x + fore * fore) / r : 1)
  if (pz - 3.2 < scale * (d + .05)) {
    // Round over the four chamfers of the airlock without rounding its front face.
    const section = box(abs(px) - 1.54, abs(py - .075) - 1.265) - .7
    const shroud = box(section, abs(pz + .325) - 3.525)
    d = join(d, shroud / scale)
  }
  if (z + 1.169 < d + .05) {
    const lamp = box(abs(x - .456) - .078, abs(y + .042) - .03, abs(z + 1.472) - .058)
    const gun = box(abs(x - .59) - .07, abs(y - .108) - .057, abs(z + 1.30) - .131)
    d = join(d, min(lamp, gun), .025)
  }
  if (-.74 - z < d + .05) {
    const h = (y + .059) / .89
    const spine = box(x - .116, abs(y - .137) - .079, abs(z - .11) - .46)
    const light = box(abs(x - .14) - .07, abs(y - .044) - .036, abs(z - 1.058) - .066)
    d = join(d, join(keel(sqrt(x * x + h * h), z, .95), min(spine, light)))
  }
  if (-.17 - z < d + .05) {
    const dx = x - .88, dy = y - .262
    d = join(d, pod(sqrt(dx * dx + dy * dy), z))
  }
  if (.35 - z < d + .05) {
    // Fold port onto starboard, then undo the mounting yaw and roll.
    const dx = x - .47, dy = y - .02, dz = z - .68
    const u = cy * dx + sy * dz, w = cy * dz - sy * dx
    d = join(d, box(abs(cr * u + sr * dy) - .49, abs(cr * dy - sr * u) - .085, abs(w) - .128))
  }
  // Clearance for the moving dish includes the full sweep of its rim.
  const u = abs(px)
  let gap = d * scale
  if (py + gap > 2 && pz + gap > 12 && pz - gap < 34) {
    const mast = box(u - .78, abs(py - 6.1) - 2.45, abs(pz - 33) - .21)
    const array = sqrt((u - 10.24) ** 2 + (py - (px < 0 ? 4.7 : 3.55)) ** 2 + (pz - 25.02) ** 2)
    const panels = box(abs(u - 11.4) - 2.9, abs(py - 2.65) - .47, abs(pz - 17.65) - 4.15)
    const t = max(0, min(1, ((u - 9.96) * 3.09 + (py - 2) * 2.77 + (pz - 28.42) * 3.18) / 27.33))
    const truss = sqrt((u - 9.96 - 3.09*t) ** 2 + (py - 2 - 2.77*t) ** 2 + (pz - 28.42 - 3.18*t) ** 2)
    gap = join(gap, min(mast, array - (px < 0 ? 1.94 : 1.18), panels, truss - .46), .32)
  }
  return gap
}

/** Signed metres to Asteria's plating in airlock coordinates. The hatch is solid here. */
export function hullDistance(p: Vector3, normal?: Vector3, boarding = false): number {
  const { x, y, z } = p
  const d = clearance(x, y, z)
  if (boarding && z < d - 24 && wreckDistance(p) < d) return wreckDistance(p, normal)
  if (normal) {
    const e = .01
    normal.set(
      clearance(x + e, y, z) - clearance(x - e, y, z),
      clearance(x, y + e, z) - clearance(x, y - e, z),
      clearance(x, y, z + e) - clearance(x, y, z - e),
    ).normalize()
    if (!normal.lengthSq()) normal.y = 1
  }
  return d
}

const normal = new Vector3(), wish = new Vector3(), before = new Vector3()
const stance = 1.4

/** Transport a held stride around the rim without rotating the viewer. */
export class Boots {
  active = false
  follow = false
  private readonly heading = new Vector3()
  private readonly stride = new Vector3()

  constructor(private readonly cabin: Interior) {}

  get available() {
    const gap = this.cabin.clearance(this.cabin.position)
    return gap >= 0 && gap <= 2
  }

  toggle() {
    const { position, suit } = this.cabin
    if (this.active) {
      this.active = false
      this.cabin.clearance(position, normal)
      suit.velocity.addScaledVector(normal, .45)
      suit.drifting = true
    } else if (this.available) {
      this.active = true
      this.follow = false
      this.heading.setScalar(0)
      suit.velocity.setScalar(0)
    }
  }

  step(dt: number) {
    if (!this.active || dt <= 0) return
    const { position, angles, move, fast, suit } = this.cabin
    const speed = suit.brake ? 0 : min(1, move.length()) * (fast ? 2.45 : 1.35)
    wish.copy(move).normalize().applyEuler(angles)
    const gap = this.cabin.clearance(position, normal)
    if (this.follow && !this.cabin.turn.z) {
      // Roll only by request. Keep the look direction fixed and ignore the
      // ambiguous horizon when looking straight down at the surface.
      before.set(0, 1, 0).applyEuler(angles)
      const up = before.dot(normal)
      const right = before.set(1, 0, 0).applyEuler(angles).dot(normal)
      if (up * up + right * right > .04) angles.z -= max(-dt * .65, min(dt * .65, Math.atan2(right, up)))
    }
    if (!speed) this.heading.setScalar(0)
    else if (this.heading.dot(wish) < .5) {
      this.heading.copy(wish)
      this.stride.copy(wish).projectOnPlane(normal)
      // Facing the wall head-on, forward climbs towards the top of the visor.
      if (this.stride.lengthSq() < .04) {
        this.stride.set(0, move.z > 0 ? -1 : 1, 0).applyEuler(angles)
        if (abs(this.stride.dot(normal)) > .95) this.stride.set(0, 0, -Math.sign(move.y)).applyEuler(angles)
      }
    } else {
      // Transport a continuous stride around the limb, even as the pilot
      // looks around. Reprojecting the original input here reverses it.
      before.crossVectors(this.heading, wish)
      const turn = Math.atan2(before.dot(normal), this.heading.dot(wish))
      this.stride.applyAxisAngle(normal, turn)
      this.heading.copy(wish)
    }
    this.stride.projectOnPlane(normal).normalize()
    suit.velocity.copy(this.stride).multiplyScalar(speed)
    before.copy(position)
    position.addScaledVector(suit.velocity, dt)
    // Settle into a standing position gradually, including after a close catch.
    const correction = stance - gap
    position.addScaledVector(normal, max(-2 * dt, min(2 * dt, correction)))
    if (this.cabin.clearance(position) < 0) {
      position.copy(before)
      suit.velocity.setScalar(0)
    }
  }
}
