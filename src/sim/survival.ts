import type { Weapons } from './weapons.ts'

const waves = [
  { count: 2, difficulty: 'Cadet' },
  { count: 3, difficulty: 'Cadet' },
  { count: 2, difficulty: 'Standard' },
  { count: 3, difficulty: 'Standard' },
  { count: 3, difficulty: 'Veteran' },
] as const

export type SurvivalMode = '5 waves' | 'Endless'

/** One training run. Only the opening wave waits for the pilot's first shot. */
export class Survival {
  wave = 1
  recovery = 0
  kills = 0
  streak = 0
  bestStreak = 0
  killPoints = 0
  streakPoints = 0
  guardPoints = 0

  constructor(readonly mode: SurvivalMode, private readonly stats: Weapons['stats']) {}

  get current() { return waves[this.wave - 1] ?? waves.at(-1)! }
  get next() { return waves[this.wave] ?? (this.mode === 'Endless' ? this.current : undefined) }
  get progress() { return 'Wave ' + this.wave + '/' + (this.mode === 'Endless' ? '∞' : waves.length) }

  // Keep the wing at three. Veterans gradually close the gaps between salvos.
  get reloadScale() { return 1 - Math.min(10, Math.max(0, this.wave - waves.length)) * 0.025 }
  get repairRate() { return Math.max(2, 6 - Math.max(0, this.wave - waves.length)) }

  kill() {
    this.kills++
    this.bestStreak = Math.max(this.bestStreak, ++this.streak)
    this.killPoints += { Cadet: 100, Standard: 150, Veteran: 200 }[this.current.difficulty]
    this.streakPoints += this.bonus
  }

  get bonus() { return Math.max(0, Math.min(4, this.streak - 1)) * 25 }
  // Cap the reward for staying alive so coasting out of range can't farm points.
  get timePoints() { return Math.min(this.kills * 10, Math.round(this.stats.seconds)) }
  get accuracy() {
    // Beam seconds and individual rounds aren't interchangeable. Average the weapons used.
    let total = 0, used = 0
    for (const { fired, hits } of Object.values(this.stats.weapons)) {
      if (!fired) continue
      total += hits / fired
      used++
    }
    return used ? total / used : 0
  }
  get accuracyPoints() { return Math.round(50 * this.kills * this.accuracy) }
  get score() { return this.killPoints + this.streakPoints + this.guardPoints + this.timePoints + this.accuracyPoints }

  clear(guard: number) {
    this.guardPoints += guard
    if (this.next) this.recovery = 5
  }

  /** Credit completed seconds at the rate of the wave just cleared. */
  recover(dt: number) {
    const before = Math.ceil(this.recovery), rate = this.repairRate
    this.recovery -= dt
    if (this.recovery < 1e-8) {
      this.recovery = 0
      this.wave++
    }
    return (before - Math.ceil(this.recovery)) * rate
  }
}
