import type { Vector3 } from 'three'
import { body } from '../data/bodies.ts'
import { radiation, SOLAR_TEMPERATURE, starTemperature } from './thermal.ts'
import { SOLAR_FLUX, type State, type World } from './world.ts'
import { flashFlux, shellCentre } from './supernova.ts'

const SUN = body('sun')

/** The two brightest sources here, in order. A central mass can be dark while a companion lights the ground. */
export function sourcesAt(world: World, position: Vector3) {
  const sim = world.sandbox, sun = world.get('sun')
  const through = world.climb?.transmission(world, position) ?? 1
  if (!sim) return [{ source: sun, intensity: through, kelvin: SOLAR_TEMPERATURE, radius: SUN.radius }]
  const lights: { source: State; intensity: number; kelvin: number; radius: number }[] = []
  for (const star of sim.stars) {
    const source = world.get(star.id), kelvin = starTemperature(star)!, radius = star.radius
    const r2 = source.position.distanceToSquared(position)
    if (!r2 || !kelvin) continue
    const intensity = radiation(radius, kelvin) / (Math.max(r2, radius ** 2) * SOLAR_FLUX) * (source === sun ? through : 1)
    lights.push({ source, intensity, kelvin, radius })
  }
  for (const d of sim.accretion) {
    const source = world.get(d.disk.host)
    const r2 = source.position.distanceToSquared(position)
    if (!r2 || !d.power) continue
    const intensity = d.power / (Math.max(r2, d.inner ** 2) * SOLAR_FLUX)
    lights.push({ source, intensity, kelvin: d.kelvin, radius: d.inner })
  }
  for (const m of sim.blasts) {
    const core = world.get(m.id), blast = m.blast!
    const positionAtFlash = shellCentre(blast, world.ut)
    const source = positionAtFlash ? { ...core, position: positionAtFlash.sub(sim.origin) } : core
    const r2 = source.position.distanceToSquared(position)
    if (!r2) continue
    const intensity = flashFlux(blast, world.ut, r2) / SOLAR_FLUX
    if (!intensity) continue
    const light = lights.find((l) => l.source === source)
    if (light) {
      if (intensity > light.intensity) { light.kelvin = 11000; light.radius = blast.radius }
      light.intensity += intensity
    } else lights.push({ source, intensity, kelvin: 11000, radius: blast.radius })
  }
  // Old saves only recorded the Sun's disruption animation.
  if (!sun.exists && !sim.accreting(sim.centreId) && world.sunlight > 0) {
    lights.push({ source: world.get(sim.centreId), intensity: world.sunlight, kelvin: SOLAR_TEMPERATURE, radius: SUN.radius })
  }
  lights.sort((a, b) => b.intensity - a.intensity)
  if (lights.length > 2) lights.length = 2
  return lights
}
