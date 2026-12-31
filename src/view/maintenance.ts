import { BoxGeometry, BufferAttribute, CatmullRomCurve3, Color, CylinderGeometry, Euler, Group, MathUtils, Matrix4, Mesh, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3, Vector4, type BufferGeometry, type WebGLRenderer } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Interior } from '../sim/interior.ts'
import type { Maintenance } from '../sim/maintenance.ts'
import { AU } from '../sim/world.ts'
import { Board } from '../ui/board.ts'
import type { Hand, Headset } from './headset.ts'
import { lightsAt, starColor } from './lighting.ts'
import { additive, blend, paint } from './paint.ts'

type Tool = NonNullable<Maintenance['tool']>
const { clamp, smoothstep } = MathUtils
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z)
const UP = vec(0, 1, 0), FORWARD = vec(0, 0, -1), AXIS = vec(0, 0, 1), ZERO = vec(0, 0, 0), SIDES = [-1, 1] as const
const turn = new Quaternion(), basis = new Matrix4()
// `calm` always holds in a headset. These sparks answer the pilot's own hand, so only the system setting stills them.
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)')

const ink = 0x0d1523, rubber = 0x1b222b, slate = 0x394857, steel = 0x8593a0, pearl = 0xc3cbd2
const shadow = 0x59301c, orange = 0xd4581a, gold = 0xe0a63c, copper = 0xb8683a, cyan = 0x48ceff, green = 0x4dffa0, red = 0xff4a2e

/** Below zero a surface has a pattern. Above zero it shines as brightly as `glow` says. */
const FINISH = {
  hazard: -1, rubber: -2, label: -3,
  work: 1, beacon: 2, cut: 3, weld: 4, fit: 5, test: 6, button: 7, cutter: 8, welder: 9, spare: 10,
  panel: 11, screen: 12, cell: 13, arc: 14, edge: 15, bead: 16,
} as const
type Finish = keyof typeof FINISH
/** Pieces that move or come and go. The vertex shader places them, so the whole workshop takes one draw. */
const PART = { fixed: 0, upper: 1, lower: 2, latch: 3, Cutter: 4, Welder: 5, Spare: 6, module: 7, bead: 8 } as const
type Part = keyof typeof PART

const TOOLS = ['Cutter', 'Welder', 'Spare'] as const
/** The working end of each tool, in metres from the middle of its handle. It points along -Z. */
const TIP: Record<Tool, Vector3> = { Cutter: vec(0, .085, -.335), Welder: vec(0, .045, -.32), Spare: vec(0, -.06, -.15) }

// Both cases are built facing +Z about these points and then turned to face away from the ship. The hatch rails pass behind.
const BACK = -3.93, HALF = { x: .335, y: .68 }
const PANEL = vec(1.65, .35, BACK), RACK = vec(-1.65, .35, BACK)
const ROW = .45, TRAVEL = .25, SEATED = .211

const LABELS = {
  title: [0, 0, 512, 72], serial: [0, 72, 512, 48], works: [0, 120, 512, 48], rack: [0, 168, 512, 48],
  Cutter: [0, 216, 512, 72], Welder: [0, 288, 512, 72], Spare: [0, 360, 512, 72], caution: [0, 432, 512, 56],
  screen: [512, 0, 512, 190], cut: [512, 190, 128, 44], weld: [640, 190, 128, 44], fit: [768, 190, 128, 44], test: [896, 190, 128, 44],
  latch: [512, 234, 256, 64], pc7: [768, 234, 256, 64], tw3: [512, 298, 256, 64], relay: [768, 298, 256, 64], press: [512, 362, 256, 48],
  a: [768, 362, 64, 64], b: [832, 362, 64, 64],
} as const
type Label = keyof typeof LABELS
const SHEET = { width: 1024, height: 512 }

