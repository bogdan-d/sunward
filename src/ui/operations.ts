import type { App } from '../app.ts'
import { utToDate } from '../sim/clock.ts'
import type { Ship } from '../sim/ship.ts'
import type { Scan } from '../sim/survey.ts'
import { percent } from '../sim/systems.ts'
import { day, distance, h, mark, number } from './dom.ts'

interface Control { text: string; press: () => void; on?: boolean }
interface Page {
  title: string
  readout: string
  tip: string
  entries: Control[]
  actions: Control[]
  stats?: [string, string][]
}

function traffic(ship: Ship): Page {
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

function report(scan: Scan): Page['stats'] {
  const { latitude, longitude, gravity, bar, escape, flux, kelvin, radius } = scan
  const coordinate = (n: number, hemispheres: string) => Math.abs(n).toFixed(2) + '° ' + hemispheres[n < 0 ? 1 : 0]
  return [
    ['Latitude', coordinate(latitude, 'NS')], ['Longitude', coordinate(longitude, 'EW')],
    ['Gravity', gravity ? number(gravity) + ' m/s²' : 'Unknown'], ['Escape', escape ? number(escape) + ' km/s' : 'Unknown'],
    ['Mean temp.', number(kelvin) + ' K'], ['Air', bar ? number(bar) + ' bar' : 'Vacuum'],
    ['Radius', distance(radius)], ['Irradiance', number(flux) + ' W/m²'],
  ]
}

const pages = ['Traffic', 'Science'] as const

export class Operations {
  private page: typeof pages[number] = 'Traffic'
  private selected?: Scan

  read(ship: Ship) {
    const tabs = pages.map(text => ({ text, on: this.page === text, press: () => { this.page = text } }))
    const content = this.page === 'Science' ? this.science(ship) : traffic(ship)
    return { ...content, tabs, page: this.page }
  }

  private science(ship: Ship): Page {
    const { survey, target } = ship, { log, active } = survey
    const { name, id } = target.body
    if (active || this.selected && log.get(this.selected.id) !== this.selected) this.selected = undefined
    const scan = this.selected ?? log.get(id)
    const entries: Control[] = [], actions: Control[] = []
    const reason = survey.signal(ship)
    if (active) entries.push({ text: 'Cancel scan', press: () => survey.cancel() })
    else if (!reason) entries.push({ text: 'Scan ' + name, press: () => survey.start() })
    if (ship.available('Face target')) entries.push({ text: 'Aim scanner', on: ship.autopilot?.command === 'Face target', press: () => ship.command('Face target') })
    if (scan?.id === id && ship.canPlan && !active) entries.push({ text: 'Plan at scan', press: () => {
      ship.planLanding()
      ship.planner?.locate(scan.latitude, scan.longitude, 'Scan')
    } })
    if (!active && log.size && (!scan || log.size > 1)) actions.push({ text: scan ? 'Next report' : 'Last report', press: () => {
      const reports = [...log.values()].reverse()
      this.selected = reports[scan ? (reports.indexOf(scan) + 1) % reports.length : 0]
    } })
    if (scan && scan.id !== id && ship.world.get(scan.id).exists && !ship.jumpTime) actions.push({
      text: 'Target ' + scan.name, press: () => { ship.target = ship.world.get(scan.id); this.selected = undefined },
    })
    const title = active ? 'Scanning ' + name + ' · ' + Math.floor(survey.progress * 100) + '%'
      : scan ? scan.name + ' · ' + day(utToDate(scan.ut)) : 'Scanner · ' + name
    const readout = 'Target · ' + name + ' · ' + distance(ship.position.distanceTo(target.position)) + ' from centre'
    const tip = ship.paused ? 'Flight on hold. Resume to scan.' : reason || (active ? 'Hold the target in the beam.' :
      'Keep the bow aimed at the world for three seconds. A new scan replaces its last report.')
    return { title, readout, tip, entries, actions, stats: scan && !active ? report(scan) : undefined }
  }
}

export function operationsMenu(app: App, close: () => void) {
  const ops = new Operations(), tabs = h('nav', { class: 'ops-tabs' }), stats = h('dl', { class: 'ops-stats' })
  const heading = h('output'), readout = h('p'), tip = h('p')
  const entries = h('fieldset'), actions = h('fieldset')
  const element = h('aside', { class: 'helm orders', hidden: true, attr: { 'aria-label': 'Operations' } }, tabs, heading, readout, stats, entries, actions, tip)
  let next = 0
  function controls(section: HTMLElement, legend: string, buttons: Control[]) {
    const labels = legend + '|' + buttons.map(b => b.text).join('|')
    if (section.dataset.items !== labels) {
      section.dataset.items = labels
      section.hidden = !buttons.length
      section.replaceChildren(...(legend ? [h('legend', {}, legend)] : []), ...buttons.map(() => h('button')))
    }
    buttons.forEach((b, i) => {
      const row = section.children[i + (legend ? 1 : 0)] as HTMLButtonElement
      if (row.textContent !== b.text) row.textContent = b.text
      row.onclick = () => {
        b.press()
        if (app.ship?.docking?.manual || app.ship?.planner) close()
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
    const menu = ops.read(app.ship)
    if (heading.value !== menu.title) heading.value = menu.title
    if (readout.textContent !== menu.readout) readout.textContent = menu.readout
    if (tip.textContent !== menu.tip) tip.textContent = menu.tip
    const data = menu.stats?.join() ?? ''
    if (stats.dataset.values !== data) {
      stats.dataset.values = data
      stats.hidden = !data
      stats.replaceChildren(...(menu.stats ?? []).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))
    }
    controls(tabs, '', menu.tabs)
    controls(entries, menu.page === 'Science' ? 'Instrument' : 'Orbital traffic', menu.entries)
    controls(actions, menu.page === 'Science' ? 'Science log' : app.ship.moored ? 'Station services' : 'Navigation', menu.actions)
  }
  return { element, tick }
}
