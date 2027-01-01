import { MakeTime } from 'astronomy-engine'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { body, type BodyId } from '../data/bodies.ts'
import { Orbit } from './kepler.ts'
import { SECONDS_PER_DAY as DAY, truePosition, World } from './world.ts'

const EARTH = body('earth'), SUN = body('sun').gm!
/** A planet's path from one position a day, joined by six of them at a time. That is good to metres. */
function rail(id: BodyId) {
  const days = new Map<number, Vector3>()
  const day = (n: number) => {
    let p = days.get(n)
    if (!p) days.set(n, p = truePosition(id, MakeTime(n), new Vector3()))
    return p
  }
  return (ut: number, out: Vector3) => {
    const n = Math.floor(ut), u = ut - n
    const a = u + 2, b = u + 1, c = u, d = u - 1, e = u - 2, f = u - 3
    return out.copy(day(n - 2)).multiplyScalar(-b * c * d * e * f / 120)
      .addScaledVector(day(n - 1), a * c * d * e * f / 24).addScaledVector(day(n), -a * b * d * e * f / 12)
      .addScaledVector(day(n + 1), a * b * c * e * f / 12).addScaledVector(day(n + 2), -a * b * c * d * f / 24)
      .addScaledVector(day(n + 3), a * b * c * d * e / 120)
  }
}
const earthAt = rail('earth')
const pullers = [[earthAt, EARTH.gm!], [rail('jupiter'), body('jupiter').gm!]] as const

const place = new Vector3(), gap = new Vector3()
/** What the Sun, Earth and Jupiter do to something small, km/s², in axes that stay with the Sun. */
export function pull(ut: number, p: Vector3, out: Vector3) {
  out.copy(p).multiplyScalar(-SUN / p.length() ** 3)
  for (const [at, gm] of pullers) {
    at(ut, place)
    out.addScaledVector(gap.subVectors(place, p), gm / gap.length() ** 3).addScaledVector(place, -gm / place.length() ** 3)
  }
  return out
}

