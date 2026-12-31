import { BoxGeometry, BufferAttribute, type BufferGeometry, CylinderGeometry, Group, LatheGeometry, MathUtils, Matrix4, Mesh, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3, type WebGLRenderer } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Interior } from '../sim/interior.ts'
import { around, fittings } from '../sim/rails.ts'
import { BOW } from '../sim/spacewalk.ts'
import { Board } from '../ui/board.ts'
import { calm } from './camera.ts'
import lamps from './glsl/lamps.glsl?raw'
import { parts, type cruiser } from './hull.ts'
import { additive, paint } from './paint.ts'

const navy = 0x152338, ink = 0x0d1523, pad = 0x283646, slate = 0x394857, steel = 0x728396, pearl = 0xc3cbd2
const bronze = 0xae6332, gold = 0xdd9c5d, cyan = 0x48ceff, ember = 0xff9942, white = 0xfff0ce, hazard = 0x647987
// Finishes beyond those `parts` tags by colour.
const FINS = -3, ROOM = 6, HOME = 7, BEACON = 8, STROBE = 9

type Kit = ReturnType<typeof parts>

const SIDES = [-1, 1] as const
const UP = new Vector3(0, 1, 0), FORE = new Vector3(0, 0, -1)
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z)
const basis = new Matrix4(), turn = new Quaternion()

/** The dome stands on the saucer. `y` is its sill and the deck inside is 6 cm lower. */
const DOME = { y: 5.42, z: 17.975, radius: 5.35, height: 3, squash: 0.88 }
const DECK = 5.36
/** The dish turns about this point. */
const PIVOT = around(-128, 13, 4.7)

/** Add a piece, with a finish if its colour doesn't already name one. */
function put({ add }: Kit, color: number, g: BufferGeometry, finish?: number) {
  add(g, color)
  if (finish === undefined) return
  const tint = g.getAttribute('tint') as BufferAttribute
  for (let i = 0; i < tint.count; i++) tint.setW(i, finish)
}

/** Stand a piece that faces +Z on a surface with normal `n`, turned so that its +Y points along `up`. */
function seat(g: BufferGeometry, p: Vector3, n: Vector3, up: Vector3) {
  const x = new Vector3().crossVectors(up, n).normalize()
  return g.applyMatrix4(basis.makeBasis(x, new Vector3().crossVectors(n, x), n).setPosition(p))
}

function rod(kit: Kit, color: number, a: Vector3, b: Vector3, r: number, end = r, sides = 8, finish?: number) {
  const along = b.clone().sub(a), length = along.length()
  const g = new CylinderGeometry(end, r, length, sides, 1, r < 0.03)
  put(kit, color, g.applyQuaternion(turn.setFromUnitVectors(UP, along.divideScalar(length))).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), finish)
}

const ball = (kit: Kit, color: number, p: Vector3, r: number, finish?: number) =>
  put(kit, color, new SphereGeometry(r, r > 0.08 ? 16 : 8, r > 0.08 ? 10 : 5).translate(p.x, p.y, p.z), finish)

// The ellipsoids of the flight model, in metres. Detail sits on the plates the pilot actually sees.
const oval = (x: number, y: number, z: number, w: number, h: number, d: number) =>
  ({ at: vec(x, y, z).multiplyScalar(17.5).add(vec(0, 0, BOW)), r: vec(w, h, d).multiplyScalar(17.5) })
const TOP = oval(0, 0.076, -0.71, 0.955, 0.099, 0.836), UNDER = oval(0, -0.035, -0.71, 0.88, 0.084, 0.76)
const COWL = SIDES.map(s => oval(s * 0.88, 0.307, 0.78, 0.144, 0.114, 0.861))

/** Move a point along one axis onto an ellipsoid. Returns the normal there. */
function settle(p: Vector3, { at, r }: typeof TOP, axis: 'x' | 'y', side: number) {
  const d = p.clone().sub(at).divide(r)
  d[axis] = 0
  d[axis] = side * Math.sqrt(Math.max(0, 1 - d.lengthSq()))
  p.copy(d).multiply(r).add(at)
  return d.divide(r).normalize()
}

const LABELS = [
  ['A-07', 'OXYGEN SERVICE'], ['A-12', 'AVIONICS BAY'], ['B-03', 'COOLANT LOOP'], ['B-11', 'BATTERY BUS'],
  ['C-04', 'HYDRAULICS'], ['C-09', 'DATA LINK'], ['E-02', 'DRIVE IGNITER'], ['E-06', 'INJECTOR ACCESS'],
  ['HOT', 'RADIATOR  ·  NO STEP'], ['▲', 'AIRLOCK'], ['HOIST', '500 KG'], ['SV-01', 'DOCKING PORT'],
] as const
type Label = typeof LABELS[number][0] | 'ASTERIA'

/** All lettering shares one texture and one draw. */
function lettering(renderer: WebGLRenderer) {
  const sheet = new Board(renderer, 1024, 1024, 1), quads: BufferGeometry[] = []
  const map = sheet.mesh.material.map!
  map.colorSpace = SRGBColorSpace
  const font = "'Ysabeau Office Variable', sans-serif"
  sheet.write('hull', c => {
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    c.fillStyle = '#16273a'
    c.font = '700 210px ' + font
    c.letterSpacing = '26px'
    c.fillText('ASTERIA', 525, 116, 960)
    c.letterSpacing = '0px'
    c.fillStyle = '#c9672c'
    c.fillRect(40, 222, 944, 12)
    c.textAlign = 'left'
    LABELS.forEach(([id, name], i) => {
      const x = i % 2 * 512, y = 256 + (i >> 1) * 128, warm = id === 'HOT' || id === 'HOIST'
      c.fillStyle = warm ? '#b54716' : '#16273a'
      c.fillRect(x + 12, y + 18, 9, 92)
      c.font = '700 64px ' + font
      c.fillText(id, x + 38, y + 46, 460)
      c.font = '600 38px ' + font
      c.fillText(name, x + 38, y + 95, 460)
    })
  })
  function write(label: Label, p: Vector3, n: Vector3, up: Vector3, width: number) {
    const i = LABELS.findIndex(([id]) => id === label), name = i < 0
    const g = new PlaneGeometry(width, width / 4), uv = g.getAttribute('uv')
    for (let j = 0; j < 4; j++) uv.setXY(j, name ? uv.getX(j) : (i % 2 + uv.getX(j)) / 2, name ? 0.75 + uv.getY(j) / 4 : (5 - (i >> 1) + uv.getY(j)) / 8)
    quads.push(seat(g, p, n, up))
  }
  return { map, write, geometry: () => mergeGeometries(quads) }
}

type Lettering = ReturnType<typeof lettering>

