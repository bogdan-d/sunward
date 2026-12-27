import { integrate, type Particle, type Progress } from './gravity.ts'

export interface Request {
  bodies: Particle[]
  seconds: number
  sequence: number
}
export type Result = Request & Progress

addEventListener('message', ({ data }: MessageEvent<Request>) => {
  const result = integrate(data.bodies, data.seconds, 10)
  postMessage({ ...data, ...result } satisfies Result)
})
