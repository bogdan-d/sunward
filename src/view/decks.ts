import { CylinderGeometry, Group, Mesh, SRGBColorSpace, TorusGeometry, type Material, type ShaderMaterial, type WebGLRenderer } from 'three'
import { BAY, CONSOLE, DECKS, DIAGNOSTIC_PANEL, DOOR, HANGAR, LIFT, LIFT_PANEL, POWER, type Interior } from '../sim/interior.ts'
import { percent } from '../sim/systems.ts'
import { Board } from '../ui/board.ts'
import { airlock } from './airlock.ts'
import { kestrel, parts, undercarriage } from './hull.ts'
import { scienceLab } from './science-lab.ts'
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
  box(ink, 0, LIFT_PANEL.y, 8.89, 1.402, LIFT_PANEL.height + 0.164, 0.129)
  for (const s of [-1, 1]) {
    box(steel, s * 0.69, LIFT_PANEL.y, 8.821, 0.034, LIFT_PANEL.height + 0.086, 0.017)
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

/** Shared pressure bulkhead and light strips around the service decks. */
function serviceDeck(width: number, front: number, ceiling: number, panelX = 0) {
  const frame = parts(), { box } = frame
  const depth = DOOR - front, mid = (front + DOOR) / 2
  box(ink, 0, -1.32, mid, width * 2, 0.14, depth)
  box(navy, 0, ceiling + 0.07, mid, width * 2, 0.14, depth)
  box(slate, 0, (ceiling + 0.84) / 2, DOOR, width * 2, ceiling - 0.84, 0.2)
  for (const s of [-1, 1]) {
    box(pad, s * (width + 0.85) / 2, -0.2, DOOR, width - 0.85, 2.1, 0.18)
    box(steel, s * 0.927, -0.204, DOOR - 0.143, 0.16, 2.19, 0.21)
    box(white, s * 0.87, -0.211, DOOR - 0.257, 0.022, 1.99, 0.025)
    box(steel, s * width, (ceiling - 1.25) / 2, mid, 0.24, ceiling + 1.25, depth)
    box(cyan, s * 0.824, -1.237, mid, 0.029, 0.013, depth)
    box(gold, s * (width - 0.54), -1.244, mid, 0.057, 0.02, depth)
    for (let i = 0; i < 10; i++) {
      const z = front + depth * (i + 0.5) / 10
      if (s > 0) box(pad, 0, -1.254, z, width * 2 - 0.23, 0.033, depth / 10 - 0.021)
      box(navy, s * (width - 0.16), -0.028, z, 0.164, 2.24, depth / 10 - 0.04)
      box(slate, s * (width - 0.17), 1.13, z, 0.59, 0.41, depth / 10 - 0.04, s * -0.53)
      box(white, s * (width - 0.512), 1.035, z, 0.06, 0.051, depth / 10 - 0.112)
      box(bronze, s * (width - 0.249), -0.179, z, 0.06, 0.043, depth / 10 - 0.1)
    }
  }
  for (const x of panelX ? [panelX] : [0, DIAGNOSTIC_PANEL.x]) {
    box(steel, x, -0.817, CONSOLE.z - 0.14, 0.466, 0.87, 0.27)
    box(ink, x, CONSOLE.y, CONSOLE.z - 0.09, 1.422, 1.171, 0.163)
    for (const s of [-1, 1]) box(gold, x + s * 0.672, CONSOLE.y, CONSOLE.z, 0.031, 1.124, 0.03)
  }
  return frame
}

function machinery() {
  const { box, add, geometry } = serviceDeck(3.47, -6.25, 2.87)
  box(navy, 0, 0.82, -6.25, 7, 4.14, 0.23)
  const core = -4.13
  const column = (x: number, y: number, z: number, radius: number, h: number, c: number) =>
    add(new CylinderGeometry(radius, radius, h, 32).translate(x, y, z), c)
  column(0, 0.8, core, 0.488, 4.12, cyan)
  for (const s of [-1, 1]) {
    box(steel, s * 1.963, -0.508, -1.84, 2.556, 0.092, 0.079)
    box(ember, s * 1.963, -0.569, -1.84, 2.55, 0.013, 0.021)
    for (let i = 0; i < 4; i++) {
      box(slate, s * (0.734 + 0.743 * i), -0.889, -1.84, 0.058, 0.723, 0.058)
      const x = s * (1.953 + i * 0.3)
      column(x, 0.8, -4.95, 0.114, 4.12, i === 2 ? bronze : slate)
      for (let j = 0; j < 5; j++) column(x, -0.8 + j * 0.781, -4.95, 0.14, 0.082, j === i ? white : steel)
    }
    for (const y of [-0.872, 2.44]) {
      box(gold, 1.9 * s, y, core, 2.95, 0.126, 0.507)
      box(ember, 1.9 * s, y, core + 0.258, 2.95, 0.033, 0.013)
    }
    for (let i = 0; i < 6; i++) {
      column(0, 0.75 + s * (0.468 + i * 0.277), core, 0.949 + 0.061 * i, 0.175, i === 4 ? bronze : slate)
      column(0, 0.75 + s * (0.52 + i * 0.277), core, 0.959 + 0.061 * i, 0.012, i % 2 ? white : gold)
    }
  }
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6
    column(0.65 * Math.cos(a), 0.817, core + 0.65 * Math.sin(a), 0.055, 4.11, bronze)
  }
  return geometry()
}

