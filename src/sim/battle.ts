import type { Difficulty } from './fighter.ts'

export const MAX_WAVES = 5
export const REPAIRS = [0, 15, 30, 50, 100] as const
export const LOCATIONS = ['Here', 'Lunar orbit', 'Vesta'] as const
export const OPPONENTS = [1, 2, 3, 'Drones'] as const

export interface Wave {
  /** One to three Shrikes, or the three practice drones. */
  readonly opponents: typeof OPPONENTS[number]
  readonly difficulty: Difficulty
  /** Guard or practice hull restored over the five seconds before this wave. */
  readonly repair?: typeof REPAIRS[number]
}

export interface Battle {
  readonly site: typeof LOCATIONS[number]
  readonly start: 'First shot' | 'Countdown'
  /** Presets saved before Tactical mode use Guard. */
  readonly defenses?: 'Guard' | 'Tactical'
  readonly waves: readonly [Wave, ...Wave[]]
}

export function opponentLabel(opponents: number | 'Drones') {
  return opponents === 'Drones' ? '3 drones' : opponents === 1 ? '1 Shrike' : opponents + ' Shrikes'
}

export function waveLabel({ opponents, difficulty }: Wave) {
  return opponents === 'Drones' ? '3 ' + difficulty + ' drones' : opponents + ' ' + difficulty + (opponents === 1 ? ' Shrike' : ' Shrikes')
}
