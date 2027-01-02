import { bake, type Creation, survey } from '../sim/creation.ts'

/** Draw some rows of an invented world's maps, or measure its ground. */
export type WorldOrder = { id: number; world: Creation } & ({ width: number; from: number; to: number } | { radius: number })
export interface Sheets { color: ImageBitmap; relief?: ImageBitmap; clouds?: ImageBitmap; ground?: ImageBitmap; lights?: ImageBitmap }
export type WorldDelivery = { id: number; sheets?: Sheets; heights?: Int16Array<ArrayBuffer>; error?: string }

const print = (data: Uint8ClampedArray<ArrayBuffer>, width: number) =>
  createImageBitmap(new ImageData(data, width), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })

addEventListener('message', async ({ data }: MessageEvent<WorldOrder>) => {
  const { id, world } = data
  try {
    if ('radius' in data) {
      const heights = survey(world, data.radius)
      return postMessage({ id, heights } satisfies WorldDelivery, { transfer: [heights.buffer] })
    }
    const { width, color, relief, clouds, ground, lights } = bake(world, data.width, data.from, data.to)
    const sheets: Sheets = { color: await print(color, width), relief: relief && await print(relief, width), clouds: clouds && await print(clouds, width / 2), ground: ground && await print(ground, width), lights: lights && await print(lights, width / 2) }
    postMessage({ id, sheets } satisfies WorldDelivery, { transfer: Object.values(sheets).filter(Boolean) as ImageBitmap[] })
  } catch (e) {
    postMessage({ id, error: String(e) } satisfies WorldDelivery)
  }
})
