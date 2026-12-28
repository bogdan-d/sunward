import type { App } from '../app.ts'
import type { Ship } from '../sim/ship.ts'
import { distance, h, mark } from './dom.ts'

interface Control { text: string; press: () => void; on?: boolean }

export function operations(ship: Ship) {
  const { contact, docking } = ship
  const entries = ship.traffic.filter(c => !c.lost).map(c => ({
    text: c.name + ' · ' + c.host.body.name, on: c === contact, press: () => ship.track(c),
  }))
  const actions: Control[] = []
  const title = contact?.name ?? 'Orbital stations'
  let readout = 'Choose a station to track its orbit.'
  let tip = 'The amber marker points to the selected port. Use Rendezvous near the same world.'
  if (contact) {
    const v = contact.speed(ship)
    readout = distance(contact.range(ship)) + '  ·  ' + (v >= 1 ? v.toFixed(2) + ' km/s' : (v * 1000).toFixed(1) + ' m/s') + ' relative'
    tip = ship.landed ? 'Lift off to start a rendezvous.' : !ship.canMeet(contact)
      ? 'Rendezvous requires both craft near the same world with engines online.' : 'Rendezvous approaches under thrust and holds 220 m astern.'
    if (docking?.target === contact) {
      actions.push({ text: 'Abort rendezvous', press: () => ship.takeControl() })
      tip = docking.phase + ' · ' + contact.name
    } else if (ship.canMeet(contact)) actions.push({ text: 'Rendezvous', press: () => ship.rendezvous(contact) })
    if (!ship.rockets && !ship.jumpTime) actions.push({ text: 'Jump to station', press: () => ship.jump(contact) })
    actions.push({ text: 'Stop tracking', press: () => ship.track() })
  }
  return { entries, actions, title, readout, tip }
}

export function operationsMenu(app: App) {
  const heading = h('output'), readout = h('p'), tip = h('p')
  const entries = h('fieldset'), actions = h('fieldset')
  const element = h('aside', { class: 'helm orders', hidden: true, attr: { 'aria-label': 'Operations' } }, heading, readout, entries, actions, tip)
  let next = 0
  function controls(section: HTMLElement, legend: string, buttons: Control[]) {
    const labels = buttons.map(b => b.text).join('|')
    if (section.dataset.items !== labels) {
      section.dataset.items = labels
      section.hidden = !buttons.length
      section.replaceChildren(h('legend', {}, legend), ...buttons.map(() => h('button')))
    }
    buttons.forEach((b, i) => {
      const row = section.children[i + 1] as HTMLButtonElement
      if (row.textContent !== b.text) row.textContent = b.text
      row.onclick = b.press
      mark(row, !!b.on)
    })
  }
  function tick() {
    if (element.hidden || !app.ship || performance.now() < next) return
    next = performance.now() + 120
    const menu = operations(app.ship)
    if (heading.value !== menu.title) heading.value = menu.title
    if (readout.textContent !== menu.readout) readout.textContent = menu.readout
    if (tip.textContent !== menu.tip) tip.textContent = menu.tip
    controls(entries, 'Stations', menu.entries)
    controls(actions, 'Navigation', menu.actions)
  }
  return { element, tick }
}
