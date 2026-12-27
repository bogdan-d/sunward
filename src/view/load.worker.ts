import { shape, type Shape } from './shape.ts'
import { tables, type Tables } from './tables.ts'

/** Decode and shrink maps, build small worlds and make noise for the headset off the main thread. */
export type Order = { url: string } & ({ kind: 'map'; widest: number } | { kind: 'shape' } | { kind: 'noise' })

export interface Goods {
  map: ImageBitmap
  shape: Shape
  noise: Tables
}
export type Delivery = { id: number; goods: Goods[keyof Goods] } | { id: number; error: string }

async function map(blob: Blob, widest: number): Promise<ImageBitmap> {
  let image = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  if (image.width > widest) {
    const full = image
    image = await createImageBitmap(full, { resizeWidth: widest, resizeHeight: (widest * full.height) / full.width, resizeQuality: 'high' })
    full.close()
  }
  return image
}

addEventListener('message', async ({ data }: MessageEvent<Order & { id: number }>) => {
  const { id, url } = data
  try {
    if (data.kind === 'noise') {
      const goods = tables()
      return postMessage({ id, goods } satisfies Delivery, { transfer: [goods.noise.buffer, goods.slopes.buffer] })
    }
    const answer = await fetch(url)
    if (!answer.ok) throw new Error(`${url} answered ${answer.status}`)
    const goods = data.kind === 'map' ? await map(await answer.blob(), data.widest) : shape(new Uint16Array(await answer.arrayBuffer()))
    postMessage({ id, goods } satisfies Delivery, { transfer: goods instanceof ImageBitmap ? [goods] : [goods.position.buffer, goods.normal.buffer] })
  } catch (e) {
    postMessage({ id, error: String(e) } satisfies Delivery)
  }
})
