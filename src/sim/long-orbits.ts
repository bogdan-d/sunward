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

/** A recorded interval in the frame of the central body or a satellite's host.
 * Short spans use endpoint velocities. On sparse bound orbits a cubic can cut
 * straight through the primary, so propagate from both ends of the interval. */
export class RecordedArc {
  readonly start = new Vector3()
  readonly end = new Vector3()
  private readonly v = new Vector3()
  private readonly w = new Vector3()
  private readonly tmp = new Vector3()
  private first?: Orbit
  private last?: Orbit
  private dt = 0
  sweep = 0

  set(a: Frame, b: Frame, k: number, ref: number, gm: number) {
    const { start, end, v, w, tmp } = this
    const dt = this.dt = (b.ut - a.ut) * 86400
    start.fromArray(a.state, k).sub(tmp.fromArray(a.state, ref))
    end.fromArray(b.state, k).sub(tmp.fromArray(b.state, ref))
    v.fromArray(a.state, k + 3).sub(tmp.fromArray(a.state, ref + 3))
    w.fromArray(b.state, k + 3).sub(tmp.fromArray(b.state, ref + 3))
    this.first = this.last = undefined
    const r = start.length(), s = end.length()
    this.sweep = Math.abs(dt) * Math.max(v.length() / r, w.length() / s)
    if (!r || !s || !gm || this.sweep < 0.2 && dt * dt * gm < 0.04 * Math.min(r, s) ** 3) return
    const first = Orbit.fromState(start, v, gm, 0), last = Orbit.fromState(end, w, gm, dt)
    // An encounter or an escape is not a repeating ellipse.
    if (!first.closed || !last.closed || Math.abs(first.period / last.period - 1) > 0.1) return
    this.first = first
    this.last = last
    this.sweep = Math.max(this.sweep, Math.abs(dt) * 2 * Math.PI / first.period)
  }

  get orbital() { return !!this.first }

  point(t: number, out: Vector3, velocity?: Vector3) {
    const { first, last, tmp, dt } = this
    const weight = t * t * (3 - 2 * t)
    if (first && last) {
      const time = t * dt
      if (velocity) first.velocity(time, velocity).lerp(last.velocity(time, tmp), weight)
      return first.position(time, out).lerp(last.position(time, tmp), weight)
    }
    const h = dt * t * (1 - t)
    return out.lerpVectors(this.start, this.end, weight).addScaledVector(this.v, h * (1 - t)).addScaledVector(this.w, -h * t)
  }
}

/** Correct the coarse Hermite sample in each body's local frame. Satellites
 * inherit the parent's correction even when their own arc needs no correction. */
export function bridgeOrbits(a: Frame, b: Frame, ut: number, state: number[]) {
  const { bodies, centre } = a.layout
  const t = (ut - a.ut) / (b.ut - a.ut)
  const arc = new RecordedArc(), p = new Vector3(), v = new Vector3()
  const raw = state.slice(), done = new Set<number>()
  const correct = (i: number) => {
    const body = bodies[i]!
    if (body.id === centre || done.has(i)) return
    done.add(i)
    const j = bodies.findIndex(host => host.id === (body.parent ?? centre))
    if (j < 0) return
    const host = bodies[j]!
    if (body.parent) correct(j)
    const k = 6 * (i + 1), ref = body.parent ? 6 * (j + 1) : 0
    arc.set(a, b, k, ref, (body.gm ?? 0) + (host.gm ?? 0))
    if (arc.orbital) {
      arc.point(t, p, v)
      for (let d = 0; d < 3; d++) {
        state[k + d] = state[ref + d]! + p.getComponent(d)
        state[k + 3 + d] = state[ref + 3 + d]! + v.getComponent(d)
      }
    } else if (ref) {
      for (let d = 0; d < 6; d++) state[k + d] = raw[k + d]! + (state[ref + d]! - raw[ref + d]!)
    }
  }
  for (let i = 0; i < bodies.length; i++) correct(i)
}
