import { BufferAttribute, BufferGeometry, Points, Vector3, Vector4, type IUniform } from 'three'
import { additive, paint } from './paint.ts'
import type { Drawn } from './stage.ts'

const COUNT = 7200

/** A stream in the orbital plane. The solver transfers the mass directly.
 * This shows the flow between the surfaces and the hot arc at impact. */
export class GasTransfer {
  readonly points
  private readonly donor = new Vector4()
  private readonly receiver = new Vector4()
  private readonly tangent = new Vector3()
  private readonly flow = new Vector3()

  constructor(pixelScale: IUniform<number>) {
    const geometry = new BufferGeometry()
    const samples = new Float32Array(COUNT * 3)
    let seed = 5397
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    for (let i = 0; i < COUNT; i++) {
      samples[3 * i] = random()
      samples[3 * i + 1] = random() + random() + random() - 1.5
      samples[3 * i + 2] = random() + random() + random() - 1.5
    }
    geometry.setAttribute('position', new BufferAttribute(samples, 3))
    this.points = new Points(geometry, paint({
      uniforms: {
        uDonor: { value: this.donor }, uReceiver: { value: this.receiver }, uSide: { value: this.tangent },
        uFlow: { value: this.flow }, uScale: pixelScale,
      },
      vertexShader: `
        uniform vec4 uDonor, uReceiver;
        uniform vec3 uSide, uFlow;
        uniform float uScale;
        varying vec3 vLight;
        void main() {
          vec3 delta = uDonor.xyz - uReceiver.xyz;
          vec3 axis = normalize(delta), pole = cross(axis, uSide);
          float extent = length(delta);
          float t = fract(position.x + uFlow.x);
          float q = smoothstep(0.0, 0.94, t);
          float arc = t*t * (0.88 + t*t * 1.94);
          vec3 radial = cos(arc) * axis + sin(arc) * uSide;
          float r = mix(extent - 0.96 * uDonor.w, 1.05 * uReceiver.w, q);
          float width = extent * (0.012 + 0.09 * pow(1.0 - t, 5.0) + 0.023 * q);
          float strand = sin(21.0 * t + 5.0 * position.z - 12.56637 * uFlow.x);
          vec3 across = cross(pole, radial);
          vec3 at = uReceiver.xyz + r * radial + width * (position.z * pole +
            (position.y + 0.21 * strand) * mix(across, radial, q));
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
          float haze = step(0.86, fract(position.x * 1597.0));
          gl_PointSize = uScale * uFlow.y * mix(2.4, 12.0, haze);
          float hit = smoothstep(0.52, 0.90, t);
          vec3 color = mix(vec3(1.0, 0.22, 0.045), vec3(1.0, 0.72, 0.39), q);
          color = mix(color, vec3(0.47, 0.77, 1.0), hit);
          vLight = color * uFlow.z * mix(0.062, 0.011, haze) * (1.0 + 1.8 * hit) *
            (1.0 - smoothstep(0.90, 1.0, t));
        }`,
      fragmentShader: `
        varying vec3 vLight;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float w = max(0.0, 1.0 - dot(p, p));
          gl_FragColor = vec4(vLight * w*w, 1.0);
        }`,
      ...additive,
    }))
    this.points.frustumCulled = false
    this.points.renderOrder = 1
  }

  update(a: Drawn, b: Drawn, velocity: Vector3, fill: number, ut: number, headset: boolean) {
    this.points.visible = true
    this.points.geometry.setDrawRange(0, headset ? COUNT / 3 : COUNT)
    this.donor.set(a.rel.x, a.rel.y, a.rel.z, a.size)
    this.receiver.set(b.rel.x, b.rel.y, b.rel.z, b.size)
    const axis = this.tangent.subVectors(a.rel, b.rel).normalize()
    this.tangent.copy(velocity.projectOnPlane(axis)).normalize()
    const span = Math.min(a.pixels / a.size, b.pixels / b.size) * a.rel.distanceTo(b.rel)
    const zoom = Math.min(5, span / 240), size = Math.max(0.6, zoom)
    const strength = Math.min(1, Math.sqrt((fill - 1) * 9))
    this.flow.set((ut * 8) % 1, size, strength * (zoom / size) ** 2 * (headset ? 1.8 : 1))
  }
}
