import type { Battle, Wave } from './battle.ts'
import type { Weapons } from './weapons.ts'

const waves = [
  { opponents: 2, difficulty: 'Cadet' },
  { opponents: 3, difficulty: 'Cadet' },
  { opponents: 2, difficulty: 'Standard' },
  { opponents: 3, difficulty: 'Standard' },
  { opponents: 3, difficulty: 'Veteran' },
] as const

const vesta = [waves[0], waves[2], waves[4]] as const
export type SurvivalMode = '5 waves' | 'Endless'

/** A scored run keeps one schedule and one damage report across all waves. */
export class Survival {
  wave = 1
  recovery = 0
  kills = 0
  streak = 0
  bestStreak = 0
  killPoints = 0
  streakPoints = 0
  guardPoints = 0
  cleanWaves = 0
  private collided = false

  readonly mode: SurvivalMode | 'Vesta' | 'Custom'
  private readonly schedule: readonly Wave[]
  private readonly atVesta: boolean

  constructor(plan: SurvivalMode | 'Vesta' | Battle, private readonly stats: Weapons['stats']) {
    this.mode = typeof plan === 'string' ? plan : 'Custom'
    this.atVesta = typeof plan === 'string' ? plan === 'Vesta' : plan.site === 'Vesta'
    this.schedule = typeof plan !== 'string' ? plan.waves : plan === 'Vesta' ? vesta : waves
  }

  get current() { return this.schedule[this.wave - 1] ?? this.schedule.at(-1)! }
  get next() { return this.schedule[this.wave] ?? (this.mode === 'Endless' ? this.current : undefined) }
  get progress() { return 'Wave ' + this.wave + '/' + (this.mode === 'Endless' ? '∞' : this.schedule.length) }

  // Keep the wing at three. Veterans gradually close the gaps between salvos.
  get reloadScale() { return 1 - Math.min(10, Math.max(0, this.wave - waves.length)) * 0.025 }
  get repairRate() {
    if (this.mode === 'Custom') return (this.next?.repair ?? 30) / 5
    return Math.max(2, 6 - Math.max(0, this.wave - waves.length))
  }
  // Rounding can leave a few extra billionths of a second on the clock.
  get recoverySeconds() { return Math.ceil(this.recovery - 1e-8) }

  kill() {
    this.kills++
    this.bestStreak = Math.max(this.bestStreak, ++this.streak)
    this.killPoints += { Cadet: 100, Standard: 150, Veteran: 200 }[this.current.difficulty]
    this.streakPoints += this.bonus
  }

  hit(rock: boolean, guard: number) {
    this.streak = 0
    this.collided ||= rock
    // A fatal strike during repairs must end the run before the next repair tick.
    if (!guard) this.recovery = 0
  }

  get bonus() { return Math.max(0, Math.min(4, this.streak - 1)) * 25 }
  // Cap the reward for staying alive so coasting out of range can't farm points.
  get timePoints() { return this.atVesta ? 0 : Math.min(this.kills * 10, Math.round(this.stats.seconds)) }
  get cleanPoints() { return 50 * this.cleanWaves }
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
  get score() { return this.killPoints + this.streakPoints + this.guardPoints + this.timePoints + this.cleanPoints + this.accuracyPoints }

  clear(guard: number) {
    this.guardPoints += guard
    if (this.atVesta && !this.collided) this.cleanWaves++
    this.collided = false
    if (this.next) this.recovery = 5
  }

  /** Credit completed seconds before advancing the wave and changing the repair rate. */
  recover(dt: number) {
    const before = this.recoverySeconds, rate = this.repairRate
    this.recovery -= dt
    if (this.recovery < 1e-8) {
      this.recovery = 0
      this.wave++
    }
    return (before - this.recoverySeconds) * rate
  }
}
