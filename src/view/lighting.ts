import { Color, MathUtils, Vector3, Vector4 } from 'three'
import { BODIES, body, moonsOf, type Body } from '../data/bodies.ts'
import { LOOKS, colorOf } from '../data/looks.ts'
import type { World } from '../sim/world.ts'

const MAX_OCCLUDERS = 4

/** Bodies whose shadow can ever fall on this one: its planet, its moons and its fellow moons. */
const family = (b: Body): Body[] => (b.parent ? [body(b.parent), ...moonsOf(b.parent).filter((m) => m !== b)] : moonsOf(b.id))
const FAMILIES = new Map(BODIES.map((b) => [b.id, family(b)]))

const to = new Vector3()

/** Sunlight, eclipses and planetshine for one body, computed from true positions. */
export class Lighting {
  readonly uniforms = {
    uSunDir: { value: new Vector3(1, 0, 0) },
    uSunlight: { value: 1 },
    uSunSize: { value: 0.005 },
    uOccluders: { value: Array.from({ length: MAX_OCCLUDERS }, () => new Vector4()) },
    uOccluderCount: { value: 0 },
    uRefracted: { value: new Color(0, 0, 0) },
    uShineDir: { value: new Vector3(0, 1, 0) },
    uShine: { value: new Color(0, 0, 0) },
  }
  /** how deep a moon is in its planet's shadow, 0 to 1 */
  shade = 0
  /** how far from the centre, in radii, a shadow still matters */
  private readonly reach: number

  constructor(private readonly body: Body) {
    const rings = LOOKS[body.id]?.rings
    this.reach = rings ? rings.span[1] / body.radius : 1
    // sunlight bent through Earth's air paints an eclipsed Moon copper; other planets leave their moons a dim glow
    if (body.id === 'moon') this.uniforms.uRefracted.value.setRGB(0.085, 0.017, 0.005)
    else if (body.parent) this.uniforms.uRefracted.value.setRGB(0.030, 0.022, 0.016)
  }

  update(world: World) {
    const u = this.uniforms
    const { position, body: here } = world.get(this.body.id)
    const sun = u.uSunDir.value.copy(position).negate()
    const range = sun.length()
    sun.divideScalar(range || 1)
    u.uSunSize.value = world.get('sun').body.radius / (range || 1)
    u.uSunlight.value = world.sunlight

    let n = 0
    this.shade = 0
    for (const candidate of world.sandbox ? BODIES : FAMILIES.get(this.body.id)!) {
      const { exists, body: other } = world.get(candidate.id)
      if (!exists || other.id === here.id || other.id === 'sun') continue
      if (n === MAX_OCCLUDERS) break
      to.subVectors(world.get(other.id).position, position)
      const along = to.dot(sun)
      if (along <= 0 || along >= range) continue
      const aside = Math.sqrt(Math.max(0, to.lengthSq() - along * along))
      if (aside > other.radius + this.reach * here.radius + along * u.uSunSize.value * 1.1) continue
      const blur = along * u.uSunSize.value
      if (other.id === here.parent) this.shade = 1 - MathUtils.smoothstep(aside, other.radius - blur, other.radius + blur)
      u.uOccluders.value[n++]!.set(to.x, to.y, to.z, other.radius).divideScalar(here.radius)
    }
    u.uOccluderCount.value = n

    if (here.parent) this.planetshine(world, position, world.get(here.parent).body)
    else u.uShine.value.setScalar(0)
  }

  private planetshine(world: World, position: Vector3, parent: Body) {
    const u = this.uniforms
    const dir = u.uShineDir.value.subVectors(world.get(parent.id).position, position)
    const size = parent.radius / Math.max(dir.length(), parent.radius)
    dir.normalize()
    // how much of the planet's day side faces this moon
    const phase = 0.5 - 0.5 * dir.dot(u.uSunDir.value)
    u.uShine.value.set(colorOf(parent.id)).multiplyScalar(0.34 * size ** 1.25 * phase * u.uSunlight.value)
  }
}
