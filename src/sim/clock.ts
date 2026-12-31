import { ease } from '../ease.ts'

/** Days between the Unix epoch and J2000 (2000-01-01 12:00 UT). */
const J2000_UNIX_DAYS = 10957.5
const DAY_MS = 86400000

// Date truncates fractional milliseconds, sometimes showing the previous minute at an exact contact.
export const utToDate = (ut: number) => new Date(Math.round((ut + J2000_UNIX_DAYS) * DAY_MS))
export const dateToUt = (d: Date | number) => +d / DAY_MS - J2000_UNIX_DAYS

/** Proleptic Gregorian calendar. Medieval dates are intended for the major planets. */
export const EARLIEST = dateToUt(Date.UTC(1100, 0, 1))
export const LATEST = dateToUt(Date.UTC(2400, 0, 1))

/** Steps of the time lever: simulated seconds per real second. Negative gears run backwards. */
export const GEARS = [
  { rate: 1, name: 'Real time' },
  { rate: 60, name: '1 minute per second' },
  { rate: 600, name: '10 minutes per second' },
  { rate: 3600, name: '1 hour per second' },
  { rate: 21600, name: '6 hours per second' },
  { rate: 86400, name: '1 day per second' },
  { rate: 604800, name: '1 week per second' },
  { rate: 2629800, name: '1 month per second' },
  { rate: 15778800, name: '6 months per second' },
] as const
export const TOP_GEAR = GEARS.length - 1

const rateOf = (gear: number) => Math.sign(gear || 1) * GEARS[Math.abs(gear)]!.rate

/** Simulated time. */
export class Clock {
  ut = dateToUt(Date.now())
  paused = false
  /** position of the time lever, -8 to 8 */
  gear = 0
  /** the speed right now, which eases towards the gear's */
  private rate = 1
  private jump: { from: number; to: number; t: number; seconds: number; done: () => void } | null = null

  tick(dt: number) {
    const { jump } = this
    if (jump) {
      jump.t = Math.min(jump.t + dt / jump.seconds, 1)
      this.ut = jump.from + (jump.to - jump.from) * ease(jump.t)
      if (jump.t === 1) {
        this.jump = null
        jump.done()
      }
      return
    }
    // stopping is immediate, so that the date stays where it was stopped
    if (this.paused) {
      this.rate = 0
      return
    }
    const want = rateOf(this.gear)
    this.rate += (want - this.rate) * (1 - Math.exp(-dt * 7))
    if (Math.abs(this.rate - want) < Math.abs(want) * 0.002 + 0.01) this.rate = want
    this.ut = Math.min(LATEST, Math.max(EARLIEST, this.ut + (this.rate * dt) / 86400))
  }

  /** Run time forwards or backwards to a date. Resolves on arrival, or when another trip takes over. */
  travel(ut: number, seconds: number): Promise<void> {
    this.jump?.done()
    this.rate = 0
    const to = Math.min(LATEST, Math.max(EARLIEST, ut))
    return new Promise((done) => (this.jump = { from: this.ut, to, t: 0, seconds: Math.max(seconds, 0.01), done }))
  }

  /** Finish the trip that is on its way at once. */
  arrive() {
    if (this.jump) this.set(this.jump.to)
  }

  /** Be at a date at once. */
  set(ut: number) {
    this.jump?.done()
    this.jump = null
    this.rate = 0
    this.ut = Math.min(LATEST, Math.max(EARLIEST, ut))
  }

  get travelling() {
    return this.jump !== null
  }

  /** At the first or last date there is, and trying to go on. */
  get ended() {
    return !this.jump && (this.gear < 0 ? this.ut <= EARLIEST : this.ut >= LATEST)
  }

  /** Showing the present, at the speed of life. */
  get live() {
    return !this.paused && this.gear === 0 && !this.jump && Math.abs(this.ut - dateToUt(Date.now())) < 60 / 86400
  }
}
