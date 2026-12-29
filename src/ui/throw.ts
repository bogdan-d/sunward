import { Vector3 } from 'three'
import type { App } from '../app.ts'
import { called, type BodyId } from '../data/bodies.ts'
import { isHole, templateOf } from '../sim/experiment.ts'
import { experiment } from './experiment.ts'
import { orbitMonitor, timeline } from './timeline.ts'
import { colorOf } from '../data/looks.ts'
import { utToDate } from '../sim/clock.ts'
import type { Sandbox } from '../sim/sandbox.ts'
import { day, FINGERS, h, number } from './dom.ts'

/** km/s for each pixel of drag, and the most a drag can give */
const PULL = 0.15
export const FASTEST = 75

/** Choose something, press to place it, drag to throw it, and see where gravity will take it before letting go. */
export function thrower(app: App) {
  const { sheet, configure, change } = experiment(app)

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('aria-hidden', 'true')
  const make = (tag: string, cls: string) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    el.setAttribute('class', cls)
    svg.append(el)
    return el
  }
  const [path, arrow, dot] = [make('polyline', 'path'), make('line', 'arrow'), make('circle', 'dot')]
  dot.setAttribute('r', '5')
  const speed = h('span', { class: 'pace' })
  const help = h('p', { class: 'help', attr: { role: 'status' } })
  const preset = h('button', { on: { click: () => {
    if (app.canExplodeStar) app.nearbySupernova()
    else if (app.canSkimEarth) app.skimEarth()
    else app.disruptSun()
  } } })
  const cancel = h('button', { on: { click: () => void app.aim(null) } }, 'Never mind')
  const field = h('div', { class: 'field' })
  field.append(svg)
  const aim = h('div', { class: 'aim', hidden: true }, field, speed, h('div', { class: 'note' }, help, preset, cancel))

  let trial: Sandbox | null = null
  let start: { finger: number; x: number; y: number; at: Vector3 } | null = null
  let velocity = new Vector3()

  function drag(x: number, y: number) {
    if (!start || !trial || !app.aiming) return
    const pixels = Math.hypot(x - start.x, y - start.y)
    const kms = Math.min(FASTEST, Math.max(0, pixels - 6) * PULL)
    velocity = app.stage.onPlane(x, y, new Vector3()).sub(start.at)
    velocity = kms > 0 ? velocity.setLength(kms) : velocity.set(0, 0, 0)
    const moving = app.tool === 'move', pushing = app.tool === 'push'
    const at = pushing ? app.world.get(app.aiming).position : moving ? app.stage.onPlane(x, y, new Vector3()) : start.at
    const initial = pushing ? app.world.velocity(app.aiming).add(velocity) : moving ? app.world.velocity(app.aiming) : velocity
    const future = app.aiming === trial.centreId ? [] : trial.predict(app.aiming, at, initial, undefined, app.draft!)
    if (moving) {
      dot.setAttribute('cx', String(x))
      dot.setAttribute('cy', String(y))
    }
    path.setAttribute('points', future.map((p) => app.stage.toScreen(p)).filter((p) => p !== null).map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' '))
    for (const [k, v] of [['x1', start.x], ['y1', start.y], ['x2', x], ['y2', y]] as const) arrow.setAttribute(k, String(v))
    speed.textContent = moving ? 'Keep velocity' : kms ? `${pushing ? 'Δ ' : ''}${number(velocity.length())} km/s` : pushing ? 'No push' : 'At rest'
    speed.style.transform = `translate(${Math.min(x + 16, innerWidth - 84)}px, ${y + 14}px)`
  }
  field.addEventListener('pointerdown', (e) => {
    if (!app.aiming || app.stage.rig.flying || start || e.button !== 0) return
    field.setPointerCapture(e.pointerId)
    trial = app.rehearsal()
    start = { finger: e.pointerId, x: e.clientX, y: e.clientY, at: app.stage.onPlane(e.clientX, e.clientY, new Vector3()) }
    dot.setAttribute('cx', String(e.clientX))
    dot.setAttribute('cy', String(e.clientY))
    aim.toggleAttribute('data-drawn', true)
    drag(e.clientX, e.clientY)
  })
  field.addEventListener('pointermove', (e) => { if (e.pointerId === start?.finger) drag(e.clientX, e.clientY) })
  field.addEventListener('pointerup', (e) => {
    if (!start || e.pointerId !== start.finger || !app.aiming) return
    drag(e.clientX, e.clientY)
    const at = app.tool === 'move' ? app.stage.onPlane(e.clientX, e.clientY, new Vector3()) : start.at
    start = null
    app.launch(app.aiming, at, velocity)
  })
  const drop = () => {
    start = null
    aim.toggleAttribute('data-drawn', false)
    path.setAttribute('points', '')
  }
  field.addEventListener('pointercancel', drop)
  field.addEventListener('wheel', (e) => { if (!start) app.stage.rig.zoom(Math.exp(e.deltaY * 0.0016)) }, { passive: true })

  // --- afterwards ---
  const news = h('p', { class: 'news', attr: { role: 'status' } })
  const since = h('span')
  const replay = timeline(app)
  const monitor = orbitMonitor()
  const drift = h('p', { class: 'orbit-report', hidden: true })
  const guide = h('button', { on: { click: () => app.showStudy() } }, 'Show guide')
  const banner = h('div', { class: 'banner', hidden: true }, h('p', {}, since), drift, replay.toggle, guide, h('button', { on: { click: () => app.restore() } }, 'Put everything back'), news)
  let quiet = 0, torn = false
  let run = app.history
  let runId = run?.run
  const nameOf = (id: BodyId) => app.world.get(id).body.kind === 'guest' ? app.world.get(id).body.name : called(id)
  app.onCollision = ({ lost, into, message }) => {
    const name = nameOf(lost)
    const target = templateOf(app.world.get(into).body)
    torn = lost === 'sun' && isHole(app.world.get(into).body)
    news.textContent = message ? message + '.' : torn ? 'The black hole tore the Sun apart.' : `${name[0]!.toUpperCase()}${name.slice(1)} ${target === 'sun' || target === 'reddwarf' || target === 'blackhole' ? 'fell into' : 'hit'} ${nameOf(into)}.`
    clearTimeout(quiet)
    quiet = window.setTimeout(() => (news.textContent = ''), 9000)
  }

  return {
    sheet,
    configure, change,
    field,
    tick() {
      replay.tick()
      const sim = app.world.sandbox
      if (!sim?.baseline && !sim?.blasts.length && !sim?.binary && drift.hidden) return
      const text = monitor(app.world).join(' · ')
      if (drift.textContent !== text) {
        drift.title = sim?.baseline ? 'Fractional changes since the start, including any interventions'
          : sim?.binary ? 'Lobe fill, gas transferred in solar masses and orbital period' : 'Relative speed and escape speed of the pair'
        drift.textContent = text
        drift.hidden = !text
      }
    },
    get news() { return news.textContent },
    element: h('div', {}, aim, banner, replay.panel),
    update() {
      replay.update()
      if (run !== app.history || runId !== run?.run) { run = app.history; runId = run?.run; news.textContent = ''; torn = false }
      if (app.history && !app.history.live) news.textContent = ''
      if (torn && app.world.get('sun').exists) news.textContent = ''
      aim.hidden = !app.aiming
      drop()
      if (app.draft) {
        const skim = app.canSkimEarth
        preset.hidden = !skim && !app.canExplodeStar && (app.tool !== 'add' || !isHole(app.draft) || !app.world.get('sun').exists)
        preset.textContent = skim ? 'Close orbit around Earth' : app.canExplodeStar ? 'Nearby supernova' : 'Tear apart the Sun'
        aim.style.setProperty('--tone', colorOf(templateOf(app.draft)))
        help.textContent = app.tool === 'move' ? `Point to a new position for ${app.draft.name}. Its velocity stays the same.`
          : app.tool === 'push' ? `Drag anywhere to push ${app.draft.name} in that direction.`
          : `Press to place ${app.draft.name}, then drag to throw it.${FINGERS ? '' : ' Or let Enter throw it for you.'}`
        if (skim) help.textContent += ' Try a close orbit at 1 hour per second to watch a ring form.'
        else if (app.canExplodeStar) help.textContent += ' Try a massive star exploding 60 AU away at 6 hours per second.'
        else if (!preset.hidden) help.textContent += ' Try 10 minutes per second for the close-up.'
      }
      banner.hidden = app.unrealSince === null || !!app.aiming
      guide.hidden = !(app.scenario || app.origin) || app.guided
      if (app.unrealSince !== null) {
        const scenario = app.scenario
        const growth = app.world.sandbox?.growth
        const title = growth ? `Planet formation · ${growth.count} ${growth.count === 1 ? 'body' : 'bodies'}`
          : scenario ? `${scenario.preset.name} · ${scenario.values[0]}` : day(utToDate(app.unrealSince))
        since.textContent = app.history?.branches.size ? `${title} · Run ${app.history.run}` : scenario || growth ? title : `Experiment started on ${title}.`
      }
      else news.textContent = ''
    },
  }
}
