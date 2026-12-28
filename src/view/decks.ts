import { CylinderGeometry, Group, Mesh, SRGBColorSpace, TorusGeometry, type Material, type WebGLRenderer } from 'three'
import { DECKS, DOOR, LIFT, LIFT_PANEL, type Interior } from '../sim/interior.ts'
import { Board } from '../ui/board.ts'
import { parts } from './hull.ts'
import { develops } from './paint.ts'

const navy = 0x152338, ink = 0x0d1523, pad = 0x283646, slate = 0x394857, steel = 0x728396, pearl = 0xc3cbd2
const bronze = 0xae6332, gold = 0xdd9c5d, cyan = 0x48ceff, ember = 0xff9942, white = 0xfff0ce

function door(side: number) {
  const { box, geometry } = parts()
  box(slate, side * 0.435, -0.19, 0, 0.871, 2.14, 0.096)
  for (const face of [-1, 1]) {
    box(ink, side * 0.407, -0.18, face * 0.051, 0.72, 1.998, 0.025)
    box(steel, side * 0.431, -0.18, face * 0.067, 0.642, 1.91, 0.022)
    box(pad, side * 0.428, -0.238, face * 0.081, 0.59, 1.586, 0.014)
    box(cyan, side * 0.032, -0.18, face * 0.069, 0.011, 1.83, 0.017)
    for (let i = 0; i < 5; i++) box(bronze, side * (0.201 + i * 0.102), -1.06, face * 0.084, 0.051, 0.094, 0.016, side * -0.44)
    for (const y of [-0.08, 0.06]) box(white, side * 0.332, y, face * 0.093, 0.183, 0.018, 0.012, side * (y < 0 ? 0.82 : -0.82))
  }
  return geometry()
}

function passage() {
  const { box, geometry } = parts()
  box(ink, 0, -1.31, 5.745, 3.2, 0.11, 6.46)
  box(navy, 0, 1.07, 5.72, 3.2, 0.13, 6.49)
  box(pad, 0, -0.1, 8.992, 3.2, 2.35, 0.14)
  box(ink, 0, 0.1, 8.89, 1.402, 1.204, 0.129)
  for (const s of [-1, 1]) {
    box(steel, s * 0.69, 0.1, 8.821, 0.034, 1.126, 0.017)
    box(navy, s * 1.317, -0.12, 4.52, 0.13, 2.33, 3.81)
    box(slate, s * 1.526, -0.12, 7.72, 0.17, 2.4, 2.7)
    box(steel, s * 1.437, -0.602, 7.68, 0.092, 0.067, 2.39)
    box(cyan, s * 1.382, -0.597, 7.68, 0.018, 0.022, 2.32)
    for (const z of [DOOR, LIFT]) {
      box(navy, s * 1.229, -0.16, z + 0.147, 0.765, 2.22, 0.107)
      box(navy, s * 1.229, -0.16, z - 0.129, 0.765, 2.22, 0.074)
      box(steel, s * 0.88, -0.14, z, 0.084, 2.21, 0.363)
      box(white, s * 0.831, -0.15, z, 0.014, 1.947, 0.046)
      box(gold, s * 0.461, -1.245, z, 0.902, 0.017, 0.142)
    }
    for (let i = 0; i < 5; i++) {
      const z = 3.076 + i * 0.714
      box(slate, s * 1.249, -0.128, z, 0.142, 2.23, 0.68)
      box(pad, s * 1.165, -0.123, z, 0.047, 1.82, 0.591)
      box(steel, s * 1.174, 0.781, z, 0.34, 0.072, 0.62, s * 0.86)
      box(white, s * 0.869, 0.993, z, 0.063, 0.03, 0.6)
      box(navy, s * 0.52, -1.253, z, 1, 0.028, 0.684)
      box(cyan, s * 0.802, -1.235, z, 0.023, 0.01, 0.67)
      box(bronze, s * 1.139, -0.77, z, 0.062, 0.168, 0.654)
      box(steel, s * 1.116, 0.363, z, 0.037, 0.52, 0.429)
      for (let j = 0; j < 4; j++) box(ink, s * 1.095, 0.201 + j * 0.1, z, 0.012, 0.047, 0.343)
    }
    box(gold, s * 1.055, -0.463, 4.506, 0.056, 0.06, 3.409)
    box(cyan, s * 1.223, -1.236, 7.657, 0.03, 0.016, 2.239)
    box(white, s * 1.317, 0.981, 7.657, 0.085, 0.023, 2.239)
    for (let j = 0; j < 3; j++) {
      const z = 6.858 + 0.814 * j
      box(pad, s * 1.421, 0.078, z, 0.061, 1.947, 0.778)
      box(pearl, s * 1.383, 0.181, z, 0.024, 1.116, 0.62)
      box(ember, s * 1.362, 0.191, z + 0.29, 0.02, 0.255, 0.018)
    }
  }
  for (const z of [DOOR, LIFT]) {
    box(slate, 0, 0.958, z, 3.1, 0.235, 0.414)
    box(white, 0, 0.831, z, 1.612, 0.021, 0.134)
  }
  return geometry()
}

