import { BufferAttribute, BufferGeometry, DynamicDrawUsage, LineSegments, Vector3 } from 'three'
import { body, type Body, type BodyId } from '../data/bodies.ts'
import { relativeVelocity } from '../sim/experiment.ts'
import { acceleration } from '../sim/observe.ts'
import { RecordedArc } from '../sim/long-orbits.ts'
import { particle } from '../sim/debris.ts'
import type { Forecast, Projection } from '../sim/forecast.worker.ts'
import { indexAt, sampleAt, type Frame, type Layout, type Recording } from '../sim/history.ts'
import { liveReading, recordedReading, sameObject, type Reading } from '../sim/compare.ts'
import { World } from '../sim/world.ts'
import { additive, paint } from './paint.ts'
import type { Drawn, Stage } from './stage.ts'

export const OVERLAYS = {
  trails: 'Trails', original: 'Original orbits', forecast: 'Prediction', velocity: 'Velocity', gravity: 'Acceleration',
}
const SUN = body('sun')
const hues = {
  trails: [1, 0.48, 0.16], original: [0.20, 0.27, 0.4], forecast: [0.23, 0.83, 1],
  velocity: [0.28, 1, 0.54], gravity: [1, 0.23, 0.31], comparison: [0.66, 0.37, 1],
} as const
const capacity = 32000

/** All experiment overlays share a single draw call per eye. */
export class Observations {
  readonly show = { trails: true, original: false, forecast: false, velocity: false, gravity: false }
  focus: BodyId | null = null
  forecastSeconds = 0
  private readonly points = new BufferAttribute(new Float32Array(3 * capacity), 3).setUsage(DynamicDrawUsage)
  private readonly colors = new BufferAttribute(new Float32Array(3 * capacity), 3).setUsage(DynamicDrawUsage)
  private count = 0
  private readonly centre = new Vector3()
  readonly lines = new LineSegments(new BufferGeometry(), paint({
    uniforms: { uOffset: { value: this.centre } },
    vertexShader: `attribute vec3 aTint; varying vec3 vTint; uniform vec3 uOffset;
      void main(){ vTint = aTint; gl_Position = projectionMatrix * viewMatrix * vec4(position + uOffset, 1.0); }`,
    fragmentShader: 'varying vec3 vTint; void main(){ gl_FragColor = vec4(vTint, 1.0); }',
    ...additive,
  }))
  private history?: Recording
  private run?: number
  private baseline?: World
  private sky?: World
  get unchangedSky() { return this.comparison?.source === 'sky' ? this.sky : undefined }
  comparison?: { id: BodyId; ut: number; run: number; source: Recording['comparison']; active?: Reading; other?: Reading; message?: string }
  private readonly indices = new WeakMap<Layout, Map<BodyId, number>>()
  private worker?: Worker
  private paths: number[][] = []
  private request = ''
  private next = 0
  private lastUT = NaN
  private readonly origin = new Vector3()
  private key = ''

  constructor() {
    this.lines.geometry.setAttribute('position', this.points)
    this.lines.geometry.setAttribute('aTint', this.colors)
    this.lines.visible = this.lines.frustumCulled = false
    this.lines.renderOrder = 2
  }

  private line(a: Vector3, b: Vector3, type: keyof typeof hues, brightness = 1) {
    if (this.count + 2 > capacity) return
    const [r, g, blue] = hues[type]
    for (const p of [a, b]) {
      this.points.setXYZ(this.count, p.x - this.origin.x, p.y - this.origin.y, p.z - this.origin.z)
      this.colors.setXYZ(this.count++, r * brightness, g * brightness, blue * brightness)
    }
  }