/** Regions hidden on their own when the pilot is far away: a structural mesh, and small fittings only seen from near by. */
function regions() {
  const list = Array.from({ length: 6 }, () => ({ frame: parts(), trim: parts() }))
  const find = (p: Vector3) => list[Math.abs(p.x) > 11.6 && p.z > 27 ? p.x < 0 ? 4 : 5 : (p.y < 0 ? 2 : 0) + (p.z > DOME.z ? 1 : 0)]!
  return { list, find }
}
type Regions = ReturnType<typeof regions>

/** A removable panel: a shadowed seam, a plate, its fasteners, a pull and a number. */
function access({ find }: Regions, text: Lettering, label: Label, p: Vector3, n: Vector3, up: Vector3, w: number, h: number, color = pearl) {
  const { frame, trim } = find(p)
  const block = (kit: Kit, tint: number, x: number, y: number, z: number, a: number, b: number, d: number) =>
    put(kit, tint, seat(new BoxGeometry(a, b, d).translate(x, y, z), p, n, up))
  block(frame, ink, 0, 0, 0, w + 0.07, h + 0.07, 0.07)
  block(frame, color, 0, 0, 0.02, w, h, 0.07)
  for (const s of SIDES) {
    block(trim, slate, s * w * 0.3, -h / 2 - 0.015, 0.035, 0.16, 0.05, 0.06)
    for (const t of [-1, 0, 1]) if (t || h > 0.8)
      put(trim, slate, seat(new CylinderGeometry(0.021, 0.021, 0.02, 6).rotateX(Math.PI / 2).translate(s * (w / 2 - 0.06), t * (h / 2 - 0.06), 0.06), p, n, up))
    block(trim, steel, s * 0.12, h / 2 - 0.16, 0.08, 0.022, 0.03, 0.07)
  }
  block(trim, gold, 0, h / 2 - 0.16, 0.118, 0.27, 0.032, 0.022)
  text.write(label, p.clone().addScaledVector(n, 0.062).addScaledVector(up, -h * 0.12), n, up, Math.min(w * 0.82, 0.86))
}

function handrails({ find }: Regions) {
  const knots: Vector3[] = []
  for (const { a, b } of fittings.rails) {
    const { frame, trim } = find(a.clone().lerp(b, 0.5))
    rod(frame, gold, a, b, 0.019)
    for (const p of [a, b]) {
      if (knots.some(k => k.distanceToSquared(p) < 1e-4)) continue
      knots.push(p)
      ball(trim, steel, p, 0.027)
    }
  }
  for (const { a, b } of fittings.posts) {
    const { frame, trim } = find(a), along = b.clone().sub(a).normalize()
    rod(frame, steel, a, b, 0.015, 0.015, 6)
    // A light on every post. The shader sends a pulse along them towards the hatch.
    const lit = a.clone().addScaledVector(along, 0.045)
    rod(frame, cyan, lit, lit.clone().addScaledVector(along, 0.05), 0.026, 0.026, 6, HOME)
    rod(trim, slate, lit.clone().addScaledVector(along, 0.05), lit.clone().addScaledVector(along, 0.065), 0.032, 0.032, 8)
  }
}

/** A pane opening onto a cabin drawn by the shader. Its `uv` is in metres from the middle. The tint picks the room. */
function pane(kit: Kit, p: Vector3, n: Vector3, w: number, h: number, seed: number) {
  const g = new PlaneGeometry(w, h), uv = g.getAttribute('uv')
  for (let i = 0; i < 4; i++) uv.setXY(i, g.getAttribute('position').getX(i), g.getAttribute('position').getY(i))
  const pick = (k: number) => Math.abs(Math.sin(seed * k) * 4375.5) % 1
  put(kit, white, seat(g, p, n, UP), ROOM)
  const tint = g.getAttribute('tint')
  for (let i = 0; i < 4; i++) tint.setXYZ(i, pick(12.99), pick(78.23), pick(37.72))
}

/** Bezels, eyebrows and lit cabins around the rim lights of the saucer. */
function windows({ find }: Regions) {
  for (let i = 0; i < 96; i++) {
    const a = i * Math.PI / 48, off = Math.abs(i - 48)
    // Leave the structural bays, the airlock module and the two rim rails clear.
    if (i % 6 === 0 || off < 4 || off === 16) continue
    const n = vec(Math.sin(a), 0, Math.cos(a)), p = vec(0.978 * 17.5 * n.x, 0.45, DOME.z + 0.858 * 17.5 * n.z)
    const { frame, trim } = find(p)
    pane(frame, p.clone().addScaledVector(n, 0.2), n, 0.74, 0.42, i + 1)
    const bar = (kit: Kit, tint: number, x: number, y: number, z: number, w: number, h: number, d: number) =>
      put(kit, tint, seat(new BoxGeometry(w, h, d).translate(x, y, z), p, n, UP))
    for (const s of SIDES) {
      bar(frame, steel, s * 0.4, 0, 0.12, 0.06, 0.54, 0.24)
      bar(frame, steel, 0, s * 0.24, 0.12, 0.74, 0.06, 0.24)
      for (const t of SIDES) bar(trim, slate, s * 0.4, t * 0.2, 0.245, 0.026, 0.026, 0.014)
    }
    bar(frame, bronze, 0, 0.295, 0.17, 0.9, 0.028, 0.24)
    bar(trim, ink, 0, -0.3, 0.12, 0.62, 0.04, 0.2)
  }
}

/** A conical band around the saucer's axis, from one radius and height to the next. */
function band(kit: Kit, color: number, r0: number, y0: number, r1: number, y1: number) {
  put(kit, color, new CylinderGeometry(r1, r0, y1 - y0, 72, 1, true).scale(1, 1, DOME.squash).translate(0, (y0 + y1) / 2, DOME.z))
}

/** Bend a box that runs along Z into an arch from the sill of the dome towards its crown. */
function arch(degrees: number, wide: number, inner: number, outer: number, to = 1.36) {
  const g = new BoxGeometry(wide, outer - inner, 1, 1, 1, 18).translate(0, (inner + outer) / 2, 0.5)
  const p = g.getAttribute('position'), a = degrees * Math.PI / 180, q = new Vector3()
  for (let i = 0; i < p.count; i++) {
    const e = p.getZ(i) * to, r = DOME.radius + p.getY(i)
    // Follow the ellipse across the squashed base, but keep the rib as wide as it was drawn.
    q.set(Math.sin(a) * Math.cos(e) * r, DOME.y + Math.sin(e) * (DOME.height + p.getY(i)), -Math.cos(a) * Math.cos(e) * r * DOME.squash)
    p.setXYZ(i, q.x + Math.cos(a) * p.getX(i), q.y, DOME.z + q.z + Math.sin(a) * p.getX(i))
  }
  g.computeVertexNormals()
  return g
}

const shell = (inset: number, from: number, sweep: number) =>
  new SphereGeometry(1, Math.round(sweep * 11), 16, from, sweep, 0, Math.PI / 2)
    .scale(DOME.radius - inset, DOME.height - inset, (DOME.radius - inset) * DOME.squash).translate(0, DOME.y, DOME.z)