/** Forward-facing half dome with uninterrupted views between the ribs. */
function observation() {
  const { box, add, geometry } = parts()
  const arc = (r: number, y: number, size: number, color: number) =>
    add(new TorusGeometry(r, size, 6, 48, Math.PI).rotateX(-Math.PI / 2).translate(0, y, 0), color)
  add(new CylinderGeometry(5.39, 5.4, 0.22, 64, 1, false, Math.PI / 2, Math.PI).translate(0, -1.36, 0), navy)
  box(navy, 0, -1.36, 1.303, 10.77, 0.22, 2.622)
  for (const r of [1.73, 1.91, 3.12, 4.46, 5]) arc(r, -1.25, 0.017, r === 4.46 ? cyan : bronze)
  for (let i = -8; i <= 8; i++) {
    const a = i * Math.PI / 16, x = Math.sin(a), z = -Math.cos(a)
    box(slate, 3.34 * x, -1.257, 3.34 * z, 0.032, 0.019, 3.021, 0, 0, -a)
    if (i % 2 || !i) continue
    box(slate, x * 5.228, 0.417, z * 5.228, 0.104, 3.33, 0.216, 0, 0, -a)
    box(gold, x * 5.112, 0.417, z * 5.112, 0.031, 3.33, 0.018, 0, 0, -a)
    box(steel, x * 4.978, -0.853, z * 4.978, 0.053, 0.778, 0.066, 0, 0, -a)
    box(steel, x * 2.627, 2.024, z * 2.627, 0.078, 0.127, 5.23, 0, 0, -a)
    box(white, x * 3.186, 1.957, z * 3.186, 0.016, 0.009, 1.146, 0, 0, -a)
  }
  arc(4.978, -0.498, 0.043, gold)
  arc(4.978, -0.56, 0.009, white)
  arc(5.256, -1.124, 0.188, pad)
  arc(5.207, 2.03, 0.166, slate)
  arc(4.764, 2.03, 0.025, cyan)
  arc(1.879, 2.03, 0.048, bronze)
  box(ink, 0, 2.097, 1.329, 10.818, 0.15, 2.68)
  box(slate, 0, 1.459, 2.649, 10.814, 1.282, 0.135)
  for (const s of [-1, 1]) {
    box(slate, s * 3.129, -0.137, 2.65, 4.545, 2.22, 0.119)
    box(navy, 5.347 * s, 0.407, 1.355, 0.114, 3.36, 2.7)
    box(steel, 0.899 * s, -0.168, 2.433, 0.149, 2.189, 0.26)
    box(ember, 0.899 * s, -0.168, 2.29, 0.034, 1.777, 0.035)
    box(white, 3.093 * s, 0.758, 2.424, 3.871, 0.039, 0.045)
    for (let i = 0; i < 7; i++) {
      box(pad, (1.477 + i * 0.552) * s, -0.284, 2.501, 0.498, 1.745, 0.132)
      box(gold, (1.477 + i * 0.552) * s, -0.314, 2.426, 0.021, 1.276, 0.027)
    }
  }
  return geometry()
}

export function screen(renderer: WebGLRenderer, w: number, h: number, size: number) {
  const panel = new Board(renderer, w, h, size)
  const { material } = panel.mesh
  material.map!.colorSpace = SRGBColorSpace
  material.onBeforeCompile = develops
  material.transparent = false
  material.depthTest = material.depthWrite = true
  return panel
}

function doors(material: Material, z: number) {
  const root = new Group()
  const pair = [-1, 1].map(s => new Mesh(door(s), material))
  root.add(...pair)
  root.position.z = z
  return { root, slide(value: number) { pair[0]!.position.x = -value * 0.88; pair[1]!.position.x = value * 0.88 } }
}

export function decks(renderer: WebGLRenderer, material: Material) {
  const root = new Group(), hatch = doors(material, DOOR)
  root.add(hatch.root)
  function build() {
    const hall = new Mesh(passage(), material), dome = new Mesh(observation(), material), lift = doors(material, LIFT)
    const b = LIFT_PANEL, stop = screen(renderer, 620, 520, b.width)
    stop.mesh.position.set(0, b.y, b.z)
    stop.mesh.rotation.y = Math.PI
    root.add(hall, lift.root, stop.mesh, dome)
    return { hall, dome, lift, stop }
  }
  let rooms: ReturnType<typeof build> | undefined
  function update(visitor?: Interior) {
    hatch.slide(visitor?.door ?? 0)
    if (!visitor && !rooms) return
    const { hall, dome, lift, stop } = rooms ??= build()
    hall.visible = lift.root.visible = !!visitor && (visitor.position.z > DOOR || visitor.door > 0)
    stop.mesh.visible = hall.visible && (!!visitor?.gate || !!visitor?.inLift)
    dome.visible = visitor?.deck === 'Observation' && (visitor.position.z < DOOR || visitor.door > 0)
    if (!visitor) return
    lift.slide(visitor.gate)
    if (!stop.mesh.visible) return
    const { deck, destination } = visitor
    const label = destination ? 'Travel to ' + destination : deck
    stop.write(label, c => {
      c.fillStyle = '#071523'
      c.fillRect(0, 0, 620, 520)
      stop.line('ASTERIA   /   LIFT', 28, 48, 31, '#8ee2ff', 255)
      c.textAlign = 'right'
      stop.line(label, 582, 48, 29, '#ffb970', 269)
      c.textAlign = 'left'
      DECKS.forEach((name, i) => {
        const y = LIFT_PANEL.top * 500 + i * LIFT_PANEL.row * 500, here = name === deck
        c.fillStyle = here ? '#185064' : '#112a40'
        c.fillRect(23, y, 574, 85)
        stop.line('0' + (i + 1), 50, y + 39, 32, here ? '#8ee2ff' : '#a6bace')
        stop.line(name, 141, y + 39, 40, '#edfbff')
        stop.line(here ? 'Here' : '→', 505, y + 40, 30, here ? '#99f7c3' : '#ffb970')
      })
    })
  }
  return { root, update }
}
