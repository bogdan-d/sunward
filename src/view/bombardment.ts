import { MakeTime } from 'astronomy-engine'
import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry, Vector2, Vector3 } from 'three'
import { body } from '../data/bodies.ts'
import { BOMBARDMENT_COUNT, BOMBARDMENT_WORLDS, type Bombardment } from '../sim/bombardment.ts'
import { AU, truePosition } from '../sim/world.ts'
import vertexShader from './glsl/bombardment-tracer.vert?raw'
import fragmentShader from './glsl/bombardment-tracer.frag?raw'
import { additive, blend, paint } from './paint.ts'
import type { Stage } from './stage.ts'

const sun = body('sun')
const buffer = () => new InstancedBufferAttribute(new Float32Array(4 * BOMBARDMENT_COUNT), 4).setUsage(DynamicDrawUsage)

/** One billboard per surviving tracer. For a few days after contact its slot
 * instead shows an expanding location marker, long enough to see at a month/s. */
export class BombardmentView {
  readonly group = new Group()
  private readonly heads = buffer()
  private readonly trails = buffer()
  private readonly viewport = new Vector2()
  private readonly face = { value: 0 }
  private readonly mesh = new Mesh(new InstancedBufferGeometry(), paint({
    uniforms: { uViewport: { value: this.viewport }, uFace: this.face },
    vertexShader, fragmentShader, ...additive,
  }))
  private readonly planets = BOMBARDMENT_WORLDS.map(id => ({ id, km: new Vector3(), drawn: new Vector3() }))
  private readonly at = new Vector3()
  private readonly head = new Vector3()
  private readonly tail = new Vector3()
  private readonly side = new Vector3()

  constructor() {
    const quad = new PlaneGeometry(2, 2), g = this.mesh.geometry
    g.index = quad.index
    g.attributes = quad.attributes
    g.setAttribute('aHead', this.heads)
    g.setAttribute('aTrail', this.trails)
    this.mesh.frustumCulled = this.group.visible = false
    this.mesh.renderOrder = 7
    this.group.add(this.mesh)
  }

  update(stage: Stage, model: Bombardment | undefined | null, ut: number) {
    this.group.visible = !!model && ut >= model.startUt && ut <= model.endUt
    if (!model || !this.group.visible) return
    const { at, head, tail, side } = this, { scale, rig, headset } = stage
    blend(this.mesh.material, headset.on)
    this.viewport.set(stage.width, stage.height).multiplyScalar(headset.on ? 0.55 : 1)
    this.face.value = headset.on ? 0.2 * headset.seat.metre : 0
    const time = MakeTime(ut)
    for (const planet of this.planets) {
      truePosition(planet.id, time, planet.km)
      scale.apply(sun, planet.drawn.copy(planet.km)).sub(rig.target)
    }

    let count = 0
    for (const { orbit, encounters } of model.particles) {
      const last = encounters.at(-1)
      let signal = 0, flash = -1
      if (last?.impact && ut >= last.ut) {
        flash = (ut - last.ut) / 8
        if (flash >= 1) continue
        const drawn = stage.get(last.target)
        orbit.position(last.ut, head).sub(truePosition(last.target, MakeTime(last.ut), at)).setLength(drawn.size * 1.01).add(drawn.rel)
        tail.copy(head)
      } else {
        orbit.position(ut, at)
        scale.apply(sun, head.copy(at)).sub(rig.target)
        scale.apply(sun, orbit.position(Math.max(model.startUt, ut - 4), tail)).sub(rig.target)
        // Anchor approaches to the drawn planet. Model scale enlarges its disc,
        // and sandbox planets can drift slightly from the survey ephemeris.
        for (const planet of this.planets) {
          if (at.distanceToSquared(planet.km) >= (0.12 * AU) ** 2) continue
          const drawn = stage.get(planet.id)
          const km = side.subVectors(at, planet.km).length()
          const room = drawn.size * (2.5 - 1.5 * Math.sqrt(drawn.body.radius / km))
          side.setLength(Math.max(room, head.distanceTo(planet.drawn))).add(drawn.rel).sub(head)
          side.multiplyScalar(1 - MathUtils.smoothstep(km, 0.03 * AU, 0.12 * AU))
          head.add(side)
          tail.add(side)
          break
        }
        for (const event of encounters) {
          const strength = 1 - MathUtils.smoothstep(Math.abs(ut - event.ut), 0, 20)
          if (strength > Math.abs(signal)) signal = event.impact ? -strength : strength
        }
      }
      this.heads.setXYZW(count, head.x, head.y, head.z, signal)
      this.trails.setXYZW(count++, tail.x, tail.y, tail.z, flash)
    }
    this.mesh.geometry.instanceCount = count
    this.heads.needsUpdate = this.trails.needsUpdate = true
  }
}