function flip(g: BufferGeometry) {
  const index = g.index!, n = g.getAttribute('normal')
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i)
    index.setX(i, index.getX(i + 1))
    index.setX(i + 1, a)
  }
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i))
  return g
}

const hoop = (r: number, tube: number, y: number, segments = 72) =>
  new TorusGeometry(r, tube, 6, segments).rotateX(Math.PI / 2).scale(1, 1, DOME.squash).translate(0, y, DOME.z)

const BACK = 20 * Math.PI / 180

/** The Observation deck from outside: the same ringed floor, gold rail and ribs, under glass all round except the lift. */
function observatory(kit: Kit) {
  const { box } = kit
  band(kit, slate, 6.5, 2.75, 6.3, 3.3)
  band(kit, bronze, 6.3, 3.3, 6.27, 3.37)
  band(kit, pearl, 6.22, 3.37, 6, 3.95)
  band(kit, steel, 6, 3.95, 5.8, 4)
  band(kit, navy, 5.8, 4, 5.76, 4.95)
  band(kit, steel, 5.76, 4.95, 5.95, 5.03)
  band(kit, pearl, 5.95, 5.03, 5.95, 5.3)
  band(kit, bronze, 5.95, 5.3, 5.56, 5.42)
  band(kit, ink, 5.56, 5.42, 5.26, 5.43)
  for (let a = 0; a < 360; a += 20) {
    // Panes at the odd tens and ribs between them, below the posts of the sill rail.
    const p = around(a + 10, 5.79, 4.47), n = p.clone().sub(vec(0, 4.47, DOME.z)).multiply(vec(1, 1, 1 / DOME.squash ** 2)).normalize()
    pane(kit, p.clone().addScaledVector(n, 0.035), n, 1.24, 0.5, a + 200)
    for (const s of SIDES) {
      put(kit, steel, seat(new BoxGeometry(1.36, 0.06, 0.1).translate(0, s * 0.28, 0.02), p, n, UP))
      put(kit, steel, seat(new BoxGeometry(0.06, 0.5, 0.1).translate(s * 0.65, 0, 0.02), p, n, UP))
    }
    const q = around(a, 5.79, 4.47), m = q.clone().sub(vec(0, 4.47, DOME.z)).normalize()
    put(kit, slate, seat(new BoxGeometry(0.28, 0.94, 0.12), q, m, UP))
    put(kit, gold, seat(new BoxGeometry(0.03, 0.8, 0.02).translate(0, 0, 0.07), q, m, UP))
    // An uninterrupted view ahead, as from inside.
    if (!a) continue
    put(kit, steel, arch(a, 0.12, -0.01, 0.075))
    put(kit, gold, arch(a, 0.05, -0.09, -0.01))
  }
  put(kit, steel, new TorusGeometry(Math.cos(0.72) * 5.36, 0.035, 6, 72).rotateX(Math.PI / 2).scale(1, 1, DOME.squash).translate(0, DOME.y + Math.sin(0.72) * 3.01, DOME.z))
  // Crown
  put(kit, pearl, new SphereGeometry(1, 28, 8, 0, 2 * Math.PI, 0, Math.PI / 2).scale(1.18, 0.26, 1.04).translate(0, DOME.y + 2.89, DOME.z))
  put(kit, bronze, hoop(1.19, 0.035, DOME.y + 2.9, 32))
  put(kit, white, hoop(0.95, 0.022, DOME.y + 2.83, 32))
  put(kit, slate, new CylinderGeometry(1.14, 1.14, 0.03, 28).scale(1, 1, DOME.squash).translate(0, DOME.y + 2.85, DOME.z))
  ball(kit, white, vec(0, DOME.y + 3.2, DOME.z), 0.09, STROBE)

  put(kit, navy, new CylinderGeometry(5.28, 5.28, 0.04, 72).scale(1, 1, DOME.squash).translate(0, DECK - 0.02, DOME.z))
  for (const [r, tint] of [[1.73, bronze], [1.91, bronze], [3.12, bronze], [4.46, cyan], [5, bronze]] as const) put(kit, tint, hoop(r, 0.017, DECK))
  put(kit, gold, hoop(4.86, 0.034, DECK + 0.76))
  put(kit, white, hoop(4.86, 0.01, DECK + 0.7))
  put(kit, pad, hoop(5.12, 0.1, DECK + 0.08))
  for (let i = 0; i < 18; i++) {
    const a = (i * 20 + 10) * Math.PI / 180, p = around(i * 20 + 10, 3.4, DECK + 0.003), foot = around(i * 20 + 10, 4.86, DECK)
    box(slate, p.x, p.y, p.z, 0.032, 0.012, 2.6, 0, 0, -a)
    rod(kit, steel, foot, vec(foot.x, DECK + 0.76, foot.z), 0.024)
  }
  // The lift lobby closes the aft bay: its doors face the view.
  const half = BACK
  put(kit, pearl, shell(-0.03, Math.PI / 2 - half, 2 * half))
  put(kit, navy, flip(shell(0.06, Math.PI / 2 - half, 2 * half)))
  const back = DOME.z + 2.72, mid = DECK + 1.06
  for (const s of SIDES) {
    box(slate, s * 0.435, mid, back, 0.86, 2.1, 0.1)
    box(steel, s * 0.431, mid, back - 0.055, 0.642, 1.9, 0.02)
    box(pad, s * 0.428, mid - 0.06, back - 0.07, 0.59, 1.58, 0.014)
    box(cyan, s * 0.034, mid, back - 0.066, 0.014, 1.83, 0.02)
    box(steel, s * 0.96, mid, back - 0.04, 0.17, 2.1, 0.2)
    box(ember, s * 0.96, mid, back - 0.15, 0.034, 1.72, 0.02)
    // Side walls follow the curve of the glass from the doors out to the ribs.
    const wall = new BoxGeometry(1, 1, 0.07, 10, 1, 1), p = wall.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const t = p.getX(i) + 0.5, x = MathUtils.lerp(1.02, 1.79, t), z = MathUtils.lerp(2.72, 4.34, t)
      const roof = DOME.y + (DOME.height - 0.05) * Math.sqrt(Math.max(0, 1 - (x / DOME.radius) ** 2 - (z / DOME.radius / DOME.squash) ** 2))
      p.setXYZ(i, s * (x + p.getZ(i)), p.getY(i) > 0 ? Math.max(DECK, roof) : DECK, DOME.z + z)
    }
    if (s > 0) flip(wall)
    wall.computeVertexNormals()
    put(kit, slate, wall)
  }
  box(slate, 0, DECK + 2.17, back, 2.1, 0.14, 0.16)
  box(white, 0, DECK + 2.13, back - 0.1, 1.7, 0.022, 0.03)
}

