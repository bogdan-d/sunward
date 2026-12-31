import { AdditiveBlending, BufferAttribute, BufferGeometry, Camera, DepthTexture, FloatType, HalfFloatType, LinearFilter, Mesh, NoBlending, OrthographicCamera, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three'
import { infrared } from './infrared.ts'
import { FILM } from './paint.ts'

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'

/**
 * Jimenez's 13-tap downsample. The first step keeps mostly what is brighter than a sunlit surface, so that stars
 * glow and planets stay crisp, and weighs by brightness so that single hot pixels do not flicker.
 */
const DOWN = `
  uniform sampler2D uFrom; uniform vec2 uTexel; uniform bool uFirst; varying vec2 vUv;
  vec4 at(float x, float y) {
    vec4 c = vec4(min(texture2D(uFrom, vUv + vec2(x, y) * uTexel).rgb, 60.0), 1.0);
    if (!uFirst) return c;
    float peak = max(c.r, max(c.g, c.b));
    return vec4(c.rgb * mix(0.06, 1.0, smoothstep(0.9, 3.0, peak)), 1.0) / (1.0 + peak * 0.25);
  }
  void main() {
    vec4 inner = at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0);
    vec4 cross1 = at(0.0, -2.0) + at(-2.0, 0.0) + at(2.0, 0.0) + at(0.0, 2.0);
    vec4 corners = at(-2.0, -2.0) + at(2.0, -2.0) + at(-2.0, 2.0) + at(2.0, 2.0);
    vec4 sum = inner * 0.125 + cross1 * 0.0625 + corners * 0.03125 + at(0.0, 0.0) * 0.125;
    gl_FragColor = vec4(sum.rgb / sum.a, 1.0);
  }`

const UP = `
  uniform sampler2D uFrom; uniform vec2 uTexel; uniform float uWeight; varying vec2 vUv;
  vec3 at(float x, float y) { return texture2D(uFrom, vUv + vec2(x, y) * uTexel).rgb; }
  void main() {
    vec3 c = at(0.0, 0.0) * 4.0 + (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 2.0 + at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0);
    gl_FragColor = vec4(c / 16.0 * uWeight, 1.0);
  }`

const FINISH = `
  uniform sampler2D uScene, uBloom; uniform float uGlow, uFrame; uniform vec2 uSize; uniform vec3 uLens; varying vec2 vUv;
  uniform sampler2D uDepth;
  uniform float uDepthSign, uLensDepth, uGas, uInfrared;
  uniform vec3 uPole;
  ${FILM}
  float bell(float x, float at, float width) { float d = (x - at) / width; return exp(-d * d); }
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  void main() {
    vec2 uv = vUv;
    float inside = 0.0;
    vec3 ring = vec3(0.0);
    if (uLens.z > 0.0) {
      vec2 wide = vec2(uSize.x / uSize.y, 1.0), d = (vUv - uLens.xy) * wide;
      float b = length(d) / uLens.z;
      float aa = clamp(0.65 / (uSize.y * uLens.z), 0.002, 0.12);
      if (b < 7.0 && uDepthSign * (texture2D(uDepth, vUv).r - uLensDepth) >= 0.0) {
        // A weak point lens far out, with a steeper deflection near the critical curve.
        float bend = 1.0 / max(b * b, 0.25) + 0.18 * exp(-6.0 * max(0.0, b - 0.5));
        vec2 ray = vUv - d / wide * bend * (1.0 - smoothstep(4.0, 7.0, b));
        // Never bend a foreground planet into the background or mirror the screen edges.
        vec2 edge = min(ray, 1.0 - ray);
        if (min(edge.x, edge.y) > 0.0 && uDepthSign * (texture2D(uDepth, ray).r - uLensDepth) >= 0.0)
          uv = mix(vUv, ray, smoothstep(0.0, 0.03, min(edge.x, edge.y)));
        inside = 1.0 - smoothstep(0.50 - aa, 0.50 + aa, b);
        float approach = dot(d, vec2(-uPole.y, uPole.x)) / max(length(d), 1e-6);
        float beam = 1.0 / pow(1.0 - 0.43 * approach, 3.0);
        vec3 tint = mix(vec3(1.0, 0.54, 0.21), vec3(0.72, 0.9, 1.35), 0.5 + 0.5 * approach);
        ring = tint * beam * (0.12 + uGas) * (0.84 * bell(b, 0.519, 0.009 + aa)
          + 0.17 * bell(b, 0.552, 0.037 + aa) + 0.045 * bell(b, 0.59, 0.13));
      }
    }
    vec3 c = (max(texture2D(uScene, uv).rgb, 0.0) + texture2D(uBloom, uv).rgb * uGlow) * (1.0 - inside) + ring;
    vec3 warmth = heatCamera(c);
    c = film(c);
    vec2 p = (vUv - 0.5) * vec2(uSize.x / uSize.y, 1.0);
    c *= 1.0 - 0.22 * smoothstep(0.45, 1.15, length(p));
    c = mix(encode(c), warmth, uInfrared);
    // a breath of grain hides banding in the dark gradients
    float grain = hash(gl_FragCoord.xy + uFrame * 7.13) + hash(gl_FragCoord.xy * 1.31 - uFrame * 3.7) - 1.0;
    gl_FragColor = vec4(c + grain * (1.1 / 255.0), 1.0);
  }`

const LEVELS = 7

/** Renders the scene in high dynamic range, adds glow, and develops the result for the screen. */
export class Post {
  private readonly target: WebGLRenderTarget
  private readonly mips: WebGLRenderTarget[] = []
  private readonly triangle: Mesh<BufferGeometry, ShaderMaterial>
  private readonly stage = new Scene()
  private readonly flat = new OrthographicCamera()
  private readonly down = material(DOWN, { uFrom: { value: null }, uTexel: { value: new Vector2() }, uFirst: { value: true } })
  private readonly up = material(UP, { uFrom: { value: null }, uTexel: { value: new Vector2() }, uWeight: { value: 1 } })
  private readonly finish = material(FINISH, {
    uScene: { value: null }, uBloom: { value: null }, uGlow: { value: 0.055 }, uFrame: { value: 0 }, uSize: { value: new Vector2() },
    uLens: { value: new Vector3() }, uPole: { value: new Vector3() }, uGas: { value: 0 },
    uDepth: { value: null }, uDepthSign: { value: 1 }, uLensDepth: { value: 0 }, uInfrared: infrared,
  })
  /** a black hole, which bends the light around it: where it is, and the radius of its ring as a share of the height of the picture */
  hole: { at: Vector3; ring: number; pole: Vector3; gas: number } | null = null

  constructor(private readonly renderer: WebGLRenderer) {
    // reversed depth only pays off with floating point: near is 1, infinity is 0, and precision follows distance
    this.target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, depthTexture: new DepthTexture(1, 1, FloatType), resolveDepthBuffer: false, storeMultisampledDepthBuffer: false })
    for (let i = 0; i < LEVELS; i++) this.mips.push(new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }))
    this.up.blending = AdditiveBlending
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2))
    this.triangle = new Mesh(g, this.down)
    this.triangle.frustumCulled = false
    this.stage.add(this.triangle)
  }

  resize(width: number, height: number) {
    this.target.setSize(width, height)
    this.mips.forEach((m, i) => m.setSize(Math.max(1, width >> (i + 1)), Math.max(1, height >> (i + 1))))
  }

  /** Draw a frame for the screen. */
  render(scene: Scene, camera: Camera, frame: number) {
    const { renderer: r, mips } = this, { width, height } = this.target
    this.target.resolveDepthBuffer = !!this.hole
    r.setRenderTarget(this.target)
    r.clear()
    r.render(scene, camera)

    let from = this.target
    mips.forEach((to, i) => {
      this.down.uniforms.uFirst!.value = i === 0
      this.pass(this.down, from, to)
      from = to
    })
    for (let i = LEVELS - 1; i > 0; i--) {
      this.up.uniforms.uWeight!.value = 0.92
      this.pass(this.up, mips[i]!, mips[i - 1]!)
    }

    const f = this.finish.uniforms
    f.uScene!.value = this.target.texture
    f.uDepth!.value = this.hole ? this.target.depthTexture : null
    f.uBloom!.value = mips[0]!.texture
    f.uFrame!.value = frame % 97
    f.uSize!.value.set(width, height)
    this.aim(f.uLens!.value, camera)
    this.draw(this.finish, null)
  }

  /** Where a camera sees the black hole, as shares of the width and height, and how large. */
  private aim(lens: Vector3, camera: Camera) {
    lens.set(0, 0, 0)
    if (!this.hole || AT.copy(this.hole.at).applyMatrix4(camera.matrixWorldInverse).z >= 0) return
    AT.applyMatrix4(camera.projectionMatrix)
    const f = this.finish.uniforms, reversed = this.renderer.capabilities.reversedDepthBuffer
    f.uDepthSign!.value = reversed ? -1 : 1
    f.uLensDepth!.value = reversed ? AT.z : AT.z * 0.5 + 0.5
    f.uPole!.value.copy(this.hole.pole).transformDirection(camera.matrixWorldInverse)
    f.uGas!.value = this.hole.gas
    lens.set(AT.x * 0.5 + 0.5, AT.y * 0.5 + 0.5, this.hole.ring)
  }

  /** The target scenes are compiled against, so shaders match the real pipeline. */
  get sceneTarget() {
    return this.target
  }

  private pass(m: ShaderMaterial, from: WebGLRenderTarget, to: WebGLRenderTarget) {
    m.uniforms.uFrom!.value = from.texture
    m.uniforms.uTexel!.value.set(1 / from.width, 1 / from.height)
    this.draw(m, to)
  }

  private draw(m: ShaderMaterial, to: WebGLRenderTarget | null) {
    this.triangle.material = m
    this.renderer.setRenderTarget(to)
    this.renderer.render(this.stage, this.flat)
  }
}

const AT = new Vector3()

const material = (fragmentShader: string, uniforms: ShaderMaterial['uniforms']) => new ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending })
