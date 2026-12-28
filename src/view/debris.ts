import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, Vector3, type IUniform, type ShaderMaterial } from 'three'
import { body } from '../data/bodies.ts'
import { type Stream, STREAM_LIMIT } from '../sim/debris.ts'
import { isHole } from '../sim/experiment.ts'
import { Orbit } from '../sim/kepler.ts'
import { SECONDS_PER_DAY, type World } from '../sim/world.ts'
import { QUEST } from './headset.ts'
import { additive, paint } from './paint.ts'
import type { Stage } from './stage.ts'

const SAMPLES = QUEST ? 144 : 384
const capacity = SAMPLES * STREAM_LIMIT
const SUN = body('sun')

/** Dust follows its own two-body orbit. Deterministic launch conditions keep scrubbing inexpensive. */
function orbits(s: Stream) {
  const centre = new Vector3().fromArray(s.position), velocity = new Vector3().fromArray(s.velocity)
  const radial = centre.clone().normalize()
  const normal = radial.clone().cross(velocity)
  if (normal.lengthSq() < 1e-12) normal.set(Math.abs(radial.x) < 0.9 ? 1 : 0, 0, 1).projectOnPlane(radial)
  normal.normalize()
  const tangent = normal.clone().cross(radial)
  const centreOrbit = s.plume ? null : Orbit.fromState(centre, velocity, s.mu, 0)
  const paths = Array.from({ length: SAMPLES }, (_, i) => {
    const x = (2 * i + 1) / SAMPLES - 1
    const y = Math.sin(i * 71.2) * Math.cos(i * 3.37), z = Math.cos(i * 23.45)
    const offset = s.plume
      ? radial.clone().multiplyScalar((x + 1) * 0.5).addScaledVector(tangent, y).addScaledVector(normal, z)
      : radial.clone().multiplyScalar(x * 3.8).addScaledVector(tangent, y * 0.57).addScaledVector(normal, z * 0.44)
    const p = centre.clone().addScaledVector(offset, s.radius)
    const v = velocity.clone().addScaledVector(offset, s.speed * s.direction)
    return Orbit.fromState(p, v, s.mu, 0)
  })
  return { centreOrbit, paths }
}

/** Only launch data is saved. The same buffer draws every stream for both eyes. */
export class Dust {
  private readonly paths = new WeakMap<Stream, ReturnType<typeof orbits>>()
  private readonly position = new BufferAttribute(new Float32Array(3 * capacity), 3).setUsage(DynamicDrawUsage)
  private readonly color = new BufferAttribute(new Float32Array(3 * capacity), 3).setUsage(DynamicDrawUsage)
  private readonly origin = new Vector3()
  private readonly offset = new Vector3()
  private readonly p = new Vector3()
  private readonly delta = new Vector3()
  private last = ''
  readonly points: Points<BufferGeometry, ShaderMaterial>

  constructor(scale: IUniform<number>) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', this.position)
    geometry.setAttribute('aColor', this.color)
    this.points = new Points(geometry, paint({
      uniforms: { uScale: scale, uOffset: { value: this.offset } },
      vertexShader: `
        uniform float uScale; uniform vec3 uOffset;
        attribute vec3 aColor; varying vec3 vColor;
        void main() {
          float seed = fract(float(gl_VertexID) * 0.618034);
          vColor = aColor * mix(0.35, 1.4, seed);
          gl_Position = projectionMatrix * viewMatrix * vec4(position + uOffset, 1.0);
          gl_PointSize = uScale * (1.2 + 3.4 * seed * seed);
        }`,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          vec2 pos = 2.0 * gl_PointCoord - 1.0;
          gl_FragColor = vec4(vColor * max(0.0, exp(-5.0 * dot(pos, pos)) - 0.007), 1.0);
        }`,
      ...additive,
    }))
    this.points.visible = this.points.frustumCulled = false
    this.points.renderOrder = 7
  }

  update(stage: Stage, world: World) {
    const sim = world.sandbox
    if (!sim?.streams.length) { this.points.visible = false; this.last = ''; return }
    this.offset.subVectors(this.origin, stage.rig.target)
    const key = [world.ut, sim.revision, sim.seekCount, stage.scale.realism].join('|')
    if (key === this.last) return
    this.last = key
    this.origin.copy(stage.rig.target)
    this.offset.setScalar(0)
    let count = 0
    for (const s of sim.streams) {
      const dt = (world.ut - s.ut) * SECONDS_PER_DAY
      const fade = Math.exp(-Math.abs(dt) / (s.hot ? 10800 : 14 * SECONDS_PER_DAY))
      if (fade < 0.01) continue
      let paths = this.paths.get(s)
      if (!paths) { paths = orbits(s); this.paths.set(s, paths) }
      const host = stage.get(s.host), local = s.host !== sim.centreId && !isHole(host.body)
      const centre = paths.centreOrbit?.position(dt)
      const size = stage.scale.radius({ ...SUN, radius: s.radius })
      const spread = size * (1 - stage.scale.realism) / (s.radius + Math.abs(dt) * s.speed)
      for (const orbit of paths.paths) {
        const p = orbit.position(dt, this.p)
        const r = p.length()
        if (!Number.isFinite(r) || r <= host.body.radius) continue
        // Resolve newly stripped dust at the same exaggerated size as the source in Model view.
        if (centre) {
          this.delta.subVectors(p, centre)
          this.delta.multiplyScalar(spread / (1 + this.delta.lengthSq() / (81 * s.radius ** 2)))
        }
        if (local) stage.scale.apply(host.body, p).add(host.at)
        else stage.scale.apply(SUN, p.add(world.get(s.host).position))
        if (centre) p.add(this.delta)
        p.sub(this.origin)
        const glow = fade * (s.plume ? 1.1 : s.hot ? 0.44 : 0.32)
        this.position.setXYZ(count, p.x, p.y, p.z)
        this.color.setXYZ(count++, glow, glow * (s.hot ? 0.45 : 0.83), glow * (s.hot ? 0.14 : 0.66))
      }
    }
    this.points.visible = count > 0
    this.points.geometry.setDrawRange(0, count)
    this.position.needsUpdate = this.color.needsUpdate = true
  }
}
