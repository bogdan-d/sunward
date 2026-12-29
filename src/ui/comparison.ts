import type { App } from '../app.ts'
import { liveReading, METRICS, outcomes, recordedReading, sameObject, type Metric, type Reading } from '../sim/compare.ts'
import type { Frame, Recording } from '../sim/history.ts'
import { distance, h } from './dom.ts'

const value = (x?: number) => x == null ? '—' : String(+x.toPrecision(6))
const option = (id: number) => h('option', { value: String(id) }, 'Run ' + id)
const source = () => h('option', { value: 'sky' }, 'Unchanged sky')

/** The graph uses the actual sample dates. Missing worlds leave gaps and paused changes are vertical steps. */
function plot(canvas: HTMLCanvasElement, r: Recording, subject: Reading, metric: Metric, ut: number, elapsed: (days: number) => string, cache: WeakMap<Frame, number | undefined>) {
  let min = Infinity, max = -Infinity, start = 0, end = 0
  function series(frames: Frame[]) {
    return frames.map((f) => {
      const t = f.ut - r.start
      start = Math.min(start, t)
      end = Math.max(end, t)
      if (!cache.has(f)) {
        const reading = recordedReading(f, subject.body.id)
        cache.set(f, reading && sameObject(reading.body, subject.body) ? reading[metric] : undefined)
      }
      const y = cache.get(f)
      if (y == null) return
      min = Math.min(min, y)
      max = Math.max(max, y)
      return { t, y }
    })
  }
  const current = series(r.frames), other = r.comparisonFrames && series(r.comparisonFrames)
  canvas.hidden = min === Infinity || start === end
  if (canvas.hidden) return
  const ink = canvas.getContext('2d')!
  ink.setTransform(2, 0, 0, 2, 0, 0)
  ink.clearRect(0, 0, 300, 128)
  ink.font = '14px "Ysabeau Office Variable", sans-serif'
  const left = Math.max(ink.measureText(value(min)).width, ink.measureText(value(max)).width) + 10
  const x = (t: number) => left + (296 - left) * (t - start) / (end - start)
  const y = (v: number) => max === min ? 55 : 97 - 84 * (v - min) / (max - min)
  ink.fillStyle = '#b7b3af'
  ink.textAlign = 'right'
  ink.fillText(value(max), left - 7, y(max) + 4)
  if (min !== max) ink.fillText(value(min), left - 7, y(min) + 4)
  ink.fillText(elapsed(end), 296, 122)
  ink.textAlign = 'left'
  ink.fillText(elapsed(start), left, 122)
  ink.fillStyle = '#ffffff22'
  for (const height of [13, 55, 97]) ink.fillRect(left, height, 296 - left, 0.8)
  ink.fillStyle = '#ffffff88'
  ink.fillRect(x(ut - r.start), 10, 1, 90)
  const draw = (points: ReturnType<typeof series>, colour: string) => {
    ink.beginPath()
    ink.strokeStyle = colour
    ink.lineWidth = 1.65
    let gap = true
    for (const p of points) {
      if (!p) { gap = true; continue }
      if (gap) ink.moveTo(x(p.t), y(p.y))
      else ink.lineTo(x(p.t), y(p.y))
      gap = false
    }
    ink.stroke()
  }
  if (other) draw(other, '#bc9aff')
  draw(current, '#ffc287')
  canvas.setAttribute('aria-label', `${subject.body.name} · ${METRICS[metric]} · ${value(min)} to ${value(max)}`)
}

