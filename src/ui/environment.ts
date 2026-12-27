import type { Body } from '../data/bodies.ts'
import { environmentFor, environmentState } from '../sim/environment.ts'
import { initialTemperature } from '../sim/thermal.ts'
import { number } from './dom.ts'

const depth = (kg: number) => kg > 0 && kg < 1000 ? number(kg) + ' mm' : number(kg / 1000) + ' m'

/** One millimetre of water equivalent to one kg per square metre. */
export function climateReadings(b: Body): [string, string][] {
  const env = environmentFor(b), t = initialTemperature(b)
  if (!env || t == null) return []
  const s = environmentState(b, env, t, b.template ?? b.id)
  return [
    ['Pressure', number(s.pressure) + ' bar'],
    ['Dry CO₂', env.gas ? number(100 * env.co2) + '%' : '—'],
    ['Total water', depth(env.water)],
    ['Liquid', depth(s.liquid)],
    ['Ice', depth(s.ice)],
    ['Vapour', depth(s.vapour)],
    ['Reflectivity', number(s.albedo * 100) + '%'],
    ['Greenhouse', number(t * (1 - s.emission ** 0.25)) + ' K'],
  ]
}
