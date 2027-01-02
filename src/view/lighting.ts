import { Color, MathUtils, Vector3, Vector4 } from 'three'
import { BODIES, body, moonsOf, type Body } from '../data/bodies.ts'
import { lookOf, toneOf } from '../data/looks.ts'
import { SOLAR_TEMPERATURE } from '../sim/thermal.ts'
import type { World } from '../sim/world.ts'
import { sourcesAt } from '../sim/light.ts'
import { infrared } from './infrared.ts'

const MAX_OCCLUDERS = 4

/** Approximate display tint, white-balanced to the Sun. */
export function starColor(kelvin: number, out: Color) {
  const ratio = kelvin / SOLAR_TEMPERATURE
  return ratio <= 1 ? out.setRGB(1, ratio ** 1.65, ratio ** 3.2)
    : out.setRGB(Math.max(0.38, 1 / ratio), Math.max(0.66, 1 / Math.sqrt(ratio)), 1)
}

// The two brightest sources here get independent directions and shadow tests.
// Exposure compresses the combined flux but preserves their relative brightness.
export function lightsAt(world: World, position: Vector3) {
  const lights = sourcesAt(world, position)
  // A swarm that hides the Sun still warms the planets, which is all a heat camera sees.
  if (infrared.value && world.climb && !world.sandbox && lights.length) lights[0]!.intensity = MathUtils.lerp(lights[0]!.intensity, world.climb.irradiance(world, position), infrared.value ** 4)
  // Eyes get used to the light of another star, as they do to that of a lamp, and most of its colour goes.
  if (world.sandbox?.system) for (const light of lights) light.kelvin = MathUtils.lerp(light.kelvin, 5772, 0.68)
  if ((world.sandbox || world.climb) && lights.length) {
    const total = lights[0]!.intensity + (lights[1]?.intensity ?? 0)
    const exposure = Math.min(5, total ** 0.22) / total
    for (const l of lights) l.intensity *= exposure
  }
  return lights
}

/** Bodies whose shadow can ever fall on this one: its planet, its moons and its fellow moons. */
const family = (b: Body): Body[] => (b.parent ? [body(b.parent), ...moonsOf(b.parent).filter((m) => m !== b)] : moonsOf(b.id))
const FAMILIES = new Map(BODIES.map((b) => [b.id, family(b)]))
const to = new Vector3()
const reflected = new Color()

/** Starlight, eclipses and planetshine in true proportions. */
export class Lighting {
  private readonly directions = [new Vector3(1, 0, 0), new Vector3(1, 0, 0)]
  readonly uniforms = {
    uSunDir: { value: this.directions[0]! }, // dominant source for aurora and geysers
    uStarCount: { value: 1 },
    uDirection: { value: this.directions },
    uIntensity: { value: [new Color(), new Color()] },
    uStarSize: { value: new Float32Array(2) },
    uStarParallax: { value: new Float32Array(2) },
    uOccluders: { value: Array.from({ length: 2 * MAX_OCCLUDERS }, () => new Vector4()) },
    uOccluderCount: { value: new Int32Array(2) },
    uRefracted: { value: new Color(0, 0, 0) },
    uShineDir: { value: new Vector3(0, 1, 0) },
    uShine: { value: new Color(0, 0, 0) },
  }
  shade = 0
  private readonly reach: number

  constructor(private readonly body: Body) {
    const rings = lookOf(body)?.rings
    // The rings of invented worlds are given in radii.
    this.reach = rings ? rings.span[1] / (body.world ? 1 : body.radius) : 1
    if (body.id === 'moon') this.uniforms.uRefracted.value.setRGB(0.085, 0.017, 0.005)
    else if (body.parent) this.uniforms.uRefracted.value.setRGB(0.030, 0.022, 0.016)
  }

  update(world: World) {
    const u = this.uniforms
    const { position, body: here } = world.get(this.body.id)
    const lights = lightsAt(world, position)
    u.uStarCount.value = lights.length
    this.shade = 0
    u.uShine.value.setScalar(0)
    const parent = here.parent && world.get(here.parent)
    const dir = u.uShineDir.value
    if (parent) dir.subVectors(parent.position, position).normalize()
    let total = 0
    for (const [i, { source, intensity, kelvin, radius }] of lights.entries()) {
      const sun = this.directions[i]!.subVectors(source.position, position)
      const range = sun.length()
      sun.normalize()
      const size = u.uStarSize.value[i] = Math.min(1, radius / (range || 1))
      u.uStarParallax.value[i] = here.radius / (range || 1)
      const color = starColor(kelvin, u.uIntensity.value[i]!).multiplyScalar(intensity)
      total += intensity
      let n = 0
      for (const candidate of world.sandbox ? BODIES : FAMILIES.get(this.body.id)!) {
        const { exists, body: other, position: centre } = world.get(candidate.id)
        if (!exists || other.id === here.id || other.id === source.body.id) continue
        if (n === MAX_OCCLUDERS) break
        to.subVectors(centre, position)
        const along = to.dot(sun)
        if (along <= 0 || along >= range) continue
        const aside = Math.sqrt(Math.max(0, to.lengthSq() - along * along))
        const blur = along * size
        if (aside > other.radius + this.reach * here.radius + blur * 1.1) continue
        if (other.id === here.parent) this.shade += intensity * (1 - MathUtils.smoothstep(aside, other.radius - blur, other.radius + blur))
        u.uOccluders.value[i * MAX_OCCLUDERS + n++]!.set(to.x, to.y, to.z, other.radius).divideScalar(here.radius)
      }
      u.uOccluderCount.value[i] = n
      if (parent) {
        const angular = parent.body.radius / Math.max(position.distanceTo(parent.position), parent.body.radius)
        const phase = 0.5 - 0.5 * dir.dot(sun)
        u.uShine.value.add(reflected.copy(color).multiplyScalar(0.34 * angular ** 1.25 * phase))
      }
    }
    if (parent) u.uShine.value.multiply(reflected.set(toneOf(parent.body)))
    if (total) this.shade /= total
  }
}
