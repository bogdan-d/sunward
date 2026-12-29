import { type Quaternion, Vector3 } from 'three'
import { SECONDS_PER_DAY, type State } from './world.ts'

const near = new Vector3(), travel = new Vector3(), shift = new Vector3()
export const ROCKS = 192

// Bow-relative kilometres. The first pair screens the two approaches, leaving a lane down the middle.
const pocket = [
  [1.23, 0.58, -3.9, 0.64], [-1.24, -0.07, -3.65, 0.67],
  [3.65, -0.75, -1.3, 0.92], [-4.6, 1.25, 0.9, 1.12],
  [1.1, 0.52, 4.7, 0.85], [-2.7, -1.1, 3.8, 0.61],
  [0.2, 3.85, -2.7, 0.69], [0.5, -3.6, -1.7, 0.96],
  [-3.9, 2.6, -6.2, 0.95], [5.4, 1.85, -6.7, 1.25],
] as const

/** An optional, deliberately dense practice swarm. Each rock follows its own circular orbit about Vesta. */
export class Field {
  private elapsed = 0
  private readonly anchor
  get ambush() { return !!this.anchor }
  readonly impact = new Vector3()
  readonly rocks
  nearest = Infinity
  visible = true

  constructor(readonly host: State, at: Vector3, velocity: Vector3, private readonly start: number, facing?: Quaternion) {
    const centre = at.clone().sub(host.position), across = velocity.clone().normalize()
    const up = centre.clone().cross(across).normalize()
    const inward = centre.clone().normalize().negate()
    if (facing) {
      const r = centre.length()
      this.anchor = { x: centre, y: across.clone().multiplyScalar(r), rate: Math.sqrt(host.body.gm! / r ** 3), at: centre.clone() }
    }
    let seed = 1931
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
    this.rocks = Array.from({ length: ROCKS }, (_, i) => {
      const slot = facing && pocket[i]
      const x = slot ? new Vector3(slot[0], slot[1], slot[2]).applyQuaternion(facing).add(centre)
        : centre.clone().addScaledVector(inward, 10 + 115 * random())
          .addScaledVector(across, (random() - 0.5) * 92).addScaledVector(up, (random() - 0.5) * 58)
      const r = x.length()
      const y = across.clone().addScaledVector(up, (random() - 0.5) * 0.45)
      y.addScaledVector(x, -y.dot(x) / (r * r)).setLength(slot || i % 11 ? r : -r)
      const radius = slot?.[3] ?? 0.23 + 2.35 * random() ** 2
      return { x, y, at: x.clone(), before: x.clone(), rate: Math.sqrt(host.body.gm! / r ** 3), radius, hull: 30 + 40 * radius }
    })
  }

  /** Render and hit-test the same centres. No work on the individual rocks outside the swarm. */
  sweep(from: Vector3, to: Vector3, ut: number, drift?: Vector3, dt = 0) {
    const last = this.elapsed
    const anchor = this.anchor
    if (anchor && drift) {
      // Share the fighters' coasting frame. Keep the rocks' differential motion in
      // real time even when the pilot changes course in Arcade or speeds up the orbit.
      this.elapsed += dt
      anchor.at.add(travel.subVectors(to, from)).sub(drift)
      const angle = this.elapsed * anchor.rate
      shift.copy(anchor.at).addScaledVector(anchor.x, -Math.cos(angle)).addScaledVector(anchor.y, -Math.sin(angle))
    } else this.elapsed = (ut - this.start) * SECONDS_PER_DAY
    const seconds = Math.max(this.elapsed - last, 1e-6)
    this.nearest = Infinity
    this.visible = to.lengthSq() < (this.host.body.radius * 12) ** 2
    if (!this.visible && from.lengthSq() > (this.host.body.radius * 12) ** 2) return 0
    let impact = 0
    for (const rock of this.rocks) {
      if (!rock.radius) continue
      const { at, before, x, y, rate, radius } = rock
      if (anchor && drift) before.copy(at)
      else before.copy(x).multiplyScalar(Math.cos(last * rate)).addScaledVector(y, Math.sin(last * rate))
      at.copy(x).multiplyScalar(Math.cos(this.elapsed * rate)).addScaledVector(y, Math.sin(this.elapsed * rate))
      if (anchor && drift) at.add(shift)
      near.subVectors(from, before)
      travel.subVectors(to, at)
      this.nearest = Math.min(this.nearest, travel.length() - radius)
      travel.sub(near)
      const t = Math.max(0, Math.min(1, -near.dot(travel) / (travel.lengthSq() || 1)))
      if (near.addScaledVector(travel, t).lengthSq() > (radius + 0.03) ** 2) continue
      this.impact.copy(near).negate()
      impact += 0.12 + radius * travel.lengthSq() / seconds ** 2 * 4
      rock.radius = 0
    }
    return impact
  }
}
