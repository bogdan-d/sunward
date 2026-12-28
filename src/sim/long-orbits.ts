import { Vector3 } from 'three'
import { moonsOf } from '../data/bodies.ts'
import type { Mass } from './debris.ts'
import type { Frame } from './history.ts'
import { Orbit } from './kepler.ts'
import type { World } from './world.ts'

/** Treat each planet and its moons as a point at their common barycentre.
 * Resolving short satellite periods would dominate the cost of a century run. */
export function planetSystems(world: World, count: number) {
  const systems: Mass[] = []
  for (const { body: b, position, exists } of world.states) {
    if (!exists || b.id !== 'sun' && b.kind !== 'planet') continue
    const p = position.clone(), v = world.velocity(b.id)
    let gm = b.gm!
    for (const moon of moonsOf(b.id)) {
      const satellite = world.get(moon.id)
      if (!moon.gm || !satellite.exists) continue
      gm += moon.gm
      p.lerp(satellite.position, moon.gm / gm)
      v.lerp(world.velocity(moon.id), moon.gm / gm)
    }
    systems.push({ ...b, gm, p, v })
    if (systems.length === count + 1) break
  }
  return systems
}

/** G times the Newtonian energy and orbital angular momentum, in the
 * barycentric frame. Pair differences exclude bulk translation and drift. */
export function balance(masses: readonly Mass[], ut: number) {
  const total = masses.reduce((sum, b) => sum + b.gm, 0)
  const p = new Vector3(), v = new Vector3(), angular = new Vector3()
  let energy = 0
  for (let i = 0; i < masses.length; i++) {
    const a = masses[i]!
    for (let j = 0; j < i; j++) {
      const b = masses[j]!, product = a.gm * b.gm
      if (!product) continue
      p.subVectors(a.p, b.p)
      v.subVectors(a.v, b.v)
      energy += product * (0.5 * v.lengthSq() / total - 1 / p.length())
      angular.addScaledVector(p.cross(v), product / total)
    }
  }
  return { ut, energy, angular: angular.toArray() }
}

export type Balance = ReturnType<typeof balance>

export function changeSince(start: Balance, current: Balance) {
  const initial = new Vector3().fromArray(start.angular)
  return {
    years: (current.ut - start.ut) / 365.25,
    energy: Math.abs((current.energy - start.energy) / start.energy),
    angular: initial.distanceTo(new Vector3().fromArray(current.angular)) / initial.length(),
  }
}

/** After thinning a long recording an inner planet can make several turns
 * between samples. Blend the two osculating orbits at the requested time. */
export function bridgeOrbits(a: Frame, b: Frame, ut: number, state: number[]) {
  const sun = a.layout.bodies.find(body => body.id === 'sun')
  if (!sun?.gm || a.layout.centre !== 'sun') return
  const t = (ut - a.ut) / (b.ut - a.ut)
  const weight = t * t * (3 - 2 * t)
  for (const [i, body] of a.layout.bodies.entries()) {
    if (body.kind !== 'planet' || body.parent) continue
    const k = 6 * (i + 1), gm = sun.gm + (body.gm ?? 0)
    const orbit = (f: Frame) => {
      const { state: s } = f
      const p = new Vector3().fromArray(s, k).sub(new Vector3().fromArray(s))
      const v = new Vector3().fromArray(s, k + 3).sub(new Vector3().fromArray(s, 3))
      return p.lengthSq() && v.lengthSq() ? Orbit.fromState(p, v, gm, (f.ut - ut) * 86400) : null
    }
    const first = orbit(a), last = orbit(b)
    if (!first?.closed || !last?.closed) continue
    first.position(0).lerp(last.position(0), weight).add(new Vector3().fromArray(state)).toArray(state, k)
    first.velocity(0).lerp(last.velocity(0), weight).add(new Vector3().fromArray(state, 3)).toArray(state, k + 3)
  }
}
