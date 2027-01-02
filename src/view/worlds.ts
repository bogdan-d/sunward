import type { Creation } from '../sim/creation.ts'
import { Heights } from '../sim/elevation.ts'
import { QUEST } from './headset.ts'
import type { Sheets, WorldDelivery, WorldOrder } from './world.worker.ts'

/** How many draw at once. Leave most of the processor to the picture. */
export const HANDS = QUEST ? 2 : Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 3)))
type Wanted = Omit<WorldOrder, 'id'> & ({ width: number; from: number; to: number } | { radius: number })
interface Job { rank: number; order: Wanted; resolve: (d: WorldDelivery) => void; reject: (e: Error) => void; off?: AbortSignal }
const idle: Worker[] = [], queue: Job[] = []
let hired = 0, count = 0

function next() {
  while (queue.length) {
    if (queue[0]!.off?.aborted) { queue.shift()!.reject(new Error('Nobody waits for it')); continue }
    const worker = idle.pop() ?? (hired < HANDS ? (hired++, new Worker(new URL('./world.worker.ts', import.meta.url), { type: 'module' })) : undefined)
    if (!worker) return
    const { order, resolve, reject } = queue.shift()!
    worker.onmessage = ({ data }: MessageEvent<WorldDelivery>) => {
      idle.push(worker)
      if (data.error) reject(new Error(data.error))
      else resolve(data)
      next()
    }
    worker.onerror = () => {
      worker.terminate()
      hired--
      reject(new Error('The worker that makes worlds broke down'))
      next()
    }
    worker.postMessage({ ...order, id: ++count })
  }
}
/** First a look at every world, then the ground that somebody wants to land on, and details last. */
const ask = (rank: number, order: Wanted, off?: AbortSignal) => new Promise<WorldDelivery>((resolve, reject) => {
  const at = queue.findIndex((job) => job.rank > rank), job = { rank, order, resolve, reject, off }
  if (at < 0) queue.push(job)
  else queue.splice(at, 0, job)
  next()
})

/** The maps of an invented world in strips from south to north, as they get done. */
export function drawWorld(world: Creation, width: number, off?: AbortSignal): { from: number; sheets: Promise<Sheets> }[] {
  // Clouds have half the detail, so keep to an even number of rows.
  const rows = width / 2, parts = width > 1024 ? 24 : 1, size = 2 * Math.ceil(rows / parts / 2)
  return Array.from({ length: Math.ceil(rows / size) }, (_, i) => {
    const sheets = ask(width > 1024 ? 2 : 0, { world, width, from: i * size, to: Math.min(rows, (i + 1) * size) }, off).then(({ sheets }) => sheets!)
    // Once one strip is called off, nobody asks for the others.
    sheets.catch(() => {})
    return { from: i * size, sheets }
  })
}

/** The ground of an invented world, as the view from space shows it. */
export async function measureWorld(world: Creation, radius: number, off?: AbortSignal) {
  return new Heights((await ask(1, { world, radius }, off)).heights!)
}
