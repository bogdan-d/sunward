import type { Body, BodyId } from '../data/bodies.ts'
import type { Change } from './experiment.ts'
import { stellarState } from './stellar.ts'
import type { ImpactPlan } from './impact-plan.ts'
import { massLabel } from './experiment.ts'
import type { Stream } from './debris.ts'
import type { Disk } from './accretion.ts'
import type { DebrisRing } from './rings.ts'
import type { Gravity } from './relativity.ts'
import type { Formation } from './formation.ts'
import { bridgeOrbits, type Balance } from './long-orbits.ts'

/** All samples between physical changes share one layout. */
export interface Layout {
  gravity?: Gravity
  formation?: Formation
  /** Launch year and injection settings, retained even by standalone snapshots. */
  bombardment?: number[]
  baseline?: Balance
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
  kind: 'change' | 'impact' | 'orbit' | 'tide' | 'climate'
  outcome?: 'capture' | 'escape'
  /** Incoming bodies in the solver sample immediately before this impact. */
  contact?: [BodyId, BodyId]
  graze?: true
  plan?: ImpactPlan
}
export interface Frame {
  ut: number
  layout: Layout
  /** Inertial x,y,z and vx,vy,vz for the origin, then each body, in km and km/s. */
  state: number[]
  /** Kelvin per body, aligned with the layout. Older recordings lack this channel. */
  temperatures?: (number | null)[]
  /** Immutable atmospheric and water inventories for the rocky worlds in this sample. */
  environments?: Partial<Record<BodyId, NonNullable<Body['environment']>>>
  /** Radii including settled dust, in layout ring order. */
  ringRadii?: number[]
  /** One age per evolving star, in layout order. */
  ages?: number[]
  /** Captured wind GM in the same order as stellar ages. */
  winds?: number[]
  /** Signed GM exchanged through Roche lobes, in stellar age order. */
  exchanges?: number[]
  events: Event[]
}

/** A frame shares a layout until the next event. Read properties that can
 * drift between events from the sample itself. */
export function physicalBody({ layout, temperatures, environments, ages, winds, exchanges, ringRadii }: Frame, i: number): Body {
  const b = layout.bodies[i]!
  if (b.stellar && ages) {
    let n = 0
    for (let j = 0; j < i; j++) if (layout.bodies[j]!.stellar) n++
    return { ...b, ...stellarState({ ...b.stellar, age: ages[n]!, wind: winds?.[n] ?? b.stellar.wind, exchange: exchanges?.[n] ?? b.stellar.exchange }) }
  }
  const radius = ringRadii?.[layout.rings?.findIndex(r => r.host === b.id) ?? -1] ?? b.radius
  const environment = environments?.[b.id] ?? b.environment
  const temperature = temperatures?.[i] ?? b.temperature
  return radius === b.radius && environment === b.environment && temperature === b.temperature ? b : { ...b, radius, temperature, environment }
}

export function intervention(action: Exclude<Change, { kind: 'supernova' }>, name: string, centre: BodyId): Event {
  const kind = 'change'
  if (action.kind === 'gravity') return { kind, focus: centre, text: action.model + ' gravity' }
  if (action.kind === 'collapse') return { kind, focus: action.object.id, text: 'Replaced the Sun with a black hole' }
  if (action.kind === 'add') {
    const plan = action.plan
    const detail = plan ? ' · ' + +plan.speed.toPrecision(4) + ' km/s · offset ' + +plan.offset.toPrecision(5) + ' km' : ''
    return { kind, focus: action.object.id, text: 'Added ' + action.object.name + detail, plan }
  }
  if (action.kind === 'remove') return { kind, focus: centre, text: 'Removed ' + name }
  if (action.kind === 'evolve') return { kind, focus: action.id, text: action.age != null ? `Advanced ${name} to ${+(100 * action.age).toPrecision(5)}% of its main-sequence lifetime`
    : action.rate ? `Set ${name} to age at ${100 * action.rate}% per second` : `Held ${name}’s stellar age` }
  const verb = action.kind === 'edit' ? 'Changed' : action.kind === 'move' ? 'Moved' : 'Pushed'
  const detail = action.kind === 'push' ? ' by ' + +action.delta.length().toPrecision(4) + ' km/s'
    : action.kind === 'edit' && action.values.environment ? ' · atmosphere and water'
    : action.kind === 'edit' && action.values.temperature != null ? ` · ${+action.values.temperature.toPrecision(6)} K`
    : action.kind === 'edit' ? ' · ' + massLabel(action.values.gm ?? 0) : ''
  return { kind, focus: action.id, text: verb + ' ' + name + detail }
}

export const MAX_FRAMES = 1600