function kit() {
  const pieces: BufferGeometry[] = [], frame = new Matrix4(), lamps: Vector3[] = [], p = new Vector3(), n = new Vector3()
  const state = { part: 'fixed' as Part, silhouette: false }

  function add(g: BufferGeometry, color: number, finish?: Finish) {
    if (state.silhouette && (finish === 'label' || finish === 'screen')) return
    g.applyMatrix4(frame)
    const position = g.getAttribute('position'), normal = g.getAttribute('normal'), { count } = position
    const c = new Color(state.silhouette ? shadow : color), kind = finish && !state.silhouette ? FINISH[finish] : 0
    const tint = new Float32Array(4 * count), extra = new Float32Array(2 * count)
    for (let i = 0; i < count; i++) {
      tint.set([c.r, c.g, c.b, kind], 4 * i)
      // Bake the work lights. They never move.
      p.fromBufferAttribute(position, i)
      let fill = 0
      for (const lamp of lamps) {
        n.subVectors(lamp, p)
        const d = n.length()
        fill += (.15 + .85 * Math.max(0, n.dot(FACING.fromBufferAttribute(normal, i)) / (d || 1))) / (1 + 22 * d * d)
      }
      extra.set([PART[state.part], fill], 2 * i)
    }
    g.setAttribute('tint', new BufferAttribute(tint, 4))
    g.setAttribute('extra', new BufferAttribute(extra, 2))
    if (!g.index) g.setIndex(Array.from({ length: count }, (_, i) => i))
    pieces.push(g)
  }
  const box = (color: number, x: number, y: number, z: number, w: number, h: number, d: number, finish?: Finish, pitch = 0) =>
    add(new BoxGeometry(w, h, d).rotateX(pitch).translate(x, y, z), color, finish)
  const soft = (color: number, x: number, y: number, z: number, w: number, h: number, d: number, r: number, finish?: Finish, pitch = 0) =>
    add(new RoundedBoxGeometry(w, h, d, 2, r).rotateX(pitch).translate(x, y, z), color, finish)
  function rod(color: number, a: Vector3, b: Vector3, r: number, end = r, sides = 12, finish?: Finish) {
    const along = b.clone().sub(a), length = along.length()
    add(new CylinderGeometry(end, r, length, sides).applyQuaternion(turn.setFromUnitVectors(UP, along.divideScalar(length)))
      .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color, finish)
  }
  const hose = (color: number, points: Vector3[], r: number) => add(new TubeGeometry(new CatmullRomCurve3(points), points.length * 5, r, 8), color)
  const ring = (color: number, x: number, y: number, z: number, r: number, tube: number, finish?: Finish) =>
    add(new TorusGeometry(r, tube, 6, 22).translate(x, y, z), color, finish)
  /** `yaw` turns a plate that faces +Z. */
  function label(name: Label, x: number, y: number, z: number, width: number, yaw = 0, finish: Finish = 'label') {
    const [u, v, w, h] = LABELS[name], g = new PlaneGeometry(width, width * h / w), uv = g.getAttribute('uv')
    // Stay clear of the neighbours, which smaller mipmaps would mix in.
    for (let i = 0; i < 4; i++) uv.setXY(i, (u + 3 + uv.getX(i) * (w - 6)) / SHEET.width, 1 - (v + 3 + (1 - uv.getY(i)) * (h - 6)) / SHEET.height)
    add(g.rotateY(yaw).translate(x, y, z), 0xffffff, finish)
  }
  return { pieces, frame, lamps, state, add, box, soft, rod, hose, ring, label }
}
const FACING = new Vector3()
type Kit = ReturnType<typeof kit>

function grip({ soft, box }: Kit) {
  soft(rubber, 0, -.012, .006, .043, .125, .052, .014, 'rubber', .2)
  box(slate, 0, -.078, .021, .047, .014, .058, undefined, .2)
  box(orange, 0, .026, -.034, .016, .036, .012, undefined, -.25)
}

const BUILD: Record<Tool, (k: Kit) => void> = {
  Cutter(k) {
    const { box, soft, rod, ring, add, label } = k
    grip(k)
    soft(orange, 0, .085, -.05, .076, .082, .2, .014)
    box(ink, 0, .085, -.128, .079, .084, .024, 'hazard')
    box(ink, 0, .085, .076, .066, .07, .056)
    for (let i = 0; i < 4; i++) box(cyan, 0, .063 + i * .015, .105, .044, .007, .004, 'cell')
    box(slate, 0, .134, -.045, .032, .018, .17)
    for (let i = 0; i < 6; i++) box(steel, 0, .146, -.115 + i * .028, .036, .007, .012)
    rod(steel, vec(0, .085, -.14), vec(0, .085, -.185), .036, .03, 18)
    rod(slate, vec(0, .085, -.18), vec(0, .085, -.29), .019, .019, 16)
    for (let i = 0; i < 5; i++) ring(steel, 0, .085, -.2 - i * .017, .025, .0045)
    rod(pearl, vec(0, .085, -.285), vec(0, .085, -.325), .02, .009, 16)
    add(new SphereGeometry(.007, 10, 6).translate(0, .085, -.327), 0x9fdcff, 'arc')
    for (const s of SIDES) {
      label('pc7', s * .0386, .087, -.035, .11, s * Math.PI / 2)
      rod(copper, vec(s * .03, .05, -.15), vec(s * .02, .07, -.28), .005, .005, 6)
    }
    // Trigger guard
    rod(slate, vec(0, -.012, -.062), vec(0, .05, -.068), .005, .005, 6)
    rod(slate, vec(0, -.012, -.062), vec(0, -.02, -.012), .005, .005, 6)
  },
  Welder(k) {
    const { box, soft, rod, add, hose, label } = k
    grip(k)
    soft(gold, 0, .082, -.03, .062, .066, .165, .018)
    box(ink, 0, .082, -.1, .065, .068, .016, 'hazard')
    // Gas bottle over the grip, with its valve at the back
    rod(0x2f7f68, vec(0, .146, -.085), vec(0, .146, .06), .029, .029, 18)
    add(new SphereGeometry(.029, 16, 8).scale(1, 1, .6).translate(0, .146, -.085), 0x2f7f68)
    rod(steel, vec(0, .146, .06), vec(0, .146, .087), .013, .011)
    box(red, 0, .146, .092, .038, .012, .008)
    for (const z of [-.05, .035]) box(steel, 0, .13, z, .065, .06, .011)
    // Wire spool on the pilot's side
    for (const s of SIDES) rod(steel, vec(s * .035, .082, .02), vec(s * .041, .082, .02), .03, .03, 20)
    rod(copper, vec(-.044, .082, .02), vec(.044, .082, .02), .017, .017, 14)
    rod(slate, vec(0, .082, -.11), vec(0, .082, -.135), .026, .021, 16)
    hose(copper, [vec(0, .082, -.13), vec(0, .087, -.18), vec(0, .08, -.23), vec(0, .062, -.275)], .0115)
    hose(ink, [vec(0, .11, -.09), vec(0, .118, -.15), vec(0, .1, -.215)], .006)
    rod(pearl, vec(0, .072, -.253), vec(0, .053, -.302), .019, .0145, 16)
    add(new SphereGeometry(.0065, 10, 6).translate(0, .046, -.318), 0xffd6a0, 'arc')
    // Spatter guard
    add(new CylinderGeometry(.052, .046, .006, 24).rotateX(Math.PI / 2).translate(0, .084, -.142), slate)
    for (const s of SIDES) label('tw3', s * .0316, .086, -.055, .072, s * Math.PI / 2)
    box(cyan, 0, .082, .0535, .036, .007, .004, 'cell')
  },
  Spare(k) {
    const { box, soft, rod, add, label } = k
    rod(rubber, vec(-.056, 0, 0), vec(.056, 0, 0), .0145, .0145, 14, 'rubber')
    for (const s of SIDES) {
      box(steel, s * .061, 0, -.026, .013, .03, .07)
      box(orange, s * .092, -.06, -.1, .019, .245, .094)
      for (const y of [-.155, .035]) rod(steel, vec(s * .092, y, -.056), vec(s * .092, y, -.05), .006, .006, 6)
    }
    soft(pearl, 0, -.06, -.1, .172, .23, .085, .008)
    for (let i = 0; i < 5; i++) box(slate, 0, -.06 + (i - 2) * .036, -.1, .176, .014, .076)
    box(ink, 0, .032, -.056, .13, .012, .004)
    for (let i = 0; i < 4; i++) box(cyan, -.045 + i * .03, .032, -.0535, .02, .006, .002, 'cell')
    // The test button, live once the relay is seated
    add(new CylinderGeometry(.03, .032, .008, 24).rotateX(Math.PI / 2).translate(0, -.1, -.0545), ink)
    add(new CylinderGeometry(.022, .024, .012, 24).rotateX(Math.PI / 2).translate(0, -.1, -.048), 0xffffff, 'button')
    label('press', 0, -.0585, -.0568, .12)
    label('relay', 0, -.15, -.0568, .12)
    box(ink, 0, -.06, -.145, .13, .17, .008)
    for (const s of SIDES) for (let i = 0; i < 4; i++) rod(gold, vec(s * .045, -.105 + i * .03, -.145), vec(s * .045, -.105 + i * .03, -.156), .0055, .0045, 8)
  },
}

