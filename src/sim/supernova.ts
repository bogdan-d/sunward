import { Vector3 } from 'three'
import type { Body, BodyId } from '../data/bodies.ts'
import type { Mass } from './debris.ts'
import { conditions } from './environment.ts'
import type { Particle } from './gravity.ts'
import { horizon, SOLAR_GM } from './experiment.ts'
import { LIGHT_SPEED } from './relativity.ts'
import { massive, trackFor } from './stellar.ts'

/** One expanding shell. Its escaping gas is outside the gravitational system. */
export interface Blast {
  ut: number
  radius: number
  ejecta: number
  speed: number
  /** Signed kick in km/s and the resulting ballistic shell in inertial coordinates. */
  launch?: { kick: number; p: number[]; v: number[] }
  /** Shared with earlier layouts. Always replace this list when the shell reaches a world. */
  reached?: readonly BodyId[]
}

/** A positive impulse adds to the progenitor's motion relative to the primary.
 * The escaping mass takes the opposite impulse. */
export function recoil(core: Mass, primary: Mass, kick: number) {
  const blast = core.blast!
  const direction = core.v.clone().sub(primary.v).normalize()
  if (!direction.lengthSq()) direction.x = 1
  const gas = core.v.clone().addScaledVector(direction, -kick * core.gm / blast.ejecta)
  blast.launch = { kick, p: core.p.toArray(), v: gas.toArray() }
  core.v = core.v.clone().addScaledVector(direction, kick)
}

/** Unkicked legacy shells follow the remnant. A kick, including a zero-kick
 * control in the same experiment, gives the gas its own trajectory. */
export function shellCentre(blast: Blast, ut: number, out?: Vector3) {
  if (!blast.launch) return
  const { p, v } = blast.launch, t = (ut - blast.ut) * 86400
  return (out ?? new Vector3()).set(p[0]! + t * v[0]!, p[1]! + t * v[1]!, p[2]! + t * v[2]!)
}

/** Split the next drift at a moving shell. Approach conservatively, refining down to a millisecond. */
export function shellWatches(input: Particle[], direction: number) {
  const watches: { source: number; target: number; gap: (t: number) => number; limit: (t: number) => number }[] = []
  input.forEach(({ flash, p, v }, source) => {
    if (!flash || (flash.ut - flash.source.ut) * direction < 0) return
    const { speed, reached, launch } = flash.source
    const start = explosionAt(flash.source, flash.ut).radius
    const centre = shellCentre(flash.source, flash.ut)
    const drift = launch && new Vector3().fromArray(launch.v)
    const velocity = drift ?? v
    const at = new Vector3()
    input.forEach((b, target) => {
      if (!b.id || !b.gm || !b.heat || reached?.includes(b.id)) return
      const gap = (t: number) => {
        const c = centre && drift ? at.copy(centre).addScaledVector(drift, t) : p
        return Math.hypot(b.p.x - c.x, b.p.y - c.y, b.p.z - c.z) - b.radius - start - Math.abs(t) * speed
      }
      // Older recordings and late additions can start behind the shell. Allow an exact pre-impact branch.
      if (gap(0) < -0.002 * speed) return
      const limit = (t: number) => Math.max(0.001, gap(t) / (speed + Math.hypot(b.v.x - velocity.x, b.v.y - velocity.y, b.v.z - velocity.z)))
      watches.push({ source, target, gap, limit })
    })
  })
  return watches
}

