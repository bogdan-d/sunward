import { BoxGeometry, CylinderGeometry } from 'three'
import { SHRIKE } from '../sim/fighter.ts'
import { parts } from './hull.ts'

/** Shrike, a split-tail interceptor. Bake the whole airframe into one draw. */
export function shrike() {
  const { add, geometry, box } = parts()
  const carbon = 0x182338, titanium = 0x637388, ceramic = 0xc3cfda, vermilion = 0xe23319
  const canopy = 0x175773, plasma = 0x48ceff, hot = 0xff9942
  function pod(tint: number, x: number, y: number, z: number, front: number, aft: number, length: number, height = 1) {
    add(new CylinderGeometry(front, aft, length, 8).rotateY(Math.PI / 8).rotateX(Math.PI / 2)
      .scale(1, height, 1).translate(x, y, z), tint)
  }
  // Each cross section gives the span, elevation, sweep, chord and thickness.
  type Section = [number, number, number, number, number]
  function wing(tint: number, sign: number, root: Section, tip: Section) {
    const plate = new BoxGeometry(), p = plate.attributes.position!
    for (let i = 0; i < p.count; i++) {
      const [x, y, z, chord, thickness] = p.getX(i) * sign > 0 ? tip : root
      p.setXYZ(i, x * sign, y + p.getY(i) * thickness, z + p.getZ(i) * chord)
    }
    plate.computeVertexNormals()
    add(plate, tint)
  }
  pod(carbon, 0, 0, -0.07, 0.22, 0.15, 1.15, 0.7)
  pod(ceramic, 0, 0, 0.49, 0.036, 0.214, 0.85, 0.66)
  pod(vermilion, 0, 0, 0.79, 0.03, 0.089, 0.26, 0.7)
  pod(canopy, 0, 0.11, 0.24, 0.029, 0.137, 0.54, 0.79)
  pod(titanium, 0, 0.11, -0.15, 0.138, 0.07, 0.26, 0.8)
  box(plasma, 0, 0.11, 0.51, 0.072, 0.016, 0.018)
  for (const s of [-1, 1]) {
    wing(carbon, s, [0.08, 0, 0.04, 1.06, 0.17], [0.94, 0.085, -0.28, 0.22, 0.05])
    wing(ceramic, s, [0.12, 0.07, 0.16, 0.76, 0.105], [0.82, 0.12, -0.19, 0.17, 0.03])
    wing(vermilion, s, [0.32, 0.09, 0.11, 0.59, 0.1], [0.46, 0.105, 0.04, 0.53, 0.09])
    wing(vermilion, s, [0.69, 0.09, -0.23, 0.42, 0.09], [0.97, 0.25, -0.16, 0.09, 0.044])
    wing(titanium, s, [0.24, 0.12, -0.39, 0.53, 0.07], [0.42, 0.43, -0.63, 0.19, 0.04])
    wing(vermilion, s, [0.37, 0.36, -0.57, 0.28, 0.06], [0.44, 0.46, -0.65, 0.16, 0.04])
    box(hot, s * 0.96, 0.25, -0.145, 0.038, 0.036, 0.07)

    const { x, y, z } = SHRIKE.port
    pod(carbon, s * x, y, 0.03, 0.069, 0.095, 0.69)
    pod(vermilion, s * x, y, 0.26, 0.077, 0.083, 0.16)
    pod(titanium, s * x, y, z - 0.13, 0.049, 0.068, 0.26)
    pod(carbon, s * x, y, z, 0.043, 0.049, 0.032)
    pod(hot, s * x, y, z + 0.013, 0.028, 0.028, 0.014)

    const engine = s * SHRIKE.engine.x
    pod(titanium, engine, 0, -0.26, 0.091, 0.16, 0.78)
    pod(carbon, engine, 0, -0.67, 0.14, 0.115, 0.21)
    pod(plasma, engine, 0, SHRIKE.engine.z, 0.101, 0.086, 0.04)
    for (let i = 0; i < 4; i++) box(carbon, engine, 0.13, -0.3 - i * 0.07, 0.13, 0.024, 0.031)
  }
  return geometry()
}
