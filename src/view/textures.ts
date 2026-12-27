import { ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RedFormat, RepeatWrapping, RGBAFormat, SRGBColorSpace, Texture, type WebGLRenderer } from 'three'
import { QUEST } from './headset.ts'
import type { Delivery, Order } from './map.worker.ts'

/** colour maps are decoded from sRGB by the GPU, data maps are left alone, grey maps take a quarter of the memory */
export type Kind = 'color' | 'data' | 'grey'

let worker: Worker | null = null
/** what the worker has yet to deliver */
const waiting = new Map<number, { resolve: (image: ImageBitmap) => void; reject: (e: Error) => void }>()
let count = 0

function hire(): Worker {
  const w = new Worker(new URL('./map.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = ({ data }: MessageEvent<Delivery>) => {
    const { resolve, reject } = waiting.get(data.id)!
    waiting.delete(data.id)
    if ('image' in data) resolve(data.image)
    else reject(new Error(data.error))
  }
  w.onerror = () => {
    w.terminate()
    worker = null // a new one can try again
    waiting.forEach(({ reject }) => reject(new Error('The worker that loads maps broke down')))
    waiting.clear()
  }
  return w
}

const order = (url: string, widest: number) =>
  new Promise<ImageBitmap>((resolve, reject) => {
    worker ??= hire()
    worker.postMessage({ id: ++count, url: new URL(url, document.baseURI).href, widest } satisfies Order)
    waiting.set(count, { resolve, reject })
  })

/** Phones and headsets run out of memory on 8k maps, and could not show the difference. A Quest's controllers count as a mouse. */
const WIDEST = matchMedia('(pointer: coarse)').matches || QUEST ? 4096 : 8192

/** Small maps stay in memory. Full maps come and go with the bodies on screen. */
export class Textures {
  private readonly small = new Map<string, Promise<Texture>>()
  /** settles when the full map asked for last is here, or will not come */
  private last: Promise<unknown> = Promise.resolve()
  /** called for every small map that arrives */
  onArrival: () => void = () => {}

  constructor(private readonly renderer: WebGLRenderer) {}

  lo(name: string, kind: Kind): Promise<Texture> {
    let t = this.small.get(name)
    if (!t) {
      this.small.set(name, (t = this.load(`textures/lo/${name}.avif`, kind)))
      t.then(() => this.onArrival(), () => this.small.delete(name)) // a map that did not arrive can be asked for again
    }
    return t
  }

  /** How many small maps have been asked for. */
  get asked() {
    return this.small.size
  }

  /** Unpacked, a full map takes 128 MB. So they come one at a time, and not at all once `off` says that nobody waits for them. */
  hi(name: string, kind: Kind, off?: AbortSignal): Promise<Texture> {
    const map = this.last.then(() => this.load(`textures/${name}.avif`, kind, off))
    this.last = map.catch(() => {})
    return map
  }

  private async load(url: string, kind: Kind, off?: AbortSignal): Promise<Texture> {
    off?.throwIfAborted()
    const image = await order(import.meta.env.BASE_URL + url, Math.min(WIDEST, this.renderer.capabilities.maxTextureSize))
    if (off?.aborted) image.close()
    off?.throwIfAborted()
    const t = new Texture(image as unknown as HTMLImageElement)
    t.colorSpace = kind === 'color' ? SRGBColorSpace : NoColorSpace
    t.format = kind === 'grey' ? RedFormat : RGBAFormat
    t.wrapS = RepeatWrapping
    t.wrapT = ClampToEdgeWrapping
    t.minFilter = LinearMipmapLinearFilter
    t.magFilter = LinearFilter
    t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    this.send(t)
    image.close()
    return t
  }

  /** Hand a texture to the graphics card now, rather than in the middle of the picture that first needs it. */
  send(t: Texture) {
    t.needsUpdate = true
    this.renderer.initTexture(t)
  }
}
