import { ClampToEdgeWrapping, ImageBitmapLoader, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RedFormat, RepeatWrapping, RGBAFormat, SRGBColorSpace, Texture, type WebGLRenderer } from 'three'

/** colour maps are decoded from sRGB by the GPU, data maps are left alone, grey maps take a quarter of the memory */
export type Kind = 'color' | 'data' | 'grey'

const loader = new ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' })

/** Phones run out of memory on 8k maps, and could not show the difference. */
const WIDEST = matchMedia('(pointer: coarse)').matches ? 4096 : 8192

/** Small maps stay in memory. Full maps come and go with the bodies on screen. */
export class Textures {
  private readonly small = new Map<string, Promise<Texture>>()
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

  hi(name: string, kind: Kind): Promise<Texture> {
    return this.load(`textures/${name}.avif`, kind)
  }

  private async load(url: string, kind: Kind): Promise<Texture> {
    let image = (await loader.loadAsync(import.meta.env.BASE_URL + url)) as ImageBitmap
    const most = Math.min(WIDEST, this.renderer.capabilities.maxTextureSize)
    if (image.width > most) {
      const full = image
      image = await createImageBitmap(full, { resizeWidth: most, resizeHeight: (most * full.height) / full.width, resizeQuality: 'high' })
      full.close()
    }
    const t = new Texture(image as unknown as HTMLImageElement)
    t.colorSpace = kind === 'color' ? SRGBColorSpace : NoColorSpace
    t.format = kind === 'grey' ? RedFormat : RGBAFormat
    t.wrapS = RepeatWrapping
    t.wrapT = ClampToEdgeWrapping
    t.minFilter = LinearMipmapLinearFilter
    t.magFilter = LinearFilter
    t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    t.needsUpdate = true
    this.renderer.initTexture(t)
    image.close()
    return t
  }
}
