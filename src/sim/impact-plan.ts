import { Vector3 } from 'three'
import type { Body, BodyId } from '../data/bodies.ts'
import { binding, type Mass } from './debris.ts'
import { planetOrRock } from './experiment.ts'
import { integrate, tidalLoad } from './gravity.ts'
import { physicalBody, type Frame } from './history.ts'
import { impact } from './impact.ts'
import type { World } from './world.ts'

/** In the target frame, at first contact (or periapsis for a miss).
 * Signed offset is measured perpendicular to the relative velocity. */
export interface ImpactPlan {
  target: BodyId
  speed: number
  offset: number
}

export const escapeSpeed = (a: Body, b: Body) => Math.sqrt(2 * (a.gm! + b.gm!) / (a.radius + b.radius))

export function impactAngle(offset: number, contact: number) {
  return Math.asin(Math.max(-1, Math.min(1, offset / contact))) * 180 / Math.PI
}

function prediction(a: Body, b: Body, p: Vector3, v: Vector3, sign: number) {
  const target: Mass = { ...a, gm: a.gm!, p: new Vector3(), v: new Vector3() }
  const shot: Mass = { ...b, gm: b.gm!, p: p.clone(), v: v.clone().multiplyScalar(sign) }
  const [big, small] = a.gm! >= b.gm! ? [target, shot] : [shot, target]
  if (big.gm > small.gm && small.remnant !== 'fragment') {
    const load = tidalLoad(big.gm, binding(small), p.length(), v.lengthSq())
    if (load >= 2.2 || !small.remnant && load >= 1.05) return 'Possible tidal breakup'
  }
  if (Math.abs(p.y) > a.radius + b.radius) return 'Flyby'
  const result = impact(big, small, [big, small], 0, sign)!
  return result.graze ? 'Grazing impact' : result.parts[0]!.id !== big.id ? 'Shattering'
    : result.parts.length === 1 ? 'Merger' : 'Ejection'
}

/** Integrate away from a prescribed encounter, in the relative two-body
 * frame. Stop before the preceding turning point on a bound approach.
 * The launch then runs under the full, unmodified gravity model. */
export function planImpact(target: Body, object: Body, speed: number, offset: number, sign = 1) {
  const contact = target.radius + object.radius, mu = target.gm! + object.gm!
  if (!planetOrRock(target) || !planetOrRock(object) || target.id === object.id
    || !(speed > 0 && speed <= 1000 && Math.abs(offset) <= 3 * contact)) return
  const gap = Math.max(0, Math.abs(offset) - contact)
  // A tangent kisses the limb without crossing it. Even solver roundoff
  // can choose between a collision and a miss at that exact boundary.
  if (Math.abs(Math.abs(offset) - contact) < 1e-8 * contact || gap && speed ** 2 <= mu / Math.abs(offset)) return
  const p = new Vector3(-Math.sqrt(Math.max(0, contact ** 2 - offset ** 2)), offset, 0)
  const v = new Vector3(speed, 0, 0)
  const outcome = prediction(target, object, p, v, sign)
  const pair = [
    { p: new Vector3(), v: new Vector3(), gm: mu, radius: 0 },
    { p, v, gm: 0, radius: 0 },
  ]
  const path = [p.clone()]
  const step = Math.min(10800, 1.8 * contact / Math.max(speed, Math.sqrt(mu / contact))) / 48
  let velocity = v.clone()
  for (let i = 0; i < 48; i++) {
    integrate(pair, -step, Infinity, 'Fine Newtonian')
    if (p.dot(v) >= 0) break
    path.push(p.clone())
    velocity.copy(v)
  }
  if (path.at(-1)!.length() <= contact * 1.00001 || path.length < 2) return
  return { target: target.id, speed, offset, contact, gap, outcome, path, velocity, seconds: (path.length - 1) * step }
}

export type PlannedImpact = NonNullable<ReturnType<typeof planImpact>>

/** Look for a free launch point before forking a recording. Turning the
 * entire two-body solution preserves its angle and relative speed. */
export function impactLaunch(world: World, plan: PlannedImpact, sign: number, before?: Frame) {
  const origin = before && new Vector3().fromArray(before.state)
  const others = before ? before.layout.bodies.map((_, i) => ({
    body: physicalBody(before, i), position: new Vector3().fromArray(before.state, 6 * (i + 1)).sub(origin!),
  })) : world.states.filter(s => s.exists)
  const index = others.findIndex(s => s.body.id === plan.target)
  const host = others[index]
  if (!host) return
  const motion = before ? new Vector3().fromArray(before.state, 6 * index + 9).sub(new Vector3().fromArray(before.state, 3))
    : world.velocity(plan.target)
  const radius = plan.contact - host.body.radius
  const from = plan.path.at(-1)!
  // Start on the day side but well off the Sun line to avoid an immediate eclipse.
  const forward = host.position.clone().normalize()
  if (!forward.lengthSq()) forward.set(1, 0, 0)
  const side = new Vector3(0, 1, 0).cross(forward)
  if (side.lengthSq() < 1e-8) side.set(1, 0, 0).projectOnPlane(forward)
  side.normalize()
  // Don't aim through a neighbouring moon when an equally good approach
  // is clear. The actual pass still depends on the motion of all bodies.
  const neighbours = others.filter(m => m !== host && m.body.gm
    && m.position.distanceTo(host.position) <= from.length() + radius + m.body.radius)
  let clearStart
  for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
    const theta = Math.PI - .98 - Math.atan2(from.y, from.x) + turn * Math.PI / 4
    const c = Math.cos(theta), s = Math.sin(theta)
    const transform = (p: Vector3) => forward.clone().multiplyScalar(c * p.x - s * p.y).addScaledVector(side, s * p.x + c * p.y)
    const at = transform(from).add(host.position)
    const occupied = (p: Vector3) => neighbours.some(m => m.position.distanceTo(p) <= radius + m.body.radius)
    if (occupied(at)) continue
    const launch = { at, velocity: transform(plan.velocity).multiplyScalar(sign).add(motion) }
    if (!neighbours.length || !plan.path.some(p => occupied(transform(p).add(host.position)))) return launch
    clearStart ??= launch
  }
  return clearStart
}

/** Rebuild the last throw from the recording, even if the projectile and
 * its target have since been destroyed. Repeating forks before insertion. */
export function previousImpact(frames: Frame[]) {
  const index = frames.findLastIndex(f => f.events.some(e => e.plan))
  const frame = frames[index], before = frames[index - 1]
  if (!frame || !before || before.ut !== frame.ut) return
  const event = frame.events.find(e => e.plan)!
  const plan = event.plan!
  const i = before.layout.bodies.findIndex(b => b.id === plan.target)
  const j = frame.layout.bodies.findIndex(b => b.id === event.focus)
  if (i < 0 || j < 0 || before.layout.bodies.some(b => b.id === event.focus)) return
  const target = physicalBody(before, i)
  const object = { ...physicalBody(frame, j), parent: undefined }
  if (!planetOrRock(object) || !planetOrRock(target) || object.kind !== 'guest') return
  return { plan, object, target, before }
}
