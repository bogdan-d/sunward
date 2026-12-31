import { MathUtils, Vector3 } from 'three'
import { utToDate } from '../sim/clock.ts'
import { readings, retired, type JournalEntry } from '../sim/journal.ts'
import { REACH } from '../sim/parked-rover.ts'
import { coordinates, LocalFrame } from '../sim/surface-nav.ts'
import type { Ship } from '../sim/ship.ts'
import type { Orbiter } from '../sim/traffic.ts'
import { day, distance } from './dom.ts'
import type { Page } from './operations.ts'

type Record = JournalEntry & { local?: Vector3; craft?: Orbiter; rover?: boolean; standoff?: boolean }
const chapters = ['Places', 'Readings', 'Records', 'Fleet', 'Equipment'] as const
const help = {
  Places: 'Visit a world to log its first approach. Landing adds a return point.',
  Readings: 'Run a scan in Science or take a measurement in the field.',
  Records: 'Inspect a site or investigate a signal. Only recovered evidence appears here.',
  Fleet: 'No transmissions received.',
  Equipment: 'Plant a beacon, save a waypoint or deploy equipment to track it here.',
}
export function location(p: Vector3) {
  const lat = Math.asin(MathUtils.clamp(p.y, -1, 1)) * MathUtils.RAD2DEG
  const lon = Math.atan2(-p.z, p.x) * MathUtils.RAD2DEG
  return Math.abs(lat).toFixed(4) + '°' + (lat < 0 ? 'S' : 'N') + '  ' + Math.abs(lon).toFixed(4) + '°' + (lon < 0 ? 'W' : 'E')
}

function equipment(ship: Ship) {
  const entries: Record[] = []
  const { europa, umbra } = ship
  const rover = ship.lynx.status
  if (rover) {
    const { state, world, charge, lights, latitude, longitude, range } = rover
    const local = coordinates(latitude, longitude)
    const hint = state === 'Deployed' ? 'Stows on departure.' : state === 'Staying' ? 'Stays here on departure.' :
      ship.mothership ? 'Asteria must retrieve Lynx.' : 'Land within ' + distance(REACH) + ' to retrieve.'
    entries.push({ title: 'Lynx', world: world.body.id, rover: true, local, fiction: true,
      detail: state === 'Lost' ? 'Signal lost with the landing site.' :
        location(local) + ' · Battery ' + Math.round(100 * charge) + '% · Lights ' + (lights ? 'on' : 'off') +
        (range !== undefined && ship.landed ? ' · ' + distance(range) + ' away' : '') + '. ' + hint })
  }
  const { cargo, field, local } = ship.samples
  if (cargo) entries.push({ world: cargo.core.world === 'visitor' ? undefined : cargo.core.world, title: field ? 'Core drill' : 'Sample case', fiction: true,
    local: field ? local : undefined, standoff: !!field, detail: ship.samples.status + ' · ' + (field ?
      location(local) + ' · Collect the core on foot within 4 m.' : 'Open Science → Science lab to inspect the sample.') })
  entries.push(...ship.orbital.equipment())
  for (const e of ship.scouting.equipment()) entries.push({ ...e, retired: retired(ship, e.world, e.ut), standoff: true })
  for (const [i, p] of umbra.instruments.entries()) entries.push({
    title: 'Geophone ' + (i + 1), world: 'moon', fiction: true,
    detail: 'The Dark Side · ' + p.x.toFixed(1) + ' m east, ' + (-p.z).toFixed(1) + ' m north of centre. Open Signal to revisit the crater.',
  })
  if (europa.scans) entries.push({
    title: 'Ice camp', world: 'europa', fiction: true,
    detail: 'Beneath Europa · ' + (europa.ready ? 'Shaft open' : 'Drill ' + Math.round(100 * europa.progress) + '%') +
      (europa.beacon ? ' · Buoy at ' + (-europa.beacon.y).toFixed(1) + ' m depth.' : '.') + ' Open Signal to return.',
  })
  for (const [host, log] of ship.logs) {
    for (const { kind, local, name, source } of log.marks) {
      if (source === 'station') continue
      if (kind === 'beacon' || kind === 'waypoint') entries.push({
        title: name, world: host.body.id, local,
        detail: (kind === 'beacon' ? 'Beacon' : 'Waypoint') + ' · ' + location(local),
      })
    }
  }
  return entries
}

