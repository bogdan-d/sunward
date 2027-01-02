import { Vector3 } from 'three'
import type { Body } from '../data/bodies.ts'
import FACTS from '../data/facts.json'
import type { Particle } from './gravity.ts'
import { diskAt, horizon, SIGMA } from './accretion.ts'
import { ringAt, ringEvent, ringShade, type RingState, type RingEvent } from './rings.ts'
import { flashFlux, shellCentre } from './supernova.ts'
import { environmentState, evolveEnvironment, type Environment } from './environment.ts'
import { transmission } from './shadow.ts'

export const SOLAR_TEMPERATURE = 5772

export function starTemperature(b: Body) {
  const id = b.template ?? b.id
  if (id === 'sun') return b.temperature ?? SOLAR_TEMPERATURE
  if (id === 'reddwarf') return b.temperature ?? 3200
  return undefined
}

export function initialTemperature(b: Body) {
  const entry = FACTS[(b.template ?? b.id) as keyof typeof FACTS]
  const mean = entry && 'temperature' in entry ? entry.temperature[0] : null
  return b.temperature ?? starTemperature(b) ?? (mean == null ? undefined : mean + 273.15)
}

/** Divide by squared distance in km to get irradiance in W/m². */
export const radiation = (radius: number, kelvin: number) => SIGMA * kelvin ** 4 * radius ** 2

// A single heat reservoir per m². Effective emission includes atmospheric insulation.
// These are illustrative bulk parameters, not local weather or detailed interiors.
function surface(albedo: number, emission: number, capacity: number, floor = 3) {
  return { absorb: (1 - albedo) / (4 * SIGMA * emission), loss: SIGMA * emission / capacity, floor4: floor ** 4 }
}
const rock = surface(0.12, 0.96, 1.5e6)
const ice = surface(0.55, 0.97, 8e5)
const dust = surface(0.05, 0.96, 3e5)
const surfaces: Partial<Record<Body['id'], typeof rock>> = {
  mercury: surface(0.09, 0.96, 8e5), venus: surface(0.76, 0.0049, 1e9),
  earth: surface(0.30, 0.61, 2.1e8), mars: surface(0.25, 0.91, 4e6),
  jupiter: surface(0.50, 0.50, 5e8, 151), saturn: surface(0.34, 0.55, 4e8, 124),
  uranus: surface(0.30, 0.60, 3e8, 52), neptune: surface(0.29, 0.62, 3e8, 65),
  europa: ice, enceladus: ice, triton: ice, pluto: ice, eris: ice,
}

export function reservoir(b: Body) {
  const id = b.template ?? b.id
  if (b.world?.warm) {
    // Its air, and the tides that knead it, keep it as warm as it was made for as long as its star shines as it does.
    const { kelvin, flux } = b.world.warm, bare = Math.sqrt(Math.sqrt(0.7 * flux / (4 * SIGMA))), kneaded = kelvin > 1.7 * bare + 200
    return surface(0.3, kneaded ? 1 : (bare / kelvin) ** 4, 2e7, kneaded ? kelvin : 3)
  }
  if (b.environment && b.temperature != null) {
    const { albedo, emission } = environmentState(b, b.environment, b.temperature, id)
    return surface(albedo, emission, 1.5e6)
  }
  if (id === 'blackhole' || b.kind === 'craft' || starTemperature(b) != null) return undefined
  if (b.kind === 'comet' || id === 'straycomet') return dust
  if (/ice/i.test(b.material ?? '')) return ice
  return surfaces[id] ?? rock
}

export type Heat = typeof rock & { kelvin: number; environment?: Environment; template?: Body['id'] }

export function equilibrium(s: typeof rock, flux: number) {
  return Math.min(1e9, Math.sqrt(Math.sqrt(s.floor4 + flux * s.absorb)))
}

/** dT/dt = loss × (equilibrium⁴ − T⁴). Relax toward equilibrium without overshoot.
 * For cooling, integrate 1/T³, which is linear for a body radiating into darkness. */
