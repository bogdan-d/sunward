import { Color, MathUtils, Matrix3, Vector3, Vector4, type IUniform } from 'three'
import { body, type BodyId } from '../data/bodies.ts'
import { INSIDES } from '../data/insides.ts'

const MAX_LAYERS = 6
/** Layers thinner than this share of the radius would vanish, so they are drawn at least this thick. */
const THINNEST = 0.014

/** Opens one world at a time and shows what it is made of. */
export class Cutaway {
  /** the same for every material; each material has its own `uCut` */
  readonly uniforms = {
    uCutFrame: { value: new Matrix3() },
    uLayerCount: { value: 0 },
    uLayers: { value: Array.from({ length: MAX_LAYERS }, () => new Vector4()) },
    uGlows: { value: new Array<number>(MAX_LAYERS).fill(0) },
  }
  opened: BodyId | null = null
  private cut: IUniform<number> | null = null

  /** `cut` is the body's own opening, `eye` the camera relative to the body. */
  open(id: BodyId, cut: IUniform<number>, eye: Vector3) {
    this.finish()
    const layers = INSIDES[id]
    if (!layers) return
    this.opened = id
    this.cut = cut
    const u = this.uniforms
    // open towards the camera but a little to one side, so the two walls catch the light differently
    const out = eye.clone().setY(0).normalize().applyAxisAngle(UP, -0.24), right = new Vector3().crossVectors(UP, out)
    u.uCutFrame.value.set(right.x, 0, out.x, 0, 1, out.y, right.z, 0, out.z)
    u.uLayerCount.value = layers.length
    let least = 0
    const radii = layers.map((l) => (least = Math.max(l.to / body(id).radius, least + THINNEST)))
    const whole = Math.max(1, radii.at(-1)!)
    layers.forEach((l, i) => {
      const c = new Color(l.color)
      // shift thick neighbours inwards rather than letting a thin crust poke out
      const r = Math.min(radii[i]! / whole, 1 - THINNEST * (layers.length - 1 - i))
      u.uLayers.value[i]!.set(c.r, c.g, c.b, i === layers.length - 1 ? 1 : r)
      u.uGlows.value[i] = l.glow
    })
  }

  close() {
    this.opened = null
  }

  private finish() {
    if (this.cut) this.cut.value = 0
    this.cut = null
  }

  update(dt: number) {
    if (!this.cut) return
    this.cut.value = MathUtils.damp(this.cut.value, this.opened ? 1 : 0, 4.5, dt)
    if (!this.opened && this.cut.value < 0.004) this.finish()
  }
}

const UP = new Vector3(0, 1, 0)