function rotor() {
  const { add, geometry } = parts()
  for (let i = 0; i < 3; i++) {
    const g = new TorusGeometry(0.95, 0.039, 6, 48, 1.79)
    add(g.rotateX(-Math.PI / 2).rotateY(2 * Math.PI * i / 3), i ? cyan : ember)
  }
  return geometry()
}

function bay(material: Material) {
  const { box, add, geometry } = serviceDeck(7.5, -17, 4.68, HANGAR.x)
  const lights = parts(), screen = parts()
  for (const s of [-1, 1]) {
    box(steel, s * 5.85, 1.7, -17, 3.34, 6, 0.26)
    box(ember, s * 4.23, 1.46, -16.845, 0.048, 5.19, 0.075)
    box(slate, s * 4.536, -0.624, -7.613, 0.072, 0.083, 12.26)
    box(white, s * 4.536, -0.674, -7.613, 0.018, 0.014, 12.26)
    box(slate, s * 2.273, -0.624, -1.5, 4.56, 0.083, 0.072)
    box(steel, s * 5.99, -0.624, -13.718, 2.94, 0.079, 0.064)
    box(cyan, s * 3.844, -1.226, -9.276, 0.047, 0.022, 15.1)
    for (let j = 0; j < 5; j++) box(slate, s * (0.25 + 1.04 * j), -0.928, -1.5, 0.049, 0.62, 0.045)
    for (let j = 0; j < 11; j++) {
      const z = -1.59 - 1.21 * j
      box(slate, s * 4.536, -0.926, z, 0.062, 0.659, 0.076)
      box(gold, s * 4.177, -1.224, z, 0.349, 0.026, 0.107, 0, 0, s * 0.43)
      box(steel, s * 5.414, 4.432, z, 0.34, 0.25, 0.875)
      lights.box(white, s * 5.414, 4.277, z, 0.228, 0.082, 0.734)
    }
    for (let j = 0; j < 5; j++) {
      const z = -0.89 - 3.37 * j
      if (s > 0) box(slate, 0, 4.537, z, 15, 0.329, 0.239)
      box(pad, s * 6.813, 3.497, z, 0.411, 2.604, 0.26, s * 0.69)
      box(steel, s * 7.177, 1.364, z, 0.187, 3.11, 0.271)
      lights.box(cyan, s * 6.114, 3.497, z, 0.037, 1.245, 0.038, s * 0.69)
    }
    screen.box(pad, s * 2.13, 1.534, 0, 4.27, 5.66, 0.182)
    screen.box(ember, s * 0.048, 1.52, 0.114, 0.032, 5.435, 0.044)
    for (let j = 0; j < 7; j++) {
      screen.box(slate, s * 2.089, -0.779 + j * 0.739, 0.112, 3.814, 0.642, 0.066)
      screen.box(bronze, s * 0.516, -0.779 + j * 0.739, 0.163, 0.468, 0.092, 0.039, s * 0.378)
    }
  }
  box(navy, 0, 4.456, -17, 8.53, 0.543, 0.32)
  add(new TorusGeometry(3.711, 0.027, 6, 54).rotateX(-Math.PI / 2).translate(0, -1.235, -8.16), gold)
  const root = new Group(), craft = kestrel(), legs = undercarriage(), flood = new Mesh(lights.geometry(), material)
  craft.add(legs.mesh)
  craft.position.set(0, 0.278, -8.16)
  craft.scale.setScalar(2.65)
  const shutter = new Mesh(screen.geometry(), material)
  shutter.position.z = -17.27
  root.add(new Mesh(geometry(), material), shutter, craft, flood)
  craft.material.uniforms.sun!.value.set(0.6, 0.72, 0.35).normalize()
  return { root, update(v: Interior, time: number) {
    shutter.position.y = v.aperture * 5.58
    flood.visible = v.lights
    craft.material.uniforms.tintSun!.value.setScalar(v.lights ? 1.75 : 0.06)
    craft.material.uniforms.time!.value = time
  } }
}

