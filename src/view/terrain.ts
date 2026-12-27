import { MathUtils } from 'three'
import type { Body } from '../data/bodies.ts'
import { LOOKS } from '../data/looks.ts'

const { smoothstep } = MathUtils
const unchanged = { ice: 0, dry: 0, melt: 0, label: '' }
const solid = { ...unchanged, label: 'Solid' }

/** Illustrative transitions from the recorded mean temperature. Zero preserves the original map. */
export function terrain(b: Body) {
  const t = b.temperature, id = b.template ?? b.id
  if (t == null || (id !== 'earth' && LOOKS[id]?.shader !== 'rock')) return unchanged
  if (id !== 'earth' && id !== 'mars' && t <= 1050) return solid
  const melt = smoothstep(t, 1050, 2150)
  const dry = id === 'earth' ? smoothstep(t, 325, 410) : 0
  // Positive expands the polar caps, negative reveals the terrain under the mapped ice.
  const ice = id === 'earth' ? 1 - smoothstep(t, 240, 286) - smoothstep(t, 291, 316)
    : id === 'mars' ? 1 - smoothstep(t, 135, 210) - smoothstep(t, 219, 255) : 0
  let label = ''
  if (melt > 0.9) label = 'Molten'
  else if (melt > 0.01) label = 'Lava and crust'
  else if (id === 'earth') {
    if (ice > 0.93) label = 'Frozen oceans'
    else if (ice > 0.04) label = 'Sea ice'
    else if (dry > 0.95) label = 'Exposed seabeds'
    else if (dry > 0.02) label = 'Steam and water'
    else label = 'Liquid oceans'
  } else if (id === 'mars') label = ice > 0.04 ? 'Widespread frost' : ice < -0.5 ? 'Bare poles' : 'Polar caps'
  else label = 'Solid'
  return { ice, dry, melt, label }
}
