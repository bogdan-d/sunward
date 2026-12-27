import type { App } from '../app.ts'
import type { Ship } from '../sim/ship.ts'
import { distance, FINGERS, h } from './dom.ts'

export function suitControls(app: App) {
  function toggle(key: keyof Ship['suit'], label: string, title: string) {
    return h('button', { title, on: { click: () => {
      const suit = app.ship?.suit
      if (suit) suit[key] = !suit[key]
    } } }, label)
  }
  const lamp = toggle('lamp', 'Light', 'Helmet flashlight · F')
  const visor = toggle('visor', 'Helmet display', 'Show visor and instruments · V')
  const reflections = toggle('reflections', 'Visor reflections', 'Reflections on the glass · R')
  const steady = toggle('steady', 'Steady footing', 'Short hops, extra grip and a stable view on landing')
  const jump = h('button', { title: 'Jump · Space', on: { click: () => app.ship?.hop() } }, 'Jump')
  const pause = h('button', { title: 'Pause or resume · P', on: { click: () => {
    if (app.ship) app.ship.paused = !app.ship.paused
  } } })
  const menu = h('div', { class: 'sheet suit-settings', attr: { id: 'suit-settings', popover: 'auto' } },
    visor, reflections, steady,
    h('p', {}, 'Steady footing adds grip, shortens jumps and smooths landings.'),
    h('p', {}, FINGERS ? 'Drag to look. Hold Walk or Back to move. Hold Run with either to go faster.'
      : 'Drag or use arrows to look. Walk with W A S D, hold Shift to run. Space jumps and F switches the light.'), pause)
  const location = h('span')
  const bar = h('div', { class: 'suit-bar', hidden: true },
    location, jump, lamp,
    h('button', { attr: { popovertarget: menu.id } }, 'Suit'),
    h('button', { title: 'Return to the bridge · B or Esc', on: { click: () => app.ship?.walk() } }, 'Board ship'), menu)

  function tick(ship: Ship) {
    const { walker, suit, paused } = ship
    if (bar.hidden === !!walker) {
      bar.hidden = !walker
      if (!walker && menu.matches(':popover-open')) menu.hidePopover()
    }
    if (!walker) return
    const text = walker.ground.host.body.name + ' · ' + distance(walker.distance) + ' to ship'
    if (location.textContent !== text) location.textContent = text
    const blocked = !walker.grounded || paused
    if (jump.disabled !== blocked) jump.disabled = blocked
    if (reflections.disabled !== !suit.visor) reflections.disabled = !suit.visor
    const state = paused ? 'Resume' : 'Pause'
    if (pause.textContent !== state) pause.textContent = state
    for (const [button, on] of [[visor, suit.visor], [reflections, suit.reflections], [steady, suit.steady], [lamp, suit.lamp]] as const) {
      if (button.ariaPressed !== String(on)) button.ariaPressed = String(on)
    }
  }
  return { bar, tick }
}
