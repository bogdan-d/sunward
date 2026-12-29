import { Vector3 } from 'three'
import { body } from '../data/bodies.ts'
import { guest, type Change } from './experiment.ts'
import { indexAt, sampleAt, type Frame } from './history.ts'
import { BLACKOUT_GIANT, blocked, overlap, projectShadow } from './shadow.ts'
import { SECONDS_PER_DAY, World } from './world.ts'

/** Launch at Jupiter's mean density. Speed and offset are measured across the moving
 * Earth–Sun line at the giant's distance. Gravity takes over immediately. */
export function blackout(world: World, radiusFactor = 1, distanceMillionKm = 5, speedKmS = 50, offsetKm = 0) {
  const earth = world.get('earth'), sun = world.get('sun'), jupiter = body('jupiter')
  const object = { ...guest(world, jupiter)!, name: BLACKOUT_GIANT, radius: jupiter.radius * radiusFactor, gm: jupiter.gm! * radiusFactor ** 3 }
  const axis = sun.position.clone().sub(earth.position)
  const distance = distanceMillionKm * 1e6, k = distance / axis.length()
  axis.normalize()
  const across = new Vector3(axis.z, 0, -axis.x).normalize()
  const north = axis.clone().cross(across)
  const lead = object.radius + k * sun.body.radius + 4 * earth.body.radius
  const at = earth.position.clone().addScaledVector(axis, distance).addScaledVector(across, -lead).addScaledVector(north, offsetKm)
  const velocity = world.velocity('earth').lerp(world.velocity('sun'), k).addScaledVector(across, speedKmS)
  const changes: Change[] = [{ kind: 'add', object, at, velocity }]
  return { focus: 'earth' as const, radii: 4.2, changes }
}

function readCrossing(frame: Frame) {
  const { bodies } = frame.layout
  const earth = bodies.findIndex(b => b.id === 'earth'), sun = bodies.findIndex(b => b.id === 'sun')
  const visitor = bodies.findIndex(b => b.template === 'jupiter' && b.name === BLACKOUT_GIANT)
  if (earth < 0 || sun < 0 || visitor < 0) return
  const sphere = (index: number) => ({ p: new Vector3().fromArray(frame.state, 6 * (index + 1)), radius: bodies[index]!.radius })
  return {
    earth, sun, visitor, giant: bodies[visitor]!.id, kelvin: frame.temperatures?.[earth] ?? bodies[earth]!.temperature,
    shadow: projectShadow(sphere(earth), sphere(sun), sphere(visitor)),
  }
}

// Recordings share immutable samples across branches and drop old samples when thinned.
const samples = new WeakMap<Frame, ReturnType<typeof readCrossing>>()
function crossing(frame: Frame) {
  if (!samples.has(frame)) samples.set(frame, readCrossing(frame))
  return samples.get(frame)
}

/** Intersect the track between samples with the disc of centre positions that cover
 * the whole dayside. Even two samples in full sunlight can straddle totality. */
function darkFraction(a: ReturnType<typeof projectShadow>, b: ReturnType<typeof projectShadow>) {
  if (!a || !b) return 0
  const from = a.blocker - a.star - a.target, to = b.blocker - b.star - b.target
  if (a.distance <= from && b.distance <= to) return 1
  const radius = (from + to) / 2
  if (radius <= 0) return 0
  const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, length2 = x * x + y * y + z * z
  if (!length2) return 0
  const t = -(x * a.x + y * a.y + z * a.z) / length2
  const miss2 = (a.x + t * x) ** 2 + (a.y + t * y) ** 2 + (a.z + t * z) ** 2
  if (miss2 >= radius ** 2) return 0
  const half = Math.sqrt((radius ** 2 - miss2) / length2)
  return Math.max(0, Math.min(1, t + half) - Math.max(0, t - half))
}

const sky = new World()
const velocity = (frame: Frame, index: number) => new Vector3().fromArray(frame.state, 6 * (index + 1) + 3)

/** Read either run without moving its cursor. Fractions refer to the passing giant.
 * ΔT is from launch, Δv in m/s is relative to the unchanged sky at the same UT. */
export function blackoutMetrics(frames: Frame[], ut = frames.at(-1)?.ut, cursor?: number) {
  if (ut == null) return
  // A paused edit has two samples at the same instant. Honour the selected side of the edit.
  const last = cursor != null && frames[cursor]?.ut === ut ? cursor : indexAt(frames, ut)
  const frame = sampleAt(frames, ut, last)
  const now = frame && crossing(frame)
  if (!frame || !now || now.kelvin == null) return
  const first = frames.findIndex(f => crossing(f)?.giant === now.giant)
  const start = frames[first]!, initial = crossing(start)
  if (!initial?.shadow || initial.kelvin == null) return
  const s = initial.shadow
  const v = velocity(start, initial.visitor).sub(velocity(start, initial.earth).lerp(velocity(start, initial.sun), s.k))
  const peakUt = start.ut - (s.x * v.x + s.y * v.y + s.z * v.z) / v.lengthSq() / SECONDS_PER_DAY
  let darkSeconds = 0
  for (let i = first; i <= last; i++) {
    const a = frames[i]!, b = i === last ? frame : frames[i + 1]!
    if (a.ut === b.ut || a.layout !== b.layout) continue
    darkSeconds += Math.abs(b.ut - a.ut) * SECONDS_PER_DAY * darkFraction(crossing(a)?.shadow, crossing(b)?.shadow)
  }
  // Only the ephemeris velocity is needed, independent of the other planets' display state.
  sky.ut = ut
  const deltaV = 1000 * velocity(frame, now.earth).sub(velocity(frame, now.sun)).distanceTo(sky.velocity('earth'))
  const p = now.shadow
  return {
    giant: now.giant, blocked: p ? blocked(p) : 0, total: p ? overlap(p.target, p.blocker - p.star, p.distance) : 0,
    darkSeconds, kelvin: now.kelvin, deltaK: now.kelvin - initial.kelvin, deltaV, peakUt,
  }
}
