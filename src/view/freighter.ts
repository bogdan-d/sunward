import { BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, ExtrudeGeometry, Group, HalfFloatType, IcosahedronGeometry, MathUtils, Matrix3, Matrix4, Mesh, Path, PerspectiveCamera, PlaneGeometry, Quaternion, RedFormat, Scene, ShaderMaterial, Shape, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector2, Vector3, WebGLRenderTarget, type IUniform, type WebGLRenderer } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Interior } from '../sim/interior.ts'
import type { Investigation } from '../sim/investigation.ts'
import { breach, wreckRails } from '../sim/boarding.ts'
import { Board } from '../ui/board.ts'
import { calm } from './camera.ts'
import { QUEST, type Headset } from './headset.ts'
import { additive, blend, paint } from './paint.ts'

const { clamp, smoothstep } = MathUtils
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z)
const UP = vec(0, 1, 0), AFT = vec(0, 0, 1), SIDES = [-1, 1] as const
const turn = new Quaternion(), basis = new Matrix4()

const ink = 0x0b1017, pad = 0x343b40, slate = 0x3d474f, steel = 0x76838c, bone = 0xb9b7a9, gold = 0xe0a63c, orange = 0xe2520f
const FREIGHT = [0x74382a, 0x465763, 0x86683a, 0x3a5049, 0x6b7074]

/** Negative finishes are lit surfaces with a pattern. Positive ones shine by themselves. */
const FINISH = {
  hazard: -1, quilt: -2, ridges: -3, armour: -4,
  window: 1, flood: 2, exit: 3, bulb: 4, bus: 5, feed: 6, status: 7, latch: 8, hold: 9, seam: 10, battery: 11, tablet: 12,
  port: 13, starboard: 14, leadA: 15, leadB: 16, badge: 17,
} as const
type Finish = keyof typeof FINISH

/** How a piece moves in the vertex shader, so that everything loose still costs no draw of its own. */
const JOINT = { drift: 1, door: 2, lead: 3, taken: 4, jaw: 5, whip: 6, tie: 7 } as const
interface Rig { joint: keyof typeof JOINT; at: Vector3; weight: number | ((p: Vector3) => number) }

const SEED = vec(0, 0, -24), PANEL = vec(-2.12, 0, -4), TERMINAL = vec(2.12, 0, -9), RECORDER = vec(-2.12, 0, -13)
const BULBS = [-2.2, -5.2, -8.2, -11.2, -14.2]

/** The torn lip, as how far each ray reaches beyond the clear ±1.65 m. The deep notches let the grab rails through. */
const LIP = [.07, .1, .05, .06, .05, .3, .1, .42, .15, .46, .12, .22, .06, .06, .05, .1, .07, .52, .59, .07, .07, .32, .12, .4, .18, .45, .2, .12, .05, .07, .59, .52]
  .map((extra, i, { length }) => {
    const a = i / length * 2 * Math.PI
    return 1.65 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) + extra
  })
const lip = (i: number, grow = 0) => {
  const n = LIP.length, k = (i % n + n) % n, a = k / n * 2 * Math.PI, r = LIP[k]! + grow
  return new Vector2(Math.cos(a) * r, Math.sin(a) * r)
}

/** Repeatable scatter: the wreck looks the same on every visit. */
const scatter = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

function dress(g: BufferGeometry, color: number, finish: number, rig?: Rig) {
  const { count } = g.getAttribute('position'), c = new Color(color)
  const tint = new Float32Array(count * 4), pivot = new Float32Array(count * 4), joint = new Float32Array(count)
  const p = new Vector3(), position = g.getAttribute('position')
  for (let i = 0; i < count; i++) {
    tint.set([c.r, c.g, c.b, finish], i * 4)
    if (!rig) continue
    const weight = typeof rig.weight === 'number' ? rig.weight : rig.weight(p.fromBufferAttribute(position, i))
    pivot.set([rig.at.x, rig.at.y, rig.at.z, weight], i * 4)
    joint[i] = JOINT[rig.joint]
  }
  g.setAttribute('tint', new BufferAttribute(tint, 4))
  g.setAttribute('pivot', new BufferAttribute(pivot, 4))
  g.setAttribute('joint', new BufferAttribute(joint, 1))
  if (!g.index) g.setIndex(Array.from({ length: count }, (_, i) => i))
  return g
}

function workshop() {
  const pieces: { g: BufferGeometry; color: number; finish: number; rig?: Rig }[] = []
  function add(g: BufferGeometry, color: number, finish?: Finish, rig?: Rig) {
    pieces.push({ g, color, finish: finish ? FINISH[finish] : 0, rig })
  }
  function box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, finish?: Finish, rig?: Rig, roll = 0) {
    add(new BoxGeometry(w, h, d).rotateZ(roll).translate(x, y, z), color, finish, rig)
  }
  function rod(color: number, a: Vector3, b: Vector3, r: number, sides = 8, finish?: Finish, rig?: Rig, end = r) {
    const along = b.clone().sub(a), length = along.length()
    add(new CylinderGeometry(end, r, length, sides).applyQuaternion(turn.setFromUnitVectors(UP, along.divideScalar(length)))
      .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color, finish, rig)
  }
  /** A hose through these points. Its `uv.x` runs in metres, for pulses that travel along it. */
  function hose(color: number, points: Vector3[], r: number, finish?: Finish, rig?: Rig, steps = points.length * 5, sides = 6) {
    const curve = new CatmullRomCurve3(points, false, 'centripetal'), g = new TubeGeometry(curve, steps, r, sides)
    const uv = g.getAttribute('uv'), length = curve.getLength()
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * length)
    add(g, color, finish, rig)
  }
  /** A bent flap of plating, seen from both sides. */
  function shard(color: number, a: Vector3, b: Vector3, c: Vector3) {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([a, b, c, a, c, b].flatMap(p => p.toArray())), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, .5, 1, 0, 0, .5, 1, 1, 0]), 2))
    g.computeVertexNormals()
    add(g, color)
  }
  /** Something built about its own middle, then set adrift. */
  function adrift(at: Vector3, spin: Vector3, build: (kit: Kit) => void) {
    const kit = workshop(), weight = .13 + at.x * .37 + at.z * .71
    build(kit)
    turn.setFromAxisAngle(spin.clone().normalize(), spin.length())
    const place = new Matrix4().compose(at, turn, vec(1, 1, 1))
    for (const piece of kit.pieces) pieces.push({ ...piece, g: piece.g.applyMatrix4(place), rig: { joint: 'drift', at, weight } })
  }
  /** A plate around a rectangular opening of half size `x` by `y`. */
  function surround(color: number, z: number, d: number, x: number, y: number, X: number, Y: number, finish?: Finish) {
    for (const s of SIDES) {
      box(color, s * (x + X) / 2, 0, z, X - x, 2 * Y, d, finish)
      box(color, 0, s * (y + Y) / 2, z, 2 * x, Y - y, d, finish)
    }
  }
  function geometry() {
    const g = mergeGeometries(pieces.map(({ g, color, finish, rig }) => dress(g, color, finish, rig)))
    g.computeBoundingSphere()
    g.boundingSphere!.radius += 1.5 // loose pieces wander
    return g
  }
  return { pieces, add, box, rod, hose, shard, adrift, surround, geometry }
}
type Kit = ReturnType<typeof workshop>

/** Turn a piece that faces +Z so that it faces along `n` with its top towards `up`. */
function seat(g: BufferGeometry, p: Vector3, n: Vector3, up = UP) {
  const x = new Vector3().crossVectors(up, n).normalize()
  return g.applyMatrix4(basis.makeBasis(x, new Vector3().crossVectors(n, x), n).setPosition(p))
}

// ——— What is written aboard ———

const LETTERING = {
  name: [1240, 190], registry: [1000, 76], left: [440, 130], right: [440, 130], out: [760, 130], m4: [420, 80], m8: [420, 80], m12: [420, 80],
  handhold: [460, 84], power: [620, 80], a: [80, 80], b: [80, 80], terminal: [620, 80], recorder: [560, 80], marks: [150, 260],
  cargo: [460, 90], hold: [760, 110], w18: [560, 100], w0: [560, 100], w21: [560, 100], c12: [330, 120], c07: [330, 120], boot: [620, 420], ready: [620, 420], copied: [560, 70],
} as const
type Label = keyof typeof LETTERING
/** What a sign is lit by: the lamps around it, or itself for as long as its circuit lasts. */
const INK = { painted: 0, exit: 1, warm: 2, boot: 3, ready: 4, copied: 5, load: 6, dark: 7, live: 8 } as const
const SHEET = { width: 2048, height: 1280 }

/** All the lettering shares one sheet and one draw. */
function lettering(renderer: WebGLRenderer) {
  const sheet = new Board(renderer, SHEET.width, SHEET.height, 1), map = sheet.mesh.material.map!
  const spots = new Map<Label, readonly [number, number, number, number]>(), quads: BufferGeometry[] = []
  map.colorSpace = SRGBColorSpace
  let left = 0, top = 0, row = 0
  for (const key of (Object.keys(LETTERING) as Label[]).sort((a, b) => LETTERING[b][1] - LETTERING[a][1])) {
    const [w, h] = LETTERING[key]
    if (left + w + 8 > SHEET.width) {
      left = 0
      top += row
      row = 0
    }
    if (top + h + 8 > SHEET.height) throw new Error('Freighter sign sheet overflow at ' + key)
    spots.set(key, [left + 4, top + 4, w, h])
    left += w + 8
    row = Math.max(row, h + 8)
  }
  sheet.write('vesper', c => {
    const put = (key: Label, color: string, text: string, size: number, weight = 700, spacing = 0, plate?: string) => {
      const [x, y, w, h] = spots.get(key)!
      if (plate) {
        c.fillStyle = plate
        c.fillRect(x, y, w, h)
      }
      c.fillStyle = color
      c.font = `${weight} ${size}px 'Ysabeau Office Variable', sans-serif`
      c.letterSpacing = spacing + 'px'
      c.textBaseline = 'middle'
      c.textAlign = 'center'
      c.fillText(text, x + w / 2 + spacing / 2, y + h * .54, w - 12)
    }
    const arrow = (key: Label, color: string, at: number, side: number) => {
      const [x, y, , h] = spots.get(key)!
      c.fillStyle = color
      c.beginPath()
      c.moveTo(x + at + side * h * .3, y + h / 2)
      c.lineTo(x + at - side * h * .22, y + h * .17)
      c.lineTo(x + at - side * h * .22, y + h * .83)
      c.fill()
    }
    const green = '#8dffbd', night = '#03160d', amber = '#ffbe6b'
    put('name', '#ddd8c9', 'VESPER', 210, 800, 44)
    put('registry', '#c4bda9', 'VSP-0417  ·  SATURN RING FREIGHT', 58, 650, 3)
    put('left', night, '    EXIT', 116, 800, 6, green)
    arrow('left', night, 66, -1)
    put('right', night, 'EXIT    ', 116, 800, 6, green)
    arrow('right', night, 374, 1)
    put('out', night, 'EXIT · BREACH', 104, 800, 6, green)
    for (const m of [4, 8, 12] as const) put(`m${m}`, green, `BREACH ${m} m`, 68, 700, 2)
    put('handhold', '#1b1306', 'HANDHOLD', 68, 800, 5, '#e6ad45')
    put('power', '#e5dfcf', 'EMERGENCY POWER', 62, 750, 3)
    put('a', '#ffd7a0', 'A', 80, 800)
    put('b', '#bff1ff', 'B', 80, 800)
    put('terminal', '#e5dfcf', 'BRIDGE TERMINAL', 62, 750, 3)
    put('recorder', '#1c0b03', 'FLIGHT RECORDER', 60, 800, 2, '#e8641c')
    put('cargo', amber, 'CARGO    ', 80, 800, 6)
    arrow('cargo', amber, 408, 1)
    put('hold', '#d8d0bb', 'CARGO HOLD', 104, 800, 12)
    put('w18', amber, 'CARGO · 18 kW', 74, 700)
    put('w0', '#9fc4d8', 'CARGO · 0 W', 74, 700)
    put('w21', '#ffe2ae', 'CARGO · 21 kW', 74, 700)
    put('c12', '#d7cfba', 'C-12', 112, 800, 4)
    put('c07', '#d7cfba', 'C-07', 112, 800, 4)
    put('copied', '#8df3c1', 'LOG COPIED TO SUIT', 50, 650, 1)
    {
      // Somebody's height, year after year
      const [x, y, w, h] = spots.get('marks')!
      c.strokeStyle = '#2a1005'
      c.lineWidth = 4
      for (let i = 0; i < 9; i++) {
        const at = y + h - 14 - i * 27 + 7 * scatter(i)
        c.beginPath()
        c.moveTo(x + 12 + 9 * scatter(i + 20), at)
        c.lineTo(x + w * (.5 + .35 * scatter(i + 40)), at - 4 + 8 * scatter(i + 60))
        c.stroke()
      }
    }
    const screen = (key: Label, title: string, rows: readonly string[]) => {
      const [x, y] = spots.get(key)!
      c.textAlign = 'left'
      c.letterSpacing = '0px'
      c.fillStyle = '#9fe9ff'
      c.font = "750 54px 'Ysabeau Office Variable', sans-serif"
      c.fillText(title, x + 24, y + 44, 572)
      c.fillRect(x + 24, y + 80, 572, 4)
      c.font = "600 46px 'Ysabeau Office Variable', sans-serif"
      rows.forEach((text, i) => {
        c.fillStyle = i === rows.length - 1 ? amber : '#dff6ff'
        c.fillText(text, x + 24, y + 128 + i * 72, 572)
      })
    }
    screen('boot', 'VESPER · STARTING', ['Emergency bus   28 V', 'Memory   intact', 'Bridge link   no answer', 'Opening private entries'])
    screen('ready', 'VESPER · ONLINE', ['Private entries   2', 'Crew signed in   6', 'Last load   02:20', 'Cargo feed   18 kW'])
  })
  function write(label: Label, p: Vector3, n: Vector3, width: number, ink: keyof typeof INK = 'painted', rig?: Rig, up = UP) {
    const [x, y, w, h] = spots.get(label)!, g = new PlaneGeometry(width, width * h / w), uv = g.getAttribute('uv')
    const rise = new Float32Array(4)
    for (let i = 0; i < 4; i++) {
      rise[i] = 1 - uv.getY(i)
      uv.setXY(i, (x + uv.getX(i) * w) / SHEET.width, 1 - (y + rise[i]! * h) / SHEET.height)
    }
    g.setAttribute('rise', new BufferAttribute(rise, 1))
    quads.push(dress(seat(g, p, n, up), 0xffffff, INK[ink], rig))
  }
  return { map, write, geometry: () => mergeGeometries(quads) }
}
type Lettering = ReturnType<typeof lettering>

