import type { Difficulty } from './fighter.ts'

export interface Wave {
  /** One to three Shrikes, or the three practice drones. */
  readonly opponents: 1 | 2 | 3 | 'Drones'
  readonly difficulty: Difficulty
}

export interface Battle {
  readonly site: 'Here' | 'Lunar orbit' | 'Vesta'
  readonly start: 'First shot' | 'Countdown'
  readonly wave: Wave
}

export function opponentLabel(opponents: number | 'Drones') {
  return opponents === 'Drones' ? '3 drones' : opponents === 1 ? '1 Shrike' : opponents + ' Shrikes'
}
