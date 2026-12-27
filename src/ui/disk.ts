import type { AccretionState } from '../sim/accretion.ts'
import { massLabel } from '../sim/experiment.ts'
import { distance, number } from './dom.ts'

export function diskReadings(d: AccretionState): [string, string][] {
  return [
    ['Black hole', massLabel(d.hole)],
    ['In disk', massLabel(d.gas)],
    ['Inflow', d.rate.toExponential(2) + ' kg/s'],
    ['Disk radius', distance(d.radius)],
    ['Inner disk', number(d.kelvin) + ' K'],
    ['Luminosity', number(d.luminosity / 3.828e26) + ' L☉'],
    ['Polar jets', d.jet > 0.01 ? 'Active' : 'Off'],
  ]
}