// ——— Outside ———

function* exterior(text: Lettering) {
  const kit = workshop(), { box, rod, hose, shard, adrift, add } = kit
  // Face plate, with the breach and a second wound low on the right.
  const face = new Shape([[-5.7, -3.1], [-5.1, -3.7], [5.1, -3.7], [5.7, -3.1], [5.7, 3.1], [5.1, 3.7], [-5.1, 3.7], [-5.7, 3.1]].map(([x, y]) => new Vector2(x, y)))
  const wound = Array.from({ length: 13 }, (_, i) => {
    const a = i / 13 * 2 * Math.PI, r = .62 + .42 * scatter(i + 5)
    return new Vector2(4.05 + Math.cos(a) * r * 1.05, -2.35 + Math.sin(a) * r)
  })
  const mouth = LIP.map((_, i) => lip(i))
  face.holes.push(new Path([...mouth].reverse()), new Path([...wound].reverse()))
  add(new ExtrudeGeometry(face, { depth: .1, bevelEnabled: false }).translate(0, 0, -.1), 0x79796f, 'armour')
  // Layers behind the skin: insulation, then the pressure wall the passage is bolted to.
  for (const [grow, z, depth, color] of [[.07, -.3, .14, 0x7a5a32], [.02, -.58, .16, slate]] as const) {
    const layer = new Shape([[-3, -2.8], [3, -2.8], [3, 2.8], [-3, 2.8]].map(([x, y]) => new Vector2(x, y)))
    layer.holes.push(new Path(LIP.map((_, i) => lip(i, grow + .05 * scatter(i + z))).reverse()))
    add(new ExtrudeGeometry(layer, { depth, bevelEnabled: false }).translate(0, 0, z), color, 'armour')
  }
  // The blast came from inside. Petals of plating curl away from the opening, clear of the rails.
  LIP.forEach((_, i) => {
    const beside = Math.min(i, 32 - i, Math.abs(i - 16)) < 4, crown = Math.abs(i - 8) < 4
    const a = lip(i), b = lip(i + 1), split = .3 + .4 * scatter(i + 9), cut = a.clone().lerp(b, split)
    const out = cut.clone().normalize(), across = b.clone().sub(a).normalize()
    // Each stretch of the lip tears into two uneven flaps. Those at the top stay below the name.
    for (const [k, [from, to]] of ([[a, cut], [cut, b]] as const).entries()) {
      const wild = scatter(i * 2 + k + 90), size = beside ? .05 : .08 + .5 * wild * wild
      const middle = from.clone().lerp(to, .5).addScaledVector(out, size * (crown ? .2 : .75)).addScaledVector(across, size * 1.1 * (scatter(i * 2 + k + 150) - .5))
      shard([steel, 0x3b342e, 0x5c4a3b][Math.floor(scatter(i * 2 + k + 120) * 3)]!, vec(from.x, from.y, 0), vec(to.x, to.y, 0),
        vec(middle.x, middle.y, beside ? .08 : size * (.5 + scatter(i * 2 + k + 170))))
    }
  })
  wound.forEach((a, i) => {
    const b = wound[(i + 1) % wound.length]!, x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, k = .2 + .3 * scatter(i + 70)
    shard(i % 2 ? steel : 0x5c4a3b, vec(a.x, a.y, 0), vec(b.x, b.y, 0), vec(x + (x - 4.05) * k, y + (y + 2.35) * k, .1 + .3 * scatter(i + 30)))
  })
  box(ink, 4.05, -2.35, -1.5, 2.6, 2.4, .1)
  for (let i = 0; i < 4; i++) {
    rod(i % 2 ? steel : 0x5c4a3b, vec(2.9 + i * .7, -3.6, -.35 - i * .12), vec(3.1 + i * .65, -1.2, -.5 - i * .1), .045 + .015 * (i % 3))
    rod(slate, vec(2.8, -3.1 + i * .5, -.85), vec(5.4, -3 + i * .46, -.8), .04)
  }
  yield
  // Torn cables wave from the wounds. The far end moves most.
  const loose = (from: Vector3, out: Vector3, length: number, color: number) => {
    const points = Array.from({ length: 6 }, (_, i) => from.clone().addScaledVector(out, length * i / 5)
      .add(vec(.12 * Math.sin(i * 1.7 + from.x), .1 * Math.cos(i * 1.3 + from.y) - .1, 0)))
    hose(color, points, .017, undefined, { joint: 'whip', at: from, weight: p => p.distanceTo(from) }, 14, 5)
  }
  loose(vec(-1.2, 2.05, -.1), vec(-.55, .5, .65).normalize(), 1.1, ink)
  loose(vec(.5, 2.0, -.1), vec(.3, .65, .7).normalize(), .9, 0x7e2d1c)
  loose(vec(.75, 2.02, -.1), vec(.45, .5, .8).normalize(), 1.25, ink)
  loose(vec(-.6, -2.0, -.1), vec(-.4, -.6, .7).normalize(), 1.0, 0x7e2d1c)
  loose(vec(1.1, -1.95, -.1), vec(.5, -.5, .7).normalize(), .8, ink)
  for (let i = 0; i < 4; i++) loose(vec(3.7 + i * .22, -2.1 - i * .15, -.3), vec(.2 * i - .1, -.3 + .1 * i, 1).normalize(), .8 + .2 * i, i % 2 ? 0x7e2d1c : ink)

  // Brow with the bridge windows, floodlights over the name, collision bars and lamps at the corners.
  box(slate, 0, 3.8, -.55, 7.6, .4, 1.1)
  box(ink, 0, 3.8, .005, 7.2, .3, .02)
  for (let i = 0; i < 9; i++) box(0xffffff, (i - 4) * .78, 3.8, .02, .62, .2, .02, 'window')
  for (const s of SIDES) {
    box(slate, s * 3.35, 3.5, .16, .5, .14, .34)
    box(0xffffff, s * 3.35, 3.42, .2, .4, .03, .22, 'flood')
    box(0xffffff, s * 5.35, 3.1, .05, .14, .3, .1, s < 0 ? 'starboard' : 'port')
    box(steel, s * 5.45, 0, .06, .16, 5.2, .12)
    for (const y of [-2.4, -.8, .8, 2.4]) box(bone, s * 5.45, y, .09, .24, .22, .14)
    box(gold, s * 2.62, 0, .012, .5, 2.9, .024, 'hazard')
    // Rails the pilot can reach: down the entrance, round the lip, then all the way along the passage.
    const x = s * 1.85
    for (const y of [-1.25, 1.25]) add(new SphereGeometry(.036, 12, 8).translate(x, y, .24), gold)
    for (const y of [-1.12, .36, 1.12]) {
      rod(steel, vec(x, y, -.02), vec(x, y, .24), .017)
      box(steel, x + s * .03, y, .008, .1, .1, .016)
    }
    text.write('handhold', vec(s * 2.62, 1.62, .03), AFT, .78, 'exit')
    // Painted name board on the flank, facing outwards
    text.write('name', vec(s * 6.02, 1.75, -8.05), vec(s, 0, 0), 6.4)
    text.write('c12', vec(s * 6.02, -1.7, -4.2), vec(s, 0, 0), 1.2)
    text.write('c07', vec(s * 6.02, -1.7, -19.7), vec(s, 0, 0), 1.2)
  }
  box(ink, 0, 2.86, .004, 6.3, 1.02, .008)
  text.write('name', vec(0, 2.93, .014), AFT, 5.2)
  text.write('registry', vec(0, 2.45, .014), AFT, 3.3)

  yield
  // Skin, freight boxes in their racks, ribs and the spine.
  for (const s of SIDES) {
    box(slate, s * 5.42, 0, -13.7, .16, 7.1, 27.2)
    box(slate, 0, s * 3.6, -13.7, 10.9, .16, 27.2)
    for (let i = 0; i < 7; i++) for (const y of SIDES) {
      const z = -2.2 - i * 3.88, gone = s > 0 ? y < 0 && i < 2 : y > 0 && i === 4
      if (gone) {
        rod(steel, vec(s * 5.62, y * 1.75 - 1.5, z - 1.7), vec(s * 5.62, y * 1.75 + 1.5, z + 1.7), .05)
        continue
      }
      box(y > 0 && (i === 1 || i === 2) ? 0x39424a : FREIGHT[Math.floor(scatter(i * 7 + y * 3 + s) * FREIGHT.length)]!, s * 5.75, y * 1.75, z, .5, 3.1, 3.55, 'ridges')
      for (const e of SIDES) box(ink, s * 5.97, y * 1.75, z + e * 1.72, .05, 3.2, .1)
    }
    for (let i = 0; i <= 7; i++) {
      const z = -.28 - i * 3.88
      box(steel, s * 5.78, 0, z, .42, 7.5, .2)
      box(steel, 0, s * 3.8, z, 11.2, .3, .2)
    }
    rod(steel, vec(s * 1.4, 3.85, -1), vec(s * 1.4, 3.85, -27), .1)
    rod(0x5c4a3b, vec(s * 2.1, 3.8, -1), vec(s * 2.1, 3.8, -27), .06)
  }
  for (let i = 0; i < 9; i++) box(FREIGHT[i % 5]!, (i % 3 - 1) * 3.1, 3.8, -3.2 - i * 2.6, 1.7, .32, 1.4, 'ridges')
  // Stern: four cold engines set inside the frame.
  box(slate, 0, 0, -27.35, 11.2, 7.4, .3)
  for (const x of SIDES) for (const y of SIDES) {
    add(new CylinderGeometry(.75, 1.35, .5, 24, 1, true).rotateX(-Math.PI / 2).translate(x * 2.7, y * 1.75, -27.75), steel)
    add(new CylinderGeometry(1.33, .7, .48, 24, 1, true).scale(-1, 1, 1).rotateX(Math.PI / 2).translate(x * 2.7, y * 1.75, -27.75), ink)
    add(new TorusGeometry(1.35, .05, 6, 28).translate(x * 2.7, y * 1.75, -27.95), 0x5c4a3b)
  }
  // Wreckage keeps pace with the ship, well away from the way in.
  for (let i = 0; i < 14; i++) {
    const a = scatter(i + 200) * 2 * Math.PI, r = 4.6 + 3.8 * scatter(i + 220), size = .18 + .5 * scatter(i + 240)
    adrift(vec(Math.cos(a) * r, Math.sin(a) * r * .8, .9 + 6.5 * scatter(i + 260)), vec(scatter(i) * 3, scatter(i + 1) * 3, scatter(i + 2) * 3), k => {
      if (i % 3 === 0) k.box(FREIGHT[i % 5]!, 0, 0, 0, size * 1.6, size, .05, 'ridges')
      else if (i % 3 === 1) {
        k.shard(steel, vec(-size, -size * .5, 0), vec(size, -size * .3, .1), vec(size * .1, size, 0))
        k.rod(slate, vec(-size, -size * .5, .02), vec(size * .1, size, .02), .02)
      } else k.rod(steel, vec(0, -size, 0), vec(.06, size, 0), .035)
    })
  }
  yield
  return kit.geometry()
}