/** Eight finned panels hinged to the deck abeam of the dome, fed from a manifold along their inner edge. */
function radiators(kit: Kit, zones: Regions, text: Lettering) {
  for (const s of SIDES) {
    for (let i = 0; i < 4; i++) {
      const a = s * (71.5 + 11 * i), from = around(a, 8.9, 3.06), to = around(a, 14.2, 3)
      const out = to.clone().sub(from), length = out.length(), mid = from.clone().lerp(to, 0.5)
      const across = new Vector3().crossVectors(UP, out.normalize()).normalize(), n = new Vector3().crossVectors(out, across)
      const place = (g: BufferGeometry) => g.applyMatrix4(basis.makeBasis(across, n, out).setPosition(mid))
      const slab = (color: number, trim: number, y: number, thick: number, finish?: number) => {
        const g = new BoxGeometry(1, thick, length - trim).translate(0, y, 0), p = g.getAttribute('position')
        for (let j = 0; j < p.count; j++) p.setX(j, p.getX(j) * (MathUtils.lerp(1.5, 2.28, p.getZ(j) / length + 0.5) - trim))
        put(kit, color, place(g), finish)
      }
      slab(steel, 0, 0, 0.05)
      slab(pearl, 0.14, 0.012, 0.06, FINS)
      const { trim } = zones.find(mid)
      for (const t of SIDES) {
        put(kit, bronze, place(new CylinderGeometry(0.05, 0.05, 0.34, 10).rotateZ(Math.PI / 2).translate(t * 0.45, -0.04, -length / 2 - 0.02)))
        // Braided jumpers bridge the hinge.
        const hose = around(a, 8.62, 3.06).addScaledVector(across, t * 0.26)
        rod(kit, slate, hose, hose.clone().addScaledVector(out, 0.5).addScaledVector(n, 0.07), 0.032)
        for (const d of [-1.3, 1.5]) {
          const foot = mid.clone().addScaledVector(across, t * 0.55).addScaledVector(out, d)
          rod(kit, slate, foot, vec(foot.x, foot.y - 0.75, foot.z), 0.032)
          put(trim, ink, place(new CylinderGeometry(0.03, 0.03, 0.016, 6).translate(t * 0.62, 0.05, d)))
        }
      }
      if (i % 3 === 0) text.write('HOT', from.clone().addScaledVector(out, 0.36).addScaledVector(n, 0.052), n, out.clone().negate(), 0.9)
    }
    for (let a = 66; a < 110; a += 5.5) {
      const p = around(s * a, 8.6, 3.05), q = around(s * (a + 5.5), 8.6, 3.05)
      rod(kit, steel, p, q, 0.075, 0.075, 10)
      rod(kit, bronze, p.clone().setY(2.88), q.clone().setY(2.88), 0.045)
      rod(kit, ember, p.clone().setY(3.13), q.clone().setY(3.13), 0.012, 0.012, 6)
      rod(kit, slate, p, p.clone().setY(2.5), 0.05)
    }
  }
}

/** A steerable dish to port of the spine. It is drawn facing the bow and the vertex shader trains it on Earth. */
function dish(base: Kit, yoke: Kit, bowl: Kit) {
  const { x, y, z } = PIVOT, at = (dx: number, dy: number, dz: number) => vec(x + dx, y + dy, z + dz)
  rod(base, slate, at(0, -2.5, 0), at(0, -2.02, 0), 0.85, 0.7, 24)
  rod(base, pearl, at(0, -2.02, 0), at(0, -1.36, 0), 0.46, 0.34, 24)
  put(base, bronze, new TorusGeometry(0.36, 0.035, 6, 28).rotateX(Math.PI / 2).translate(x, y - 1.4, z))
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4
    base.box(steel, x + 0.6 * Math.sin(a), y - 1.95, z + 0.6 * Math.cos(a), 0.05, 0.22, 0.28, 0, 0, a)
  }
  yoke.box(slate, x, y - 1.26, z, 1.36, 0.16, 0.5)
  for (const s of SIDES) {
    yoke.box(pearl, x + s * 0.62, y - 0.6, z, 0.12, 1.34, 0.36)
    yoke.box(bronze, x + s * 0.69, y - 0.6, z, 0.02, 1, 0.12)
    rod(yoke, steel, at(s * 0.52, 0, 0), at(s * 0.76, 0, 0), 0.2, 0.2, 20)
  }
  const { box } = bowl, focus = 1.02, radius = 1.75, front = -0.34
  const curve = (off: number) => Array.from({ length: 13 }, (_, i) => new Vector2(radius * i / 12, (radius * i / 12) ** 2 / 4 / focus + off))
  for (const [points, tint] of [[curve(0), steel], [curve(0.03).reverse(), pearl]] as const)
    put(bowl, tint, new LatheGeometry(points, 48).rotateX(-Math.PI / 2).translate(x, y, z + front))
  const lip = front - radius ** 2 / 4 / focus
  put(bowl, gold, new TorusGeometry(radius, 0.028, 6, 56).translate(x, y, z + lip))
  for (const r of [0.6, 1.2]) put(bowl, slate, new TorusGeometry(r, 0.01, 4, 40).translate(x, y, z + front - 0.035 - r * r / 4 / focus))
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, c = Math.cos(a), s = Math.sin(a)
    rod(bowl, slate, at(0.22 * c, 0.22 * s, front + 0.22), at(1.45 * c, 1.45 * s, front - 0.46), 0.022, 0.022, 6)
    if (i % 4 === 1) rod(bowl, steel, at(1.5 * c, 1.5 * s, front - 0.55), at(0.09 * c, 0.09 * s, front - focus), 0.018, 0.018, 6)
  }
  rod(bowl, slate, at(-0.6, 0, 0), at(0.6, 0, 0), 0.1, 0.1, 14)
  rod(bowl, bronze, at(0, 0, front + 0.02), at(0, 0, 0.4), 0.25, 0.25, 20)
  box(slate, x, y, z + 0.56, 0.62, 0.42, 0.34)
  rod(bowl, bronze, at(0, 0, front - focus + 0.1), at(0, 0, front - focus - 0.1), 0.07, 0.13, 16)
  rod(bowl, gold, at(0, 0, front - 0.03), at(0, 0, front - 0.36), 0.1, 0.06, 14)
  ball(bowl, ember, at(0, 0, front - focus - 0.12), 0.035, BEACON)
}

