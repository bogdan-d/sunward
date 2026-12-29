import type { App } from '../app.ts'
import type { Recording } from '../sim/history.ts'
import type { Sandbox } from '../sim/sandbox.ts'
import type { World } from '../sim/world.ts'
import { recoilReport } from './stellar.ts'
import { SOLAR_GM } from '../sim/experiment.ts'
import { OVERLAYS } from '../view/observations.ts'
import { duration, h, mark } from './dom.ts'
import { comparison } from './comparison.ts'

export function elapsed(days: number) {
  const s = Math.abs(days) * 86400
  if (s < 0.001) return 'Start'
  const sign = days < 0 ? '−' : '+'
  return sign + (s < 60 ? +s.toPrecision(3) + ' s' : s < 3600 ? Math.floor(s / 60) + 'm ' + Math.floor(s % 60) + 's'
    : s < 86400 ? Math.floor(s / 3600) + 'h ' + Math.floor(s / 60 % 60) + 'm'
    : Math.floor(s / 86400) + 'd ' + String(Math.floor(s / 3600 % 24)).padStart(2, '0') + ':' + String(Math.floor(s / 60 % 60)).padStart(2, '0'))
}

/** Keep numerical readouts legible without repainting a headset panel every frame. */
export function orbitMonitor() {
  let last: Sandbox | null = null, next = 0, lines: string[] = []
  const fraction = (value: number) => value === 0 ? '0' : value.toExponential(1).replace('-', '−')
  return (world: World) => {
    const sim = world.sandbox
    if (sim === last && performance.now() < next) return lines
    last = sim
    next = performance.now() + 250
    const pair = recoilReport(world)
    if (pair) return lines = [pair.status, pair.speed.toFixed(1) + ' km/s', 'Escape at ' + pair.orbit.escape.toFixed(1) + ' km/s']
    const binary = sim?.binary
    if (binary) {
      const { donor, receiver, fill, period, flowing } = binary
      const moved = -(donor.stellar?.exchange ?? 0) / SOLAR_GM
      return lines = [
        flowing ? `${donor.name} → ${receiver.name}` : 'No transfer',
        `Roche lobe ${(100 * fill).toFixed(1)}%`,
        `${Math.max(0, moved).toFixed(4)} M☉ moved`,
        `${(period / 3600).toFixed(2)} h orbit`,
      ]
    }
    const drift = sim?.drift
    return lines = drift ? [
      drift.years.toFixed(2) + ' yr',
      'Δ energy ' + fraction(drift.energy),
      'Δ angular momentum ' + fraction(drift.angular),
    ] : sim?.baseline ? ['Replay · Pause for measured changes'] : []
  }
}

const button = (text: string, click: () => void, label?: string) => h('button', { type: 'button', on: { click }, attr: label ? { 'aria-label': label, title: label } : {} }, text)