function diagnostics(display: Board, v: Interior) {
  const m = v.ship.systems.maintenance, { circuit, fault } = m
  const page = m.page('Engineering')
  display.write([page.readout, circuit.save(), fault].join(), c => {
    const amber = '#ffae68', green = '#8ef9be', cyan = '#91dbff'
    c.fillStyle = '#061420'
    c.fillRect(0, 0, 620, 520)
    display.line('SERVICE    /    02', 30, 45, 28, cyan)
    display.line(m.status, 260, 45, 32, fault ? amber : green, 330)
    display.line(page.readout, 30, 108, 32, '#f3f5ff', 560)
    const bus = !fault || circuit.powered
    c.lineWidth = 6
    for (const i of [0, 1]) {
      const y = 172 + i * 77
      const pulses = i ? [27, 27, 78] : [78, 27, 27]
      const color = !fault || i && bus ? green : circuit.open ? i ? cyan : amber : '#415160'
      display.line(i ? 'B' : 'A', 33, y, 34, color)
      c.beginPath()
      c.moveTo(86, y + 13)
      let x = 136
      if (circuit.open) for (const width of pulses) {
        c.lineTo(x, y + 13)
        c.lineTo(x, y - 14)
        c.lineTo(x += width, y - 14)
        c.lineTo(x, y + 13)
        x += 26
      }
      c.lineTo(420, y + 13)
      c.strokeStyle = color
      c.stroke()
      const state = !fault ? 'READY' : !circuit.open ? 'SCAN' : !i ? 'LIVE' : bus ? '28 V' : 'OPEN'
      display.line(state, 464, y, 31, color)
    }
    if (!page.actions.length) {
      display.line('HULL ACCESS    /    FORWARD AIRLOCK', 30, 397, 30, cyan)
      display.line('Service panel     ←     Hatch     →     Tool rack', 30, 455, 30, green, 560)
    }
    page.actions.forEach((action, i) => {
      const y = 500 * (DIAGNOSTIC_PANEL.top + i * DIAGNOSTIC_PANEL.row)
      c.fillStyle = '#153447'
      c.fillRect(23, y, 574, 83)
      display.line(action, 51, y + 39, 38, '#ebfbff')
      display.line('→', 536, y + 39, 38, cyan)
    })
  })
}

