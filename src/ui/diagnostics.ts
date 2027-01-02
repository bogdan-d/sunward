import { body, isBodyId } from '../data/bodies.ts'
import { MAX_SAMPLES, REPORT as key, type Recorder, type Recording, type Sample } from '../view/recorder.ts'
import { results as stops } from '../view/headset-tour.ts'
import { h } from './dom.ts'
import './diagnostics.css'

let last: Recording | undefined
let stored = true

function load() {
  try {
    const report: Recording | null = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (report?.version !== 1 || !Number.isFinite(report.p95Ms) || !Array.isArray(report.samples) || !report.samples.length || report.samples.length > MAX_SAMPLES) return
    if (report.samples.every(s => s && typeof s.scene === 'string' && typeof s.body === 'string' && s.frames > 0 && s.seconds > 0
      && [s.fps, s.frames, s.seconds, s.late, s.workMs, s.scale, s.minScale, s.targetHz, s.worstMs].every(Number.isFinite))) return report
  } catch { stored = false }
}

function name(s: Sample) {
  const who = isBodyId(s.body) ? body(s.body).name : ''
  return who ? s.scene + ' · ' + who : s.scene
}

const time = (s: number) => s < 1 ? '<1 s' : s < 60 ? Math.floor(s) + ' s' : Math.floor(s / 60) + 'm ' + String(Math.floor(s % 60)).padStart(2, '0') + 's'
const fixed = (x: number) => x.toFixed(1)
const pct = (x: number) => Math.round(x) + '%'

function graph(samples: Sample[], seconds: number) {
  const graph = h('canvas', { width: 1200, height: 224, attr: { 'aria-label': 'Frame rate relative to target and render scale over time' } })
  const slider = h('input', { type: 'range', min: '0', max: String(seconds), step: 'any', attr: { 'aria-label': 'Inspect recorded time' } })
  const reading = h('output')
  const c = graph.getContext('2d')!
  const w = graph.width, height = graph.height
  const ends: number[] = []
  let elapsed = 0, worst = 0
  for (const [i, s] of samples.entries()) {
    ends.push(elapsed += s.seconds)
    if (s.worstMs > samples[worst]!.worstMs) worst = i
  }
  function show(at: number) {
    const index = ends.findIndex(end => end >= at)
    const s = samples[index < 0 ? samples.length - 1 : index]!
    slider.value = String(at)
    reading.textContent = time(at) + '   ·   ' + name(s) + '   ·   ' + fixed(s.fps) + ' / ' + s.targetHz + ' fps   ·   ' + pct(s.scale)
      + ' scale   ·   ' + fixed(s.workMs) + ' ms app   ·   ' + fixed(s.worstMs) + ' ms longest frame   ·   ' + s.draws + ' draws'
    c.clearRect(0, 0, w, height)
    const y = (v: number) => height - 12 - (height - 24) * Math.min(v, 1)
    c.fillStyle = '#294052'
    for (const v of [0, 0.5, 1]) c.fillRect(0, y(v), w, 2)
    const plot = (value: (s: Sample) => number, color: string) => {
      c.beginPath()
      for (const [i, row] of samples.entries()) {
        const top = y(value(row))
        c.lineTo((ends[i - 1] ?? 0) / seconds * w, top)
        c.lineTo(ends[i]! / seconds * w, top)
      }
      c.lineWidth = 4
      c.strokeStyle = color
      c.stroke()
    }
    plot(s => s.fps / s.targetHz, '#83dffc')
    c.setLineDash([14, 8])
    plot(s => s.scale / 100, '#ffc287')
    c.setLineDash([])
    c.fillStyle = '#fff'
    c.fillRect(w * at / seconds - 1, 0, 2, height)
  }
  slider.oninput = () => show(slider.valueAsNumber)
  graph.onclick = e => show(seconds * e.offsetX / graph.clientWidth)
  show(ends[worst]! - samples[worst]!.seconds / 2)
  return h('section', { class: 'vr-graph' },
    h('div', {}, h('span', {}, 'Frame rate vs target'), h('span', {}, 'Render scale'), h('small', {}, '0–100%')),
    graph, slider, reading)
}

const button = (text: string, click: () => void) => h('button', { type: 'button', on: { click } }, text)

