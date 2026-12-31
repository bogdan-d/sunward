import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, Group, MathUtils, Matrix4, Mesh, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3, type IUniform, type WebGLRenderer } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Interior } from '../sim/interior.ts'
import { Board } from '../ui/board.ts'
import { BATTERIES, dockDamage, FIRE, foam, type Crisis } from './faraday.ts'
import { additive, blend, exposure, paint } from './paint.ts'

const { clamp, damp, smoothstep, smootherstep } = MathUtils
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z)
const UP = vec(0, 1, 0), AFT = vec(0, 0, 1), FORE = vec(0, 0, -1), SIDES = [-1, 1] as const
const turn = new Quaternion(), basis = new Matrix4()
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)')

const ink = 0x0d1523, navy = 0x17263c, pad = 0x283646, slate = 0x3b4a5c, steel = 0x7b8d9e, pearl = 0xc3cbd2
const bronze = 0xae6332, gold = 0xdd9c5d, orange = 0xc9531c, enamel = 0xe0d8c7, teal = 0x1b6a70, cyan = 0x48ceff, amber = 0xff9942, green = 0x4fe3a1, white = 0xdcefff, warm = 0xffd9a6

const FLOOR = -1.28, HATCH = -7.5, GATE = -20.5, RIM = -24.5, HALF = 5.8, ROOF = 2.6
/** Each door leaf slides its own width into the bulkhead. */
const TRAVEL = 1.03
/** Ceiling frames of the spaceport, from the ship to the lift. */
const FRAMES = [-8, -10.65, -13.3, -15.1, -17.6, -20.05]
/** Kept clear for the crew, across both sides. */
const POST = { x: 4.08, z: -14.2, from: -13.35, to: -15.05 }
const WELD = vec(4.62, .1, -11.28), ARM = vec(5.2, 0, -10.3), CRANE = vec(-4.78, 2.2, -10.7)

/** Below zero a surface has a pattern. Above zero it shines by itself. */
const FINISH = {
  hazard: -1, quilt: -2, deck: -3, ribbed: -4, glass: -5, plate: -6,
  lamp: 1, glow: 2, hatch: 3, gate: 4, rim: 5, runway: 6, screen: 7, arc: 8, beacon: 9, level: 10, progress: 11, shaft: 12, battery: 13,
} as const
type Finish = keyof typeof FINISH
/** Moving parts share the draw of the room they are in. The vertex shader places them. */
const JOINT = { fixed: 0, hatch: 1, gate: 2, rim: 3, crane: 4, arm: 5, adrift: 6 } as const

function kit() {
  const pieces: BufferGeometry[] = [], frame = new Matrix4(), rig = { joint: 'fixed' as keyof typeof JOINT, pivot: vec(0, 0, 0) }

  function add(g: BufferGeometry, color: number, finish?: Finish) {
    g.applyMatrix4(frame)
    const { count } = g.getAttribute('position'), c = new Color(color), { x, y, z } = rig.pivot
    const tint = new Float32Array(count * 4), move = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      tint.set([c.r, c.g, c.b, finish ? FINISH[finish] : 0], i * 4)
      move.set([x, y, z, JOINT[rig.joint]], i * 4)
    }
    g.setAttribute('tint', new BufferAttribute(tint, 4))
    g.setAttribute('rig', new BufferAttribute(move, 4))
    pieces.push(g)
  }
  const box = (color: number, x: number, y: number, z: number, w: number, h: number, d: number, finish?: Finish, roll = 0, pitch = 0, yaw = 0) =>
    add(new BoxGeometry(w, h, d).rotateZ(roll).rotateX(pitch).rotateY(yaw).translate(x, y, z), color, finish)
  function rod(color: number, a: Vector3, b: Vector3, r: number, sides = 10, finish?: Finish, end = r) {
    const along = b.clone().sub(a), length = along.length()
    add(new CylinderGeometry(end, r, length, sides).applyQuaternion(turn.setFromUnitVectors(UP, along.divideScalar(length)))
      .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color, finish)
  }
  const ring = (color: number, at: Vector3, axis: Vector3, r: number, tube: number, finish?: Finish, sides = 28) =>
    add(new TorusGeometry(r, tube, 6, sides).applyQuaternion(turn.setFromUnitVectors(AFT, axis)).translate(at.x, at.y, at.z), color, finish)
  const ball = (color: number, x: number, y: number, z: number, w: number, h: number, d: number, finish?: Finish) =>
    add(new SphereGeometry(1, 24, 14).scale(w, h, d).translate(x, y, z), color, finish)
  const hose = (color: number, points: Vector3[], r: number, finish?: Finish) =>
    add(new TubeGeometry(new CatmullRomCurve3(points, false, 'centripetal'), points.length * 6, r, 7), color, finish)
  /** A plate around a rectangular opening: half widths `x` and `X`, heights `low` to `high` and `bottom` to `top`. */
  function surround(color: number, z: number, d: number, [x, low, high]: readonly [number, number, number],
    [X, bottom, top]: readonly [number, number, number], finish?: Finish) {
    for (const s of SIDES) box(color, s * (x + X) / 2, (bottom + top) / 2, z, X - x, top - bottom, d, finish)
    if (top > high) box(color, 0, (high + top) / 2, z, 2 * x, top - high, d, finish)
    if (low > bottom) box(color, 0, (low + bottom) / 2, z, 2 * x, low - bottom, d, finish)
  }
  /** Walls and a ceiling with its corners cut off, `t` thick around a clear space. */
  function arch(color: number, z: number, d: number, x: number, high: number, cut: number, t: number, finish?: Finish) {
    const out = t / Math.SQRT2 / 2
    for (const s of SIDES) {
      box(color, s * (x + t / 2), (FLOOR + high - cut) / 2, z, t, high - cut - FLOOR, d, finish)
      box(color, s * (x - cut / 2 + out), high - cut / 2 + out, z, cut * Math.SQRT2 + t * .83, t, d, finish, -s * Math.PI / 4)
    }
    box(color, 0, high + t / 2, z, 2 * (x - cut) + t * .83, t, d, finish)
  }
  /** Everything `build` adds moves with this joint. */
  function jointed(joint: keyof typeof JOINT, pivot: Vector3, build: () => void) {
    Object.assign(rig, { joint, pivot })
    build()
    Object.assign(rig, { joint: 'fixed', pivot: vec(0, 0, 0) })
  }
  function placed(at: Vector3, yaw: number, build: () => void) {
    frame.makeRotationY(yaw).setPosition(at)
    build()
    frame.identity()
  }
  function geometry() {
    const g = mergeGeometries(pieces)
    g.computeBoundingSphere()
    return g
  }
  return { add, box, rod, ring, ball, hose, surround, arch, jointed, placed, geometry }
}
type Kit = ReturnType<typeof kit>
export type { Kit as DockKit }

// ——— Signs ———

const LABELS = {
  out: [1640, 144], back: [1640, 144], engineering: [760, 124], depot: [760, 124], asteria: [760, 124], zero: [840, 88],
  map: [620, 440], notes: [620, 440], toLift: [340, 440], toShip: [340, 440],
  xenon: [330, 88], hydrogen: [330, 88], oxygen: [330, 88], vacuum: [520, 88], crane: [420, 88], mite: [240, 88], clear: [420, 88],
} as const
type Label = keyof typeof LABELS
const SHEET = { width: 2048, height: 1216 }
/** How brightly a sign shines. Paint is lit by the lamps around it instead. */
const LIT = 1.1, PAINTED = 0

