import { opponentLabel, type Battle } from '../sim/battle.ts'
import { DIFFICULTIES } from '../sim/fighter.ts'
import type { Ship } from '../sim/ship.ts'
import type { Page } from './operations.ts'

function next<T>(values: readonly T[], current: T) {
  return values[(values.indexOf(current) + 1) % values.length]!
}

/** Replacing the draft keeps an active battle and its retry independent of edits. */
export class BattleSetup {
  open = false
  private draft?: Battle

  edit(ship: Ship) {
    const guns = ship.weapons
    this.draft = guns.custom ?? this.draft ?? {
      site: 'Here', start: 'First shot', wave: { opponents: guns.fighterCount, difficulty: guns.difficulty },
    }
    this.open = true
  }

  read(ship: Ship): Page {
    const battle = this.draft!, { site, start, wave } = battle
    const block = ship.battleBlock(site)
    const entries = [
      { text: 'Location', value: site, press: () => {
        this.draft = { ...battle, site: next(['Here', 'Lunar orbit', 'Vesta'] as const, site) }
      } },
      { text: 'Opponents', value: opponentLabel(wave.opponents), press: () => {
        this.draft = { ...battle, wave: { ...wave, opponents: next([1, 2, 3, 'Drones'] as const, wave.opponents) } }
      } },
      { text: 'Difficulty', value: wave.difficulty, press: () => {
        this.draft = { ...battle, wave: { ...wave, difficulty: next(DIFFICULTIES, wave.difficulty) } }
      } },
      { text: 'Start', value: start, press: () => {
        this.draft = { ...battle, start: start === 'First shot' ? 'Countdown' : 'First shot' }
      } },
    ]
    const actions: Page['actions'] = []
    if (!block) actions.push({ text: 'Start battle', dismiss: true, press: () => {
      this.open = false
      ship.flyBattle(battle)
    } })
    actions.push({ text: 'Back to combat', press: () => { this.open = false } })
    return {
      title: 'Custom battle', entries, actions, labels: ['Battle setup', 'Launch'],
      readout: site === 'Here' ? 'Fight at your current position' : site === 'Vesta' ? 'Jump to the Vesta asteroid field' : 'Jump into lunar orbit',
      tip: block || (start === 'First shot' ? 'Enemies wait until you fire.' : 'Enemies attack after a three-second radar countdown.') +
        (site === 'Vesta' ? ' Hitting a rock costs 15 guard.' : ' Open the menu to pause the battle.'),
    }
  }
}