/** Project a spherical shell onto the world's disk. The escaping material is outside the gravity model. */
export function shockWorld(star: Mass, world: Mass, direction: number, ut: number) {
  const { ejecta, speed, launch } = star.blast!
  const radial = world.p.clone().sub(shellCentre(star.blast!, ut) ?? star.p)
  const r = Math.max(world.radius, radial.length())
  const relative = radial.setLength(direction * speed).add(launch ? new Vector3().fromArray(launch.v) : star.v).sub(world.v)
  const v = relative.length()
  const intercepted = ejecta * (world.radius / (2 * r)) ** 2
  const fraction = intercepted / (world.gm + intercepted)
  // Half of the inelastic momentum change, with the same bulk heating scale as solid impacts.
  const dv = 0.5 * fraction * v
  world.v.addScaledVector(relative, 0.5 * fraction)
  const kelvin = world.temperature!
  const rise = Math.min(1e9 - kelvin, 120 * 0.5 * fraction * v ** 2)
  let loss = 0
  const env = world.environment, vapour = conditions(world)?.vapour ?? 0
  if (env && env.gas + vapour > 0) {
    // Intercepted mass spread over the global area in kg/m². Only exposed gas and steam escape.
    const column = intercepted / (6.6743e-20 * 4 * Math.PI * (world.radius * 1000) ** 2)
    const escape = Math.sqrt(2 * world.gm / world.radius)
    loss = -Math.expm1(-0.1 * column * v / ((env.gas + vapour) * escape))
    world.environment = { ...env, gas: env.gas * (1 - loss), water: Math.max(0, env.water - vapour * loss) }
  }
  world.temperature = kelvin + rise
  return { dv, rise, loss }
}

export function collapse(b: Body, ut: number) {
  const track = trackFor(b)
  if (!track || !massive(track) || !b.gm) return
  // Progenitor mass is only a proxy for core structure and fallback.
  const hole = track.gm >= 25 * SOLAR_GM
  const gm = hole ? 0.3 * track.gm : 1.4 * SOLAR_GM
  const ejecta = b.gm - gm
  if (ejecta <= 0) return
  // Characteristic non-relativistic speed for 10^44 J of kinetic energy.
  const speed = Math.min(30000, Math.sqrt(2e44 * 6.6743e-20 / ejecta) / 1000)
  const blast: Blast = { ut, radius: b.radius, ejecta, speed }
  return {
    gm, blast, radius: hole ? horizon(gm) : 12, day: hole ? 0 : 1e-6,
    template: hole ? 'blackhole' as const : 'sun' as const, temperature: hole ? 0 : 600000,
    material: hole ? 'Black hole' : 'Neutron-rich matter', name: b.name + ' remnant',
  }
}

export function explosionAt(blast: Blast, ut: number) {
  const days = Math.abs(ut - blast.ut)
  const radius = blast.radius + days * 86400 * blast.speed
  return { radius, days, brightness: flash(days) }
}

/** Illustrative radiative peak followed by a fading tail, in solar luminosities. */
function flash(days: number) {
  if (days < 0 || days > 1500) return 0
  return 1e9 * (0.8 * Math.exp(-days / 17) + 0.2 * Math.exp(-days / 85))
}

export function flashFlux(blast: Blast, ut: number, distance2: number) {
  const delay = Math.max(0, Math.sqrt(distance2) - blast.radius) / (LIGHT_SPEED * 86400)
  const solar = flash(Math.abs(ut - blast.ut) - delay)
  return solar * 3.828e26 / (4 * Math.PI * 1e6 * Math.max(distance2, blast.radius ** 2))
}

/** First contact along the current relative velocity. Zero means inside the expanding front. */
export function blastTiming(blast: Blast, ut: number, offset: Vector3, velocity: Vector3) {
  const age = (ut - blast.ut) * 86400
  const range = offset.length()
  function arrival(speed: number) {
    const r = blast.radius + speed * age
    if (range <= r) return 0
    // Solve |offset + velocity t| = r + speed t, avoiding cancellation near the shell.
    const c = (range - r) * (range + r), b = r * speed - offset.dot(velocity), a = speed ** 2 - velocity.lengthSq()
    const root = Math.sqrt(b * b + a * c)
    if (b < 0 && a > 0) return (root - b) / a
    return b + root > 0 ? c / (b + root) : Infinity
  }
  return { range, flash: arrival(LIGHT_SPEED), shock: arrival(blast.speed) }
}
