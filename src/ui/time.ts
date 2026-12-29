import type { App } from '../app.ts'
import { EARLIEST, GEARS, LATEST, TOP_GEAR, utToDate } from '../sim/clock.ts'
import { day, h } from './dom.ts'

const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
/** "2026-12-26T18:30" in local time, as date fields want it */
const local = (d: Date) => new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

const PLAY = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3.6v12.8L16.4 10z"/></svg>'
const PAUSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 4h3v12h-3zM11.5 4h3v12h-3z"/></svg>'

/** The date, and a lever that runs time forwards or backwards. */
export function time(app: App) {
  const { clock } = app
  const date = h('span', { class: 'day' }), clockText = h('span', { class: 'hour' })
  const picker = h('input', { type: 'datetime-local', attr: { 'aria-label': 'Date and time', min: local(utToDate(EARLIEST)), max: local(utToDate(LATEST)), tabindex: '-1', 'aria-hidden': 'true' } })
  const now = h('button', { class: 'date', title: 'Go to a date', on: { click: () => { picker.value = local(utToDate(clock.ut)); picker.showPicker() } } }, date, ' ', clockText)
  picker.onchange = () => { if (picker.value) void app.goTo(new Date(picker.value)) }

  const play = h('button', { class: 'play', on: { click: () => app.pause() } })
  const lever = h('input', { type: 'range', min: String(-TOP_GEAR), max: String(TOP_GEAR), step: '1', attr: { 'aria-label': 'Speed of time' } })
  lever.oninput = () => {
    clock.paused = false
    clock.gear = lever.valueAsNumber
  }
  // notches, longer at the middle where time runs as it does for us
  const notches = h('div', { class: 'notches', attr: { 'aria-hidden': 'true' } }, ...Array.from({ length: 2 * TOP_GEAR + 1 }, (_, i) => h('i', { class: i === TOP_GEAR ? 'middle' : '' })))
  const speed = h('p', { class: 'speed' })
  const seek = h('input', { class: 'seek', type: 'range', min: '0', step: '0.01', attr: { 'aria-label': 'Encounter time' } })
  seek.oninput = () => app.encounter?.clock.seek(seek.valueAsNumber)
  const counter = h('span')
  const adjust = h('div', { class: 'playback' },
    h('button', { on: { click: () => app.shift(-1) } }, 'Slower'), counter,
    h('button', { on: { click: () => app.shift(1) } }, 'Faster'))
  const back = h('button', { class: 'back', on: { click: () => void app.backToNow() } }, 'Back to now')
  const arrival = h('p', { class: 'spoken', attr: { role: 'status' } })
  const element = h('section', { class: 'time', attr: { 'aria-label': 'Time' } }, arrival, h('div', { class: 'when' }, now, picker), adjust, h('div', { class: 'drive' }, play, h('div', { class: 'lever' }, notches, lever, seek)), h('div', { class: 'below' }, speed, back))

  let shown = '', travelling = false
  return {
    element,
    tick() {
      if (app.encounter) {
        const { clock } = app.encounter
        if (seek.max !== String(clock.duration)) seek.max = String(clock.duration)
        seek.valueAsNumber = clock.seconds
        if (counter.textContent !== clock.status) counter.textContent = clock.status
        if (shown !== 'visit' + clock.paused) {
          shown = 'visit' + clock.paused
          play.innerHTML = clock.paused ? PLAY : PAUSE
          play.setAttribute('aria-label', clock.paused ? 'Play' : 'Pause')
        }
        return
      }
      const d = utToDate(clock.ut)
      const text = day(d)
      if (date.textContent !== text) date.textContent = text
      const t = hour.format(d)
      // at more than a day per second the hours are a blur
      const fast = Math.abs(clock.gear) > 4 && !clock.paused
      clockText.textContent = fast ? '' : t
      const state = `${app.slow}|${app.editing}|${clock.gear}|${clock.paused}|${clock.live}|${clock.travelling}|${clock.ended}|${app.findingEvent}`
      if (state === shown) return
      shown = state
      if (travelling && !clock.travelling) arrival.textContent = text
      travelling = clock.travelling
      lever.valueAsNumber = clock.gear
      element.style.setProperty('--gear', String(clock.gear / TOP_GEAR))
      play.innerHTML = clock.paused ? PLAY : PAUSE
      play.setAttribute('aria-label', clock.paused ? 'Play' : 'Pause')
      const { name } = GEARS[Math.abs(clock.gear)]!
      speed.textContent = app.findingEvent ? 'Seeking event' : app.editing && !clock.paused ? 'Time held while editing' : clock.travelling ? 'Travelling' : clock.ended ? 'The calendar ends here' : clock.paused ? 'Paused' : clock.gear < 0 ? `${name}, backwards` : name
      if (app.slow && !app.editing && !clock.paused) speed.textContent += ' · ¼×'
      lever.setAttribute('aria-valuetext', speed.textContent)
      back.hidden = clock.live
    },
  }
}