export function comparison(app: App, elapsed: (days: number) => string) {
  const active = h('select', { attr: { 'aria-label': 'Active run' } })
  const against = h('select', { attr: { 'aria-label': 'Compare with' } })
  const metric = h('select', { attr: { 'aria-label': 'Measurement' } }, ...Object.entries(METRICS).map(([key, text]) => h('option', { value: key }, text)))
  const fork = h('button', { type: 'button', on: { click: () => app.branch() } }, 'Branch here')
  const readout = h('div', { class: 'compare-values' }), note = h('p', { class: 'explain' })
  const canvas = h('canvas', { width: 600, height: 256, hidden: true, attr: { role: 'img' } })
  const heading = h('summary', {}, 'Compare runs')
  const details = h('details', {}, heading,
    h('label', {}, 'Compare with', against), h('label', {}, 'Measure', metric),
    readout, canvas, note)
  const report = h('div', { class: 'explain' })
  const summary = h('details', {}, h('summary', {}, 'Run summary'), report)
  const element = h('div', { class: 'comparison' }, h('div', { class: 'run-select' }, active, fork), details, summary)
  let id = 0, refreshed = -Infinity, version = -1, plotted = '', cacheKey = ''
  let cache = new WeakMap<Frame, number | undefined>()
  active.onchange = () => app.switchRun(Number(active.value))
  against.onchange = () => {
    app.history!.comparison = against.value === 'sky' ? 'sky' : Number(against.value) || null
    refreshed = -Infinity
    app.onChange()
  }
  metric.onchange = details.ontoggle = () => { refreshed = -Infinity; plotted = '' }
  function reset() {
    details.open = summary.open = false
    version = -1
    id = 0
    plotted = ''
  }
  function tick(r: Recording) {
    if (r.run !== id) {
      id = r.run
      active.replaceChildren(...r.runIds.map(option))
      active.value = String(r.run)
      active.disabled = !r.branches.size
      against.replaceChildren(h('option', { value: '' }, 'Off'), source(), ...r.runIds.filter((n) => n !== r.run).map(option))
      refreshed = -Infinity
    }
    if (summary.open && version !== r.eventsVersion) {
      version = r.eventsVersion
      const rows = Object.entries(outcomes(r.frames)).filter(([, names]) => names.size)
      report.replaceChildren(...rows.map(([label, names]) => h('p', {}, h('strong', {}, label + ' · '), Array.from(names).join(', '))))
      if (!rows.length) report.textContent = 'No changes in membership or captures recorded.'
    }
    const selected = String(r.comparison ?? '')
    if (against.value !== selected) against.value = selected
    if (!details.open || performance.now() - refreshed < 200) return
    refreshed = performance.now()
    const comparison = app.stage.observations.comparison
    const focus = app.wide ? 'earth' : app.focus
    if (r.comparison && (!comparison || comparison.id !== focus || comparison.run !== r.run || comparison.source !== r.comparison)) return
    const signature = [id, r.comparison, focus, r.cursor, r.last, app.world.ut, r.eventsVersion, metric.value].join('|')
    if (signature === plotted) return
    const a = r.comparison ? comparison?.active : liveReading(app.world, focus)
    const b = r.comparison ? comparison?.other : undefined
    const key = metric.value as Metric
    const subject = a ?? b
    const label = subject?.body.name ?? app.world.get(focus).body.name
    readout.replaceChildren(h('strong', {}, label), h('span', {}, `Run ${r.run} · ${value(a?.[key])}`))
    if (r.comparison) readout.append(h('span', {}, `${r.comparisonName} · ${value(b?.[key])}`))
    if (subject) {
      const selection = [subject.body.id, subject.body.name, subject.body.template, key].join('|')
      if (selection !== cacheKey) {
        cacheKey = selection
        cache = new WeakMap()
      }
      plot(canvas, r, subject, key, app.world.ut, elapsed, cache)
    }
    else canvas.hidden = true
    const separation = a && b ? distance(a.position.distanceTo(b.position)) + ' apart. ' : ''
    note.textContent = r.comparison && comparison?.message ? comparison.message : separation + (r.comparison === 'sky'
      ? 'Violet marks the unmodified system at this date. Only recorded runs have graphs.'
      : r.comparison ? 'Violet marks the comparison path. The vertical line shows the current time.'
      : 'Select a world to graph it. The overview follows Earth.')
    if (!r.comparison || comparison?.ut === app.world.ut) plotted = signature
  }
  return { element, tick, reset }
}
