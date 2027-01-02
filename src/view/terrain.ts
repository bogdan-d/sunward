import { MathUtils } from 'three'
import type { Body } from '../data/bodies.ts'
import { lookOf } from '../data/looks.ts'
import { conditions } from '../sim/environment.ts'

const { smoothstep, clamp } = MathUtils
const unchanged = { ice: 0, dry: 0, melt: 0, steam: 0, clouds: 1, air: 1, label: '' }
const airless = { ...unchanged, air: 0 }

/** Keep the catalogue maps unchanged outside experiments. Amounts are global
 * water-equivalent columns, so cooling cannot restore a lost ocean. */
export function terrain(b: Body) {
  const t = b.temperature, id = b.template ?? b.id, look = lookOf(b)
  const normal = look?.air ? unchanged : airless
  if (t == null || (!b.world && !b.environment && id !== 'earth' && look?.shader !== 'rock')) return normal
  // Its maps show an invented world as it is. Only what has changed since is added: frost when its star is gone, or melt.
  if (b.world) {
    const { kelvin } = b.world.warm ?? { kelvin: t }
    return { ...normal, ice: kelvin > 200 ? 1 - smoothstep(t, kelvin - 110, kelvin - 40) : 0, melt: smoothstep(t, 1050, 2150) }
  }
  const state = conditions(b)
  const reference = id === 'venus' ? 92 : id === 'mars' ? 0.0061 : 1.012
  const air = state ? Math.min(2, Math.sqrt(state.pressure / reference)) : normal.air
  const melt = smoothstep(t, 1050, 2150)
  const condensed = state ? state.ice + state.liquid : 0
  let dry = 0, steam = 0, clouds = 1, ice = 0
  let label = 'Solid'
  if (id === 'earth' && state) {
    dry = clamp(1 - condensed / 2599900, 0, 1)
    steam = smoothstep(state.vapour, 500, 30000) * (1 - smoothstep(t, 570, 1100))
    clouds = Math.min(1, Math.sqrt(state.vapour / 24)) * (1 - smoothstep(t, 550, 940))
    ice = state.ice > 0 ? Math.min(1, state.ice / 2.5e6)
      : -Math.max(dry, smoothstep(t, 291, 316))
    if (dry > 0.98) label = state.vapour > 1000 ? 'Steam over dry basins' : 'Exposed seabeds'
    else if (ice > 0.93) label = 'Frozen oceans'
    else if (ice > 0.04) label = 'Sea ice'
    else if (steam > 0.02) label = 'Steam and water'
    else label = dry > 0.05 ? 'Receded oceans' : 'Liquid oceans'
  } else if (id === 'mars' && state) {
    const caps = Math.min(1, state.ice / 19999)
    ice = Math.max(smoothstep(state.ice, 20000, 2.6e6), 1 - smoothstep(t, 135, 210)) * caps
      - Math.max(1 - caps, smoothstep(t, 219, 255))
    label = ice > 0.04 ? 'Widespread frost' : ice < -0.5 ? 'Bare poles' : 'Polar caps'
  } else if (state) ice = smoothstep(state.ice, 0, 2.6e6)
  if (melt > 0.9) label = 'Molten'
  else if (melt > 0.01) label = 'Lava and crust'
  return { ice, dry, melt, steam, clouds, air, label }
}
