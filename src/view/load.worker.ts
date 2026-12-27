import { shape, type Shape } from './shape.ts'
import { tables, type Tables } from './tables.ts'

/** Fetches maps, decodes them, shrinks those that are too large and cuts them up; and works out the shapes of small worlds, and noise for a headset. Each step would hold up the picture if the page did it. */
export type Order = { url: string } & ({ kind: 'map'; widest: number } | { kind: 'shape' } | { kind: 'noise' })

/** A map as strips, from the bottom up. */
export interface Strips {
  width: number
  height: number
  strips: ImageBitmap[]
}
export interface Goods {
  map: Strips
  shape: Shape
  noise: Tables
}
export type Delivery = { id: number; goods: Goods[keyof Goods] } | { id: number; error: string }

async function map(blob: Blob, widest: number): Promise<Strips> {
  let image = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  if (image.width > widest) {
    const full = image
    image = await createImageBitmap(full, { resizeWidth: widest, resizeHeight: (widest * full.height) / full.width, resizeQuality: 'high' })
    full.close()
  }
  // about what fits in beside drawing a frame: a megapixel where maps stop at 4096, as on a headset, and four elsewhere
  const { width, height } = image, tall = Math.min(height, (widest / 4) ** 2 / width)
  const strips = await Promise.all(Array.from({ length: height / tall }, (_, i) => createImageBitmap(image, 0, i * tall, width, tall)))
  image.close()
  return { width, height, strips }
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
    postMessage({ id, goods } satisfies Delivery, { transfer: 'strips' in goods ? goods.strips : [goods.position.buffer, goods.normal.buffer] })
  } catch (e) {
    postMessage({ id, error: String(e) } satisfies Delivery)
  }
})
