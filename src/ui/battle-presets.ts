import { LOCATIONS, MAX_WAVES, OPPONENTS, REPAIRS, type Battle } from '../sim/battle.ts'
import { DIFFICULTIES } from '../sim/fighter.ts'
import type { Ship } from '../sim/ship.ts'
import type { Page } from './operations.ts'

interface Preset { name: string; battle: Battle }
const limit = 20

function valid(value: unknown): value is Preset {
  if (!value || typeof value !== 'object') return false
  const { name, battle } = value as Partial<Preset>
  return typeof name === 'string' && name.trim().length > 0 && name.length <= limit && !!battle &&
    LOCATIONS.includes(battle.site) && (battle.start === 'Countdown' || battle.start === 'First shot') &&
    (battle.defenses === undefined || battle.defenses === 'Guard' || battle.defenses === 'Tactical') &&
    Array.isArray(battle.waves) && battle.waves.length >= 1 && battle.waves.length <= MAX_WAVES &&
    battle.waves.every(w => w && OPPONENTS.includes(w.opponents) && DIFFICULTIES.includes(w.difficulty) &&
      (w.repair === undefined || REPAIRS.includes(w.repair)))
}

/** Independent slots let one damaged save be replaced without touching the rest. */
class Slot {
  preset?: Preset
  damaged = false
  saved = true
  constructor(readonly number: number) {}
  private get key() { return 'sunward-battle-v1-' + this.number }

  refresh() {
    if (!this.saved) return
    let raw: string | null
    try { raw = localStorage.getItem(this.key) }
    catch { this.saved = false; return }
    this.preset = undefined
    this.damaged = raw !== null
    if (raw === null) return
    try {
      const preset: unknown = JSON.parse(raw)
      if (valid(preset)) {
        this.preset = preset
        this.damaged = false
      }
    } catch { /* Leave the slot available for replacement. */ }
  }

  write(preset?: Preset) {
    this.preset = preset
    this.damaged = false
    try {
      if (preset) localStorage.setItem(this.key, JSON.stringify(preset))
      else localStorage.removeItem(this.key)
      this.saved = true
    } catch { this.saved = false }
  }
}

// Keep session-only saves accessible when switching between the wrist and desktop menus.
const slots = Array.from({ length: 6 }, (_, i) => new Slot(i + 1))

function summary({ site, start, waves, defenses }: Battle) {
  return site + ' · ' + waves.length + (waves.length === 1 ? ' wave' : ' waves') + ' · ' + (defenses ?? 'Guard') + ' · ' + start
}

export class BattlePresets {
  private slot = slots[0]!
  private name = ''
  private mode: 'list' | 'name' | 'delete' = 'list'

  constructor(private readonly draft: Battle, private readonly exit: (battle?: Battle, play?: boolean) => void) {
    for (const slot of slots) slot.refresh()
  }

  read(ship: Ship): Page {
    const slot = this.slot, preset = slot.preset, used = !!preset || slot.damaged
    const back = { text: 'Cancel', press: () => { this.mode = 'list' } }
    if (this.mode === 'name') {
      const fallback = (this.draft.site === 'Here' ? 'Local' : this.draft.site) + ' ' + slot.number
      return {
        title: 'Name preset · ' + slot.number, readout: summary(this.draft), entries: [], labels: ['Name', 'Preset'],
        input: { value: this.name, placeholder: fallback, limit, change: value => { this.name = value.slice(0, limit) } },
        actions: [
          { text: used ? 'Confirm overwrite' : 'Save preset', press: () => {
            slot.write({ name: this.name.trim() || fallback, battle: this.draft })
            this.mode = 'list'
          } },
          back,
        ],
        tip: used ? 'Saving replaces the selected preset with your current setup.' : 'Leave the name blank to use “' + fallback + '”.',
      }
    }
    if (this.mode === 'delete') return {
      title: 'Delete ' + (preset?.name ?? 'unreadable preset') + '?', readout: 'Slot ' + slot.number, entries: [],
      actions: [{ text: 'Confirm delete', press: () => { slot.write(); this.mode = 'list' } }, back],
      tip: 'Your current setup will stay in the editor.',
    }
    const entries = slots.map(s => ({
      text: s.number + ' · ' + (s.preset?.name ?? (s.damaged ? 'Unreadable' : 'Empty')),
      on: s === slot, press: () => { this.slot = s },
    }))
    const actions: Page['actions'] = []
    const block = preset && ship.battleBlock(preset.battle.site)
    if (preset) {
      if (!block) actions.push({ text: 'Play preset', dismiss: true, press: () => {
        this.exit(preset.battle, true)
        ship.flyBattle(preset.battle)
      } })
      actions.push({ text: 'Load into editor', press: () => this.exit(preset.battle) })
    }
    actions.push({ text: used ? 'Overwrite preset' : 'Save preset', press: () => {
      this.name = preset?.name ?? ''
      this.mode = 'name'
    } })
    if (used) actions.push({ text: 'Delete preset', press: () => { this.mode = 'delete' } })
    actions.push({ text: 'Back to setup', press: () => this.exit() })
    return {
      title: 'Battle presets', readout: preset ? summary(preset.battle) : 'Current setup · ' + summary(this.draft),
      labels: ['On this device', 'Slot ' + slot.number], entries, actions,
      tip: !slot.saved ? 'Storage unavailable. Changes to this slot last for this session only.'
        : slot.damaged ? 'This preset could not be read. You can overwrite it or delete it.'
        : block || (preset ? 'Play immediately or load this setup to make changes.' : 'Save the current setup in the selected slot.'),
    }
  }
}