function results(report: Recording, clear: () => void) {
  const { samples } = report
  const phases = new Map<string, { frames: number; seconds: number; late: number; scale: number; work: number }>()
  let frames = 0, seconds = 0, late = 0, scale = 0, worst = samples[0]!, smallest = worst
  for (const s of samples) {
    const phase = name(s)
    const part = phases.get(phase) ?? { frames: 0, seconds: 0, late: 0, scale: 0, work: 0 }
    frames += s.frames
    seconds += s.seconds
    late += s.late
    scale += s.scale * s.frames
    part.frames += s.frames
    part.seconds += s.seconds
    part.late += s.late
    part.scale += s.scale * s.frames
    part.work += s.workMs * s.frames
    phases.set(phase, part)
    if (s.worstMs > worst.worstMs) worst = s
    if (s.minScale < smallest.minScale) smallest = s
  }
  const metrics = [
    ['Average FPS', fixed(frames / seconds)], ['Average scale', pct(scale / frames)],
    ['Frame time (p95)', (report.p95Ms >= 1000 ? '≥' : '') + report.p95Ms + ' ms'], ['Late frames', fixed(late * 100 / frames) + '%'],
  ]
  const detail = 'Longest frame ' + fixed(worst.worstMs) + ' ms during ' + name(worst) + '. Lowest scale ' + pct(smallest.minScale) +
    ' during ' + name(smallest) + ' (' + smallest.eyeWidth + ' × ' + smallest.eyeHeight + ' per eye).'
  const rows = [...phases].sort((a, b) => b[1].late - a[1].late || b[1].seconds - a[1].seconds)
    .map(([phase, s]) => [phase, time(s.seconds), fixed(s.frames / s.seconds), pct(s.scale / s.frames), fixed(s.work / s.frames), String(s.late)])
  const headings = ['Activity', 'Time', 'FPS', 'Scale', 'App ms', 'Late']
  const seen = stops(report), stopHeads = ['Scene', 'Result', 'FPS', 'Scale', 'Late', 'Longest', 'Arriving', 'You said']
  const stopRows = seen.map(s => s.verdict ? [s.stop, s.verdict, fixed(s.fps), pct(s.scale), fixed(s.late) + '%', Math.round(s.longest) + ' ms', Math.round(s.arriving) + ' ms', s.answer]
    : [s.stop, '–', '–', '–', '–', '–', '–', s.answer])
  const title = report.mode + ' · ' + time(seconds) + ' · ' + frames.toLocaleString('en') + ' frames'
  const table = (heads: string[], rows: string[][]) => h('div', { class: seen.length ? 'vr-table vr-stops' : 'vr-table' }, h('table', {},
    h('thead', {}, h('tr', {}, ...heads.map(t => h('th', {}, t)))),
    h('tbody', {}, ...rows.map(row => h('tr', {}, ...row.map(t => h('td', {}, t)))))))
  const summary = ['Sunward · ' + title, ...metrics.map(m => m.join(' ')), detail, ...(seen.length ? [[stopHeads, ...stopRows].map(r => r.join(' | ')).join('\n')]
    : [headings.join(' | '), ...rows.map(r => r.join(' | '))])].join('\n')
  const feedback = h('p', { attr: { role: 'status' } })
  const copy = button('Copy summary', async () => {
    try { await navigator.clipboard.writeText(summary); feedback.textContent = 'Summary copied.' }
    catch {
      const field = h('textarea', { value: summary, readOnly: true, attr: { 'aria-label': 'Select and copy this summary' } })
      feedback.replaceChildren(field)
      field.select()
    }
  })
  const share = 'share' in navigator ? [button('Share', () => void navigator.share({ title: 'Sunward VR report', text: summary }).catch(() => {}))] : []
  const download = button('Export JSON', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(report)], { type: 'application/json' }))
    h('a', { href: url, download: 'sunward-vr.json' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  })
  return h('div', {},
    h('p', {}, title + ' · ' + new Date(report.started).toLocaleString()),
    h('dl', {}, ...metrics.map(([label, value]) => h('div', {}, h('dt', {}, label!), h('dd', {}, value!)))),
    h('p', {}, detail), ...(seen.length ? [table(stopHeads, stopRows)] : []), graph(samples, seconds),
    ...(seen.length ? [] : [table(headings, rows)]),
    h('p', {}, '95% of frames take at most p95. Late means over 1½ refresh intervals. App time measures CPU work through submission. Scale compares eye height to the session maximum. ' +
      (report.assumedRate ? 'Used 72 Hz when the headset did not report its refresh rate. ' : '') +
      (report.full ? 'Recording reached the sample limit. ' : '') +
      (report.interruptions ? 'Pauses and tracking gaps excluded.' : '')),
    h('footer', {}, copy, ...share, download, button('Delete report', clear)), feedback)
}

export function showReport(recorder: Recorder, fresh?: Recording, tour?: () => void) {
  if (fresh) {
    last = fresh
    try { localStorage.setItem(key, JSON.stringify(fresh)); stored = true }
    catch { stored = false }
  } else last ??= load()
  const box = h('input', { type: 'checkbox', checked: recorder.armed })
  box.onchange = () => recorder.armed = box.checked
  const sheet = h('section', { class: 'sheet diagnostics', attr: { popover: 'auto', role: 'dialog', 'aria-label': 'VR diagnostics' } })
  function render() {
    sheet.replaceChildren(
      h('header', {}, h('h2', {}, 'VR diagnostics'), button('Close', () => sheet.hidePopover())),
      ...(tour ? [h('p', {}, 'The headset tour visits the heaviest scenes, measures each and asks how it looked. It takes about twelve minutes.'),
        h('div', { class: 'vr-tour' }, button('Start the headset tour', () => { sheet.hidePopover(); tour() }))] : []),
      h('label', {}, box, 'Record next headset session'),
      h('p', {}, 'Start or pause in VR under View or Seat. Leave VR to review your flight. ' +
        (stored ? 'Only the latest report stays in this browser.' : 'Storage unavailable. Export before closing this tab.')),
      ...(last ? [results(last, () => {
        last = undefined
        try { localStorage.removeItem(key) } catch { stored = false }
        render()
      })] : []))
  }
  render()
  sheet.ontoggle = () => { if (!sheet.matches(':popover-open')) sheet.remove() }
  document.body.append(sheet)
  sheet.showPopover()
}
