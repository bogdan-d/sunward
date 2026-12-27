import type { Body, BodyId } from '../data/bodies.ts'
import type { Change } from './experiment.ts'
import { massLabel } from './experiment.ts'
import type { Stream } from './debris.ts'
import type { Disk } from './accretion.ts'
import type { DebrisRing } from './rings.ts'

/** All samples between physical changes share one layout. */
export interface Layout {
  bodies: Body[]
  centre: BodyId
  spin: (number | null)[]
  north: number[]
  streams?: Stream[]
  disks?: Disk[]
  rings?: DebrisRing[]
  disk?: { ut: number; direction: number; pole: number[]; radial: number[]; spin: number; pull: number }
}
export interface Event {
  text: string
  focus: BodyId
  kind: 'change' | 'impact' | 'orbit' | 'tide'
}
export interface Frame {
  ut: number
  layout: Layout
  /** Inertial x,y,z and vx,vy,vz for the origin, then each body, in km and km/s. */
  state: number[]
  /** Kelvin per body, aligned with the layout. Older recordings lack this channel. */
  temperatures?: (number | null)[]
  /** Radii including settled dust, in layout ring order. */
  ringRadii?: number[]
  /** One age per evolving star, in layout order. */
  ages?: number[]
  /** Captured wind GM in the same order as stellar ages. */
  winds?: number[]
  events: Event[]
}

export function intervention(action: Exclude<Change, { kind: 'supernova' }>, name: string, centre: BodyId): Event {
  const kind = 'change'
  if (action.kind === 'collapse') return { kind, focus: action.object.id, text: 'Replaced the Sun with a black hole' }
  if (action.kind === 'add') return { kind, focus: action.object.id, text: 'Added ' + action.object.name }
  if (action.kind === 'remove') return { kind, focus: centre, text: 'Removed ' + name }
  if (action.kind === 'evolve') return { kind, focus: action.id, text: action.age != null ? `Advanced ${name} to ${+(100 * action.age).toPrecision(5)}% of its main-sequence lifetime`
    : action.rate ? `Set ${name} to age at ${100 * action.rate}% per second` : `Held ${name}’s stellar age` }
  const verb = action.kind === 'edit' ? 'Changed' : action.kind === 'move' ? 'Moved' : 'Pushed'
  const detail = action.kind === 'push' ? ' by ' + +action.delta.length().toPrecision(4) + ' km/s'
    : action.kind === 'edit' && action.values.temperature != null ? ` · ${+action.values.temperature.toPrecision(6)} K`
    : action.kind === 'edit' ? ' · ' + massLabel(action.values.gm ?? 0) : ''
  return { kind, focus: action.id, text: verb + ' ' + name + detail }
}

export const MAX_FRAMES = 1600

/** Frames with the same date remain ordered. A paused sequence of edits is a useful history too. */
export class Recording {
  readonly frames: Frame[]
  cursor = 0
  eventsVersion = 0
  direction = 0
  private stride = 1
  private count = 0
  private nextSample = 0

  constructor(initial: Frame[]) {
    this.frames = initial
    this.cursor = this.last
    this.direction = Math.sign(this.end - this.start)
  }

  get last() { return this.frames.length - 1 }
  get start() { return this.frames[0]!.ut }
  get end() { return this.frames[this.last]!.ut }
  get live() { return this.cursor === this.last }
  get setup() {
    let i = 0
    while (i < this.last && this.frames[i + 1]!.ut === this.start && this.frames[i + 1]!.events.some((e) => e.kind === 'change')) i++
    return i
  }