// ——— The passage ———

/** Household and ship's things, all built about their own middle. */
const GEAR = {
  helmet({ add, box }: Kit) {
    add(new SphereGeometry(.17, 20, 14).scale(1, 1.08, 1), bone)
    add(new SphereGeometry(.152, 20, 8, 0, 2 * Math.PI, 0, Math.PI / 2).scale(1, .5, .9).rotateX(Math.PI / 2).translate(0, .01, .105), 0x6e4a18)
    add(new TorusGeometry(.13, .02, 6, 20).rotateX(Math.PI / 2).translate(0, -.16, 0), steel)
    box(orange, 0, .18, -.02, .05, .02, .22)
  },
  wrench({ box, add }: Kit) {
    box(steel, 0, 0, 0, .035, .3, .016)
    add(new TorusGeometry(.036, .013, 6, 14, 4.6).translate(0, .18, 0), steel)
    box(0x8c2f1b, 0, -.08, 0, .04, .12, .022)
  },
  tablet({ box }: Kit) {
    box(ink, 0, 0, 0, .26, .18, .014)
    box(0xffffff, 0, 0, .0085, .235, .155, .002, 'tablet')
  },
  bottle({ add, box, rod }: Kit) {
    add(new CylinderGeometry(.075, .075, .4, 18), 0x386077)
    for (const s of SIDES) add(new SphereGeometry(.075, 16, 8).scale(1, .5, 1).translate(0, s * .2, 0), 0x386077)
    rod(steel, vec(0, .22, 0), vec(0, .31, 0), .022)
    box(gold, 0, .1, 0, .156, .03, .156)
  },
  mug({ add }: Kit) {
    add(new CylinderGeometry(.045, .04, .1, 18), bone)
    add(new CylinderGeometry(.038, .038, .004, 18).translate(0, .05, 0), ink)
    add(new TorusGeometry(.03, .008, 6, 14).translate(.055, 0, 0), bone)
  },
  boot({ box }: Kit) {
    box(bone, 0, .07, -.04, .11, .2, .13)
    box(bone, 0, -.05, .03, .11, .09, .27)
    box(ink, 0, -.105, .03, .12, .025, .29)
    box(orange, 0, .12, -.04, .115, .025, .135)
  },
  aid({ box }: Kit) {
    box(bone, 0, 0, 0, .34, .25, .13)
    box(ink, 0, 0, 0, .345, .008, .135)
    box(0x1f8a59, 0, 0, .067, .12, .036, .004)
    box(0x1f8a59, 0, 0, .067, .036, .12, .004)
  },
  torch({ rod, add }: Kit) {
    rod(ink, vec(0, -.1, 0), vec(0, .07, 0), .021, 12)
    rod(steel, vec(0, .07, 0), vec(0, .12, 0), .021, 12, undefined, undefined, .034)
    add(new CylinderGeometry(.03, .03, .004, 14).translate(0, .121, 0), 0xffffff, 'battery')
  },
  pages({ box }: Kit) {
    for (let i = 0; i < 3; i++) box(bone, .05 * i, .03 * i, .06 * i, .15, .21, .0015, undefined, undefined, i * .4)
  },
  panel({ box }: Kit) {
    box(slate, 0, 0, 0, .78, .56, .03)
    box(pad, 0, 0, .025, .72, .5, .03, 'quilt')
  },
  coil({ add }: Kit) {
    for (let i = 0; i < 4; i++) add(new TorusGeometry(.13 + i * .008, .011, 5, 22).rotateX(.12 * i).translate(0, 0, i * .014), i === 2 ? 0x8c2f1b : ink)
  },
  stool({ box, rod }: Kit) {
    box(0x8d6a43, 0, .16, 0, .36, .035, .26)
    for (const x of SIDES) for (const z of SIDES) rod(0x74532f, vec(x * .13, .15, z * .09), vec(x * .17, -.16, z * .12), .015)
    for (const x of SIDES) rod(0x74532f, vec(x * .155, -.04, -.11), vec(x * .155, -.04, .11), .01)
  },
}

function* passage(text: Lettering) {
  const kit = workshop(), { box, rod, hose, adrift } = kit, from = -.62, to = -16, bays = 8, bay = (from - to) / bays
  for (let i = 0; i < bays; i++) {
    const z = from - bay * (i + .5)
    for (const s of SIDES) {
      box(ink, s * 2.5, 0, z, .1, 4.6, bay)
      box(ink, 0, s * 2.31, z, 5, .1, bay)
      // Padding above and below a trench of cables. A few pads have torn loose.
      if (!(s > 0 && i === 1) && !(s < 0 && i === 4)) box(i % 3 === 1 ? 0x3a3a36 : pad, s * 2.42, 1.36, z, .06, .78, bay - .2, 'quilt')
      else for (let j = 0; j < 4; j++) rod(j % 2 ? 0x7e2d1c : steel, vec(s * 2.42, 1.06 + j * .18, z - bay / 2), vec(s * 2.42, 1.06 + j * .18, z + bay / 2), .02)
      box(slate, s * 2.42, -1.28, z, .06, .74, bay - .2, 'quilt')
      box(0x2a3238, s * 2.435, .1, z, .03, 1.2, bay - .06)
      // Bevelled corners
      for (const y of SIDES) box(slate, s * 2.16, y * 1.97, z, .72, .05, bay - .1, undefined, undefined, -s * y * Math.PI / 4)
      rod(steel, vec(s * 2.22, -.6, z), vec(s * 2.43, -.6, z), .013)
      box(steel, s * 2.42, -.6, z, .02, .09, .09)
      // Light stored in the paint outlasts every circuit aboard.
      for (const half of SIDES) box(0xffffff, s * 1.72, -2.2, z + half * bay / 4, .05, .012, bay * .36, 'exit')
      rod(i % 2 ? 0x5c4a3b : steel, vec(s * 1.15, 2.13, z - bay / 2), vec(s * 1.15, 2.13, z + bay / 2), .05)
      rod(slate, vec(s * 1.32, 2.16, z - bay / 2), vec(s * 1.32, 2.16, z + bay / 2), .032)
    }
    for (let j = 0; j < 9; j++) box(steel, 0, -2.2, z - bay / 2 + (j + .5) * bay / 9, 2.9, .035, .035)
    box(slate, 0, 2.23, z, 1.9, .05, bay - .14)
  }
  for (let i = 0; i <= bays; i++) {
    const z = from - bay * i
    for (const s of SIDES) {
      box(slate, s * 2.36, 0, z, .13, 3.5, .1)
      box(slate, 0, s * 2.18, z, 3.6, .1, .1)
      for (const y of SIDES) box(slate, s * 2.08, y * 1.94, z, .8, .1, .1, undefined, undefined, -s * y * Math.PI / 4)
      if (i % 2) box(gold, s * 2.29, .95, z, .012, .18, .102, 'hazard')
    }
  }
  for (const z of BULBS) {
    box(steel, 0, 2.17, z, .56, .07, 1.3)
    box(0xffffff, 0, 2.128, z, .42, .02, 1.16, 'bulb')
  }
  for (const { a, b } of wreckRails) rod(gold, a, b, .024, 12)

  yield
  // Two lines run the length of the left wall: the dead emergency bus, and the warm one to the hold.
  for (const [y, a, b, tint, finish] of [[.62, PANEL.z - .3, to, 0xffffff, 'feed'], [.78, -.8, to, 0xffffff, 'bus']] as const)
    hose(tint, [vec(-2.37, y, a), vec(-2.37, y, (a + b) / 2), vec(-2.37, y, b)], .021, finish, undefined, 40)
  hose(0xffffff, [vec(-2.37, .62, PANEL.z - .3), vec(-2.34, .55, PANEL.z - .22), vec(-2.32, .42, PANEL.z - .2)], .021, 'feed')
  hose(0xffffff, [vec(-2.37, .78, PANEL.z + .1), vec(-2.35, .64, PANEL.z + .14), vec(-2.32, .42, PANEL.z + .15)], .021, 'bus')
  // Over the ceiling to the terminal
  hose(0xffffff, [vec(-2.37, .78, -8.53), vec(-2.3, 1.6, -8.53), vec(-1.7, 2.1, -8.53), vec(0, 2.16, -8.53), vec(1.7, 2.1, -8.53), vec(2.3, 1.6, -8.53), vec(2.36, .42, -8.53)], .018, 'bus')

  circuit(kit, text)
  terminal(kit, text)
  cradle(kit, text)

  yield
  // Way out, repeated on both sides so it reads from any heading and either way up.
  for (const s of SIDES) {
    for (const z of [-1.6, -5.43, -9.27, -13.1]) {
      box(ink, s * 2.4, 1.18, z, .05, .3, .92)
      text.write(s < 0 ? 'left' : 'right', vec(s * 2.37, 1.18, z), vec(-s, 0, 0), .84, 'exit')
    }
    for (const m of [4, 8, 12] as const) text.write(`m${m}`, vec(s * 2.38, .93, -m - .15), vec(-s, 0, 0), .44, 'exit')
  }
  for (const z of [-11.2, -15.2]) text.write('cargo', vec(-2.4, .4, z), vec(1, 0, 0), .52, 'warm')

  const x = 1.86
  const float = (what: keyof typeof GEAR, px: number, y: number, z: number, a: number, b: number, c: number) => adrift(vec(px, y, z), vec(a, b, c), GEAR[what])
  float('wrench', 1.6, .75, -1.9, .6, .3, 1.1)
  float('pages', -1.7, -1.1, -2.7, .4, 1.2, .3)
  float('panel', x - .1, 1.05, -3.3, .5, -1.1, .4)
  float('mug', 1.55, -.35, -4.6, 1, .2, .7)
  float('helmet', x - .05, .2, -6.3, .2, -1.2, .5)
  float('aid', -1.75, -1.25, -6.8, .4, 1.4, .6)
  float('tablet', -1.62, 1.02, -7.6, -.3, 1.1, .2)
  float('bottle', 1.75, -1.3, -7.6, 1.3, .2, .8)
  float('boot', -1.72, -.95, -9.7, .8, .9, 1.5)
  float('coil', 1.7, 1.2, -10.7, .5, .8, .1)
  float('torch', -1.6, .85, -11.1, 1.2, .3, .9)
  float('panel', -1.72, 1.3, -10.1, .8, 1.3, .2)
  float('boot', 1.78, -.2, -12.3, 2.1, .4, .6)
  float('wrench', 1.55, -1.25, -13.6, .3, 1.7, .4)
  float('mug', -1.6, -1.2, -14.7, .3, .8, 2.2)
  float('pages', 1.66, .9, -14.9, 1.1, .5, .3)
  yield
  return kit.geometry()
}

