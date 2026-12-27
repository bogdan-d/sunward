import { Vector3 } from 'three'
import type { App } from '../app.ts'
import { called, type BodyId } from '../data/bodies.ts'
import { colorOf } from '../data/looks.ts'
import { utToDate } from '../sim/clock.ts'
import type { Sandbox } from '../sim/sandbox.ts'
import { day, FINGERS, h, number } from './dom.ts'

export const CHOICES: readonly [id: BodyId, name: string, hint: string][] = [
  ['straycomet', 'A comet', 'The planets will push it around'],
  ['strayplanet', 'A planet', 'Heavier than Earth, still a lightweight'],
  ['reddwarf', 'A red dwarf', 'A small star. Orbits will bend'],
  ['blackhole', 'A black hole', 'Throw it by hand or tear apart the Sun'],
]
/** km/s for each pixel of drag, and the most a drag can give */
const PULL = 0.15
export const FASTEST = 75

/** Choose something, press to place it, drag to throw it, and see where gravity will take it before letting go. */
export function thrower(app: App) {
  const sheet = h('div', { class: 'sheet throw', attr: { popover: 'auto', id: 'throw', 'aria-label': 'Throw something in' } }, h('ul', {}, ...CHOICES.map(([id, name, hint]) => h('li', {}, h('button', { style: `--tone:${colorOf(id)}`, on: { click: () => { sheet.hidePopover(); void app.aim(id) } } }, h('i'), h('span', {}, name, h('small', {}, hint)))))))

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
  const disrupt = h('button', { on: { click: () => app.disruptSun() } }, 'Tear apart the Sun')
  const cancel = h('button', { on: { click: () => void app.aim(null) } }, 'Never mind')
  const field = h('div', { class: 'field' })
  field.append(svg)
  const aim = h('div', { class: 'aim', hidden: true }, field, speed, h('div', { class: 'note' }, help, disrupt, cancel))

  let trial: Sandbox | null = null
  let start: { finger: number; x: number; y: number; at: Vector3 } | null = null
  let velocity = new Vector3()

  function drag(x: number, y: number) {
    if (!start || !trial || !app.aiming) return
    const pixels = Math.hypot(x - start.x, y - start.y)
    const kms = Math.min(FASTEST, Math.max(0, pixels - 6) * PULL)
    velocity = app.stage.onPlane(x, y, new Vector3()).sub(start.at)
    velocity = kms > 0 ? velocity.setLength(kms) : velocity.set(0, 0, 0)
    const future = trial.predict(app.aiming, start.at, velocity)
    path.setAttribute('points', future.map((p) => app.stage.toScreen(p)).filter((p) => p !== null).map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' '))
    for (const [k, v] of [['x1', start.x], ['y1', start.y], ['x2', x], ['y2', y]] as const) arrow.setAttribute(k, String(v))
    speed.textContent = kms ? `${number(kms)} km/s` : 'At rest'
    speed.style.transform = `translate(${Math.min(x + 16, innerWidth - 84)}px, ${y + 14}px)`
  }
  field.addEventListener('pointerdown', (e) => {
    if (!app.aiming || app.stage.rig.flying || start) return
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
    const { at } = start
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
  const banner = h('div', { class: 'banner', hidden: true }, h('p', {}, since), h('button', { on: { click: () => app.restore() } }, 'Put everything back'), news)
  let quiet = 0, torn = false
  app.onCollision = ({ lost, into }) => {
    const name = called(lost)
    torn = lost === 'sun' && into === 'blackhole'
    news.textContent = torn ? 'The black hole tore the Sun apart.' : `${name[0]!.toUpperCase()}${name.slice(1)} ${into === 'sun' || into === 'reddwarf' || into === 'blackhole' ? 'fell into' : 'hit'} ${called(into)}.`
    clearTimeout(quiet)
    quiet = window.setTimeout(() => (news.textContent = ''), 9000)
  }

  return {
    sheet,
    get news() { return news.textContent },
    element: h('div', {}, aim, banner),
    update() {
      if (torn && app.world.get('sun').exists) news.textContent = ''
      aim.hidden = !app.aiming
      drop()
      if (app.aiming) {
        disrupt.hidden = app.aiming !== 'blackhole' || !app.world.get('sun').exists
        aim.style.setProperty('--tone', colorOf(app.aiming))
        help.textContent = `Press anywhere to place it, then drag to throw it.${FINGERS ? '' : ' Or let Enter throw it for you.'}${app.startingOver ? ' Everything starts over.' : app.world.get(app.aiming).exists ? ' It replaces the last one.' : ''}`
        if (!disrupt.hidden) help.textContent += ' Try 10 minutes per second for the close-up.'
      }
      banner.hidden = app.unrealSince === null || !!app.aiming
      if (app.unrealSince !== null) since.textContent = `You threw something in on ${day(utToDate(app.unrealSince))}. Now gravity decides.`
      else news.textContent = ''
    },
  }
}
