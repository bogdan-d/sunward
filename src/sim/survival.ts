const waves = [
  { count: 2, difficulty: 'Cadet' },
  { count: 3, difficulty: 'Cadet' },
  { count: 2, difficulty: 'Standard' },
  { count: 3, difficulty: 'Standard' },
  { count: 3, difficulty: 'Veteran' },
] as const

export const RECOVERY = 5

/** One training run. Only the opening wave waits for the pilot's first shot. */
export class Survival {
  wave = 1
  recovery = 0
  kills = 0

  get current() { return waves[this.wave - 1]! }
  get next() { return waves[this.wave] }
  get progress() { return 'Wave ' + this.wave + '/' + waves.length }

  /** Restore six guard points per completed second, independent of the frame rate. */
  recover(dt: number) {
    const before = Math.ceil(this.recovery)
    this.recovery -= dt
    if (this.recovery < 1e-8) {
      this.recovery = 0
      this.wave++
    }
    return (before - Math.ceil(this.recovery)) * 6
  }
}
