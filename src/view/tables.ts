/** Cells before the noise repeats itself, and samples in each. noise.glsl counts on both. */
export const CELLS = 16, SAMPLES = 6

export interface Tables {
  noise: Uint8Array<ArrayBuffer>
  slopes: Uint8Array<ArrayBuffer>
}

/** Noise, and noise with its slopes along the three axes, as bytes. */
export function tables(): Tables {
  // whole bytes are half as much to read as half floats; noise stays within -1.1..1.1 and its slopes within -4..4
  const n = CELLS * SAMPLES, noise = bake(), slopes = new Uint8Array(n ** 3 * 4), byte = (x: number, most: number) => Math.round((x / most) * 127) + 128
  const before = (i: number) => (i + n - 1) % n, after = (i: number) => (i + 1) % n
  let i = 0
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) {
    const row = n * (y + n * z), rows = [n * (before(y) + n * z), n * (after(y) + n * z), n * (y + n * before(z)), n * (y + n * after(z))] as const
    for (let x = 0; x < n; x++) {
      slopes[i++] = byte(noise[row + x]!, 1.1)
      slopes[i++] = byte((noise[row + after(x)]! - noise[row + before(x)]!) * (SAMPLES / 2), 4)
      slopes[i++] = byte((noise[rows[1] + x]! - noise[rows[0] + x]!) * (SAMPLES / 2), 4)
      slopes[i++] = byte((noise[rows[3] + x]! - noise[rows[2] + x]!) * (SAMPLES / 2), 4)
    }
  }
  return { noise: Uint8Array.from(noise, (x) => byte(x, 1.1)), slopes }
}

/** The same numbers as noise.glsl gives, with a lattice that repeats. */
function bake(): Float32Array {
  const n = CELLS * SAMPLES, data = new Float32Array(n ** 3), slopes = new Float32Array(CELLS ** 3 * 3)
  const corner = (x: number, y: number, z: number) => (x % CELLS) + CELLS * ((y % CELLS) + CELLS * (z % CELLS))
  for (let i = 0; i < CELLS ** 3; i++) slopes.set(scramble(i % CELLS, Math.floor(i / CELLS) % CELLS, Math.floor(i / CELLS ** 2)), i * 3)
  // how much each sample of a cell takes from the slopes at its eight corners is the same in all cells
  const shares = new Float32Array(SAMPLES ** 3 * 24), ease = (f: number) => f * f * f * (f * (f * 6 - 15) + 10)
  for (let s = 0, at = 0; s < SAMPLES ** 3; s++) {
    const f = [s % SAMPLES, Math.floor(s / SAMPLES) % SAMPLES, Math.floor(s / SAMPLES ** 2)].map((c) => c / SAMPLES)
    for (let c = 0; c < 8; c++) {
      const far = [c & 1, (c >> 1) & 1, c >> 2], weight = f.reduce((w, x, i) => w * (far[i] ? ease(x) : 1 - ease(x)), 1.15)
      f.forEach((x, i) => (shares[at++] = weight * (x - far[i]!)))
    }
  }
  const near = new Float32Array(24)
  for (let z = 0; z < CELLS; z++) for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) {
    for (let c = 0; c < 8; c++) near.set(slopes.subarray(corner(x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2)) * 3).subarray(0, 3), c * 3)
    for (let s = 0; s < SAMPLES ** 3; s++) {
      let sum = 0
      for (let i = 0; i < 24; i++) sum += near[i]! * shares[s * 24 + i]!
      const [i, j, k] = [x * SAMPLES + (s % SAMPLES), y * SAMPLES + (Math.floor(s / SAMPLES) % SAMPLES), z * SAMPLES + Math.floor(s / SAMPLES ** 2)]
      data[i + n * (j + n * k)] = sum
    }
  }
  return data
}

/** The slope of the noise at one corner of its lattice. */
function scramble(x: number, y: number, z: number): number[] {
  const v = [x, y, z].map((c) => (Math.imul(c + 32768, 1664525) + 1013904223) >>> 0) as [number, number, number]
  const stir = () => {
    v[0] = (v[0] + Math.imul(v[1], v[2])) >>> 0
    v[1] = (v[1] + Math.imul(v[2], v[0])) >>> 0
    v[2] = (v[2] + Math.imul(v[0], v[1])) >>> 0
  }
  stir()
  v.forEach((c, i) => (v[i] = (c ^ (c >>> 16)) >>> 0))
  stir()
  return v.map((c) => c * (2 / 4294967295) - 1)
}
