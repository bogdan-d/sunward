import { BufferAttribute, BufferGeometry, Color, CustomBlending, DataTexture, FrontSide, DoubleSide, Group, LinearFilter, LinearMipmapLinearFilter, Matrix3, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, RGBAFormat, type ShaderMaterial, Texture, Vector2, Vector3, Vector4, type IUniform, MathUtils } from 'three'
import { body, type Body } from '../data/bodies.ts'
import { type Creation, depthOf, madeOf } from '../sim/creation.ts'
import { LOOKS, lookOf, type Air, type Look, type RingBand, type Rings } from '../data/looks.ts'
import type { State } from '../sim/world.ts'
import { aftermath } from '../sim/aftermath.ts'
import { PELE, RED_SPOT } from '../sim/weather.ts'
import type { RingState } from '../sim/rings.ts'
import airGlsl from './glsl/air.glsl?raw'
import bodyVert from './glsl/body.vert?raw'
import cutGlsl from './glsl/cut.glsl?raw'
import depthGlsl from './glsl/depth.glsl?raw'
import citiesGlsl from './glsl/cities.glsl?raw'
import earthFrag from './glsl/earth.frag?raw'
import gasFrag from './glsl/gas.frag?raw'
import lightGlsl from './glsl/light.glsl?raw'
import mantleFrag from './glsl/mantle.frag?raw'
import ringFrag from './glsl/ring.frag?raw'
import ringVert from './glsl/ring.vert?raw'
import rockFrag from './glsl/rock.frag?raw'
import scatterGlsl from './glsl/scatter.glsl?raw'
import shellFrag from './glsl/shell.frag?raw'
import shellVert from './glsl/shell.vert?raw'
import { Ball, ROUND } from './ball.ts'
import { trackEye } from './eye.ts'
import { aurora, eruption, geysers } from './glow.ts'
import { QUEST } from './headset.ts'
import type { Lighting } from './lighting.ts'
import { order } from './loader.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'
import { terrain } from './terrain.ts'
import type { Kind, Textures } from './textures.ts'

const BLACK = pixel(0, 0, 0)
const WHITE = pixel(255, 255, 255)
const FLAT = pixel(128, 128, 128)

function pixel(r: number, g: number, b: number) {
  const t = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1)
  t.needsUpdate = true
  return t
}

type Uniforms = Record<string, IUniform>
/** small maps for everything far away, full ones up close, and what radar or infrared sees under the clouds */
type Maps = 'small' | 'full' | 'under'

/** One world: its surface, its air and its rings, all lit from true positions. */
export class PlanetView {
  readonly group = new Group()
  readonly body: Body
  private readonly world?: Creation
  private readonly look: Look
  private readonly surface: Mesh<BufferGeometry, ShaderMaterial>
  private readonly distant: Mesh
  private readonly shell?: Mesh<BufferGeometry, ShaderMaterial>
  localIce = false
  private readonly ringMesh?: Mesh<BufferGeometry, ShaderMaterial>
  private debris?: Mesh<BufferGeometry, ShaderMaterial>
  /** what glows above it */
  private readonly wisps?: Mesh
  private readonly atmosphere?: ReturnType<Textures['bake']>
  private disposed = false
  private readonly eye = new Vector3()
  private readonly spin = new Matrix3()
  readonly strain = new Vector4(0, 0, 0, 0)
  readonly impact = new Vector4(0, 0, 0, 0)
  private readonly scar = new Vector4(0, 0, 0, 0)
  private stripped = false
  private borrowed = false
  private readonly uniforms: Uniforms
  private first: Promise<unknown> | null = null
  private ball = ROUND
  /** the maps asked for, the maps in use, and when to ask again if they failed to arrive */
  private wanted: Maps = 'small'
  private showing: Maps | null = null
  private retry: number | null = null
  /** calls off the maps asked for */
  private call = new AbortController()
  /** full-size maps in use, to be freed when they are replaced */
  private large: Texture[] = []
  /** the small maps of an invented world, which nobody else has */
  private small: Texture[] = []
  private minor?: Awaited<ReturnType<Textures['made']>>
  /** how far the world has been cut open, 0 to 1 */
  readonly cut: IUniform<number> = { value: 0 }
  /** how far from its middle there is anything to see, in radii */
  readonly reach: number
  /** asked to show what lies under the clouds */
  unveiled = false

