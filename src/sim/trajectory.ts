import { Vector3 } from 'three'
import type { Body } from '../data/bodies.ts'
import type { Mass } from './debris.ts'
import { isHole, planetOrRock } from './experiment.ts'
import { contactTime, integrate } from './gravity.ts'
import { hierarchical, orbitFactor, type Gravity } from './relativity.ts'
import { AU } from './world.ts'

export interface Intercept {
  velocity: Vector3
  seconds: number
  path: Vector3[]
  targetPath: Vector3[]
  target: Body
}

const copyMass = (m: Mass): Mass => ({ ...m, p: m.p.clone(), v: m.v.clone() })

/** Keep nearby moons and the selected target. A distant satellite system
 * moves as one mass, including the host's motion about its barycentre. */
function perturbers(all: Mass[], centre: Mass, shot: Mass, target?: Mass) {
  const sources: Mass[] = []
  const strong = target ? 1e7 : Math.max(1e4, shot.gm * 0.001)
  // An incoming hole tidally destroys small worlds. Following one inside
  // that limit as a point mass can exhaust the whole preview on its orbit.
  const obstacles = !target && !isHole(shot)
  for (const m of all) {
    if (m.id === shot.id || m.parent) continue
    const obstacle = obstacles && (m.kind === 'planet' || m.kind === 'guest' || m.p.distanceTo(shot.p) < 100 * (m.radius + shot.radius))
    if (m === centre || m === target || m.id === target?.parent || m.gm >= strong || obstacle) sources.push(copyMass(m))
  }
  for (const moon of all) {
    if (!moon.parent || moon.id === shot.id) continue
    const host = sources.find(m => m.id === moon.parent)
    if (!host) continue
    const aimingHere = host.id === target?.id || host.id === target?.parent
    if (moon === target || (aimingHere && moon.gm > 0.001 * host.gm)
        || moon.p.distanceTo(shot.p) < 3 * moon.p.distanceTo(host.p)) {
      sources.push(copyMass(moon))
    } else if (moon.gm) {
      host.gm += moon.gm
      host.p.lerp(moon.p, moon.gm / host.gm)
      host.v.lerp(moon.v, moon.gm / host.gm)
    }
  }
  return sources
}

/** Shoot in the moving target's frame. Correct the transverse miss on each
 * trial flight. Only the initial velocity changes, never the live forces,
 * positions, radii, clock, or the trajectory after release. */
export function intercept(all: Mass[], centre: Mass, shot: Mass, target: Mass, direction: number, gravity: Gravity): Intercept | undefined {
  if (!planetOrRock(shot) || !planetOrRock(target) || target === centre || target.id === shot.id) return
  const sources = perturbers(all, centre, shot, target)
  const ref = sources.findIndex(m => m.id === centre.id), goal = sources.findIndex(m => m.id === target.id)
  if (goal < 0 || ref < 0) return
  const start = sources[goal]!
  const distance = start.p.distanceTo(shot.p), contact = target.radius + shot.radius
  if (distance <= contact) return
  // Short throws can land gently. For longer ones, allow for the primary's
  // pull and avoid spending a full revolution trying to catch the target.
  const r = Math.min(centre.p.distanceTo(shot.p), centre.p.distanceTo(start.p))
  const closing = Math.max(Math.min(65, 3 + 38 * distance / AU),
    Math.min(200, 1.6 * Math.sqrt(centre.gm / r) * Math.min(3, distance / r)))
  const deadline = performance.now() + 40
  const shoot = (pace: number): Intercept | undefined => {
    const flight = distance / pace
    const velocity = start.p.clone().sub(shot.p).setLength(pace * direction).add(start.v)
    const relative = new Vector3(), error = new Vector3(), offset = new Vector3()
    let best: Intercept | undefined
    for (let attempt = 0; attempt < 8 && performance.now() < deadline; attempt++) {
      const bodies = sources.map(copyMass)
      const projectile = copyMass(shot), aim = bodies[goal]!, origin = bodies[ref]!
      projectile.v.copy(velocity)
      const index = bodies.push(projectile) - 1
      const particles = bodies.map(m => ({ p: m.p, v: m.v, gm: m.gm, radius: m.radius, hole: isHole(m) }))
      const path = [shot.p.clone().sub(centre.p)], targetPath = [aim.p.clone().sub(origin.p)]
      let time = 0, nearest = 0
      for (let step = 0; step < 80; step++) {
        // Measure the miss on the incoming leg, before gravitational deflection.
        // Tighten the samples as a companion can turn the target at short range.
        error.subVectors(aim.p, projectile.p)
        relative.subVectors(projectile.v, aim.v)
        const remaining = error.dot(relative) / relative.lengthSq()
        if (!(remaining * direction > 0)) return best
        nearest = time + remaining
        error.addScaledVector(relative, -remaining)
        const dt = direction * Math.min(flight / 40, Math.max(contact * 2 / relative.length(), Math.abs(remaining) * .75))
        const result = integrate(particles, dt, deadline - performance.now(), gravity)
        time += result.seconds
        path.push(projectile.p.clone().sub(origin.p))
        targetPath.push(aim.p.clone().sub(origin.p))
        if (result.hit) {
          if (!result.hit.includes(index) || !result.hit.includes(goal)) return best
          best = { velocity: velocity.clone().sub(centre.v), path, targetPath, seconds: Math.abs(time), target }
          if (error.length() < 0.2 * contact) return best
          break
        }
        if (result.seconds !== dt || performance.now() > deadline) return best
        if (relative.subVectors(aim.p, projectile.p).dot(offset.subVectors(projectile.v, aim.v)) * direction <= 0) break
      }
      if (!(Math.abs(nearest) > flight * 0.1)) break
      velocity.addScaledVector(error, 1 / nearest)
    }
    return best
  }
  // An intervening moon or binary companion can block one arrival time.
  return shoot(closing) ?? shoot(Math.max(32, closing * 1.3))
}

