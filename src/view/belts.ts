import { BufferAttribute, BufferGeometry, DynamicDrawUsage, InterleavedBuffer, InterleavedBufferAttribute, Points, type ShaderMaterial, type IUniform, Vector3 } from 'three'
import { AU, SECONDS_PER_DAY } from '../sim/world.ts'
import type { Sandbox } from '../sim/sandbox.ts'
import type { Field, Sample } from '../sim/belt.worker.ts'
import { BODIES } from '../data/bodies.ts'
import { additive, paint } from './paint.ts'
import { UNITS_PER_AU, type Scale } from './scale.ts'

/** JPL epoch of the packed orbits, days since J2000. */
const EPOCH = 9855.5

/** Every known asteroid down to a few kilometres, the Trojans and the icy bodies beyond Neptune: 39,144 real orbits, solved on the GPU. */
export class Belts {
  readonly points = new Points(new BufferGeometry(), undefined as unknown as ShaderMaterial)
  readonly opacity = { value: 1 }
  private readonly uniforms
  private orbits?: Uint16Array
  private experiment: Sandbox | null = null
  private worker: Worker | null = null
  private busy = false
  private sampled = 0
  private revision = 0
  private seekCount = 0
  private resume = 0

  constructor(pixelScale: IUniform<number>, private readonly scale: Scale, origin: Vector3) {
    this.uniforms = { uFree: { value: false }, uCentre: { value: new Vector3() }, uDays: { value: 0 }, uExponent: { value: 0.42 }, uOffset: { value: 0 }, uOrigin: { value: origin }, uScale: pixelScale, uOpacity: this.opacity }
    this.points.material = paint({
      uniforms: this.uniforms,
      vertexShader: `
        attribute vec4 aOrbit; // log2(a), e, i, node
        attribute vec4 aPhase; // periapsis, mean anomaly, brightness, kind
        uniform float uDays, uExponent, uOffset, uScale, uOpacity;
        uniform vec3 uOrigin, uCentre; uniform bool uFree;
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
          if (uFree) {
            at = position - uCentre;
            if (isnan(at.x)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
          }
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
    this.orbits = new Uint16Array(await (await fetch(`${import.meta.env.BASE_URL}data/smallbodies.bin`)).arrayBuffer())
    const data = new InterleavedBuffer(this.orbits, 8)
    this.points.geometry.setAttribute('aOrbit', new InterleavedBufferAttribute(data, 4, 0, true))
    this.points.geometry.setAttribute('aPhase', new InterleavedBufferAttribute(data, 4, 4, true))
    // Points draws as many vertices as `position` has
    this.points.geometry.setAttribute('position', new BufferAttribute(new Float32Array(data.count * 3), 3).setUsage(DynamicDrawUsage))
    this.opacity.value = 0 // to fade in
  }

  update(tt: number, sandbox: Sandbox | null) {
    if (this.experiment !== sandbox || (sandbox && this.seekCount !== sandbox.seekCount)) {
      this.experiment = sandbox
      this.seekCount = sandbox?.seekCount ?? 0
      this.resume = this.seekCount ? performance.now() + 180 : 0
      this.worker?.terminate()
      this.worker = null
      this.uniforms.uFree.value = this.busy = false
    }
    if (sandbox?.formation || sandbox?.baseline || sandbox?.system) {
      this.points.visible = false
      return
    }
    if (sandbox && this.orbits) {
      this.uniforms.uCentre.value.copy(sandbox.origin).divideScalar(AU)
      if (!this.busy && performance.now() >= this.resume && (!this.worker || this.revision !== sandbox.revision || Math.abs(tt - this.sampled) > 0.1)) this.sample(tt, sandbox)
    }
    this.uniforms.uDays.value = tt - EPOCH
    this.uniforms.uExponent.value = this.scale.exponent
    this.uniforms.uOffset.value = this.scale.offset
    this.points.visible = this.opacity.value > 0.004
  }

  /** The 39,144 tracers take coarser steps in a separate worker. Never queue frames. */
  private sample(tt: number, sandbox: Sandbox) {
    const orbits = this.worker ? undefined : this.orbits
    if (!this.worker) {
      const worker = this.worker = new Worker(new URL('../sim/belt.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (worker !== this.worker) return
        const position = this.points.geometry.getAttribute('position') as BufferAttribute
        position.array.set(data)
        position.needsUpdate = this.uniforms.uFree.value = true
        this.busy = false
      }
    }
    this.sampled = tt
    this.revision = sandbox.revision
    this.busy = true
    const sources = BODIES.flatMap(({ id }) => {
      const m = sandbox.find(id)
      if (!m || m.gm < 1e4) return []
      const { x, y, z } = m.p
      return [{ x: x / AU, y: y / AU, z: z / AU, gm: m.gm * SECONDS_PER_DAY ** 2 / AU ** 3, radius: m.radius / AU }]
    })
    // Rebuild passive tracers from a sparse history of the major masses after a seek.
    // Storing every tracer in every snapshot would dwarf the rest of the recording.
    const past: Field[] = [], r = sandbox.recording
    if (orbits && r && r.cursor > r.setup) {
      const count = Math.min(96, r.cursor - r.setup, Math.ceil(Math.abs(tt - 0.0008 - r.start) * 5))
      for (let i = 0; i < count; i++) {
        const f = r.frames[r.setup + Math.floor((r.cursor - r.setup) * i / count)]!
        past.push({ days: f.ut + 0.0008 - EPOCH, sources: f.layout.bodies.flatMap((b, j) => {
          if (!b.gm || b.gm < 1e4) return []
          const k = 6 * (j + 1)
          return [{ x: f.state[k]! / AU, y: f.state[k + 1]! / AU, z: f.state[k + 2]! / AU, gm: b.gm * SECONDS_PER_DAY ** 2 / AU ** 3, radius: b.radius / AU }]
        }) })
      }
    }
    this.worker.postMessage({ days: tt - EPOCH, sources, orbits, past } satisfies Sample)
  }
}