  constructor(of: Body, private readonly textures: Textures, readonly lighting: Lighting, time: IUniform<number>, cutaway: Uniforms) {
    const id = of.template ?? of.id
    this.body = body(id)
    this.world = of.world
    const look = (this.look = lookOf(of)!)
    const polar = look.shape || of.world ? 1 : 1 - (this.body.flattening ?? 0)
    const axes = new Vector3(1, polar, 1)
    const profile = look.air ?? (!of.world && (id === 'moon' || id === 'mercury') ? LOOKS.earth!.air : undefined)
    const air = profile && airUniforms(profile)
    if (air) {
      this.atmosphere = textures.bake(airGlsl + depthGlsl, air, 128, 32)
      air.uSunlit!.value = this.atmosphere.texture
    }
    const shared: Uniforms = { ...lighting.uniforms, ...cutaway, uCut: this.cut, uEye: { value: this.eye }, uSpin: { value: this.spin }, uAxes: { value: axes }, uTime: time, uDry: { value: 0 } }
    this.uniforms = {
      ...shared,
      ...air,
      uStrain: { value: this.strain },
      uEmbers: { value: 0 },
      uImpact: { value: this.impact },
      uScar: { value: this.scar },
      uBlanket: { value: 1 },
      uCloudMark: { value: false },
      uMoisture: { value: 1 },
      uSteam: { value: 0 },
      uIceCover: { value: 0 },
      uMelt: { value: 0 },
      uShard: { value: 0 },
      uMap: { value: WHITE }, // a plain ball, until its map arrives
      uRelief: { value: FLAT },
      uReliefDepth: { value: this.world ? depthOf(this.world) : look.relief ?? 0 },
      uMapSize: { value: new Vector2(look.size, look.size / 2) },
      // An invented world has at least its colour until its maps are drawn.
      uTint: { value: of.world ? new Color(look.color) : new Color(...(look.tint ?? [1, 1, 1])) },
      uRough: { value: look.rough ?? 0 },
      uFlow: { value: look.flow ?? 0 },
      uStormy: { value: look.stormy ?? 0 },
      uStorm: { value: id === 'jupiter' && !of.world ? new Vector4(...RED_SPOT) : new Vector4() },
      uSurvey: { value: 0 },
      uNight: { value: BLACK },
      // What shines on the night side: our lamps, or something alive
      uLamp: { value: of.world && madeOf(of.world).glow ? new Color(madeOf(of.world).glow).multiplyScalar(0.8) : new Color(1.9, 1.25, 0.61) },
      uClouds: { value: BLACK },
      uCloudTurn: { value: 0 },
      uCloudCover: { value: 1 },
      uCity: { value: 0 },
      uMined: { value: 0 },
    }

    const defines: Record<string, string> = {}
    if (look.reliefMap) defines.RELIEF = ''
    if (look.shape) defines.SHAPED = ''
    if (!of.world) {
      if (id === 'jupiter') defines.JUPITER = ''
      if (id === 'moon') defines.CITY = ''
      if (id === 'mercury') defines.MINED = ''
    }
    if (air && look.shader === 'rock') defines.AIR = ''
    const veiled = QUEST && !!air
    if (veiled) defines.VEILED = ''
    // the other rings are drawn denser than life so they can be seen; only measured ones may cast a shadow
    if (typeof look.rings?.source === 'string' || of.world && look.rings) {
      defines.RINGS = ''
      this.uniforms.uRingMap = { value: BLACK }
      this.uniforms.uRingSpan = { value: new Vector2() }
    }
    const surface = look.shader === 'earth' ? earthFrag : look.shader === 'gas' ? gasFrag : rockFrag
    const frag = surface + mantleFrag
    const needsAir = look.shader === 'earth' || 'AIR' in defines
    this.surface = new Mesh(ROUND.at(1), paint({ uniforms: this.uniforms, defines, vertexShader: (veiled ? lightGlsl + airGlsl + scatterGlsl : '') + bodyVert, fragmentShader: noiseGlsl + lightGlsl + cutGlsl + (needsAir ? airGlsl : '') + (look.shader === 'earth' || id === 'moon' ? citiesGlsl : '') + frag }))
    this.surface.scale.copy(axes)
    this.group.add(this.surface)
    this.distant = new Mesh(this.surface.geometry, paint({
      uniforms: this.uniforms,
      vertexShader: bodyVert,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vNormal;
        uniform sampler2D uMap;
        uniform vec3 uSunDir, uTint;
        void main() {
          float day = max(dot(normalize(vNormal), uSunDir), 0.);
          gl_FragColor = vec4(texture2D(uMap, vUv).rgb * uTint * (.002 + day), 1.);
        }`,
    }))
    this.distant.scale.copy(axes)
    this.group.add(this.distant)

    if (profile) {
      this.shell = new Mesh(
        ROUND.at(1),
        paint({
          uniforms: { ...shared, ...air, uGap: { value: 0 } },
          // a headset gets by with half as many, except through thick haze
          defines: {
            ...(veiled ? { STEPS: profile.mie[0] > 0.3 ? 16 : 8, VEILED: '' } : { STEPS: id === 'earth' ? 22 : 16 }),
            ...(id === 'pluto' && { PLUTO_HAZE: '' }),
          },
          vertexShader: shellVert,
          fragmentShader: lightGlsl + airGlsl + scatterGlsl + shellFrag,
          side: FrontSide, depthWrite: false, transparent: true,
          blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
        }),
      )
      this.shell.scale.copy(axes)
      this.shell.renderOrder = 2
      this.group.add(this.shell)
    }
    if (look.rings) {
      this.ringMesh = this.makeRings(look.rings, shared)
      this.group.add(this.ringMesh)
    }
    if (id === 'earth') this.group.add((this.wisps = aurora(shared)))
    if (id === 'enceladus' && !of.world || of.world?.wonder === 'plumes') this.group.add((this.wisps = geysers(shared)))
    if (id === 'io' && !of.world) this.group.add((this.wisps = eruption(shared, PELE)))
    this.reach = Math.max(look.shape ? 2 : 1.1, profile ? 1 + profile.top : 0, look.rings ? look.rings.span[1] / this.girth : 0, id === 'enceladus' || of.world?.wonder === 'plumes' ? 2.3 : 0)
    this.group.traverse((o) => (o.frustumCulled = false))
    trackEye(this.group, this.eye)
  }

  /** Rings are given in kilometres, or in radii where the world was invented. */
  private get girth() { return this.world ? 1 : this.body.radius }

  /** The low-resolution maps and round sphere are shared with other worlds, unless this one was invented. */
  dispose() {
    this.disposed = true
    this.call.abort()
    this.small.forEach((t) => t.dispose())
    this.large.forEach((t) => t.dispose())
    this.ringMesh?.geometry.dispose()
    this.debris?.geometry.dispose()
    const ringMap = this.ringMesh?.material.uniforms.uRingMap?.value
    if (ringMap && ringMap !== BLACK) ringMap.dispose()
    this.atmosphere?.dispose()
    this.wisps?.geometry.dispose()
    if (this.ball !== ROUND) this.ball.dispose()
  }

  /** Load what is needed for a first look, once. */
  load(): Promise<unknown> {
    const { look } = this
    return (this.first ??= Promise.all([this.ask('small'), look.shape && this.loadShape(look.shape), look.rings && this.loadRings(look.rings)]))
  }

  /** Ask for the full-size maps, or let them go. Safe to call every frame. */
  detail(want: boolean) {
    if (want && !this.first) this.load().catch(() => {})
    if (!want) this.unveiled = false
    const maps = want ? (this.unveiled || this.stripped ? 'under' : 'full') : 'small'
    if (this.retry === null ? maps === this.wanted : performance.now() < this.retry) return
    this.ask(maps).catch(() => {}) // the ones already showing will do for a while
  }

  private async ask(maps: Maps) {
    this.call.abort()
    this.call = new AbortController()
    this.wanted = maps
    this.retry = null
    try {
      await this.show(maps, this.call.signal)
    } catch (e) {
      this.retry = performance.now() + 10000
      throw e
    }
  }

  /** Is there anything to see yet? */
  get isLoaded() {
    return this.showing !== null
  }

  /** without its clouds, and their map replaced by what lies under them */
  private get bare() {
    return this.showing === 'under'
  }

  /** Are the maps it asked for still on their way? */
  get isLoading() {
    return this.wanted !== this.showing && this.retry === null
  }

  /** Its maps take seconds to draw, so they are kept while it is near, wherever the pilot looks. */
  get isMade() { return !!this.world }

  get isDetailed() {
    return this.wanted !== 'small'
  }

  get cloudMap(): Texture {
    return this.uniforms[this.look.shader === 'earth' ? 'uClouds' : 'uMap']!.value
  }

  /** The surface as it is drawn now, for something laid closely over it. */
  get skin() { return this.surface.geometry }
  /** Shared with the pieces of a broken world. The map can still change between its small and full size. */
  get coat() { return { map: this.uniforms.uMap!, tint: this.uniforms.uTint! as IUniform<Color> } }

  get ringMap(): Texture | undefined { return this.uniforms.uRingMap?.value }

  private beneath?: Texture | null

  /** Use the radar or infrared surface beneath a permanent cloud cover, without changing the orbital view. */
  get groundMap(): Texture {
    if (!this.look.surface || this.bare || this.world) return this.world && this.beneath || this.uniforms.uMap!.value
    if (this.beneath === undefined) {
      this.beneath = null
      void this.textures.lo(this.look.surface.map, 'color').then(map => this.beneath = map).catch(() => {})
    }
    return this.beneath ?? this.uniforms.uMap!.value
  }
  coverGround() {
    this.surface.visible = this.distant.visible = false
    if (this.shell) this.shell.visible = false
  }

  /** Load a set of maps and swap it in, unless it has been called `off` by the time it arrives. */
  private async show(maps: Maps, off: AbortSignal) {
    const { look, textures, uniforms } = this
    if (this.world) return this.showMade(this.world, maps !== 'small', off)
    const slots: [slot: string, name: string, kind: Kind][] = []
    const map = maps === 'under' ? look.surface!.map : look.map
    if (map) slots.push(['uMap', map, 'color'])
    if (look.reliefMap) slots.push(['uRelief', look.reliefMap, 'data'])
    if (look.shader === 'earth') slots.push(['uRelief', 'earth-relief', 'data'], ['uNight', 'earth-night', 'grey'], ['uClouds', 'earth-clouds', 'grey'])
    const results = await Promise.allSettled(slots.map(([, name, kind]) => (maps === 'small' ? textures.lo(name, kind) : textures.hi(name, kind, off))))
    const loaded = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    const failed = loaded.length < slots.length
    // small maps are better than none, even if larger ones are on their way
    const late = off.aborted && (maps !== 'small' || this.isLoaded)
    if (failed || late) {
      if (maps !== 'small') loaded.forEach((t) => t.dispose())
      if (failed && !off.aborted) throw new Error(`Some maps of ${this.body.name} did not load`)
      return
    }
    slots.forEach(([slot], i) => (uniforms[slot]!.value = loaded[i]))
    if (!map) uniforms.uMap!.value = WHITE // Titan's haze has no features, only a colour
    this.large.forEach((t) => t.dispose())
    this.large = maps === 'small' ? [] : loaded
    this.showing = maps
  }

  /** The same for a world whose maps are drawn on the spot. The small ones stay, to fall back on. */
  private async showMade(world: Creation, full: boolean, off: AbortSignal) {
    const use = (maps: Awaited<ReturnType<Textures['made']>>) => {
      const u = this.uniforms
      if (maps.color) u.uMap!.value = maps.color
      u.uTint!.value.setRGB(1, 1, 1)
      if (maps.relief) u.uRelief!.value = maps.relief
      if (maps.clouds) u.uClouds!.value = maps.clouds
      if (maps.lights) u.uNight!.value = maps.lights
      this.beneath = maps.ground
      if (maps.color) u.uMapSize!.value.set((maps.color.image as { width: number }).width, (maps.color.image as { height: number }).height)
    }
    if (!full && this.minor) use(this.minor)
    else {
      const maps = await this.textures.made(world, full, this.look.shader === 'gas', full || this.isLoaded ? off : undefined)
      const list = [maps.color, maps.relief, maps.clouds, maps.ground, maps.lights].filter((t) => !!t)
      if (this.disposed || off.aborted && full) return list.forEach((t) => t.dispose())
      use(maps)
      if (full) return this.keep(list, 'full')
      this.small = list
      this.minor = maps
    }
    this.keep([], 'small')
  }

  private keep(large: Texture[], showing: Maps) {
    this.large.forEach((t) => t.dispose())
    this.large = large
    this.showing = showing
  }

  /** `size` is its drawn radius, `pixels` its radius on screen. */
  update(state: State, size: number, pixels: number, embers = 0, ring?: RingState, experiment = false, ut = 0, kelvin?: number) {
    if (!this.first) void this.load().catch(() => {})
    // At a few pixels keep the mapped colour and phase. Eclipses and experiments still need the full lighting model.
    const simple = !experiment && pixels < 6 && !this.uniforms.uMined!.value && !this.cut.value && !this.lighting.uniforms.uOccluderCount.value[0]
    const { ice, dry, melt, steam, clouds, air } = terrain(state.body)
    const scar = state.body.scar
    if (scar) {
      const { heat, cover, gas } = aftermath(state.body, ut)!
      this.uniforms.uBlanket!.value = cover
      this.uniforms.uCloudMark!.value = gas
      this.scar.set(scar.site[0]!, scar.site[1]!, scar.site[2]!, gas && cover < .005 ? 0 : scar.radius)
      const active = scar.radius * Math.sqrt(heat)
      if (active > .00001 && active > this.impact.w) this.impact.copy(this.scar).setW(active)
    }
    else this.scar.w = 0
    this.uniforms.uSteam!.value = steam
    this.uniforms.uMoisture!.value = clouds
    this.stripped = this.body.id === 'venus' && !this.world && air < 0.10
    // Outside experiments the maps already show Earth's ice at its usual temperature.
    this.uniforms.uIceCover!.value = kelvin === undefined ? ice : 1 - MathUtils.smoothstep(kelvin, 238, 284) - MathUtils.smoothstep(kelvin, 293, 316)
    this.uniforms.uDry!.value = dry
    this.uniforms.uMelt!.value = melt
    this.uniforms.uEmbers!.value = embers
    this.uniforms.uShard!.value = state.body.remnant === 'fragment' ? 1 + (state.body.radius * 1.618 % 6.28) : 0
    this.group.scale.setScalar(size)
    this.spin.setFromMatrix4(ROTATION.makeRotationFromQuaternion(state.spin))
    this.surface.quaternion.copy(state.spin)
    this.shell?.quaternion.copy(state.spin)
    this.ringMesh?.quaternion.copy(state.spin)
    this.surface.geometry = this.distant.geometry = this.ball.at(pixels)
    this.surface.visible = !simple
    this.distant.visible = simple
    if (simple) this.distant.quaternion.copy(state.spin)
    if (this.shell) {
      this.uniforms.uAirScale!.value = air
      this.shell.visible = air > 0.001 && pixels > 3 && !this.bare && this.strain.w < 0.01
      // The transparent outer edge is diffuse. The inner edge must still fit the actual ground.
      this.shell.geometry = ROUND.at(Math.max(4, pixels * 0.5))
      this.shell.material.uniforms.uGap!.value = this.surface.geometry.userData.gap
      this.uniforms.uVeil!.value = this.shell.visible ? 1 : 0
    }
    if (this.look.surface && !this.world) {
      // radar and infrared see through the clouds, to a map with its own colours that does not drift
      this.uniforms.uFlow!.value = this.bare ? 0 : (this.look.flow ?? 0)
      this.uniforms.uTint!.value.setRGB(...(this.bare ? [1, 1, 1] as const : this.look.tint!))
    }
    if (this.ringMesh) this.ringMesh.visible = !this.localIce && pixels > 1.5 && this.strain.w < 0.1
    if (ring || this.debris) this.updateDebris(pixels > 1.5 ? ring : undefined, state.body.radius)
    if (this.wisps) this.wisps.visible = pixels > 20 && this.strain.w < 0.01 && dry < 0.4 && melt === 0
      && (this.body.id !== 'earth' || (air > 0.1 && this.lighting.uniforms.uStarCount.value > 0))
  }

  /** How far cities have spread, from 0 for today to 1 */
  set city(v: number) {
    this.uniforms.uCity!.value = v
    // The Moon borrows Earth's towns, and only once it has any.
    if (!v || this.body.id !== 'moon' || this.borrowed) return
    this.borrowed = true
    this.textures.lo('earth-night', 'grey').then((map) => { this.uniforms.uNight!.value = map }, () => { this.borrowed = false })
  }
  /** How much of it has been carried off, from 0 to 1 */
  set mined(v: number) { this.uniforms.uMined!.value = v }
  set cloudCover(v: number) { this.uniforms.uCloudCover!.value = v }
  get cloudOpacity(): number { return this.uniforms.uCloudCover!.value * this.uniforms.uMoisture!.value }
  set cloudTurn(v: number) { this.uniforms.uCloudTurn!.value = v }
  get cloudTurn(): number { return this.uniforms.uCloudTurn!.value }
  set cloudSurvey(v: number) { this.uniforms.uSurvey!.value = v }

  private updateDebris(state: RingState | undefined, radius: number) {
    if (!this.debris) {
      if (!state) return
      // Only a planet that acquires a ring needs the additional shadow calculation.
      const uniforms = { uDebris: { value: new Vector4() }, uDebrisFrame: { value: new Matrix3() }, uWake: { value: new Vector4() } }
      for (const mesh of [this.surface, this.shell]) if (mesh) {
        Object.assign(mesh.material.uniforms, uniforms)
        mesh.material.defines.DEBRIS_SHADOW = ''
        mesh.material.needsUpdate = true
      }
      this.debris = this.makeRings(undefined, { ...this.uniforms, ...uniforms })
      this.debris.onBeforeRender = this.surface.onBeforeRender
      this.debris.frustumCulled = false
      this.group.add(this.debris)
    }
    const u = this.debris.material.uniforms
    this.debris.visible = !!state
    if (!state) {
      u.uDebris!.value.z = 0
      return
    }
    const { ring, inner, outer, opacity, coverage, phase } = state
    const pole = POLE.fromArray(ring.pole)
    const radial = RADIAL.fromArray(ring.radial).applyAxisAngle(pole, coverage < 1 ? phase : 0)
    u.uDebrisFrame!.value.setFromMatrix4(ROTATION.makeBasis(radial, pole, ACROSS.crossVectors(radial, pole)))
    u.uDebris!.value.set(inner / radius, outer / radius, opacity, coverage)
    const gap = ring.gap
    u.uWake!.value.set((gap?.radius ?? 0) / radius, (gap?.width ?? 0) / radius, state.strength, phase)
    u.uIce!.value = ring.ice ? 0.9 : 0.38
  }

  private makeRings(rings: Rings | undefined, shared: Uniforms) {
    const [inner, outer] = rings ? [rings.span[0] / this.girth, rings.span[1] / this.girth] : [1, 2]
    const mesh = new Mesh(
      annulus(inner, outer),
      paint({
        defines: rings ? {} : { DEBRIS: '' },
        uniforms: {
          ...shared,
          uRingMap: { value: BLACK }, uRingSpan: { value: new Vector2(inner, outer) },
          uIce: { value: rings?.ice ?? 0 }, uBright: { value: rings?.bright ?? 1 }, uGrain: { value: rings ? rings.grain ?? 0 : 0.65 }, uMeasured: { value: typeof rings?.source === 'string' ? 1 : 0 },
          uArcs: { value: rings?.arcs ? new Vector4(...rings.arcs, 1) : new Vector4() },
        },
        vertexShader: ringVert, fragmentShader: noiseGlsl + lightGlsl + ringFrag,
        side: DoubleSide, depthWrite: false, transparent: true,
        blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      }),
    )
    mesh.renderOrder = 3
    return mesh
  }

  private async loadRings(rings: Rings) {
    const data = typeof rings.source === 'string'
      ? new Uint8Array(await (await fetch(`${import.meta.env.BASE_URL}data/${rings.source}.bin`)).arrayBuffer())
      : paintBands(rings.source, rings.span, rings.color ?? [1, 1, 1])
    if (this.disposed) return
    rings.profile = data
    const map = new DataTexture(data, data.length / 4, 1, RGBAFormat)
    map.minFilter = LinearMipmapLinearFilter
    map.magFilter = LinearFilter
    map.generateMipmaps = true
    map.anisotropy = 16
    this.textures.send(map)
    this.ringMesh!.material.uniforms.uRingMap!.value = map
    if (this.uniforms.uRingMap) {
      this.uniforms.uRingMap.value = map
      this.uniforms.uRingSpan!.value.set(rings.span[0] / this.girth, rings.span[1] / this.girth)
    }
  }

  /** Swap the sphere for the measured surface. */
  private async loadShape(name: string) {
    if (this.ball !== ROUND) return
    const { position, normal } = await order({ kind: 'shape', url: `data/shapes/${name}.bin` })
    if (this.disposed) return
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(position, 3))
    g.setAttribute('normal', new BufferAttribute(normal, 3))
    g.setAttribute('uv', ROUND.at(1).getAttribute('uv'))
    this.ball = new Ball(g, true)
  }
}

const ROTATION = new Matrix4()
const POLE = new Vector3(), RADIAL = new Vector3(), ACROSS = new Vector3()

const airUniforms = (a: Air): Uniforms => ({
  uAirScale: { value: 1 },
  uRayleigh: { value: new Vector3(...a.rayleigh) }, uRayleighHeight: { value: a.rayleighHeight },
  uMie: { value: new Vector3(...a.mie) }, uMieAbsorb: { value: new Vector3(...a.mieAbsorb) }, uMieHeight: { value: a.mieHeight },
  uOzone: { value: new Vector3(...(a.ozone ?? [0, 0, 0])) }, uAirTop: { value: a.top }, uSunlit: { value: null },
  uTop: { value: 1 + a.top }, uForward: { value: a.forward }, uBounce: { value: a.bounce }, uVeil: { value: 0 },
})

function annulus(inner: number, outer: number): BufferGeometry {
  const steps = 256
  const position: number[] = [], index: number[] = []
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI
    // straight edges cut inside the true circle, so step the outer rim out a little; the shader trims it
    for (const r of [inner * 0.999, outer / Math.cos(Math.PI / steps)]) position.push(Math.cos(a) * r, 0, Math.sin(a) * r)
    if (i < steps) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setIndex(index)
  return g
}

function paintBands(bands: readonly RingBand[], [from, to]: readonly [number, number], color: readonly [number, number, number]): Uint8Array {
  const n = 4096
  const out = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const [a, b] = [from + ((to - from) * i) / n, from + ((to - from) * (i + 1)) / n]
    let clear = 1
    for (const band of bands) {
      const covered = Math.max(0, Math.min(b, band.outer) - Math.max(a, band.inner)) / (b - a)
      clear *= 1 - covered * band.opacity
    }
    out.set([...color.map((c) => Math.round(255 * c)), Math.round(255 * (1 - clear))], i * 4)
  }
  return out
}
