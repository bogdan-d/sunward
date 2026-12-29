import type { Vector3 } from 'three'
import { body, type Body } from '../data/bodies.ts'
import { isHole } from '../sim/experiment.ts'
import { lensRadius, type AccretionState } from '../sim/accretion.ts'
import { starTemperature } from '../sim/thermal.ts'
import { explosionAt } from '../sim/supernova.ts'
import { AU, type World } from '../sim/world.ts'

/** Scene units per astronomical unit. The same at every scale, so Earth's orbit never changes size. */
export const UNITS_PER_AU = 100
export { LENS_RADIUS } from '../sim/accretion.ts'

const EARTH_KM = 6378.14
/** Radius Earth is drawn at in the model, in scene units. */
const EARTH_MODEL = 1.4
/** Moons closer than this many planet radii keep their true proportions, which protects ring systems. */
const NEAR = 2.6

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const SUN = body('sun')

/**
 * Turns true distances into drawn ones. In the model (realism 0) sizes and gaps follow power laws that
 * shrink the big and enlarge the small, so the whole system fits one view. As realism goes to 1 every
 * exponent goes to 1, and the scene is exactly to scale.
 */
export class Scale {
  constructor(private readonly world?: World) {}
  private level = 0
  private sunOffset = this.surfaceOffset()

  get realism() { return this.level }
  set realism(value: number) {
    this.level = value
    this.sunOffset = this.surfaceOffset()
  }

  radius(b: Body): number {
    // Enlarging the stars independently would put one photosphere inside the other.
    const pair = this.world?.sandbox?.binary
    if (pair && (b.id === pair.donor.id || b.id === pair.receiver.id) && (pair.donor.id === 'sun' || pair.receiver.id === 'sun')) {
      const gap = pair.donor.p.distanceTo(pair.receiver.p)
      return this.distance(SUN, gap) * (b.radius / gap)
    }
    if (b.parent && !isHole(b)) {
      const planet = this.world?.get(b.parent).body ?? body(b.parent)
      // Capture by an extra star changes the orbit, not the planet's apparent size.
      if (!isHole(planet) && starTemperature(planet) == null)
        return this.radius(planet) * (b.radius / planet.radius) ** mix(0.75, 1, this.realism)
    }
    return this.modelRadius(b)
  }

  private modelRadius(b: Body) {
    // A linear extrapolation of the enlarged lens would hide a planet before it broke apart.
    const x = (isHole(b) ? lensRadius(b.radius) : b.radius) / EARTH_KM
    const real = (EARTH_KM / AU) * UNITS_PER_AU
    return EARTH_MODEL ** (1 - this.realism) * real ** this.realism * x ** mix(0.5, 1, this.realism)
  }

  /** Use the same distance law as the orbits. Only Real has a uniform scale across the shell. */
  shell(b: Body) {
    if (!b.blast || !this.world) return
    const state = explosionAt(b.blast, this.world.ut)
    if (state.days > 365) return
    const size = Math.max(this.radius(b), UNITS_PER_AU * (state.radius / AU) ** this.exponent)
    return { ...state, size }
  }

  /** Compress the enormous span between the shadow and the outer gas in the model. */
  diskRadius(hole: Body, d: AccretionState) {
    const model = this.radius(hole) * (1.15 + 0.4 * Math.log1p(d.radius / d.inner))
    return model * Math.max(1, UNITS_PER_AU * d.radius / (AU * model)) ** this.realism
  }

  /** Exponent applied to distances from the Sun. The asteroid shader uses the same one. */
  get exponent() {
    return mix(0.42, 1, this.realism)
  }

  /** Added to every distance from the Sun so that its drawn surface is where its true surface is. */
  get offset() {
    const sun = this.world?.get('sun')
    if (sun?.exists && sun.body.stellar) return this.modelRadius(sun.body) - UNITS_PER_AU * (sun.body.radius / AU) ** this.exponent
    return this.sunOffset
  }

  private surfaceOffset() {
    return this.radius(SUN) - UNITS_PER_AU * (SUN.radius / AU) ** this.exponent
  }

  /** Exponent applied to distances from a planet, beyond its rings. */
  get spread() {
    return mix(0.35, 1, this.realism)
  }

  /** Drawn distance from the centre of `from` to something truly `km` away. */
  distance(from: Body, km: number): number {
    if (from.id === 'sun' || isHole(from)) return UNITS_PER_AU * (km / AU) ** this.exponent + this.offset
    const x = km / from.radius
    return this.radius(from) * (x < NEAR ? x : NEAR * (x / NEAR) ** this.spread)
  }

  /** Both distances are in sums of radii. Interpolate the gap logarithmically
   * from physical contact to the unmodified model at the edge of a close pass. */
  encounter(radii: number, gap: number, edge: number) {
    if (gap >= edge || this.realism === 1) return gap
    if (radii <= 1) return 1
    const stretch = (1 - this.realism) * 0.45
    return 1 + (edge - 1) * Math.log1p(stretch * (radii - 1)) / Math.log1p(stretch * (edge * radii / gap - 1))
  }

  /** Inverse of `distance`. */
  km(from: Body, drawn: number): number {
    if (from.id === 'sun' || isHole(from)) return AU * (Math.max(drawn - this.offset, 1e-9) / UNITS_PER_AU) ** (1 / this.exponent)
    const x = drawn / this.radius(from)
    return from.radius * (x < NEAR ? x : NEAR * (x / NEAR) ** (1 / this.spread))
  }

  /** Turn the spot picked among the orbits into km. Even a drop right on the Sun starts clear of it. */
  launchPosition(point: Vector3): Vector3 {
    const drawn = Math.max(point.length(), this.radius(this.world?.get('sun').body ?? SUN) * 1.3)
    if (!point.lengthSq()) point.set(1, 0, 0)
    return point.setLength(Math.min(this.km(SUN, drawn), 45 * AU))
  }

  /** Stretch a true offset from `from` (km) into a drawn offset, in place. */
  apply(from: Body, offset: Vector3): Vector3 {
    const km = offset.length()
    return km === 0 ? offset : offset.multiplyScalar(this.distance(from, km) / km)
  }
}
