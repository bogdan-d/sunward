import { BoxGeometry, CylinderGeometry, Group, TorusGeometry } from 'three'
import type { Role } from '../sim/traffic.ts'
import { parts } from './hull.ts'

const shadow = 0x182637, graphite = 0x394857, steel = 0x728396, pearl = 0xc3cbd2, bronze = 0xae6332
const ice = 0x48ceff, ember = 0xff9942, white = 0xfff0ce

/** Metres. The docking spine stays fixed as the pressurised habitat turns around it. */
function outpost() {
  const hub = parts(), wheel = parts()
  const drum = (color: number, radius: number, z: number, depth: number) =>
    hub.add(new CylinderGeometry(radius, radius, depth, 32).rotateX(Math.PI / 2).translate(0, 0, z), color)
  drum(graphite, 8, 0, 75)
  drum(steel, 11, -14, 23)
  drum(pearl, 10.6, 12, 14)
  drum(bronze, 11.5, 7, 3)
  drum(shadow, 9.8, 20, 6)
  drum(steel, 5, 39, 36)
  for (let i = 0; i < 6; i++) drum(i % 2 ? pearl : graphite, 6, 25 + i * 5, 3)
  drum(bronze, 8.3, 54, 4)
  drum(shadow, 7.6, 56.9, 2)
  drum(steel, 1.65, 58, 0.3)
  drum(graphite, 1.4, 58.2, 0.18)
  for (const sign of [-1, 1]) {
    hub.box(shadow, sign * 0.46, 0, 58.33, 0.88, 1.8, 0.12)
    hub.box(ice, sign * 0.53, 0.48, 58.4, 0.38, 0.07, 0.04)
    hub.box(bronze, sign * 0.76, 0, 58.4, 0.09, 1.8, 0.06)
    hub.box(steel, sign * 0.19, -0.15, 58.42, 0.06, 0.35, 0.12)
  }
  for (const [radius, tint] of [[7.2, white], [5.4, steel], [4.6, ice], [2, graphite]] as const) {
    hub.add(new TorusGeometry(radius, 0.26, 6, 48).translate(0, 0, 58), tint)
  }
  for (const sign of [-1, 1]) {
    // Folded radiator panels behind the rim, with paired photovoltaic wings.
    hub.box(steel, sign * 61, 0, -31, 114, 2.8, 3.2)
    for (let p = 0; p < 3; p++) {
      const x = sign * (61 + 22 * p)
      hub.box(bronze, x, 0, -30, 2, 60, 2.4)
      for (const edge of [-1, 1]) {
        const y = edge * 16
        hub.box(steel, x, y, -30, 19.6, 27.8, 0.8)
        hub.box(0x243b71, x, y, -29.48, 18.6, 27, 0.4)
        for (let j = -2; j <= 2; j++) hub.box(0x6a8cac, x, y + j * 4.5, -29.2, 18.6, 0.15, 0.12)
        hub.box(graphite, x, y, -29.12, 0.6, 27.4, 0.4)
      }
    }
    hub.box(ember, sign * 118, 0, -31, 1.4, 3.1, 3.4)
    for (const edge of [-1, 1]) {
      hub.box(steel, 0, edge * 34, -22, 1.8, 58, 2)
      hub.box(ice, 0, edge * 63, -22, 2.3, 1.3, 2.5)
      const tank = new CylinderGeometry(3.2, 3.2, 19, 16).rotateX(Math.PI / 2)
      hub.add(tank.translate(sign * 8, edge * 8, -8), bronze)
    }
  }

  wheel.add(new TorusGeometry(47, 4.2, 12, 96), graphite)
  for (const z of [-3.6, 3.6]) {
    wheel.add(new TorusGeometry(47, 0.82, 6, 96).translate(0, 0, z), bronze)
    wheel.add(new TorusGeometry(42.4, 0.57, 6, 96).translate(0, 0, z), steel)
  }
  for (let i = 0; i < 48; i++) {
    const a = i * Math.PI / 24
    const block = (color: number, r: number, z: number, w: number, h: number, d: number) =>
      wheel.box(color, Math.cos(a) * r, Math.sin(a) * r, z, w, h, d, a)
    if (i % 8 === 0) {
      block(steel, 27, 0, 36, 3.2, 3)
      block(ice, 29, 1.7, 21, 0.52, 0.35)
      block(pearl, 47, 0, 12, 7.4, 12)
      block(ember, 52, 6.2, 1.1, 5, 0.6)
    } else {
      block(i % 4 === 0 ? bronze : pearl, 47.8, 0, 6.3, 5.95, 9.2)
      block(shadow, 47.4, 4.63, 2.1, 5.9, 0.48)
      block(i % 3 ? white : ice, 47.4, 4.94, 0.82, 4.1, 0.25)
      block(graphite, 51, 0, 1.1, 5.7, 5.6)
    }
  }
  const root = new Group(), core = hub.mesh(true), ring = wheel.mesh(true)
  root.add(core, ring)
  return { root, pieces: [core, ring], ring }
}

