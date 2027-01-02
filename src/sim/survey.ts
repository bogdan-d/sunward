import { MathUtils, Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import { isHole } from './experiment.ts'
import { pressureAt } from './hazards.ts'
import type { Ship } from './ship.ts'
import { equilibrium, initialTemperature, reservoir, starTemperature } from './thermal.ts'
import { AU, SOLAR_FLUX } from './world.ts'

const ray = new Vector3(), offset = new Vector3(), forward = new Vector3()
export const BEAM = Math.PI / 10

function measure(ship: Ship) {
  const { world, target, position } = ship, { body, spin } = target
  const { id, name, radius, gm } = body
  const local = offset.subVectors(position, target.position).normalize().applyQuaternion(spin.clone().invert())
  const latitude = Math.asin(MathUtils.clamp(local.y, -1, 1)) * MathUtils.RAD2DEG
  const longitude = Math.atan2(-local.z, local.x) * MathUtils.RAD2DEG
  const sim = world.sandbox
  const flux = (world.climb?.irradiance(world, target.position) ?? 1) * (sim ? sim.irradiance(target.position.clone().add(sim.origin), sim.find(id))
    : SOLAR_FLUX * (AU / target.position.length()) ** 2)
  const kelvin = (id === 'earth' ? world.climb?.earth(world.ut) : undefined) ?? initialTemperature(body) ?? equilibrium(reservoir(body)!, flux)
  return { id, name, ut: world.ut, latitude, longitude, radius, flux, kelvin, bar: pressureAt(body, 0),
    gravity: gm && 1000 * gm / radius ** 2, escape: gm && Math.sqrt(2 * gm / radius) }
}

export type Scan = ReturnType<typeof measure>

/** A gimballed nadir instrument. Loss of signal holds the exposure until the target is reacquired. */
export class Survey {
  readonly log = new Map<BodyId, Scan>()
  active = false
  progress = 0
  display = 0

  start() {
    this.progress = this.display = 0
    this.active = true
  }

  cancel() {
    this.active = false
    this.progress = this.display = 0
  }

  signal(ship: Ship) {
    const { target, position } = ship, { body } = target
    if (!target.exists || isHole(body) || body.kind === 'craft' || starTemperature(body) != null) return 'Select a planet, moon or small body.'
    if (ship.secured) return 'Lift off or undock before scanning.'
    if (ship.jumpTime || ship.drive.active) return 'Return to normal flight.'
    if (ship.events.interference) return 'Solar noise · Exposure held.'
    if (ship.systems.cutout || ship.systems.lost || ship.impact) return 'Restore ship systems.'
    const range = ray.subVectors(target.position, position).length()
    if (range > Math.max(20, 6 * body.radius)) return 'Move closer or enter orbit.'
    ray.normalize()
    if (forward.set(0, 0, -1).applyQuaternion(ship.attitude).dot(ray) < Math.cos(BEAM)) return 'Aim within 18° of the centre.'
    for (const other of ship.world.states) {
      if (!other.exists || other === target) continue
      const projection = offset.subVectors(other.position, position).dot(ray)
      if (projection > 0 && projection < range && offset.lengthSq() - projection ** 2 < other.body.radius ** 2)
        return other.body.name + ' blocks the line of sight.'
    }
    return ''
  }

  step(ship: Ship, dt: number) {
    if (!this.active) {
      if (this.display > 0) this.display -= dt
      return
    }
    if (this.signal(ship)) return
    // Integration time belongs to the pilot's controls, even in accelerated flight.
    this.progress = Math.min(1, this.progress + dt / 3)
    if (this.progress < 1) return
    const scan = measure(ship)
    this.log.delete(scan.id)
    this.log.set(scan.id, scan)
    ship.missions.scanned(scan.id)
    ship.charting.scanned(ship, ship.target)
    this.active = false
    this.display = 4
  }
}
