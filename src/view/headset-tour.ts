import type { Recording, Sample } from './recorder.ts'

/** Seconds to let a scene find its resolution once it is complete, and then to measure it. */
const SETTLE = 6, MEASURE = 8
/** Seconds after which a scene that has not turned up is left out, and after which one is measured although some map is still on its way. */
const LIMIT = 45, PATIENCE = 25

export const ANSWERS = ['Looks fine', 'Stutters', 'Blurry or hard to read', 'Uncomfortable', 'Something is wrong'] as const
export type Answer = (typeof ANSWERS)[number] | 'Skipped' | 'Did not start' | 'No answer'
/** One visit to a scene: which samples were taken on the way there and from which on they count. */
export interface Note { stop: string; answer: Answer; from: number; measured?: number }

/** Resolves in the first frame in which something is so. */
export type Wait = (ready: () => unknown) => Promise<void>

/** What the tour needs from a scene. `begin` may wait for something to happen in it. */
export interface Stop {
  name: string
  begin(wait: Wait): Promise<unknown> | unknown
  /** keeps something going while it is watched */
  play?(): void
  settle?: number
  measure?: number
}

/** The part of the recorder that it uses. */
export interface Log {
  tag?: string
  readonly active: boolean
  /** samples taken so far */
  readonly count: number
  toggle(): void
  notes: Note[]
}

interface Hooks {
  /** the phase has changed */
  changed?(): void
  /** before the first scene, and after the last */
  enter?(): void
  leave?(): unknown
  /** the scene is complete, so its resolution can be looked for from the top */
  fresh?(): void
}

/** How things stand in a frame: the picture is dark after a cut, something keeps the person from watching, maps are still on their way. */
export interface Moment { dark?: number; held?: boolean; loading?: boolean }

class Left extends Error {}

/** Takes someone with a headset on through a list of scenes, records each, and asks what they thought of it. */
export class HeadsetTour {
  phase: 'idle' | 'going' | 'settling' | 'measuring' | 'asking' | 'done' = 'idle'
  index = -1
  private seconds = 0
  private loading = 0
  private trip = 0
  private waiting: { ready: () => unknown; go: () => void; stop: (e: Error) => void }[] = []

  constructor(readonly stops: readonly Stop[], private readonly log: Log, private readonly hooks: Hooks = {}) {}

  get running() { return this.phase !== 'idle' }
  get stop() { return this.stops[this.index] }

  start() {
    if (this.running) return
    this.log.notes = []
    this.index = -1
    this.hooks.enter?.()
    this.next()
  }

  private enter(phase: HeadsetTour['phase']) {
    this.phase = phase
    this.seconds = 0
    const { log, stop } = this, record = phase === 'going' || phase === 'settling' || phase === 'measuring'
    log.tag = !record || !stop ? undefined : phase === 'measuring' ? stop.name : stop.name + ' · arriving'
    if (log.active !== record) log.toggle()
    if (phase === 'measuring') log.notes.at(-1)!.measured = log.count
    this.hooks.changed?.()
  }

  private next() {
    this.cancel()
    const { stop } = (this.index++, this)
    if (!stop) {
      this.enter('done')
      return void this.hooks.leave?.()
    }
    // Written down before it begins, so that a report saved now tells which scene was too much for the browser.
    this.log.notes.push({ stop: stop.name, answer: 'No answer', from: this.log.count })
    this.loading = 0
    this.enter('going')
    const trip = this.trip, here = () => this.trip === trip
    const wait = (ready: () => unknown) => new Promise<void>((go, no) => this.waiting.push({ ready, go, stop: no }))
    Promise.resolve().then(() => stop.begin(wait)).then(() => { if (here()) this.enter('settling') }, (e: unknown) => {
      if (!here()) return
      console.warn('Headset tour: ' + stop.name, e)
      this.note('Did not start')
    })
  }

  /** Let go of a scene that is still on its way. */
  private cancel() {
    this.trip++
    for (const { stop } of this.waiting.splice(0)) stop(new Left())
  }

  private note(answer: Answer) {
    this.log.notes.at(-1)!.answer = answer
    this.next()
  }

  /** Once a frame. */
  tick(dt: number, { dark = 0, held = false, loading = false }: Moment = {}) {
    const { stop, phase } = this
    if (!stop || phase === 'asking') return
    // A menu or the headset's own in front of the scene. What was measured is not the whole of it, so start over.
    if (held) return phase === 'measuring' ? this.enter('settling') : undefined
    this.seconds += dt
    this.waiting = this.waiting.filter((w) => {
      if (!w.ready()) return true
      w.go()
      return false
    })
    if (phase === 'going') {
      if (this.seconds > LIMIT) this.note('Did not start')
      return
    }
    stop.play?.()
    if (phase === 'settling') {
      // Nothing can be seen right after a cut, and a scene without its maps is a lighter one.
      if (loading) this.loading += dt
      const incomplete = dark > 0 || loading && this.loading < PATIENCE
      if (incomplete) this.seconds = 0
      else if (this.seconds <= dt) this.hooks.fresh?.()
      if (!incomplete && this.seconds >= (stop.settle ?? SETTLE)) this.enter('measuring')
    } else if (this.seconds >= (stop.measure ?? MEASURE)) this.enter('asking')
  }

  answer(text: (typeof ANSWERS)[number]) { if (this.phase === 'asking') this.note(text) }
  skip() { if (this.stop) this.note('Skipped') }

  /** See a scene again, if something got in the way. */
  repeat() {
    if (!this.stop) return
    this.index--
    this.next()
  }

  finish() {
    if (!this.running) return
    this.cancel()
    const { notes } = this.log, done = this.phase === 'done'
    // The scene it ended in only counts if there are numbers for it.
    if (!done && notes.at(-1)?.measured === undefined) notes.pop()
    this.enter('idle')
    this.index = -1
    if (!done) this.hooks.leave?.()
  }
}

export interface Result { stop: string; fps: number; scale: number; late: number; longest: number; arriving: number; answer: string; verdict: 'Smooth' | 'Smooth, but blurrier' | 'Too slow' | '' }

/** One line for each stop, in the order they were seen. Of a scene that was seen again, only the last visit counts. */
export function results(report: Pick<Recording, 'samples' | 'notes'>): Result[] {
  return (report.notes ?? []).filter(({ stop }, i, all) => all.findLastIndex((o) => o.stop === stop) === i).map(({ stop, answer, from, measured = Infinity }) => {
    const here = report.samples.filter((s, i) => i >= measured && s.scene === stop), before = report.samples.filter((s, i) => i >= from && s.scene === stop + ' · arriving')
    const frames = here.reduce((n, s) => n + s.frames, 0), seconds = here.reduce((n, s) => n + s.seconds, 0)
    const late = frames && 100 * here.reduce((n, s) => n + s.late, 0) / frames, scale = frames && here.reduce((n, s) => n + s.scale * s.frames, 0) / frames
    const longest = (rows: Sample[]) => rows.reduce((ms, s) => Math.max(ms, s.worstMs), 0)
    // The headset draws fewer pixels to keep up. A frame or two a second may still be late for other reasons.
    const slow = late > 3 || frames / seconds < 0.96 * (here[0]?.targetHz ?? 72)
    const verdict: Result['verdict'] = !frames ? '' : slow ? 'Too slow' : scale < 92 ? 'Smooth, but blurrier' : 'Smooth'
    return { stop, fps: seconds && frames / seconds, scale, late, longest: longest(here), arriving: longest(before), answer, verdict }
  })
}
