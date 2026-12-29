import { blastForecast } from '../sim/hazards.ts'
import type { Ship } from '../sim/ship.ts'
import { percent } from '../sim/systems.ts'
import { distance, duration } from './dom.ts'

const number = new Intl.NumberFormat('en', { maximumSignificantDigits: 3 })
const value = (n: number) => n > 0 && n < 0.001 ? n.toExponential(1) : number.format(n)

export function braking(ship: Ship) {
  if (ship.systems.offline) return 'Drives offline'
  if (ship.arcade.active) return 'Auto brake · Release to stop'
  const range = ship.stoppingDistance
  return Number.isFinite(range) ? 'Brake ≈ ' + distance(range) : 'Too little fuel to stop'
}

export const arrival = (s: number) => !s ? 'Passed' : !Number.isFinite(s) ? 'No intercept' : s < 600 ? Math.ceil(s) + ' s' : duration(s)

export function blastStatus(ship: Ship) {
  const forecast = !ship.drive.active && blastForecast(ship)
  if (!forecast || !Number.isFinite(forecast.eta)) return ''
  return forecast.flash ? 'Flash in ' + arrival(forecast.flash) : 'Shock in ' + arrival(forecast.shock)
}

export function systemHint(ship: Ship) {
  if (ship.rockets) return 'No warp or jumps. Use burns for transfers. Land to refuel.'
  if (ship.finiteFuel) return ship.mothership ? 'Refuel on the ground or dock to transfer fuel.' : 'Land to refuel. Coasting uses no fuel.'
  return ship.systems.simulation ? 'Power and cooling are finite. Coast to recharge.' : 'Unlimited power and protection. Try the practice field at Vesta.'
}

/** The bridge and the two versions of the menu share the same units. */
export function telemetry({ systems: s, field }: Ship) {
  const { space } = s
  const rows: [string, string][] = []
  if (s.tank.limited) rows.push(
    ['Fuel', value(s.tank.fuel) + ' t'], ['Δv left', value(s.tank.budget) + ' km/s'],
  )
  if (s.simulation) rows.push(
    ['Hull', percent(s.hull)], ['Shield', s.shields ? percent(s.shield) : 'Off'],
    ['Power', percent(s.energy)], ['Generation', (s.generation * 100).toFixed(1) + '%/s'],
    ['Demand', (s.draw * 100).toFixed(1) + '%/s'], ['Temperature', Math.round(s.kelvin) + ' K'],
    ['Cooling', Math.round(s.coolingRate / 1000) + ' kW/m²'],
  )
  rows.push(['Irradiance', value(space.flux / 1000) + ' kW/m²'], ['Tidal stress', value(space.tides) + ' g'])
  if (space.density) rows.push(['Airspeed', value(space.airspeed) + ' m/s'], ['Dynamic p.', value(space.pressure / 1000) + ' kPa'])
  if (field && Number.isFinite(field.nearest)) rows.push(['Closest rock', distance(Math.max(0, field.nearest))])
  return rows
}