/** The shell shared by both cases, its feet on the plating and its corner guards. */
function shell({ box, rod }: Kit) {
  box(ink, 0, 0, .01, 2 * HALF.x, 2 * HALF.y, .02)
  for (const s of SIDES) {
    box(orange, s * (HALF.x - .015), 0, .08, .03, 2 * HALF.y, .14)
    box(orange, 0, s * (HALF.y - .012), .08, 2 * HALF.x - .06, .024, .14)
    for (const t of SIDES) {
      rod(steel, vec(s * .2, t * .42, -.15), vec(s * .2, t * .42, 0), .018)
      box(slate, s * .2, t * .42, -.012, .09, .09, .02)
      box(slate, s * (HALF.x - .026), t * (HALF.y - .026), .1, .056, .056, .125)
      rod(steel, vec(s * (HALF.x - .026), t * (HALF.y - .026), .16), vec(s * (HALF.x - .026), t * (HALF.y - .026), .17), .01, .01, 6)
    }
  }
}

/** Corner brackets that light up around whatever the pilot needs next. */
function brackets({ box }: Kit, finish: Finish, y: number, w: number, h: number, z: number, color: number) {
  for (const s of SIDES) for (const t of SIDES) {
    box(color, s * (w - .025), y + t * h, z, .056, .007, .006, finish)
    box(color, s * w, y + t * (h - .025), z, .007, .056, .006, finish)
  }
}

const CRACK = [.0, .018, -.012, .015, -.008, .02, -.014, .01, -.006].map((x, i) => vec(x, .2 - i * .05, .0565))

