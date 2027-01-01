import { MathUtils, Quaternion, Vector3 } from 'three'
import type { Body, BodyId } from '../data/bodies.ts'
import { LOOKS, type Rings } from '../data/looks.ts'
import { conditions } from './environment.ts'
import { datum } from './elevation.ts'
import { templateOf } from './experiment.ts'
import { G } from './propulsion.ts'
import type { RingState } from './rings.ts'
import type { Ship } from './ship.ts'
import { blastTiming, explosionAt, flashFlux, shellCentre } from './supernova.ts'
import { AU, SECONDS_PER_DAY, SOLAR_FLUX, type State, type World } from './world.ts'

const pole = new Vector3(), radial = new Vector3(), side = new Vector3()
const local = new Vector3(), inverse = new Quaternion()
const path = new Vector3(), hit = new Vector3(), tangent = new Vector3()
const axis = new Vector3(), toward = new Vector3(), relative = new Vector3()

// Approximate density at the datum (kg/m³), scale height (km) and pressure (bar).
// The visible atmosphere is deliberately exaggerated and isn't a density profile.
const AIR: Partial<Record<BodyId, readonly [number, number, number]>> = {
  earth: [1.22, 8.5, 1.01], mars: [0.02, 11, 0.0061], venus: [65, 16, 92],
  titan: [5.3, 21, 1.47], jupiter: [0.16, 27, 1], saturn: [0.19, 60, 1],
  neptune: [0.45, 20, 1], uranus: [0.42, 27, 1], pluto: [0.00006, 50, 0.00001], triton: [0.00008, 25, 0.000014],
}

/** Approximate static pressure at the observer's altitude above the datum, in bar. */
export function pressureAt(body: Body, altitude: number) {
  const profile = AIR[templateOf(body)]
  if (!profile && !body.environment) return 0
  const [, height, normal] = profile ?? AIR.earth!
  if (altitude > 16 * height) return 0
  return (conditions(body)?.pressure ?? normal) * Math.exp(-altitude / height)
}

export function densityAt(body: Body, altitude: number) {
  const [density, , normal] = AIR[templateOf(body)] ?? AIR.earth!
  return density * pressureAt(body, Math.max(0, altitude)) / normal
}

/** Atmospheric depth is measured from the oblate datum, independent of terrain and obstacles. */
export function airAltitude(s: State, offset: Vector3) {
  local.copy(offset).normalize().applyQuaternion(inverse.copy(s.spin).invert())
  return offset.length() - datum(s.body, local)
}

/** Velocity of a point fixed to a rotating body. Offset and result are in world axes. */
export function surfaceMotion(world: World, s: State, offset: Vector3, out: Vector3, centripetal?: Vector3) {
  const { day, parent } = s.body
  world.motion(s.body.id, out)
  axis.set(0, 1, 0).applyQuaternion(s.spin)
  let omega = day ? 2 * Math.PI / (day * SECONDS_PER_DAY) : 0
  if (!day && parent && world.get(parent).exists) {
    // Match World.orient's locked face, including eccentric and retrograde orbits.
    toward.subVectors(world.get(parent).position, s.position).projectOnPlane(axis)
    world.motion(parent, relative).sub(out)
    omega = side.crossVectors(toward, relative).dot(axis) / (toward.lengthSq() || 1)
  }
  side.crossVectors(axis, offset).multiplyScalar(omega)
  centripetal?.crossVectors(axis, side).multiplyScalar(omega)
  return out.add(side)
}

function bandOpacity(rings: Rings, r: number) {
  const { span: [a, b], profile, source } = rings
  if (r < a || r > b) return 0
  if (profile) return profile[4 * Math.round((r - a) / (b - a) * (profile.length / 4 - 1)) + 3]! / 255
  if (typeof source !== 'string') return source.find((band) => r >= band.inner && r <= band.outer)?.opacity ?? 0
  // Only until Saturn's measured optical depth profile arrives.
  return r < 74658 ? 0.01 : r < 92000 ? 0.1 : r < 117600 ? 0.85 : r < 122000 ? 0.05 : r < 137000 ? 0.5 : 0
}

