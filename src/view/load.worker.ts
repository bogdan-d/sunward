import { fieldSounds } from './field-sounds.ts'
import { shape, type Shape } from './shape.ts'
import { tables, type Tables } from './tables.ts'
import type { Fracture } from './shards.ts'
import type { GalaxySamples } from '../sim/galaxy.ts'
import type { Settlement } from '../sim/settlement.ts'

/** Decode and shrink maps, build small worlds and make noise for the headset off the main thread. */
export type Order = { url: string } & ({ kind: 'map'; widest: number } | { kind: 'shape' } | { kind: 'fieldSounds' } | { kind: 'noise' } | { kind: 'rays' } | { kind: 'galaxy'; count: number } | { kind: 'settlement'; count: number } | { kind: 'fracture'; cut: [detail: number, plates: number, chunks: number] })

export interface Goods {
  map: ImageBitmap
  shape: Shape
  fieldSounds: ReturnType<typeof fieldSounds>
  noise: Tables
  rays: Uint16Array<ArrayBuffer>
  galaxy: GalaxySamples
  settlement: Settlement
  fracture: Fracture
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
    if (data.kind === 'rays') {
      const { lightTable } = await import('../sim/light-rays.ts')
      const goods = lightTable()
      return postMessage({ id, goods } satisfies Delivery, { transfer: [goods.buffer] })
    }
    if (data.kind === 'galaxy') {
      const { galacticDisks } = await import('../sim/galaxy.ts')
      const { population, checkpoints, sample } = galacticDisks(data.count)
      sample(60)
      return postMessage({ id, goods: { population, checkpoints } } satisfies Delivery,
        { transfer: [population.buffer, ...checkpoints.map(c => c.buffer)] })
    }
    if (data.kind === 'settlement') {
      const goods = (await import('../sim/settlement.ts')).settle(data.count)
      return postMessage({ id, goods } satisfies Delivery, { transfer: [goods.stars, goods.kinds, goods.seeds, goods.arrivals].map(a => a.buffer) })
    }
    if (data.kind === 'fracture') {
      const goods = (await import('./shards.ts')).fracture(...data.cut)
      return postMessage({ id, goods } satisfies Delivery, { transfer: Object.values(goods).map(a => a.buffer) })
    }
    if (data.kind === 'fieldSounds') {
      const goods = fieldSounds()
      return postMessage({ id, goods } satisfies Delivery, { transfer: [goods.wave.buffer] })
    }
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
