import type { App } from '../app.ts'
import type { Ship } from '../sim/ship.ts'
import { percent } from '../sim/systems.ts'
import { distance, h, mark } from './dom.ts'

interface Control { text: string; press: () => void; on?: boolean }

export function operations(ship: Ship) {
  const { contact, docking, moored } = ship
  if (moored) {
    const s = ship.systems
    const actions = [
      { text: 'Refuel', press: () => ship.refuel() },
      { text: 'Repair and recharge', press: () => ship.service() },
      { text: 'Undock', press: () => ship.undock() },
    ]
    return { title: 'Docked · ' + moored.name, entries: [], actions,
      readout: 'Fuel ' + percent(s.tank.fraction) + ' · Hull ' + percent(s.hull) + ' · Power ' + percent(s.energy),
      tip: 'Undock to drift clear at 1.5 m/s. The station stays on your tracker.' }
  }
  const entries = ship.traffic.filter(c => !c.lost).map(c => ({
    text: c.name + ' · ' + c.host.body.name, on: c === contact, press: () => ship.track(c),
  }))
  const actions: Control[] = []
  const title = contact ? contact.name + ' · ' + contact.role : 'Orbital traffic'
  let readout = 'Track a station or spacecraft.'
  let tip = 'The amber marker points to your selection. Use Rendezvous near the same world.'
  if (contact) {
    const v = contact.speed(ship)
    readout = distance(contact.range(ship)) + '  ·  ' + (v >= 1 ? v.toFixed(2) + ' km/s' : (v * 1000).toFixed(1) + ' m/s') + ' relative'
    tip = ship.landed ? 'Lift off to start a rendezvous.' : !ship.canMeet(contact)
      ? 'Rendezvous requires both craft near the same world with engines online.' : 'Rendezvous approaches under thrust and holds ' + distance(contact.standoff) + ' astern.'
    const active = docking?.target === contact
    if (active) {
      actions.push({ text: docking.meet ? 'Abort rendezvous' : 'Abort docking', press: () => ship.takeControl() })
      tip = docking.phase + ' · ' + contact.name
    } else if (ship.canMeet(contact)) actions.push({ text: 'Rendezvous', press: () => ship.rendezvous(contact) })
    if ((!active || docking.meet) && ship.canDock(contact)) {
      actions.push({ text: 'Dock at station', press: () => ship.dock(contact) })
      if (ship.canHandFly(contact)) actions.push({ text: 'Manual docking', press: () => ship.dock(contact, true) })
    }
    if (!ship.rockets && !ship.jumpTime && !active) actions.push({ text: contact.role === 'Station' ? 'Jump to station' : 'Jump to craft', press: () => ship.jump(contact) })
    actions.push({ text: 'Stop tracking', press: () => ship.track() })
  }
  return { entries, actions, title, readout, tip }
}

export function operationsMenu(app: App, close: () => void) {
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
      row.onclick = () => {
        b.press()
        if (app.ship?.docking?.manual) close()
        // A second click may come before the next telemetry refresh. Retarget the controls now.
        next = 0
        tick()
      }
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
    controls(entries, 'Orbital traffic', menu.entries)
    controls(actions, app.ship.moored ? 'Station services' : 'Navigation', menu.actions)
  }
  return { element, tick }
}