// Dormand and Prince, 1980.
const C = [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1]
const A = [[], [1 / 5], [3 / 40, 9 / 40], [44 / 45, -56 / 15, 32 / 9], [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
  [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656], [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84]]
const E = [71 / 57600, 0, -71 / 16695, 71 / 1920, -17253 / 339200, 22 / 525, -1 / 40]

interface Node { ut: number; p: Vector3; v: Vector3; a: Vector3 }
const sumP = new Vector3(), sumV = new Vector3(), mid = new Vector3()

/** Where something falls from here. `thrust` in km/s² pushes along its motion around the Sun until `off`. */
export class Course {
  readonly nodes: Node[] = []
  /** the day it meets the ground, if it does */
  readonly hit?: number

  constructor(from: { ut: number; p: Vector3; v: Vector3 }, until: number, thrust = 0, off = from.ut) {
    const back = until < from.ut ? -1 : 1
    const pulls = Array.from({ length: 7 }, () => new Vector3()), speeds = Array.from({ length: 7 }, () => new Vector3())
    let { ut } = from, h = 0.1 * back * DAY
    const p = from.p.clone(), v = from.v.clone(), pushed = (t: number) => thrust && t < off - 1e-9
    const fall = (t: number, at: Vector3, speed: Vector3, out: Vector3, on: unknown) => {
      pull(t, at, out)
      if (on) out.addScaledVector(speed, thrust / speed.length())
      return out
    }
    const keep = () => this.nodes.push({ ut, p: p.clone(), v: v.clone(), a: pull(ut, p, new Vector3()) })
    keep()
    for (let tries = 0; (until - ut) * back > 1e-10 && tries < 60_000; tries++) {
      const on = pushed(ut), end = on ? Math.min(until, off) : until
      if ((ut + h / DAY - end) * back > 0) h = (end - ut) * DAY
      // Steps of a few days at most keep the curve between them exact to millimetres.
      if (Math.abs(h) > 3 * DAY) h = 3 * DAY * back
      for (let i = 0; i < 7; i++) {
        sumP.copy(p); sumV.copy(v)
        A[i]!.forEach((w, j) => { sumP.addScaledVector(speeds[j]!, w * h); sumV.addScaledVector(pulls[j]!, w * h) })
        speeds[i]!.copy(sumV)
        fall(ut + (C[i] ?? 1) * h / DAY, sumP, sumV, pulls[i]!, on)
      }
      let off1 = 0, off2 = 0
      mid.setScalar(0)
      E.forEach((w, i) => mid.addScaledVector(speeds[i]!, w * h))
      off1 = mid.length() / 1e-3
      mid.setScalar(0)
      E.forEach((w, i) => mid.addScaledVector(pulls[i]!, w * h))
      off2 = mid.length() / 1e-10
      const error = Math.max(off1, off2)
      if (error <= 1) {
        ut += h / DAY
        // The seventh stage is the step itself.
        p.copy(sumP)
        v.copy(sumV)
        keep()
        if (back > 0 && mid.subVectors(p, earthAt(ut, place)).length() < EARTH.radius) {
          let a = this.nodes.at(-2)!.ut, b = ut
          for (let i = 0; i < 50; i++) {
            const t = (a + b) / 2
            if (this.fromEarth(t, mid).length() > EARTH.radius) a = t
            else b = t
          }
          this.hit = b
          break
        }
      }
      h *= MathUtils.clamp(0.9 * (error || 1e-9) ** -0.2, 0.2, 4)
    }
    if (back < 0) this.nodes.reverse()
  }

  get start() { return this.nodes[0]! }
  get end() { return this.nodes.at(-1)!.ut }

  /** Between two steps the path is the one curve that fits place, speed and pull at both ends. Beyond the last one it stays there. */
  at(ut: number, p: Vector3, v?: Vector3) {
    const { nodes } = this
    let lo = 0, hi = nodes.length - 1
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (nodes[m]!.ut <= ut) lo = m
      else hi = m
    }
    const a = nodes[lo]!, b = nodes[hi]!, h = (b.ut - a.ut) * DAY, t = MathUtils.clamp(h ? (ut - a.ut) * DAY / h : 0, 0, 1)
    const t2 = t * t, t3 = t2 * t, t4 = t3 * t, t5 = t4 * t
    const end = 10 * t3 - 15 * t4 + 6 * t5
    p.copy(a.p).multiplyScalar(1 - end).addScaledVector(b.p, end)
      .addScaledVector(a.v, h * (t - 6 * t3 + 8 * t4 - 3 * t5)).addScaledVector(b.v, h * (-4 * t3 + 7 * t4 - 3 * t5))
      .addScaledVector(a.a, h * h * (t2 - 3 * t3 + 3 * t4 - t5) / 2).addScaledVector(b.a, h * h * (t3 - 2 * t4 + t5) / 2)
    if (v) {
      const rate = (30 * t2 - 60 * t3 + 30 * t4) / (h || 1)
      v.copy(b.p).sub(a.p).multiplyScalar(rate)
        .addScaledVector(a.v, 1 - 18 * t2 + 32 * t3 - 15 * t4).addScaledVector(b.v, -12 * t2 + 28 * t3 - 15 * t4)
        .addScaledVector(a.a, h * (2 * t - 9 * t2 + 12 * t3 - 5 * t4) / 2).addScaledVector(b.a, h * (3 * t2 - 8 * t3 + 5 * t4) / 2)
    }
    return p
  }

  fromEarth(ut: number, p: Vector3, v?: Vector3) {
    this.at(ut, p, v).sub(earthAt(ut, place))
    if (v) v.sub(earthSpeed(ut, place))
    return p
  }

  /** The closest it comes to the middle of Earth within some days of a date. */
  closest(around: number, days: number) {
    if (this.hit) return { ut: this.hit, range: EARTH.radius }
    const range = (t: number) => this.fromEarth(t, mid).length()
    let best = around, least = Infinity
    for (const { ut } of this.nodes) if (Math.abs(ut - around) < days && range(ut) < least) { least = range(ut); best = ut }
    let a = Math.max(this.start.ut, best - 3), b = Math.min(this.end, best + 3)
    while (b - a > 1e-7) {
      const third = (b - a) / 3
      if (range(a + third) < range(b - third)) b -= third
      else a += third
    }
    return { ut: a, range: range(a) }
  }
}

/** Earth's speed around the Sun, from the same path that the course is measured against. */
export function earthSpeed(ut: number, out: Vector3) {
  const h = 1e-3
  earthAt(ut + h, out)
  return out.sub(earthAt(ut - h, behind)).multiplyScalar(1 / (2 * h * DAY))
}
const behind = new Vector3()

/** Turns a place on Earth's ground into the scene's axes, as it is at some time. */
export function groundAt(ut: number, out = new Quaternion()) {
  World.orient({ body: EARTH, position: mid.setScalar(0), spin: out }, MakeTime(ut))
  return out
}

/** How something falls past Earth, from where it is now to the ground or back out. */
export function passing(ut: number, p: Vector3, v: Vector3) {
  const orbit = Orbit.fromState(p, sumV.copy(v).multiplyScalar(DAY), EARTH.gm! * DAY ** 2, ut), spin = mid.crossVectors(p, v).length()
  const energy = v.lengthSq() / 2 - EARTH.gm! / p.length(), e = Math.sqrt(1 + 2 * energy * (spin / EARTH.gm!) ** 2)
  return { orbit, near: spin * spin / EARTH.gm! / (1 + e), far: Math.sqrt(2 * Math.max(0, energy)) }
}
