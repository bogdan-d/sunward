import { integrate, type Particle, type Progress } from './gravity.ts'
import type { Gravity } from './relativity.ts'

export interface Request {
  bodies: Particle[]
  seconds: number
  gravity: Gravity
  sequence: number
}
export type Result = Request & Progress

addEventListener('message', ({ data }: MessageEvent<Request>) => {
  const result = integrate(data.bodies, data.seconds, 10, data.gravity)
  postMessage({ ...data, ...result } satisfies Result)
})