function debrisOpacity(state: RingState, r: number) {
  const { ring, coverage, inner, outer, phase, strength } = state
  if (r < inner || r > outer) return 0
  if (coverage < 1) {
    const shear = ((r - inner) / (outer - inner) - 0.5) * coverage * 4
    radial.fromArray(ring.radial).applyAxisAngle(pole, phase - shear)
    if (radial.angleTo(hit) > Math.PI * coverage) return 0
  }
  const gap = ring.gap
  return state.opacity * (gap && Math.abs(r - gap.radius) < gap.width ? 1 - strength : 1)
}

/** Column swept through a thin ring, including crossings faster than one frame. */
function ringStrike(start: Vector3, end: Vector3, seconds: number, gm: number, rings: Rings | RingState) {
  const a = start.dot(pole), b = end.dot(pole), thick = 0.1
  if (Math.min(a, b) > thick || Math.max(a, b) < -thick) return 0
  const rate = b - a
  const centre = rate ? -a / rate : 0.5, half = rate ? thick / Math.abs(rate) : 0.5
  const first = Math.max(0, centre - half), last = Math.min(1, centre + half)
  if (last <= first) return 0
  hit.lerpVectors(start, end, (first + last) / 2)
  const r = hit.addScaledVector(pole, -hit.dot(pole)).length()
  const opacity = 'ring' in rings ? debrisOpacity(rings, r) : bandOpacity(rings, r)
  if (!opacity) return 0
  tangent.crossVectors(pole, hit).setLength(Math.sqrt(gm / r))
  const speed = path.subVectors(end, start).divideScalar(seconds).sub(tangent).length()
  const column = Math.min(20, speed * (last - first) * seconds / (2 * thick))
  return opacity * column * Math.min(10, (speed / 28) ** 2)
}

/** Follow the next incoming shell, then keep the most recent blast available for inspection. */
export function blastForecast({ world, position, velocity }: Ship) {
  const sim = world.sandbox
  if (!sim?.blasts.length) return
  let best
  for (const source of sim.blasts) {
    const blast = source.blast!
    if (world.ut < blast.ut) continue
    const centre = shellCentre(blast, world.ut, axis)
    radial.addVectors(position, sim.origin).sub(centre ?? source.p)
    relative.addVectors(velocity, sim.originVelocity).sub(blast.launch ? axis.fromArray(blast.launch.v) : source.v)
    const times = blastTiming(blast, world.ut, radial, relative)
    const eta = times.shock || Infinity
    if (best && (eta > best.eta || eta === best.eta && blast.ut <= best.blast.ut)) continue
    best = { ...times, eta, blast, name: source.name, flux: flashFlux(blast, world.ut, radial.lengthSq()) }
  }
  return best
}

/** External conditions are measured even with damage disabled. Accelerations are km/s². */
export class Exposure {
  readonly inertialStart = new Vector3()
  readonly drag = new Vector3()
  /** Air relative to the hull, in world axes (km/s), before buffeting. */
  readonly flow = new Vector3()
  density = 0
  airspeed = 0
  pressure = 0
  heating = 0
  plasma = 0
  flux = 0
  tides = 0
  belts = 0
  particles = 0
  ejecta = 0

  clearAir() {
    this.density = this.airspeed = this.pressure = this.heating = this.plasma = 0
    this.flow.setScalar(0)
    this.drag.setScalar(0)
  }