function* servicePanel(k: Kit) {
  const { box, soft, rod, hose, ring, add, label, state } = k
  shell(k)
  // Header and footer. The door slides behind them.
  for (const s of SIDES) {
    box(orange, 0, s * .495, .1625, 2 * HALF.x - .06, .33, .015)
    box(slate, s * .287, 0, .1625, .034, .66, .015)
    box(ink, 0, s * .336, .167, .54, .014, .012, 'hazard')
  }
  box(ink, 0, .64, .173, .5, .03, .01)
  box(0xffffff, 0, .64, .179, .47, .014, .006, 'beacon')
  label('title', 0, .578, .1715, .5)
  for (const [i, step] of (['cut', 'weld', 'fit', 'test'] as const).entries()) {
    const x = (i - 1.5) * .128
    box(ink, x, .513, .172, .104, .03, .01)
    box(green, x, .513, .178, .09, .016, .006, step)
    label(step, x, .472, .1715, .105)
  }
  label('serial', 0, .405, .1715, .5)
  soft(ink, 0, -.465, .174, .56, .224, .012, .005)
  label('screen', 0, -.465, .1812, .53, 0, 'screen')
  label('works', 0, -.61, .1715, .48)

  yield
  // Inside: a dark lining, the fitting with its cracked face, the socket and its feeds.
  box(slate, 0, 0, .025, .54, .66, .01, 'rubber')
  box(0xffffff, 0, .262, .1, .4, .012, .018, 'work')
  box(steel, 0, 0, .045, .27, .44, .02)
  for (const s of SIDES) {
    box(copper, s * .118, 0, .075, .012, .25, .04)
    for (const y of [-.195, .195]) rod(slate, vec(s * .115, y, .054), vec(s * .115, y, .064), .012, .012, 6)
    for (let i = 0; i < 4; i++) rod(ink, vec(s * .045, -.045 + i * .03, .05), vec(s * .045, -.045 + i * .03, .061), .009, .009, 10)
    hose(s < 0 ? red : 0x2c86a8, [vec(s * .25, .24, .05), vec(s * .2, .15, .085), vec(s * .235, .03, .07), vec(s * .185, -.07, .08), vec(s * .15, -.09, .06)], .011)
    hose(ink, [vec(s * .235, -.25, .05), vec(s * .2, -.18, .085), vec(s * .225, -.08, .06), vec(s * .255, .04, .05)], .009)
    box(ink, s * .16, -.095, .06, .04, .05, .03)
    ring(gold, s * .16, -.095, .076, .011, .004)
    label(s < 0 ? 'a' : 'b', s * .195, .205, .096, .05)
  }
  CRACK.forEach((at, i) => { if (i) rod(ink, CRACK[i - 1]!, at, .0042, .0042, 5) })
  yield
  state.part = 'bead'
  CRACK.forEach((at, i) => {
    if (i) for (const t of [0, .33, .67]) {
      const { x, y } = CRACK[i - 1]!.clone().lerp(at, t)
      add(new SphereGeometry(1, 10, 6).scale(.0125, .0125, .007).translate(x, y, .057), 0xff7a22, 'bead')
    }
  })
  state.part = 'module'
  k.frame.multiply(basis.makeTranslation(0, .06, SEATED))
  BUILD.Spare(k)
  k.frame.multiply(basis.makeTranslation(0, -.06, -SEATED))

  // Two leaves held shut by a warped latch. Cutting it frees both halves.
  for (const s of SIDES) {
    state.part = s > 0 ? 'upper' : 'lower'
    box(pearl, 0, s * .16, .14, .536, .318, .018)
    box(steel, 0, s * .006, .1505, .536, .011, .005)
    for (const x of SIDES) box(slate, x * .19, s * .038, .162, .05, .02, .026)
    soft(steel, 0, s * .036, .166, .15, .066, .034, .006)
    box(ink, 0, s * .056, .1835, .13, .016, .002, 'hazard')
    box(0xff7a22, 0, s * .0035, .168, .075, .006, .03, 'edge')
  }
  state.part = 'upper'
  label('latch', 0, .125, .1505, .24)
  state.part = 'lower'
  label('caution', 0, -.155, .1505, .46)
  state.part = 'latch'
  soft(copper, 0, 0, .178, .058, .09, .018, .004)
  for (const y of SIDES) rod(steel, vec(0, y * .031, .185), vec(0, y * .031, .191), .009, .009, 6)
  state.part = 'fixed'
  brackets(k, 'panel', 0, .262, .3, .173, cyan)
}

function* toolRack(k: Kit) {
  const { box, rod, label, state, frame } = k
  shell(k)
  label('rack', 0, HALF.y - .024, .1515, .42)
  for (const [i, tool] of TOOLS.entries()) {
    yield
    const y = (1 - i) * ROW - .012, spare = tool === 'Spare'
    box(slate, 0, y, .035, .6, .41, .03, 'rubber')
    if (i) box(orange, 0, y + .218, .08, .61, .012, .12)
    box(0xffffff, 0, y + .2, .118, .5, .009, .014, 'work')
    label(tool, 0, y - .165, .053, .46)
    brackets(k, tool.toLowerCase() as Lowercase<Tool>, y + .025, .28, .155, .056, cyan)
    // Tools lie in profile with their muzzles to the pilot's left. The relay shows its face.
    const place = spare ? basis.makeTranslation(0, y + .083, .2).clone()
      : basis.makeRotationY(Math.PI / 2).setPosition(.115, y - .008, .13).clone()
    const home = frame.clone()
    // An outline on the lining shows at a glance which tool is out.
    state.silhouette = true
    frame.multiply(basis.makeScale(1.06, 1.06, .004).setPosition(0, -.06 * y, .0515)).multiply(place)
    BUILD[tool](k)
    state.silhouette = false
    state.part = tool
    frame.copy(home).multiply(place)
    BUILD[tool](k)
    state.part = 'fixed'
    frame.copy(home)
    for (const x of spare ? [-.07, .07] : [-.1, .08]) {
      rod(steel, vec(x, y + (spare ? .02 : .072), .05), vec(x, y + (spare ? .02 : .072), .095), .012)
      if (!spare) box(rubber, x, y + .035, .1, .03, .014, .1, 'rubber')
    }
  }
}

/** Everything fixed to the ship, in airlock coordinates. */
function* fixtures() {
  const k = kit(), { frame, lamps } = k
  for (const [at, lights] of [
    [PANEL, [vec(-.12, .25, .11), vec(.12, .25, .11)]],
    [RACK, [0, 1, 2].flatMap(i => SIDES.map(s => vec(s * .15, (1 - i) * ROW + .18, .125)))],
  ] as const) {
    frame.makeRotationY(Math.PI).setPosition(at)
    lamps.splice(0, lamps.length, ...lights.map(p => p.applyMatrix4(frame)))
    if (at === PANEL) yield* servicePanel(k)
    else yield* toolRack(k)
  }
  yield
  const g = mergeGeometries(k.pieces)
  g.computeBoundingSphere()
  return g
}

/** One mesh for whichever tool is in hand. */
function* handheld() {
  const k = kit(), ranges = {} as Record<Tool, readonly [number, number]>
  let start = 0
  for (const tool of TOOLS) {
    yield
    const first = k.pieces.length
    BUILD[tool](k)
    const count = k.pieces.slice(first).reduce((n, g) => n + g.index!.count, 0)
    ranges[tool] = [start, count]
    start += count
  }
  return { geometry: mergeGeometries(k.pieces), ranges }
}