export interface Run {
  frames: Frame[]
  cursor: number
  recipe?: { name: string; values: number[] }
}

/** Frames with the same date remain ordered. A paused sequence of edits is a useful history too. */
export class Recording {
  frames: Frame[]
  recipe?: Run['recipe']
  run = 1
  readonly branches = new Map<number, Run>()
  comparison: number | 'sky' | null = null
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
  get lastImpact() { return this.frames.findLastIndex((f, i) => f.events.some(e => e.contact) && this.frames[i - 1]?.ut === f.ut) }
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
    if (!boundary && frame.ut !== last.ut && !last.events.length && this.last > 0 && last.ut !== this.frames[this.last - 1]!.ut && (!keep || ++this.count % this.stride))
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

  /** Completed samples are immutable. Fork only the array so thinning cannot edit another run. */
  branch(frame: Frame) {
    const frames = this.frames.slice(0, this.cursor + 1)
    if (frames.at(-1)!.ut !== frame.ut) frames.push(frame)
    this.addRun({ frames, cursor: frames.length - 1, recipe: this.recipe })
  }

  addRun(run: Run) {
    if (run.frames[0]!.ut !== this.start) throw new Error('Runs must start at the same instant')
    this.changeRun(this.branches.size + 2, run)
  }

  switchTo(id: number) {
    const target = this.branches.get(id)
    if (target) this.changeRun(id, target)
  }

  private changeRun(id: number, target: Run) {
    this.branches.set(this.run, { frames: this.frames, cursor: this.cursor, recipe: this.recipe })
    this.branches.delete(id)
    if (this.comparison === id) this.comparison = this.run
    this.run = id
    this.frames = target.frames
    this.recipe = target.recipe
    this.cursor = target.cursor
    this.direction = Math.sign(this.end - this.start)
    this.eventsVersion++
    this.stride = 1
    this.nextSample = this.count = 0
  }

  get runIds() { return Array.from({ length: this.branches.size + 1 }, (_, i) => i + 1) }

  get comparisonFrames() {
    return typeof this.comparison === 'number' ? this.branches.get(this.comparison)?.frames : undefined
  }

  get comparisonName() {
    return this.comparison === 'sky' ? 'Unchanged sky' : this.comparison ? 'Run ' + this.comparison : 'Off'
  }

  select(index: number) {
    this.cursor = Math.max(0, Math.min(this.last, index))
    return this.frames[this.cursor]!
  }

  playback(ut: number): Frame | null {
    if (this.live && (!this.direction || (ut - this.end) * this.direction > 0)) return null
    if (!this.direction || (ut - this.end) * this.direction >= 0) return this.select(this.last)
    if ((ut - this.start) * this.direction <= 0) return this.select(this.setup)
    this.cursor = indexAt(this.frames, ut)
    return sampleAt(this.frames, ut, this.cursor)!
  }
}

/** Find the last recorded state at a date, including all simultaneous interventions. */
export function indexAt(frames: Frame[], ut: number) {
  let lo = 0, hi = frames.length - 1
  const direction = frames[hi]!.ut < frames[0]!.ut ? -1 : 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if ((frames[mid]!.ut - ut) * direction <= 0) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Read another run without moving its cursor or extrapolating beyond the recorded interval. */
export function sampleAt(frames: Frame[], ut: number, i = indexAt(frames, ut)): Frame | undefined {
  const a = frames[i]!, b = frames[i + 1]
  if (a.ut === ut) return a
  if (!b || ut < Math.min(a.ut, b.ut) || ut > Math.max(a.ut, b.ut)) return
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
  if (Math.abs(dt) > 60) bridgeOrbits(a, b, ut, state)
  const temperatures = a.temperatures?.map((v, i) => {
    const end = b.temperatures?.[i]
    return v == null || end == null ? v : v + t * (end - v)
  })
  const ringRadii = a.ringRadii?.map((r, i) => r + t * ((b.ringRadii?.[i] ?? r) - r))
  const ages = a.ages?.map((age, i) => age + t * ((b.ages?.[i] ?? age) - age))
  const winds = a.winds?.map((gm, i) => gm + t * ((b.winds?.[i] ?? gm) - gm))
  const exchanges = b.exchanges?.map((gm, i) => (1 - t) * (a.exchanges?.[i] ?? 0) + t * gm)
  const environments = a.environments && { ...a.environments }
  if (environments && b.environments) for (const { id } of a.layout.bodies) {
    const start = environments[id], end = b.environments[id]
    if (start && end) environments[id] = {
      gas: start.gas + t * (end.gas - start.gas), water: start.water + t * (end.water - start.water), co2: start.co2,
    }
  }
  return { ut, state, temperatures, environments, ringRadii, ages, winds, exchanges, layout: a.layout, events: [] }
}
