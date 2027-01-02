import { Box2, ClampToEdgeWrapping, DataTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, OrthographicCamera, PlaneGeometry, RedFormat, RepeatWrapping, RGBAFormat, ShaderMaterial, SRGBColorSpace, Texture, Vector2, WebGLCubeRenderTarget, WebGLRenderTarget, type IUniform, type WebGLRenderer } from 'three'
import { QUEST } from './headset.ts'
import { order } from './loader.ts'
import type { Body } from '../data/bodies.ts'
import { lookOf } from '../data/looks.ts'
import type { Creation } from '../sim/creation.ts'
import { drawWorld, HANDS } from './worlds.ts'

/** colour maps are decoded from sRGB by the GPU, data maps are left alone, grey maps take a quarter of the memory */
export type Kind = 'color' | 'data' | 'grey'

/** Phones and headsets run out of memory on 8k maps, and could not show the difference. A Quest's controllers count as a mouse. */
const WIDEST = matchMedia('(pointer: coarse)').matches || QUEST ? 4096 : 8192

/** Small maps stay in memory. Full maps come and go with the bodies on screen. */
export class Textures {
  private readonly small = new Map<string, Promise<Texture>>()
  /** settles when the full map asked for last is here, or will not come */
  private last: Promise<unknown> = Promise.resolve()
  /** called for every small map that arrives */
  onArrival: () => void = () => {}
  /** called when something is on its way to the graphics chip, which may hold up the frame */
  onSend: () => void = () => {}
  /** what waits for the next frame, once there are any */
  private readonly queue: (() => void)[] = []
  private running = false
  private baker: ShaderMaterial | null = null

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

  /** Make room for a little work in this frame. */
  tick() {
    this.running = true
    this.queue.shift()?.()
  }

  /** Unpacked, a full map takes 128 MB. So they come one at a time, and not at all once `off` says that nobody waits for them. */
  hi(name: string, kind: Kind, off?: AbortSignal): Promise<Texture> {
    const map = this.last.then(() => this.load(`textures/${name}.avif`, kind, off))
    this.last = map.catch(() => {})
    return map
  }

  private readonly faces = new Map<number, Promise<Texture>>()
  /** The small colour map of any body, or of its ground where clouds hide that, for a hologram or for its pieces. */
  face(b: Body, ground = false): Promise<Texture> | undefined {
    const { world } = b, look = lookOf(b)
    if (!world) return look?.surface && ground ? this.lo(look.surface.map, 'color') : look?.map ? this.lo(look.map, 'color') : undefined
    const key = 2 * world.seed + +ground
    let t = this.faces.get(key)
    if (!t) {
      this.faces.set(key, t = this.made(world, false, look!.shader === 'gas').then(({ color, relief, clouds, lights, ground: below }) => {
        const use = ground && below || color!
        for (const other of [color, relief, clouds, lights, below]) if (other !== use) other?.dispose()
        return use
      }))
      t.catch(() => this.faces.delete(key))
      // A handful is enough to come back to.
      for (const [old, map] of this.faces) if (this.faces.size > 6 && old !== key) { this.faces.delete(old); void map.then((m) => m.dispose(), () => {}) }
    }
    return t
  }

  /** The maps of an invented world: its colours, its relief and its clouds, as far as it has them. Small ones are there first. */
  async made(world: Creation, full: boolean, gas: boolean, off?: AbortSignal) {
    // A large one of rock takes ten seconds of work, which only a processor with many hands gets done in time.
    const width = full ? gas || WIDEST < 8192 || HANDS < 3 ? 2048 : 4096 : 1024, maps: { color?: Texture; relief?: Texture; clouds?: Texture; ground?: Texture; lights?: Texture } = {}
    try {
      for (const { from, sheets } of drawWorld(world, width, off)) for (const [name, image] of Object.entries(await sheets) as [keyof typeof maps, ImageBitmap | undefined][]) {
        if (!image) continue
        try {
          const t = maps[name] ??= this.blank(image.width, image.width / 2, name === 'color' || name === 'ground' ? 'color' : 'data'), at = name === 'clouds' || name === 'lights' ? from / 2 : from
          await this.lay(image, t, at, WIDEST, off)
        } finally { image.close() }
      }
    } catch (e) {
      Object.values(maps).forEach((t) => t.dispose())
      throw e
    }
    return maps
  }

