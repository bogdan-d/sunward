import { BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Points, ShaderMaterial, type IUniform, type Vector3 } from 'three'
import { additive } from './planet.ts'
import { UNITS_PER_AU, type Scale } from './scale.ts'

/** JPL epoch of the packed orbits, days since J2000. */
const EPOCH = 9855.5

/** Every known asteroid down to a few kilometres, the Trojans and the icy bodies beyond Neptune: 39,144 real orbits, solved on the GPU. */
export class Belts {
  readonly points = new Points(new BufferGeometry(), undefined as unknown as ShaderMaterial)
  readonly opacity = { value: 1 }
  private readonly uniforms

  constructor(pixelScale: IUniform<number>, private readonly scale: Scale, origin: Vector3) {
    this.uniforms = { uDays: { value: 0 }, uExponent: { value: 0.42 }, uOffset: { value: 0 }, uOrigin: { value: origin }, uScale: pixelScale, uOpacity: this.opacity }
    this.points.material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `
        attribute vec4 aOrbit; // log2(a), e, i, node
        attribute vec4 aPhase; // periapsis, mean anomaly, brightness, kind
        uniform float uDays, uExponent, uOffset, uScale, uOpacity;
        uniform vec3 uOrigin;
        varying vec3 vColor;
        const float TAU = 6.28318531;
        void main() {
          float a = exp2(aOrbit.x * 14.0 - 2.0), e = aOrbit.y;
          float turns = fract(aPhase.y + uDays * 0.00273779907 / (a * sqrt(a)));
          float M = (turns > 0.5 ? turns - 1.0 : turns) * TAU;
          float E = M + e * sin(M) * (1.0 + e * cos(M));
          for (int i = 0; i < 6; i++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
          vec2 flat2 = a * vec2(cos(E) - e, sqrt(1.0 - e * e) * sin(E));
          float w = aPhase.x * TAU, node = aOrbit.w * TAU, inc = aOrbit.z * TAU * 0.5;
          vec2 p = vec2(cos(w) * flat2.x - sin(w) * flat2.y, sin(w) * flat2.x + cos(w) * flat2.y);
          vec3 at = vec3(cos(node) * p.x - sin(node) * p.y * cos(inc), p.y * sin(inc), -(sin(node) * p.x + cos(node) * p.y * cos(inc)));
          float r = length(at);
          at *= (${UNITS_PER_AU.toFixed(1)} * pow(r, uExponent) + uOffset) / r;
          vec4 view = viewMatrix * vec4(at - uOrigin, 1.0);
          gl_Position = projectionMatrix * view;

          float kind = floor(aPhase.w * 255.0 + 0.5), H = aPhase.z * 36.0 - 2.0;
          // stony asteroids live closer in, dark carbon-rich ones further out
          vec3 rock = mix(vec3(1.0, 0.56, 0.28), vec3(0.62, 0.58, 0.60), smoothstep(2.1, 3.3, a));
          vColor = kind < 0.5 ? rock : kind < 1.5 ? vec3(0.62, 0.86, 0.56) : kind < 2.5 ? vec3(1.0, 0.46, 0.34) : kind < 3.5 ? vec3(0.62, 0.78, 0.84) : vec3(0.48, 0.60, 1.0);
          float big = clamp((kind > 2.5 ? 10.5 - H : 14.0 - H) / 7.0, 0.0, 1.0);
          float size = 1.25 + 1.9 * big * big;
          vColor *= (0.15 + 0.50 * big) * (kind > 1.5 ? 0.45 : 1.0) * uOpacity;
          gl_PointSize = size * uScale;
        }`,
      fragmentShader: 'varying vec3 vColor; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; gl_FragColor = vec4(vColor * (1.0 - smoothstep(0.35, 1.0, length(p))), 1.0); }',
      ...additive,
    })
    this.points.frustumCulled = false
    this.points.renderOrder = 1
  }

  async load() {
    const data = new InterleavedBuffer(new Uint16Array(await (await fetch(`${import.meta.env.BASE_URL}data/smallbodies.bin`)).arrayBuffer()), 8)
    this.points.geometry.setAttribute('aOrbit', new InterleavedBufferAttribute(data, 4, 0, true))
    this.points.geometry.setAttribute('aPhase', new InterleavedBufferAttribute(data, 4, 4, true))
    // Points draws as many vertices as `position` has
    this.points.geometry.setAttribute('position', new InterleavedBufferAttribute(data, 3, 0, true))
    this.opacity.value = 0 // to fade in
  }

  update(tt: number) {
    this.uniforms.uDays.value = tt - EPOCH
    this.uniforms.uExponent.value = this.scale.exponent
    this.uniforms.uOffset.value = this.scale.offset
    this.points.visible = this.opacity.value > 0.004
  }
}
