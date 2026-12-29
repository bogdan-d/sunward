import { Vector3 } from 'three'
import { body, moonsOf } from '../data/bodies.ts'
import { guest, horizon, SOLAR_GM, type Change } from './experiment.ts'
import { AU, type World } from './world.ts'

// Five-billion-year snapshots from COND03 and BHAC15. Round the mass to the nearest
// Jupiter, then use that mass for gravity. These are isolated objects at a fixed age.
const dwarfs = [
  // Jupiter masses, effective temperature (K), solar radii
  [16, 399, 0.098], [31, 610, 0.090], [52, 931, 0.082], [73, 1524, 0.081],
  [84, 2343, 0.099], [105, 2811, 0.124], [210, 3262, 0.218], [524, 3682, 0.467],
] as const
export const jupiterMasses = [1, ...dwarfs.map(([m]) => m)]

export function awaken(world: World, mass: number, boost: number) {
  const changes: Change[] = []
  if (mass === 1) return { focus: 'jupiter' as const, changes }
  const [, temperature, radius] = dwarfs.find(([m]) => m === mass)!
  const planet = world.get('jupiter'), velocity = world.velocity('jupiter')
  const object = {
    ...guest(world, body('reddwarf'))!, name: 'Jupiter', gm: planet.body.gm! * mass,
    temperature, radius: radius * body('sun').radius, day: planet.body.day,
    material: mass < 84 ? 'Hydrogen and helium' : 'Plasma',
  }
  changes.push({ kind: 'remove', id: 'jupiter' }, { kind: 'add', object, at: planet.position, velocity })
  // Give each moon a fraction of the extra speed needed to preserve its orbit under the new gravity.
  if (boost) for (const moon of moonsOf('jupiter')) {
    if (!world.get(moon.id).exists) continue
    const ratio = (object.gm + (moon.gm ?? 0)) / (planet.body.gm! + (moon.gm ?? 0))
    const delta = world.velocity(moon.id).sub(velocity).multiplyScalar((Math.sqrt(ratio) - 1) * boost / 100)
    changes.push({ kind: 'push', id: moon.id, delta })
  }
  return { focus: object.id, changes }
}

/** A common impulse leaves the Earth–Moon relative velocity unchanged at launch. */
export function wander(world: World, speed: number, elevation: number) {
  const earth = world.get('earth'), velocity = world.velocity('earth')
  const normal = earth.position.clone().cross(velocity).normalize(), tilt = elevation * Math.PI / 180
  const impulse = velocity.clone().setLength(speed * Math.cos(tilt)).addScaledVector(normal, speed * Math.sin(tilt))
  const changes: Change[] = [{ kind: 'move', id: 'earth', at: earth.position, velocity: velocity.add(impulse), withMoons: true }]
  return { focus: 'earth' as const, changes }
}

/** Incoming hyperbola in the Sun–visitor two-body approximation. Other bodies perturb it from the first step. */
export function intruder(world: World, mass: number, perihelion: number, excess = 60) {
  const gm = mass * SOLAR_GM, mu = SOLAR_GM + gm, closest = perihelion * AU, distance = closest + 2.5 * AU
  const object = { ...guest(world, body('blackhole'))!, name: 'Intruder', gm, radius: horizon(gm), temperature: 0 }
  const sideways = closest * Math.sqrt(excess ** 2 + 2 * mu / closest) / distance
  const inward = Math.sqrt(excess ** 2 + 2 * mu / distance - sideways ** 2)
  const at = new Vector3(-distance, 0, 0), velocity = new Vector3(inward, sideways * 0.28, sideways * 0.96)
  const changes: Change[] = [{ kind: 'add', object, at, velocity }]
  return { focus: 'sun' as const, span: distance, changes }
}