  /** Keep a moving tip even between samples, so pausing and saving always get the latest state. */
  append(frame: Frame, boundary = false) {
    if (!this.direction) this.direction = Math.sign(frame.ut - this.start)
    const last = this.frames[this.last]!
    if (frame.ut === last.ut && !boundary && frame.layout === last.layout) return
    const now = performance.now()
    const keep = boundary || frame.events.length || now >= this.nextSample || Math.abs(frame.ut - this.frames[Math.max(0, this.last - 1)]!.ut) > 0.05
    if (keep) this.nextSample = now + 50
    if (!boundary && !last.events.length && this.last > 0 && last.ut !== this.frames[this.last - 1]!.ut && (!keep || ++this.count % this.stride))
      this.frames.pop()
    this.frames.push(frame)
    if (frame.events.length) this.eventsVersion++
    if (this.frames.length > MAX_FRAMES) this.thin()
    this.cursor = this.last
  }

  /** Thin quiet intervals first, retaining setup, event times and both sides of discontinuities. */
  private thin() {
    this.eventsVersion++
    const f = this.frames
    let write = 1, n = 0
    for (let i = 1; i < this.last; i++) {
      const item = f[i]!
      if (!item.events.length && item.ut !== f[i - 1]!.ut && item.ut !== f[i + 1]!.ut && ++n % 2) continue
      f[write++] = item
    }
    f[write++] = f[this.last]!
    f.length = write
    if (write > MAX_FRAMES * 0.9) {
      // Even a long sequence of repeated interventions must have a memory bound.
      f.splice(Math.min(this.setup + 1, 200), 200)
    }
    this.stride = Math.min(256, this.stride * 2)
  }

  branch(frame: Frame) {
    if (this.live) return
    this.frames.length = this.cursor + 1
    this.eventsVersion++
    if (this.end !== frame.ut) this.frames.push(frame)
    this.cursor = this.last
    this.direction = Math.sign(this.end - this.start)
  }

  select(index: number) {
    this.cursor = Math.max(0, Math.min(this.last, index))
    return this.frames[this.cursor]!
  }

  /** Find the last recorded state at a date, including all instantaneous changes. */
  index(ut: number) {
    let lo = 0, hi = this.last
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if ((this.frames[mid]!.ut - ut) * (this.direction || 1) <= 0) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  playback(ut: number): Frame | null {
    if (this.live && (!this.direction || (ut - this.end) * this.direction > 0)) return null
    if (!this.direction || (ut - this.end) * this.direction >= 0) return this.select(this.last)
    if ((ut - this.start) * this.direction <= 0) return this.select(this.setup)
    const a = this.select(this.index(ut)), b = this.frames[this.cursor + 1]!
    if (a.ut === ut) return a
    if (a.layout !== b.layout) return { ...a, ut }
    const t = (ut - a.ut) / (b.ut - a.ut), dt = (b.ut - a.ut) * 86400
    const state = a.state.slice()
    // Cubic Hermite interpolation in the inertial frame. Never blend across an edit or impact.
    for (let i = 0; i < state.length; i += 6) {
      for (let k = i; k < i + 3; k++) {
        const p = a.state[k]!, d = b.state[k]! - p, v = a.state[k + 3]!, w = b.state[k + 3]!
        state[k] = p + d * t * t * (3 - 2 * t) + dt * t * (1 - t) * (v * (1 - t) - w * t)
        // Differencing kilometre positions of distant objects over milliseconds loses precision.
        state[k + 3] = v + t * (w - v) + (Math.abs(dt) < 1 ? 0 : 3 * t * (1 - t) * (2 * d / dt - v - w))
      }
    }
    const temperatures = a.temperatures?.map((v, i) => {
      const end = b.temperatures?.[i]
      return v == null || end == null ? v : v + t * (end - v)
    })
    const ringRadii = a.ringRadii?.map((r, i) => r + t * ((b.ringRadii?.[i] ?? r) - r))
    const ages = a.ages?.map((age, i) => age + t * ((b.ages?.[i] ?? age) - age))
    const winds = a.winds?.map((gm, i) => gm + t * ((b.winds?.[i] ?? gm) - gm))
    return { ut, state, temperatures, ringRadii, ages, winds, layout: a.layout, events: [] }
  }
}