function writeConsole(display: Board, v: Interior) {
  const s = v.ship.systems, hangar = v.deck === 'Shuttle bay'
  display.mesh.position.x = hangar ? HANGAR.x : 0
  const door = v.aperture === 1 ? 'Doors open' : v.aperture === 0 ? 'Doors closed' : v.open ? 'Opening' : 'Closing'
  const values = 'Power  ' + percent(s.energy) + '     ·     Hull  ' + percent(s.hull) + '     ·     ' + Math.round(s.kelvin) + ' K'
  const ready = hangar ? v.ship.launchBlock || (v.aperture === 1 ? 'Ready to launch' : 'Open bay doors to launch') : ''
  const shuttle = v.ship.shuttle.maintenance
  const bay = shuttle.fault ? shuttle.status : door
  const state = hangar ? [bay, v.open, v.lights, ready] : [s.status, s.simulation, s.cooling, s.shields, values]
  display.write(state.join(), c => {
    c.fillStyle = '#071523'
    c.fillRect(0, 0, 620, 520)
    display.line(hangar ? 'KESTREL' : 'POWER', 32, 52, 33, '#86daff')
    display.line(hangar ? bay : s.status, 210, 52, 33, (hangar ? shuttle.fault : s.warning) ? '#ff8e63' : '#f2fbff', 382)
    const keys = hangar ? BAY : POWER
    keys.forEach((key, i) => {
      const y = 500 * (CONSOLE.top + i * CONSOLE.row), active = v.active(key)
      c.fillStyle = active ? '#144158' : '#112538'
      c.fillRect(23, y, 574, 85)
      display.line(key, 51, y + 39, 39, v.disabled(key) ? '#74889b' : '#edfbff')
      display.line(v.disabled(key) ? '—' : key === 'Launch Kestrel' ? '→' : active ? 'On' : 'Off', 482, y + 39, 37, active ? '#9fe9c0' : '#ffba79')
    })
    display.line(hangar ? ready : s.simulation ? values : 'Enable Simulation to manage reserves', 36, 448, 32, '#aecfdd', 558)
  })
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

export function decks(renderer: WebGLRenderer, material: ShaderMaterial) {
  const root = new Group(), hatch = doors(material, DOOR)
  root.add(hatch.root)
  function build() {
    const hall = new Mesh(passage(), material), dome = new Mesh(observation(), material), lift = doors(material, LIFT)
    const b = LIFT_PANEL, stop = screen(renderer, 620, Math.round(500 * b.height), b.width)
    stop.mesh.position.set(0, b.y, b.z)
    stop.mesh.rotation.y = Math.PI
    const display = screen(renderer, 620, 520, CONSOLE.width)
    display.mesh.position.set(0, CONSOLE.y, CONSOLE.z)
    root.add(hall, lift.root, stop.mesh, dome, display.mesh)
    return { hall, dome, lift, stop, display }
  }
  let rooms: ReturnType<typeof build> | undefined
  let lab: ReturnType<typeof scienceLab> | undefined
  let hangar: ReturnType<typeof bay> | undefined
  let plant: Mesh | undefined, field: Mesh | undefined, diagnostic: Board | undefined
  let lock: ReturnType<typeof airlock> | undefined
  function update(visitor: Interior | undefined, time: number) {
    hatch.slide(visitor?.door ?? 0)
    if (!visitor && !rooms) return
    const { hall, dome, lift, stop, display } = rooms ??= build()
    hall.visible = lift.root.visible = !!visitor && !visitor.eva && (visitor.position.z > DOOR || visitor.door > 0)
    stop.mesh.visible = hall.visible && (!!visitor?.gate || !!visitor?.inLift)
    const shown = visitor && (visitor.position.z < DOOR || visitor.door > 0) ? visitor.deck : null
    dome.visible = shown === 'Observation'
    display.mesh.visible = shown === 'Engineering' || shown === 'Shuttle bay'
    if (display.mesh.visible && visitor) writeConsole(display, visitor)
    if (shown === 'Science lab' && visitor) {
      if (!lab) {
        lab = scienceLab(serviceDeck(3.47, -4.3, 1.58), material, () => screen(renderer, 620, 520, CONSOLE.width))
        root.add(lab.root)
      }
      lab.update(visitor.ship.samples)
    }
    if (lab) lab.root.visible = shown === 'Science lab'
    if (shown === 'Shuttle bay' && visitor) {
      if (!hangar) {
        hangar = bay(material)
        root.add(hangar.root)
      }
      hangar.update(visitor, time)
    }
    if (hangar) hangar.root.visible = shown === 'Shuttle bay'
    if (shown === 'Engineering' && visitor) {
      if (!plant || !field || !diagnostic) {
        plant = new Mesh(machinery(), material)
        const { x, y, z, width } = DIAGNOSTIC_PANEL
        diagnostic = screen(renderer, 620, 520, width)
        diagnostic.mesh.position.set(x, y, z)
        field = new Mesh(rotor(), material)
        field.position.set(0, 0.75, -4.13)
        root.add(plant, field, diagnostic.mesh)
      }
      diagnostics(diagnostic, visitor)
      field.rotation.y = time * 0.74
    }
    if (diagnostic) diagnostic.mesh.visible = shown === 'Engineering'
    if (plant && field) {
      plant.visible = shown === 'Engineering'
      field.visible = plant.visible && !visitor?.ship.systems.offline
    }
    // Its shaders are its own. Draw it behind the closed lift doors first, where a pause while they link goes unnoticed.
    const chamber = !!visitor && visitor.deck === 'Airlock' && !visitor.station.habitat && (visitor.eva || shown === 'Airlock' || visitor.inLift)
    if (chamber) {
      if (!lock) {
        lock = airlock(material, (w, h, size) => screen(renderer, w, h, size))
        root.add(lock.root)
      }
      lock.update(visitor, time)
    }
    if (lock) lock.root.visible = chamber
    if (!visitor) return
    lift.slide(visitor.gate)
    if (!stop.mesh.visible) return
    const { deck, destination } = visitor
    const label = destination ? 'Travel to ' + destination : deck
    stop.write(label, c => {
      c.fillStyle = '#071523'
      c.fillRect(0, 0, stop.width, stop.height)
      stop.line('ASTERIA   /   LIFT', 28, 48, 31, '#8ee2ff', 255)
      c.textAlign = 'right'
      stop.line(label, 582, 48, 29, '#ffb970', 269)
      c.textAlign = 'left'
      DECKS.forEach((name, i) => {
        const y = LIFT_PANEL.top * 500 + i * LIFT_PANEL.row * 500, here = name === deck
        c.fillStyle = here ? '#185064' : '#112a40'
        c.fillRect(23, y, 574, LIFT_PANEL.row * 500 - 8)
        stop.line('0' + (i + 1), 50, y + 39, 32, here ? '#8ee2ff' : '#a6bace')
        stop.line(name, 141, y + 39, 40, '#edfbff')
        stop.line(here ? 'Here' : '→', 505, y + 40, 30, here ? '#99f7c3' : '#ffb970')
      })
    })
  }
  return { root, update }
}
