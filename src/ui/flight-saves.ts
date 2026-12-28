import type { App } from '../app.ts'
import { saveBlock, saveFlight } from '../sim/flight-save.ts'
import { h, mark } from './dom.ts'

const key = (i: number) => 'sunward-flight-' + i
const commands = ['Save flight', 'Load flight', 'Delete save'] as const
const unavailable = 'Browser storage unavailable. Check your storage permissions or free some space.'

/** Shared by the flat and headset menus. Storage is touched only on opening or using a slot. */
export class FlightSaves {
  readonly slots = [1, 2, 3].map(n => ({ n, title: '', time: '', used: false }))
  selected = 0
  busy = false
  private confirm = ''
  private message = ''

  constructor(private readonly app: App) {}

  get current() { return this.slots[this.selected]! }
  get note() { return this.message || (this.app.ship && saveBlock(this.app.ship)) || 'On this device only. Loading replaces this flight and opens paused.' }

  open(i = this.selected) {
    if (this.busy) return
    this.selected = i
    this.confirm = this.message = ''
    try {
      for (const slot of this.slots) {
        const raw = localStorage.getItem(key(slot.n))
        slot.used = raw !== null
        slot.title = raw ? 'Unreadable' : 'Empty'
        slot.time = ''
        if (raw) try {
          const value = JSON.parse(raw)
          if (value?.version === 1 && typeof value.title === 'string' && Number.isFinite(value.saved)) {
            slot.title = value.title.slice(0, 60)
            slot.time = new Date(value.saved).toLocaleString()
          }
        } catch { /* Leave a damaged slot available for deletion. */ }
      }
    } catch { this.message = unavailable }
  }

  get actions() {
    return commands.map((name, i) => ({
      text: name === this.confirm ? (i ? 'Confirm delete' : 'Confirm overwrite') : name,
      disabled: this.busy || (i === 0 ? !this.app.ship || !!saveBlock(this.app.ship) : !this.current.used),
      press: () => void this.run(name),
    }))
  }

  private async run(name: typeof commands[number]) {
    const { ship } = this.app
    if (this.busy || !ship) return
    const id = key(this.current.n)
    try {
      const raw = localStorage.getItem(id)
      if (name !== 'Load flight' && raw !== null && this.confirm !== name) {
        this.confirm = name
        this.message = name === 'Save flight' ? 'Replace the selected save?' : 'Delete the selected save?'
        return
      }
      this.confirm = ''
      if (name === 'Load flight') {
        if (raw === null) return this.open()
        this.busy = true
        this.message = 'Restoring flight…'
        try {
          this.message = await this.app.loadFlight(JSON.parse(raw)) ? 'Flight restored. Resume when ready.' : ''
        } catch { this.message = 'Could not load this save or its terrain. Current flight kept.' }
        finally { this.busy = false }
      } else {
        if (name === 'Save flight') {
          if (saveBlock(ship)) { this.message = saveBlock(ship); return }
          localStorage.setItem(id, JSON.stringify(saveFlight(ship)))
        } else localStorage.removeItem(id)
        this.open()
        this.message = name === 'Save flight' ? 'Flight saved on this device.' : 'Save deleted.'
      }
    } catch { this.message = unavailable }
  }
}

export function saveMenu(files: FlightSaves) {
  const title = h('output', { attr: { role: 'status' } })
  const slots = files.slots.map((_, i) => h('button', { on: { click: () => files.open(i) } }))
  const actions = commands.map((name, i) => h('button', { on: { click: () => files.actions[i]!.press() } }, name))
  const note = h('p', { attr: { role: 'status' } })
  const element = h('aside', { class: 'helm orders', hidden: true, attr: { 'aria-label': 'Saved flights' } },
    h('fieldset', {}, h('legend', {}, 'Saved flights'), ...slots), title,
    h('fieldset', {}, h('legend', {}, 'Selected slot'), ...actions), note)
  function tick() {
    if (element.hidden) return
    files.slots.forEach(({ n, title }, i) => {
      const b = slots[i]!, label = n + '   ·   ' + title
      if (b.textContent !== label) b.textContent = label
      mark(b, files.selected === i)
      if (b.disabled !== files.busy) b.disabled = files.busy
    })
    files.actions.forEach(({ text, disabled }, i) => {
      const b = actions[i]!
      if (b.disabled !== disabled) b.disabled = disabled
      if (b.textContent !== text) b.textContent = text
    })
    if (title.value !== files.current.time) title.value = files.current.time
    if (note.textContent !== files.note) note.textContent = files.note
  }
  return { element, tick }
}
