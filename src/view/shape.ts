/** How many faces a world has around its equator and from pole to pole. */
export const ACROSS = 256, DOWN = 128
const WIDE = ACROSS + 1

export interface Shape {
  position: Float32Array<ArrayBuffer>
  normal: Float32Array<ArrayBuffer>
}

/** Points of a sphere pushed out to a measured surface: `radii` run from north to south and west to east, and 32768 stands for 1. */
export function shape(radii: Uint16Array): Shape {
  const position = new Float32Array(WIDE * (DOWN + 1) * 3), normal = new Float32Array(position.length)
  for (let row = 0; row <= DOWN; row++)
    for (let column = 0; column <= ACROSS; column++) {
      const down = (row / DOWN) * Math.PI, around = (column / ACROSS) * 2 * Math.PI, r = radii[row * ACROSS + (column % ACROSS)]! / 32768
      position.set([-Math.cos(around) * Math.sin(down) * r, Math.cos(down) * r, Math.sin(around) * Math.sin(down) * r], (row * WIDE + column) * 3)
    }
  // every corner leans the way its faces do, the larger ones more
  const at = (i: number, axis: number) => position[i * 3 + axis]!
  const lean = (a: number, b: number, c: number) => {
    const [ux, uy, uz, vx, vy, vz] = [at(c, 0) - at(b, 0), at(c, 1) - at(b, 1), at(c, 2) - at(b, 2), at(a, 0) - at(b, 0), at(a, 1) - at(b, 1), at(a, 2) - at(b, 2)]
    for (const i of [a, b, c]) {
      normal[i * 3]! += uy * vz - uz * vy
      normal[i * 3 + 1]! += uz * vx - ux * vz
      normal[i * 3 + 2]! += ux * vy - uy * vx
    }
  }
  for (let row = 0; row < DOWN; row++)
    for (let column = 0; column < ACROSS; column++) {
      const b = row * WIDE + column, a = b + 1, c = b + WIDE, d = c + 1
      if (row > 0) lean(a, b, d)
      if (row < DOWN - 1) lean(b, c, d)
    }
  settle(normal)
  return { position, normal }
}

/**
 * Mend the normals: the first and last column are the same place, and towards the poles columns crowd together until the last
 * digit of a radius tilts the surface, so average over ever more of them.
 */
function settle(normal: Float32Array) {
  const unit = (from: ArrayLike<number>, i: number, to: { [i: number]: number }, j: number) => {
    const length = Math.hypot(from[i]!, from[i + 1]!, from[i + 2]!) || 1
    for (let k = 0; k < 3; k++) to[j + k] = from[i + k]! / length
  }
  for (let i = 0; i < normal.length; i += 3) unit(normal, i, normal, i)
  for (let row = 0; row <= DOWN; row++) {
    const start = row * WIDE * 3, old = normal.slice(start, start + ACROSS * 3)
    for (let k = 0; k < 3; k++) old[k]! += normal[start + ACROSS * 3 + k]!
    unit(old, 0, old, 0)
    const reach = Math.min(DOWN, Math.round(1 / Math.sin((row / DOWN) * Math.PI) - 1))
    for (let column = 0; column <= ACROSS; column++) {
      const sum = [0, 0, 0]
      for (let k = -reach; k <= reach; k++) for (let axis = 0; axis < 3; axis++) sum[axis]! += old[((column + k + ACROSS) % ACROSS) * 3 + axis]!
      unit(sum, 0, normal, start + column * 3)
    }
  }
}
