import { AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Group, InterleavedBuffer, InterleavedBufferAttribute, LineSegments, Mesh, Points, Vector3, Vector4, type ShaderMaterial, type IUniform, type Texture, type WebGLCubeRenderTarget } from 'three'
import { lightYears, towards, type System } from '../sim/neighbours.ts'
import { GALAXY, type StarCatalogue } from '../sim/star-map.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'
import type { Textures } from './textures.ts'

const HERE = new Vector3(), STAR = new Vector3()

/** Added light behind everything. Not flagged transparent, because three would then draw it after the planets' air. */
const backdrop = { blending: AdditiveBlending, depthWrite: false } as const

/**
 * Everything here is infinitely far away: it turns with the camera but never gets closer. See `last` for when
 * it is drawn.
 */
const FAR = `
  vec4 far(vec3 d) {
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
    #ifdef USE_REVERSED_DEPTH_BUFFER
      p.z = 0.0;
    #else
      p.z = p.w;
    #endif
    return p;
  }`

export interface SkyData {
  segments: number[][]
  names: [name: string, x: number, y: number, z: number][]
  stars: [name: string, x: number, y: number, z: number][]
}

export class Sky {
  readonly group = new Group()
  readonly figures: LineSegments<BufferGeometry, ShaderMaterial>
  data!: SkyData
  /** the Milky Way fades out through a telescope, where its picture runs out of detail */
  readonly glow = { value: 1 }
  /** Position and Einstein radius in scene units. Each eye computes its own apparent direction. */
  readonly lens = { value: new Vector4(0, 0, 0, 0) }
  readonly map: IUniform<Texture | null> = { value: null }
  private cube: WebGLCubeRenderTarget | null = null
  private readonly milkyWay: Mesh
  /** the same galaxy from far outside, as the other side of the gate has it */
  private readonly island: Mesh<BoxGeometry, ShaderMaterial>
  /** our own Sun as one star among the others, with a fine ring around it */
  private readonly home: Points<BufferGeometry, ShaderMaterial>
  private stars: Points | null = null
  /** the sky as it is from home, kept while it is drawn from another star */
  private ours?: { stars: Int16Array; figures: Float32Array }
  private from?: string
  /** Drawn from another star? */
  get away() { return (this.from ?? 'sun') !== 'sun' }

  /**
   * Draw it after the worlds, so that nothing is spent on the part behind them? That takes a depth buffer which can tell the
   * furthest of them from infinity.
   */
  set last(on: boolean) {
    this.parts.forEach((part, i) => (part.renderOrder = (on ? 1 : -9) + i))
  }

  private get parts() {
    return [this.milkyWay, this.island, ...(this.stars ? [this.stars] : []), this.figures, this.home]
  }