/** The breaker box. A lead sits in the live side; its twin hangs out of an empty socket until the pilot plugs it in. */
function circuit({ box, rod, hose, add }: Kit, text: Lettering) {
  const { y, z } = PANEL, x = -2.4, front = -2.14, half = .42
  box(slate, x + .02, y, z, .06, .98, .92)
  for (const s of SIDES) {
    box(steel, (x + front) / 2, y + s * .47, z, front - x, .04, .92)
    box(steel, (x + front) / 2, y, z + s * .45, front - x, .98, .04)
  }
  box(0x20272c, x + .06, y, z, .02, .9, .86)
  for (let i = 0; i < 5; i++) {
    box(ink, x + .11, y + .3, z - .3 + i * .15, .1, .16, .09)
    box(i === 1 ? orange : bone, x + .17, y + (i === 1 ? .27 : .33), z - .3 + i * .15, .035, .05, .035)
    box(0xffffff, x + .165, y + .41, z - .3 + i * .15, .012, .018, .05, 'status')
  }
  for (const s of SIDES) box(0xffffff, x + .09, y + .13, z + s * .2, .025, .03, .34, s < 0 ? 'feed' : 'bus')
  // Sockets, with the pair of leads below them. Weight 1 is the plug, 0 is where its cable is clamped.
  for (const s of SIDES) {
    const at = z - s * .16
    box(ink, x + .1, y - .02, at, .09, .13, .13)
    add(new TorusGeometry(.04, .009, 6, 16).rotateY(Math.PI / 2).translate(x + .147, y - .02, at), gold)
  }
  const lead = (at: number, finish: Finish, rig?: Rig) => {
    rod(bone, vec(x + .13, y - .02, at), vec(x + .24, y - .02, at), .03, 12, undefined, rig)
    box(0xffffff, x + .2, y - .02, at, .03, .07, .07, finish, rig)
    const cable = rig && { ...rig, weight: (p: Vector3) => smoothstep(p.y, -.38, -.04) }
    hose(0xffffff, [vec(x + .23, y - .02, at), vec(x + .245, y - .1, at), vec(x + .19, y - .25, at + .02), vec(x + .1, y - .4, at)], .014, finish, cable, 18)
  }
  lead(z + .16, 'leadA')
  lead(z - .16, 'leadB', { joint: 'lead', at: PANEL, weight: 1 })
  box(gold, x + .09, y - .4, z, .06, .06, .8, 'hazard')
  text.write('a', vec(x + .09, y - .21, z + .3), vec(1, 0, 0), .13, 'exit')
  text.write('b', vec(x + .09, y - .21, z - .3), vec(1, 0, 0), .13, 'exit')
  text.write('power', vec(-2.38, y + 1.07, z), vec(1, 0, 0), .8)
  for (const [key, ink] of [['w18', 'load'], ['w0', 'dark'], ['w21', 'live']] as const) text.write(key, vec(-2.385, y - .92, z), vec(1, 0, 0), .56, ink)
  // The cover swings back against the wall, away from whoever opens it.
  const hinge: Rig = { joint: 'door', at: vec(front, y, z - .44), weight: 1 }
  box(0x8b8674, front + .014, y, z, .028, .96, .88, undefined, hinge)
  box(gold, front + .03, y - .36, z, .006, .1, .8, 'hazard', hinge)
  box(ink, front + .036, y, z + half - .06, .03, .2, .05, undefined, hinge)
  text.write('power', vec(front + .034, y + .24, z), vec(1, 0, 0), .7, 'painted', hinge)
}

function terminal({ box, rod }: Kit, text: Lettering) {
  const { x, z } = TERMINAL, wall = 2.4, screen = x + .012, inward = vec(-1, 0, 0)
  box(slate, (wall + x) / 2 + .03, .08, z, wall - x, .78, 1.02)
  box(ink, x + .024, .1, z, .012, .56, .8)
  for (const s of SIDES) box(steel, x + .02, .1, z + s * .45, .04, .7, .05)
  box(steel, x + .02, .45, z, .04, .05, .95)
  // Keys on a shelf, and a badge for everyone who is still signed in.
  box(steel, x + .02, -.31, z, .2, .035, .82)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 11; j++) box(j === 10 ? orange : bone, x - .05 + i * .045, -.286, z - .3 + j * .06, .034, .014, .046)
  for (let i = 0; i < 6; i++) {
    box(bone, 2.37, -.86, z - .4 + i * .16, .02, .15, .1)
    box(0xffffff, 2.357, -.91, z - .4 + i * .16, .008, .016, .05, 'badge')
  }
  rod(ink, vec(2.36, -.4, z + .4), vec(2.36, -.8, z + .4), .015)
  text.write('terminal', vec(2.37, .62, z - .04), inward, .76)
  text.write('boot', vec(screen, .11, z), inward, .76, 'boot')
  text.write('ready', vec(screen - .002, .11, z), inward, .76, 'ready')
  text.write('copied', vec(screen - .004, -.13, z), inward, .66, 'copied')
}

function cradle({ box, rod }: Kit, text: Lettering) {
  const { x, y, z } = RECORDER, case_: Rig = { joint: 'taken', at: RECORDER, weight: 1 }
  box(slate, -2.38, y, z, .06, .74, .9)
  for (const s of SIDES) {
    box(steel, -2.27, y + s * .24, z, .22, .035, .62)
    box(steel, -2.2, y, z + s * .33, .08, .5, .04)
    box(0xffffff, -2.15, y + s * .24, z + .24, .02, .02, .08, 'latch')
  }
  box(ink, -2.345, y, z, .01, .38, .54)
  rod(steel, vec(-2.34, y, z + .12), vec(-2.28, y, z + .12), .03, 12)
  box(orange, x - .06, y, z, .22, .32, .5, undefined, case_)
  for (const s of SIDES) box(bone, x - .06, y, z + s * .19, .224, .324, .035, undefined, case_)
  rod(steel, vec(x + .08, y + .125, z - .11), vec(x + .08, y + .125, z + .11), .012, 8, undefined, case_)
  for (const s of SIDES) rod(steel, vec(x + .04, y + .125, z + s * .11), vec(x + .08, y + .125, z + s * .11), .01, 8, undefined, case_)
  text.write('recorder', vec(x + .053, y - .122, z), vec(1, 0, 0), .33, 'painted', case_)
  text.write('marks', vec(x + .053, y + .008, z + .02), vec(1, 0, 0), .11, 'painted', case_)
  text.write('recorder', vec(-2.38, y + .5, z), vec(1, 0, 0), .62)
}

// ——— The hold ———

function* hold(text: Lettering) {
  const kit = workshop(), { box, rod, hose, adrift, surround, add } = kit, middle = -21.5, length = 11
  surround(slate, -15.95, .1, 2.42, 2.22, 5, 3.4)
  for (const s of SIDES) {
    box(ink, s * 5.05, 0, middle, .1, 6.9, length)
    box(ink, 0, s * 3.45, middle, 10.1, .1, length)
    for (let i = 0; i < 4; i++) {
      const z = -17.3 - i * 2.75
      box(pad, s * 4.97, 0, z, .05, 2.2, 2.3, 'quilt')
      box(slate, 0, s * 3.36, z, 5.6, .06, 2.4)
      for (const y of SIDES) box(0x39424a, s * 4.97, y * 2.35, z, .05, 1.7, 2.4)
    }
    for (let i = 0; i < 5; i++) {
      const z = -16.12 - i * 2.68
      box(steel, s * 4.88, 0, z, .24, 6.8, .16)
      box(steel, 0, s * 3.28, z, 10, .24, .16)
      for (const y of SIDES) box(steel, s * 4.6, y * 3, z, 1.1, .16, .15, undefined, undefined, -s * y * Math.PI / 4)
    }
    for (const y of SIDES) box(0xffffff, s * 3.7, y * 3.2, -21.5, .1, .06, 9.2, 'hold')
    // Freight lashed to the walls, clear of the middle
    for (const [i, [y, z, h, d]] of ([[-2.55, -18.4, 1.35, 1.9], [2.5, -18.1, 1.2, 1.5], [-2.5, -21.2, 1.5, 2.1], [2.55, -21.4, 1.1, 2.0]] as const).entries()) {
      const w = .62 + .16 * scatter(i + s)
      box(FREIGHT[(i + (s > 0 ? 2 : 0)) % 5]!, s * (4.75 - w / 2), y, z, w, h, d, 'ridges')
      for (const e of SIDES) box(ink, s * (4.75 - w / 2), y, z + e * d * .32, w + .03, h + .03, .05)
    }
    // Jaws around the find. They wait open at the walls and close for good if the feed is cut.
    const jaw: Rig = { joint: 'jaw', at: SEED, weight: s }
    const facets = new SphereGeometry(1.5, 9, 9, s > 0 ? Math.PI / 2 : -Math.PI / 2, Math.PI).toNonIndexed()
    facets.computeVertexNormals()
    const lining = new SphereGeometry(1.42, 14, 10, s > 0 ? Math.PI / 2 : -Math.PI / 2, Math.PI), order = lining.index!
    for (let i = 0; i < order.count; i += 3) {
      const a = order.getX(i)
      order.setX(i, order.getX(i + 1))
      order.setX(i + 1, a)
    }
    add(facets.translate(SEED.x, SEED.y, SEED.z), 0x4c565d, undefined, jaw)
    add(lining.translate(SEED.x, SEED.y, SEED.z), ink, undefined, jaw)
    add(new TorusGeometry(1.48, .06, 6, 40).rotateY(Math.PI / 2).translate(s * .07, 0, SEED.z), steel, undefined, jaw)
    add(new TorusGeometry(1.53, .014, 6, 48).rotateY(Math.PI / 2).translate(s * .02, 0, SEED.z), 0xffffff, 'seam', jaw)
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * 2 * Math.PI
      box(gold, s * .1, Math.sin(a) * 1.53, SEED.z + Math.cos(a) * 1.53, .16, .14, .14, 'hazard', jaw)
    }
    rod(steel, vec(s * 1.45, 0, SEED.z), vec(s * 1.95, 0, SEED.z), .22, 16, undefined, jaw)
    for (const y of SIDES) rod(steel, vec(s * 1.62, y * .42, SEED.z), vec(s * 5, y * .42, SEED.z), .045, 10)
    // Eight lines hold it off the walls, all of them pulled straight.
    for (const y of SIDES) for (const z of [-20.6, -26.6]) {
      const anchor = vec(s * 4.72, y * 3.12, z), out = anchor.clone().sub(SEED), reach = out.length()
      const tip = SEED.clone().addScaledVector(out.normalize(), 1.03)
      const g = new CylinderGeometry(.021, .021, reach - 1.03, 6, 14).applyQuaternion(turn.setFromUnitVectors(UP, out)).translate((anchor.x + tip.x) / 2, (anchor.y + tip.y) / 2, (anchor.z + tip.z) / 2)
      add(g, steel, undefined, { joint: 'tie', at: anchor, weight: p => clamp(p.distanceTo(anchor) / (reach - 1.03), 0, 1) })
      add(new SphereGeometry(.09, 12, 8).translate(anchor.x, anchor.y, anchor.z), orange)
      box(slate, anchor.x + s * .13, anchor.y, anchor.z, .2, .3, .3)
    }
  }
  box(ink, 0, 0, -27.05, 10, 6.8, .1)
  for (let i = 0; i < 5; i++) for (const y of SIDES) box(i % 2 ? 0x39424a : pad, (i - 2) * 1.95, y * 1.62, -26.97, 1.8, 3, .06, i % 2 ? undefined : 'quilt')

  yield
  // The way back is a frame of light that needs no power, with the word over it.
  surround(0xffffff, -16.03, .04, 2.52, 2.32, 2.6, 2.4, 'exit')
  const back = vec(0, 0, -1)
  box(ink, 0, 2.77, -16.02, 2.7, .52, .05)
  text.write('out', vec(0, 2.77, -16.055), back, 2.5, 'exit')
  text.write('out', vec(0, -2.72, -16.03), back, 1.8, 'exit')
  for (const s of SIDES) {
    text.write(s < 0 ? 'left' : 'right', vec(s * 4.7, .1, -19.7), vec(-s, 0, 0), 1.25, 'exit')
    box(ink, s * 4.8, .1, -19.7, .16, .46, 1.36)
  }
  text.write('hold', vec(0, 2.35, -26.92), AFT, 3)
  for (const [key, ink] of [['w18', 'load'], ['w0', 'dark'], ['w21', 'live']] as const) text.write(key, vec(0, -2.6, -26.92), AFT, 2, ink)

  // The feed drops to the deck and climbs into the cradle under the object.
  hose(0xffffff, [vec(-2.37, .62, -15.9), vec(-2.45, .6, -16.12), vec(-2.7, .3, -16.2), vec(-2.75, -2.6, -16.2), vec(-2.5, -3.2, -16.7), vec(-1.2, -3.24, -20), vec(-.2, -3.24, -23), vec(0, -2.9, -23.9), vec(0, -1.9, -24)], .034, 'feed', undefined, 70, 8)
  add(new CylinderGeometry(.5, .8, .22, 12).translate(0, -3.18, SEED.z), slate)
  rod(steel, vec(0, -3.1, SEED.z), vec(0, -1.75, SEED.z), .07, 12)
  add(new TorusGeometry(.34, .03, 8, 24).rotateX(Math.PI / 2).translate(0, -1.72, SEED.z), gold)
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * 2 * Math.PI
    rod(steel, vec(Math.cos(a) * .34, -1.72, SEED.z + Math.sin(a) * .34), vec(Math.cos(a) * .2, -1.56, SEED.z + Math.sin(a) * .2), .014)
  }

  adrift(vec(-3.1, -1.4, -18.7), vec(.7, .5, .3), GEAR.stool)
  adrift(vec(3.3, .9, -19.3), vec(.2, -1.1, .8), GEAR.helmet)
  adrift(vec(-3.4, 1.3, -20.4), vec(.9, .4, 1.2), GEAR.mug)
  adrift(vec(3.2, -1.5, -20.1), vec(1.2, .8, .1), GEAR.coil)
  adrift(vec(-2.9, 1.9, -17.6), vec(.3, 1.6, .5), GEAR.boot)
  adrift(vec(3.0, 1.9, -17.4), vec(.5, .3, 1.1), GEAR.pages)
  yield
  return kit.geometry()
}