export interface Approach { body: Body; clearance: number; seconds: number }

/** Cheap freehand preview. Test the whole drift against moving surfaces,
 * including the part between rendered dots. */
export function preview(masses: Mass[], reference: Mass, shot: Mass, direction: number, gravity: Gravity, days?: number) {
  const sources = perturbers(masses, reference, shot)
  const anchored = sources.find(m => m.id === reference.id)
  const centre = anchored ?? copyMass(reference)
  const all = [...sources, shot], path = [shot.p.clone().sub(centre.p)]
  const horizon = 86400 * (days ?? Math.min(9000, Math.max(80, 440 * (path[0]!.length() / AU) ** 1.5)))
  const forces = all.map(() => new Vector3())
  const relativistic = gravity === 'Relativistic'
  let step = accelerate(all, forces, relativistic)
  const r = new Vector3(), v = new Vector3()
  let closest: Approach | undefined
  for (let t = 0, i = 0; t < horizon && i < 1400; i++) {
    let h = Math.min(step, horizon - t)
    for (let k = 0; k < all.length; k++) all[k]!.v.addScaledVector(forces[k]!, direction * h / 2)
    for (const m of sources) {
      r.subVectors(m.p, shot.p)
      v.subVectors(shot.v, m.v).multiplyScalar(direction)
      const radius = m.radius + shot.radius
      const closing = r.dot(v), speed2 = v.lengthSq()
      const contact = contactTime(r.lengthSq() - radius ** 2, closing, speed2)
      if (contact <= h) {
        h = contact
        closest = { body: m, clearance: 0, seconds: t + h }
      } else if (closing > 0 && closing <= speed2 * h) {
        const clearance = r.addScaledVector(v, -closing / speed2).length() - radius
        if (!closest || clearance < closest.clearance) closest = { body: m, clearance: Math.max(0, clearance), seconds: t + closing / speed2 }
      }
    }
    if (!anchored) centre.p.addScaledVector(centre.v, direction * h)
    for (const m of all) m.p.addScaledVector(m.v, direction * h)
    path.push(shot.p.clone().sub(centre.p))
    if (closest?.clearance === 0) break
    step = accelerate(all, forces, relativistic)
    for (let k = 0; k < all.length; k++) all[k]!.v.addScaledVector(forces[k]!, direction * h / 2)
    t += h
  }
  return { path, closest }
}

const D = new Vector3()

function accelerate(all: Mass[], forces: Vector3[], relativistic: boolean) {
  let quickest = Infinity
  for (const f of forces) f.setScalar(0)
  for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) {
    const a = all[i]!, b = all[j]!
    D.subVectors(b.p, a.p)
    const r2 = Math.max(D.lengthSq(), 1), r3 = r2 * Math.sqrt(r2)
    const scale = relativistic && hierarchical(a.gm, b.gm) ? orbitFactor(D.x, D.y, D.z, r2, a.v, b.v) : 1
    forces[i]!.addScaledVector(D, b.gm * scale / r3)
    forces[j]!.addScaledVector(D, -a.gm * scale / r3)
    quickest = Math.min(quickest, r3 / (a.gm + b.gm), 64 * r2 / a.v.distanceToSquared(b.v))
  }
  return Math.max(0.01, 0.02 * Math.sqrt(quickest))
}
