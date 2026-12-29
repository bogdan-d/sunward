import { LOCATIONS, MAX_WAVES, OPPONENTS, REPAIRS, opponentLabel, waveLabel, type Battle, type Wave } from '../sim/battle.ts'
import { DIFFICULTIES } from '../sim/fighter.ts'
import type { Ship } from '../sim/ship.ts'
import type { Page } from './operations.ts'
import { BattlePresets } from './battle-presets.ts'

function next<T>(values: readonly T[], current: T) {
  return values[(values.indexOf(current) + 1) % values.length]!
}

/** Replacing the draft keeps an active battle and its retry independent of edits. */
export class BattleSetup {
  open = false
  private draft?: Battle
  private editing?: number
  private presets?: BattlePresets

  edit(ship: Ship) {
    const guns = ship.weapons
    this.draft = guns.custom ?? this.draft ?? {
      site: 'Here', start: 'First shot', waves: [{ opponents: guns.fighterCount, difficulty: guns.difficulty }],
    }
    this.editing = undefined
    this.presets = undefined
    this.open = true
  }

  private formation(battle: Battle, index: number) {
    const wave = battle.waves[index]!
    const change = (patch: Partial<Wave>) => {
      const waves: [Wave, ...Wave[]] = [...battle.waves]
      waves[index] = { ...wave, ...patch }
      this.draft = { ...battle, waves }
    }
    const controls: Page['actions'] = [
      { text: 'Opponents', value: opponentLabel(wave.opponents), press: () => {
        change({ opponents: next(OPPONENTS, wave.opponents) })
      } },
      { text: 'Difficulty', value: wave.difficulty, press: () => {
        change({ difficulty: next(DIFFICULTIES, wave.difficulty) })
      } },
    ]
    const repair = wave.repair ?? 30
    if (index) controls.push({
      text: battle.defenses === 'Tactical' ? 'Hull before' : 'Guard before',
      value: repair ? '+' + repair : 'None', press: () => change({ repair: next(REPAIRS, repair) }),
    })
    return controls
  }

  private lineup(battle: Battle) {
    return battle.waves.map((wave, i) => ({
      text: (i + 1) + ' · ' + waveLabel(wave), on: this.editing === i, press: () => { this.editing = i },
    }))
  }

  private waveEditor(battle: Battle, index: number): Page {
    const entries: Page['entries'] = this.lineup(battle), actions = this.formation(battle, index)
    const tactical = battle.defenses === 'Tactical'
    const waves: [Wave, ...Wave[]] = [...battle.waves]
    if (waves.length < MAX_WAVES) entries.push({ text: 'Add wave', press: () => {
      this.editing = waves.length
      this.draft = { ...battle, waves: [...waves, waves[index]!] }
    } })
    if (index > 0) actions.push({ text: 'Move earlier', press: () => {
      waves.splice(index - 1, 2, waves[index]!, waves[index - 1]!)
      this.draft = { ...battle, waves }
      this.editing = index - 1
    } })
    if (waves.length > 1) actions.push({ text: 'Remove wave', press: () => {
      waves.splice(index, 1)
      this.draft = { ...battle, waves }
      this.editing = Math.min(index, waves.length - 1)
    } })
    actions.push({ text: 'Done', press: () => { this.editing = undefined } })
    return {
      title: 'Wave ' + (index + 1) + ' of ' + waves.length, entries, actions, labels: ['Lineup', 'Edit wave ' + (index + 1)],
      readout: waveLabel(waves[index]!),
      tip: !index ? (tactical ? 'You start with four full shields and 100 hull.' : 'You start with 100 guard.') +
        ' Add a wave to copy this one. Up to five waves.'
        : tactical ? 'Set how much hull to repair during the five-second break. Shields recharge independently.'
        : waves[index]!.repair === 0 ? 'You have five seconds to reposition. Guard stays at its current level unless you hit a rock.'
        : 'Guard recovers over the five seconds before this wave attacks. It cannot exceed 100.',
    }
  }

  read(ship: Ship): Page {
    const battle = this.draft!, { site, start, waves, defenses = 'Guard' } = battle
    if (this.presets) return this.presets.read(ship)
    if (this.editing !== undefined) return this.waveEditor(battle, this.editing)
    const block = ship.battleBlock(site)
    const entries: Page['entries'] = [
      { text: 'Location', value: site, press: () => {
        this.draft = { ...battle, site: next(LOCATIONS, site) }
      } },
      { text: 'Defenses', value: defenses, press: () => {
        this.draft = { ...battle, defenses: defenses === 'Guard' ? 'Tactical' : 'Guard' }
      } },
      ...(waves.length === 1 ? this.formation(battle, 0) : this.lineup(battle)),
    ]
    const actions: Page['actions'] = [
      { text: 'Start', value: start, press: () => {
        this.draft = { ...battle, start: start === 'First shot' ? 'Countdown' : 'First shot' }
      } },
    ]
    if (!block) actions.push({ text: 'Start battle', dismiss: true, press: () => {
      this.open = false
      ship.flyBattle(battle)
    } })
    actions.push(
      { text: 'Edit waves · ' + waves.length, press: () => { this.editing = 0 } },
      { text: 'Presets', press: () => {
        this.presets = new BattlePresets(battle, (loaded, play) => {
          this.presets = undefined
          if (loaded) this.draft = loaded
          if (play) this.open = false
        })
      } },
      { text: 'Back to combat', press: () => { this.open = false } },
    )
    return {
      title: 'Custom battle', entries, actions, labels: ['Battle setup', 'Launch'],
      readout: site === 'Here' ? 'Fight at your current position' : site === 'Vesta' ? 'Jump to the Vesta asteroid field' : 'Jump into lunar orbit',
      tip: block || (start === 'First shot' ? 'Enemies wait until you fire.' : 'Enemies attack after a three-second radar countdown.') +
        (defenses === 'Tactical' ? ' Turn to protect a weak shield. Lose your hull and the battle ends.'
          : site === 'Vesta' ? ' Hitting a rock costs 15 guard.' : ' Open the menu to pause the battle.'),
    }
  }
}
