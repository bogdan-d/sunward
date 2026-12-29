import type { Survival } from '../sim/survival.ts'

/** Separate records for each challenge. Keep playing if browser storage is unavailable. */
class PersonalBest {
  score = 0
  wave = 0
  streak = 0
  newScore = false
  saved = true

  constructor(private readonly key: string) { this.read() }

  private read() {
    try {
      const data = JSON.parse(localStorage.getItem(this.key) ?? 'null')
      for (const field of ['score', 'wave', 'streak'] as const) {
        const value = data?.[field]
        if (Number.isSafeInteger(value) && value > this[field]) this[field] = value
      }
    } catch { this.saved = false }
  }

  finish(run: Survival) {
    this.read() // Another tab may have beaten the previous score.
    const score = run.score
    this.newScore = score > this.score
    if (this.saved && !this.newScore && run.wave <= this.wave && run.bestStreak <= this.streak) return
    this.score = Math.max(this.score, score)
    this.wave = Math.max(this.wave, run.wave)
    this.streak = Math.max(this.streak, run.bestStreak)
    try {
      const { score, wave, streak } = this
      localStorage.setItem(this.key, JSON.stringify({ score, wave, streak }))
      this.saved = true
    } catch { this.saved = false }
  }
}

export const records = {
  '5 waves': new PersonalBest('sunward-survival-v1-five'),
  Endless: new PersonalBest('sunward-survival-v1-endless'),
  Vesta: new PersonalBest('sunward-survival-v1-vesta'),
  Custom: undefined,
}
