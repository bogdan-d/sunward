import type { Ship } from '../sim/ship.ts'
import { percent } from '../sim/systems.ts'
import { distance } from './dom.ts'

const number = new Intl.NumberFormat('en', { maximumSignificantDigits: 3 })
const value = (n: number) => n > 0 && n < 0.001 ? n.toExponential(1) : number.format(n)

/** The bridge and the two versions of the menu share the same units. */
export function telemetry({ systems: s, field }: Ship) {
  const { space } = s
  const rows: [string, string][] = []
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