// ——— The object ———

/** A closed husk of black plates over a core. Each plate knows its nest, so the shader can seal it or let it open. */
function seedling() {
  const { position: corners } = new IcosahedronGeometry(1, 2).attributes, plates = corners!.count / 3
  const position: number[] = [], normal: number[] = [], nest: number[] = [], plate: number[] = []
  const face = (a: Vector3, b: Vector3, c: Vector3, from: Vector3, lit: number, id: number) => {
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    for (const p of [a, b, c]) {
      position.push(p.x, p.y, p.z)
      normal.push(n.x, n.y, n.z)
      nest.push(from.x, from.y, from.z)
      plate.push(id, lit)
    }
  }
  for (let i = 0; i < plates; i++) {
    const p = [0, 1, 2].map(j => new Vector3().fromBufferAttribute(corners!, i * 3 + j).multiply(vec(.92, 1.3, .92)))
    const m = p[0]!.clone().add(p[1]!).add(p[2]!).divideScalar(3)
    const outer = p.map(v => v.clone().sub(m).multiplyScalar(.95)), inner = p.map(v => v.clone().sub(m).multiplyScalar(.66).addScaledVector(m, -.17))
    const peak = m.clone().multiplyScalar(.02 + .07 * scatter(i + 400)), id = (i + .5) / plates
    for (let j = 0; j < 3; j++) {
      const k = (j + 1) % 3
      face(outer[j]!, outer[k]!, peak, m, 0, id)
      face(outer[k]!, outer[j]!, inner[j]!, m, 1, id)
      face(outer[k]!, inner[j]!, inner[k]!, m, 1, id)
    }
    face(inner[2]!, inner[1]!, inner[0]!, m, 1, id)
  }
  const core = new IcosahedronGeometry(.52, 5).attributes
  for (let i = 0; i < core.position!.count; i++) {
    position.push(core.position!.getX(i), core.position!.getY(i), core.position!.getZ(i))
    normal.push(core.normal!.getX(i), core.normal!.getY(i), core.normal!.getZ(i))
    nest.push(0, 0, 0)
    plate.push(-1, 1)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3))
  g.setAttribute('nest', new BufferAttribute(new Float32Array(nest), 3))
  g.setAttribute('plate', new BufferAttribute(new Float32Array(plate), 2))
  g.computeBoundingSphere()
  g.boundingSphere!.center.copy(SEED)
  g.boundingSphere!.radius = 4
  return g
}

// ——— Points of light ———

const GLOW = { exit: 0, flood: 1, bulb: 2, seed: 3, dust: 4, spark: 5, port: 6, starboard: 7, life: 8, latch: 9, pollen: 10 } as const

/** Haloes, dust in the beam and the lives inside the object, all quads that turn to the eye. */
function motes() {
  const centre: number[] = [], corner: number[] = [], mote: number[] = [], index: number[] = []
  const put = (p: Vector3, size: number, kind: keyof typeof GLOW, seed = 0) => {
    const at = centre.length / 3
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      centre.push(p.x, p.y, p.z)
      corner.push(x, y)
      mote.push(size, GLOW[kind], seed)
    }
    index.push(at, at + 1, at + 2, at, at + 2, at + 3)
  }
  for (const s of SIDES) {
    put(vec(s * 3.35, 3.38, .3), .75, 'flood')
    put(vec(s * 5.35, 3.1, .2), .5, s < 0 ? 'starboard' : 'port')
    put(vec(RECORDER.x + .02, s * .24, RECORDER.z + .24), .09, 'latch')
  }
  for (const [i, z] of BULBS.entries()) put(vec(0, 2.02, z), .62, 'bulb', i)
  put(SEED, 3.4, 'seed')
  for (let i = 0; i < 7; i++) put(SEED, .34, 'life', i)
  for (let i = 0; i < 18; i++) put(vec(4.05, -2.3, .1), .02, 'spark', i / 18)
  const dust = QUEST ? 260 : 620
  for (let i = 0; i < dust; i++) {
    const deep = i % 3 === 0, x = scatter(i + 500) * 2 - 1, y = scatter(i + 1500) * 2 - 1, z = scatter(i + 2500)
    put(deep ? vec(x * 4.6, y * 3.1, -16.2 - z * 10.5) : vec(x * 2.25, y * 2.05, .8 - z * 16.6), .0035 + .006 * scatter(i + 3500), 'dust', scatter(i + 4500))
  }
  for (let i = 0; i < 210; i++) put(SEED, .008 + .016 * scatter(i + 5500), 'pollen', (i + .5) / 210)
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(centre), 3))
  g.setAttribute('corner', new BufferAttribute(new Float32Array(corner), 2))
  g.setAttribute('mote', new BufferAttribute(new Float32Array(mote), 3))
  g.setIndex(index)
  return g
}

// ——— Shaders ———

const num = (x: number) => x.toFixed(4), vector = (v: Vector3) => `vec3(${v.toArray().map(num).join()})`
/** Half the width of the lamp's shadow map one metre out. */
const LENS = Math.tan(40 * Math.PI / 180)

const MOTION = `
  uniform float time, cover, plug, taken, seal, bloom;
  uniform vec3 pilot;
  uniform bool still;
  const vec3 SEED = ${vector(SEED)};
  mat3 spin(vec3 k, float a) {
    float c = cos(a), s = sin(a);
    vec3 q = k*(1.-c);
    return mat3(q.x*k.x+c, q.x*k.y+k.z*s, q.x*k.z-k.y*s,
                q.y*k.x-k.z*s, q.y*k.y+c, q.y*k.z+k.x*s,
                q.z*k.x+k.y*s, q.z*k.y-k.x*s, q.z*k.z+c);
  }`

/** Everything that moves on the wreck itself. The lamp's shadows use it too. */
const RIG = MOTION + `
  attribute vec4 pivot;
  attribute float joint;
  void rig(inout vec3 p, inout vec3 n) {
    if (joint < .5) return;
    vec3 c = pivot.xyz, q = p-c;
    float w = pivot.w, t = still ? 0. : time;
    if (joint < 1.5) {
      vec3 k = normalize(vec3(sin(w*12.9),cos(w*7.3),sin(w*4.1+1.)));
      bool outside = c.z > 0.;
      mat3 R = spin(k, outside ? t*(.05+.06*fract(w*3.7)) : .55*sin(t*(.13+.08*fract(w*5.3))+w*9.));
      n = R*n;
      c += vec3(sin(t*.17+w*5.),sin(t*.23+w*8.),cos(t*.13+w*3.)) * vec3(.05,.09,.12);
      // Loose things give way before they touch the visor.
      vec3 away = c-pilot;
      float d = length(away);
      c += away/max(d,.01) * .5*smoothstep(1.35,.4,d);
      if (!outside) {
        vec2 room = c.z > -16. ? vec2(2.02,1.86) : vec2(4.5,3.);
        c.xy = clamp(c.xy,-room,room);
      }
      p = c + R*q;
    } else if (joint < 2.5) {
      mat3 R = spin(vec3(0.,1.,0.),cover*2.86);
      p = c + R*q;
      n = R*n;
    } else if (joint < 3.5) {
      p += vec3(.05,-.13,-.05) * w * (1.-plug);
    } else if (joint < 4.5) {
      // Into the pilot's hands
      p = mix(c,pilot-vec3(0.,.35,0.),taken*taken) + q*(1.-taken);
    } else if (joint < 5.5) {
      p.x += w*2.9*(1.-seal);
    } else if (joint < 6.5) {
      p += w*w*.16*vec3(sin(t*.7+c.x*4.+w*2.),cos(t*.58+c.y*3.+w*3.),sin(t*.49+c.x*2.));
    } else {
      vec3 out_ = c-SEED;
      float far = length(out_);
      out_ /= far;
      vec3 side = normalize(cross(out_,vec3(.3,.2,1.)));
      // Taut lines tremble. Cut free, they curl back towards the walls.
      p += side*.006*(1.-seal)*(1.-bloom)*sin(w*3.14159)*sin(t*9.+c.x);
      p += out_*w*(.62*seal + .52*far*bloom);
      p += bloom*w*.5*(side*sin(w*6.+t*.5+c.y) + cross(side,out_)*cos(w*5.+t*.4+c.x));
    }
  }`

