import { BufferAttribute, BufferGeometry, Points, Vector4, type IUniform, type Vector3 } from 'three'
import { EARTH_GM } from '../sim/experiment.ts'
import { diskEdge, seedIds, type Formation } from '../sim/formation.ts'
import { AU, type World } from '../sim/world.ts'
import { additive, paint } from './paint.ts'
import { UNITS_PER_AU, type Scale } from './scale.ts'

const COUNT = 42000

/** The unresolved dust is illustrative. Only the embryos carry mass. Orbital
 * phase and gaps are reconstructed from the current frame, including on rewind. */
export class Nursery {
  readonly points
  private readonly lanes = Array.from({ length: 6 }, () => new Vector4())
  private readonly disk = new Vector4()

  constructor(pixelScale: IUniform<number>, origin: Vector3) {
    const geometry = new BufferGeometry()
    const samples = new Float32Array(COUNT * 3), grain = new Float32Array(COUNT)
    let seed = 811
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    for (let i = 0; i < COUNT; i++) {
      samples[i * 3] = random()
      samples[i * 3 + 1] = random()
      samples[i * 3 + 2] = (random() + random() + random() - 1.5) * 0.029
      grain[i] = random()
    }
    geometry.setAttribute('position', new BufferAttribute(samples, 3))
    geometry.setAttribute('aGrain', new BufferAttribute(grain, 1))
    this.points = new Points(geometry, paint({
      uniforms: { uDisk: { value: this.disk }, uLanes: { value: this.lanes }, uOrigin: { value: origin }, uScale: pixelScale },
      vertexShader: `
        uniform vec4 uDisk, uLanes[6];
        uniform vec3 uOrigin;
        uniform float uScale;
        attribute float aGrain;
        varying vec3 vLight;
        varying float vCloud;
        void main() {
          float a = mix(0.13, uDisk.x, position.x);
          float theta = 6.28318531 * fract(position.y + uDisk.y / (a * sqrt(a)));
          vec2 dir = vec2(cos(theta), -sin(theta));
          float density = smoothstep(0.0, 0.12, position.x) * (1.0 - smoothstep(0.72, 1.0, position.x));
          for (int i = 0; i < 6; i++) {
            vec4 lane = uLanes[i];
            float gap = abs(a - lane.x) / lane.y;
            float wake = max(0.0, dot(dir, lane.zw));
            density *= mix(0.16, 1.0, smoothstep(0.25, 1.4, gap + 0.20 * wake));
            density += 0.4 * pow(wake, 16.0) * max(0.0, 1.0 - abs(gap - 1.55));
          }
          // Sheared filaments rotate at the local circular rate.
          float spiral = theta * 2.0 + 29.0 * a;
          density *= (0.74 + 0.26 * cos(spiral)) * (0.84 + 0.16 * cos(4.0 * spiral + 1.5 * sin(theta)));
          float r = ${UNITS_PER_AU.toFixed(1)} * pow(a, uDisk.z) + uDisk.w;
          vec3 at = vec3(dir.x, position.z, dir.y) * r;
          vec4 view = viewMatrix * vec4(at - uOrigin, 1.0);
          gl_Position = projectionMatrix * view;
          vec3 tint = mix(vec3(1.0, 0.43, 0.14), vec3(0.35, 0.55, 0.89), smoothstep(0.22, 0.92, position.x));
          float zoom = clamp(projectionMatrix[1][1] * 130.0 / max(-view.z, 1.0), 0.3, 3.2);
          vCloud = step(0.82, aGrain);
          float size = mix(1.15 + 1.4 * aGrain, min(22.0 * zoom, 46.0), vCloud);
          gl_PointSize = size * uScale;
          float coverage = clamp(zoom, 0.34, 1.0);
          vLight = tint * density * mix(coverage * (0.14 + 0.85 * aGrain * aGrain), 0.018, vCloud);
        }`,
      fragmentShader: `
        varying vec3 vLight;
        varying float vCloud;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float d = max(0.0, 1.0 - dot(p, p));
          gl_FragColor = vec4(vLight * mix(d, d*d*d, vCloud), 1.0);
        }`,
      ...additive,
    }))
    this.points.frustumCulled = false
    this.points.renderOrder = 1
  }

  update(world: World, formation: Formation, scale: Scale, headset: boolean) {
    this.points.visible = true
    this.points.geometry.setDrawRange(0, headset ? COUNT / 2 : COUNT)
    this.disk.set(diskEdge(formation.count), (world.ut - formation.ut) / 365.2569, scale.exponent, scale.offset)
    for (const [i, lane] of this.lanes.entries()) {
      const first = world.get(seedIds[2 * i]!)
      const seed = first.exists ? first : world.get(seedIds[2 * i + 1]!)
      const { x, z } = seed.position, r = Math.hypot(x, z)
      if (!seed.exists || !seed.body.gm || !r || i * 2 >= formation.count) lane.set(-2, 1, 0, 0)
      else lane.set(r / AU, 0.048 * Math.cbrt(seed.body.gm / EARTH_GM), x / r, z / r)
    }
  }
}