/** One sheet for everything that never changes. */
function* lettering() {
  const sheet = document.createElement('canvas')
  sheet.width = SHEET.width
  sheet.height = SHEET.height
  const spots = new Map<Label, readonly [number, number, number, number]>()
  let left = 0, top = 0, row = 0
  for (const key of (Object.keys(LABELS) as Label[]).sort((a, b) => LABELS[b][1] - LABELS[a][1])) {
    const [w, h] = LABELS[key]
    if (left + w + 8 > SHEET.width) {
      top += row
      left = row = 0
    }
    if (top + h + 8 > SHEET.height) throw new Error('Station sign sheet overflow at ' + key)
    spots.set(key, [left + 4, top + 4, w, h])
    left += w + 8
    row = Math.max(row, h + 8)
  }
  {
    const c = sheet.getContext('2d')!
    const chalk = '#eefaff', ice = '#7fe0ff', sun = '#ffbe6b', night = '#0a1420'
    const text = (value: string, x: number, y: number, size: number, color: string, room: number, align: CanvasTextAlign = 'left', weight = 700) => {
      c.font = `${weight} ${size}px 'Ysabeau Office Variable', sans-serif`
      c.textBaseline = 'middle'
      c.textAlign = align
      c.fillStyle = color
      c.fillText(value, x, y, room)
    }
    /** Points up, then turns clockwise in quarters. */
    const arrow = (x: number, y: number, size: number, quarters: number, color: string) => {
      c.save()
      c.translate(x, y)
      c.rotate(quarters * Math.PI / 2)
      c.scale(size, size)
      c.fillStyle = color
      c.beginPath()
      for (const [u, v] of [[0, -.5], [.46, -.02], [.17, -.02], [.17, .5], [-.17, .5], [-.17, -.02], [-.46, -.02]] as const) c.lineTo(u, v)
      c.fill()
      c.restore()
    }
    /** What is to the left, straight on and to the right. */
    const way = (key: Label, port: string, ahead: string, starboard: string, tints: readonly [string, string, string]) => {
      const [x, y, w, h] = spots.get(key)!, m = y + h / 2, size = 74
      arrow(x + 58, m, 84, 3, tints[0])
      text(port, x + 118, m + 4, size, chalk, 372)
      arrow(x + w - 58, m, 84, 1, tints[2])
      text(starboard, x + w - 118, m + 4, size, chalk, 376, 'right')
      // Centre the arrow and the words between the dividers.
      const from = x + w / 2 - (c.measureText(ahead).width + 100) / 2
      arrow(from + 40, m, 84, 0, tints[1])
      text(ahead, from + 100, m + 4, size, chalk, 480)
      c.fillStyle = '#35506a'
      for (const side of SIDES) c.fillRect(x + w / 2 + side * 316 - 2, y + 26, 4, h - 52)
    }
    way('out', 'Fuel depot', 'Lift to habitat', 'Engineering', [ice, '#8df3c1', sun])
    way('back', 'Engineering', 'Asteria', 'Fuel depot', [sun, '#8df3c1', ice])
    yield
    const plain = (key: Label, value: string, size: number, color: string, plate?: string) => {
      const [x, y, w, h] = spots.get(key)!
      if (plate) {
        c.fillStyle = plate
        c.fillRect(x, y, w, h)
      }
      text(value, x + w / 2, y + h * .53, size, color, w - 24, 'center', plate ? 800 : 700)
    }
    plain('engineering', 'Engineering', 116, sun)
    plain('depot', 'Fuel depot', 116, ice)
    plain('asteria', 'Asteria', 116, '#8df3c1')
    plain('zero', 'Zero gravity · Brake to stop', 58, chalk)
    plain('xenon', 'Xenon', 70, night, '#9fd8ee')
    plain('hydrogen', 'Hydrogen', 70, night, '#e9b679')
    plain('oxygen', 'Oxygen', 70, night, '#d5dde2')
    plain('vacuum', 'Vacuum beyond door', 54, '#fff1d8', '#a83a14')
    plain('crane', 'Moving crane', 62, night, '#e9a94c')
    plain('mite', 'Mite 2', 72, '#26384c')
    plain('clear', 'Keep clear', 68, '#e9a94c')
    for (const [key, value, color] of [['toLift', 'Lift', '#9be7ff'], ['toShip', 'Asteria', '#a6f5cd']] as const) {
      const [x, y, w, h] = spots.get(key)!
      arrow(x + w / 2, y + 150, 280, 0, color)
      text(value, x + w / 2, y + h - 66, 102, color, w - 16, 'center', 800)
    }
    yield
    {
      // The station from the side: the ship on its nose, the fixed spine, then the lift out to the rim of the wheel.
      const [x, y] = spots.get('map')!, axis = y + 292
      text('Station map', x + 26, y + 44, 48, ice, 560)
      c.fillStyle = '#5f7c94'
      c.fillRect(x + 150, axis - 11, 330, 22)
      c.beginPath()
      c.roundRect(x + 470, y + 96, 58, 330, 24)
      c.fill()
      c.fillStyle = '#8df3c1'
      c.beginPath()
      c.ellipse(x + 92, axis, 60, 24, 0, 0, 7)
      c.fill()
      c.strokeStyle = '#ffbe6b'
      c.lineWidth = 9
      c.beginPath()
      c.moveTo(x + 499, axis)
      c.lineTo(x + 499, y + 128)
      c.stroke()
      arrow(x + 499, y + 124, 44, 0, sun)
      text('Asteria', x + 26, axis + 62, 38, chalk, 160)
      text('Docks', x + 250, axis + 62, 38, chalk, 160)
      text('Lift', x + 544, y + 214, 38, sun, 72)
      text('Habitat', x + 456, y + 128, 38, chalk, 220, 'right')
      c.fillStyle = chalk
      c.beginPath()
      c.arc(x + 300, axis, 17, 0, 7)
      c.fill()
      text('You are here', x + 300, axis - 50, 38, chalk, 240, 'center')
    }
    {
      const [x, y] = spots.get('notes')!
      text('Before you ride', x + 26, y + 44, 48, sun, 560)
      ;['The wheel turns once every 72 s.', 'At the rim you weigh 0.036 g.', 'Enter the lift and select', 'Ride to habitat.'].forEach((line, i) =>
        text(line, x + 26, y + 142 + i * 72 - (i === 3 ? 20 : 0), 39, chalk, 568, 'left', 600))
    }
  }
  /** Collects signs for one draw. */
  function printer() {
    const quads: BufferGeometry[] = []
    return {
      write(label: Label, at: Vector3, normal: Vector3, width: number, level = LIT, up = UP) {
        const [x, y, w, h] = spots.get(label)!, g = quad(at, normal, width, width * h / w, level, up), uv = g.getAttribute('uv')
        for (let i = 0; i < 4; i++) uv.setXY(i, (x + uv.getX(i) * w) / SHEET.width, 1 - (y + (1 - uv.getY(i)) * h) / SHEET.height)
        quads.push(g)
      },
      geometry: () => mergeGeometries(quads),
    }
  }
  const map = new CanvasTexture(sheet)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return { map, printer }
}
type Printer = {
  write(label: Label, at: Vector3, normal: Vector3, width: number, level?: number, up?: Vector3): void
}

function quad(at: Vector3, normal: Vector3, width: number, height: number, level = LIT, up = UP) {
  const x = vec(0, 0, 0).crossVectors(up, normal).normalize(), g = new PlaneGeometry(width, height)
  g.applyMatrix4(basis.makeBasis(x, vec(0, 0, 0).crossVectors(normal, x), normal).setPosition(at))
  g.setAttribute('level', new BufferAttribute(new Float32Array(4).fill(level), 1))
  return g
}

// ——— Doors and bulkheads ———

type Door = 'hatch' | 'gate' | 'rim'
const OPENING = { hatch: [1.03, -1.17, 1.45], gate: [1.03, FLOOR, 1.43], rim: [1.03, FLOOR, 1.43] } as const

/** Two leaves in a casing of their own, so a closed door seals even while the room behind it is left out. */
function door({ box, jointed }: Kit, which: Door, z: number) {
  const [x, low, high] = OPENING[which], tall = high - low, mid = (low + high) / 2
  box(ink, 0, high + .08, z, 4.4, .16, .26)
  // The hatch has a sill. The lift needs only a track across the seam between its floor and the next.
  if (which === 'hatch') box(gold, 0, low - .055, z, 4.4, .11, .26)
  else box(steel, 0, FLOOR, z, 4.4, .012, .2)
  for (const s of SIDES) {
    for (const face of SIDES) box(ink, s * 1.62, mid, z + face * .105, 1.17, tall + .06, .02)
    box(ink, s * 2.19, mid, z, .03, tall + .06, .2)
  }
  for (const s of SIDES) jointed(which, vec(s, 0, 0), () => {
    // Reaches behind the frame, so no light gets past a closed door.
    box(slate, s * (x + .04) / 2, mid, z, x + .04, tall - .008, .1)
    for (const face of SIDES) {
      const at = (off: number) => z + face * off
      box(pad, s * .53, mid + tall * .27, at(.056), .8, tall * .34, .02, 'quilt')
      box(ink, s * .53, mid + .1, at(.054), .84, .1, .014, 'hazard')
      box(pad, s * .53, mid - tall * .24, at(.056), .8, tall * .4, .02)
      for (let i = 0; i < 4; i++) box(steel, s * (.23 + i * .2), mid - tall * .24, at(.066), .035, tall * .37, .012)
      box(gold, s * .045, mid, at(.056), .05, tall - .03, .02)
      box(white, s * .012, mid, at(.064), .012, tall - .05, .01, which)
      for (const y of [-.3, .02, .34]) box(bronze, s * .1, mid + y * tall + s * .06, at(.066), .16, .085, .014)
    }
  })
}

/** Dresses one face of an opening. `face` points out of the bulkhead. */
function portal({ surround, box, rod }: Kit, which: Door, z: number, face: number) {
  const [x, low, high] = OPENING[which], at = (off: number) => z + face * off
  surround(steel, at(.03), .06, [x, low, high], [x + .13, low, high + .12])
  surround(white, at(.064), .012, [x + .035, low, high + .035], [x + .062, low, high + .062], which)
  for (const s of SIDES) {
    for (const y of [-.75, 0, .75]) box(bronze, s * (x + .1), y, at(.066), .07, .16, .02)
    rod(gold, vec(s * (x + .2), -.55, at(.09)), vec(s * (x + .2), .75, at(.09)), .018)
    for (const y of [-.52, .72]) rod(steel, vec(s * (x + .2), y, at(0)), vec(s * (x + .2), y, at(.09)), .012, 6)
  }
}

// ——— Docking tube ———

function gangway(k: Kit, signs: Printer) {
  const { box, rod, arch, surround } = k, start = -3.78, neck = -4.72, end = -7.36
  box(ink, 0, FLOOR - .08, (start + end) / 2, 2.5, .16, start - end + .1, 'deck')
  box(steel, 0, -1.262, -3.98, 1.9, .036, .2, 'hazard')
  // Flexible bellows take up the slack between two ships.
  arch(ink, (start + neck) / 2, start - neck, 1.13, 1.47, .16, .09, 'ribbed')
  for (let i = 0; i < 6; i++) arch(i % 2 ? pad : slate, start - .07 - i * .16, .06, 1.08, 1.42, .16, .07)
  for (const s of SIDES) box(white, s * .72, 1.4, (start + neck) / 2, .07, .02, start - neck - .1, 'lamp')
  surround(slate, neck, .07, [1.08, FLOOR, 1.42], [1.3, FLOOR, 2.12])
  surround(cyan, neck - .04, .014, [1.09, FLOOR, 1.43], [1.115, FLOOR, 1.455], 'glow')

  arch(navy, (neck + end) / 2, neck - end, 1.15, 1.98, .34, .09, 'plate')
  const bays = 4, bay = (neck - end) / bays
  for (let i = 0; i <= bays; i++) arch(i % bays ? slate : steel, neck - i * bay, .09, 1.08, 1.95, .34, .1)
  for (let i = 0; i < bays; i++) {
    const z = neck - (i + .5) * bay
    for (const s of SIDES) {
      box(pad, s * 1.13, .52, z, .05, 1.1, bay - .14, 'quilt')
      box(slate, s * 1.125, -.78, z, .06, .74, bay - .14)
      for (let j = 0; j < 4; j++) box(ink, s * 1.092, -.6 - j * .11, z, .01, .05, bay - .28)
      box(white, s * .97, 1.8, z, .12, .03, bay - .16, 'lamp', -s * Math.PI / 4)
      box(steel, s * 1.0, FLOOR + .006, z, .12, .012, bay - .05)
      for (const t of [-.16, .16]) box(cyan, s * .9, FLOOR + .008, z + t, .04, .014, .22, 'runway')
    }
  }
  // Rails to pull along, on both sides at hip height.
  for (const s of SIDES) {
    rod(gold, vec(s * 1.02, -.24, -4.15), vec(s * 1.02, -.24, -7.2), .02)
    for (let z = -4.3; z > -7.3; z -= .7) rod(steel, vec(s * 1.02, -.24, z), vec(s * 1.12, -.24, z), .013, 6)
    signs.write('zero', vec(s * 1.056, 1.24, -6.04), vec(-s, 0, 0), 1.05)
    box(ink, s * 1.09, 1.24, -6.04, .06, .15, 1.12)
  }
  for (const [x, tint, r] of [[-.2, steel, .035], [-.1, bronze, .022], [0, slate, .045], [.12, steel, .03]] as const) rod(tint, vec(x, 1.93, neck), vec(x, 1.93, end), r, 8)

  surround(slate, -7.36, .08, OPENING.hatch, [1.3, FLOOR, 2.12])
  portal(k, 'hatch', -7.32, 1)
  door(k, 'hatch', HATCH)
  box(ink, 0, 1.765, -7.3, 1.36, .28, .05)
}

