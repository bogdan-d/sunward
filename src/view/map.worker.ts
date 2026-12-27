/** Fetches maps, decodes them and shrinks those that are too large. Each step would hold up the picture if the page did it. */
export interface Order {
  id: number
  url: string
  widest: number
}
export type Delivery = { id: number; image: ImageBitmap } | { id: number; error: string }

addEventListener('message', async ({ data: { id, url, widest } }: MessageEvent<Order>) => {
  try {
    const answer = await fetch(url)
    if (!answer.ok) throw new Error(`${url} answered ${answer.status}`)
    let image = await createImageBitmap(await answer.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    if (image.width > widest) {
      const full = image
      image = await createImageBitmap(full, { resizeWidth: widest, resizeHeight: (widest * full.height) / full.width, resizeQuality: 'high' })
      full.close()
    }
    postMessage({ id, image } satisfies Delivery, { transfer: [image] })
  } catch (e) {
    postMessage({ id, error: String(e) } satisfies Delivery)
  }
})