/** The mast on the spine, a phased array opposite the dish, and blades wherever a real ship would hide them. */
function antennas(kit: Kit) {
  const { box } = kit, foot = 3.77, z = 33
  box(slate, 0, foot + 0.12, z, 0.7, 0.26, 1.1)
  rod(kit, steel, vec(0, foot, z), vec(0, 6.4, z), 0.1, 0.075, 14)
  rod(kit, pearl, vec(0, 6.4, z), vec(0, 8.5, z), 0.055, 0.03, 10)
  for (const [y, w] of [[5.3, 0.95], [6.35, 0.7], [7.2, 0.42]] as const) {
    rod(kit, gold, vec(-w, y, z), vec(w, y, z), 0.028)
    for (const s of SIDES) {
      rod(kit, steel, vec(s * w, y - 0.22, z), vec(s * w, y + 0.38, z), 0.016, 0.016, 6)
      rod(kit, slate, vec(0, y - 0.35, z), vec(s * w * 0.7, y, z), 0.015, 0.015, 6)
    }
  }
  put(kit, bronze, new TorusGeometry(0.3, 0.022, 6, 28).rotateX(Math.PI / 2).translate(0, 7.75, z))
  rod(kit, slate, vec(-0.3, 7.75, z), vec(0.3, 7.75, z), 0.012, 0.012, 6)
  ball(kit, 0xff2416, vec(0, 8.56, z), 0.085, BEACON)
  const blade = (x: number, y: number, at: number, h: number) => {
    const g = new BoxGeometry(0.05, h, 0.55), p = g.getAttribute('position')
    for (let i = 0; i < p.count; i++) if (p.getY(i) * h > 0) p.setZ(i, p.getZ(i) * 0.45 + 0.24)
    g.computeVertexNormals()
    put(kit, pearl, g.translate(x, y + h / 2, at))
    box(slate, x, y, at, 0.2, 0.05, 0.75)
  }
  blade(0, 3.79, 29.8, 0.62)
  blade(0, 3.79, 35.8, 0.62)
  for (const [at, y] of [[29.5, -5.24], [31.4, -5.36], [39.5, -5.4]] as const) blade(0, y, at, -0.75)
  rod(kit, slate, vec(0, -5.35, 35.6), vec(0, -5.62, 35.6), 0.16, 0.12, 14)
  ball(kit, 0xff2416, vec(0, -5.64, 35.6), 0.09, BEACON)

  // Starboard quarter: a flat array that steers its beam without moving, whips and a helix.
  const p = around(128, 13, 0), n = vec(0.5, 0.78, 0.38).normalize(), up = vec(0, 1, 0)
  rod(kit, slate, vec(p.x, 2.2, p.z), vec(p.x, 2.62, p.z), 0.62, 0.5, 20)
  rod(kit, steel, vec(p.x, 2.6, p.z), vec(p.x, 3.5, p.z), 0.13, 0.13, 12)
  const plate = (tint: number, x: number, y: number, dz: number, w: number, h: number, d: number) =>
    put(kit, tint, seat(new BoxGeometry(w, h, d).translate(x, y, dz), vec(p.x, 3.55, p.z), n, up))
  plate(pearl, 0, 0, 0, 1.9, 1.9, 0.14)
  plate(ink, 0, 0, 0.06, 1.8, 1.8, 0.06)
  for (let i = 0; i < 36; i++) plate(i % 7 === 3 ? bronze : gold, (i % 6 - 2.5) * 0.29, (Math.floor(i / 6) - 2.5) * 0.29, 0.09, 0.235, 0.235, 0.03)
  for (const [a, r, h] of [[150, 9.4, 3.1], [153, 10.6, 2.5], [156, 11.7, 1.9]] as const) {
    const base = around(a, r, 0)
    settle(base, TOP, 'y', 1)
    rod(kit, slate, base.clone().setY(base.y - 0.1), base.clone().setY(base.y + 0.24), 0.11, 0.07, 12)
    rod(kit, pearl, base, vec(base.x + 0.05, base.y + h, base.z + h * 0.14), 0.02, 0.008, 6)
  }
}

/** Panels, pipework, igniter ports and nozzle actuators, repeated on both engines. */
function engines(kit: Kit, zones: Regions, text: Lettering) {
  SIDES.forEach((s, i) => {
    const x = s * 15.4, { frame, trim } = zones.list[4 + i]!, cowl = COWL[i]!
    const skin = (y: number, z: number, side: number) => {
      const p = vec(x, y, z), n = settle(p, cowl, 'x', side)
      return { p, n }
    }
    for (const [side, y, z, id] of [[-s, 6.05, 33.4, 'E-02'], [-s, 6, 40.2, 'B-03'], [-s, 6, 45.6, 'E-06'], [s, 6, 40.2, 'C-04'], [s, 6, 45.6, 'E-06']] as const) {
      const { p, n } = skin(y, z, side)
      access(zones, text, id, p, n, UP, 1.5, 0.78, id === 'B-03' ? steel : pearl)
    }
    for (const side of SIDES) {
      // Coolant and fuel lines, clamped to the cowl.
      for (const [y, r, tint] of [[6.72, 0.045, steel], [6.58, 0.03, bronze]] as const) {
        const line = Array.from({ length: 8 }, (_, j) => {
          const { p, n } = skin(y, 38.6 + j * 2.1, side)
          return p.addScaledVector(n, 0.06)
        })
        line.forEach((p, j) => {
          const next = line[j + 1]
          if (next) rod(frame, tint, p, next, r)
          trim.box(slate, p.x, p.y, p.z, 0.16, 0.15, 0.07)
        })
      }
      // Igniter ports, each inside a painted ring.
      for (const z of [49, 51.2]) {
        const { p, n } = skin(6.1, z, side)
        put(frame, bronze, seat(new TorusGeometry(0.27, 0.035, 6, 24), p.clone().addScaledVector(n, 0.02), n, UP))
        put(frame, slate, seat(new CylinderGeometry(0.2, 0.25, 0.14, 20).rotateX(Math.PI / 2), p, n, UP))
        for (let j = 0; j < 6; j++) {
          const a = j * Math.PI / 3
          put(trim, steel, seat(new CylinderGeometry(0.022, 0.022, 0.03, 6).rotateX(Math.PI / 2).translate(0.15 * Math.cos(a), 0.15 * Math.sin(a), 0.08), p, n, UP))
        }
      }
    }
    // Lifting eyes and their load limit.
    for (const z of [39.5, 47.5]) {
      const p = vec(x + s * 0.75, 0, z)
      p.y = cowl.at.y
      const n = settle(p, cowl, 'y', 1)
      put(frame, bronze, seat(new BoxGeometry(0.34, 0.34, 0.1), p, n, FORE))
      put(frame, gold, new TorusGeometry(0.11, 0.026, 6, 18).translate(p.x, p.y + 0.15, p.z))
      const q = vec(x + s * 0.75, cowl.at.y, z + 0.55), m = settle(q, cowl, 'y', 1)
      text.write('HOIST', q.addScaledVector(m, 0.03), m, FORE, 0.7)
    }
    // Air data probes ahead of the intake.
    for (const y of [5.9, 3.3]) {
      rod(kit, steel, vec(x, y, 30.6), vec(x, y, 26.6), 0.05, 0.018, 8)
      rod(kit, ember, vec(x, y, 27.6), vec(x, y, 27.4), 0.036, 0.036, 8)
    }
    for (let j = 0; j < 16; j++) {
      const a = (j + 0.5) * Math.PI / 8, c = Math.cos(a), d = Math.sin(a)
      const rim = (r: number, z: number) => vec(x + r * d, 4.375 + r * c, z)
      const petal = new BoxGeometry(0.62, 0.05, 1.7).rotateX(0.1).translate(0, 1.94, 60.6).rotateZ(-a).translate(x, 4.375, 0)
      put(kit, j % 2 ? bronze : slate, petal)
      if (j % 2) continue
      rod(kit, steel, rim(2.5, 56.7), rim(2.3, 58.6), 0.075, 0.075, 10)
      rod(kit, gold, rim(2.3, 58.6), rim(2.02, 60.3), 0.04)
    }
    ball(kit, white, vec(x, 6.85, 55.6), 0.11, STROBE)

    // A braced gantry carries the rail from the saucer to the engine.
    const from = around(s * 140, 15.5, 2.38), to = vec(s * 13.05, 5.15, 31.6), run = to.clone().sub(from).normalize()
    const side = new Vector3().crossVectors(run, UP).normalize(), drop = new Vector3().crossVectors(side, run).negate()
    const spot = (t: number, w: number) => from.clone().lerp(to, t).addScaledVector(side, w * 0.38).addScaledVector(drop, Math.abs(w) * 0.72)
    for (const w of SIDES) {
      rod(frame, slate, spot(-0.08, w), spot(1.14, w), 0.04)
      for (let j = 0; j <= 5; j++) {
        rod(frame, steel, spot(j / 5, 0), spot(j / 5, w), 0.02, 0.02, 6)
        if (j < 5) rod(frame, steel, spot(j / 5, w), spot((j + 1) / 5, -w), 0.016, 0.016, 6)
        if (j < 5) rod(frame, steel, spot(j / 5, w), spot((j + 1) / 5, 0), 0.016, 0.016, 6)
      }
    }
  })
}

