import { ADDITIONS, type BodyId } from '../data/bodies.ts'
import type { Mass } from './debris.ts'
import { DENSITY, direction, EARTH_GM, SOLAR_GM } from './experiment.ts'
import { AU } from './world.ts'

/** A young rocky system. Temperatures and orbital phases start at the chosen epoch. */
export interface Formation {
  ut: number
  count: number
  stirring: number
}

const slots = ADDITIONS.filter(b => b.id.startsWith('guest'))
const names = ['Ember', 'Flint', 'Ochre', 'Shale', 'Jasper', 'Garnet', 'Beryl', 'Slate', 'Opal', 'Mica', 'Quartz', 'Onyx']
const surfaces = ['mercury', 'moon', 'ceres', 'strayplanet'] as const
const spacing = [1.32, 2.6, 5, 10, 20, 42]
export const seedIds: readonly BodyId[] = slots.map(b => b.id)
export const firstSeed = seedIds[0]!
export const stirringLevels = [0, 15, 45, 80, 110, 160] as const
export const diskEdge = (count: number) => 0.4 + count * 0.09

/** Each pair starts in a different patch of the disk. Its centre of mass is on a
 * circular orbit. Gravity, angular momentum and impact geometry decide the outcome. */
export function embryos({ count, stirring }: Formation) {
  const seeds: Mass[] = []
  for (let i = 0; i < count / 2; i++) {
    const gm = (0.11 + 0.023 * i) * EARTH_GM
    const share = 0.32 + (i % 3) * 0.06
    const size = (fraction: number) => Math.cbrt(gm * fraction * DENSITY / 3.6)
    const gap = (size(share) + size(1 - share)) * spacing[i]!
    const distance = (0.36 + 0.1 * i + 0.015 * i ** 2) * AU
    const angle = 137.5 * i
    const radial = direction(angle), tangent = direction(angle + 90, 0.6 * Math.sin(i))
    const offset = direction(angle + 52 + i * 19)
    const motion = direction(angle + 142 + i * 19, 5 * Math.cos(i)).multiplyScalar(stirring / 100)
      .addScaledVector(offset, -0.24).multiplyScalar(Math.sqrt(2 * gm / gap))
    for (const second of [false, true]) {
      const k = seeds.length, weight = second ? share : 1 - share, delta = second ? 1 - share : -share
      seeds.push({
        ...slots[k]!, name: names[k]!, template: surfaces[k % surfaces.length], material: 'Rock and iron',
        gm: gm * weight, radius: size(weight), day: 0.45 + 0.038 * k, tilt: (k * 17) % 46,
        p: radial.clone().multiplyScalar(distance).addScaledVector(offset, gap * delta),
        v: tangent.clone().multiplyScalar(Math.sqrt((SOLAR_GM + gm) / distance)).addScaledVector(motion, delta),
      })
    }
  }
  return seeds
}