  private arrow(at: Vector3, dir: Vector3, length: number, type: 'velocity' | 'gravity') {
    if (!dir.lengthSq()) return
    const tip = dir.setLength(length).add(at)
    this.line(at, tip, type)
    const base = tip.clone().lerp(at, 0.19)
    for (const v of [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)]) {
      const wing = v.cross(tip.clone().sub(at)).multiplyScalar(0.078)
      this.line(tip, base.clone().add(wing), type)
      this.line(tip, base.clone().sub(wing), type)
    }
  }

  private offset(layout: Layout, id: BodyId) {
    let offsets = this.indices.get(layout)
    if (!offsets) {
      offsets = new Map(layout.bodies.map((b, i) => [b.id, 6 * (i + 1)]))
      this.indices.set(layout, offsets)
    }
    return offsets.get(id)
  }

  /** Draw at most one revolution, independently of refresh rate and recording
   * thinning. Subdivide in physical space before applying the model scale. */
  private trail(stage: Stage, frames: Frame[], cursor: number, head: Frame, subject: Body, at: Vector3, anchor: Vector3 | undefined, tint: 'trails' | 'comparison') {
    const { id, parent } = subject
    const previous = at.clone(), p = new Vector3(), direction = new Vector3(), arc = new RecordedArc()
    let a = head, angle = 0, count = 0
    const turn = 2 * Math.PI
    for (let i = cursor; i >= Math.max(0, cursor - 240); i--) {
      const b = frames[i]!
      if (a === b) continue
      const { layout } = b
      const k = this.offset(layout, id), c = parent ? this.offset(layout, parent) : 0
      if (!k || c == null || layout.centre !== head.layout.centre) break
      const source = layout.bodies[k / 6 - 1]!
      if (!sameObject(source, subject) || source.parent !== parent) break
      if (a.layout !== layout) {
        // Only walk through an edit to a different object, never draw a jump.
        const j = this.offset(a.layout, id)
        if (!j || a.ut !== b.ut || source.gm !== a.layout.bodies[j / 6 - 1]!.gm) break
        for (let n = 0; n < 6; n++) if (b.state[k + n] !== a.state[j + n]) return
        a = b
        continue
      }
      if (a.ut === b.ut) continue
      const host = c ? layout.bodies[c / 6 - 1] : layout.bodies.find(m => m.id === layout.centre)
      arc.set(a, b, k, c, (host?.gm ?? 0) + (source.gm ?? 0))
      if (!Number.isFinite(arc.sweep)) return
      const steps = Math.max(1, Math.ceil(arc.sweep * 32))
      direction.copy(arc.start)
      for (let j = 1; j <= steps; j++) {
        if (count++ >= 420) return
        if (j === steps) p.copy(arc.end)
        else arc.point(j / steps, p)
        const delta = direction.angleTo(p)
        if (delta > 0.1 || angle + delta > turn) return
        angle += delta
        direction.copy(p)
        stage.scale.apply(parent && host ? host : SUN, p)
        if (anchor) p.add(anchor)
        const age = Math.max(angle / turn, (cursor - i) / Math.max(1, Math.min(cursor, 240)))
        this.line(previous, p, tint, 1.35 - 1.25 * age)
        previous.copy(p)
      }
      a = b
    }
  }

  private original(stage: Stage, id: BodyId, w: World, tint: 'original' | 'comparison') {
    if (!w.get(id).exists) return
    const orbit = w.orbit(id)
    if (!orbit?.closed) return
    const ref = w.get(id).body.parent
    const host = ref ? body(ref) : SUN
    const offset = ref ? stage.scale.apply(SUN, w.get(ref).position.clone()) : new Vector3()
    const p = new Vector3(), last = new Vector3()
    for (let i = 0; i <= 192; i++) {
      stage.scale.apply(host, orbit.pointAt(i * Math.PI / 96, p)).add(offset)
      if (i % 2) this.line(last, p, tint)
      last.copy(p)
    }
  }

  /** Draw the comparison at the same instant, leaving the inactive recording's cursor untouched. */
  private compare(stage: Stage, world: World, history: Recording) {
    const id = this.focus ?? 'earth', ut = world.ut
    const active = liveReading(world, id), frames = history.comparisonFrames
    let other: Reading | undefined, message: string | undefined
    const index = frames ? indexAt(frames, ut) : 0
    const sample = frames && sampleAt(frames, ut, index)
    if (frames) {
      if (sample) other = recordedReading(sample, id)
      else message = 'Outside the other run’s recorded time.'
    } else {
      this.sky ??= new World()
      if (this.sky.ut !== ut || !this.comparison) this.sky.update(ut, true)
      other = liveReading(this.sky, id)
    }
    if (active && other && !sameObject(active.body, other.body)) {
      other = undefined
      message = 'A different object occupies this slot.'
    }
    if (!active) message = 'Absent in this run.'
    else if (!other && !message) message = 'Absent in the comparison.'
    this.comparison = { id, ut, run: history.run, source: history.comparison, active, other, message }
    if (!other) return
    const at = stage.scale.apply(SUN, other.position.clone())
    const parent = other.body.parent
    let anchor: Vector3 | undefined
    if (parent) {
      const host = sample ? recordedReading(sample, parent) : liveReading(this.sky!, parent)
      if (host) {
        stage.scale.apply(host.body, at.subVectors(other.position, host.position))
        anchor = stage.scale.apply(SUN, host.position)
        at.add(anchor)
      }
    }
    const size = 0.012 * stage.rig.distance
    for (const axis of ['x', 'y', 'z'] as const) {
      const a = at.clone(), b = at.clone()
      a[axis] -= size
      b[axis] += size
      this.line(a, b, 'comparison', 2)
    }
    if (!frames) return this.original(stage, id, this.sky!, 'comparison')
    this.trail(stage, frames, index, sample!, other.body, at, anchor, 'comparison')
  }

  private stop() {
    this.worker?.terminate()
    this.worker = undefined
    this.paths = []
    this.forecastSeconds = 0
    this.lastUT = NaN
  }

  private predict(world: World, items: Drawn[], now: number) {
    const sim = world.sandbox!
    const request = [sim.revision, sim.seekCount, ...items.map(({ body: b }) => b.id + b.parent)].join(' ')
    if (this.request !== request) { this.stop(); this.request = request; this.next = now + 90 }
    if (this.worker || this.lastUT === world.ut || now < this.next || !items.length) return
    const { layout, state } = sim.snapshot()
    const bodies = layout.bodies.map((b, i) =>
      particle(b, new Vector3().fromArray(state, 6 * i + 6), new Vector3().fromArray(state, 6 * i + 9)))
    let centre = layout.bodies.findIndex((b) => b.id === layout.centre)
    if (centre < 0) centre = bodies.push({ p: new Vector3().fromArray(state), v: new Vector3().fromArray(state, 3), gm: 0, radius: 0 }) - 1
    const tracks = items.map(({ body: b }): [number, number] => [
      layout.bodies.findIndex((m) => m.id === b.id), b.parent ? layout.bodies.findIndex((m) => m.id === b.parent) : centre,
    ])
    const days = this.focus ? world.orbit(this.focus)?.period ?? 120 : 120
    const seconds = Math.min(days, 120) * 86400
    this.next = now + 800
    this.lastUT = world.ut
    const worker = this.worker = new Worker(new URL('../sim/forecast.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<Projection>) => {
      if (worker !== this.worker) return
      this.paths = data.paths
      this.forecastSeconds = data.seconds
      this.key = ''
      worker.terminate()
      this.worker = undefined
    }
    worker.postMessage({ bodies, tracks, seconds, gravity: sim.gravity } satisfies Forecast)
  }

  update(stage: Stage, world: World) {
    const sim = world.sandbox, history = sim?.recording ?? undefined
    if (history !== this.history || history?.run !== this.run) {
      this.history = history
      this.run = history?.run
      this.comparison = undefined
      this.baseline = undefined
      this.stop()
      this.key = ''
    }
    if (!history?.comparison) this.comparison = undefined
    if (!history || !sim || (!history.comparison && !Object.values(this.show).some(Boolean))) {
      if (this.worker || this.paths.length) this.stop()
      this.lines.visible = false
      this.key = ''
      return
    }
    const now = performance.now()
    const items = stage.drawn.filter(({ body: b }) => b.id !== sim.centreId && b.id !== stage.concealed && world.get(b.id).exists &&
      (this.focus ? this.focus === b.id : !b.parent && (b.kind === 'planet' || b.kind === 'guest')))
    if (this.show.forecast) this.predict(world, items, now)
    else if (this.worker || this.paths.length) this.stop()
    this.centre.subVectors(this.origin, stage.rig.target)
    const key = [history.run, history.comparison, this.focus, ...Object.values(this.show), sim.revision, sim.seekCount, stage.scale.realism, world.ut].join('|')
    if (this.key === key) return
    this.key = key
    this.origin.copy(stage.rig.target)
    this.centre.setScalar(0)
    this.count = 0
    if (history.comparison) this.compare(stage, world, history)
    if (this.show.original && !this.baseline) {
      this.baseline = new World()
      this.baseline.update(history.start, true)
    }
    const current = history.frames[history.cursor]!
    const head = current.ut === world.ut ? current : sim.snapshot()
    items.forEach((d, index) => {
      const { body: b, at } = d
      if (this.show.trails) this.trail(stage, history.frames, history.cursor, head, b, at, b.parent && stage.get(b.parent).at, 'trails')
      if (this.show.original) this.original(stage, b.id, this.baseline!, 'original')
      if (this.show.velocity || this.show.gravity) {
        const length = Math.max(1.7 * d.size, stage.rig.distance * 0.055)
        if (this.show.velocity) this.arrow(at, relativeVelocity(world, b), length, 'velocity')
        if (this.show.gravity) this.arrow(at, acceleration(world, b), length, 'gravity')
      }
      const path = this.paths[index]
      if (!path) return
      const host = b.parent && stage.get(b.parent)
      const point = (k: number) => {
        const p = stage.scale.apply(host?.body ?? SUN, new Vector3().fromArray(path, k))
        return host ? p.add(host.at) : p
      }
      for (let k = 3; k < path.length; k += 6) this.line(point(k - 3), point(k), 'forecast')
    })
    this.points.needsUpdate = this.colors.needsUpdate = true
    this.lines.geometry.setDrawRange(0, this.count)
    this.lines.visible = this.count > 0
  }
}