/** Guides, latches and a target around the ventral collar. */
function dock(kit: Kit) {
  const y = -3.36, { z } = DOME
  put(kit, steel, hoop(2.2, 0.09, y - 0.06, 48))
  put(kit, bronze, hoop(1.96, 0.03, y - 0.05, 48))
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, c = Math.cos(a), s = Math.sin(a)
    kit.box(i % 3 ? slate : hazard, 2.42 * s, y + 0.05, z - 2.42 * 0.88 * c, 0.3, 0.2, 0.34, 0, 0, -a)
    if (i % 4 === 2) kit.box(pearl, 1.88 * s, y - 0.2, z - 1.88 * 0.88 * c, 0.62, 0.42, 0.06, 0, 0.5, -a)
  }
  for (const s of SIDES) kit.box(ink, 0, y - 0.02, z, s > 0 ? 1.5 : 0.07, 0.03, s > 0 ? 0.07 : 1.5)
  rod(kit, slate, vec(0, y, z), vec(0, y - 0.3, z), 0.05)
  kit.box(white, 0, y - 0.32, z, 0.34, 0.03, 0.05)
  kit.box(white, 0, y - 0.32, z, 0.05, 0.03, 0.34)
}

/** Numbered panels on the decks, running lights at the beam ends and the ship's name between the rails. */
function plating(kit: Kit, zones: Regions, text: Lettering) {
  const top = [[36, 9.3, 'A-12', 'A-07'], [47, 11.2, 'B-11', 'C-09'], [49, 7.9, 'C-04', 'B-03'], [122, 9.2, 'B-03', 'C-04'], [153, 8.9, 'C-09', 'C-09']] as const
  const under = [[36, 9.6, 'B-11', 'A-12'], [82, 10.6, 'C-04', 'B-03'], [102, 9, 'A-07', 'B-11'], [38, 13.2, 'C-09', 'C-04']] as const
  for (const s of SIDES) {
    for (const [a, r, port, starboard] of top) {
      if (s > 0 && a === 153) continue
      const p = around(s * a, r, 0), n = settle(p, TOP, 'y', 1)
      access(zones, text, s < 0 ? port : starboard, p, n, FORE, r > 10 ? 1.15 : 1.5, r > 10 ? 0.8 : 1, a === 47 ? steel : pearl)
    }
    for (const [a, r, port, starboard] of under) {
      const p = around(s * a, r, 0), n = settle(p, UNDER, 'y', -1)
      access(zones, text, s < 0 ? port : starboard, p, n, FORE, 1.4, 0.92, a === 82 ? pearl : steel)
    }
    const p = vec(s * 17.44, 0.48, DOME.z)
    kit.box(slate, p.x, p.y, p.z, 0.34, 0.42, 1.1)
    kit.box(steel, p.x, p.y + 0.23, p.z, 0.4, 0.05, 1.2)
    put(kit, s < 0 ? 0xff1a12 : 0x16ff6a, new SphereGeometry(1, 16, 10).scale(0.11, 0.14, 0.4).translate(p.x + s * 0.17, p.y, p.z), BEACON)
  }
  const plate = vec(0, 0, 10.45), n = settle(plate, TOP, 'y', 1)
  put(kit, ink, seat(new BoxGeometry(4.36, 1.2, 0.06), plate, n, FORE))
  put(kit, pearl, seat(new BoxGeometry(4.28, 1.12, 0.1), plate, n, FORE))
  text.write('ASTERIA', plate.clone().addScaledVector(n, 0.057), n, FORE, 4.1)
  for (const [p, oval, side] of [[vec(0, 0, 25.4), undefined, 1], [around(28, 7.9, 0), TOP, 1], [around(-28, 7.9, 0), TOP, 1], [around(28, 8, 0), UNDER, -1], [around(-28, 8, 0), UNDER, -1]] as const) {
    // The body of the ship rises through the deck aft of the dome.
    const m = oval ? settle(p, oval, 'y', side) : vec(0, 0.995, -0.1).normalize()
    if (!oval) p.y = 3.44
    put(zones.find(p).frame, pearl, seat(new BoxGeometry(1.06, 0.32, 0.07), p, m, FORE))
    text.write('▲', p.clone().addScaledVector(m, 0.045), m, FORE, 1)
  }
  text.write('SV-01', vec(0, -2.62, 14.03), vec(0, -1, 0), FORE, 1.1)
}

const SCENE = lamps + `
  uniform vec3 sun, tintSun;
  // The flight model's own light, so the fittings match the plates they are bolted to.
  vec3 daylight(vec3 at, vec3 N) {
    float fill = dot(N, vec3(-.45,.68,.5)) * .5 + .5;
    vec3 light = vec3(.46,.69,1.) * (.08 + .52*fill) + vec3(1.,.86,.68) * max(0.,dot(N,sun)) * tintSun;
    return uFlashlight ? light + flashlight(at - vec3(0.,0.,${BOW.toFixed(2)}), N) : light;
  }`