  /** Room for a map, until all of it is there. */
  private blank(width: number, height: number, kind: Kind) {
    const t = new DataTexture(null, width, height)
    t.colorSpace = kind === 'color' ? SRGBColorSpace : NoColorSpace
    t.format = kind === 'grey' ? RedFormat : RGBAFormat
    t.wrapS = RepeatWrapping
    t.wrapT = ClampToEdgeWrapping
    t.minFilter = LinearMipmapLinearFilter
    t.magFilter = LinearFilter
    t.generateMipmaps = true
    t.mipmapsAutoUpdate = false
    t.anisotropy = Math.min(QUEST ? 4 : 8, this.renderer.capabilities.getMaxAnisotropy())
    t.source.dataReady = false // only make room for it
    return t
  }

  /** Copy a picture into a map, one strip a frame, as all of a large one would hold up several. */
  private async lay(image: ImageBitmap, t: Texture, at: number, widest: number, off?: AbortSignal) {
    // Firefox uploads cropped ImageBitmaps from row zero. Keep one bitmap and select the rows at upload time.
    const source = new Texture(image), strip = new Box2(), to = new Vector2(), { width, height } = image
    const rows = Math.max(1, Math.floor((widest / 4) ** 2 / width)) // one megapixel per frame on a headset, four on desktop
    for (let y = 0; y < height; y += rows) {
      if (this.running) await new Promise<void>((next) => this.queue.push(next))
      off?.throwIfAborted()
      if (at + y === 0) this.send(t)
      strip.min.set(0, y)
      strip.max.set(width, Math.min(height, y + rows))
      t.mipmapsAutoUpdate = at + strip.max.y === (t.image as { height: number }).height
      this.renderer.copyTextureToTexture(source, t, strip, to.set(0, at + y))
      this.onSend()
    }
  }

  private async load(url: string, kind: Kind, off?: AbortSignal): Promise<Texture> {
    off?.throwIfAborted()
    const widest = Math.min(WIDEST, this.renderer.capabilities.maxTextureSize)
    const image = await order({ kind: 'map', url, widest })
    const t = this.blank(image.width, image.height, kind)
    try {
      await this.lay(image, t, 0, widest, off)
    } catch (e) {
      t.dispose()
      throw e
    } finally {
      image.close()
    }
    return t
  }

  /** Wrap a panorama around a cube, which is quicker to look things up in: it has no poles and no seam. */
  cube(map: Texture): WebGLCubeRenderTarget {
    const { minFilter, generateMipmaps } = map, { width } = map.image as { width: number }
    const cube = new WebGLCubeRenderTarget(width / 4, { minFilter, generateMipmaps, depthBuffer: false }).fromEquirectangularTexture(this.renderer, map)
    map.dispose()
    this.onSend()
    return cube
  }

  /** Have the graphics card work something out for every point of a small table. */
  bake(fragmentShader: string, uniforms: Record<string, IUniform>, width: number, height: number) {
    const table = new WebGLRenderTarget(width, height, { type: HalfFloatType, depthBuffer: false })
    const material = new ShaderMaterial({ uniforms, fragmentShader, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', depthTest: false, depthWrite: false })
    const sheet = new Mesh(new PlaneGeometry(2, 2), material)
    this.renderer.setRenderTarget(table)
    this.renderer.render(sheet, new OrthographicCamera())
    this.renderer.setRenderTarget(null)
    sheet.geometry.dispose()
    // keep the last one, or its program would have to be compiled again for the next
    this.baker?.dispose()
    this.baker = material
    return table
  }

  /** Hand a texture to the graphics card now, rather than in the middle of the picture that first needs it. */
  send(t: Texture) {
    t.needsUpdate = true
    this.renderer.initTexture(t)
    this.onSend()
  }
}