const HUSK = MOTION + `
  attribute vec3 nest;
  attribute vec2 plate;
  void rig(inout vec3 p, inout vec3 n) {
    float t = still ? 0. : time;
    if (plate.x < 0.) {
      p = SEED + p*(1.+.03*sin(t*.9))*mix(1.,.7,seal);
      return;
    }
    // Closed, the husk breathes in a slow wave. Sealed, it draws in and stops.
    float breath = .5+.5*sin(t*.8-nest.y*2.4+plate.x*4.);
    vec3 c = nest*(1.+.05*breath*(1.-seal)-.06*seal);
    // Open, the plates ride seven loops.
    float at = plate.x*7., loop = floor(at), a = fract(at)*6.28319 + t*(.045+.012*loop)*(mod(loop,2.)*2.-1.);
    float r = 1.62+.17*loop;
    vec3 o = vec3(cos(a),sin(a),.3*sin(a+loop*.9))*r*vec3(1.05,1.,.55);
    float e = smoothstep(0.,1.,clamp(bloom*1.7-.7*fract(plate.x*13.7),0.,1.));
    c = mix(c,o,e) + normalize(nest)*sin(e*3.14159)*.55;
    mat3 R = spin(normalize(nest.yzx+vec3(.11,.07,.13)),e*(3.+plate.x*6.+t*.22));
    p = SEED + c + R*p*mix(1.,.66,e);
    n = R*n;
  }`

/** Where the eye is, in the wreck's own metres. The scene may be drawn at any scale. */
const SIGHT = `
  mat4 m = modelViewMatrix;
  eye = -(m[3].xyz*mat3(m)) / dot(m[0].xyz,m[0].xyz);`

const LIGHT = `
  uniform float time, seal, bloom, floodlight, beat;
  uniform vec3 sun, tintSun, lampEye, seedLight, holdLight, pilot;
  uniform mat3 lampFrame;
  uniform bool lamp, shadowed, still;
  uniform float bulbs[${BULBS.length}];
  uniform sampler2D shade;
  const vec3 SEED = ${vector(SEED)};
  const float LIP[${LIP.length}] = float[${LIP.length}](${LIP.map(num).join()});
  const float BULB[${BULBS.length}] = float[${BULBS.length}](${BULBS.map(num).join()});

  /** Metres inside the torn lip, below zero beyond it. */
  float mouth(vec2 p) {
    float a = (atan(p.y,p.x+1e-5)/6.2831853 + 1.)*${LIP.length}.;
    int i = int(a);
    return mix(LIP[i%${LIP.length}],LIP[(i+1)%${LIP.length}],fract(a)) - length(p);
  }
  bool aboard(vec3 p) { return p.z < -.02 && p.z > -27.15 && abs(p.x) < 5.15 && abs(p.y) < 3.52; }

  /** Follow sunlight back out through the breach. */
  float daylight(vec3 p) {
    if (sun.z < .03) return 0.;
    float far = -p.z/sun.z, soft = .015+.005*far;
    float open = smoothstep(-soft,soft,mouth(p.xy+sun.xy*far));
    if (p.z < -16.) {
      vec2 door = vec2(2.4,2.2) - abs(p.xy+sun.xy*(-16.-p.z)/sun.z);
      open *= smoothstep(-.03,.03,min(door.x,door.y));
    }
    return open;
  }

  /** The map holds one over the depth, which is linear across any flat surface, so it filters cleanly. */
  float unshaded(vec3 p, vec3 N) {
    vec3 q = (p+N*.045-lampEye)*lampFrame;
    float z = max(-q.z,.02);
    vec2 uv = .5+.5*q.xy/(z*${num(LENS)});
    if (!shadowed || any(greaterThan(abs(uv-.5),vec2(.49)))) return 1.;
    float here = 1./z, sum = 0., step_ = 1.1/float(textureSize(shade,0).x);
    for (int i = 0; i < 5; i++) {
      vec2 tap = i == 0 ? vec2(0.) : vec2(i < 3 ? 1. : -1., (i&1) == 1 ? 1. : -1.);
      sum += smoothstep(here*1.012,here*1.04,texture2D(shade,uv+tap*step_).r);
    }
    return 1.-sum*.2;
  }

  /** Light and highlights on a surface: Sun, helmet, strip lights, stored light in the exit paint, and the object. */
  vec3 illuminate(vec3 p, vec3 N, vec3 V, out vec3 shine) {
    bool inside = aboard(p);
    float key = max(0.,dot(N,sun)), day = key > 0. ? (inside ? daylight(p) : 1.) : 0.;
    vec3 warm = tintSun*vec3(1.,.93,.82), R = reflect(-V,N);
    vec3 light = warm*key*day*(inside ? 3.4 : 2.7);
    shine = warm*day*pow(max(0.,dot(R,sun)),36.)*1.8;
    float up = N.y*.5+.5;
    if (inside) {
      light += vec3(.010,.014,.022)*(.5+up);
      bool passage = p.z > -16.;
      for (int i = 0; i < ${BULBS.length}; i++) {
        if (bulbs[i] < .003) continue;
        // Past the doorway the ceiling cuts the strip lights off.
        vec3 d = vec3(clamp(p.x,-.2,.2),2.1,clamp(p.z,BULB[i]-.55,BULB[i]+.55)) - p;
        float d2 = dot(d,d);
        light += vec3(1.,.86,.66)*1.5*bulbs[i]*(.15+max(0.,dot(N,d)/sqrt(d2+.01)))/(.35+d2)*(passage ? 1. : .35);
      }
      if (passage) light += vec3(.03,.30,.15)*(.13+.16*max(0.,-N.y))*exp(-1.5*length(vec2(abs(p.x)-1.72,p.y+2.2)));
      else {
        vec2 q = abs(p.xy);
        light += vec3(.03,.30,.15)*.5*exp(1.3*(p.z+16.)-2.*abs(max(q.x-2.56,q.y-2.36)));
        vec2 d = vec2(3.7,3.15)-q;
        light += holdLight*(.12+max(0.,dot(normalize(abs(N.xy)*sign(N.xy*p.xy)+1e-4),normalize(d+1e-4)))*length(N.xy))/(.5+dot(d,d));
      }
      // The object throws the shadows of its own plates round the hold and down the passage.
      vec3 to = SEED-p;
      float d2 = dot(to,to);
      vec3 dir = to*inversesqrt(d2+1e-4);
      float t = still ? 0. : time, a = atan(dir.y,dir.x), r = acos(clamp(abs(dir.z),0.,1.));
      float leaf = sin(a*7.+t*.09+2.6*sin(r*4.-t*.07))*sin(r*8.-t*.11+a);
      float gobo = mix(.75+.25*leaf,.22+1.25*smoothstep(-.12,.4,leaf),bloom);
      light += seedLight*gobo*(.08+.92*max(0.,dot(N,dir)))/(1.+.075*d2);
      shine += seedLight*pow(max(0.,dot(R,dir)),24.)*gobo/(1.+.05*d2);
    } else {
      light += vec3(.42,.58,.9)*(.035+.045*up) + vec3(.9,.72,.46)*.03*(1.-up);
      // Two failing floodlights rake the name.
      if (N.z > .3 && p.z < .8) {
        vec2 d = vec2(abs(p.x)-3.35,p.y-3.3);
        light += vec3(1.,.87,.68)*floodlight*1.7*exp(-.42*dot(d*vec2(.8,1.15),d))*step(p.y,3.42);
      }
      // What burns in the hold spills over the lip.
      light += seedLight*.05*smoothstep(-1.2,0.,mouth(p.xy))*step(-.6,p.z)*step(p.z,1.5);
    }
    if (lamp) {
      vec3 ray = p-lampEye;
      float d2 = dot(ray,ray);
      ray *= inversesqrt(d2+1e-4);
      float cone = dot(ray,-lampFrame[2]), beam = .035+.3*smoothstep(.77,.93,cone)+.85*smoothstep(.9,.985,cone);
      float facing = max(0.,-dot(N,ray));
      if (facing > 0.) {
        vec3 c = vec3(3.1,3.35,3.6)*beam*unshaded(p,N)*(1.-smoothstep(38.,70.,sqrt(d2)))/(1.+.032*d2);
        light += c*facing;
        shine += c*pow(max(0.,dot(R,-ray)),44.)*.6;
      }
    }
    return light;
  }`

type Uniforms = Record<string, IUniform>

