import { Orbit } from './kepler.ts'

type Source = { x: number; y: number; z: number; gm: number; radius: number }
export interface Field {
  days: number
  sources: Source[]
}
export interface Sample extends Field {
  orbits?: Uint16Array
  past?: Field[]
}

// Passive particles, in AU and days. The belt feels the planets but never slows down the main solver.
let state: Float64Array, last: Sample

function start(orbits: Uint16Array, days: number) {
  state = new Float64Array(orbits.length / 8 * 6)
  for (let i = 0, k = 0; i < orbits.length; i += 8, k += 6) {
    const read = (j: number) => orbits[i + j]! / 65535
    const a = 2 ** (14 * read(0) - 2)
    const orbit = Orbit.fromElements({ a, e: read(1), i: 180 * read(2), om: 360 * read(3), w: 360 * read(4), ma: 360 * read(5), epoch: 0, n: 360 * 0.00273779907 / a ** 1.5 })
    orbit.position(days).toArray(state, k)
    orbit.position(days + 0.001).sub(orbit.position(days - 0.001)).multiplyScalar(500).toArray(state, k + 3)
  }
}

function kick(sources: Source[], h: number) {
  for (const s of sources) {
    const mu = s.gm * h
    for (let i = 0; i < state.length; i += 6) {
      const x = s.x - state[i]!, y = s.y - state[i + 1]!, z = s.z - state[i + 2]!
      const r2 = x * x + y * y + z * z
      if (r2 < s.radius ** 2) {
        state[i] = NaN
        continue
      }
      const f = mu / (r2 * Math.sqrt(r2))
      state[i + 3]! += f * x
      state[i + 4]! += f * y
      state[i + 5]! += f * z
    }
  }
}

function step(data: Field) {
  const h = data.days - last.days
  kick(last.sources, h / 2)
  for (let i = 0; i < state.length; i += 6) {
    state[i]! += h * state[i + 3]!
    state[i + 1]! += h * state[i + 4]!
    state[i + 2]! += h * state[i + 5]!
  }
  kick(data.sources, h / 2)
  last = data
}

addEventListener('message', ({ data }: MessageEvent<Sample>) => {
  if (data.orbits) {
    last = data.past?.[0] ?? data
    start(data.orbits, last.days)
    if (data.past) for (let i = 1; i < data.past.length; i++) step(data.past[i]!)
  }
  if (last !== data) step(data)
  const positions = new Float32Array(state.length / 2)
  for (let i = 0, k = 0; i < state.length; i += 6, k += 3) {
    positions[k] = state[i]!
    positions[k + 1] = state[i + 1]!
    positions[k + 2] = state[i + 2]!
  }
  postMessage(positions, { transfer: [positions.buffer] })
})