/** The rail is indexed by recorded samples, so two edits on a paused date can be inspected separately. */
export function timeline(app: App) {
  const { observations } = app.stage
  const toggle = button('Timeline', () => { panel.hidden = !panel.hidden; update() })
  const stamp = h('span'), status = h('span')
  const progress = h('input', { type: 'range', min: '0', max: '0', step: '1', attr: { 'aria-label': 'Experiment history' } })
  const marks = h('div', { class: 'event-marks' })
  const rail = h('div', { class: 'rail' }, marks, progress)
  const seek = (i: number) => { app.seek(i); tick() }
  progress.oninput = () => seek(progress.valueAsNumber)
  const previous = button('‹', () => seek(app.history!.cursor - 1), 'Previous sample')
  const next = button('›', () => seek(app.history!.cursor + 1), 'Next sample')
  const play = button('Play', () => { app.pause(); tick() })
  const slow = button('¼×', () => { app.slow = !app.slow; tick() }, 'Quarter speed')
  const restart = button('Restart', () => seek(app.history!.setup))
  const latest = button('Latest', () => seek(app.history!.last))
  const runs = comparison(app, elapsed)
  const eventList = h('ol')
  const events = h('summary')
  const eventPanel = h('details', { open: true }, events, eventList)
  const forecast = h('p', { class: 'explain' })
  const options = Object.entries(OVERLAYS).map(([name, text]) => {
    const key = name as keyof typeof OVERLAYS
    const input = h('input', { type: 'checkbox', checked: observations.show[key] })
    input.onchange = () => { observations.show[key] = input.checked; tick() }
    return { key, input, label: h('label', { class: key }, input, text) }
  })
  const display = h('details', {}, h('summary', {}, 'Paths and vectors'),
    h('div', { class: 'layers-switches' }, ...options.map((o) => o.label)),
    h('p', { class: 'explain' }, 'Select a world to isolate it. Arrows show directions. Original orbits use the starting date.'), forecast)
  const panel = h('section', { class: 'timeline', hidden: true, attr: { 'aria-label': 'Experiment timeline' } },
    h('div', { class: 'stamp' }, stamp, status), rail,
    h('div', { class: 'transport' }, previous, play, next, slow, restart, latest),
    runs.element, display, eventPanel)
  panel.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); panel.hidden = true; update(); toggle.focus() }
  }
  let source: Recording | null = null, version = -1, lastCursor = -1
  let entries: { index: number; el: HTMLButtonElement; dot: HTMLElement; watch?: HTMLButtonElement }[] = []
  function update() {
    if (source !== app.history) {
      runs.reset()
      source = app.history
      panel.hidden = true
      version = -1
    }
    toggle.setAttribute('aria-expanded', String(!panel.hidden))
    tick()
  }

  function tick() {
    const r = app.history
    if (!r || app.aiming || panel.hidden) return
    const text = elapsed(app.world.ut - r.start)
    if (stamp.textContent !== text) {
      stamp.textContent = text
      progress.setAttribute('aria-valuetext', text)
    }
    const mode = r.live ? (app.clock.paused ? 'Paused' : 'Recording') : 'Replay · ' + elapsed(r.end - r.start)
    if (status.textContent !== mode) status.textContent = mode
    const action = app.clock.paused ? 'Play' : 'Pause'
    if (play.textContent !== action) play.textContent = action
    slow.setAttribute('aria-pressed', String(app.slow))
    previous.disabled = !r.cursor
    next.disabled = latest.disabled = r.live
    runs.tick(r)
    for (const { key, input } of options) input.checked = observations.show[key]
    forecast.hidden = !observations.show.forecast
    const delta = observations.forecastSeconds
    const prediction = observations.focus === app.world.sandbox?.centreId ? 'Select an orbiting body or the whole system for a prediction.'
      : delta ? `Prediction spans ${duration(delta)}. Stops at the first impact or breakup and assumes no further edits.` : 'Calculating the next pass…'
    if (!forecast.hidden && forecast.textContent !== prediction) forecast.textContent = prediction
    if (version !== r.eventsVersion) {
      version = r.eventsVersion
      entries = []
      r.frames.forEach(({ ut, events }, index) => {
        for (const e of events) {
          const el = button('', () => { app.seek(index, e.focus); tick() })
          el.append(h('time', {}, elapsed(ut - r.start)), h('span', {}, e.text))
          const dot = h('i', { class: e.kind })
          const watch = e.contact ? button('Watch impact', () => void app.watchImpact(index)) : undefined
          entries.push({ index, el, dot, watch })
        }
      })
      events.textContent = entries.length === 1 ? '1 event' : entries.length + ' events'
      eventList.replaceChildren(...entries.slice().reverse().map(({ el, watch }) => h('li', {}, el, watch ?? null)))
      marks.replaceChildren(...entries.map(({ dot }) => dot))
      lastCursor = -1
    }
    if (lastCursor !== r.cursor) {
      lastCursor = r.cursor
      progress.max = String(r.last)
      progress.valueAsNumber = r.cursor
      rail.style.setProperty('--played', (100 * r.cursor / Math.max(1, r.last)) + '%')
      const current = entries.findLast((e) => e.index <= r.cursor)
      for (const { index, dot, el } of entries) {
        dot.style.left = 100 * index / Math.max(1, r.last) + '%'
        mark(el, index === current?.index)
      }
    }
  }
  return { toggle, panel, tick, update }
}