/** Every solid part of the wreck. */
const metal = (uniforms: Uniforms) => paint({
  uniforms,
  vertexShader: RIG + `
    attribute vec4 tint;
    varying vec4 coat;
    varying vec3 at, n, eye;
    varying vec2 trim;
    void main() {
      at = position;
      n = normal;
      coat = tint;
      trim = uv;
      rig(at,n);
      ${SIGHT}
      gl_Position = projectionMatrix*m*vec4(at,1.);
    }`,
  fragmentShader: LIGHT + `
    uniform float power, trace, latch, taken;
    uniform vec2 leads;
    uniform vec3 windows;
    varying vec4 coat;
    varying vec3 at, n, eye;
    varying vec2 trim;
    float hash(vec2 p) { return fract(sin(dot(p,vec2(43.7,67.3)))*934.83); }

    vec3 glowing(int f) {
      float t = still ? 0. : time;
      if (f == ${FINISH.window}) {
        float pane = floor(at.x/.78+.5), dead = step(.42,hash(vec2(pane,3.)));
        return vec3(.012,.016,.022) + windows*dead*(.6+.4*hash(vec2(pane,9.)))*smoothstep(.0,.3,trim.y);
      }
      if (f == ${FINISH.flood}) return vec3(1.,.87,.68)*(.03+3.6*floodlight);
      if (f == ${FINISH.exit}) return vec3(.16,1.,.48)*.62;
      if (f == ${FINISH.bulb}) {
        int i = 0;
        for (int j = 1; j < ${BULBS.length}; j++) if (abs(at.z-BULB[j]) < abs(at.z-BULB[i])) i = j;
        return vec3(.02,.022,.024) + vec3(1.,.88,.7)*2.9*bulbs[i];
      }
      if (f == ${FINISH.bus}) {
        // The scanner's pulse shows the break first. Current follows later.
        float run = fract(trim.x*.42-t*.5), pulse = exp(-14.*abs(run-.5));
        vec3 dead = vec3(.028,.032,.036);
        return dead + vec3(.1,.75,1.)*trace*(.12+1.5*pulse) + vec3(1.,.8,.5)*power*(.22+.7*pulse);
      }
      if (f == ${FINISH.feed}) {
        float run = fract(trim.x*.3-t*.32), pulse = still ? .3 : exp(-9.*abs(run-.5));
        vec3 warm = mix(vec3(1.,.36,.05),vec3(1.,.68,.34),bloom);
        return vec3(.03,.024,.02) + warm*(.13+.9*pulse)*(1.-seal)*(1.+.9*bloom);
      }
      if (f == ${FINISH.status}) return mix(vec3(.7,.03,.01),vec3(.1,1.,.38),power)*(power > .5 ? 1.2 : .5);
      if (f == ${FINISH.latch}) return mix(vec3(.05,.02,.01),mix(vec3(1.,.5,.08),vec3(.1,.3,.2),taken),latch)*1.4;
      if (f == ${FINISH.hold}) return vec3(.012) + holdLight*1.6;
      if (f == ${FINISH.seam}) return vec3(.02) + vec3(1.,.42,.06)*2.4*smoothstep(.85,1.,seal);
      if (f == ${FINISH.battery}) return vec3(1.,.55,.2)*.5;
      if (f == ${FINISH.tablet}) {
        // A page left open, too cracked to read
        float line = step(.35,fract(trim.y*9.))*step(trim.x,.35+.55*hash(vec2(floor(trim.y*9.),1.)))*step(.08,trim.x);
        float crack = smoothstep(.012,.0,abs(trim.y-.3-.6*trim.x+.06*sin(trim.x*17.)));
        return vec3(.05,.17,.22)*(.4+1.3*line) + crack*.08;
      }
      if (f == ${FINISH.port}) return vec3(1.,.04,.02)*(still ? 1. : .5+1.3*pow(.5+.5*sin(t*1.6),4.));
      if (f == ${FINISH.starboard}) return vec3(.03,1.,.3)*(still ? 1. : .5+1.3*pow(.5+.5*sin(t*1.6),4.));
      if (f == ${FINISH.leadA}) return vec3(.12,.05,.02) + vec3(1.,.5,.1)*1.7*leads.x;
      if (f == ${FINISH.leadB}) return vec3(.02,.07,.1) + vec3(.15,.8,1.)*1.7*leads.y;
      return vec3(.02) + vec3(.2,1.,.5)*power*.9;
    }

    void main() {
      int f = int(floor(coat.a+.5));
      if (f > 0) {
        gl_FragColor = vec4(glowing(f),1.);
        return;
      }
      vec3 N = normalize(n), V = normalize(eye-at), base = coat.rgb;
      if (dot(N,V) < 0.) N = -N; // linings share the normals of their shells
      bool inside = aboard(at);
      float grime = .5+.25*sin(at.x*1.9+2.*sin(at.y*2.3+at.z*.8))+.25*sin(at.z*2.7+1.7*sin(at.x*1.3-at.y*3.1));
      float polish = .1+.45*max(base.r,max(base.g,base.b)), bevel = 0.;
      if (f == ${FINISH.armour}) {
        // Overlapping plates with fasteners, burnt back around both wounds
        vec2 cell = at.xy*vec2(.77,1.12), q = abs(fract(cell)-.5), aa = fwidth(cell)+1e-4;
        base *= .82+.3*hash(floor(cell));
        base *= 1.-.55*max(smoothstep(.485-aa.x,.495,q.x),smoothstep(.485-aa.y,.495,q.y));
        float fastener = length((abs(q)-vec2(.44,.42))/vec2(.77,1.12));
        base *= 1.-.4*smoothstep(.022,.014,fastener)*(1.-smoothstep(.02,.08,aa.x));
        float burn = max(smoothstep(-1.5,.05,mouth(at.xy)),smoothstep(1.9,.8,length(at.xy-vec2(4.05,-2.35))));
        base = mix(base,vec3(.012,.010,.009),clamp(burn*(.72+.5*grime),0.,.94));
        polish *= 1.-.8*burn;
      } else if (f == ${FINISH.ridges}) {
        float along = abs(N.z) > .6 ? at.x : at.z, w = along*17., soft = 1.-smoothstep(.5,2.2,fwidth(w));
        float slope = cos(w)*soft*.55;
        N = normalize(N+(abs(N.z) > .6 ? vec3(slope,0.,0.) : vec3(0.,0.,slope)));
        base *= .82+.2*sin(w)*soft;
        base = mix(base,vec3(.09,.035,.015),smoothstep(.66,.95,grime)*.7);
      } else {
        vec2 rim = min(trim,1.-trim)/max(fwidth(trim),vec2(1e-4));
        bevel = 1.-smoothstep(.15,1.7,min(rim.x,rim.y));
        if (f == ${FINISH.quilt}) {
          vec2 inset = abs(abs(trim-.5)-.44), tuft = abs(fract(trim*vec2(4.,3.))-.5);
          base *= 1.1-.45*(1.-smoothstep(.004,.012,min(inset.x,inset.y)))-.2*smoothstep(.44,.5,max(tuft.x,tuft.y));
          polish = .05;
        } else if (f == ${FINISH.hazard}) {
          float band = (at.x+at.y+at.z)*7.5, aa = max(fwidth(band),.001);
          float stripe = smoothstep(.25-aa,.25+aa,abs(fract(band)-.5));
          base = mix(vec3(.014,.014,.015),vec3(.78,.4,.045),mix(stripe,.5,smoothstep(.3,.9,aa)));
        }
      }
      base *= .74+.34*grime;
      // Air froze to the lip on its way out. A dead hold frosts over too.
      float cold = inside ? smoothstep(-3.2,-.3,at.z)*.55 : 0.;
      if (at.z < -16.) cold = seal*(.5+.4*smoothstep(-19.,-25.,at.z));
      if (cold > .01) {
        float rime = smoothstep(1.-cold,1.25-cold*.5,grime+.35*hash(floor(at.xy*90.)+floor(at.z*90.)));
        base = mix(base,vec3(.5,.6,.7),rime*.6);
        polish += rime*.25;
      }
      vec3 shine, light = illuminate(at,N,V,shine);
      vec3 color = base*light + polish*shine + bevel*(.012+.06*base)*light;
      if (inside) {
        // Corners stay dark
        vec2 room = at.z > -16. ? vec2(2.45,2.27) : vec2(5.,3.4), gap = room-abs(at.xy);
        color *= .5+.5*smoothstep(0.,.45,max(gap.x,gap.y))*smoothstep(-.1,.3,min(gap.x,gap.y)+.12);
      }
      gl_FragColor = vec4(color,1.);
    }`,
})

const print = (uniforms: Uniforms, map: Lettering['map']) => paint({
  uniforms: { ...uniforms, map: { value: map } },
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  vertexShader: RIG + `
    attribute vec4 tint;
    attribute float rise;
    varying vec3 at, n, eye;
    varying vec2 trim;
    varying float ink, row;
    void main() {
      at = position;
      n = normal;
      trim = uv;
      ink = tint.a;
      row = rise;
      rig(at,n);
      ${SIGHT}
      gl_Position = projectionMatrix*m*vec4(at,1.);
    }`,
  fragmentShader: LIGHT + `
    uniform sampler2D map;
    uniform float power, copied, choice;
    uniform float boot;
    varying vec3 at, n, eye;
    varying vec2 trim;
    varying float ink, row;
    void main() {
      vec4 mark = texture2D(map,trim);
      int f = int(floor(ink+.5));
      vec3 shine;
      if (f == ${INK.painted}) mark.rgb *= illuminate(at,normalize(n),normalize(eye-at),shine);
      // Charged paint. It reads in a blackout and never washes out under the lamp.
      else if (f == ${INK.exit}) mark.rgb *= .78;
      else if (f == ${INK.warm}) mark.rgb *= mix(.75,.1,seal);
      else {
        float on = 0.;
        if (f == ${INK.boot}) on = step(.02,boot)*step(row,boot*1.6)*step(boot,.86);
        else if (f == ${INK.ready}) on = step(.86,boot)*step(row,(boot-.86)*9.);
        else if (f == ${INK.copied}) on = copied*step(.99,boot);
        else if (f == ${INK.load}) on = step(abs(choice),.5)*step(.3,power);
        else if (f == ${INK.dark}) on = step(choice,-.5);
        else on = step(.5,choice);
        mark.rgb *= 1.25;
        mark.a *= on;
      }
      if (mark.a < .004) discard;
      gl_FragColor = mark;
    }`,
})

const husk = (uniforms: Uniforms) => paint({
  uniforms,
  vertexShader: HUSK + `
    varying vec3 at, n, eye, home;
    varying vec2 kind;
    void main() {
      at = position;
      n = normal;
      kind = plate;
      home = plate.x < 0. ? position : nest+position;
      rig(at,n);
      ${SIGHT}
      gl_Position = projectionMatrix*m*vec4(at,1.);
    }`,
  fragmentShader: LIGHT + `
    varying vec3 at, n, eye, home;
    varying vec2 kind;
    void main() {
      vec3 N = normalize(n), V = normalize(eye-at), shine;
      float t = still ? 0. : time, facing = max(0.,dot(N,V)), alive = 1.-seal, edge = pow(1.-facing,3.);
      vec3 hot = mix(vec3(.62,.34,1.),vec3(1.,.62,.27),bloom);
      if (kind.x < -.5) {
        // Six lights drift under the surface. A seventh joins them only if they are fed.
        vec3 d = normalize(home), c = vec3(.004,.004,.008), into = refract(-V,N,.7);
        for (int i = 0; i < 7; i++) {
          float k = float(i), a = k*2.4+t*.13, y = cos(k*1.9+t*.09)*.8;
          vec3 node = vec3(sqrt(1.-y*y)*cos(a),y,sqrt(1.-y*y)*sin(a));
          float near = max(0.,dot(normalize(d+into*.5),node));
          c += mix(hot,vec3(1.,.9,.75),pow(near,60.))*(pow(near,14.)*1.3+pow(near,90.)*4.)*(i < 6 ? 1. : bloom);
        }
        float vein = pow(abs(sin(d.x*9.+2.*sin(d.y*7.+t*.3))*sin(d.z*8.+2.*sin(d.x*6.-t*.2))),6.);
        c += hot*vein*.25;
        gl_FragColor = vec4(c*alive*(.35+.65*beat+2.2*bloom)+hot*edge*.4*alive*(1.+2.*bloom),1.);
        return;
      }
      vec3 light = illuminate(at,N,V,shine);
      vec3 film_ = .5+.5*cos(6.28319*(facing*1.35+home.y*.22+t*.015+vec3(0.,.33,.67)));
      vec3 color = vec3(.010,.010,.013)*light + shine*(.35+.5*film_) + film_*edge*(.04+.16*light);
      if (kind.y > .5) color += hot*alive*(.10+.55*beat+1.3*bloom)*(.35+.65*facing);
      else color += film_*bloom*.09;
      color = mix(color,vec3(.10,.13,.16)*light,seal*.35);
      gl_FragColor = vec4(color,1.);
    }`,
})

