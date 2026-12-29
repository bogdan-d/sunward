/** A visit never advances the solar clock or borrows the pilot's speed setting. */
const RATES = [-2, -1, -0.5, -0.25, 0.25, 0.5, 1, 2]

export class Playback {
  seconds = 0
  paused = false
  rate = 1

  constructor(readonly duration: number, readonly loop = false) {}

  get status() {
    return `${this.seconds.toFixed(1)} / ${this.duration} s · ${this.paused ? 'paused' : this.rate + '×'}`
  }

  seek(seconds: number) {
    this.seconds = Math.min(this.duration, Math.max(0, seconds))
    this.paused = true
  }

  play() {
    if (this.rate > 0 && this.seconds >= this.duration) this.seconds = 0
    if (this.rate < 0 && this.seconds <= 0) this.seconds = this.duration
    this.paused = false
  }

  shift(step: 1 | -1) {
    this.rate = RATES[RATES.indexOf(this.rate) + step] ?? this.rate
    this.play()
  }

  tick(dt: number) {
    if (this.paused) return
    this.seconds += dt * this.rate
    if (this.seconds >= this.duration || this.seconds <= 0) {
      if (this.loop) this.seconds = ((this.seconds % this.duration) + this.duration) % this.duration
      else if (dt) this.seek(this.seconds)
    }
  }
}