const SIGHT = `
  // Where the eye is, in metres in the ship's frame. The scene itself may be drawn at any scale.
  mat4 m = modelViewMatrix;
  eye = -(m[3].xyz * mat3(m)) / dot(m[0].xyz, m[0].xyz);`

type Uniforms = ReturnType<typeof cruiser>['material']['uniforms']

/** Every opaque part shares this material, so a region costs a draw but never a change of shader. */
const metal = (uniforms: Uniforms) => paint({
  uniforms: { ...uniforms, heat: { value: 0 }, still: { value: false }, train: { value: new Vector2(0, 0.9) } },
  vertexShader: `
    attribute vec4 tint;
    attribute float swing;
    uniform vec2 train;
    varying vec4 coat;
    varying vec3 at, n, eye;
    varying vec2 trim;
    void main() {
      at = position;
      n = normal;
      coat = tint;
      trim = uv;
      if (swing > .5) {
        const vec3 pivot = vec3(${PIVOT.toArray().map(v => v.toFixed(4)).join()});
        vec3 p = at - pivot;
        if (swing > 1.5) {
          float c = cos(train.y), s = sin(train.y);
          p.yz = vec2(c*p.y - s*p.z, s*p.y + c*p.z);
          n.yz = vec2(c*n.y - s*n.z, s*n.y + c*n.z);
        }
        float c = cos(train.x), s = sin(train.x);
        p.xz = vec2(c*p.x + s*p.z, c*p.z - s*p.x);
        n.xz = vec2(c*n.x + s*n.z, c*n.z - s*n.x);
        at = p + pivot;
      }
      ${SIGHT}
      gl_Position = projectionMatrix * m * vec4(at,1.);
    }`,
  fragmentShader: SCENE + `
    varying vec4 coat;
    varying vec3 at, n, eye;
    varying vec2 trim;
    uniform float time, heat;
    uniform bool still;

    // Trace into a cabin 2.2 m wide behind the pane, so its walls shift as the pilot drifts past.
    vec3 cabin(vec3 ray, vec3 N) {
      vec3 right = normalize(cross(vec3(0.,1.,0.),N));
      vec3 d = vec3(dot(ray,right), ray.y, max(.02,-dot(ray,N)));
      d.xy += vec2(1e-4);
      vec2 side = vec2(d.x > 0. ? 1.1 : -1.1, d.y > 0. ? .78 : -1.22);
      vec2 to = (side-trim)/d.xy;
      float back = 2.1/d.z, t = min(back,min(to.x,to.y));
      vec3 hit = vec3(trim,0.) + d*t;
      vec3 lamp = mix(vec3(1.,.74,.45),vec3(.6,.82,1.),step(.62,coat.g));
      float on = coat.r < .22 ? .07 : .55 + .6*coat.r;
      vec3 c = lamp * .3 / (1.+.5*dot(hit-vec3(0.,.78,1.),hit-vec3(0.,.78,1.)));
      if (t == back) {
        // Lockers, or a console with a lit screen
        c *= .55 + .45*step(.035,abs(fract(hit.x*1.6+coat.r)-.5)) + .2*step(.1,hit.y);
        vec2 s = abs(hit.xy-vec2(.5*coat.r-.2,-.05)) - vec2(.36,.2);
        if (coat.g > .4 && max(s.x,s.y) < 0.) c += vec3(.05,.42,.62) * (.65+.35*sin(hit.y*70.));
      } else if (t == to.y) c = d.y > 0. ? c*.7 + lamp*2.1*smoothstep(.2,.16,abs(hit.x)) : c*.45;
      else c *= .62 + .38*step(.03,abs(fract(hit.z*1.4)-.5));
      c *= on;
      if (coat.b > .68) {
        // Someone at the window
        vec2 q = trim + d.xy*(.75/d.z) - vec2(1.1*coat.g-.55,.04);
        float body = min(length(q/vec2(.1,.13))-1., length((q+vec2(0.,.42))/vec2(.24,.27))-1.);
        c = mix(vec3(.018,.024,.034)*(1.+on),c,smoothstep(0.,.09+fwidth(body),body));
      }
      return c;
    }

    void main() {
      vec3 N = normalize(n), ray = normalize(at-eye), R = reflect(ray,N);
      float facing = max(0.,-dot(N,ray)), edge = pow(1.-facing,4.);
      vec3 base = coat.rgb, color;
      float glint = dot(N,sun) > 0. ? max(0.,dot(R,sun)) : 0.;
      if (coat.a > .5) {
        color = base;
        if (coat.a > 8.5) {
          float beat = fract(time*.62), flash = exp(-34.*beat) + exp(-34.*abs(beat-.16));
          color *= still ? 1.6 : .25 + 4.5*min(1.,flash);
        } else if (coat.a > 7.5) color *= still ? 2. : 1.3 + 1.1*sin(time*2.2);
        else if (coat.a > 6.5) {
          // Pulses run home along the rails.
          float wave = still ? .35 : pow(.5+.5*sin(length(at-vec3(0.,.3,-3.6))*.72 + time*3.),10.);
          color = mix(color*.55,vec3(1.,.72,.3)*3.2,wave);
        } else if (coat.a > 5.5) {
          color = cabin(ray,N) + tintSun*pow(glint,220.)*2.5 + vec3(.12,.2,.3)*edge;
        }
      } else {
        vec3 light = daylight(at,N);
        // Under the dome, light from the rail and the crown fills the deck.
        vec3 q = (at-vec3(0.,${DOME.y},${DOME.z})) / vec3(5.34,2.96,4.7);
        if (at.y > ${(DECK - 0.03).toFixed(2)} && dot(q,q) < 1.) {
          float r = length(q.xz);
          light = light*.75 + vec3(1.,.8,.56) * (.42 + .3*N.y + .6*exp(-14.*abs(r-.88))) + vec3(.06,.3,.44)*exp(-9.*abs(r-.8));
        }
        float polish = .08 + .5*max(base.r,max(base.g,base.b));
        if (coat.a < -2.5) {
          // Coolant runs under white fins. A hard-worked drive makes them glow from the hinge outwards.
          float row = trim.y*34., aa = fwidth(row);
          float fin = mix(smoothstep(.0,.2,abs(fract(row)-.5)),.7,smoothstep(.3,1.2,aa));
          float tube = smoothstep(.06,.02,abs(fract(trim.x*4.)-.5));
          base = mix(vec3(.24,.27,.3),vec3(.8,.83,.85),fin) * (1.-.25*tube);
          color = base*light + vec3(1.,.17,.02) * heat*heat * (.4+.6*tube) * (.25+1.5*trim.y);
          polish = .3;
        } else {
          if (coat.a < -1.5) {
            vec2 quilt = abs(fract(trim*vec2(9.,6.))-.5);
            base *= 1.1 - .35*smoothstep(.42,.5,max(quilt.x,quilt.y));
            polish = .15;
          } else if (coat.a < -.5) {
            float stripe = (at.x+at.y+at.z)*7.5, aa = max(fwidth(stripe),.001);
            float on = smoothstep(.25-aa,.25+aa,abs(fract(stripe)-.5));
            base = mix(vec3(.012,.014,.018),vec3(.82,.36,.035),mix(on,.5,smoothstep(.3,.9,aa)));
          }
          vec2 rim = min(trim,1.-trim) / max(fwidth(trim),vec2(.0001));
          float bevel = 1.-smoothstep(.15,1.7,min(rim.x,rim.y));
          color = base*light + bevel*(.012+.05*base)*(light+.1);
        }
        color += tintSun*vec3(1.,.93,.82) * pow(glint,38.)*polish*1.3 + vec3(.1,.17,.26)*edge*polish;
        if (uFlashlight) {
          vec3 lamp = at - vec3(0.,0.,${BOW.toFixed(2)}) - uLampEye;
          float near = dot(lamp,lamp), cone = smoothstep(.9,.985,dot(uLampAim,lamp)*inversesqrt(max(.01,near)));
          color += vec3(1.5,1.7,1.9) * cone * pow(facing,50.) * polish / (1.+.03*near);
        }
      }
      gl_FragColor = vec4(color,1.);
    }`,
})