const FONT = "'Ysabeau Office Variable', sans-serif"
/** All that is written on the cases and the tools. Only a change in the repair draws it again. */
function print(sheet: Board, fault: NonNullable<Maintenance['fault']>, status: string, readout: string, tint: string) {
  const shields = fault === 'shields'
  sheet.write([fault, status, readout, tint].join('|'), c => {
    function plate(name: Label, text: string, color: string, ground: string, size: number, note = '') {
      const [x, y, w, h] = LABELS[name]
      c.fillStyle = ground
      c.fillRect(x, y, w, h)
      c.fillStyle = color
      c.textBaseline = 'middle'
      c.textAlign = note ? 'left' : 'center'
      c.font = `750 ${size}px ${FONT}`
      c.fillText(text, note ? x + 18 : x + w / 2, y + h * .54, note ? w * .42 : w - 14)
      if (!note) return
      c.font = `600 ${size * .62}px ${FONT}`
      c.textAlign = 'right'
      c.fillText(note, x + w - 18, y + h * .56, w * .5)
    }
    const dark = '#14100c', paper = '#e8e4d8', body = '#d4581a', amber = '#f0b03c'
    plate('title', shields ? 'SHIELD RELAY' : 'COOLING LOOP', dark, paper, 58, shields ? 'SR-21 · 28 V' : 'CL-14 · 28 V')
    plate('serial', 'ISOLATE BEFORE SERVICE  ·  6 N·m', '#fff0dd', body, 32)
    plate('works', 'ASTERIA WORKS  ·  SERVICE PANEL 02', '#fff0dd', body, 30)
    plate('rack', 'EVA TOOLS  ·  RETURN AFTER USE', '#fff0dd', body, 34)
    plate('Cutter', '1  CUTTER', dark, amber, 50, 'Plasma · Latches')
    plate('Welder', '2  WELDER', dark, amber, 50, 'Arc · Cracked fittings')
    plate('Spare', '3  SPARE', dark, amber, 50, shields ? 'Shield relay SR-21' : 'Coolant valve CL-14')
    plate('caution', '▲  CAUTION  ·  STORED ENERGY', dark, amber, 36)
    for (const step of ['cut', 'weld', 'fit', 'test'] as const) plate(step, step.toUpperCase(), '#fff0dd', body, 38)
    plate('latch', '▼ CUT HERE', dark, amber, 44)
    plate('pc7', 'PC-7', '#fff0dd', body, 54)
    plate('tw3', 'TW-3', dark, '#e0a63c', 54)
    plate('relay', shields ? 'SR-21' : 'CL-14', dark, '#c3cbd2', 50)
    plate('press', 'PRESS TO TEST', '#dff6ff', '#0d1523', 32)
    plate('a', 'A', '#ffd7a0', '#0d1523', 50)
    plate('b', 'B', '#bff1ff', '#0d1523', 50)
    const [x, y, w, h] = LABELS.screen
    c.fillStyle = '#04121d'
    c.fillRect(x, y, w, h)
    c.fillStyle = tint
    c.fillRect(x + 12, y + 14, 8, h - 28)
    c.textAlign = 'left'
    sheet.line(status, x + 38, y + 40, 46, tint, w - 56)
    sheet.paragraph(readout, x + 38, y + 72, 42, '#eefaff', w - 56)
  })
}