const haze = (uniforms: Uniforms) => paint({
  ...additive,
  uniforms,
  vertexShader: `
    attribute vec2 corner;
    attribute vec3 mote;
    uniform float time, floodlight, latch, taken, seal, bloom, beat, bulbs[${BULBS.length}];
    uniform vec3 pilot, sun, tintSun, lampEye, seedLight;
    uniform mat3 lampFrame;
    uniform bool lamp, still;
    varying vec2 p;
    varying vec3 color;
    const vec3 SEED = ${vector(SEED)};
    void main() {
      vec3 c = position;
      float size = mote.x, s = mote.z, t = still ? 0. : time;
      int kind = int(mote.y+.5);
      p = corner;
      color = vec3(0.);
      if (kind == ${GLOW.flood}) color = vec3(1.,.85,.62)*.5*floodlight;
      else if (kind == ${GLOW.bulb}) color = vec3(1.,.84,.6)*.13*bulbs[int(s+.5)];
      else if (kind == ${GLOW.seed}) {
        size *= mix(.62,1.,bloom);
        color = seedLight*.045*(1.-seal);
      } else if (kind == ${GLOW.port}) color = vec3(1.,.05,.02)*(still ? .3 : .1+.4*pow(.5+.5*sin(t*1.6),4.));
      else if (kind == ${GLOW.starboard}) color = vec3(.03,1.,.3)*(still ? .3 : .1+.4*pow(.5+.5*sin(t*1.6),4.));
      else if (kind == ${GLOW.latch}) color = vec3(1.,.5,.08)*.7*latch*(1.-taken);
      else if (kind == ${GLOW.life}) {
        // Behind the husk until it opens
        float a = s*.8976+t*.16, r = mix(.5,1.34,bloom);
        c = SEED + vec3(cos(a)*r,sin(a)*r,.32*sin(a*2.+s));
        size *= .5+.5*bloom;
        color = mix(vec3(.6,.35,1.),vec3(1.,.7,.36),bloom)*(1.-seal)*(.25+1.2*bloom)*(s > 5.5 ? bloom : 1.);
      } else if (kind == ${GLOW.pollen}) {
        float age = fract(s*17.3+t*.035), a = s*39.+t*.12, r = 1.2+3.*age;
        c = SEED + vec3(cos(a)*r,sin(a*1.31+s*7.)*min(r,2.9),sin(a)*r*.75);
        color = mix(vec3(1.,.72,.38),vec3(.7,.5,1.),fract(s*7.))*1.5*bloom*sin(age*3.14159);
      } else if (kind == ${GLOW.spark}) {
        // A short spray every few seconds
        float age = fract(t*.21)*4.7*(.7+.5*fract(s*9.7));
        vec3 way = normalize(vec3(sin(s*51.),cos(s*37.)-.2,1.1+sin(s*23.)));
        c += way*age*1.7;
        size *= 1.-.6*age;
        color = still || age > 1. ? vec3(0.) : vec3(1.,.66,.3)*3.*(1.-age)*(1.-age);
      } else if (kind == ${GLOW.dust}) {
        c += vec3(sin(t*.05+s*31.),sin(t*.041+s*57.),cos(t*.037+s*43.))*.16;
        vec3 ray = c-lampEye;
        float d = length(ray), cone = lamp ? smoothstep(.86,.98,dot(ray/max(d,.01),-lampFrame[2])) : 0.;
        color = vec3(.75,.85,1.)*cone*smoothstep(.35,1.1,d)*(1.-smoothstep(4.,11.,d))*.6;
        if (c.z < -16.) color += seedLight*.09/(1.+.1*dot(c-SEED,c-SEED));
        for (int i = 0; i < ${BULBS.length}; i++) color += vec3(1.,.84,.6)*.05*bulbs[i]*exp(-1.5*abs(c.z-(${num(BULBS[0]!)}-3.*float(i))));
        size *= .6+.4*sin(t*.6+s*90.);
      }
      if (max(color.r,max(color.g,color.b)) < .002) {
        gl_Position = vec4(2.,2.,2.,1.);
        return;
      }
      vec4 v = modelViewMatrix*vec4(c,1.);
      v.xy += corner*size*length(modelViewMatrix[0].xyz);
      gl_Position = projectionMatrix*v;
    }`,
  fragmentShader: `
    varying vec2 p;
    varying vec3 color;
    void main() {
      float r = dot(p,p);
      if (r > 1.) discard;
      gl_FragColor = vec4(color*(exp(-5.5*r)-.004)*(1.-r),1.);
    }`,
})

/** One over the distance ahead of the lamp. An empty map reads as endless. */
const caster = (motion: string, uniforms: Uniforms) => new ShaderMaterial({
  uniforms,
  vertexShader: motion + `
    varying float ahead;
    void main() {
      vec3 at = position, n = normal;
      rig(at,n);
      vec4 v = modelViewMatrix*vec4(at,1.);
      ahead = -v.z;
      gl_Position = projectionMatrix*v;
    }`,
  fragmentShader: 'varying float ahead; void main() { gl_FragColor = vec4(1./max(ahead,.02),0.,0.,1.); }',
})

// ——— Behaviour ———

/** Uneven, but always slower than three flashes a second. */
function falter(time: number, seed: number) {
  if (calm.matches) return .75
  const wave = Math.sin(time * 2.3 + seed) + Math.sin(time * 3.7 + seed * 2.1) * .7 + Math.sin(time * .61 + seed) * .8
  return .12 + .88 * smoothstep(wave, -.7, .25)
}

/** The two leads repeat the patterns the scanner names: long, short, short and short, short, long. */
const PULSES = [[[0, .8], [1.15, 1.4], [1.75, 2]], [[0, .25], [.6, .85], [1.2, 2]]] as const
const lit = (time: number, lead: 0 | 1) => {
  const t = time % 3.4
  return PULSES[lead].some(([on, off]) => t >= on && t < off) ? 1 : 0
}

const DORMANT = new Color(.62, .34, 1), FED = new Color(1, .66, .33)
const WORKING = new Color(.36, .43, .46), SEALED = new Color(.22, .07, .01), AWAKE = new Color(.42, .2, .5)
const CABIN = new Color(1, .74, .42), GONE = new Color(.02, .03, .05), WATCHED = new Color(1.2, .66, .4)

/** In metres, centred on its breach, with the hold towards -Z. The sun direction is local. */
export interface Freighter {
  root: Group
  sun: Vector3
  tintSun: Color
  update(v: Interior | undefined, time: number, story: Investigation, headset: Headset): void
}

export function* freighter(renderer: WebGLRenderer): Generator<void, Freighter> {
  const root = new Group(), text = lettering(renderer)
  const shadowSupport = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')
  const map = new WebGLRenderTarget(QUEST ? 512 : 1024, QUEST ? 512 : 1024, { type: HalfFloatType, format: RedFormat })
  const sun = vec(.42, .38, .82).normalize(), tintSun = new Color(.38, .37, .35)
  const pilot = vec(0, 0, 99), lampEye = new Vector3(), lampFrame = new Matrix3(), seedLight = new Color(), holdLight = new Color(0), windows = new Color()
  const bulbs = BULBS.map(() => 0), leads = new Vector2()
  const motion = {
    time: { value: 0 }, cover: { value: 0 }, plug: { value: 0 }, taken: { value: 0 }, seal: { value: 0 }, bloom: { value: 0 },
    pilot: { value: pilot }, still: { value: false },
  }
  const uniforms = {
    ...motion,
    sun: { value: sun }, tintSun: { value: tintSun }, lampEye: { value: lampEye }, lampFrame: { value: lampFrame },
    lamp: { value: false }, shadowed: { value: false }, shade: { value: map.texture }, bulbs: { value: bulbs },
    seedLight: { value: seedLight }, holdLight: { value: holdLight }, windows: { value: windows }, leads: { value: leads },
    floodlight: { value: 0 }, beat: { value: 0 }, power: { value: 0 }, trace: { value: 0 }, latch: { value: 0 },
    boot: { value: 0 }, copied: { value: 0 }, choice: { value: 0 },
  }
  const solid = metal(uniforms), lens = new PerspectiveCamera(80, 1, .06, 45)
  const warm = (object: Mesh | Scene) => {
    if (renderer.extensions.has('KHR_parallel_shader_compile')) void renderer.compileAsync(object, lens)
  }
  const rooms = []
  for (const build of [exterior, passage, hold]) {
    yield
    const mesh = new Mesh(yield* build(text), solid)
    if (!rooms.length) warm(mesh)
    rooms.push(mesh)
  }
  yield
  const seed = new Mesh(seedling(), husk(uniforms))
  warm(seed)
  yield
  const signs = new Mesh(text.geometry(), print(uniforms, text.map))
  warm(signs)
  yield
  const light = new Mesh(motes(), haze(uniforms))
  warm(light)
  signs.frustumCulled = light.frustumCulled = false
  signs.renderOrder = 5
  light.renderOrder = 8
  root.add(...rooms, seed, signs, light)

  // The helmet lamp sits above the right temple, so that everything it lights drags a shadow the pilot can see.
  const stage = new Scene(), dark = caster(RIG, motion)
  stage.add(...rooms.map(({ geometry }) => new Mesh(geometry, dark)), new Mesh(seed.geometry, caster(HUSK, motion)))
  yield
  if (shadowSupport) warm(stage)

  const head = new Quaternion(), look = new Quaternion(), offset = new Vector3()
  /** Seconds since the bus came back, and how far each slower change has got. */
  let last: number | undefined, since = 0
  let previous: Investigation | undefined

  function shadows() {
    const { xr } = renderer, target = renderer.getRenderTarget(), presenting = xr.enabled
    try {
      xr.enabled = false
      renderer.setRenderTarget(map)
      renderer.clear()
      renderer.render(stage, lens)
    } finally {
      renderer.setRenderTarget(target)
      xr.enabled = presenting
    }
  }

  function update(v: Interior | undefined, time: number, story: Investigation, headset: Headset) {
    if (previous !== story) {
      previous = story
      last = undefined
    }
    const first = last === undefined, dt = clamp(time - (last ?? time), 0, .1), u = uniforms
    last = time
    /** Changes seen happening take their time. A restored flight finds them done. */
    const ease = (x: IUniform<number>, to: number, seconds: number) => {
      x.value = first ? to : x.value + clamp(to - x.value, -dt / seconds, dt / seconds)
    }
    const { scanned, open, powered, log, recorder, choice } = story, still = calm.matches
    u.time.value = time
    u.still.value = still
    ease(u.cover, open ? 1 : 0, 1.3)
    ease(u.plug, powered ? 1 : 0, .5)
    ease(u.taken, recorder ? 1 : 0, .8)
    ease(u.bloom, choice === 'sustain' ? 1 : 0, 7)
    ease(u.seal, choice === 'isolate' ? 1 : 0, 3.2)
    ease(u.copied, log ? 1 : 0, .4)
    since = !powered ? 0 : first ? 60 : since + dt
    u.power.value = smoothstep(since, .5, 1.6)
    u.latch.value = smoothstep(since, 2.6, 3)
    u.boot.value = clamp((since - 1.8) / 6, 0, 1)
    u.trace.value = scanned && !powered ? 1 : 0
    u.choice.value = choice === 'isolate' ? -1 : choice === 'sustain' ? 1 : 0
    leads.set(powered ? .25 : open ? lit(time, 0) : 0, powered ? 1 : open ? lit(time, 1) : 0)

    // Strip lights wake one after another away from the panel, and one of them never quite recovers.
    BULBS.forEach((z, i) => {
      const age = since - .7 - Math.abs(z - PANEL.z) * .2, warm = smoothstep(age, 0, .5)
      const unsure = i === 3 ? .35 + .65 * falter(time, 4) : age < 1.6 ? falter(time * 1.2, i * 1.7) : 1
      bulbs[i] = warm * unsure
    })
    const { bloom, seal } = u, wave = time * .95 % 1
    // A double beat, as soft as the light of a sleeping instrument.
    u.beat.value = still ? .5 : .16 + .84 * Math.min(1, Math.exp(-((wave - .16) ** 2) * 160) + .65 * Math.exp(-((wave - .42) ** 2) * 160))
    seedLight.lerpColors(DORMANT, FED, bloom.value).multiplyScalar((MathUtils.lerp(.35 + 1.1 * u.beat.value, 7.5, bloom.value)) * (1 - seal.value))
    holdLight.setScalar(0).lerp(WORKING, smoothstep(since, 3, 5)).lerp(SEALED, seal.value).lerp(AWAKE, bloom.value)
    // The hull tells the outcome from outside: dark windows, or a light left on.
    u.floodlight.value = powered ? choice === 'isolate' ? .3 : .85 : .55 * falter(time, 1)
    windows.copy(CABIN).multiplyScalar(powered ? .9 : .5 * falter(time * .8, 7)).lerp(GONE, seal.value).lerp(WATCHED, bloom.value)

    const suited = v?.eva ? v : undefined
    u.lamp.value = !!suited?.suit.lamp
    u.shadowed.value = false
    if (suited) {
      look.copy(head.setFromEuler(suited.angles))
      pilot.copy(suited.position).sub(breach)
      if (headset.on) {
        pilot.add(offset.copy(headset.face).applyQuaternion(head))
        look.multiply(headset.orientation)
      }
      lampEye.set(.13, .15, -.04).applyQuaternion(look).add(pilot)
      lampFrame.setFromMatrix4(basis.makeRotationFromQuaternion(look))
      // Too far out, no shadow is worth a pass.
      if (shadowSupport && u.lamp.value && pilot.z < 14 && pilot.z > -30 && Math.max(Math.abs(pilot.x), Math.abs(pilot.y)) < 16) {
        lens.position.copy(lampEye)
        lens.quaternion.copy(look)
        shadows()
        u.shadowed.value = true
      }
    } else pilot.set(0, 0, 99)
    blend(light.material, headset.on)
  }
  return { root, sun, tintSun, update }
}
