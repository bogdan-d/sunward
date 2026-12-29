import { MathUtils, Vector3, type Quaternion } from 'three'
import { body, type BodyId } from '../data/bodies.ts'
import { LOOKS } from '../data/looks.ts'
import type { World } from '../sim/world.ts'
import type { Scale } from './scale.ts'
import type { Drawn } from './stage.ts'

const SUN = body('sun')
export type Landmark = Pick<Drawn, 'at' | 'size'> & Partial<Pick<Drawn, 'body'>> & { pace?: number }

/** Free flight in drawn coordinates. The clock moves the worlds, never the observer. */
export class Roam {
  /** Across, up and back in the viewer's frame. */
  readonly input = new Vector3()
  nearest: BodyId = 'sun'
  boost = false
  speed = 1
  private readonly velocity = new Vector3()
  private readonly step = new Vector3()
  private scroll = 0

  constructor(
    readonly position: Vector3,
    readonly from: BodyId | null,
    private readonly world: World,
    private readonly landmarks: readonly Landmark[],
  ) {}

  stop() {
    this.input.setScalar(0)
    this.velocity.setScalar(0)
    this.boost = false
    this.scroll = 0
  }

  /** A wheel or pinch moves along the line of sight. */
  glide(factor: number) {
    this.scroll = MathUtils.clamp(this.scroll + Math.log(factor), -1.5, 1.5)
  }

  /** Preserve a close-up in local radii, and a position in open space in astronomical units. */
  rescale(scale: Scale, change: () => void) {
    const p = this.position
    let anchor: Landmark | undefined, nearest = 12
    for (const d of this.landmarks) {
      if (!d.body || !this.world.get(d.body.id).exists) continue
      const radii = p.distanceTo(d.at) / d.size
      // In the model even Earth's orbit is only seven solar radii away.
      if (radii < nearest && (d.body.id !== 'sun' || radii < 6)) {
        anchor = d
        nearest = radii
      }
    }
    const before = anchor?.size ?? p.length()
    const km = anchor ? 0 : scale.km(SUN, before)
    if (anchor) p.sub(anchor.at)
    change()
    const ratio = before ? (anchor?.size ?? scale.distance(SUN, km)) / before : 1
    p.multiplyScalar(ratio)
    if (anchor) p.add(anchor.at)
    return ratio
  }

  /** Travel roughly one local distance per second. A little speed remains for skimming a surface. */
  move(dt: number, view: Quaternion, limit: number, headset: boolean): number {
    const stride = this.step.copy(this.input).clampLength(0, 1).multiplyScalar(this.boost ? 3 : 1)
    this.velocity.lerp(stride, 1 - Math.exp(-dt * (this.input.lengthSq() ? 12 : 24)))
    if (this.velocity.lengthSq() < 1e-8) this.velocity.setScalar(0)
    const glide = this.scroll * (1 - Math.exp(-dt * 14))
    this.scroll -= glide
    stride.copy(this.velocity).multiplyScalar(dt * (headset ? 0.48 : 1))
    stride.z += glide
    stride.multiplyScalar(this.speed).clampLength(0, 0.5).applyQuaternion(view)

    let span = limit
    for (const d of this.landmarks) {
      if (d.body && !this.world.get(d.body.id).exists) continue
      span = Math.min(span, Math.max(d.pace ?? d.size * 0.3, this.position.distanceTo(d.at) - d.size))
    }
    this.position.addScaledVector(stride, span)

    // Keep out of solid bodies, even if a world moved into us while we stood still.
    let gap = Infinity
    for (const { body, at, size, pace } of this.landmarks) {
      if (body && !this.world.get(body.id).exists) continue
      let distance = this.position.distanceTo(at)
      const look = body && LOOKS[body.template ?? body.id]
      const clear = size * (look?.shape ? 2 : 1.07 + (look?.air?.top ?? 0))
      if (distance < clear) {
        const outward = this.step.subVectors(this.position, at)
        if (!distance) outward.set(0, 0, 1).applyQuaternion(view)
        this.position.copy(at).add(outward.setLength(clear))
        distance = clear
      }
      const clearance = Math.max(pace ?? 0, distance - size)
      if (clearance < gap) {
        gap = clearance
        if (body) this.nearest = body.id
      }
    }
    return Math.min(gap, limit)
  }
}