export function evolve(s: Heat, flux: number, seconds: number) {
  const t = s.kelvin, e = equilibrium(s, flux), k = s.loss * seconds
  if (t <= e) {
    s.kelvin += (e - t) * -Math.expm1(-k * (e + t) * (e * e + t * t))
  } else {
    const x = e / t, rate = 3 * k * e ** 3 * (1 + x) * (1 + x * x) / (1 + x + x * x)
    s.kelvin = t / Math.cbrt(1 + ((t / e) ** 3 - 1) * -Math.expm1(-rate))
  }
}

export type LightSource = Pick<Particle, 'p' | 'radius' | 'power' | 'disk' | 'flash'>
const flashPosition = new Vector3()

type Surface = Pick<Particle, 'p' | 'radius'>

export function incoming(target: Surface, stars: LightSource[], ring?: RingState, seconds = 0, blockers?: Surface[]) {
  let flux = 0
  for (const star of stars) {
    const x = target.p.x - star.p.x, y = target.p.y - star.p.y, z = target.p.z - star.p.z
    const light = ring ? 1 - ringShade(ring, target.radius, x, y, z) : 1
    const d2 = x * x + y * y + z * z
    const visible = blockers && !star.disk ? transmission(target, star, blockers) : 1
    flux += visible * light * (star.power ?? 0) / Math.max((star.disk ? 3 * star.radius : star.radius) ** 2, d2)
    if (star.flash) {
      const { source } = star.flash, ut = star.flash.ut + seconds / 86400
      const p = shellCentre(source, ut, flashPosition)
      if (!p) flux += light * flashFlux(source, ut, d2)
      else {
        const dx = target.p.x - p.x, dy = target.p.y - p.y, dz = target.p.z - p.z
        const through = ring ? 1 - ringShade(ring, target.radius, dx, dy, dz) : 1
        flux += through * flashFlux(source, ut, dx * dx + dy * dy + dz * dz)
      }
    }
  }
  return flux
}

/** Follow the gravity solver's actual drift intervals, including interrupted worker jobs. */
export function heatStep(bodies: Particle[], moving: Particle[]) {
  const stars = bodies.filter((b) => b.power || b.disk || b.flash)
  const disks = bodies.flatMap((b, i) => b.disk ? [{ b, i, start: b.disk.ut, disk: b.disk.source }] : [])
  const targets = bodies.filter((b) => b.heat)
  if (!targets.length && !disks.length) return
  const rings = targets.map((b) => b.ring && ringAt(b.ring.source, b, b.ring.ut))
  const irradiance = (b: Particle, i: number, seconds: number) => incoming(b, stars, rings[i], seconds, b.id === 'earth' ? bodies : undefined)
  const previous = targets.map((b, i) => irradiance(b, i, 0))
  return (elapsed: number, seconds: number) => {
    let event: RingEvent | undefined
    for (const { b, i, start, disk } of disks) {
      const state = diskAt(disk, b.gm, start + seconds / 86400)
      b.power = state.power
      moving[i]!.radius = b.radius = horizon(state.hole)
    }
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i]!
      if (target.ring) {
        const index = bodies.indexOf(target)
        const state = ringAt(target.ring.source, target, target.ring.ut + seconds / 86400)
        const before = rings[i]!.gm
        const fallen = Math.max(0, before - state.gm)
        // The planet and ring already share GM. Deposit volume at the planet's bulk density.
        target.radius *= Math.cbrt(1 + fallen / (target.gm - before))
        moving[index]!.radius = target.radius
        target.heat!.kelvin += 120 * fallen * (1 / target.radius - 0.5 / state.ring.radius)
        rings[i] = state
        event ??= ringEvent(state, index, bodies)
      }
      const flux = irradiance(target, i, seconds)
      const heat = target.heat!, mean = (previous[i]! + flux) / 2
      if (heat.environment) {
        const next = evolveEnvironment(target, heat.template!, heat.environment, heat.kelvin, mean, elapsed)
        heat.environment = next.environment
        heat.kelvin = next.kelvin
      } else evolve(heat, mean, elapsed)
      previous[i] = flux
    }
    return event
  }
}