/** Free flyers have a common drive bus and a distinct silhouette for each role. */
export function trafficModel(role: Role) {
  if (role === 'Station') return outpost()
  const { box, oval, add, mesh } = parts()
  const root = new Group()
  const cargo = role === 'Freighter', survey = role === 'Survey'
  const span = cargo ? 6.8 : 4.9
  box(graphite, 0, 0, 0, 4.4, 3.6, cargo ? 28 : 18)
  oval(pearl, 0, 0.6, -6, 3.5, 2.4, 6)
  oval(shadow, 0, 1.65, -7, 3.28, 1.65, 4.8)
  box(steel, 0, -0.5, 5, span * 2, 1.6, 4)
  box(bronze, 0, 0, 7.6, 5.2, 4.2, 2.8)
  for (const sign of [-1, 1]) {
    const x = sign * span
    const drum = (tint: number, a: number, b: number, z: number, d: number) =>
      add(new CylinderGeometry(a, b, d, 16).rotateX(Math.PI / 2).translate(x, -0.45, z), tint)
    drum(pearl, 1.7, 1.3, 5, 8)
    drum(graphite, 1.45, 1.2, 9.6, 1.9)
    drum(ice, 1.05, 1.05, 10.6, 0.1)
    for (let i = 0; i < 3; i++) drum(steel, 1.8, 1.8, 6.6 + i, 0.24)
    box(white, sign * 2, 2.42, -7.4, 0.25, 0.32, 3)
    if (cargo) {
      for (let j = 0; j < 3; j++) for (const side of [-1, 1]) {
        const z = -9.5 + j * 7, y = 2.5 * side
        box(shadow, x, y, z, 7.6, 4.8, 6.6)
        box(j === 1 ? pearl : bronze, x, y, z, 7.2, 4.4, 7)
        box(j === 1 ? pearl : bronze, x + sign * 3.8, y, z, 0.1, 4.1, 5.9)
        box(steel, x, y + side * 2.4, z, 6.7, 0.08, 5.8)
        box(white, x + sign * 3.88, y + side * 1.7, z, 0.15, 0.18, 3.6)
        for (let i = -2; i <= 2; i++) box(steel, x + i * 1.4, y, z + 3.54, 0.18, 4.4, 0.15)
        box(ember, x + sign * 3.6, y + side * 2, z + 3.5, 0.5, 0.22, 0.25)
      }
    } else if (survey) {
      box(bronze, sign * 11, 0, -2, 20, 0.7, 0.9)
      for (let i = 0; i < 4; i++) {
        const wing = sign * (8.5 + i * 3.8)
        box(steel, wing, 0, -2, 3.7, 10, 0.4)
        box(0x244674, wing, 0, -1.75, 3.5, 9.7, 0.2)
        for (let j = -2; j <= 2; j++) box(0x91abbb, wing, j * 1.8, -1.6, 3.5, 0.09, 0.12)
      }
    } else {
      box(steel, sign * 8, 0.24, 4, 12, 0.72, 4.8, sign * 0.24, 0, -sign * 0.53)
      box(0x177f84, sign * 8, 0.4, 4.8, 12, 0.6, 3.5, sign * 0.24, 0, -sign * 0.53)
      box(pearl, sign * 11, 2.8, 6, 1, 5.6, 4, -sign * 0.48, 0.46)
      box(ember, sign * 12.2, 5.12, 7.3, 0.7, 0.28, 1.4)
    }
  }
  if (survey) {
    box(steel, 0, 5, 0, 0.6, 8, 0.8)
    add(new CylinderGeometry(4.5, 0.9, 1.7, 24).rotateX(0.99).translate(0, 8.6, 1), pearl)
    add(new TorusGeometry(4.5, 0.19, 6, 32).rotateX(-0.58).translate(0, 9.07, 1.71), bronze)
    box(steel, 0, 9.65, 2.6, 0.28, 2.6, 0.28, 0, 0.99)
    box(white, 0, 10.4, 3.75, 0.66, 0.65, 0.6)
  }
  const core = mesh(true)
  core.rotation.y = cargo ? -0.82 : 0.52
  core.rotation.x = 0.27
  root.add(core)
  return { root, pieces: [core], ring: undefined }
}

/** A four-seat lifeboat with an illuminated pressure hatch at the receiving end. */
export function lifeboat() {
  const { add, box, mesh } = parts()
  const drum = (tint: number, a: number, b: number, z: number, d: number) =>
    add(new CylinderGeometry(a, b, d, 24).rotateX(Math.PI / 2).translate(0, 0, z), tint)
  drum(steel, 1.64, 1.2, -1.35, 1.05)
  drum(0xe36a2d, 1.68, 1.68, -0.5, 0.8)
  drum(pearl, 1.04, 1.67, 0.59, 1.4)
  drum(shadow, 0.91, 1.06, 1.33, 0.32)
  drum(steel, 0.67, 0.67, 1.49, 0.1)
  drum(0x192f4b, 0.42, 0.42, 1.56, 0.08)
  for (const [radius, color] of [[0.81, white], [0.46, bronze]] as const)
    add(new TorusGeometry(radius, 0.055, 6, 32).translate(0, 0, 1.54), color)
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, x = Math.cos(a), y = Math.sin(a)
    box(graphite, x * 1.68, y * 1.68, -0.64, 0.26, 0.49, 1.13, a)
    box(i % 2 ? ice : ember, x * 1.72, y * 1.72, -0.06, 0.2, 0.32, 0.06, a)
    const pane = new BoxGeometry(0.07, i % 2 ? 0.11 : 0.62, 0.79).rotateY(-0.43).rotateZ(a)
    add(pane.translate(x * 1.37, y * 1.37, 0.59), i % 2 ? steel : shadow)
  }
  return mesh(true)
}
