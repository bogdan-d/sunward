import { MakeTime } from 'astronomy-engine'
import { Quaternion, Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import type { Mass } from './debris.ts'
import { physicalBody, type Frame } from './history.ts'
import { World } from './world.ts'

export type ImpactBody = Mass & { orientation: Quaternion }

function massAt(frame: Frame, id: BodyId): ImpactBody | undefined {
  const i = frame.layout.bodies.findIndex(b => b.id === id)
  if (i < 0) return
  const b = physicalBody(frame, i)
  if (!b.gm) return
  const p = new Vector3().fromArray(frame.state, 6 * (i + 1))
  const v = new Vector3().fromArray(frame.state, 6 * (i + 1) + 3)
  const orientation = new Quaternion()
  const parent = b.parent && frame.layout.bodies.findIndex(m => m.id === b.parent)
  const primary = parent != null && parent >= 0 ? new Vector3().fromArray(frame.state, 6 * (parent + 1)) : undefined
  World.orient({ body: b, position: p, spin: orientation }, MakeTime(frame.ut), frame.layout.spin[i] ?? undefined, primary)
  return { ...b, gm: b.gm, p, v, orientation }
}

/** The two sides of one contact share a date. Keep the inertial centre of
 * mass at rest and measure local distances in radii of the larger world. */
export function impactRecord(frames: Frame[], index: number) {
  const before = frames[index - 1], after = frames[index]
  const event = after?.events.find(e => e.contact)
  if (!event?.contact || !before || !after || before.ut !== after.ut) return
  const a = massAt(before, event.contact[0]), b = massAt(before, event.contact[1])
  if (!a || !b) return
  const parts: ImpactBody[] = []
  for (const { id } of after.layout.bodies) {
    if (id !== a.id && id !== b.id && before.layout.bodies.some(old => old.id === id)) continue
    const m = massAt(after, id)
    if (m) parts.push(m)
  }
  if (!parts.length || parts[0]!.id !== event.focus) return
  const stream = after.layout.streams?.find(s => s.host === event.focus && s.ut === after.ut && s.plume != null)
  const direction = stream?.direction ?? (frames.at(-1)!.ut < frames[0]!.ut ? -1 : 1)
  const share = b.gm / (a.gm + b.gm), unit = Math.max(a.radius, b.radius)
  const centre = a.p.clone().lerp(b.p, share), drift = a.v.clone().lerp(b.v, share)
  // The solver lists the heavier mass first, even when it was thrown at a planet.
  const planned = frames.slice(0, index).findLast(f => f.events.some(e =>
    e.plan && (e.focus === a.id && e.plan.target === b.id || e.focus === b.id && e.plan.target === a.id)))
  const thrown = planned?.events.find(e => e.plan)?.focus
  const projectile = thrown ? thrown === a.id ? a : b : a.kind === 'guest' && b.kind !== 'guest' ? a : b
  const target = projectile === a ? b : a
  let moon: ImpactBody | undefined
  for (const body of before.layout.bodies) {
    if (body.parent !== target.id || body.id === projectile.id || body.kind !== 'moon' && body.template !== 'moon') continue
    const candidate = massAt(before, body.id)
    if (candidate && (!moon || candidate.p.distanceToSquared(target.p) < moon.p.distanceToSquared(target.p))) moon = candidate
  }
  const sun = before.layout.bodies.findIndex(m => m.id === 'sun')
  const light = new Vector3().fromArray(before.state, 6 * (sun + 1)).sub(centre).normalize()
  for (const m of [a, b, ...parts, moon]) {
    if (!m) continue
    m.p.sub(centre).divideScalar(unit)
    m.v.sub(drift).multiplyScalar(direction / unit)
  }
  const motion = b.v.clone().sub(a.v), speed = motion.length() * unit
  const axis = b.p.clone().sub(a.p).normalize()
  if (!axis.lengthSq()) axis.set(1, 0, 0)
  const site = a.p.clone().addScaledVector(axis, a.radius / unit)
  const tangent = motion.clone().projectOnPlane(axis)
  const glance = speed ? Math.min(1, tangent.length() * unit / speed) : 0
  if (glance < 0.001) tangent.set(0, 1, 0).projectOnPlane(axis)
  if (tangent.lengthSq() < 1e-12) tangent.set(0, 0, 1).projectOnPlane(axis)
  tangent.normalize()
  const crossing = unit / Math.max(speed, Math.sqrt((a.gm + b.gm) / (a.radius + b.radius)))
  const severity = stream?.plume ?? 0
  const shattered = parts[0]!.id !== a.id || severity >= 1 && parts.length > 1 && !event.graze
  const outcome = shattered ? 'Shattering' : parts.length === 1 ? 'Merger'
    : event.graze || parts.some(m => m.id === b.id) ? 'Grazing impact' : 'Ejection'
  const ring = after.layout.rings?.some(r => r.host === event.focus && r.ut === after.ut)
  return { ut: after.ut, direction, a, b, target, projectile, moon, parts, axis, site, light, tangent, glance, speed, share, crossing, unit, severity, outcome, ring, text: event.text }
}

export type ImpactRecord = NonNullable<ReturnType<typeof impactRecord>>
