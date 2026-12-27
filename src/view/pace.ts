/** The coarsest picture worth looking at. */
const COARSEST = 0.5
/** Late frames to put up with, as other things than the picture hold one up now and then. */
const EXCUSED = 5
/** Frames to let pass after making it coarser, as they may still be late for the same reason. */
const SETTLE = 10
/** Seconds before trying again what came late, at first and at most. Things get lighter as they shrink, and a busy chip speeds up. */
const PATIENCE = 8, LONGEST = 30
/** How many times as many frames a second the coarsest picture must bring to be worth it. */
const WORTH = 1.15

/** Finds the finest picture a headset can draw in time: a coarse one is easier on the stomach than a late one. */
export class Pace {
  /** how much of the full width and height is drawn */
  quality = 1
  /** how many frames a second it drew last, and how finely */
  last: { rate: number; quality: number } | null = null
  /** the last picture that came in time, if any has, and the coarsest known to come late */
  private good = Infinity
  private limit = Infinity
  /** the first that came late, for as long as none has come in time since */
  private first: { rate: number; quality: number } | null = null
  /** seconds for which not to mind late frames, as coarser pictures were no help */
  private resigned = 0
  /** frames held up by something that says nothing about the picture */
  private excused = 0
  /** how long to believe in that limit, and for how many seconds all has been well since it was found or forgotten */
  private patience = PATIENCE / 2
  private calm = 0
  /** what has been counted in the current second, and the late frames of those before it */
  private frames = 0
  private seconds = 0
  private late = 0
  private owed = 0

  /** Something else is in view, which may be lighter or heavier. */
  restart() {
    this.last = this.first = null
    this.resigned = 0
    this.good = this.limit = Infinity
    this.patience = PATIENCE / 2
    this.calm = this.frames = this.seconds = this.late = this.owed = 0
  }

  /** Do not count the next few frames: a map is on its way to the graphics chip. */
  excuse(frames: number) {
    this.excused = Math.max(this.excused, frames)
  }

  /** Count a frame that took `dt` seconds, on a display that shows `hertz` of them a second. */
  frame(dt: number, hertz: number) {
    if (this.excused > 0) return void this.excused--
    if (++this.frames <= 0) return
    this.seconds += dt
    if (dt * hertz > 1.5) this.late++
    if (this.late <= EXCUSED && this.frames < hertz) return // the second is neither over nor lost
    const { quality, seconds } = this, rate = this.frames / seconds
    this.last = { rate, quality }
    // one late frame a second is let pass, as other things than the picture hold one up too; more of them add up
    const fine = this.late <= 1, heavy = this.owed + this.late > EXCUSED
    this.owed = heavy || fine ? 0 : this.owed + this.late
    this.frames = this.seconds = this.late = 0

    this.resigned -= seconds
    if (this.resigned > 0 && !fine) return
    if (heavy) {
      this.first ??= { rate, quality }
      if (quality < this.first.quality && quality <= COARSEST && rate < this.first.rate * WORTH) {
        // the pixels are not what takes so long, so have them all
        this.quality = this.first.quality
        this.first = null
        this.good = this.limit = Infinity
        this.resigned = LONGEST
        this.calm = 0
        return
      }
      // if this was another try, and in vain, wait longer before the next
      this.patience = this.limit === Infinity && this.calm < 3 ? Math.min(LONGEST, this.patience * 2) : PATIENCE
      this.limit = Math.min(this.limit, quality)
      // one step too far, so take it back; or, if nothing has come in time yet, judge from how late it was
      this.quality = this.good < quality ? this.good : Math.max(COARSEST, quality * Math.min(0.93, Math.sqrt((0.9 * rate) / hertz)))
      this.good = Infinity
      this.calm = 0
      this.frames = -SETTLE
    } else if (fine) {
      this.good = quality
      this.first = null
      this.calm++
      if (this.limit < Infinity && this.calm >= this.patience) {
        this.limit = Infinity
        this.calm = 0
      }
      if (quality * 1.1 < this.limit * 0.97) this.quality = Math.min(1, quality * 1.1)
    }
  }
}