const glass = (uniforms: Uniforms) => paint({
  ...additive,
  uniforms: { ...uniforms },
  vertexShader: `
    varying vec3 at, n, eye;
    void main() {
      at = position;
      n = normal;
      ${SIGHT}
      gl_Position = projectionMatrix * m * vec4(at,1.);
    }`,
  fragmentShader: SCENE + `
    varying vec3 at, n, eye;
    void main() {
      vec3 N = normalize(n), V = normalize(eye-at), R = reflect(-V,N);
      float facing = max(0.,dot(N,V)), edge = pow(1.-facing,3.);
      vec3 c = vec3(.1,.2,.31) * (.05+edge) * (.7+.3*smoothstep(-.1,.5,R.y));
      float s = max(0.,dot(R,sun)) * step(0.,dot(N,sun));
      c += tintSun * vec3(1.,.93,.82) * (.05*pow(s,14.) + 5.*pow(s,900.));
      if (uFlashlight) c += vec3(.5,.6,.7) * pow(facing,420.) / (1.+.05*dot(eye-at,eye-at));
      gl_FragColor = vec4(c,1.);
    }`,
})

const print = (uniforms: Uniforms, text: Lettering) => paint({
  uniforms: { ...uniforms, map: { value: text.map } },
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  vertexShader: `
    varying vec3 at, n;
    varying vec2 trim;
    void main() {
      at = position;
      n = normal;
      trim = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(at,1.);
    }`,
  fragmentShader: SCENE + `
    uniform sampler2D map;
    varying vec3 at, n;
    varying vec2 trim;
    void main() {
      vec4 paint = texture2D(map,trim);
      gl_FragColor = vec4(paint.rgb * daylight(at,normalize(n)),paint.a);
    }`,
})

/** Asteria at arm's length, in airlock metres. The flight model carries the hull itself; this adds what a pilot can hold and read. */
export function* hullDetail(renderer: WebGLRenderer, ship: ReturnType<typeof cruiser>) {
  const { uniforms } = ship.material, material = metal(uniforms), root = new Group()
  const body = parts(), yoke = parts(), bowl = parts(), zones = regions(), text = lettering(renderer)
  yield observatory(body)
  yield radiators(body, zones, text)
  yield dish(body, yoke, bowl)
  yield antennas(body)
  yield dock(body)
  yield engines(body, zones, text)
  yield plating(body, zones, text)
  yield handrails(zones)
  yield windows(zones)

  function mesh(geometry: BufferGeometry, swing = 0) {
    geometry.setAttribute('swing', new BufferAttribute(new Float32Array(geometry.getAttribute('position').count).fill(swing), 1))
    return new Mesh(geometry, material)
  }
  // What gives the ship its outline is one draw. Finer work comes and goes with distance.
  const outline = new Mesh(mergeGeometries([body, yoke, bowl].map((kit, i) => mesh(kit.geometry(), i).geometry)), material)
  outline.frustumCulled = false
  const dome = new Mesh(shell(0, Math.PI / 2 + BACK, 2 * (Math.PI - BACK)), glass(uniforms))
  dome.renderOrder = 7
  const letters = new Mesh(text.geometry(), print(uniforms, text))
  root.add(outline, dome, letters)
  const assemble = ({ frame, trim }: Regions['list'][number]) => {
    const pair = { frame: mesh(frame.geometry()), trim: mesh(trim.geometry()) }
    root.add(pair.frame, pair.trim)
    pair.frame.geometry.computeBoundingSphere()
    return { ...pair, bounds: pair.frame.geometry.boundingSphere! }
  }
  const near: ReturnType<typeof assemble>[] = []
  for (const zone of zones.list) {
    yield
    near.push(assemble(zone))
  }
  const { heat, still, train } = material.uniforms, aim: Vector2 = train!.value, to = new Vector3()
  let last: number | undefined
  /** Keep the dish on Earth, as far as its mount allows. */
  function track({ ship }: Interior, dt: number) {
    const earth = ship.world.get('earth')
    if (earth?.exists) to.subVectors(earth.position, ship.position).applyQuaternion(turn.copy(ship.attitude).invert()).normalize()
    else to.set(0, 1, 0)
    const pitch = MathUtils.clamp(Math.asin(MathUtils.clamp(to.y, -1, 1)), 0.5, 1.45)
    // Near the zenith the heading means nothing. Hold it instead of spinning.
    const yaw = Math.hypot(to.x, to.z) < 0.05 ? aim.x : Math.atan2(-to.x, -to.z)
    const swing = MathUtils.euclideanModulo(yaw - aim.x + Math.PI, 2 * Math.PI) - Math.PI, step = last === undefined ? Infinity : 0.3 * dt
    aim.x += MathUtils.clamp(swing, -step, step)
    aim.y += MathUtils.clamp(pitch - aim.y, -step, step)
  }

  function update(v: Interior, time: number) {
    track(v, MathUtils.clamp(time - (last ?? time), 0, 0.1))
    last = time
    still!.value = calm.matches
    heat!.value = MathUtils.smoothstep(v.ship.systems.kelvin, 320, 900)
    for (const { frame, trim, bounds } of near) {
      const gap = v.position.distanceTo(bounds.center) - bounds.radius
      frame.visible = gap < 26
      trim.visible = gap < 5
    }
  }
  return { root, update }
}
