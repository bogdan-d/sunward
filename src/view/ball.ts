import { BufferGeometry, SphereGeometry, Sphere, Uint16BufferAttribute, Vector3, Vector4, type Camera } from 'three'
import { ACROSS, DOWN } from './shape.ts'

/** A sphere, or a world pushed out of one, made of as many triangles as its size on screen asks for. */
export class Ball {
  /** The same grid at every distance, with wider strides between points as it recedes. */
  private readonly levels: readonly BufferGeometry[]

  constructor(points: BufferGeometry = new SphereGeometry(1, ACROSS, DOWN), private readonly rugged = false) {
    this.levels = FACES.map(([step, faces]) => {
      const g = new BufferGeometry()
      Object.entries(points.attributes).forEach(([name, a]) => g.setAttribute(name, a))
      g.setIndex(faces)
      g.userData.gap = 3.1e-4 * step ** 2
      g.boundingSphere = ABOUT // or three would go through all points to find it
      return g
    })
  }

  dispose() { this.levels.forEach((g) => g.dispose()) }

  /**
   * What to draw at a radius of so many pixels. Its `userData.gap` says by how much its faces fall short of a sphere at most,
   * as 1 minus the square of their distance from the middle.
   */
  at(pixels: number): BufferGeometry {
    // straight edges may cut a third of a pixel off a round rim; the hills of a rugged one need a corner every six pixels
    const step = this.rugged ? 244 / pixels : 63 / Math.sqrt(pixels)
    return this.levels[pixels <= 2 ? 5 : step >= 16 ? 4 : step >= 8 ? 3 : step >= 4 ? 2 : step >= 2 ? 1 : 0]!
  }
}

function faces(step: number) {
  const index: number[] = [], half = step >> 1, at = (row: number, column: number) => row * (ACROSS + 1) + column
  for (let row = 0; row < DOWN; row += step)
    for (let column = 0; column < ACROSS; column += step) {
      const [east, south] = [column + step, row + step]
      // all points of a pole are the same place, but each has the longitude of the face that ends there
      if (row > 0) index.push(at(row, east), at(row, column), south === DOWN ? at(south, east - half) : at(south, east))
      if (south < DOWN) index.push(row === 0 ? at(0, column + half) : at(row, column), at(south, column), at(south, east))
    }
  return new Uint16BufferAttribute(index, 1)
}

const ABOUT = new Sphere(new Vector3(), 2)
const FACES = [1, 2, 4, 8, 16, 32].map((step) => [step, faces(step)] as const)
export const ROUND = new Ball()

/** Tells what can be seen at all, by one eye or by several. */
export class Sight {
  /** the four sides of what each eye sees, pointing inwards */
  private readonly eyes: Vector4[][] = []

  look(cameras: readonly Camera[]) {
    this.eyes.length = cameras.length
    cameras.forEach(({ projectionMatrix: { elements: p }, matrixWorldInverse: { elements: v } }, i) => {
      const sides = (this.eyes[i] ??= [0, 1, 2, 3].map(() => new Vector4()))
      sides.forEach((side, k) => {
        const row = k >> 1, sign = k % 2 ? -1 : 1
        // the last row of the projection plus or minus one of the first two, brought into the scene
        const at = (c: number) => { let sum = 0; for (let j = 0; j < 4; j++) sum += (p[3 + 4 * j]! + sign * p[row + 4 * j]!) * v[j + 4 * c]!; return sum }
        side.set(at(0), at(1), at(2), at(3))
        side.divideScalar(Math.hypot(side.x, side.y, side.z))
      })
    })
  }

  /** Is any of a ball in sight? */
  has({ x, y, z }: Vector3, radius: number): boolean {
    return this.eyes.some((sides) => sides.every((s) => s.x * x + s.y * y + s.z * z + s.w > -radius))
  }
}
