import { Data3DTexture, HalfFloatType, LinearFilter, RedFormat, RepeatWrapping, DataUtils, type IUniform } from 'three'
import noise from './glsl/noise.glsl?raw'
import { QUEST } from './headset.ts'

/** Cells before the noise repeats itself, and samples in each. */
const CELLS = 16, SAMPLES = 6

/** A headset looks noise up instead of working it out: that takes one step rather than some two hundred. */
export const noiseUniforms: Record<string, IUniform> = QUEST ? { uNoise: { value: bake() } } : {}
export const noiseGlsl = QUEST
  ? noise.replace(/float noise\(vec3 p\) \{[^}]*\}/, `uniform sampler3D uNoise;\nfloat noise(vec3 p) { return texture(uNoise, p / ${CELLS}.0 + ${(0.5 / CELLS / SAMPLES).toFixed(8)}).r; }`)
  : noise

/** The same numbers as noise.glsl gives, with a lattice that repeats. */
function bake(): Data3DTexture {
  const n = CELLS * SAMPLES, data = new Uint16Array(n ** 3), slopes = new Float32Array(CELLS ** 3 * 3)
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
      data[i + n * (j + n * k)] = DataUtils.toHalfFloat(sum)
    }
  }
  const t = new Data3DTexture(data, n, n, n)
  t.format = RedFormat
  t.type = HalfFloatType
  t.minFilter = t.magFilter = LinearFilter
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping
  t.needsUpdate = true
  return t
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
