import { CylinderGeometry, Group, TorusGeometry } from 'three'
import { parts } from './hull.ts'

const shadow = 0x182637, graphite = 0x394857, steel = 0x728396, pearl = 0xc3cbd2, bronze = 0xae6332
const ice = 0x48ceff, ember = 0xff9942, white = 0xfff0ce

/** Metres. The docking spine stays fixed as the pressurised habitat turns around it. */
export function outpost() {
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
  return { root, core, ring }
}