// ——— Spaceport ———

function hall(k: Kit, signs: Printer) {
  const { box, rod, ring, surround, hose } = k, from = -7.6, to = -20.42, mid = (from + to) / 2, length = from - to
  box(ink, 0, FLOOR - .08, mid, 2 * HALF + .2, .16, length, 'deck')
  box(navy, 0, ROOF + .07, mid, 2 * HALF + .2, .14, length, 'plate')
  for (const s of SIDES) box(navy, s * (HALF + .07), (FLOOR + ROOF) / 2, mid, .14, ROOF - FLOOR, length, 'plate')
  surround(slate, -7.66, .12, OPENING.hatch, [HALF + .1, FLOOR - .1, ROOF + .1], 'plate')
  surround(slate, -20.36, .12, OPENING.gate, [HALF + .1, FLOOR - .1, ROOF + .1], 'plate')
  portal(k, 'hatch', -7.72, -1)
  portal(k, 'gate', -20.3, 1)

  // Deck markings. The blue lane runs from the ship to the lift, with a branch to each counter.
  for (const s of SIDES) {
    box(gold, s * 3.42, FLOOR + .002, -14, .05, .008, 12.2)
    box(pad, s * 1.02, FLOOR + .001, mid, .05, .006, 12.2)
    for (let i = 0; i < 28; i++) box(cyan, s * 1.12, FLOOR + .003, -8.05 - i * .44, .05, .01, .26, 'runway')
    for (let i = 0; i < 4; i++) box(s < 0 ? cyan : amber, s * (1.6 + i * .45), FLOOR + .002, POST.z, .22, .008, .05, 'glow')
    for (let i = 0; i < 7; i++) box(ink, s * (1.4 + i * .3), FLOOR + .002, -20.12, .3, .008, .22, 'hazard')
    ring(s < 0 ? cyan : amber, vec(s * POST.x, FLOOR, POST.z), UP, .68, .012, 'glow', 40)
  }
  box(ink, 0, FLOOR + .002, -20.12, 2.1, .008, .22, 'hazard')
  signs.write('toLift', vec(0, FLOOR + .009, -9.6), UP, 1, PAINTED, FORE)
  signs.write('toLift', vec(0, FLOOR + .009, -16.4), UP, 1, PAINTED, FORE)
  signs.write('toShip', vec(0, FLOOR + .009, -18.6), UP, 1, PAINTED, AFT)
  signs.write('clear', vec(0, FLOOR + .009, -19.75), UP, 1.1, PAINTED, FORE)

  for (const [i, z] of FRAMES.entries()) {
    box(slate, 0, 2.49, z, 2 * HALF, .22, .24)
    box(steel, 0, 2.372, z, 2 * HALF - 1, .02, .12)
    // The second frame spans the hangar door and the tool wall without a column.
    if (i !== 1) for (const s of SIDES) {
      box(slate, s * 5.68, .66, z, .26, ROOF - FLOOR, .26)
      box(steel, s * 5.54, .4, z, .03, 3.1, .12)
      box(slate, s * 5.3, 2.12, z, .95, .16, .2, undefined, -s * .72)
      box(s < 0 ? cyan : amber, s * 5.52, .5, z, .012, 1.5, .03, 'glow')
    }
    const next = FRAMES[i + 1]
    if (next === undefined) continue
    const c = (z + next) / 2, d = z - next - .34
    for (const s of SIDES) {
      box(steel, s * 1.75, 2.57, c, .42, .06, d)
      box(white, s * 1.75, 2.535, c, .26, .02, d - .08, 'lamp')
      box(s < 0 ? 0x8fdcff : warm, s * 4.9, 2.42, c, .16, .03, d - .3, 'lamp')
      box(steel, s * 4.9, 2.5, c, .3, .14, d - .24)
    }
    box(pad, 0, 2.585, c, 2.2, .03, d, 'quilt')
  }
  for (const s of SIDES) {
    rod(steel, vec(s * 3.1, 2.22, -7.72), vec(s * 3.1, 2.22, -20.3), .15, 16)
    for (let z = -8.6; z > -20; z -= 1.3) ring(slate, vec(s * 3.1, 2.22, z), AFT, .152, .022, undefined, 18)
    for (let j = 0; j < 3; j++) rod(j === 1 ? bronze : steel, vec(s * (3.4 + j * .1), 2.33, -7.72), vec(s * (3.4 + j * .1), 2.33, -20.3), .03, 7)
  }
  box(slate, 0, 2.34, mid, .44, .03, length)
  for (let j = 0; j < 5; j++) rod([steel, ink, bronze, ink, slate][j]!, vec(-.15 + j * .075, 2.31, from), vec(-.15 + j * .075, 2.31, to), .026, 6)

  // Overhead signs, readable from either end.
  box(ink, 0, 2.0, -13.3, 4.5, .46, .09)
  for (const y of [1.76, 2.24]) box(steel, 0, y, -13.3, 4.56, .025, .13)
  for (const s of SIDES) box(steel, s * 1.9, 2.32, -13.3, .05, .2, .05)
  signs.write('out', vec(0, 2, -13.25), AFT, 4.3)
  signs.write('back', vec(0, 2, -13.35), FORE, 4.3)

  // Barrier along both bays, open at the counters.
  for (const s of SIDES) for (const [a, b] of [[-8.05, POST.from], [POST.to, -20.15]] as const) {
    const c = (a + b) / 2, d = a - b, n = Math.round(d / .85)
    box(ink, s * 3.67, -1.2, c, .16, .16, d)
    box(pad, s * 3.68, -.8, c, .035, .52, d - .06, 'plate')
    box(s < 0 ? cyan : amber, s * 3.655, -.5, c, .02, .018, d - .1, 'glow')
    rod(gold, vec(s * 3.66, -.34, a), vec(s * 3.66, -.34, b), .026)
    for (let i = 0; i <= n; i++) box(steel, s * 3.67, -.75, a - d * i / n, .05, .82, .05)
  }

  // Beside the lift: the station map and what to expect on the way.
  for (const s of SIDES) {
    const face = -20.3
    box(steel, s * 2.75, .42, face + .02, 1.74, 1.28, .05)
    box(ink, s * 2.75, .42, face + .04, 1.66, 1.2, .04)
    box(s < 0 ? cyan : amber, s * 2.75, 1.045, face + .055, 1.66, .02, .03, 'glow')
    signs.write(s < 0 ? 'map' : 'notes', vec(s * 2.75, .42, face + .065), AFT, 1.6)
    box(slate, s * 2.75, -.78, face + .02, 1.7, .74, .06)
    for (let i = 0; i < 6; i++) box(ink, s * 2.75, -.56 - i * .09, face + .052, 1.5, .035, .01)
    box(slate, s * 4.75, .1, face + .05, 1.5, 2.5, .12)
    for (let i = 0; i < 3; i++) {
      box(pad, s * 4.75, .92 - i * .8, face + .12, 1.34, .7, .04, 'quilt')
      box(gold, s * 4.25, .92 - i * .8, face + .15, .05, .26, .03)
    }
  }
  box(ink, 0, 1.985, -20.24, 2.56, .68, .08)
  box(steel, 0, 2.345, -20.24, 2.62, .03, .12)

  // Beside the hatch home, all of it flat enough to float along: suit lockers to starboard, the fuel line for the ship to port.
  box(ink, 0, 1.86, -7.78, 1.9, .34, .08)
  signs.write('asteria', vec(0, 1.86, -7.826), FORE, 1.8)
  for (let i = 0; i < 4; i++) {
    const x = 1.95 + i * .5
    box(ink, x, 0, -7.73, .49, 2.3, .04)
    box(pad, x, 0, -7.755, .45, 2.24, .04)
    box(slate, x, .05, -7.775, .39, 2, .02)
    box(ink, x, .72, -7.783, .27, .34, .012, 'glass')
    box(gold, x + .13, -.05, -7.788, .03, .22, .02)
    box(i === 2 ? amber : green, x, .98, -7.785, .12, .02, .012, 'glow')
  }
  for (const [i, tint] of [steel, bronze, pearl].entries()) {
    const x = -1.8 - i * .28
    hose(tint, [vec(x, -.8 - i * .1, -7.68), vec(x - .12, -.84 - i * .1, -7.77), vec(x - .5, -.95 - i * .13, -7.775), vec(-4.2 - i * .1, -.95 - i * .13, -7.79), vec(-5.45 + i * .16, -1.05, -8.3), vec(-5.45 + i * .16, -1.05, -9)], .05)
    ring(gold, vec(x, -.8 - i * .1, -7.735), AFT, .085, .018)
  }
  box(slate, -2.35, .35, -7.74, 1.1, 1.3, .06)
  box(cyan, -2.35, .55, -7.775, .9, .56, .012, 'screen')
  for (let i = 0; i < 5; i++) box(i % 2 ? steel : gold, -2.7 + i * .175, .05, -7.775, .08, .08, .02)
}

/** A place for one of the crew to work, open towards the aisle. */
function counter({ box }: Kit, signs: Printer, s: 1 | -1) {
  const accent = s < 0 ? cyan : amber, glow = s < 0 ? 0x9fe4ff : warm
  for (const z of [POST.from, POST.to]) {
    const inward = z === POST.from ? -1 : 1
    box(slate, s * 5.24, .36, z, 1.1, 3.28, .09)
    box(steel, s * 4.7, .36, z, .05, 3.28, .13)
    box(glow, s * 4.75, .45, z + inward * .052, .04, 2.3, .014, 'lamp')
    // Consoles at the ends of the barrier lean towards the aisle.
    box(slate, s * 3.72, -.82, z - inward * .16, .2, .92, .28)
    box(ink, s * 3.7, -.3, z - inward * .16, .3, .05, .32, undefined, -s * .5)
    box(accent, s * 3.68, -.27, z - inward * .16, .25, .01, .27, 'screen', -s * .5)
  }
  box(navy, s * 5.42, .36, POST.z, .1, 3.28, 1.62, 'plate')
  box(pad, s * 5.34, .02, POST.z, .06, 1.1, 1.5, 'quilt')
  for (const t of SIDES) {
    box(steel, s * 5.32, 1.02, POST.z + t * .38, .06, .56, .7)
    box(accent, s * 5.284, 1.02, POST.z + t * .38, .012, .48, .62, 'screen')
  }
  box(steel, s * 5.15, -.62, POST.z, .5, .05, 1.56)
  box(slate, s * 5.2, -.96, POST.z, .4, .62, 1.5)
  box(ink, s * 5.02, 1.66, POST.z, .1, .36, 1.62)
  for (const y of [1.47, 1.85]) box(accent, s * 4.97, y, POST.z, .02, .016, 1.58, 'glow')
  signs.write(s < 0 ? 'depot' : 'engineering', vec(s * 4.966, 1.66, POST.z), vec(-s, 0, 0), 1.5)
}

