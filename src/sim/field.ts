import { Vector3 } from 'three'
import { SECONDS_PER_DAY, type State } from './world.ts'

const near = new Vector3(), travel = new Vector3()
export const ROCKS = 192

/** An optional, deliberately dense practice swarm. Each rock follows its own circular orbit about Vesta. */
export class Field {
  private elapsed = 0
  readonly rocks
  nearest = Infinity
  visible = true

  constructor(readonly host: State, at: Vector3, velocity: Vector3, private readonly start: number) {
    const centre = at.clone().sub(host.position), across = velocity.clone().normalize()
    const up = centre.clone().cross(across).normalize()
    const inward = centre.clone().normalize().negate()
    let seed = 1931
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
    this.rocks = Array.from({ length: ROCKS }, (_, i) => {
      const x = centre.clone().addScaledVector(inward, 10 + 115 * random())
        .addScaledVector(across, (random() - 0.5) * 92).addScaledVector(up, (random() - 0.5) * 58)
      const r = x.length()
      const y = across.clone().addScaledVector(up, (random() - 0.5) * 0.45)
      y.addScaledVector(x, -y.dot(x) / (r * r)).setLength(i % 11 ? r : -r)
      const radius = 0.23 + 2.35 * random() ** 2
      return { x, y, at: x.clone(), before: x.clone(), rate: Math.sqrt(host.body.gm! / r ** 3), radius, hull: 30 + 40 * radius }
    })
  }

  /** Render and hit-test the same centres. No work on the individual rocks outside the swarm. */
  sweep(from: Vector3, to: Vector3, ut: number) {
    const last = this.elapsed
    this.elapsed = (ut - this.start) * SECONDS_PER_DAY
    const seconds = Math.max(this.elapsed - last, 1e-6)
    this.nearest = Infinity
    this.visible = to.lengthSq() < (this.host.body.radius * 12) ** 2
    if (!this.visible && from.lengthSq() > (this.host.body.radius * 12) ** 2) return 0
    let impact = 0
    for (const rock of this.rocks) {
      if (!rock.radius) continue
      const { at, before, x, y, rate, radius } = rock
      before.copy(x).multiplyScalar(Math.cos(last * rate)).addScaledVector(y, Math.sin(last * rate))
      at.copy(x).multiplyScalar(Math.cos(this.elapsed * rate)).addScaledVector(y, Math.sin(this.elapsed * rate))
      near.subVectors(from, before)
      travel.subVectors(to, at)
      this.nearest = Math.min(this.nearest, travel.length() - radius)
      travel.sub(near)
      const t = Math.max(0, Math.min(1, -near.dot(travel) / (travel.lengthSq() || 1)))
      if (near.addScaledVector(travel, t).lengthSq() > (radius + 0.03) ** 2) continue
      impact += 0.12 + radius * travel.lengthSq() / seconds ** 2 * 4
      rock.radius = 0
    }
    return impact
  }
}
