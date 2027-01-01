import { MathUtils } from 'three'
import type { Standing } from './encounters/index.ts'

const { clamp, smoothstep } = MathUtils
/** Steps above D2, in semitones. Voices join from the bottom as a civilisation grows. The third is played major or minor. */
const VOICES = [0, 7, 12, 'third', 19, 24, 'high third', 31, 36] as const
const PLUCKS = [24, 31, 36, 'third', 43, 36, 31, 'high third'] as const
const ROOT = 73.416
const KEY = 'sunward-music'

/** A hall made of decaying noise, the same every time. */
function hall(ctx: BaseAudioContext, seconds = 3.2) {
  const n = Math.round(ctx.sampleRate * seconds), buffer = ctx.createBuffer(2, n, ctx.sampleRate)
  let seed = 977
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    let smooth = 0
    for (let i = 0; i < n; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const t = i / n
      // The end of a hall is duller than its beginning.
      smooth += (seed / 2147483648 - 1 - smooth) * (0.55 - 0.45 * t)
      data[i] = smooth * (1 - t) ** 3.2 * Math.min(1, i / 400)
    }
  }
  return buffer
}

/** The instruments, on whatever plays them: a page, or a file for a test. */
export function orchestra(ctx: BaseAudioContext) {
  const out = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createConvolver(), room = ctx.createGain(), limit = ctx.createDynamicsCompressor()
  out.gain.value = 0
  room.gain.value = 0.9
  limit.threshold.value = -14
  limit.ratio.value = 5
  wet.buffer = hall(ctx)
  dry.connect(out)
  dry.connect(wet).connect(room).connect(out)
  out.connect(limit).connect(ctx.destination)
  const shade = ctx.createBiquadFilter()
  shade.type = 'lowpass'
  shade.frequency.value = 500
  shade.connect(dry)

  let minor = false
  const pitch = (step: number | 'third' | 'high third') => ROOT * 2 ** ((step === 'third' ? 15 + +!minor : step === 'high third' ? 27 + +!minor : step) / 12)
  const voices = VOICES.map((step, i) => {
    const gain = ctx.createGain(), swell = ctx.createOscillator(), depth = ctx.createGain(), pan = ctx.createStereoPanner()
    gain.gain.value = 0
    pan.pan.value = (i % 2 ? 1 : -1) * 0.1 * i
    // Every voice breathes at its own pace, so the chord never stands still.
    swell.frequency.value = 0.043 + 0.0137 * i
    depth.gain.value = 0
    swell.connect(depth).connect(gain.gain)
    swell.start()
    const strings = [-4, 5].map((cents) => {
      const o = ctx.createOscillator()
      o.type = i < 2 ? 'sine' : 'triangle'
      o.frequency.value = pitch(step)
      o.detune.value = cents
      o.connect(gain)
      o.start()
      return o
    })
    gain.connect(pan).connect(shade)
    return { step, gain, depth, strings }
  })

  /** A soft struck note. */
  function pluck(at: number, frequency: number, level: number, seconds: number, side = 0) {
    const o = ctx.createOscillator(), over = ctx.createOscillator(), gain = ctx.createGain(), half = ctx.createGain(), pan = ctx.createStereoPanner()
    o.frequency.value = frequency
    over.frequency.value = frequency * 2.01
    half.gain.value = 0.22
    pan.pan.value = side
    gain.gain.setValueAtTime(0.00001, at)
    gain.gain.exponentialRampToValueAtTime(level, at + 0.018)
    gain.gain.exponentialRampToValueAtTime(0.00001, at + seconds)
    o.connect(gain)
    over.connect(half).connect(gain)
    gain.connect(pan).connect(dry)
    for (const source of [o, over]) {
      source.start(at)
      source.stop(at + seconds + 0.05)
    }
    over.onended = () => { for (const node of [o, over, gain, half, pan]) node.disconnect() }
  }

  let due = 0, beat = 0
  return {
    volume(level: number, at = ctx.currentTime, slow = 0.8) { out.gain.setTargetAtTime(level, at, slow) },
    /** `level` is how far the climb has come, from 0 to 1, and `dark` how much of the light is gone. Call often. */
    play(level: number, dark: number, at = ctx.currentTime) {
      const low = dark > 0.9
      if (low !== minor) {
        minor = low
        for (const { step, strings } of voices) for (const o of strings) o.frequency.setTargetAtTime(pitch(step), at, 1.5)
      }
      shade.frequency.setTargetAtTime(420 + 2600 * level * (1 - 0.75 * dark), at, 1)
      voices.forEach(({ gain, depth }, i) => {
        // The lowest two are always there. Once it is dark, the upper ones fall silent again.
        const joined = smoothstep(level * (VOICES.length + 0.5), i - 1, i + 0.6) * (i > 3 ? 1 - 0.7 * dark : 1)
        const loud = joined * 0.075 / (1 + 0.16 * i)
        gain.gain.setTargetAtTime(loud, at, 1.6)
        depth.gain.setTargetAtTime(loud * 0.4, at, 1.6)
      })
      // The pulse of the work: a note now and then at first, four a second in the last years before the end.
      const gap = 2.4 * (1 - level) ** 1.3 + 0.24
      if (due < at) due = at + 0.05
      while (due < at + 0.3) {
        const strength = 0.05 * smoothstep(level, 0.03, 0.5) * (1 - 0.92 * dark)
        if (strength > 0.001) pluck(due, pitch(PLUCKS[beat % PLUCKS.length]!), strength * (beat % 4 ? 0.7 : 1), 1.5 + gap, Math.sin(beat * 1.9) * 0.6)
        beat++
        due += gap
      }
    },
    /** A great moment. */
    toll(at = ctx.currentTime + 0.03) {
      ;[12, 19, 24, 'high third' as const, 36].forEach((step, i) => pluck(at + i * 0.11, pitch(step), 0.11 / (1 + 0.3 * i), 5.5, (i - 2) * 0.25))
    },
  }
}

