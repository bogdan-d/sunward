import type { Body, BodyId } from '../data/bodies.ts'
import { SIGMA } from './accretion.ts'

/** Global columns in kg/m². Water includes ice, liquid and vapour. CO₂ is the dry gas fraction. */
export interface Environment {
  readonly gas: number
  readonly water: number
  readonly co2: number
}

type WorldSize = Pick<Body, 'gm' | 'radius'>
const gravity = (b: WorldSize) => 1000 * (b.gm ?? 0) / b.radius ** 2
const fraction = (x: number) => Math.min(1, Math.max(0, x))

/** Approximate inventories, with water expressed as metres of equivalent global depth. */
export function environmentFor(b: Body): Environment | undefined {
  // What an invented world is like was settled when it was made.
  if (b.remnant === 'fragment' || !b.gm || b.world) return
  if (b.environment) return b.environment
  switch (b.template ?? b.id) {
    case 'earth': return { gas: 10300, water: 2.6e6, co2: 0.00042 }
    case 'mars': return { gas: 165, water: 20000, co2: 0.95 }
    case 'venus': return { gas: 1.04e6, water: 0, co2: 0.965 }
    case 'mercury': case 'moon': case 'strayplanet': return { gas: 0, water: 0, co2: 0 }
  }
}

export const dryPressure = (b: WorldSize, env: Environment) => gravity(b) * env.gas / 1e5

/** Resizing spreads the same mass over a new area. Only explicit edits replace an inventory. */
export function adjustEnvironment(b: Body, size: WorldSize, edit: { pressure?: number; water?: number; co2?: number } = {}) {
  const env = environmentFor(b)
  if (!env || !size.gm) return
  const area = (b.radius / size.radius) ** 2
  return {
    gas: edit.pressure == null ? env.gas * area : edit.pressure * 1e5 / gravity(size),
    water: edit.water == null ? env.water * area : edit.water * 1000,
    co2: edit.co2 == null ? env.co2 : edit.co2 / 100,
  }
}

/** Approximate saturation column, with a colder upper atmosphere until the steam regime.
 * The global freezing interval represents partial ice coverage at different latitudes. */
function phases(water: number, g: number, t: number) {
  const saturation = 611 * Math.exp(5300 * (1 / 273.15 - 1 / Math.max(1, t)))
  const vapour = Math.min(water, saturation * (0.14 + 0.86 * fraction((t - 300) / 73)) / g + water * fraction((t - 600) / 47))
  const condensed = water - vapour
  const ice = condensed * fraction((278 - t) / 26)
  return { vapour, ice, liquid: condensed - ice }
}

export function environmentState(b: WorldSize, env: Environment, t: number, id: BodyId) {
  const g = gravity(b), dry = dryPressure(b, env)
  const water = phases(env.water, g, t)
  const steam = water.vapour * g / 1e5, pressure = dry + steam
  const carbon = dry * env.co2
  // Grey opacity calibrated to the present Earth and Venus. At high temperatures
  // the approximation for molecular absorption gives way to exposed hot rock.
  const opacity = 0.22 * Math.sqrt(dry) + 0.027 * Math.log1p(carbon * 1e4) + 1.14 * carbon
    + 0.37 * (steam / 0.0024) ** 0.3
  const emission = 1 / (1 + Math.min(500, opacity) * fraction((2000 - t) / 1000))
  const ground = id === 'venus' ? 0.16 + 0.60 * fraction(dry / 60)
    : id === 'earth' ? 0.14 + 0.16 * fraction(pressure) : id === 'mars' ? 0.25 : id === 'mercury' ? 0.09 : 0.12
  const albedo = ground + Math.max(0, 0.62 - ground) * fraction(water.ice / 2.6e6)
  return { ...water, pressure, albedo, emission }
}

export function conditions(b: Body) {
  if (b.environment && b.temperature != null)
    return environmentState(b, b.environment, b.temperature, b.template ?? b.id)
}

/** Report completed transitions, avoiding a stream of events for partial ice or cloud cover. */
export function climateTransition(before: Body, after: Body) {
  const a = conditions(before), b = conditions(after)
  if (!a || !b) return
  const t = before.temperature!, next = after.temperature!
  if (a.pressure >= 0.001 && b.pressure < 0.001) return 'pressure fell below 1 millibar'
  if (t < 1500 && next >= 1500) return 'widespread surface melting'
  if (t >= 1050 && next < 1050) return 'the crust solidified'
  if (before.environment!.water > 0 && !after.environment!.water) return 'lost the last of its water'
  if (a.liquid > 0 && !b.liquid && b.ice > 0) return 'surface water froze over'
  if (a.liquid > 0 && !b.liquid && b.vapour > 0) return 'all surface water evaporated'
  if (!a.liquid && b.liquid > 0) return a.ice ? 'ice began to thaw' : 'liquid water appeared'
}

/** One implicit global energy balance over the actual gravity step. Phase changes
 * consume or return latent heat. Only gas and vapour can leave the planet. */
export function evolveEnvironment(b: WorldSize, id: BodyId, env: Environment, kelvin: number, flux: number, seconds: number) {
  const g = gravity(b)
  const state = environmentState(b, env, kelvin, id)
  const input = seconds * flux * (1 - state.albedo) / 4
  const air = env.gas + state.vapour
  // Energy-limited escape proxy. We have bolometric light, not a stellar UV spectrum.
  const efficiency = 1e-8 + 0.02 * fraction((kelvin - 400) / 1600) ** 2
  const binding = g * b.radius * 1000
  const escape = air ? Math.min(1, input * efficiency / (binding * air)) : 0
  const gas = env.gas * (1 - escape), water = env.water - escape * state.vapour
  const capacity = 1.5e6 + Math.min(5e4, water) * 4000 + Math.min(1e6, gas) * 1000
  const absorbed = input - escape * air * binding
  const radiation = SIGMA * state.emission * seconds
  const oldVapour = state.vapour * (1 - escape)
  const latent = (t: number) => {
    const next = phases(water, g, t)
    return (next.vapour - oldVapour) * 2256000 - (next.ice - state.ice) * 334000
  }
  const net = absorbed - radiation * (kelvin ** 4 - 81) - latent(kelvin)
  // Bracket by the sensible-heat-only change. Latent heat and outgoing radiation
  // oppose that change, even if a single step spans the entire boiling range.
  const limit = Math.max(0, Math.min(1e9, kelvin + net / capacity))
  let lo = Math.min(kelvin, limit), hi = Math.max(kelvin, limit)
  for (let i = 0; i < 48 && hi - lo > 1e-10; i++) {
    const t = (lo + hi) / 2
    if (capacity * (t - kelvin) + latent(t) + radiation * (t ** 4 - 81) > absorbed) hi = t
    else lo = t
  }
  return { kelvin: (lo + hi) / 2, environment: { gas, water, co2: env.co2 } }
}
