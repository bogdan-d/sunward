import type { Delivery, Goods, Order } from './load.worker.ts'

let worker: Worker | null = null
/** what the worker has yet to deliver */
const waiting = new Map<number, { resolve: (goods: never) => void; reject: (e: Error) => void }>()
let count = 0

function hire(): Worker {
  const w = new Worker(new URL('./load.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = ({ data }: MessageEvent<Delivery>) => {
    const { resolve, reject } = waiting.get(data.id)!
    waiting.delete(data.id)
    if ('goods' in data) resolve(data.goods as never)
    else reject(new Error(data.error))
  }
  w.onerror = () => {
    w.terminate()
    worker = null // a new one can try again
    waiting.forEach(({ reject }) => reject(new Error('The worker that loads things broke down')))
    waiting.clear()
  }
  return w
}

/** Have something fetched and prepared elsewhere, while the picture goes on. The address is relative to the page. */
export const order = <K extends keyof Goods>(what: Order & { kind: K }) =>
  new Promise<Goods[K]>((resolve, reject) => {
    worker ??= hire()
    worker.postMessage({ ...what, id: ++count, url: new URL(import.meta.env.BASE_URL + what.url, document.baseURI).href })
    waiting.set(count, { resolve, reject })
  })
