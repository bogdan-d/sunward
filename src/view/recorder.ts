import type { App } from '../app.ts'
import type { Note } from './headset-tour.ts'

export const MAX_SAMPLES = 7200
/** Where the browser keeps the latest report. */
export const REPORT = 'sunward.vr.last'

export interface Sample {
  scene: string
  body: string
  targetHz: number
  seconds: number
  frames: number
  late: number
  fps: number
  worstMs: number
  workMs: number
  scale: number
  minScale: number
  eyeWidth: number
  eyeHeight: number
  draws: number
  triangles: number
}

export interface Recording {
  version: 1
  mode: 'VR' | 'Mixed reality'
  started: string
  samples: Sample[]
  p95Ms: number
  interruptions: number
  assumedRate: boolean
  full: boolean
  /** what someone said about each stop of the headset tour */
  notes?: Note[]
}

function scene(app: App) {
  if (app.encounter) {
    const mode = app.encounter.local.helm ? 'Survey' : app.roaming ? 'Free flight' : 'Observation'
    return app.encounter.spec.title + ' · ' + mode
  }
  const { ship } = app
  if (!ship) {
    if (app.aiming) return 'Throw'
    if (app.roaming) return 'Free roam'
    if (app.world.sandbox) return 'Experiment'
    return app.wide ? 'Overview' : 'Close-up'
  }
  if (ship.planner) return 'Landing globe'
  if (ship.atlas) return 'Star map'
  if (ship.golf) return 'Gravity golf'
  if (ship.interior) return ship.interior.eva ? 'Spacewalk' : 'Walking aboard'
  if (ship.walker?.map) return 'Surface map'
  if (ship.driving) return ship.driving.chase ? 'Rover chase' : 'Rover'
  if (ship.walker) return ship.walker.magnification > 1 ? 'Binoculars' : 'On foot'
  if (ship.landed) return 'Landed'
  if (ship.jumpTime) return 'Jump'
  if (ship.drive.active) return 'Warp'
  if (ship.autopilot) return ship.autopilot.phase
  if (ship.hovering) return 'Hover'
  if (ship.systems.space.density) return 'Atmosphere'
  return ship.external ? 'Chase' : 'Bridge'
}

const round = (n: number) => Math.round(n * 100) / 100

/** XR timestamps give the frame interval. Work is CPU time through submission, not GPU time.
 * Retain aggregate counters only. No poses, controller input, screenshots or device identifiers. */
export class Recorder {
  armed = false
  active = false
  /** the stop of a tour that is being recorded, instead of what goes on in it */
  tag?: string
  notes: Note[] = []
  /** samples taken so far */
  get count() { return this.log?.samples.length ?? 0 }
  private log?: Recording
  private row?: Sample
  private last?: number
  private frames = 0
  private readonly intervals = new Uint32Array(4001) // quarter milliseconds, capped at 1 s

  get label() {
    return !this.log ? 'Record performance' : this.log.full ? 'Recording full' : this.active ? 'Pause recording' : 'Resume recording'
  }

  toggle(mixed: boolean) {
    if (this.log?.full) return
    if (!this.log) {
      this.frames = 0
      this.intervals.fill(0)
      this.log = { version: 1, mode: mixed ? 'Mixed reality' : 'VR', started: new Date().toISOString(),
        samples: [], p95Ms: 0, interruptions: 0, assumedRate: false, full: false }
    }
    this.active = !this.active
    if (!this.active) this.interrupt()
  }

  interrupt() {
    if (this.last === undefined || !this.log) return
    this.log.interruptions++
    this.last = undefined
    this.flush()
  }

  frame(app: App, t: number, work: number, hz: number | undefined) {
    const { renderer, headset, rig } = app.stage
    const view = headset.eyes[0]?.viewport
    if (!headset.visible || !view?.w || !view.z) return this.interrupt()
    const { ship } = app
    const body = app.encounter ? '' : ship ? (ship.drive.active || ship.planner ? ship.target : ship.ground?.host ?? ship.reference).body.id
      : rig.roam?.nearest ?? (app.wide ? '' : app.focus)
    this.measure(t, work, hz, this.tag ?? scene(app), this.tag ? '' : body, view.z, view.w, headset.full.y, renderer.info.render)
  }

  measure(t: number, work: number, hz: number | undefined, scene: string, body: string,
    width: number, height: number, fullHeight: number, render: { calls: number; triangles: number }) {
    if (!this.active || !this.log) return
    const previous = this.last
    this.last = t
    if (previous === undefined || t <= previous) return
    const ms = t - previous
    const targetHz = hz || 72
    if (!hz) this.log.assumedRate = true
    if (this.row && (this.row.scene !== scene || this.row.body !== body || this.row.targetHz !== targetHz)) this.flush()
    if (!this.active) return
    const row = this.row ??= { scene, body, targetHz, seconds: 0, frames: 0, late: 0, fps: 0, worstMs: 0,
      workMs: 0, scale: 0, minScale: 100, eyeWidth: width, eyeHeight: height, draws: 0, triangles: 0 }
    const scale = 100 * height / fullHeight
    if (scale < row.minScale) {
      row.minScale = scale
      row.eyeWidth = width
      row.eyeHeight = height
    }
    this.intervals[Math.min(4000, Math.round(ms * 4))]!++
    this.frames++
    row.frames++
    row.seconds += ms / 1000
    if (ms * targetHz > 1500) row.late++
    row.worstMs = Math.max(row.worstMs, ms)
    row.workMs += work
    row.scale += scale
    row.draws += render.calls
    row.triangles += render.triangles
    if (row.seconds >= 1) this.flush()
  }

  private flush() {
    const row = this.row, log = this.log
    if (!row || !log) return
    row.fps = round(row.frames / row.seconds)
    row.seconds = Math.round(row.seconds * 1e5) / 1e5
    row.worstMs = round(row.worstMs)
    row.minScale = round(row.minScale)
    row.workMs = round(row.workMs / row.frames)
    row.scale = round(row.scale / row.frames)
    row.draws = Math.round(row.draws / row.frames)
    row.triangles = Math.round(row.triangles / row.frames)
    log.samples.push(row)
    this.row = undefined
    if (log.samples.length === MAX_SAMPLES) {
      log.full = true
      this.active = false
    }
  }

  /** The report so far, in case the browser does not live to see the end of it. */
  get report(): Recording | undefined {
    const { log } = this
    return log && this.frames ? this.sum({ ...log, samples: log.samples.slice() }) : undefined
  }

  finish() {
    this.flush()
    const log = this.log
    this.active = false
    this.log = this.last = undefined
    if (!log || !this.frames) return
    const report = this.sum(log)
    this.notes = []
    return report
  }

  private sum(log: Recording) {
    if (this.notes.length) log.notes = this.notes.slice()
    let rank = Math.ceil(0.95 * this.frames)
    for (let i = 0; i < this.intervals.length; i++) {
      if ((rank -= this.intervals[i]!) <= 0) { log.p95Ms = i / 4; break }
    }
    return log
  }
}
