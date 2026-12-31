import { BufferAttribute, Color, CylinderGeometry, Group, MathUtils, Mesh, SphereGeometry, TorusGeometry, type ShaderMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { LOCK_CONTROLS, LOCK_PANEL, type Interior } from '../sim/interior.ts'
import { HATCH } from '../sim/spacewalk.ts'
import type { Board } from '../ui/board.ts'
import { parts } from './hull.ts'
import { additive, paint } from './paint.ts'

const navy = 0x152338, ink = 0x0d1523, pad = 0x283646, slate = 0x394857, steel = 0x728396, pearl = 0xc3cbd2
const bronze = 0xae6332, gold = 0xdd9c5d, cyan = 0x48ceff, ember = 0xff9942, white = 0xfff0ce
// `parts` tags these tints with a finish. In here they are painted hazard bands, beacons and floodlights, work lights,
// the door signals, and whatever follows the air: the pressure columns and the runway in the floor.
const hazard = 0x647987, lamp = 0xd7f0ff, work = 0xfff3cf, signal = 0xffad48, live = 0x3fe3ff

type Kit = ReturnType<typeof parts>

const AFT = 2.3, FORE = -3.44, BAYS = 5, BAY = (AFT - FORE) / BAYS
const bay = (i: number) => FORE + BAY * (i + 0.5)
/** Bays 1 and 2 open into lockers behind the wall. */
const recessed = (i: number) => i === 1 || i === 2
const TRAVEL = 0.93, OPENING = { x: 0.92, low: -1.23, high: 1.24 }
const PORT = { x: 0.475, half: 0.21, low: 0.06, high: 0.66 }
const JETS = [bay(1), bay(2), bay(4)]

/** A plate `d` deep around a rectangular hole: half widths `x` and `X`, heights `low` to `high` and `bottom` to `top`. */
function surround({ box }: Kit, color: number, cx: number, z: number, d: number,
  [x, low, high]: readonly [number, number, number], [X, bottom, top]: readonly [number, number, number]) {
  for (const s of [-1, 1]) box(color, cx + s * (x + X) / 2, (bottom + top) / 2, z, X - x, top - bottom, d)
  if (top > high) box(color, cx, (high + top) / 2, z, 2 * x, top - high, d)
  if (low > bottom) box(color, cx, (low + bottom) / 2, z, 2 * x, low - bottom, d)
}

/** An eight-sided section of hull `t` thick, measured on its inner face. */
function hoop({ box }: Kit, color: number, z: number, d: number, x: number, low: number, high: number, cut: number, t: number, sides = true) {
  for (const s of [-1, 1]) {
    if (sides) box(color, s * (x + t / 2), (low + high) / 2, z, t, high - low - 2 * cut + t * 0.83, d)
    box(color, 0, s > 0 ? high + t / 2 : low - t / 2, z, 2 * (x - cut) + t * 0.83, t, d)
    for (const u of [-1, 1]) {
      const out = t / Math.SQRT2 / 2, y = u > 0 ? high - cut / 2 : low + cut / 2
      box(color, s * (x - cut / 2 + out), y + u * out, z, cut * Math.SQRT2 + t * 0.83, t, d, -s * u * Math.PI / 4)
    }
  }
}

function rod({ add }: Kit, color: number, axis: 'x' | 'y' | 'z', x: number, y: number, z: number, r: number, length: number, sides = 10) {
  const g = new CylinderGeometry(r, r, length, sides)
  if (axis === 'x') g.rotateZ(Math.PI / 2)
  if (axis === 'z') g.rotateX(Math.PI / 2)
  add(g.translate(x, y, z), color)
}

/** An empty suit hung on the port wall, facing the aisle. */
function suit({ box, add }: Kit, z: number) {
  const blob = (c: number, x: number, y: number, dz: number, w: number, h: number, d: number, fine = w > 0.12) =>
    add(new SphereGeometry(1, fine ? 18 : 12, fine ? 10 : 8).scale(w, h, d).translate(x, y, z + dz), c)
  const ring = (c: number, x: number, y: number, dz: number, r: number, tube = 0.014) =>
    add(new TorusGeometry(r, tube, 4, 16).rotateX(Math.PI / 2).translate(x, y, z + dz), c)
  box(slate, -1.98, 0.2, z, 0.15, 0.76, 0.48)
  box(steel, -1.98, 0.6, z, 0.12, 0.06, 0.34)
  blob(pearl, -1.81, 0.17, 0, 0.17, 0.37, 0.25)
  blob(pearl, -1.81, -0.21, 0, 0.145, 0.16, 0.215)
  ring(bronze, -1.81, -0.12, 0, 0.172)
  box(slate, -1.65, 0.17, z, 0.09, 0.2, 0.25)
  box(steel, -1.602, 0.2, z, 0.012, 0.1, 0.19)
  for (let i = -1; i <= 1; i++) box(i ? cyan : ember, -1.596, 0.115, z + i * 0.06, 0.012, 0.016, 0.036)
  ring(steel, -1.81, 0.49, 0, 0.145, 0.022)
  blob(pearl, -1.82, 0.655, 0, 0.17, 0.185, 0.175)
  // The visor is a cap with its pole ahead, so its rim comes out round.
  add(new SphereGeometry(0.134, 20, 7, 0, 2 * Math.PI, 0, Math.PI / 2).scale(0.92, 0.62, 1).rotateZ(-Math.PI / 2).translate(-1.722, 0.66, z), gold)
  add(new TorusGeometry(0.134, 0.014, 5, 24).scale(1, 0.92, 1).rotateY(Math.PI / 2).translate(-1.722, 0.66, z), slate)
  for (const s of [-1, 1]) {
    blob(pearl, -1.8, 0.28, s * 0.29, 0.092, 0.19, 0.088)
    blob(pearl, -1.76, -0.03, s * 0.33, 0.07, 0.2, 0.07)
    ring(steel, -1.78, 0.115, s * 0.315, 0.07)
    ring(bronze, -1.745, -0.18, s * 0.335, 0.058)
    blob(slate, -1.735, -0.27, s * 0.335, 0.05, 0.095, 0.05)
    box(s < 0 ? bronze : steel, -1.715, 0.33, z + s * 0.295, 0.012, 0.05, 0.1)
    blob(pearl, -1.81, -0.45, s * 0.115, 0.105, 0.25, 0.1)
    blob(pearl, -1.81, -0.76, s * 0.12, 0.088, 0.23, 0.086)
    ring(steel, -1.81, -0.6, s * 0.118, 0.085)
    box(slate, -1.722, -0.6, z + s * 0.118, 0.03, 0.12, 0.11)
    ring(bronze, -1.81, -0.91, s * 0.12, 0.075)
    box(slate, -1.79, -0.985, z + s * 0.12, 0.26, 0.09, 0.13)
  }
}

/** Oxygen for four suits, held behind a strap. */
function bottles(kit: Kit, z: number) {
  const { box, add } = kit
  for (let i = 0; i < 4; i++) {
    const at = z + (i - 1.5) * 0.24, x = 1.84
    rod(kit, i % 2 ? steel : pearl, 'y', x, -0.32, at, 0.105, 1.3, 20)
    for (const [y, tint] of [[0.12, bronze], [-0.72, ink]] as const) rod(kit, tint, 'y', x, y, at, 0.108, 0.09, 20)
    add(new SphereGeometry(0.105, 18, 8, 0, 2 * Math.PI, 0, Math.PI / 2).translate(x, 0.33, at), i % 2 ? steel : pearl)
    rod(kit, steel, 'y', x, 0.47, at, 0.026, 0.11)
    rod(kit, bronze, 'x', x - 0.05, 0.5, at, 0.034, 0.05, 12)
    rod(kit, slate, 'y', x, 0.75, at, 0.013, 0.48, 6)
    box(cyan, x - 0.112, 0.27, at, 0.01, 0.045, 0.02)
  }
  rod(kit, bronze, 'z', 1.84, 0.98, z, 0.03, 0.96)
  box(slate, 1.725, -0.14, z, 0.025, 0.055, 0.98)
  box(gold, 1.708, -0.14, z, 0.016, 0.085, 0.09)
}

/** The tether drum above two tool cases. */
function reel(kit: Kit, z: number) {
  const { box, add } = kit
  rod(kit, steel, 'x', 1.88, 0.52, z, 0.13, 0.3, 24)
  rod(kit, bronze, 'x', 1.7, 0.52, z, 0.062, 0.05, 16)
  for (const x of [1.73, 1.98]) add(new TorusGeometry(0.36, 0.02, 6, 32).rotateY(Math.PI / 2).translate(x, 0.52, z), steel)
  for (let i = 0; i < 6; i++) add(new TorusGeometry(0.305, 0.022, 6, 28).rotateY(Math.PI / 2).translate(1.76 + i * 0.038, 0.52, z), gold)
  for (let i = 0; i < 3; i++) box(slate, 1.725, 0.52, z, 0.016, 0.7, 0.04, 0, i * Math.PI / 3)
  for (const [i, y] of [-0.3, -0.72].entries()) {
    box(steel, 1.87, y - 0.165, z, 0.38, 0.025, 1)
    box(i ? slate : pearl, 1.86, y, z, 0.32, 0.29, 0.84)
    box(ink, 1.695, y + 0.03, z, 0.012, 0.012, 0.85)
    for (const s of [-1, 1]) box(bronze, 1.69, y + 0.03, z + s * 0.27, 0.022, 0.075, 0.05)
    rod(kit, steel, 'z', 1.665, y - 0.05, z, 0.011, 0.2, 6)
  }
}

/** Marks the same heights at every station, so the shader can fill them all from one pressure. */
function gauge({ box }: Kit, x: number, z: number, face: number) {
  box(ink, x, 0.07, z, 0.1, 1.27, 0.04)
  box(live, x, 0.07, z + face * 0.022, 0.03, 1.14, 0.012)
  for (let i = 0; i <= 4; i++) box(steel, x + 0.034, -0.5 + i * 0.285, z + face * 0.022, 0.022, 0.008, 0.01)
}

function chamber() {
  const kit = parts(), { box, add } = kit
  box(ink, 0, -1.36, (AFT + HATCH) / 2, 3.24, 0.14, AFT - HATCH + 0.1)
  for (let i = 0; i < BAYS; i++) {
    const z = bay(i)
    hoop(kit, navy, z, BAY, 1.66, -1.3, 1.65, 0.26, 0.06, !recessed(i))
    for (const half of [-0.25, 0.25]) {
      const at = z + half * BAY
      box(pad, 0, -1.274, at, 1.5, 0.034, BAY / 2 - 0.018)
      for (let j = -2; j <= 2; j++) box(steel, 0, -1.256, at + j * 0.1, 1.28, 0.006, 0.022)
      for (const s of [-1, 1]) {
        box(slate, s * 1.145, -1.276, at, 0.53, 0.034, BAY / 2 - 0.018)
        box(ink, s * 0.812, -1.27, at, 0.09, 0.024, BAY / 2)
        for (const dash of [-0.14, 0.14]) box(live, s * 0.812, -1.255, at + dash, 0.034, 0.012, 0.2)
      }
    }
    for (const s of [-1, 1]) {
      box(pad, s * 1.518, 1.508, z, 0.27, 0.04, BAY - 0.17, -s * Math.PI / 4)
      box(steel, s * 0.62, 1.632, z, 0.23, 0.05, BAY - 0.13)
      box(work, s * 0.62, 1.6, z, 0.13, 0.03, BAY - 0.2)
      if (recessed(i)) {
        box(ink, s * 2.09, 0.17, z, 0.06, 2.5, BAY)
        box(slate, s * 1.87, 1.43, z, 0.44, 0.08, BAY)
        box(slate, s * 1.87, -1.08, z, 0.44, 0.08, BAY)
        box(work, s * 1.76, 1.383, z, 0.05, 0.018, BAY - 0.26)
        for (const t of [-1, 1]) {
          box(pad, s * 1.875, 0.17, z + t * (BAY / 2 - 0.035), 0.43, 2.44, 0.07)
          box(cyan, s * 1.69, 0.3, z + t * (BAY / 2 - 0.074), 0.02, 1.5, 0.01)
        }
        continue
      }
      box(pad, s * 1.645, 0.32, z, 0.05, 1.24, BAY - 0.22)
      for (const t of [-1, 1]) box(slate, s * 1.63, 0.32, z + t * 0.2, 0.05, 1.18, 0.035)
      box(white, s * 1.63, 1.13, z, 0.03, 0.022, BAY - 0.24)
      box(bronze, s * 1.632, -0.4, z, 0.07, 0.045, BAY - 0.14)
      box(slate, s * 1.622, -0.72, z, 0.09, 0.52, BAY - 0.18)
      box(steel, s * 1.572, -0.54, z + 0.3, 0.022, 0.04, 0.15)
      for (let j = 0; j < 5; j++) box(ink, s * 1.576, -0.62 - j * 0.05, z - 0.12, 0.01, 0.022, 0.42)
    }
  }
  for (let i = 0; i <= BAYS; i++) {
    const z = FORE + i * BAY
    hoop(kit, steel, z, 0.12, 1.595, -1.28, 1.6, 0.26, 0.07)
    hoop(kit, ink, z, 0.028, 1.588, -1.28, 1.592, 0.258, 0.02)
  }
  for (const [x, tint] of [[-0.17, slate], [0, bronze], [0.15, steel]] as const) rod(kit, tint, 'z', x, 1.585, (AFT + FORE) / 2, tint === bronze ? 0.028 : 0.042, AFT - FORE)
  for (const s of [-1, 1]) {
    rod(kit, ink, 'y', s * 1.12, 1.63, bay(2), 0.09, 0.05, 20)
    add(new SphereGeometry(0.06, 16, 10).scale(1, 0.8, 1).translate(s * 1.12, 1.585, bay(2)), lamp)
    // The pilot can brush the wall at 1.42 m. Everything at eye level stays behind that.
    const from = bay(3) - 0.46, to = bay(4) + 0.46
    rod(kit, gold, 'z', s * 1.55, -0.2, (from + to) / 2, 0.018, to - from)
    for (const z of [from + 0.04, (from + to) / 2, to - 0.04]) rod(kit, steel, 'x', s * 1.6, -0.2, z, 0.012, 0.1, 6)
    for (const z of JETS) {
      box(ink, s * 1.17, -1.256, z, 0.3, 0.012, 0.36)
      for (let j = 0; j < 5; j++) box(steel, s * 1.17, -1.25, z - 0.13 + j * 0.065, 0.27, 0.012, 0.018)
    }
    for (let j = 0; j < 3; j++) rod(kit, j === 1 ? bronze : steel, 'y', s * 1.61, 0.32, bay(3) - 0.08 + j * 0.08, 0.026, 1.24, 8)
  }
  suit(kit, bay(1))
  suit(kit, bay(2))
  bottles(kit, bay(1))
  reel(kit, bay(2))
  // Fire bottle and distribution box beside the inner door.
  rod(kit, 0xa93522, 'y', -1.565, 0.23, bay(4), 0.07, 0.42, 18)
  rod(kit, ink, 'y', -1.565, 0.48, bay(4), 0.03, 0.08)
  box(steel, -1.565, 0.3, bay(4), 0.15, 0.03, 0.15)
  box(slate, 1.59, 0.42, bay(4), 0.09, 0.46, 0.4)
  for (let i = 0; i < 6; i++) box(i === 4 ? ember : cyan, 1.541, 0.54 - (i >> 1) * 0.07, bay(4) + (i % 2 ? 0.07 : -0.07), 0.01, 0.02, 0.07)

  // Inner bulkhead. The walls beyond it only appear with the door open, so hide where they end.
  const inner = [0.87, -1.3, 0.84] as const
  surround(kit, slate, 0, 2.365, 0.13, inner, [1.72, -1.3, 1.7])
  surround(kit, steel, 0, 2.29, 0.07, inner, [0.99, -1.3, 0.95])
  surround(kit, signal, 0, 2.252, 0.012, [0.885, -1.3, 0.855], [0.905, -1.3, 0.875])
  box(hazard, 0, -1.25, 2.17, 1.74, 0.014, 0.13)
  gauge(kit, 1.12, 2.28, -1)
  box(ink, 0, 1.25, 2.285, 1.1, 0.32, 0.06)
  for (const s of [-1, 1]) {
    box(pad, s * 1.38, 0.2, 2.285, 0.34, 1.5, 0.05)
    box(slate, s * 1.33, -0.92, 2.27, 0.5, 0.56, 0.08)
    box(bronze, s * 1.33, -0.6, 2.26, 0.5, 0.04, 0.08)
    box(steel, s * 0.565, 1.25, 2.255, 0.02, 0.32, 0.06)
  }

  // Outer bulkhead. The leaves slide between this plate and the hull.
  const { x, low, high } = OPENING, outer = [x, low, high] as const
  surround(kit, navy, 0, -3.47, 0.06, outer, [1.72, -1.3, 1.7])
  surround(kit, steel, 0, -3.425, 0.06, outer, [1.03, -1.3, 1.3])
  surround(kit, signal, 0, -3.392, 0.012, [0.93, low, 1.248], [0.95, low, 1.268])
  for (const s of [-1, 1]) {
    box(hazard, s * 0.992, 0, -3.392, 0.05, 2.38, 0.01)
    box(steel, s * 0.565, 1.44, -3.41, 0.02, 0.27, 0.05)
  }
  box(hazard, 0, -1.25, -3.27, 1.84, 0.014, 0.15)
  box(gold, 0, -1.242, HATCH, 1.86, 0.03, 0.32)
  box(ink, 0, 1.44, -3.42, 1.1, 0.27, 0.04)
  gauge(kit, -1.13, -3.42, 1)
  // Manual override, opposite the controls.
  box(pad, -1.42, 0.07, -3.42, 0.42, 1.1, 0.05)
  box(hazard, -1.42, -0.43, -3.39, 0.42, 0.06, 0.012)
  rod(kit, steel, 'z', -1.4, 0.05, -3.36, 0.035, 0.12, 14)
  add(new TorusGeometry(0.16, 0.017, 7, 28).translate(-1.4, 0.05, -3.31), bronze)
  for (let i = 0; i < 3; i++) box(steel, -1.4, 0.05, -3.31, 0.31, 0.022, 0.016, i * Math.PI / 3)
  for (let i = 0; i < 3; i++) box(i ? cyan : ember, -1.5 + i * 0.1, 0.46, -3.392, 0.055, 0.03, 0.012)

  const p = LOCK_PANEL
  box(ink, p.x, p.y, p.z - 0.05, p.width + 0.06, p.height + 0.08, 0.08)
  box(steel, p.x, p.y + p.height / 2 + 0.05, p.z - 0.005, p.width + 0.08, 0.035, 0.1)
  for (const s of [-1, 1]) box(gold, p.x + s * (p.width / 2 + 0.018), p.y, p.z, 0.016, p.height, 0.028)
  return kit.geometry()
}

/** Half of the outer hatch, closed. Nothing stands more than 9 cm off its middle, so it clears the pocket. */
function leaf(s: number) {
  const kit = parts(), { box } = kit, { x, half, low, high } = PORT
  surround(kit, slate, s * x, HATCH, 0.12, [half, low, high], [x, -1.225, 1.235])
  box(gold, s * 0.03, 0.005, HATCH, 0.05, 2.44, 0.15)
  for (const face of [-1, 1]) {
    const z = (off: number) => HATCH + face * off
    surround(kit, steel, s * x, z(0.066), 0.03, [half, low, high], [half + 0.05, low - 0.05, high + 0.05])
    surround(kit, signal, s * x, z(0.083), 0.006, [half + 0.005, low - 0.005, high + 0.005], [half + 0.015, low - 0.015, high + 0.015])
    box(ink, s * x, -0.65, z(0.062), 0.78, 0.98, 0.02)
    for (const y of [-0.41, -0.89]) box(pad, s * x, y, z(0.072), 0.72, 0.43, 0.024)
    for (let i = 0; i < 4; i++) box(steel, s * (0.2 + i * 0.183), -0.65, z(0.08), 0.03, 0.94, 0.016)
    box(hazard, s * x, -0.075, z(0.066), 0.86, 0.085, 0.014)
    box(ink, s * x, 0.97, z(0.062), 0.78, 0.36, 0.02)
    for (let i = 0; i < 4; i++) box(slate, s * x, 0.85 + i * 0.08, z(0.074), 0.7, 0.045, 0.02)
    box(signal, s * 0.012, 0.005, z(0.077), 0.012, 2.4, 0.008)
    // Clamps reach across the seam from either side in turn.
    for (let i = 0; i < 4; i++) box(bronze, s * 0.05, -0.96 + i * 0.56 + (s > 0 ? 0.13 : -0.13), z(0.081), 0.22, 0.09, 0.016)
    rod(kit, gold, 'y', s * 0.165, 0.34, z(0.077), 0.012, 0.42, 8)
  }
  return kit.geometry()
}

/** What shows from outside through the hatch: the face of the module, its docking collar and rails. */
function collar() {
  const kit = parts(), { box, add } = kit, { x, low, high } = OPENING
  surround(kit, slate, 0, -3.73, 0.08, [x, low, high], [1.6, -1.25, 1.42])
  hoop(kit, slate, -3.73, 0.08, 1.56, -1.25, 1.4, 0.1, 0.6)
  surround(kit, steel, 0, -3.8, 0.1, [x, low, high], [1.06, -1.37, 1.35])
  surround(kit, signal, 0, -3.854, 0.012, [0.95, low - 0.03, high + 0.02], [0.975, low - 0.055, high + 0.045])
  surround(kit, hazard, 0, -3.785, 0.05, [1.06, -1.37, 1.35], [1.13, -1.44, 1.375])
  for (const s of [-1, 1]) {
    for (const y of [-0.9, 0.3, 0.9]) box(bronze, s * 1.03, y, -3.855, 0.09, 0.15, 0.05)
    for (const y of [-1.33, 1.315]) box(bronze, s * 0.5, y, -3.855, 0.15, 0.06, 0.05)
    for (const y of [-0.86, 0, 0.86]) box(pearl, s * 1.74, y, -3.78, 0.62, 0.82, 0.03)
    for (const y of [-0.47, 0.39]) box(bronze, s * 1.93, y, -3.798, 0.17, 0.02, 0.012)
    // Assist rails either side, ahead of the plating but short of the pilot's visor.
    rod(kit, gold, 'y', s * 1.29, 0.02, -3.88, 0.019, 2.1)
    for (const y of [-0.98, 0.02, 1.02]) rod(kit, steel, 'z', s * 1.29, y, -3.82, 0.014, 0.12, 8)
    for (const y of [1.55, -1.62]) {
      box(ink, s * 1.38, y, -3.81, 0.28, 0.16, 0.1)
      box(steel, s * 1.38, y + 0.09, -3.83, 0.3, 0.02, 0.14)
      box(lamp, s * 1.38, y, -3.863, 0.22, 0.09, 0.012)
    }
    box(s < 0 ? ember : cyan, s * 2.04, 0, -3.8, 0.035, 0.34, 0.03)
    for (const x of [0.86, 0]) rod(kit, steel, 'z', s * x, -1.62, -3.82, 0.014, 0.12, 8)
  }
  rod(kit, gold, 'x', 0, -1.62, -3.88, 0.019, 1.86)
  box(ink, 0, 1.52, -3.79, 1.1, 0.3, 0.05)
  gauge(kit, -1.19, -3.8, -1)
  // Tether anchor
  box(bronze, -0.9, -0.36, -3.8, 0.09, 0.14, 0.08)
  add(new TorusGeometry(0.04, 0.011, 6, 18).translate(-0.84, -0.36, -3.79), gold)
  return kit.geometry()
}

/** The module's flanks, back to where it meets the bow. */
function shell() {
  const kit = parts(), { box } = kit, from = -3.77, to = 3.2, step = (to - from) / 5
  hoop(kit, ink, (from + to) / 2, to - from, 2.12, -1.77, 1.92, 0.41, 0.05)
  for (let i = 0; i < 5; i++) {
    const z = from + step * (i + 0.5)
    hoop(kit, i === 2 ? slate : pearl, z, step - 0.05, 2.14, -1.79, 1.94, 0.415, 0.06)
    hoop(kit, steel, from + step * i + 0.06, 0.1, 2.17, -1.82, 1.97, 0.43, 0.07)
    for (const s of [-1, 1]) {
      box(ink, s * 2.205, -0.62, z, 0.03, 0.82, step - 0.34)
      for (let j = 0; j < 7; j++) box(bronze, s * 2.225, -0.62, z + (j - 3) * 0.14, 0.05, 0.76, 0.022)
      box(white, s * 2.205, 0.95, z, 0.014, 0.03, 0.42)
      rod(kit, steel, 'x', s * 2.28, 0.3, z, 0.014, 0.18, 6)
      box(slate, s * 0.8, 2.005, z, 0.5, 0.05, step - 0.4)
    }
  }
  for (const s of [-1, 1]) rod(kit, gold, 'z', s * 2.36, 0.3, (from + to) / 2, 0.02, to - from - 0.5)
  return kit.geometry()
}

/** Puffs over the floor vents while the air moves. */
function plumes() {
  return mergeGeometries([-1, 1].flatMap(s => JETS.map(z =>
    new CylinderGeometry(0.34, 0.07, 1.3, 18, 1, true).translate(0, 0.65, 0).rotateZ(s * 0.24).translate(s * 1.17, -1.25, z))))
}

/**
 * The whole module takes one draw. The vertex shader slides the hatch, and the fragment shader follows the air: work
 * lights fade with the pressure, beacons turn during a cycle, and sunlight only enters through the ports and the hatch.
 */
function finish({ uniforms: { sun, tintSun, time, alert, ripple } }: ShaderMaterial) {
  return paint({
    uniforms: {
      sun: sun!, tintSun: tintSun!, time: time!, alert: alert!, ripple: ripple!, signal: { value: new Color() },
      pressure: { value: 1 }, daylightOpen: { value: true }, outer: { value: 0 }, beacon: { value: 0 }, flow: { value: 0 }, helmet: { value: 0 },
    },
    vertexShader: `
      attribute vec4 tint;
      attribute float slide;
      uniform float outer;
      varying vec4 coat;
      varying vec3 at, n, eye, aim;
      varying vec2 trim;
      void main() {
        at = position;
        at.x += slide * outer * ${TRAVEL};
        n = normal;
        coat = tint;
        trim = uv;
        // Where the eye is and where it looks, in metres in the ship's frame. The room itself may be drawn at any scale.
        mat4 m = modelViewMatrix;
        eye = -(m[3].xyz * mat3(m)) / dot(m[0].xyz, m[0].xyz);
        aim = -vec3(m[0].z, m[1].z, m[2].z) / length(m[0].xyz);
        gl_Position = projectionMatrix * m * vec4(at,1.);
      }`,
    fragmentShader: `
      varying vec4 coat;
      varying vec3 at, n, eye, aim;
      varying vec2 trim;
      uniform vec3 sun, tintSun, signal;
      uniform float time, alert, ripple, pressure, outer, beacon, flow, helmet;
      uniform bool daylightOpen;

      float within(float x, float low, float high, float soft) {
        return smoothstep(low-soft,low+soft,x) * (1.-smoothstep(high-soft,high+soft,x));
      }
      // Follow the light back to the plane of the hatch. Its edges soften with distance like any shadow of the Sun.
      float daylight() {
        if (sun.z > -.02) return 0.;
        float far = (${HATCH.toFixed(2)} - at.z) / sun.z, soft = .006 + .0047*far;
        vec2 p = at.xy + sun.xy*far;
        float x = abs(p.x), gap = outer*${TRAVEL}, u = x - gap;
        float open = smoothstep(0.,2.*soft,-u) * within(p.y,${OPENING.low},${OPENING.high},soft);
        float port = within(u,${PORT.x - PORT.half},${PORT.x + PORT.half},soft) * within(p.y,${PORT.low.toFixed(2)},${PORT.high},soft);
        return max(open,port) * (1.-smoothstep(${OPENING.x}-soft,${OPENING.x}+soft,x));
      }
      void main() {
        vec3 N = normalize(n), ray = at-eye, V = -normalize(ray), R = reflect(-V,N);
        bool inside = at.z > ${HATCH.toFixed(2)} && abs(at.x) < 2.1 && abs(at.y-.2) < 1.52;
        float up = N.y*.5+.5, air = smoothstep(0.,1.,pressure);
        float pulse = .8 + .2*ripple*sin(time*3.4), house = mix(.2,1.,air);
        vec3 bulbs = vec3(1.,.91,.77);
        if (alert > .5) bulbs = mix(bulbs, alert > 1.5 ? vec3(1.,.05,.02) : vec3(1.,.4,.08), .78*pulse);
        float key = max(0.,dot(N,sun)), day = !daylightOpen ? 0. : inside ? daylight() : 1.;
        float edge = pow(1.-max(0.,dot(N,V)),4.);
        vec3 light = tintSun * vec3(1.,.93,.82) * key * day * (inside ? 2.2 : 1.), shine = vec3(0.);

        if (inside) {
          light += vec3(.42,.62,1.) * (.13 + .4*up) * mix(.4,1.,air);
          if (daylightOpen) light += tintSun * outer * max(0.,-sun.z) * vec3(.10,.11,.12);
          // Two rows of work lights
          for (int i = 0; i < 2; i++) {
            vec2 d = vec2(i == 0 ? -.62 : .62, 1.56) - at.xy;
            light += bulbs * house * .85 * max(0.,dot(N.xy,d)) / (dot(d,d)+.22);
          }
          float locker = smoothstep(1.64,1.72,abs(at.x));
          light += bulbs * house * locker * (.25 + .7/(1.+3.*max(0.,1.38-at.y)));
          light += vec3(.03,.33,.5) * exp(-6.*(at.y+1.25)) * (1.-.6*max(0.,N.y));
          light += signal * .28 * (exp(-2.2*(at.z+3.42)) + exp(-2.2*max(0.,2.28-at.z))) * (.35+.65*up);
          // Turning beacons, mirrored across the aisle
          if (beacon > .002) {
            vec3 b = vec3(abs(at.x)-1.12,at.y-1.58,at.z-(${bay(2)}));
            vec3 M = vec3(N.x*sign(at.x),N.yz);
            float a = time*3.6, d2 = dot(b,b);
            float beam = pow(max(0.,dot(normalize(b.xz+vec2(1e-4)),vec2(cos(a),sin(a)))),5.);
            light += vec3(1.,.38,.045) * beacon * (.3 + mix(.35,2.6*beam,ripple)) * (.12+max(0.,-dot(M,b)/sqrt(d2+.001))) / (1.+.42*d2);
          }
          // The light rows mirrored in the deck and the bulkheads
          if (R.y > .02) {
            float far = (1.585-at.y)/R.y;
            vec2 q = at.xz + R.xz*far;
            float soft = .03 + .13*min(far,3.);
            shine += bulbs * house * (.35+1.6*edge) * (1.-smoothstep(0.,soft,abs(abs(q.x)-.62)-.05)) * within(q.y,-3.4,2.2,soft);
          }
        } else {
          light += vec3(.46,.69,1.) * (.05 + .13*up);
          // Pools from the four floodlights beside the collar
          if (N.z < -.5) {
            vec2 d = vec2(abs(at.x)-1.38,abs(at.y+.035)-1.585);
            light += vec3(.62,.82,1.) * .7*exp(-2.4*dot(d,d));
          }
          light += signal * .4 * exp(-5.*abs(max(abs(at.x)-.96,abs(at.y)-1.26))) * step(at.z,-3.6);
        }
        float glint = pow(max(0.,dot(R,sun)),40.) * step(.001,key) * day;
        shine += tintSun * glint * 1.4;
        if (helmet > .002) {
          float cone = .03 + smoothstep(.84,.98,dot(-V,aim));
          vec3 beam = vec3(2.5,2.9,3.4) * helmet * cone / (1.+.02*dot(ray,ray));
          light += beam * max(0.,dot(N,V));
          shine += beam * pow(max(0.,dot(N,V)),60.) * .35;
        }

        vec3 base = coat.rgb;
        vec2 rim = min(trim,1.-trim) / max(fwidth(trim),vec2(.0001));
        float bevel = 1.-smoothstep(.15,1.7,min(rim.x,rim.y));
        float lines = dot(at,vec3(41.,535.,231.)), grain = (1.-smoothstep(.35,2.4,fwidth(lines))) * sin(lines);
        float polish = .1 + .5*max(base.r,max(base.g,base.b));
        if (coat.a < -1.5) {
          // Padded inserts have a soft welt and a recessed double seam.
          vec2 inset = abs(abs(trim-.5)-.44);
          base *= 1.12 + .09*grain - .4*(1.-smoothstep(.004,.012,min(inset.x,inset.y)));
          polish = .12;
        } else if (coat.a < -.5) {
          float band = (at.x+at.y+at.z)*7.5, aa = max(fwidth(band),.001);
          float stripe = smoothstep(.25-aa,.25+aa,abs(fract(band)-.5));
          base = mix(vec3(.012,.014,.018),vec3(.82,.36,.035),mix(stripe,.5,smoothstep(.3,.9,aa)));
        } else base *= .97 + .035*grain;
        vec3 color = base*light + polish*shine + bevel*(.014+.05*base)*(light+.12);
        if (inside) {
          float corner = abs(N.y) > .5 ? 1.68-abs(at.x) : min(at.y+1.29,1.66-at.y);
          color *= .5 + .5*smoothstep(0.,.42,max(corner,.12*step(1.68,abs(at.x))));
        }

        if (coat.a > .5) {
          color = coat.rgb;
          if (coat.a > 4.5) {
            if (at.y > -1.) {
              float level = mix(-.5,.64,pressure), aa = fwidth(at.y)+.002;
              color = mix(color*.045, mix(signal,color,.25)*1.25, 1.-smoothstep(level-aa,level+aa,at.y));
            } else {
              // The runway runs the way the pilot is headed.
              float wave = pow(.5+.5*sin(at.z*2.6+flow*time*5.4),5.);
              color *= mix(.42,mix(.8,.16+1.5*wave,ripple),abs(flow));
            }
          } else if (coat.a > 3.5) color = signal * (1. + .3*beacon*ripple*sin(time*5.4));
          else if (coat.a > 2.5) color = coat.rgb * bulbs * mix(.1,1.,air);
          else if (coat.a > 1.5) color = inside ? vec3(1.,.36,.035) * mix(.05,3.4*pulse,beacon) : coat.rgb*2.6;
          else color *= mix(.55,1.,air);
        }
        gl_FragColor = vec4(color,1.);
      }`,
  })
}

function vapour() {
  return paint({
    ...additive,
    uniforms: { time: { value: 0 }, mist: { value: 0 }, flow: { value: 0 } },
    vertexShader: `
      varying vec2 p;
      varying vec3 n, view;
      void main() {
        p = uv;
        n = normalMatrix * normal;
        vec4 v = modelViewMatrix * vec4(position,1.);
        view = v.xyz;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `
      varying vec2 p;
      varying vec3 n, view;
      uniform float time, mist, flow;
      void main() {
        float soft = pow(abs(dot(normalize(n),normalize(view))),2.2);
        float drift = time*7.*flow, swirl = p.x*6.28319;
        float curl = .6 + .25*sin(p.y*11.+drift+2.*sin(swirl*2.)) + .15*sin(p.y*23.+drift*1.7-swirl*3.);
        float fade = smoothstep(0.,.07,p.y) * pow(1.-p.y,1.6);
        gl_FragColor = vec4(vec3(.5,.66,.8) * (1.8*mist*soft*fade*curl),1.);
      }`,
  })
}

const SAFE = new Color(0x4fe3a1), MOVING = new Color(0xffa034), CLEAR = new Color(0x4fcfff)
const DETAIL: Record<typeof LOCK_CONTROLS[number], string> = {
  'Cycle out': 'Vent, then open the hatch', 'Cycle in': 'Close up and fill with air', 'Cancel cycle': 'Reverse safely',
}

const LINK_DETAIL = { ...DETAIL, 'Cycle out': 'Open to station', 'Cycle in': 'Seal docking link' }

/** The chamber, its hatch and the hull around them, in the frame of the captain's seat. */
export function airlock(cabin: ShaderMaterial, screen: (width: number, height: number, metres: number) => Board) {
  const pieces = [chamber(), leaf(-1), leaf(1), collar(), shell()]
  const room = pieces.slice(0, -1).reduce((n, g) => n + g.index!.count, 0)
  pieces.forEach((g, i) => {
    const slide = i === 1 ? -1 : i === 2 ? 1 : 0
    g.setAttribute('slide', new BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(slide), 1))
  })
  const body = new Mesh(mergeGeometries(pieces), finish(cabin)), gas = new Mesh(plumes(), vapour())
  // The pilot is always inside its bounds or arriving. Drawing it early also readies the shaders in the closed lift.
  body.frustumCulled = gas.frustumCulled = false
  gas.renderOrder = 8

  const sign = screen(1020, 240, 1.02), controls = screen(456, 832, LOCK_PANEL.width)
  const far = sign.mesh.clone(), outside = sign.mesh.clone()
  sign.mesh.position.set(0, 1.44, -3.395)
  far.position.set(0, 1.25, 2.25)
  outside.position.set(0, 1.52, -3.82)
  far.rotation.y = outside.rotation.y = Math.PI
  controls.mesh.position.set(LOCK_PANEL.x, LOCK_PANEL.y, LOCK_PANEL.z)
  const root = new Group()
  root.add(body, gas, sign.mesh, far, outside, controls.mesh)
  const u = body.material.uniforms, g = gas.material.uniforms
  let last = 0

  function write(v: Interior) {
    const { airlock: lock } = v, state = lock.status.split(' · ', 1)[0]!
    // The columns move smoothly. Steps of five spare the lettering a texture upload every frame.
    const pressure = Math.ceil(lock.pressure * 20) * 5 + '%'
    const tint = lock.sealed ? '#8df3c1' : lock.cycling ? '#ffb970' : '#8ee2ff'
    const inner = v.door === 0 ? 'Closed' : v.door === 1 ? 'Open' : 'Moving'
    const outer = lock.outer === 0 ? 'Closed' : lock.outer === 1 ? 'Open' : 'Moving'
    sign.write([state, pressure, tint, inner, outer].join(), c => {
      c.fillStyle = '#071523'
      c.fillRect(0, 0, sign.width, sign.height)
      c.fillStyle = tint
      c.fillRect(0, 0, 14, sign.height)
      sign.line(state, 46, 76, 72, tint, 640)
      sign.line('Inner', 46, 180, 44, '#8ba6bb', 110)
      sign.line(inner, 160, 180, 50, '#f2fbff', 170)
      sign.line('Outer', 372, 180, 44, '#8ba6bb', 110)
      sign.line(outer, 488, 180, 50, '#f2fbff', 170)
      sign.line(pressure, 734, 88, 124, '#f2fbff', 262)
      sign.line('Pressure', 738, 184, 44, '#8ba6bb', 250)
    })
    const keys = LOCK_CONTROLS.map(key => v.disabled(key) ? 'off' : v.active(key) ? 'on' : 'ready')
    const detail = v.station.linked ? LINK_DETAIL : DETAIL
    controls.write([state, pressure, tint, keys, v.station.linked].join(), c => {
      c.fillStyle = '#071523'
      c.fillRect(0, 0, controls.width, controls.height)
      controls.line('AIRLOCK', 26, 46, 40, '#8ee2ff', 200)
      c.textAlign = 'right'
      controls.line(pressure, 430, 46, 54, '#f2fbff', 170)
      c.textAlign = 'left'
      controls.line(state, 26, 120, 50, tint, 404)
      const unit = controls.height / LOCK_PANEL.height
      LOCK_CONTROLS.forEach((key, i) => {
        const y = unit * (LOCK_PANEL.top + i * LOCK_PANEL.row), off = keys[i] === 'off', on = v.active(key)
        c.fillStyle = on ? '#4b3519' : off ? '#0c1c2b' : '#17405a'
        c.fillRect(18, y, 420, unit * LOCK_PANEL.row - 18)
        c.fillStyle = on ? '#ffb970' : off ? '#2b4155' : '#8ee2ff'
        c.fillRect(18, y, 9, unit * LOCK_PANEL.row - 18)
        controls.line(key, 50, y + 68, 60, on ? '#ffd7a6' : off ? '#74889b' : '#edfbff', 370)
        controls.line(detail[key], 50, y + 131, 35, off ? '#5b7084' : '#aecfdd', 370)
      })
    })
  }

  function update(v: Interior, time: number) {
    const { airlock: lock } = v, dt = MathUtils.clamp(time - last, 0, 0.1)
    last = time
    const flow = lock.sealed ? 0 : lock.departing ? 1 : -1
    u.signal!.value.lerp(lock.sealed ? SAFE : lock.cycling ? MOVING : CLEAR, 1 - Math.exp(-7 * dt))
    u.beacon!.value = MathUtils.damp(u.beacon!.value, lock.cycling ? 1 : 0, 5, dt)
    u.daylightOpen!.value = !v.station.linked
    u.pressure!.value = lock.pressure
    u.outer!.value = MathUtils.smootherstep(lock.outer, 0, 1)
    u.flow!.value = flow
    // The suit lamp comes up as the air leaves, so nothing jumps on the way through the hatch.
    u.helmet!.value = v.suit.lamp ? 1 - lock.pressure : 0
    g.time!.value = time
    g.flow!.value = flow
    g.mist!.value = Math.sin(Math.PI * lock.pressure)
    gas.visible = v.inLift || lock.pressure > 0 && lock.pressure < 1
    body.geometry.setDrawRange(0, v.eva ? Infinity : room)
    outside.visible = v.eva
    write(v)
  }
  u.signal!.value.copy(SAFE)
  return { root, update }
}
