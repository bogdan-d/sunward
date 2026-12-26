import { AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Group, InterleavedBuffer, InterleavedBufferAttribute, LineSegments, Mesh, Points, ShaderMaterial, SphereGeometry, type IUniform, type Texture } from 'three'
import type { Textures } from './textures.ts'

/** Added light behind everything. Not flagged transparent, because three would then draw it after the planets. */
const backdrop = { blending: AdditiveBlending, depthTest: false, depthWrite: false } as const

/** Everything here is infinitely far away: it turns with the camera but never gets closer. */
const FAR = 'vec4 far(vec3 d) { vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0); p.z = 0.0; return p; }'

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
  private readonly map: IUniform<Texture | null> = { value: null }
  private readonly milkyWay: Mesh

  constructor(private readonly textures: Textures, private readonly scale: IUniform<number>) {
    this.milkyWay = new Mesh(
      new SphereGeometry(1, 64, 32),
      new ShaderMaterial({
        uniforms: { uMap: this.map, uGlow: this.glow },
        vertexShader: `varying vec3 vDir; ${FAR} void main() { vDir = position; gl_Position = far(position); }`,
        // the panorama is laid out in right ascension and declination; turn scene axes back to the equator
        fragmentShader: `
          uniform sampler2D uMap; uniform float uGlow; varying vec3 vDir;
          float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
          void main() {
            vec3 d = normalize(vDir);
            const float c = 0.917482, s = 0.397777;
            vec3 q = vec3(d.x, -d.z * c - d.y * s, d.y * c - d.z * s);
            float u = 0.5 - atan(q.y, q.x) / 6.2831853, v = 0.5 + asin(clamp(q.z, -1.0, 1.0)) / 3.14159265;
            vec2 at = vec2(u, v), wrapped = vec2(fract(u + 0.5) - 0.5, v);
            vec2 dx = abs(dFdx(u)) < abs(dFdx(wrapped.x)) ? dFdx(at) : dFdx(wrapped), dy = abs(dFdy(u)) < abs(dFdy(wrapped.x)) ? dFdy(at) : dFdy(wrapped);
            vec3 light = pow(textureGrad(uMap, at, dx * 1.9, dy * 1.9).rgb, vec3(2.4));
            gl_FragColor = vec4(light * 0.52 * uGlow + (grain(gl_FragCoord.xy) - 0.5) * 0.0006, 1.0);
          }`,
        side: BackSide, depthTest: false, depthWrite: false,
      }),
    )
    this.milkyWay.renderOrder = -10
    this.figures = new LineSegments(
      new BufferGeometry(),
      new ShaderMaterial({
        uniforms: { uOpacity: { value: 0 } },
        vertexShader: `${FAR} void main() { gl_Position = far(position); }`,
        fragmentShader: 'uniform float uOpacity; void main() { gl_FragColor = vec4(vec3(0.42, 0.58, 0.85) * uOpacity * 0.30, 1.0); }',
        ...backdrop,
      }),
    )
    this.figures.renderOrder = -8
    this.figures.visible = false
    this.group.add(this.milkyWay, this.figures)
  }

  async load() {
    const base = import.meta.env.BASE_URL
    const [stars, sky, map] = await Promise.all([
      fetch(`${base}data/stars.bin`).then((r) => r.arrayBuffer()),
      fetch(`${base}data/sky.json`).then((r) => r.json() as Promise<SkyData>),
      this.textures.lo('milkyway', 'data'),
    ])
    this.map.value = map
    this.data = sky
    this.group.add(this.makeStars(stars))
    this.figures.geometry.setAttribute('position', new BufferAttribute(new Float32Array(sky.segments.flat()), 3))
    this.group.traverse((o) => (o.frustumCulled = false))
  }

  /** Swap in the full panorama once the page has settled. */
  async sharpen() {
    this.map.value = await this.textures.hi('milkyway', 'data')
  }

  private makeStars(data: ArrayBuffer) {
    const g = new BufferGeometry()
    // 8 bytes per star: x, y, z as int16, then magnitude and colour as uint8
    g.setAttribute('position', new InterleavedBufferAttribute(new InterleavedBuffer(new Int16Array(data), 4), 3, 0, true))
    g.setAttribute('aLook', new InterleavedBufferAttribute(new InterleavedBuffer(new Uint8Array(data), 8), 2, 6, false))
    const stars = new Points(
      g,
      new ShaderMaterial({
        uniforms: { uScale: this.scale },
        vertexShader: `
          attribute vec2 aLook; uniform float uScale; varying vec3 vColor; ${FAR}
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
            gl_Position = far(position);
            gl_PointSize = size * uScale * 1.7;
          }`,
        fragmentShader: `varying vec3 vColor; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if (r > 1.0) discard; gl_FragColor = vec4(vColor * exp(-r * 4.5), 1.0); }`,
        ...backdrop,
      }),
    )
    stars.renderOrder = -9
    return stars
  }
}