  constructor(private readonly textures: Textures, private readonly scale: IUniform<number>) {
    this.milkyWay = new Mesh(
      new BoxGeometry(2, 2, 2), // the fragment shader needs only a direction
      paint({
        uniforms: { uMap: this.map, uGlow: this.glow, uLens: this.lens },
        vertexShader: `varying vec3 vDir; ${FAR} void main() { vDir = position; gl_Position = far(position); }`,
        // the panorama is laid out in right ascension and declination; turn scene axes back to the equator
        fragmentShader: `
          uniform samplerCube uMap; uniform float uGlow; uniform vec4 uLens; varying vec3 vDir;
          float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
          void main() {
            vec3 d = normalize(vDir);
            if (uLens.w > 0.) {
              vec3 axis = uLens.xyz - cameraPosition;
              vec3 delta = d - normalize(axis);
              float b2 = dot(delta,delta) * dot(axis,axis) / (uLens.w * uLens.w);
              d = normalize(d - delta * (1. - smoothstep(16.,49.,b2)) / max(b2, .25));
            }
            const float c = 0.917482, s = 0.397777;
            vec3 light = pow(textureCube(uMap, vec3(d.x, d.y * c - d.z * s, d.z * c + d.y * s), 0.9).rgb, vec3(2.4)); // a little softened
            gl_FragColor = vec4(light * 0.52 * uGlow + (grain(gl_FragCoord.xy) - 0.5) * 0.0006, 1.0);
          }`,
        side: BackSide, depthWrite: false,
      }),
    )
    const inward = GALAXY.middle.clone().addScaledVector(GALAXY.pole, -GALAXY.middle.dot(GALAXY.pole)).normalize()
    this.island = new Mesh(new BoxGeometry(2, 2, 2), paint({
      uniforms: { uHere: { value: new Vector3() }, uU: { value: inward }, uV: { value: new Vector3().crossVectors(GALAXY.pole, inward) }, uN: { value: GALAXY.pole } },
      vertexShader: `varying vec3 vDir; ${FAR} void main() { vDir = position; gl_Position = far(position); }`,
      fragmentShader: noiseGlsl + `
        uniform vec3 uHere, uU, uV, uN; varying vec3 vDir;
        float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
        void main() {
          vec3 d = normalize(vDir), c = vec3(.0006, .0007, .0011);
          // Where the line of sight meets the disc, in thousands of light years from its middle
          float down = -dot(d, uN), t = dot(uHere, uN) / down;
          if (down > .02 && t > 0.) {
            vec3 at = uHere + d * t;
            vec2 g = vec2(dot(at, uU), dot(at, uV));
            float r = length(g), a = atan(g.y, g.x), soft = smoothstep(.02, .22, down);
            vec3 q = vec3(g * .16, 2.);
            float cloud = noise(q) + .5 * noise(q * 2.7 + 4.) + .25 * noise(q * 6.3);
            float arm = cos(4. * (a - log(max(r, .9) / 9.) / .227) + 1.1 + 1.3 * cloud), lane = smoothstep(.15, .75, cos(4. * (a - log(max(r, .9) / 9.) / .227) + .35 + 1.5 * cloud));
            float stuff = exp(-r / 12.5) * smoothstep(54., 36., r), stars = pow(max(noise(vec3(g * 2.1, 7.)), 0.), 3.);
            c += soft * (vec3(.42, .58, 1.) * stuff * (.16 + .75 * smoothstep(-.3, .9, arm) * (.55 + .6 * cloud)) * 1.15 + vec3(1., .72, .42) * (.85 * exp(-r * r / 22.) + .32 * exp(-r / 4.2)));
            c += soft * stuff * smoothstep(.1, .9, arm) * (vec3(1., .35, .42) * 1.9 * stars + vec3(.6, .8, 1.) * 1.3 * pow(max(noise(vec3(g * 5.3, 3.)), 0.), 4.));
            c *= 1. - .62 * lane * exp(-r / 16.) * smoothstep(2., 5., r);
          }
          // A few others, very far away
          vec3 cell = floor(d * 9.), f = fract(d * 9.) - .5;
          float pick = fract(sin(dot(cell, vec3(12.9, 78.2, 37.7))) * 4375.5);
          if (pick > .93) { vec3 w = f - .25 * vec3(fract(pick * 71.) - .5, fract(pick * 131.) - .5, fract(pick * 37.) - .5); w.y *= 1. + 3. * fract(pick * 11.); c += vec3(.9, .8, .7) * .10 * exp(-dot(w, w) * 900. * (1. + 4. * fract(pick * 17.))); }
          gl_FragColor = vec4(c + (grain(gl_FragCoord.xy) - .5) * .0006, 1.);
        }`,
      side: BackSide, depthWrite: false,
    }))
    this.island.visible = false
    this.figures = new LineSegments(
      new BufferGeometry(),
      paint({
        uniforms: { uOpacity: { value: 0 } },
        vertexShader: `${FAR} void main() { gl_Position = far(position); }`,
        fragmentShader: 'uniform float uOpacity; void main() { gl_FragColor = vec4(vec3(0.42, 0.58, 0.85) * uOpacity * 0.30, 1.0); }',
        ...backdrop,
      }),
    )
    this.figures.visible = false
    this.home = new Points(
      new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(3), 3)),
      paint({
        uniforms: { uScale: this.scale, uDir: { value: new Vector3() }, uBright: { value: 1 } },
        vertexShader: `uniform float uScale; uniform vec3 uDir; ${FAR} void main() { gl_Position = far(uDir); gl_PointSize = 34. * uScale; }`,
        fragmentShader: `
          uniform float uBright;
          void main() {
            float r = length(gl_PointCoord * 2. - 1.);
            vec3 star = vec3(1.9, 1.7, 1.3) * uBright * exp(-r * r * 90.);
            vec3 ring = vec3(.55, .42, .16) * smoothstep(.07, .0, abs(r - .86));
            gl_FragColor = vec4(star + ring, 1.);
          }`,
        ...backdrop,
      }),
    )
    this.home.visible = false
    this.group.add(this.milkyWay, this.island, this.figures, this.home)
  }

  /** Show where the Sun is, and how bright by its magnitude, or nothing when this is its own system. */
  sol(direction?: Vector3, magnitude = 0) {
    this.home.visible = !!direction
    if (!direction) return
    const u = this.home.material.uniforms
    u.uDir!.value.copy(direction)
    u.uBright!.value = 1.2 * 10 ** (-.13 * magnitude)
  }

  /** Redraw the stars as they stand seen from another one, or as they are at home. The Milky Way is too far away to change. */
  stand(system?: System, map?: StarCatalogue) {
    const key = system && map ? system.id : 'sun'
    if (!this.stars || key === (this.from ?? 'sun')) return
    this.from = key
    // From outside, the band of light is a wheel, and no single star can be told apart.
    const outside = system?.id === 'beyond'
    this.island.visible = outside
    this.milkyWay.visible = this.stars.visible = !outside
    if (outside) this.island.material.uniforms.uHere!.value.copy(towards(system!)).multiplyScalar(lightYears(system!)).sub(GALAXY.middle).divideScalar(1000)
    const places = (this.stars.geometry.attributes.position as InterleavedBufferAttribute).data, looks = (this.stars.geometry.attributes.aLook as InterleavedBufferAttribute).data
    const lines = this.figures.geometry.attributes.position as BufferAttribute
    // The two are views of the same bytes.
    const to = places.array as Int16Array, shown = looks.array as Uint8Array, ends = lines.array as Float32Array
    const { stars, figures } = this.ours ??= { stars: to.slice(), figures: ends.slice() }
    to.set(stars)
    ends.set(figures)
    if (system && map) {
      const here = towards(system, HERE).multiplyScalar(lightYears(system))
      for (let i = 0; i < map.depths.length; i++) {
        const depth = map.depths[i]!
        if (!depth) continue
        STAR.fromArray(stars, 4 * i).normalize().multiplyScalar(depth).sub(here)
        const away = STAR.length()
        // The star that the ship is at is a sun now.
        const magnitude = away < 0.15 + depth * 1e-4 ? 9 : shown[8 * i + 6]! / 25 - 1.5 + 5 * Math.log10(away / depth)
        STAR.multiplyScalar(32767 / away).toArray(to, 4 * i)
        shown[8 * i + 6] = Math.max(0, Math.min(255, (magnitude + 1.5) * 25))
      }
      map.list.figures.forEach((depth, i) => {
        if (depth) STAR.fromArray(figures, 3 * i).multiplyScalar(depth).sub(here).normalize().toArray(ends, 3 * i)
      })
    }
    places.needsUpdate = looks.needsUpdate = lines.needsUpdate = true
  }

  async load() {
    const base = import.meta.env.BASE_URL
    const [stars, sky, map] = await Promise.all([
      fetch(`${base}data/stars.bin`).then((r) => r.arrayBuffer()),
      fetch(`${base}data/sky.json`).then((r) => r.json() as Promise<SkyData>),
      this.textures.lo('milkyway', 'data'),
    ])
    this.wrap(map)
    this.data = sky
    this.group.add((this.stars = this.makeStars(stars)))
    this.figures.geometry.setAttribute('position', new BufferAttribute(new Float32Array(sky.segments.flat()), 3))
    this.group.traverse((o) => (o.frustumCulled = false))
  }

  /** Swap in the full panorama once the page has settled. */
  async sharpen() {
    this.wrap(await this.textures.hi('milkyway', 'data'))
  }

  private wrap(map: Texture) {
    this.cube?.dispose()
    this.cube = this.textures.cube(map)
    this.map.value = this.cube.texture
  }

  private makeStars(data: ArrayBuffer) {
    const g = new BufferGeometry()
    // 8 bytes per star: x, y, z as int16, then magnitude and colour as uint8
    g.setAttribute('position', new InterleavedBufferAttribute(new InterleavedBuffer(new Int16Array(data), 4), 3, 0, true))
    g.setAttribute('aLook', new InterleavedBufferAttribute(new InterleavedBuffer(new Uint8Array(data), 8), 2, 6, false))
    const stars = new Points(
      g,
      paint({
        uniforms: { uScale: this.scale, uLens: this.lens },
        vertexShader: `
          attribute vec2 aLook; uniform float uScale; uniform vec4 uLens; varying vec3 vColor; ${FAR}
          vec3 blackbody(float t) { // t in thousands of kelvin
            return clamp(vec3(t < 6.6 ? 1.0 : 1.292936 * pow(t * 10.0 - 60.0, -0.1332047), t < 6.6 ? 0.390082 * log(t * 10.0) - 0.631841 : 1.129891 * pow(t * 10.0 - 60.0, -0.0755148), t >= 6.6 ? 1.0 : t <= 1.9 ? 0.0 : 0.543207 * log(t * 10.0 - 10.0) - 1.196254), 0.0, 1.0);
          }
          void main() {
            float mag = aLook.x / 25.0 - 1.5, bv = aLook.y / 100.0 - 0.4;
            float kelvin = 4.6 * (1.0 / (0.92 * bv + 1.7) + 1.0 / (0.92 * bv + 0.62));
            float flux = pow(10.0, -0.4 * (mag - 3.0));
            float size = 1.5 + 1.15 * pow(flux, 0.26);
            vec3 c = blackbody(clamp(kelvin, 2.0, 25.0));
            vColor = mix(vec3(dot(c, vec3(0.3333))), c * c, 0.85) * min(0.055 + 0.50 * pow(flux, 0.66), 9.0);
            // Invert the point lens for discrete stars so the primary image moves outwards.
            vec3 dir = position;
            if (uLens.w > 0.) {
              vec3 axis = uLens.xyz - cameraPosition;
              vec3 delta = dir - normalize(axis);
              float b2 = dot(delta,delta) * dot(axis,axis) / (uLens.w * uLens.w);
              if (b2 < 49.) {
                float shift = (sqrt(1. + 4. / max(b2, 1e-8)) - 1.) * .5 * (1. - smoothstep(16.,49.,b2));
                dir += delta * shift;
                size *= 1. + min(1.5, shift);
              }
            }
            gl_Position = far(dir);
            gl_PointSize = size * uScale * 1.7;
          }`,
        fragmentShader: `varying vec3 vColor; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if (r > 1.0) discard; gl_FragColor = vec4(vColor * exp(-r * 4.5), 1.0); }`,
        ...backdrop,
      }),
    )
    return stars
  }
}