/** A one-seat tug. It faces +Z about its middle and is as wide as its tanks. */
function mite({ box, rod, ring, ball, add }: Kit) {
  ball(pearl, 0, .02, .42, .6, .56, .66)
  add(new SphereGeometry(1, 26, 10, 0, 2 * Math.PI, 0, 1.02).rotateX(1.08).scale(.625, .585, .69).translate(0, .02, .42), ink, 'glass')
  ring(orange, vec(0, .02, .3), AFT, .585, .035)
  box(slate, 0, 0, -.42, .92, .84, .96)
  box(pearl, 0, .3, -.45, .98, .3, .91)
  box(orange, 0, .3, -.7, 1, .31, .14)
  box(ink, 0, .47, -.45, .5, .05, .6)
  for (const s of SIDES) {
    rod(steel, vec(s * .58, -.12, -.9), vec(s * .58, -.12, .02), .19, 18)
    ball(steel, s * .58, -.12, .02, .19, .19, .12)
    ring(bronze, vec(s * .58, -.12, -.6), AFT, .195, .02)
    rod(ink, vec(s * .27, -.05, -.9), vec(s * .27, -.05, -1.16), .1, 16, undefined, .2)
    ring(steel, vec(s * .27, -.05, -1.16), AFT, .2, .018)
    // Manipulators folded under the canopy
    rod(gold, vec(s * .42, -.4, .55), vec(s * .5, -.5, .98), .045, 8)
    rod(steel, vec(s * .5, -.5, .98), vec(s * .24, -.44, 1.22), .035, 8)
    ball(slate, s * .5, -.5, .98, .07, .07, .07)
    for (const t of SIDES) box(steel, s * (.24 + t * .035), -.44, 1.29, .018, .04, .12)
    box(white, s * .3, -.3, .85, .12, .07, .08, 'glow')
    rod(slate, vec(s * .4, -.4, -.3), vec(s * .5, -.7, -.3), .035, 8)
    rod(slate, vec(s * .36, -.4, .5), vec(s * .5, -.7, .4), .035, 8)
    rod(steel, vec(s * .5, -.72, -.75), vec(s * .5, -.72, .85), .04, 8)
    box(s < 0 ? 0xff4a2e : green, s * .5, .46, -.4, .05, .05, .09, 'glow')
  }
}

function hangar(k: Kit, signs: Printer) {
  const { box, rod, ring, placed, jointed } = k, { x, y, z } = CRANE
  // The outer door: slats behind a hazard frame, with the station's name above.
  const c = -10.65, w = 4.3
  box(ink, -5.72, .05, c, .1, 2.5, w)
  for (let i = 0; i < 9; i++) box(i % 3 === 1 ? slate : steel, -5.65, -1.02 + i * .265, c, .07, .235, w - .3, undefined, .16)
  for (const s of SIDES) box(ink, -5.63, .05, c + s * (w / 2 - .06), .14, 2.5, .16, 'hazard')
  box(ink, -5.63, 1.34, c, .14, .14, w, 'hazard')
  box(amber, -5.55, 1.34, c, .02, .05, .5, 'beacon')
  box(ink, -5.6, 1.78, c, .06, .5, 2.5)
  signs.write('vacuum', vec(-5.57, .86, c + 1.15), vec(1, 0, 0), 1.35, .8)
  box(ink, -5.585, .86, c + 1.15, .025, .26, 1.4)

  // The tug, clamped to its cradle
  box(ink, x, FLOOR + .03, z, 1.7, .06, 2.7)
  box(ink, x, FLOOR + .065, z + 1.4, 1.7, .01, .12, 'hazard')
  for (const t of SIDES) {
    box(slate, x, -1.16, z + t * .55, 1.3, .16, .22)
    box(gold, x + t * .5, -1.05, z, .12, .12, 1.5)
  }
  const yaw = .1
  placed(vec(x, -.26, z), yaw, () => mite(k))
  signs.write('mite', vec(x + .5, .05, z - .44), vec(Math.cos(yaw), 0, -Math.sin(yaw)), .42, PAINTED)
  k.hose(orange, [vec(x + .45, -.5, z - 1), vec(x + .7, -.95, z - 1.35), vec(x + .5, -1.18, z - 1.75), vec(-5.3, -1.1, z - 1.9), vec(-5.6, -.6, z - 1.85)], .035)
  box(slate, -5.62, -.5, z - 1.85, .16, .4, .3)

  // Overhead crane
  for (const s of SIDES) box(slate, x + s * .55, y + .06, c, .1, .16, 4.9)
  box(ink, x, y + .16, -8.35, 1.3, .06, .1)
  signs.write('crane', vec(-3.75, 1.86, -8.9), vec(1, 0, 0), .8, .8)
  box(ink, -3.77, 1.86, -8.9, .02, .2, .86)
  for (const s of SIDES) rod(steel, vec(-3.77, 1.95, -8.9 + s * .35), vec(-3.77, 2.4, -8.9 + s * .35), .01, 6)
  jointed('crane', CRANE, () => {
    box(gold, x, y, z, 1.24, .13, .42)
    box(slate, x, y - .12, z, .44, .18, .34)
    box(ink, x, y - .02, z + .215, 1.1, .08, .012, 'hazard')
    for (const s of SIDES) rod(steel, vec(x + s * .09, y - .2, z), vec(x + s * .09, 1.62, z), .008, 5)
    box(gold, x, 1.58, z, .3, .1, .14)
    ring(steel, vec(x, 1.48, z), AFT, .06, .016, undefined, 16)
    // A fuel cell on the hook, well above the tug
    rod(pearl, vec(x, 1.18, z - .32), vec(x, 1.18, z + .32), .17, 18)
    for (const t of SIDES) {
      ring(orange, vec(x, 1.18, z + t * .24), AFT, .172, .018, undefined, 20)
      rod(steel, vec(x, 1.42, z), vec(x, 1.3, z + t * .24), .009, 5)
    }
    rod(amber, vec(x + .5, y - .07, z), vec(x + .5, y - .17, z), .05, 12, 'beacon')
  })
}

function depot({ box, rod, ring, ball, hose }: Kit, signs: Printer) {
  const x = -4.98, r = .56
  box(ink, -4.75, FLOOR + .04, -17.7, 1.9, .08, 4.7)
  for (const [i, [label, tint]] of ([['xenon', 0x5e93ab], ['hydrogen', 0xa8713f], ['oxygen', pearl]] as const).entries()) {
    const z = -16.15 - i * 1.5
    rod(tint, vec(x, -.86, z), vec(x, 1.42, z), r, 26)
    ball(tint, x, 1.42, z, r, .34, r)
    ball(tint, x, -.86, z, r, .26, r)
    for (const y of [-.72, .1, 1.28]) ring(steel, vec(x, y, z), UP, r, .028)
    rod(steel, vec(x, 1.72, z), vec(x, 2.1, z), .06)
    for (const s of SIDES) rod(slate, vec(x + s * .34, -1.24, z + .34), vec(x + s * .34, -.7, z + .34), .045, 8)
    rod(slate, vec(x + .34, -1.24, z - .34), vec(x + .34, -.7, z - .34), .045, 8)
    // Contents, read from the aisle
    box(slate, x + r - .01, .55, z, .08, 1.1, .5)
    box(ink, x + r + .034, .4, z - .14, .012, .72, .1)
    box(i === 1 ? amber : cyan, x + r + .042, .4, z - .14, .01, .68, .06, 'level')
    for (let j = 0; j < 5; j++) box(steel, x + r + .034, .1 + j * .15, z - .05, .012, .01, .06)
    signs.write(label, vec(x + r + .034, .95, z), vec(1, 0, 0), .46, .75)
    // Valve and riser
    rod(bronze, vec(x + .5, -.62, z), vec(-4.12, -.62, z), .05, 12)
    ring(orange, vec(-4.1, -.62, z), vec(1, 0, 0), .15, .018)
    for (let j = 0; j < 3; j++) box(orange, -4.1, -.62, z, .014, .28, .018, undefined, 0, j * Math.PI / 3)
    hose(steel, [vec(x + .25, -.62, z + .5), vec(-4.25, -.8, z + .5), vec(-4.22, -1.05, z + .4), vec(-4.22, -1.08, z)], .04)
  }
  rod(steel, vec(-4.22, -1.08, -15.3), vec(-4.22, -1.08, -19.95), .075, 14)
  rod(bronze, vec(-5.5, 2.1, -15.15), vec(-5.5, 2.1, -20.2), .08, 12)
  rod(steel, vec(-4.98, 2.1, -15.15), vec(-4.98, 2.1, -20.2), .07, 12)
  // The lines carry on past the counter and the hangar to the ship.
  for (let j = 0; j < 3; j++) rod([steel, bronze, pearl][j]!, vec(-5.45 + j * .16, -1.05, -9), vec(-5.45 + j * .16, -1.05, -15.3), .06, 10)
}

