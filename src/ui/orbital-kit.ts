import { canStudy, duration, instruments, type OrbitalKit } from '../sim/orbital-kit.ts'
import { distance } from './dom.ts'
import type { Page } from './operations.ts'

const briefs = {
  Satellite: 'Map the point below the satellite and the angle of its sunlight. Map again later to trace the orbit.',
  'Descent probe': 'Watch gravity and pressure change on a fast powered dive to the reference level. On gas giants the probe stops at cloud tops.',
  Telescope: 'Measure a disc and its light travel time. Aim from orbit without turning Asteria. A world below the horizon must rise first.',
}

export function orbitalPage(kit: OrbitalKit, close: () => void): Page {
  const { ship, selected, flights, block } = kit
  const entries = instruments.map(kind => ({
    text: kind, value: flights.get(kind)?.host.body.name ?? 'Aboard',
    on: selected === kind, press: () => kit.selected = kind,
  }))
  const actions: Page['actions'] = []
  const f = flights.get(selected)
  let readout = ship.host.body.name + ' · ' + duration[selected] + ' s of flight time'
  let tip = block || briefs[selected]
  if (!f) {
    if (!block) {
      const target = selected === 'Telescope' && canStudy(ship.target) ? ship.target : ship.host
      actions.push({ text: 'Deploy · ' + target.body.name, dismiss: true, press: () => kit.deploy(selected) })
    }
  } else {
    readout = f.target.body.name + ' · ' + kit.status(f) + ' · Range ' + distance(f.position.distanceTo(ship.position))
    if (f.returning) tip = 'Stay in local orbit until recovery. The journal keeps your readings.'
    else {
      tip = kit.telemetry(f)
      if (selected === 'Telescope') {
        const { target, world } = ship
        const options = world.states.filter(canStudy)
        const next = options[(options.indexOf(f.target) + 1) % options.length]
        for (const aim of new Set([next, target, f.host])) {
          if (aim && aim !== f.target && canStudy(aim))
            actions.push({ text: 'Aim at ' + aim.body.name, press: () => kit.observe(selected, aim) })
        }
      }
      if (selected !== 'Descent probe' && f.elapsed === duration[selected] && canStudy(f.target))
        actions.push({ text: selected === 'Satellite' ? 'Map again' : 'Expose again', press: () => kit.observe(selected) })
      if (!block && f.host === ship.host) actions.push({ text: 'Recall to bay', press: () => kit.recall(selected) })
      else tip += ' Recall near ' + f.host.body.name + ' in Asteria.'
    }
  }
  if (ship.paused) readout = 'Paused · ' + readout
  actions.push({ text: 'Back to scanner', press: close })
  return { title: 'Orbital kit · ' + selected, readout, tip, entries, actions, labels: ['Instruments', 'Commands'] }
}