  sample(ship: Ship, seconds: number) {
    const { world, position, velocity, arcade } = ship, sim = world.sandbox
    const air = this.flow
    this.flux = (world.climb?.irradiance(world, position) ?? 1) * (sim ? sim.irradiance(radial.addVectors(position, sim.origin))
      : SOLAR_FLUX * AU ** 2 / Math.max(world.get('sun').body.radius ** 2, position.lengthSq()))
    this.tides = this.belts = this.particles = this.ejecta = 0
    this.clearAir()
    for (const s of world.states) {
      const { body } = s
      if (!s.exists || !body.gm) continue
      const d = radial.subVectors(position, s.position).length()
      // Differential acceleration in g over a 60 m hull, even while freely falling.
      this.tides = Math.max(this.tides, 2 * body.gm * 0.06 / (Math.max(d, body.radius) ** 3 * G))
      if (templateOf(body) === 'jupiter') {
        // Exposure is sampled before either craft drifts, including the first frame after a jump.
        const { light } = ship.missions
        if (body.id !== 'jupiter' || !(light.screen || light.inRange(ship))) this.belts += (3 * body.radius / Math.max(d, body.radius)) ** 3
      }
      if (d > body.radius + 1000 || ship.drive.active || ship.jumpTime) continue
      const altitude = airAltitude(s, radial)
      const density = densityAt(body, altitude)
      if (density <= this.density || density < 1e-8) continue
      this.density = density
      if (ship.secured || ship.impact) continue
      // Arcade carries the frame velocity separately. Holding still must mean zero wind.
      if (arcade.active) air.copy(arcade.velocity).negate()
      else surfaceMotion(world, s, radial, air).sub(velocity)
      const speed = this.airspeed = air.length() * 1000
      this.pressure = 0.5 * density * speed ** 2
      // Sutton–Graves cold-wall estimate in W/m² (NASA NTRS 20080013535, eq. 1).
      // Approximate other gases as air and both ships' rounded leading edges as 15 cm radius.
      const id = templateOf(body)
      this.heating = (id === 'mars' ? 1.9027e-4 : 1.74153e-4) * Math.sqrt(density / 0.15) * speed ** 3
      // Fade before the density cutoff even at Arcade's exaggerated approach speeds.
      const height = AIR[id]?.[1] ?? AIR.earth![1]
      this.plasma = MathUtils.smoothstep(speed, 1600, 3900) * MathUtils.smoothstep(Math.sqrt(this.heating), 230, 1600)
        * MathUtils.smoothstep(density, 1e-8, 1e-6) * (1 - MathUtils.smoothstep(altitude / height, 11, 16))
      if (arcade.active || !seconds) continue
      // Integrate quadratic drag analytically at local density. Even at 100× it cannot reverse the airflow.
      const k = density * speed * seconds / (2 * 12000)
      this.drag.copy(air).multiplyScalar(k / (1 + k))
      const t = world.ut * SECONDS_PER_DAY
      const buffeting = Math.min(0.002, 0.08 * this.drag.length() / seconds)
      this.drag.addScaledVector(side.crossVectors(radial, air).normalize(), seconds * buffeting * (Math.sin(t * 3.2) + 0.45 * Math.sin(t * 11.7)))
    }
  }

  sweep(world: World, s: State, start: Vector3, end: Vector3, seconds: number) {
    const b = s.body, rings = b.system ? undefined : LOOKS[templateOf(b)]?.rings
    if (rings) {
      pole.set(0, 1, 0).applyQuaternion(s.spin)
      this.particles += ringStrike(start, end, seconds, b.gm!, rings)
    }
    const debris = world.sandbox?.ringAt(b.id)
    if (debris) {
      pole.fromArray(debris.ring.pole)
      this.particles += ringStrike(start, end, seconds, b.gm!, debris)
    }
    if (b.blast) {
      const shell = explosionAt(b.blast, world.ut)
      const previous = shellCentre(b.blast, world.ut - seconds / SECONDS_PER_DAY, axis)
      const before = previous ? previous.distanceTo(this.inertialStart) : start.length()
      const centre = shellCentre(b.blast, world.ut, axis)
      const after = centre ? radial.addVectors(end, s.position).add(world.sandbox!.origin).distanceTo(centre) : end.length()
      if ((before > shell.radius - b.blast.speed * seconds) !== (after > shell.radius))
        this.ejecta += (AU / shell.radius) ** 2 * (b.blast.speed / 2000) ** 2
    }
  }
}