function workshop(k: Kit) {
  const { box, rod, ring, ball, hose, jointed } = k
  // Parts racks, held by straps because nothing here stays put
  for (const y of [-1.18, -.5, .18, .86, 1.54]) box(steel, 5.4, y, -8.85, .7, .035, 1.3)
  for (const z of [-8.22, -9.48]) for (const x of [5.08, 5.72]) box(slate, x, .18, z, .05, 2.8, .05)
  const bins = [orange, 0x3f6b80, gold, pearl, slate, 0x5b7f6d]
  for (let i = 0; i < 12; i++) {
    const row = i >> 2, h = .3 + .07 * (i * 7 % 4)
    if (row > 3) break
    box(bins[i * 5 % 6]!, 5.38, -1.16 + row * .68 + h / 2, -8.42 - (i & 3) * .285, .5, h, .25)
    box(ink, 5.125, -1.16 + row * .68 + h / 2, -8.42 - (i & 3) * .285, .012, .07, .16)
  }
  for (const y of [-.96, -.28, .4]) box(amber, 5.06, y, -8.85, .012, .03, 1.26)

  // Tool wall
  box(slate, 5.73, 1.02, -11.35, .06, 1.2, 2.7)
  for (let i = 0; i < 11; i++) {
    const z = -10.2 - i * .23, long = .24 + .1 * (i * 5 % 4), y = 1.42 - long / 2
    rod([steel, orange, pearl][i % 3]!, vec(5.67, y - long / 2, z), vec(5.67, y + long / 2, z), .014 + .006 * (i % 3), 7)
    box([slate, gold, steel][i % 3]!, 5.67, y + long / 2, z, .04, .06, .07 + .03 * (i % 2))
    box(ink, 5.69, y, z, .02, .03, .09)
  }
  box(warm, 5.66, 1.66, -11.35, .05, .03, 2.5, 'lamp')

  // A hull panel under the welding arm
  const { x, y, z } = WELD
  box(ink, 4.72, FLOOR + .03, -11.1, 1.8, .06, 3)
  for (const s of SIDES) {
    box(slate, x, -.72, z + s * .5, .9, .1, .1)
    for (const t of SIDES) box(slate, x + t * .4, -.66, z + s * .5, .09, 1.2, .09)
    box(steel, x, -.09, z + s * .5, 1.2, .06, .08)
  }
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * .11
    box(i === 2 ? pearl : steel, x + (i - 2) * .27, -.02 - Math.abs(a) * .12, z, .265, .05, 1.3, undefined, -a)
  }
  box(bronze, x, .008, z, .03, .014, 1.05)
  box(amber, x, .012, z - .28, .022, .014, .5, 'glow')
  rod(slate, vec(ARM.x, FLOOR, ARM.z), vec(ARM.x, -.75, ARM.z), .24, 20, undefined, .2)
  jointed('arm', ARM, () => {
    const elbow = vec(5.12, .82, -10.36), wrist = vec(4.74, .62, -11.1), tip = vec(x, y - .06, z)
    rod(orange, vec(ARM.x, -.75, ARM.z), vec(ARM.x, -.45, ARM.z), .18, 20)
    rod(orange, vec(ARM.x, -.42, ARM.z), elbow, .11, 14, undefined, .085)
    rod(orange, elbow, wrist, .085, 14, undefined, .06)
    rod(steel, wrist, vec(x, y + .16, z), .045, 12)
    rod(bronze, vec(x, y + .18, z), tip, .034, 12, undefined, .012)
    for (const [p, r] of [[vec(ARM.x, -.42, ARM.z), .17], [elbow, .13], [wrist, .09]] as const) {
      ball(slate, p.x, p.y, p.z, r, r, r)
      ring(steel, p, vec(1, 0, 0), r * .96, .018, undefined, 20)
    }
    hose(ink, [vec(5.35, -.5, -10.3), vec(5.42, .3, -10.25), vec(5.25, .98, -10.45), vec(4.95, .9, -10.8), vec(4.7, .5, -11.18)], .022)
    ball(white, tip.x, tip.y, tip.z, .016, .016, .016, 'arc')
  })

  // Workbench
  box(pearl, 5.3, -.4, -16.4, .95, .06, 2.3)
  box(slate, 5.38, -.84, -16.4, .74, .84, 2.2)
  for (let i = 0; i < 6; i++) {
    const at = -15.68 - (i % 3) * .72, h = -.6 - (i > 2 ? .38 : 0)
    box(pad, 5, h, at, .03, .32, .66)
    box(gold, 4.975, h + .08, at, .02, .03, .3)
  }
  box(slate, 5.66, .85, -16.4, .1, .9, 2.2)
  for (const t of SIDES) box(amber, 5.6, .9, -16.4 + t * .55, .014, .62, .92, 'screen')
  box(warm, 5.5, 1.42, -16.4, .16, .03, 2.1, 'lamp')
  box(steel, 5.5, 1.46, -16.4, .24, .05, 2.2)
  // Vice and printer
  box(orange, 4.98, -.28, -15.7, .2, .16, .16)
  for (const t of SIDES) box(steel, 4.98 + t * .075, -.14, -15.7, .03, .14, .2)
  rod(steel, vec(4.78, -.24, -15.7), vec(5, -.24, -15.7), .014, 6)
  box(ink, 5.36, -.07, -17.15, .6, .6, .62)
  box(ink, 5.05, -.07, -17.15, .02, .48, .5, 'glass')
  for (const t of SIDES) box(steel, 5.045, -.07, -17.15 + t * .27, .03, .58, .04)
  box(amber, 5.045, .19, -17.15, .02, .03, .44, 'glow')
  // Left loose for a moment, and still there
  jointed('adrift', vec(4.72, .28, -16.2), () => {
    rod(steel, vec(4.6, .26, -16.2), vec(4.86, .3, -16.2), .015, 8)
    ring(steel, vec(4.57, .255, -16.2), AFT, .035, .012, undefined, 14)
    box(steel, 4.88, .303, -16.2, .05, .06, .022)
  })
  jointed('adrift', vec(4.9, .52, -16.85), () => {
    rod(pearl, vec(4.9, .45, -16.85), vec(4.9, .58, -16.85), .038, 14)
    rod(orange, vec(4.9, .58, -16.85), vec(4.9, .605, -16.85), .03, 12)
  })

  // An engine bell on its cradle, open to the aisle
  const e = vec(4.85, -.18, -18.95), out = vec(-1, 0, 0)
  box(ink, 4.8, FLOOR + .03, e.z, 1.8, .06, 1.9)
  for (const t of SIDES) {
    box(slate, 4.65, -.98, e.z + t * .42, .1, .6, .1)
    box(slate, 5.3, -.86, e.z + t * .3, .1, .84, .1)
    box(gold, 4.95, -.72, e.z + t * .42, .85, .07, .09)
  }
  for (const [a, b, r, end, tint] of [[5.62, 5.4, .26, .26, slate], [5.4, 5.2, .15, .19, bronze], [5.2, 4.85, .19, .42, steel], [4.85, 4.35, .42, .6, steel]] as const)
    rod(tint, vec(a, e.y, e.z), vec(b, e.y, e.z), r, 32, undefined, end)
  for (const [at, r] of [[5.2, .2], [5, .33], [4.85, .43], [4.6, .52]] as const) ring(bronze, vec(at, e.y, e.z), out, r, .016, undefined, 36)
  ring(steel, vec(4.35, e.y, e.z), out, .6, .03, undefined, 40)
  // The inside is painted on the end cap in steps, darkest at the throat.
  for (const [i, r] of [.58, .46, .33, .2].entries()) rod([0x2e3844, 0x212a35, 0x161d27, 0x0a0f16][i]!, vec(4.352, e.y, e.z), vec(4.346 - i * .003, e.y, e.z), r, 32)
  rod(amber, vec(4.35, e.y, e.z), vec(4.332, e.y, e.z), .07, 20, 'glow')
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + .5
    hose(i % 2 ? bronze : steel, [vec(5.5, e.y + .2 * Math.sin(a), e.z + .2 * Math.cos(a)), vec(5.3, e.y + .42 * Math.sin(a), e.z + .42 * Math.cos(a)), vec(5, e.y + .37 * Math.sin(a), e.z + .37 * Math.cos(a))], .025)
  }
  box(slate, 5.68, 1.15, e.z, .1, .8, 1.4)
  box(amber, 5.62, 1.15, e.z, .014, .62, 1.2, 'screen')
}

// ——— Lift ———

const CAR = { from: -20.66, to: -24.34, x: 1.55, high: 1.98 }

/** The car is sealed on its own, so either end of the station can vanish behind its doors. */
function lift(k: Kit) {
  const { box, rod, surround } = k, { from, to, x, high } = CAR, mid = (from + to) / 2, length = from - to
  box(ink, 0, FLOOR - .08, (-20.42 + RIM) / 2, 3.4, .16, -20.42 - RIM, 'deck')
  box(navy, 0, high + .05, mid, 2 * x + .2, .1, length + .2)
  for (const s of SIDES) box(navy, s * (x + .05), (FLOOR + high) / 2, mid, .1, high - FLOOR, length + .2)
  for (const [which, z, face] of [['gate', -20.62, -1], ['rim', -24.38, 1]] as const) {
    surround(slate, z, .08, OPENING[which], [x + .12, FLOOR - .1, high + .1])
    surround(steel, z + face * .055, .03, OPENING[which], [1.1, FLOOR, 1.48])
    surround(white, z + face * .074, .012, [1.05, FLOOR, 1.445], [1.075, FLOOR, 1.462], which)
    box(ink, 0, 1.735, z + face * .06, 1.72, .43, .05)
    for (const s of SIDES) {
      box(pad, s * 1.33, .1, z + face * .055, .34, 1.7, .03, 'quilt')
      box(gold, s * 1.33, 1.02, z + face * .06, .34, .03, .04)
    }
  }
  door(k, 'gate', GATE)
  door(k, 'rim', RIM)

  const bays = 4, bay = length / bays
  for (let i = 0; i < bays; i++) {
    const z = from - (i + .5) * bay
    for (const s of SIDES) {
      box(slate, s * 1.535, .3, z, .04, 3.1, .12)
      for (const t of SIDES) box(pad, s * 1.535, .42, z + t * bay * .29, .04, 1.36, bay * .32, 'quilt')
      box(slate, s * 1.525, -.86, z, .06, .72, bay - .06)
      for (let j = 0; j < 4; j++) box(ink, s * 1.492, -.68 - j * .11, z, .01, .05, bay - .2)
      // Slits onto the shaft, where the lights go by
      box(ink, s * 1.51, .42, z, .03, 1.44, .1)
      box(cyan, s * 1.493, .42, z, .012, 1.36, .056, 'shaft')
    }
  }
  for (const s of SIDES) {
    rod(gold, vec(s * 1.43, -.22, from - .2), vec(s * 1.43, -.22, to + .2), .022)
    for (let i = 0; i <= 4; i++) rod(steel, vec(s * 1.43, -.22, from - .3 - i * (length - .6) / 4), vec(s * 1.52, -.22, from - .3 - i * (length - .6) / 4), .013, 6)
    // Fills from the docks to the habitat as the car travels.
    box(ink, s * 1.52, 1.3, mid, .05, .12, length - .1)
    box(cyan, s * 1.492, 1.3, mid, .012, .05, length - .2, 'progress')
    box(slate, s * 1.46, 1.88, mid, .24, .08, length, undefined, -s * Math.PI / 4)
    box(steel, s * 1, 1.96, mid, .3, .05, length - .2)
    box(white, s * 1, 1.93, mid, .16, .02, length - .3, 'lamp')
    box(cyan, s * 1.3, FLOOR + .006, mid, .035, .014, length - .2, 'glow')
    box(steel, s * 1.42, FLOOR + .005, mid, .16, .012, length)
  }
  box(pad, 0, 1.965, mid, 1.5, .04, length - .2, 'quilt')
  for (const z of [from - .16, to + .16]) box(ink, 0, FLOOR + .004, z, 2.1, .01, .2, 'hazard')

  // The face of the habitat
  surround(enamel, -24.62, .08, OPENING.rim, [HALF + .1, FLOOR - .1, ROOF + .1], 'plate')
  portal(k, 'rim', -24.66, -1)
  box(ink, 0, 1.93, -24.7, 2.1, .56, .08)
  for (const s of SIDES) {
    for (let i = 0; i < 4; i++) box(i % 2 ? teal : enamel, s * (1.98 + i * 1.03), .28, -24.68, .96, 2, .05, 'quilt')
    box(slate, s * 3.55, -1, -24.7, 4.3, .5, .1)
    box(gold, s * 3.55, -.73, -24.7, 4.3, .03, .12)
    box(warm, s * 3.55, 1.42, -24.7, 4.2, .04, .06, 'glow')
  }
}