function surface(ink: Board) {
  const pose = Array.from({ length: Object.keys(PART).length }, () => new Vector4(0, 0, 0, 1)), glow = Array.from({ length: 17 }, () => 0)
  return paint({
    uniforms: {
      pose: { value: pose }, glow: { value: glow }, mood: { value: new Color() }, ink: { value: ink.mesh.material.map },
      sun: { value: new Vector3() }, tintSun: { value: new Color() }, up: { value: new Vector3(0, 1, 0) }, lamp: { value: 0 },
    },
    vertexShader: `
      attribute vec4 tint;
      attribute vec2 extra;
      uniform vec4 pose[${pose.length}];
      uniform float glow[${glow.length}];
      uniform vec3 mood;
      varying vec4 coat;
      varying vec3 at, n, eye, shine;
      varying vec2 trim;
      varying float fill;
      void main() {
        vec4 place = pose[int(extra.x+.5)];
        at = position;
        coat = tint;
        trim = uv;
        n = normalMatrix * normal;
        fill = extra.y * glow[1];
        int kind = int(max(0.,tint.w)+.5);
        shine = (kind == 2 || kind == 7 ? mood : tint.rgb) * (kind > 0 ? glow[kind] : 0.);
        vec4 v = modelViewMatrix * vec4(position+place.xyz,1.);
        eye = v.xyz / length(modelViewMatrix[0].xyz);
        gl_Position = place.w > 0. ? projectionMatrix * v : vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `
      uniform sampler2D ink;
      uniform vec3 sun, tintSun, up;
      uniform float lamp;
      varying vec4 coat;
      varying vec3 at, n, eye, shine;
      varying vec2 trim;
      varying float fill;
      void main() {
        vec3 N = normalize(n), V = normalize(-eye), L = mat3(viewMatrix)*sun;
        vec3 print = texture2D(ink,trim).rgb;
        float key = max(0.,dot(N,L)), facing = max(0.,dot(N,V)), d2 = dot(eye,eye);
        vec3 light = tintSun*vec3(1.,.93,.82)*key + vec3(.46,.69,1.)*(.08+.15*(.5+.5*dot(N,mat3(viewMatrix)*up)));
        light += vec3(1.,.87,.68)*fill;
        // The helmet lamp follows the eye. Ease it off up close, where it would wash the lettering out.
        float cone = .03 + smoothstep(.84,.98,V.z);
        vec3 beam = lamp*vec3(2.1,2.45,2.9) * cone * d2/((d2+.45)*(1.+.02*d2));
        light += beam*facing;
        vec3 gloss = tintSun*1.2*pow(max(0.,dot(reflect(-L,N),V)),36.)*step(.001,key) + beam*.3*pow(facing,60.);

        vec3 base = coat.rgb;
        float polish = .1 + .5*max(base.r,max(base.g,base.b));
        bool written = coat.w < -2.5 || abs(coat.w-12.) < .5;
        if (written) { base = print; polish = .1; }
        else if (coat.w < -1.5) {
          vec2 weave = abs(fract((at.xy+at.zz*vec2(.7,1.))*90.)-.5);
          float near = 1.-smoothstep(1.5,4.,sqrt(d2));
          base *= 1. - .35*near*smoothstep(.3,.45,max(weave.x,weave.y));
          polish = .05;
        } else if (coat.w < -.5) {
          float band = (at.x+at.y+at.z)*22., aa = max(fwidth(band),.001);
          float stripe = smoothstep(.25-aa,.25+aa,abs(fract(band)-.5));
          base = mix(vec3(.012,.014,.018),vec3(.82,.42,.035),mix(stripe,.5,smoothstep(.3,.9,aa)));
        } else if (coat.w > 14.5) base = vec3(.32,.35,.4); // the weld and the cut cool to bare metal
        else if (coat.w > .5) base *= .22;
        vec3 color = base*light + polish*gloss;
        if (!written) {
          vec2 rim = min(trim,1.-trim) / max(fwidth(trim),vec2(.0001));
          color += (1.-smoothstep(.15,1.7,min(rim.x,rim.y)))*(.012+.05*base)*(light+.1);
        }
        color += coat.w > 11.5 && coat.w < 12.5 ? print*shine : shine;
        gl_FragColor = vec4(color,1.);
      }`,
  })
}

const SPARKS = 44
/** The aiming ring, the arc, its glare and the sparks. Every quad takes its shape in the vertex shader. */
function fire() {
  const count = SPARKS + 3, corner = new Float32Array(12 * count), seed = new Float32Array(16 * count), index: number[] = []
  const random = MathUtils.seededRandom
  random(13)
  for (let i = 0; i < count; i++) {
    const dice = [Math.min(i, 3), random(), random(), random()]
    for (let j = 0; j < 4; j++) {
      corner.set([j % 2 ? 1 : -1, j > 1 ? 1 : -1, 0], 12 * i + 3 * j)
      seed.set(dice, 16 * i + 4 * j)
    }
    index.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i + 2, 4 * i + 1, 4 * i + 3)
  }
  const g = new PlaneGeometry()
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')
  g.setAttribute('position', new BufferAttribute(corner, 3))
  g.setAttribute('seed', new BufferAttribute(seed, 4))
  g.setIndex(index)
  const mesh = new Mesh(g, paint({
    ...additive,
    uniforms: {
      mark: { value: new Vector3() }, muzzle: { value: new Vector3() }, strike: { value: new Vector3() }, hot: { value: new Color() },
      focus: { value: 0 }, power: { value: 0 }, age: { value: 0 }, still: { value: false },
    },
    vertexShader: `
      attribute vec4 seed;
      uniform vec3 mark, muzzle, strike;
      uniform float focus, power, age;
      uniform bool still;
      varying vec2 p;
      varying float kind, level;
      void main() {
        float metre = length(modelViewMatrix[0].xyz);
        p = position.xy;
        kind = seed.x;
        vec3 v;
        if (kind < 1.5) {
          bool ring = kind < .5;
          level = ring ? focus : power;
          vec3 c = (modelViewMatrix*vec4(ring ? mark : strike,1.)).xyz;
          // Lift it off the metal, towards the eye.
          v = c - normalize(c)*.035*metre + vec3(p*(ring ? .05 : .19)*metre,0.);
        } else {
          vec3 a = muzzle, b = strike;
          float wide = .007;
          level = power;
          if (kind > 2.5) {
            float spin = seed.y*6.28319, lean = .12+1.15*sqrt(seed.z), speed = .5+1.9*seed.w, life = .13+.22*seed.w;
            float t = still ? .05+.09*seed.w : age - .3*fract(seed.y*7.31);
            vec3 way = vec3(cos(spin)*sin(lean),sin(spin)*sin(lean),-cos(lean)) * speed/5.;
            a = strike + way*(1.-exp(-5.*max(0.,t-.022)));
            b = strike + way*(1.-exp(-5.*max(0.,t)));
            level = still ? .8*power : t > 0. && t < life ? 1.-t/life : 0.;
            wide = .0022;
          }
          vec3 A = (modelViewMatrix*vec4(a,1.)).xyz, B = (modelViewMatrix*vec4(b,1.)).xyz;
          vec3 side = cross(B-A,A);
          v = mix(A,B,.5+.5*p.y) + side/max(length(side),1e-9)*p.x*wide*metre;
        }
        gl_Position = level > .004 ? projectionMatrix*vec4(v,1.) : vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `
      uniform vec3 hot;
      varying vec2 p;
      varying float kind, level;
      void main() {
        float r = length(p);
        vec3 c;
        if (kind < .5) {
          float w = fwidth(r)+.02, gap = smoothstep(.2,.3,min(abs(p.x),abs(p.y)));
          c = vec3(.25,.85,1.)*(gap*(1.-smoothstep(w,2.*w,abs(r-.8))) + 1.-smoothstep(.07,.07+w,r));
        } else if (kind < 1.5) {
          float fall = max(0.,1.-r);
          c = hot*(.55*fall*fall + 5.*pow(fall,9.)) + vec3(2.5)*pow(fall,24.);
        } else {
          float core = 1.-p.x*p.x;
          c = kind < 2.5 ? hot*2.4*core*core : mix(vec3(1.,.3,.05),vec3(1.,.88,.6),level)*3.2*core;
        }
        gl_FragColor = vec4(c*level,1.);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 8
  return mesh
}

const CUT_ARC = new Color(.42, .74, 1), WELD_ARC = new Color(1, .78, .55)
const FAULT = new Color(1, .42, .08), DEAD = new Color(1, .1, .05), GOOD = new Color(.2, 1, .5), READY = new Color(.3, .85, 1)
/** Where the right glove rests on screen. The palm sits this far from the wrist. */
const REST = new Euler(-.08, .24, -1.35, 'YXZ'), PALM = vec(0, -.045, -.085), WRIST = vec(0, .012, .065)

/** The service panel, the tool rack beside the hatch and the tool in the pilot's hand. */
export function* workshop(renderer: WebGLRenderer) {
  const root = new Group(), sheet = new Board(renderer, SHEET.width, SHEET.height, 1)
  sheet.mesh.material.map!.colorSpace = SRGBColorSpace
  const material = surface(sheet)
  yield
  const cases = new Mesh(yield* fixtures(), material)
  const { geometry, ranges } = yield* handheld(), held = new Mesh(geometry, material), effects = fire()
  held.frustumCulled = false
  root.add(cases, held, effects)
  root.visible = false

  const { pose, glow, mood, sun, tintSun, up, lamp } = material.uniforms, u = effects.material.uniforms
  const poses: Vector4[] = pose!.value, glows: number[] = glow!.value
  const view = new Quaternion(), glove = new Quaternion(), at = new Vector3(), heading = new Vector3(), lift = new Vector3(), aimed = new Vector3()
  const show = (part: Part, on: boolean) => { poses[PART[part]]!.w = on ? 1 : 0 }
  const light = (finish: Finish, level: number) => { glows[FINISH[finish]] = level }

  let last = -1, lit = -1, fault: Maintenance['fault'] = null, ready = false, done = false
  let door = 0, seat = 0, cutHeat = 0, weldHeat = 0, wasCut = false, wasWelded = false
  let inHand: Tool | null = null, raised = 0, pulsed = 0, arc: 'Cutter' | 'Welder' | null = null

  /** Leaves the middle of the handle in `at`, its direction in `heading` and its top in `lift`, all in the suit's frame. */
  function track(hand: Hand) {
    const side = hand.source.handedness === 'left' ? 1 : -1
    if (hand.grip) glove.copy(hand.grip)
    else glove.setFromUnitVectors(FORWARD, hand.ahead)
    if (hand.wrist) at.copy(hand.wrist)
    else {
      glove.multiply(turn.setFromAxisAngle(AXIS, side * Math.PI / 2))
      at.copy(WRIST).applyQuaternion(glove).add(hand.touch)
    }
    at.add(aimed.copy(PALM).applyQuaternion(glove))
    heading.copy(hand.ahead)
    lift.set(side, 0, 0).applyQuaternion(glove)
  }

  function rest(v: Interior, tool: Tool, dt: number, first: boolean) {
    const { domElement } = renderer, span = Math.min(1, domElement.width / domElement.height * .71)
    at.copy(PALM).applyEuler(REST)
    at.x += .32 * span
    at.y -= .317 + .22 * (1 - smoothstep(raised, 0, 1))
    at.z -= .444
    const { aim } = v.tools
    if (aim) aimed.copy(aim).sub(v.position).applyQuaternion(glove.copy(view).invert())
    else aimed.set(0, -.02, -1.7)
    aimed.sub(at)
    aimed.y -= TIP[tool].y
    aimed.normalize()
    if (first || !raised) heading.copy(aimed)
    else heading.lerp(aimed, 1 - Math.exp(-11 * dt)).normalize()
    lift.set(-.16, 1, 0)
  }

  function hold(v: Interior, headset: Headset, tool: Tool | null, dt: number, first: boolean) {
    if (tool !== inHand) raised = 0
    inHand = tool
    held.visible = !!tool
    if (!tool) return
    if (headset.on) {
      const hand = headset.hands.find(h => h.source.handedness === v.tools.hand)
      held.visible = !!hand
      if (!hand) return
      track(hand)
    } else rest(v, tool, dt, first)
    raised = lessMotion.matches ? 1 : Math.min(1, raised + dt / .28)
    held.geometry.setDrawRange(...ranges[tool])
    held.quaternion.setFromRotationMatrix(basis.lookAt(ZERO, heading, lift)).premultiply(view)
    held.position.copy(at).applyQuaternion(view).add(v.position)
  }

  function update(v: Interior, headset: Headset, time: number) {
    const { ship, tools } = v, m = ship.systems.maintenance
    // A gap means that the pilot has been inside. Show things as they are now instead of replaying what changed.
    const first = last < 0 || time < last || time - last > .5, dt = first ? 0 : Math.min(.1, time - last)
    last = time
    if (first) done = false
    if (m.fault) {
      fault = m.fault
      ready = m.fitted
      done = false
    } else {
      // Passing the test clears the fault. Leave the repaired panel lit until the pilot goes back in.
      if (ready && tools.pulse > 0) done = true
      ready = false
      if (!done) fault = null
    }
    root.visible = !!fault
    if (!fault) return

    const cut = done || m.cut, welded = done || m.welded, fitted = done || m.fitted, powered = done || m.circuit.powered
    const step = done ? 4 : fitted ? 3 : welded ? 2 : cut ? 1 : 0, still = lessMotion.matches
    const tool = tools.held ? m.tool : null, wave = still ? .6 : .5 + .5 * Math.sin(time * 4)
    view.setFromEuler(v.angles)
    hold(v, headset, tool, dt, first)

    // Only work on the panel strikes an arc. Picking up a tool pulses too.
    if (tools.pulse > pulsed && tools.aim) arc = tools.aim.x > 0 && (tool === 'Cutter' || tool === 'Welder') ? tool : null
    pulsed = tools.pulse
    if (!pulsed) arc = null
    const power = arc ? smoothstep(pulsed, .3, .6) * (still ? .8 : .85 + .15 * Math.sin(time * 41)) : 0

    if (first) cutHeat = weldHeat = 0
    else {
      const cool = Math.exp(-dt / 1.6)
      cutHeat = cut && !wasCut ? 1 : cutHeat * cool
      weldHeat = welded && !wasWelded ? 1 : weldHeat * cool
    }
    wasCut = cut
    wasWelded = welded
    const ease = (from: number, to: number, seconds: number) => first || still ? to : from + clamp(to - from, -dt / seconds, dt / seconds)
    // The latch lets go once the arc has died down.
    door = ease(door, cut && !(arc === 'Cutter' && pulsed > .4) ? 1 : 0, .8)
    seat = ease(seat, fitted ? 1 : 0, .4)
    const slide = TRAVEL * MathUtils.smootherstep(door, 0, 1)
    poses[PART.upper]!.y = slide
    poses[PART.lower]!.y = -slide
    poses[PART.module]!.z = -.2 * (1 - smoothstep(seat, 0, 1))
    show('latch', !cut)
    show('bead', welded)
    show('module', fitted)
    for (const t of TOOLS) show(t, tool !== t && !(t === 'Spare' && fitted))

    mood!.value.copy(done ? GOOD : !powered ? DEAD : step === 3 ? READY : FAULT)
    light('work', powered ? 1.5 : .04)
    light('beacon', done ? 2.4 : powered ? .9 + 1.1 * wave : .35)
    for (const [i, key] of (['cut', 'weld', 'fit', 'test'] as const).entries())
      light(key, !powered ? .02 : i < step ? 1.7 : i === step ? .15 + .5 * wave : .04)
    light('button', done ? 2 : step === 3 && powered ? .5 + 1.3 * wave : .03)
    const needed = (TOOLS as readonly Tool[])[step], aim = tools.aim, onPanel = !!aim && aim.x > 0
    for (const t of TOOLS) {
      // Point out the next tool, or the empty cradle for one that is no longer needed.
      const wanted = powered && (tool ? tool === t && t !== needed : t === needed)
      light(t.toLowerCase() as Lowercase<Tool>, wanted ? .6 + 1.2 * wave : .05)
    }
    light('panel', done ? .05 : onPanel ? 2.2 : powered && (step === 3 || tool && tool === needed) ? .6 + 1.2 * wave : .05)
    light('screen', powered ? 1 : .5)
    light('cell', .9)
    light('arc', .35 + 9 * power)
    light('edge', 4.5 * cutHeat)
    light('bead', 4 * weldHeat)

    const readout = done ? 'Test passed · Panel online' : !powered ? 'No power. Reconnect the circuit in Engineering.'
      : ['Door jammed. Cut the latch.', 'Fitting cracked. Weld it.', 'Socket empty. Fit the spare.', 'Spare seated. Press to test.'][step]!
    const status = !done ? m.status : fault === 'shields' ? 'Shields restored' : 'Cooling restored'
    print(sheet, fault, status, readout, done ? '#8df3c1' : powered ? '#ffb970' : '#ff8d78')

    u.focus!.value = aim && !pulsed ? 1 : 0
    if (aim) u.mark!.value.copy(aim)
    u.power!.value = power
    u.age!.value = .7 * (1 - pulsed)
    u.still!.value = still
    if (arc) {
      u.hot!.value.copy(arc === 'Cutter' ? CUT_ARC : WELD_ARC)
      u.strike!.value.set(PANEL.x, PANEL.y, BACK - (arc === 'Cutter' ? .188 : .06))
      if (held.visible && tool === arc) u.muzzle!.value.copy(TIP[arc]).applyQuaternion(held.quaternion).add(held.position)
      else u.muzzle!.value.copy(u.strike!.value)
    }
    effects.visible = u.focus!.value > 0 || !!arc
    blend(effects.material, headset.on)

    lamp!.value = v.suit.lamp ? 1 : 0
    up!.value.set(0, 1, 0).transformDirection(root.matrixWorld)
    if (!first && time - lit < .1) return
    lit = time
    const star = lightsAt(ship.world, ship.position)[0], direction: Vector3 = sun!.value
    if (!star) return void tintSun!.value.setScalar(0)
    direction.subVectors(star.source.position, ship.position)
    starColor(star.kelvin, tintSun!.value).multiplyScalar(ship.world.sandbox ? star.intensity : star.intensity * Math.min(4, (AU / Math.max(1, direction.length())) ** .44))
    direction.normalize()
  }
  return { root, update }
}
