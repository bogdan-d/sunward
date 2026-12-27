import { BufferAttribute, BufferGeometry, Group, Mesh, PlaneGeometry, Vector3, type IUniform } from 'three'
import { trackEye } from './eye.ts'
import { noiseGlsl } from './noise.ts'
import { additive, paint } from './paint.ts'

const RIBBON = `
  uniform vec3 uAway, uDrag, uEye; uniform float uLength, uCurve, uNarrow, uWide;
  varying vec3 vAt; varying float vClear;
  vec3 spine(float s) { return uAway * uLength * s + uDrag * uLength * uCurve * s * s; }
  void main() {
    float s = position.x * position.x;
    vec3 p = spine(s), t = normalize(spine(s + 0.01) - p);
    vec3 side = cross(t, uEye - p);
    side = normalize(side + vec3(1e-6));
    // the share of the width is worked out per pixel, or it would bend where each quad splits into triangles
    float width = mix(uNarrow, uWide, pow(s, 0.75));
    vAt = vec3(s, position.y * width, width);
    // seen end-on, or brushing past the camera, a ribbon has no sensible width
    float range = distance(uEye, p);
    vClear = smoothstep(0.05, 0.30, length(cross(t, uEye - p)) / range) * smoothstep(0.04, 0.22, range);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p + side * position.y * uLength * width, 1.0);
  }`

const ION = `
  uniform float uTime, uPower; varying vec3 vAt; varying float vClear;
  void main() {
    float s = vAt.x, y = vAt.y / vAt.z;
    float rays = 0.55 + 0.75 * noise(vec3(y * 7.0, s * 2.2 - uTime * 0.10, 3.0)) + 0.4 * noise(vec3(y * 19.0, s * 4.0 - uTime * 0.2, 9.0));
    float light = max(rays, 0.0) * exp(-s * 3.0) * pow(max(1.0 - abs(y), 0.0), 1.6) * (1.0 - smoothstep(0.7, 1.0, s)) * smoothstep(0.0, 0.045, s);
    gl_FragColor = vec4(vec3(0.24, 0.50, 1.0) * light * uPower * vClear * 0.62, 1.0);
  }`

const DUST = `
  uniform float uTime, uPower; varying vec3 vAt; varying float vClear;
  void main() {
    float s = vAt.x, y = vAt.y / vAt.z;
    float bands = 0.8 + 0.35 * noise(vec3(y * 3.0 + s * 3.0, s * 5.0 - uTime * 0.02, 1.0)) + 0.18 * noise(vec3(y * 12.0, s * 1.5, 5.0));
    float light = bands * exp(-s * 2.6) * pow(max(1.0 - y * y, 0.0), 1.8) * (1.0 - smoothstep(0.55, 1.0, s)) * smoothstep(0.0, 0.05, s);
    gl_FragColor = vec4(mix(vec3(1.0, 0.90, 0.72), vec3(1.0, 0.70, 0.44), s) * light * uPower * vClear * 0.42, 1.0);
  }`

const COMA = `
  uniform float uPower; varying vec2 vUv;
  void main() {
    float r = length(vUv * 2.0 - 1.0);
    if (r > 1.0) discard;
    float light = (0.030 / (r + 0.030) - 0.029) * pow(1.0 - r, 1.5);
    gl_FragColor = vec4(mix(vec3(1.0, 0.96, 0.86), vec3(0.50, 0.88, 0.76), smoothstep(0.0, 0.30, r)) * light * uPower * 2.4, 1.0);
  }`

// a sheet facing the camera, just in front of the nucleus so that it glows over it
const COMA_VERTEX = `
  uniform float uNucleus; varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    c.z += min(uNucleus * 1.6, -c.z * 0.5);
    gl_Position = projectionMatrix * (c + vec4(position.xy * length(modelMatrix[0].xyz), 0.0, 0.0));
  }`

/** A comet's glowing head and its two tails: gas blown straight away from the Sun, dust lagging behind in a curve. */
export class CometView {
  readonly group = new Group()
  private readonly uniforms
  private readonly coma: Mesh

  constructor(time: IUniform<number>, private readonly vigour: number) {
    const shared = { uTime: time, uAway: { value: new Vector3(1, 0, 0) }, uDrag: { value: new Vector3() }, uEye: { value: new Vector3() }, uPower: { value: 0 }, uNucleus: { value: 0 } }
    this.uniforms = shared
    const ribbon = (fragment: string, length: number, curve: number, narrow: number, wide: number) => {
      const m = new Mesh(RIBBON_GEOMETRY, paint({ uniforms: { ...shared, uLength: { value: length }, uCurve: { value: curve }, uNarrow: { value: narrow }, uWide: { value: wide } }, vertexShader: RIBBON, fragmentShader: noiseGlsl + fragment, side: 2, ...additive }))
      m.renderOrder = 6
      m.frustumCulled = false
      return m
    }
    this.coma = new Mesh(new PlaneGeometry(2, 2), paint({ uniforms: shared, vertexShader: COMA_VERTEX, fragmentShader: COMA, ...additive }))
    this.coma.renderOrder = 7
    this.coma.frustumCulled = false
    this.group.add(ribbon(ION, 1, 0, 0.012, 0.055), ribbon(DUST, 0.72, 0.55, 0.014, 0.20), this.coma)
    trackEye(this.group, shared.uEye.value)
  }

  dispose() {
    this.coma.geometry.dispose() // ribbons share their geometry across all comets
  }

  /** `sun` and `velocity` point from the comet to the Sun and along its motion; `au` is its distance from the Sun, `range` from the camera. */
  update(sun: Vector3, velocity: Vector3, au: number, range: number, nucleus: number) {
    const active = this.vigour * Math.min(1.7, (1.15 / au) ** 1.6) * Math.min(1, Math.max(0, (4.5 - au) / 2))
    this.group.visible = active > 0.004
    if (!this.group.visible) return
    const length = 34 * active ** 0.7
    this.group.scale.setScalar(length)
    this.uniforms.uAway.value.copy(sun).negate()
    this.uniforms.uDrag.value.copy(velocity).normalize().negate()
    this.uniforms.uNucleus.value = nucleus
    // inside the coma its own light would hide the nucleus
    this.uniforms.uPower.value = Math.min(1.25, 0.35 + active) * Math.min(1, 0.05 + (range / 2.2) ** 1.4)
    this.coma.scale.setScalar((1.5 + 1.3 * active) / length)
  }
}

const RIBBON_GEOMETRY = (() => {
  const steps = 72
  const g = new BufferGeometry()
  const position: number[] = [], index: number[] = []
  for (let i = 0; i <= steps; i++) {
    for (const s of [-1, 1]) position.push(i / steps, s, 0)
    if (i < steps) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2)
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setIndex(index)
  return g
})()