function fleet(ship: Ship): Record[] {
  const list: Record[] = ship.traffic.map(craft => {
    const height = craft.position.distanceTo(craft.host.position) - craft.host.body.radius
    const status = craft === ship.missions.light.port ? ship.missions.light.status :
      craft.lost ? 'Contact lost' : ship.moored === craft ? 'Docked' : craft.role
    return { title: craft.name, world: craft.host.body.id, craft, fiction: true,
      detail: status + (craft.lost ? '' : ' · Altitude ' + distance(Math.max(0, height)) + ' · Range ' + distance(craft.range(ship))) }
  })
  const carrier = ship.mothership
  list.unshift({ title: 'Asteria', world: (carrier ?? ship).host.body.id, fiction: true,
    detail: carrier ? carrier.lost ? 'Contact lost' : 'Carrier · Range ' + distance(carrier.range(ship)) : ship.landed ? 'Landed' : ship.moored ? 'Docked at ' + ship.moored.name : 'Under your command' },
  { title: 'Kestrel', world: ship.host.body.id, fiction: true, detail: carrier ? 'Under your command' : 'Stowed aboard Asteria' })
  return list
}

function navigation(ship: Ship, item: Record): Page['actions'] {
  if (!item.world || item.retired || ship.moored || ship.jumpTime || ship.preparing || ship.docking || ship.holding ||
    ship.approaching || ship.drive.active || ship.weapons.drill || ship.autopilot && ship.autopilot.command !== 'Face target' || ship.impact) return []
  const host = ship.world.get(item.world)
  if (!host.exists) return []
  if (item.rover && ship.lynx.canStay) return [{
    text: ship.lynx.staying ? 'Stow on departure' : 'Leave Lynx here', press: () => ship.lynx.stay(),
  }]
  if (item.craft) return item.craft.lost ? [] : [{
    text: 'Track contact', on: ship.contact === item.craft, press: () => ship.track(item.craft),
  }]
  if (host !== ship.target || ship.contact) return [{ text: 'Target ' + host.body.name, press: () => ship.target = host }]
  if (item.local && ship.canPlan) return [{
    text: 'Plan landing', press: () => {
      ship.planLanding()
      const pad = item.rover || item.standoff ? new LocalFrame(item.local!, host.body.radius).point(0, -.06) : item.local!
      ship.planner?.pick(pad, item.title)
    },
  }]
  return []
}

/** The helm and the wrist use the same short pages. Selecting an entry never steers the ship. */
export class Journal {
  private chapter: typeof chapters[number] = 'Places'
  private index = 0

  constructor(reading?: number) {
    if (reading !== undefined) {
      this.chapter = 'Readings'
      this.index = reading
    }
  }

  read(ship: Ship, close: () => void): Page {
    const chapter = this.chapter
    const rows: Record[] = chapter === 'Fleet' ? fleet(ship) : chapter === 'Equipment' ? equipment(ship) :
      chapter === 'Readings' ? [...ship.samples.readings(),
        ...ship.scouting.readings(ship.world).map(e => ({ ...e, retired: retired(ship, e.world, e.ut) })),
        ...ship.orbital.readings(), ...readings(ship)] :
      chapter === 'Records' ? [...ship.voyage.records(ship), ...ship.events.records] :
      ship.voyage.visits.map(({ world, name, ut, pad }) => {
        const local = pad && new Vector3().fromArray(pad)
        return { title: name, world, local, retired: retired(ship, world, ut),
          detail: 'First approach · ' + day(utToDate(ut)) + (local ? ' · Last touchdown ' + location(local) : '') }
      }).reverse()
    if (this.index >= rows.length) this.index = 0
    const item = rows[this.index], page = this.index - this.index % 5
    const actions: Page['actions'] = chapters.map(text => ({
      text, on: chapter === text, press: () => { this.chapter = text; this.index = 0 },
    }))
    actions.push({ text: 'Back to scanner', press: close })
    const entries: Page['entries'] = rows.slice(page, page + 5).map((row, i) => ({
      text: row.title, on: this.index === page + i, press: () => this.index = page + i,
    }))
    if (page) entries.push({ text: 'Previous page', press: () => this.index = page - 5 })
    if (rows.length > page + 5) entries.push({ text: 'Next page', press: () => this.index = page + 5 })
    if (item) actions.push(...navigation(ship, item))
    const host = item?.world && ship.world.get(item.world)
    const source = host && chapter !== 'Places' ? host.body.name : chapter
    return {
      title: 'Journal · ' + (item?.title ?? chapter), labels: [chapter, 'Journal'], entries, actions,
      readout: item ? [source, item.fiction && 'Fiction', (item.retired || host && !host.exists) && 'Lost', (this.index + 1) + ' / ' + rows.length].filter(Boolean).join(' · ') : 'No entries yet',
      tip: item?.detail ?? help[chapter], journal: true,
    }
  }
}