/** Slow music for the Kardashev scale. It grows with a civilisation and falls dark with its star. */
export class Score {
  on: boolean
  private ctx?: AudioContext
  private band?: ReturnType<typeof orchestra>
  private last = 0
  private idle = 0

  constructor(sound: boolean) {
    let kept: string | null = null
    try { kept = localStorage.getItem(KEY) } catch { /* it still plays */ }
    this.on = kept ? kept === 'on' : sound
  }

  toggle() {
    this.on = !this.on
    try { localStorage.setItem(KEY, this.on ? 'on' : 'off') } catch { /* until the page is closed */ }
  }

  /** At once, for a page or headset that stops asking for frames. The next update() goes on. */
  silence() { if (this.ctx?.state === 'running') this.ctx.suspend().catch(() => {}) }

  /** Once a frame, with the civilisation in view if there is one to play for. */
  update(standing: Standing | undefined, hushed: boolean, hidden: boolean, dt: number) {
    const wanted = this.on && !!standing && !hidden
    if (!this.ctx) {
      if (!wanted) return
      // Only after a click, which is how anyone gets here.
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return
      try { this.band = orchestra(this.ctx = new AudioContext()) }
      catch { return void (this.on = false) }
      this.last = standing.type
    }
    this.idle = wanted ? 0 : this.idle + dt
    if (this.idle > (hidden ? 0 : 4)) return this.silence()
    if (wanted && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
    const band = this.band!
    band.volume(wanted ? hushed ? 0.35 : 0.8 : 0)
    if (!standing) return
    const { type, level, dark } = standing
    for (const stage of [1, 2, 3]) if (this.last < stage - 1e-6 && type >= stage - 1e-6 && type - this.last < 0.2) band.toll()
    this.last = type
    band.play(clamp(level, 0, 1), dark)
  }
}