// ——— Light in the air ———

const GLOW = { halo: 0, weld: 1, beacon: 2, dust: 3 } as const

/** Halos and drifting dust, turned to face the eye in the vertex shader. */
function motes() {
  const quads: BufferGeometry[] = []
  function add(kind: keyof typeof GLOW, x: number, y: number, z: number, size: number, color: number) {
    const g = new PlaneGeometry(1, 1), c = new Color(color), at = g.getAttribute('position')
    const tint = new Float32Array(16), span = new Float32Array(4).fill(size)
    for (let i = 0; i < 4; i++) {
      at.setXYZ(i, x, y, z)
      tint.set([c.r, c.g, c.b, GLOW[kind]], i * 4)
    }
    g.setAttribute('tint', new BufferAttribute(tint, 4))
    g.setAttribute('span', new BufferAttribute(span, 1))
    quads.push(g)
  }
  add('weld', WELD.x, WELD.y - .04, WELD.z, 1.1, 0x9fd0ff)
  add('beacon', CRANE.x + .56, CRANE.y - .13, CRANE.z, .7, amber)
  add('halo', 4.3, -.18, -18.95, .7, amber)
  for (let i = 0; i < 90; i++) {
    const at = (k: number) => { const v = Math.sin(i * k + k) * 43758.5453; return v - Math.floor(v) }
    add('dust', (at(12.9) - .5) * 10.6, FLOOR + .1 + at(78.2) * 3.6, -7.9 - at(37.7) * 12.2, .009 + .009 * at(5.3), 0xbfe2ff)
  }
  return mergeGeometries(quads)
}

// ——— Shaders ———

/** Brackets keep a minus sign apart from a subtraction. */
const num = (x: number) => `(${x.toFixed(3)})`, glsl = (v: Vector3) => `vec3(${v.toArray().map(num).join()})`
type Uniforms = Record<string, IUniform>

const MOTION = `
  uniform vec3 doors;
  uniform float time, crane, swing;
  uniform bool still;
  vec3 about(vec3 p, float a) { return vec3(p.x*cos(a)+p.z*sin(a),p.y,p.z*cos(a)-p.x*sin(a)); }
  vec3 swung(vec3 p) { return ${glsl(ARM)} + about(p-${glsl(ARM)},swing); }`

/** Lamps, door signals and the welding arc, by room. Everything is lit from inside, so the Sun has no part in it. */
const LIGHT = `
  uniform vec3 signals[3];
  uniform vec3 arcAt;
  uniform float time, gravity, arc, beacon;
  uniform bool still;

  float hash(vec2 p) { return fract(sin(dot(p,vec2(43.7,67.3)))*934.83); }
  #ifdef FARADAY
  uniform vec3 arcTint;
  ${BATTERIES}
  #else
  const vec3 arcTint = vec3(.5,.74,1.);
  #endif
  /** A row of lamps along Z, as far from the surface as \`d\`. */
  float lamps(vec2 d, vec3 N, float soft) {
    float q = dot(d,d);
    return (.12+.3*abs(N.z)+max(0.,dot(N.xy,d))/sqrt(q+.01))/(q+soft);
  }
  vec3 car() { return mix(vec3(.66,.86,1.),vec3(1.,.8,.58),gravity); }
  /** Where the lights of the shaft are, over the height of a slit. They pass at most two and a half times a second. */
  float passing(float y) { return still ? .3 : pow(.5+.5*cos(6.2832*(y*.42-gravity*5.)),6.); }

  vec3 illuminate(vec3 p, vec3 N, vec3 R, float edge, out vec3 shine) {
    float up = N.y*.5+.5;
    vec3 light = vec3(.46,.66,1.)*(.2+.3*up), tint = vec3(.8,.91,1.);
    // Each room has two rows of lamps: how far from the middle, how high and half as wide.
    vec3 row;
    float power, soft, on = 1.;
    shine = vec3(0.);
    #ifdef FARADAY
    on = mains(p.z);
    light = mix(vec3(.05,.1,.235)*(.45+.75*up),light,on);
    vec3 spare = p.z < ${num(GATE)} ? vec3(0.) : (1.-on)*battery(p,N,R,edge);
    #endif
    if (p.z < ${num(RIM)}) {
      #ifdef FARADAY
      light = mix(vec3(.13,.1,.13)+TEA*.16*mood.z*max(0.,-N.z)+RED*.2*mood.x,vec3(1.,.88,.72)*(.62+.4*up),on);
      #else
      light = vec3(1.,.88,.72)*(.62+.4*up);
      #endif
      return light + signals[2]*.3*exp(-1.4*max(0.,length(vec2(p.x,p.y*.8))-1.));
    }
    if (p.z > ${num(HATCH)}) {
      row = p.z > -4.72 ? vec3(.72,1.4,.035) : vec3(.97,1.8,.05);
      power = 1.5;
      soft = .4;
    } else if (p.z > ${num(GATE)}) {
      row = vec3(1.75,2.53,.13);
      power = 9.;
      soft = 1.5;
      // Work lights to starboard, cold blue over the tanks
      vec3 M = vec3(N.x*sign(p.x),N.yz);
      light += (p.x > 0. ? vec3(1.,.6,.28)*6.5 : vec3(.26,.74,1.)*3.6) * lamps(vec2(4.9,2.4)-vec2(abs(p.x),p.y),M,1.)*smoothstep(.6,4.2,abs(p.x))*on;
      vec3 to = arcAt-p;
      float d2 = dot(to,to);
      light += arcTint*arc*2.4*(.1+max(0.,dot(N,to)/sqrt(d2+.002)))/(.35+d2);
      // The lit frame of the lift, mirrored in the deck
      if (R.z < -.05) {
        vec2 q = p.xy+R.xy*(-20.24-p.z)/R.z;
        float frame = abs(max(abs(q.x)-1.08,q.y-1.48));
        shine += signals[1]*(.1+.9*edge)*exp(-13.*frame)*step(${num(FLOOR)},q.y);
      }
    } else {
      row = vec3(1.,1.92,.08);
      tint = car();
      power = 2.1;
      soft = .45;
      light += vec3(.3,.7,1.)*.28*sin(3.1416*gravity)*passing(p.y)*(1.-abs(N.y));
    }
    #ifdef FARADAY
    // The car carries cells of its own.
    if (p.z < ${num(GATE)}) on = max(on,.5);
    tint *= on*mix(vec3(1.,.74,.48),vec3(1.),smoothstep(.42,1.,on));
    light += spare;
    #endif
    for (int i = 0; i < 2; i++) light += tint*power*lamps(vec2(i == 0 ? -row.x : row.x,row.y)-p.xy,N,soft);
    light += (signals[0]*exp(-2.2*abs(p.z-${num(HATCH)})) + signals[1]*exp(-1.7*abs(p.z-${num(GATE)})) + signals[2]*exp(-2.4*abs(p.z-${num(RIM)})))*.26;
    if (R.y > .03) {
      // Brushed metal smears them, bulkheads more than the deck.
      float far = (row.y-p.y)/R.y, blur = .04+.13*min(far,5.);
      shine += tint*(.1+1.3*edge)*(.3+.7*max(0.,N.y))*(1.-smoothstep(0.,blur,abs(abs(p.x+R.x*far)-row.x)-row.z));
    }
    return light;
  }`

const SIGHT = `
  mat4 m = modelViewMatrix;
  eye = -(m[3].xyz*mat3(m)) / dot(m[0].xyz,m[0].xyz);`

/** Compiled in only for Faraday, so every other station keeps its own program. */
const variant = (faulty: boolean) => faulty && { defines: { FARADAY: '' } }

