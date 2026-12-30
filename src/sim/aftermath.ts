import type { Body } from '../data/bodies.ts'
import { conditions } from './environment.ts'
import { DENSITY, templateOf } from './experiment.ts'
import { pressureAt } from './hazards.ts'

const gasGiant = (b: Body) => ['jupiter', 'saturn', 'uranus', 'neptune'].includes(templateOf(b))
const density = (b: Body) => 1000 * DENSITY * b.gm! / b.radius ** 3

/** Collins, Melosh & Marcus (2005), intact projectile drag and gravity-regime
 * transient cavity scaling in SI units. Use the actual air column, with a
 * finite slant path near the horizon. Extrapolate only to regional impacts. */
export function impactSite(target: Body, incoming: Body, speed: number, glance: number, severity: number) {
  const g = 1000 * target.gm! / target.radius ** 2
  const depth = pressureAt(target, 0) * 1e5 / g
  const diameter = incoming.radius * 2000, rho = density(incoming)
  const vertical = Math.sqrt(Math.max(0, 1 - glance * glance))
  const drag = 1.5 * depth / (Math.max(.06, vertical) * rho * diameter)
  const ground = speed * Math.exp(-drag)
  const airLoss = -Math.expm1(-2 * drag)
  const transient = 1.161 * Math.cbrt(rho / density(target) * vertical)
    * diameter ** .78 * (1000 * ground) ** .44 * g ** -.22
  const regional = Math.min(.38, transient / (target.radius * 2000))
  const large = Math.cbrt(severity) * (1 - airLoss)
  const radius = Math.max(regional, large)
  return { radius, ground, airLoss }
}

/** Keep a permanent rocky rim. The blanket of excavated material weathers
 * most quickly where surface water returns. Cloud marks disperse completely.
 * These are illustrative timescales in simulation days. */
export function aftermath(b: Body, ut: number) {
  const scar = b.scar
  if (!scar) return
  const gas = gasGiant(b)
  const age = scar.ut == null ? Infinity : Math.abs(ut - scar.ut)
  const heat = Math.exp(-age / (.03 + 9 * scar.radius ** 1.5))
  const climate = conditions(b)
  const water = Math.min(1, (climate?.liquid ?? 0) / 100000)
  const air = Math.min(1, Math.sqrt(climate?.pressure ?? 0))
  const days = gas ? 14 : (180 + 5000 * scar.radius) / (.01 + air * .15 + water)
  const cover = scar.ut == null ? 1 : Math.exp(-age / days)
  const molten = !gas && (b.temperature ?? 0) > 1400
  const label = gas ? cover > .05 ? 'Dispersing plume' : 'Clouds restored'
    : molten || heat > .55 ? 'Molten' : heat > .02 ? 'Cooling crust'
    : cover > .9 ? 'Fresh rock' : cover > .12 ? water > .1 ? 'Reflooding' : 'Weathering' : 'Weathered rim'
  return { gas, heat, cover, label, width: b.radius * scar.radius * 2 }
}
