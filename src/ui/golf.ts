import type { App } from '../app.ts'
import { Golf, HOLES, LEVEL_NAMES, versus } from '../sim/golf.ts'
import { FINGERS, h, mark } from './dom.ts'
import './golf.css'

const KEY = 'sunward-golf-v1'
/** One round for as long as the page is open, so that the pilot can leave the table and come back to it. */
const round = new Golf()
try {
  const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null')
  for (const level of LEVEL_NAMES) HOLES.forEach((_, i) => { const n: unknown = kept?.[level]?.[i]; if (Number.isInteger(n) && Number(n) > 0) round.best[level][i] = Number(n) })
} catch { /* start without records */ }

let stored = JSON.stringify(round.best)
/** Keep a new record. */
function keep() {
  const now = JSON.stringify(round.best)
  if (now === stored) return
  stored = now
  try { localStorage.setItem(KEY, now) } catch { /* until the page is closed */ }
}

export function openGolf(app: App) {
  const { ship } = app
  if (!ship) return
  if (!ship.canMap) return app.notice('Return to the helm to play.')
  ship.openGolf(round)
}

const shots = (n: number) => n + (n === 1 ? ' shot' : ' shots')
/** What the score card says about a hole. */
const scored = (golf: Golf, i: number) => golf.done[i] ? shots(golf.strokes[i]!) : i === golf.hole && golf.strokes[i] ? shots(golf.strokes[i]!) + ' so far' : 'Par ' + HOLES[i]!.par
export const nextLabel = (golf: Golf) => golf.finished ? 'New round' : 'Next hole'

/** Keys at the table: the arrows aim, and Space shoots. */
export function golfKey(golf: Golf, e: KeyboardEvent, el: Element) {
  if (el.matches('select, input')) return
  const key = e.key.toLowerCase(), fine = e.shiftKey ? 0.2 : 1
  if (key.startsWith('arrow')) golf.nudge(key === 'arrowright' ? 0.02 * fine : key === 'arrowleft' ? -0.02 * fine : 0, key === 'arrowup' ? 0.02 * fine : key === 'arrowdown' ? -0.02 * fine : 0)
  else if ((key === ' ' || key === 'enter') && !el.matches('button')) {
    if (e.repeat) { /* One press, one shot */ }
    else if (golf.done[golf.hole]) golf.next()
    else golf.shoot()
  } else return
  e.preventDefault()
}

/** The hole, the score card and the buttons beside the table on a screen. */
export function golfTable(app: App) {
  const frame = h('div', { class: 'site-globe' }), name = h('h2'), par = h('span'), about = h('p', { class: 'star-about' }), total = h('p', { class: 'golf-total' })
  // The keyboard goes back to the probe after a click.
  const action = (label: string, click: (golf: Golf) => void) => h('button', { type: 'button', on: { click: (e: MouseEvent) => { if (app.ship?.golf) click(app.ship.golf); if (e.detail) (e.currentTarget as HTMLElement).blur() } } }, label)
  const levels = LEVEL_NAMES.map((level) => action(level, (golf) => golf.set(level)))
  const card = HOLES.map((hole, i) => {
    const score = h('small'), best = h('small'), row = action('', (golf) => golf.go(i))
    row.append(h('span', {}, i + 1 + '  ' + hole.name), score, best)
    return { row, score, best }
  })
  const again = action('Play again', (golf) => golf.again()), next = action('Next hole', (golf) => golf.next()), shoot = action('Shoot', (golf) => golf.shoot()), close = action('Close', () => app.ship!.closeSurvey())
  const element = h('section', { class: 'site-picker star-picker golf-table', hidden: true, attr: { 'aria-label': 'Gravity golf' } },
    h('div', { class: 'site-window' },
      h('header', {}, h('div', {}, h('span', {}, 'Gravity golf'), h('div', { class: 'star-filters' }, ...levels)), h('nav', {}, shoot, close)),
      frame,
      h('p', {}, FINGERS ? 'Drag back from the probe and let go' : 'Drag back and let go to shoot  ·  Arrows: fine aim  ·  Space: shoot  ·  Right-drag: turn the table')),
    h('aside', {}, h('div', { class: 'star-card' }, h('div', { class: 'star-name' }, name, par), about, h('ol', { class: 'golf-card' }, ...card.map(({ row }) => h('li', {}, row))), total), h('footer', {}, again, next)))
  new ResizeObserver(() => { if (!element.hidden) app.stage.vessel?.golf.fit(frame.getBoundingClientRect()) }).observe(frame)

  let last = ''
  function tick() {
    const golf = app.ship?.golf ?? null
    if (element.hidden !== !golf) {
      element.hidden = !golf
      last = ''
    }
    if (!golf) return
    keep()
    shoot.disabled = !golf.aim || !!golf.shot || golf.done[golf.hole]!
    const key = [golf.hole, golf.level, golf.status, golf.strokes, golf.done].join('|')
    if (key === last) return
    last = key
    const { now, hole, level, strokes, done, status } = golf, best = golf.best[level]
    name.textContent = now.name
    par.textContent = `Hole ${hole + 1} of ${HOLES.length} · Par ${now.par}` + (strokes[hole] ? ' · ' + shots(strokes[hole]!) : '')
    about.textContent = status || now.text
    levels.forEach((button, i) => mark(button, LEVEL_NAMES[i] === level))
    card.forEach(({ row, score, best: record }, i) => {
      mark(row, i === hole)
      score.textContent = scored(golf, i)
      record.textContent = best[i] ? 'Best ' + best[i] : ''
    })
    total.textContent = done.some(Boolean) ? 'Round: ' + versus(golf.total) : ''
    next.textContent = nextLabel(golf)
  }
  return { element, tick }
}