/** Every solid surface. The three rooms share the program. */
const solid = (uniforms: Uniforms, faulty = false) => paint({
  uniforms, ...variant(faulty),
  vertexShader: MOTION + `
    attribute vec4 tint, rig;
    varying vec4 coat;
    varying vec3 at, n, eye;
    varying vec2 trim;
    void main() {
      at = position;
      n = normal;
      coat = tint;
      trim = uv;
      int joint = int(rig.w+.5);
      if (joint > 0 && joint < 4) at.x += rig.x*doors[joint-1]*${num(TRAVEL)};
      else if (joint == ${JOINT.crane}) at.z += crane;
      else if (joint == ${JOINT.arm}) {
        at = swung(at);
        n = about(n,swing);
      } else if (joint == ${JOINT.adrift} && !still) {
        // Drifting on the air from the vents
        float a = .5*sin(time*.21+rig.z*3.), b = time*.13+rig.z;
        vec3 q = about(at-rig.xyz,b);
        q.xy = mat2(cos(a),sin(a),-sin(a),cos(a))*q.xy;
        n = about(n,b);
        n.xy = mat2(cos(a),sin(a),-sin(a),cos(a))*n.xy;
        at = rig.xyz+q+vec3(.05,.07,.06)*sin(time*vec3(.17,.23,.13)+rig.z);
      }
      ${SIGHT}
      gl_Position = projectionMatrix*m*vec4(at,1.);
    }`,
  fragmentShader: LIGHT + `
    varying vec4 coat;
    varying vec3 at, n, eye;
    varying vec2 trim;

    vec3 glowing(int f) {
      vec3 c = coat.rgb;
      float t = still ? 0. : time;
      #ifdef FARADAY
      // Accents, tank gauges and instruments run on the battery until the mains return. Doors keep their full signal.
      float on = mains(at.z);
      if (f == ${FINISH.battery}) return c*(.04+2.4*mood.x*(1.-on));
      if (f == ${FINISH.lamp}) return at.z < ${num(GATE)} ? car()*2.3*max(on,.5) : c*mix(vec3(1.,.74,.48),vec3(1.),smoothstep(.42,1.,on))*2.3*max(on,.012);
      if (f == ${FINISH.glow}) return c*1.25*mix(.26,1.,on);
      if (f == ${FINISH.runway}) return mix(mix(c,vec3(1.,.42,.1),.75*(1.-on)),GO,supply.w)*(still ? .9 : .32+1.35*pow(.5+.5*sin(at.z*1.9+(supply.w > .5 ? -3.8 : 3.8)*t),4.))*abs(1.-2.*supply.w);
      if (f == ${FINISH.arc}) return vec3(.3,.12,.05)*supply.z+vec3(5.,7.,9.)*arc*supply.z;
      if (f == ${FINISH.level}) c *= mix(.5,1.,on);
      if (f == ${FINISH.screen}) c *= mix(.13,1.,on);
      #endif
      if (f == ${FINISH.lamp}) return (at.z < ${num(GATE)} ? car() : c)*2.3;
      if (f == ${FINISH.glow}) return c*1.25;
      if (f <= ${FINISH.rim}) return signals[f-${FINISH.hatch}]*1.8;
      if (f == ${FINISH.runway}) return c*(still ? .9 : .32+1.35*pow(.5+.5*sin(at.z*1.9+t*3.8),4.));
      if (f == ${FINISH.arc}) return vec3(.3,.12,.05)+vec3(5.,7.,9.)*arc;
      if (f == ${FINISH.beacon}) return c*(.25+2.6*beacon);
      if (f == ${FINISH.level}) {
        float full = .72+.12*sin(at.z*2.3), line = fwidth(trim.y)+.004;
        return c*(.05+1.3*(1.-smoothstep(full-line,full+line,trim.y)));
      }
      if (f == ${FINISH.progress}) {
        float along = (-20.76-at.z)/3.48, head = exp(-90.*abs(along-gravity))*sin(3.1416*gravity);
        return car()*(.07+1.35*(1.-smoothstep(gravity-.004,gravity+.004,along))+2.*head);
      }
      if (f == ${FINISH.shaft}) return car()*(.05+2.1*sin(3.1416*gravity)*passing(at.y));
      // Instruments: a heading, moving bars and a trace
      float seed = floor(at.z*1.3)+floor(at.x*.7), aa = fwidth(trim.y)+.002, lane = floor(trim.y*9.);
      float text_ = step(.87,trim.y)*step(trim.y,.94)*step(.05,trim.x)*step(trim.x,.3+.25*hash(vec2(seed,1.)));
      float fill_ = .1+.26*(.5+.5*sin(t*(.2+.3*hash(vec2(lane,seed)))+lane*2.1));
      float bars = step(abs(fract(trim.y*9.)-.5),.24)*step(.05,trim.x)*step(trim.x,.05+fill_)*step(lane,6.)*step(1.,lane);
      float wave = .44+.17*sin(trim.x*21.-t*1.1)*sin(trim.x*8.+seed);
      float trace = (1.-smoothstep(.006,.006+aa*1.5,abs(trim.y-wave)))*step(.5,trim.x)*step(trim.x,.95);
      float grid = (1.-smoothstep(.3,1.,aa*60.))*step(.5,trim.x)*step(trim.x,.95)*step(.1,trim.y)*step(trim.y,.8)*(step(.94,fract(trim.x*14.))+step(.94,fract(trim.y*9.)));
      return c*(.045+.8*text_+.6*bars+1.5*trace+.1*grid);
    }

    void main() {
      int f = int(floor(coat.a+.5));
      if (f > 0) {
        gl_FragColor = vec4(glowing(f),1.);
        return;
      }
      vec3 N = normalize(n), V = normalize(eye-at), base = coat.rgb;
      float polish = .1+.45*max(base.r,max(base.g,base.b)), bevel = 0.;
      if (f == ${FINISH.plate} || f == ${FINISH.deck}) {
        // Panels are laid out in metres, so one large face reads as many. Lines go before they get too fine to draw.
        bool walked = f == ${FINISH.deck};
        vec2 size = walked ? vec2(.72,.72) : vec2(1.45,1.29);
        vec2 q = (abs(N.y) > .6 ? at.xz : abs(N.x) > .6 ? at.zy : at.xy)/size, aa = fwidth(q)+1e-4;
        vec2 e = abs(fract(q)-.5);
        float shown = 1.-smoothstep(.12,.4,max(aa.x,aa.y));
        base *= .88+.22*hash(floor(q));
        base *= 1.-.6*shown*max(smoothstep(.488-aa.x,.494,e.x),smoothstep(.488-aa.y,.494,e.y));
        float bolt = length((e-vec2(.455,.44))*size);
        base *= 1.-.45*shown*smoothstep(.014,.008,bolt)*(1.-smoothstep(.01,.05,aa.x));
        if (walked) {
          // Raised treads, and a magnet for the crew's boots in the middle of every tile
          vec2 r = mat2(.7071,.7071,-.7071,.7071)*at.xz*15., cell = floor(r);
          float fine = 1.-smoothstep(.2,.7,max(fwidth(r.x),fwidth(r.y)));
          r = fract(r)-.5;
          if (mod(cell.x+cell.y,2.) < 1.) r = r.yx;
          float magnet = length((fract(q)-.5)*size), rim = fwidth(magnet)+.002;
          float disc = 1.-smoothstep(.075,.075+rim,magnet);
          base = base*(1.9+.8*fine*(1.-disc)*(1.-smoothstep(.12,.22,length(r*vec2(.42,1.7)))));
          base = mix(base,vec3(.10,.13,.17),.5*disc*smoothstep(.0,rim,abs(magnet-.055)-.004));
          polish = .3+.25*hash(floor(q)+7.);
        }
      } else if (f == ${FINISH.ribbed}) {
        float w = at.z*78.5, slope = (1.-smoothstep(.5,2.2,fwidth(w)))*.7;
        N = normalize(N+vec3(0.,0.,cos(w)*slope));
        base *= 1.3+.3*sin(w)*slope;
      } else if (f == ${FINISH.glass}) {
        base = vec3(.006,.012,.02);
        polish = 1.5;
      } else {
        vec2 rim = min(trim,1.-trim)/max(fwidth(trim),vec2(1e-4));
        bevel = 1.-smoothstep(.15,1.7,min(rim.x,rim.y));
        if (f == ${FINISH.quilt}) {
          vec2 inset = abs(abs(trim-.5)-.44);
          base *= 1.12-.42*(1.-smoothstep(.004,.012,min(inset.x,inset.y)));
          polish = .06;
        } else if (f == ${FINISH.hazard}) {
          float band = (at.x+at.y+at.z)*6., aa = max(fwidth(band),.001);
          float stripe = smoothstep(.25-aa,.25+aa,abs(fract(band)-.5));
          base = mix(vec3(.012,.014,.018),vec3(.78,.36,.04),mix(stripe,.5,smoothstep(.3,.9,aa)));
        }
      }
      vec3 shine;
      float edge = pow(1.-max(0.,dot(N,V)),4.);
      vec3 light = illuminate(at,N,reflect(-V,N),edge,shine);
      vec3 color = base*light + polish*shine + bevel*(.014+.05*base)*light;
      if (f == ${FINISH.glass}) color += vec3(.05,.16,.24)*(.12+edge);
      // Corners and the foot of everything that stands on the deck stay dark.
      bool port = at.z < ${num(HATCH)} && at.z > ${num(GATE)};
      float low = at.y-${num(FLOOR)}, corner = low;
      if (abs(N.y) > .6) corner = port ? min(${num(HALF)}-abs(at.x),min(at.z+20.42,-7.6-at.z))+.1 : at.z > ${num(HATCH)} ? 1.15-abs(at.x) : at.z > ${num(RIM)} ? 1.6-abs(at.x) : 1.;
      else corner = min(low,(port ? ${num(ROOF)} : 2.)-at.y+.15);
      color *= .48+.52*smoothstep(0.,port ? .62 : .36,corner);
      if (port && low < .02) color *= 1.-.4*exp(-22.*pow(abs(at.x)-3.67,2.));
      gl_FragColor = vec4(color,1.);
    }`,
})

/** Signs over the same rooms. Every map uses this one program. */
const print = (uniforms: Uniforms, map: CanvasTexture, faulty = false, worn = 0) => paint({
  uniforms: { ...uniforms, map: { value: map }, worn: { value: worn } }, ...variant(faulty),
  transparent: true, depthWrite: false,
  vertexShader: `
    attribute float level;
    varying vec3 at, n, eye;
    varying vec2 trim;
    varying float glow;
    void main() {
      at = position;
      n = normal;
      trim = uv;
      glow = level;
      ${SIGHT}
      gl_Position = projectionMatrix*m*vec4(at,1.);
    }`,
  fragmentShader: LIGHT + `
    uniform sampler2D map;
    #ifdef FARADAY
    uniform float worn;
    #endif
    varying vec3 at, n, eye;
    varying vec2 trim;
    varying float glow;
    void main() {
      vec4 mark = texture2D(map,trim);
      if (mark.a < .004) discard;
      if (glow > .01) {
        mark.rgb *= glow;
        #ifdef FARADAY
        // Signs live on the battery, less a few cells that have failed.
        float on = mains(at.z);
        mark.rgb *= mix(.62,1.,on)*(1.-.8*worn*(1.-supply.z)*step(.9,hash(floor(trim*vec2(64.,38.)))));
        #endif
      } else {
        vec3 shine, N = normalize(n), V = normalize(eye-at);
        mark.rgb *= illuminate(at,N,reflect(-V,N),0.,shine)*.9;
      }
      gl_FragColor = mark;
    }`,
})

