import { integrate, type Particle } from './gravity.ts'
import type { Gravity } from './relativity.ts'

export interface Forecast {
  bodies: Particle[]
  seconds: number
  gravity: Gravity
  // Each pair names the moving body and the reference for its curve.
  tracks: [number, number][]
}
export interface Projection {
  seconds: number
  paths: number[][]
}

/** One bounded forecast for every requested track. Stop at first contact, before a merger changes the indices. */
addEventListener('message', ({ data }: MessageEvent<Forecast>) => {
  const { bodies, seconds, tracks, gravity } = data
  const paths = tracks.map(() => [] as number[])
  const end = performance.now() + 180
  let elapsed = 0
  for (let i = 0; i <= 144; i++) {
    const progress = i ? integrate(bodies, seconds / 144, end - performance.now(), gravity) : null
    elapsed += progress?.seconds ?? 0
    tracks.forEach(([a, b], k) => {
      const p = bodies[a]!.p, ref = bodies[b]!.p
      paths[k]!.push(p.x - ref.x, p.y - ref.y, p.z - ref.z)
    })
    if (progress?.hit || progress?.tide || performance.now() >= end) break
  }
  postMessage({ paths, seconds: elapsed } satisfies Projection)
})
