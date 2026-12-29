import { Quaternion, Vector3 } from 'three'
import { BODIES, type BodyId } from '../data/bodies.ts'
import type { Change } from './experiment.ts'
import type { World } from './world.ts'

const planets = BODIES.filter(b => b.kind === 'planet')
const turn = 2 * Math.PI

export interface Sector {
  start: number
  width: number
  first: BodyId
  last: BodyId
}

/** Remove the largest empty arc in heliocentric ecliptic longitude, including the gap across ±π. */
export function sector(world: World): Sector | null {
  if (!world.get('sun').exists) return null
  const sun = world.get('sun').position
  const angles = planets.map(({ id }) => {
    const { position: p } = world.get(id)
    return { id, angle: Math.atan2(sun.z - p.z, p.x - sun.x) }
  })
  if (!angles.every(a => world.get(a.id).exists)) return null
  angles.sort((a, b) => a.angle - b.angle)
  let first = angles[0]!, last = angles.at(-1)!, width = last.angle - first.angle
  for (let i = 1; i < angles.length; i++) {
    const gap = angles[i]!.angle - angles[i - 1]!.angle
    if (turn - gap < width) {
      first = angles[i]!
      last = angles[i - 1]!
      width = turn - gap
    }
  }
  return { start: first.angle, width, first: first.id, last: last.id }
}

/** Rotate each heliocentric state in 3D. Moving the planet and its satellites as one preserves local orbits. */
export function align(world: World): Change[] {
  const { start, width } = sector(world)!
  const angle = start + width / 2
  const axis = new Vector3(Math.cos(angle), 0, -Math.sin(angle))
  return planets.map(({ id }) => {
    const p = world.get(id).position
    const rotation = new Quaternion().setFromUnitVectors(p.clone().normalize(), axis)
    return { kind: 'move', id, at: axis.clone().multiplyScalar(p.length()), velocity: world.velocity(id).applyQuaternion(rotation), withMoons: true }
  })
}