const haze = (uniforms: Uniforms, faulty = false) => paint({
  ...additive,
  uniforms, ...variant(faulty),
  vertexShader: MOTION + `
    #ifdef FARADAY
    ${BATTERIES}
    #endif
    uniform float arc, beacon;
    attribute vec4 tint;
    attribute float span;
    varying vec3 c;
    varying vec2 p;
    void main() {
      int kind = int(tint.a+.5);
      vec3 at = position;
      float level = .3;
      if (kind == ${GLOW.weld}) {
        at = swung(at);
        level = arc;
      } else if (kind == ${GLOW.beacon}) {
        at.z += crane;
        level = .5*beacon;
      } else if (kind == ${GLOW.dust} && !still) at += vec3(.22,.3,.26)*sin(time*vec3(.05,.037,.043)+position.zxy*2.3);
      vec4 v = modelViewMatrix*vec4(at,1.);
      float metre = length(modelViewMatrix[0].xyz), far = -v.z/metre;
      // Dust never drifts into the eye.
      if (kind == ${GLOW.dust}) level = .5*smoothstep(.5,1.4,far)*(1.-smoothstep(6.,11.,far));
      c = tint.rgb*level;
      #ifdef FARADAY
      // The welder and the crane wait for the orbit, and the dust catches the red.
      float on = mains(at.z);
      if (kind == ${GLOW.dust}) c *= mix(vec3(.8,.3,.32),vec3(1.),on);
      else if (kind == ${GLOW.weld}) c *= supply.z;
      else c *= on;
      #endif
      p = uv*2.-1.;
      v.xy += p*.5*span*metre;
      gl_Position = projectionMatrix*v;
    }`,
  fragmentShader: `
    varying vec3 c;
    varying vec2 p;
    void main() {
      float r = dot(p,p);
      if (r > 1.) discard;
      gl_FragColor = vec4(c*(exp(-5.5*r)-.004)*(1.-r),1.);
    }`,
})

// ——— Together ———

const IDLE = new Color(.2, .62, 1), MOVING = new Color(1, .42, .07), OPEN = new Color(.14, .95, .46), LOCKED = new Color(1, .05, .03)
/** What the point light in the docks burns with: the welder, or Faraday's cabinet. */
const WELDING = new Color(.5, .74, 1), BURNING = new Color(1, .4, .1)
/** In the wheel, 47 m from an axis that turns once every 72 s. */
const RADIUS = 47, WEIGHT = .0365

function board(renderer: WebGLRenderer, width: number, height: number) {
  const face = new Board(renderer, width, height, 1), map = face.mesh.material.map as CanvasTexture
  map.colorSpace = SRGBColorSpace
  return { face, map }
}

/** The docking tube, the spaceport and the lift, in airlock coordinates. The habitat begins past the far doors. */
export function* spine(renderer: WebGLRenderer, crisis: Crisis) {
  const doors = vec(0, 0, 0), signals = [IDLE.clone(), IDLE.clone(), IDLE.clone()]
  const uniforms = {
    doors: { value: doors }, signals: { value: signals }, arcAt: { value: WELD.clone() }, still: { value: false },
    time: { value: 0 }, gravity: { value: 0 }, arc: { value: 0 }, beacon: { value: 0 }, crane: { value: 0 }, swing: { value: 0 },
    ...crisis.uniforms, arcTint: { value: WELDING.clone() },
  }
  const text = yield* lettering()
  const signs = text.printer()
  yield
  renderer.initTexture(text.map)
  yield
  const names = board(renderer, 1024, 200), status = board(renderer, 1024, 256)
  const material = solid(uniforms)
  let k = kit()
  gangway(k, signs)
  const tube = new Mesh(k.geometry(), material)
  yield
  k = kit()
  hall(k, signs)
  yield
  for (const s of SIDES) counter(k, signs, s)
  hangar(k, signs)
  yield
  depot(k, signs)
  workshop(k)
  yield
  const port = new Mesh(k.geometry(), material)
  yield
  k = kit()
  lift(k)
  const car = new Mesh(k.geometry(), material)
  yield
  const labels = new Mesh(signs.geometry(), print(uniforms, text.map))
  const plates = new Mesh(mergeGeometries([
    quad(vec(0, 1.765, -7.27), AFT, 1.3, 1.3 * 200 / 1024),
    quad(vec(-5.566, 1.78, -10.65), vec(1, 0, 0), 2.4, 2.4 * 200 / 1024),
  ]), print(uniforms, names.map))
  const screens = new Mesh(mergeGeometries([
    quad(vec(0, 1.985, -20.195), AFT, 2.48, .62),
    quad(vec(0, 1.735, -20.71), FORE, 1.66, .415),
    quad(vec(0, 1.735, -24.29), AFT, 1.66, .415),
    quad(vec(0, 1.93, -24.745), FORE, 2.04, .51),
  ]), print(uniforms, status.map))
  const air = new Mesh(motes(), haze(uniforms))
  air.frustumCulled = false // its corners only spread in the shader
  air.renderOrder = 8
  const root = new Group()
  root.add(tube, port, car, labels, plates, screens, air)

  let last = -1, outward = true, riding = false
  let refit: ((faulty: boolean) => void) | undefined, suds: Mesh | undefined

  /** Faraday's damage and its darker copies of the materials. */
  function* damage() {
    const ordinary = [material, labels.material, plates.material, screens.material, air.material] as const
    const faulty = [solid(uniforms, true), print(uniforms, text.map, true, 1), print(uniforms, names.map, true, 1), print(uniforms, status.map, true), haze(uniforms, true)] as const
    let k = kit()
    dockDamage(k)
    const wreckage = new Mesh(k.geometry(), faulty[0])
    yield
    k = kit()
    foam(k)
    suds = new Mesh(k.geometry(), faulty[0])
    wreckage.visible = false
    root.add(wreckage)
    port.add(suds)
    refit = on => {
      const [walls, ...rest] = on ? faulty : ordinary
      tube.material = port.material = car.material = walls
      ;[labels, plates, screens, air].forEach((mesh, i) => { mesh.material = rest[i]! })
      wreckage.visible = crisis.active && tube.visible
    }
    return [...faulty]
  }

  function write(v: Interior) {
    const { station: s, ship } = v, { face } = status, moving = s.transit > 0
    const name = ship.moored?.name, dead = crisis.active && !ship.missions.light.power
    // Faraday's wheel runs down before the end.
    const spin = crisis.active && ship.missions.light.blackout ? 0 : WEIGHT
    if (name) names.face.write(name, c => {
      c.fillStyle = '#eefaff'
      c.font = "750 124px 'Ysabeau Office Variable', sans-serif"
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(name + ' station', 512, 106, 1000)
    })
    // Steps of five per cent spare the display a texture upload every frame. The lights along the wall move smoothly.
    const trip = Math.round(s.gravity * 20) / 20, seconds = Math.ceil(s.transit)
    face.write([moving, outward, trip, seconds, dead, spin].join(), c => {
      const tint = dead ? '#ff7058' : moving ? '#ffb970' : '#8df3c1', y = 190, from = 212, to = 774, at = from + (to - from) * trip
      c.fillStyle = '#071523'
      c.fillRect(0, 0, face.width, face.height)
      c.fillStyle = tint
      c.fillRect(0, 0, 14, face.height)
      face.line(moving ? outward ? 'To habitat' : 'To docks' : dead ? 'No power' : trip < .5 ? 'At docks' : 'At habitat', 46, 74, 94, tint, 480)
      face.line((spin * trip).toFixed(3) + ' g', 560, 60, 68, '#f2fbff', 220)
      face.line(Math.round(RADIUS * trip) + ' m from axis', 560, 118, 38, '#9fb9cb', 250)
      c.textAlign = 'right'
      face.line(moving ? seconds + ' s' : 'Lift', 984, 74, 82, moving ? tint : '#8ee2ff', 150)
      face.line('Habitat', 984, y, 50, '#f2fbff', 166)
      c.textAlign = 'left'
      face.line('Docks', 46, y, 50, '#f2fbff', 130)
      c.fillStyle = '#29425a'
      c.fillRect(from, y - 5, to - from, 10)
      c.fillStyle = tint
      c.fillRect(from, y - 5, at - from, 10)
      if (moving) for (let x = from + 60; x < to; x += 70) {
        const way = outward ? 1 : -1
        c.beginPath()
        c.moveTo(x + way * 13, y)
        c.lineTo(x - way * 9, y - 17)
        c.lineTo(x - way * 9, y + 17)
        c.fill()
      }
      c.fillStyle = '#f2fbff'
      c.beginPath()
      c.arc(at, y, 19, 0, 7)
      c.fill()
    })
  }

  function update(v: Interior, time: number) {
    const { station: s, position: { z } } = v, first = last < 0 || time < last, dt = first ? 0 : clamp(time - last, 0, .1)
    last = time
    // A trip starts from whichever end the car is at.
    if (s.transit > 0 && !riding) outward = s.gravity < .5
    riding = s.transit > 0

    // Leave out whatever is behind closed doors. The car stays, whichever end of the station is outside.
    const docks = !s.habitat && (z > GATE || s.gate > 0), through = z < HATCH || s.door > 0
    tube.visible = labels.visible = plates.visible = docks
    port.visible = air.visible = docks && through
    car.visible = screens.visible = s.habitat || through

    const still = lessMotion.matches, u = uniforms
    ;[s.door, s.gate, s.rim].forEach((open, i) => {
      doors.setComponent(i, smootherstep(open, 0, 1))
      const goal = i === 1 && crisis.active && !v.ship.missions.light.power ? LOCKED : open === 1 ? OPEN : open || i && riding ? MOVING : IDLE
      if (first) signals[i]!.copy(goal)
      else signals[i]!.lerp(goal, 1 - Math.exp(-8 * dt))
    })
    // Machinery on Faraday stands idle until its orbit is safe.
    const { active, uniforms: { supply, harm } } = crisis, work = active ? supply.value.z : 1
    refit?.(active && !crisis.settled)
    if (suds) suds.visible = active && !v.ship.missions.light.burning
    u.time.value = time
    u.still.value = still
    u.gravity.value = s.gravity
    u.crane.value = still ? 0 : work * 1.2 * Math.sin(time * .11)
    u.swing.value = still ? 0 : work * .22 * Math.sin(time * .23)
    u.beacon.value = work * (still ? .5 : Math.pow(.5 + .5 * Math.sin(time * 2.6), 3))
    // Long beads with a rest between them, and only a faint shimmer on top.
    const bead = time % 6.4, burning = still ? 0 : smoothstep(bead, .3, .5) * (1 - smoothstep(bead, 3.6, 3.8))
    u.arc.value = damp(u.arc.value, burning * (.9 + .1 * Math.sin(time * 11) * Math.sin(time * 7.3)), 30, dt)
    u.arcAt.value.copy(WELD).sub(ARM).applyAxisAngle(UP, u.swing.value).add(ARM)
    u.arcTint.value.copy(WELDING)
    if (active && !crisis.settled) {
      // The cabinet fire takes over the point light. It wavers slowly and never flashes.
      const waver = still ? 1 : 1 + .1 * Math.sin(time * 5.1) * Math.sin(time * 3.7 + 1) + .07 * Math.sin(time * 2.3)
      u.arc.value = harm.value.x * 1.35 * waver
      u.arcAt.value.copy(FIRE)
      u.arcTint.value.copy(BURNING)
    }
    blend(air.material, exposure.value >= 0)
    if (screens.visible || plates.visible) write(v)
  }
  return { root, damage, update }
}
