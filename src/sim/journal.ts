import type { BodyId } from '../data/bodies.ts'
import { utToDate } from './clock.ts'
import { fieldSites } from './expeditions.ts'
import { records } from './gallery.ts'
import type { Investigation } from './investigation.ts'
import type { LastLight } from './last-light.ts'
import { captions } from './umbra.ts'
import { logs, relays, type LostExpedition } from './rift.ts'
import type { Ship } from './ship.ts'

export type JournalEntry = { title: string; detail: string; world?: BodyId; fiction?: boolean; retired?: boolean }

/** A recycled guest slot has a new start epoch. Never steer toward its successor from an old record. */
export function retired(ship: Ship, id: BodyId, ut: number) {
  const host = ship.world.get(id)
  return host.body.kind === 'guest' && (!host.exists || (ship.world.sandbox?.spinSince(id) ?? ut) > ut)
}

function append(entries: JournalEntry[], entry: JournalEntry) {
  const { title, detail } = entry
  if (detail.length <= 145) return entries.push(entry)
  const sentence = detail.lastIndexOf('. ', 144) + 1
  const cut = sentence && detail.length - sentence <= 145 ? sentence : detail.lastIndexOf(' ', 145)
  entries.push({ ...entry, detail: detail.slice(0, cut) }, { ...entry, title: title + ' …', detail: detail.slice(cut + 1) })
}

const value = (n: number) => Number(n.toPrecision(4))
const angle = (n: number, hemispheres: string) => Math.abs(n).toFixed(2) + '°' + hemispheres[n < 0 ? 1 : 0]

export function readings(ship: Ship): JournalEntry[] {
  const entries: JournalEntry[] = []
  for (const scan of [...ship.survey.log.values()].reverse()) {
    const { name, id, ut, latitude, longitude, radius, kelvin, bar, flux, gravity, escape } = scan
    const fields = [
      utToDate(ut).toISOString().slice(0, 10), angle(latitude, 'NS') + ' ' + angle(longitude, 'EW'),
      `Radius ${value(radius)} km`, `${value(kelvin)} K`, `${value(bar)} bar`, `${value(flux)} W/m²`,
    ]
    if (gravity !== undefined) fields.push(`${value(gravity)} m/s²`)
    if (escape !== undefined) fields.push(`Escape ${value(escape)} km/s`)
    if (name.length > 25) fields.unshift(name)
    append(entries, { world: id, retired: retired(ship, id, ut), title: name.length > 25 ? 'Survey' : name, detail: fields.join(' · ') })
  }
  const { signal } = ship.missions
  const { readings: fixes, wreck } = signal.save()
  if (fixes.length) entries.push({
    title: signal.located ? 'Vesper · Bearings' : 'Distress signal',
    detail: 'Bearing ' + fixes.map(r => Math.round(r.bearing) % 360 + '°').join(' × '),
    world: signal.located ? wreck?.host : undefined, fiction: true,
  })
  entries.push(...ship.titan.records)
  for (const [i, side] of ['West', 'East'].entries()) {
    const flex = ship.europa.flex[i]
    if (ship.europa.scans & (1 << i)) entries.push({ world: 'europa', fiction: true, title: side + ' gauge', detail: flex == null ? 'Ice flex measured at the drill site.' : 'Ice flex · ' + flex + '%' })
  }
  for (const [i, range] of ship.umbra.ranges.entries()) {
    const detail = `Pulse delay ${range.toFixed(1)} ms · Range ${range.toFixed(1)} m`
    entries.push({ world: 'moon', fiction: true, title: 'Geophone ' + (i + 1), detail })
  }
  return entries
}

const sites = new Map<string, JournalEntry>()
for (const world of ['moon', 'mars'] as const) {
  for (const { key, name, note, kind } of fieldSites(world)) {
    sites.set(key, { world, title: name, detail: note.replace(/^Fiction · /, ''), fiction: note.startsWith('Fiction · ') })
    if (kind !== 'cave' && kind !== 'habitat' && kind !== 'tube') continue
    for (const [key, label, detail] of records[kind]) {
      sites.set(key, { world, title: name + ' · ' + label.replace(/^(Scan|Search) /, ''), detail, fiction: true })
    }
  }
}

function freighter(entries: JournalEntry[], story: Investigation) {
  for (const { title, readout, tip } of story.records) {
    append(entries, { title, detail: readout + ' · ' + tip, world: 'saturn', fiction: true })
  }
}

function expedition(entries: JournalEntry[], lost: LostExpedition) {
  if (lost.stage === 'trail') return
  const add = (title: string, detail: string) => append(entries, { world: 'mars', fiction: true, title, detail })
  add('Crawler memory', logs.bunks)
  if (lost.stage === 'bunks') return
  add('Saffron · Bunk message', logs.flight)
  relays.forEach((text, i) => { if (lost.scans & (1 << i)) add('Jezero · Relay ' + (i + 1), text) })
  if (lost.stage === 'flight' || lost.stage === 'descent') return
  add('Jezero · Recorder', logs.recovered)
  if (lost.finished) add('Jezero · Decision', lost.log)
}

function faraday(entries: JournalEntry[], light: LastLight) {
  const add = (title: string, detail: string) => append(entries, { world: 'jupiter', fiction: true, title: 'Faraday · ' + title, detail })
  if (light.power) add('Engineering', 'Fire out · Coolant circulating · Auxiliary power restored')
  if (light.power && !light.leaking) {
    add('Quarters', light.patched ? 'Sealed the leak with a patch. The lamp still works.' : 'Dropped the shutter. The lamp cable was cut.')
  }
  if (light.safe) add('Orbit stable', light.page('watch').tip)
  if (light.evacuating) {
    const crew = light.save().away.map(id => light.page(id).title.split(' · ')[0])
    add('Evacuation', [light.saved + '/5 aboard Asteria', ...crew].join(' · '))
  }
  if (light.port?.lost) add('Signal lost', light.status)
}

const cases = ['echoes', 'freighter', 'europa', 'mars', 'jupiter'] as const
export type Case = typeof cases[number]

/** Replaying one case leaves other records from the same world live. */
export function caseRecords(ship: Ship, id: Case, entries: JournalEntry[] = []) {
  const { europa, echoes, missions } = ship
  if (id === 'echoes' && echoes.log) append(entries, { world: 'saturn', fiction: true, title: 'Echoes of Saturn', detail: echoes.log })
  if (id === 'freighter') freighter(entries, missions.story)
  if (id === 'europa' && europa.record) {
    const title = europa.record === 'relay' ? 'Dive · Left a beacon' : 'Dive · Kept silent'
    entries.push({ world: 'europa', fiction: true, title, detail: europa.log })
  }
  if (id === 'mars') expedition(entries, ship.lost)
  if (id === 'jupiter') faraday(entries, missions.light)
  return entries
}

export function archive(ship: Ship): JournalEntry[] {
  const entries: JournalEntry[] = []
  for (const key of ship.finds) {
    const entry = sites.get(key)
    if (entry) entries.push({ ...entry })
  }
  entries.push(...ship.samples.expeditions)
  for (const id of cases) caseRecords(ship, id, entries)
  const { umbra } = ship
  for (const [i, detail] of captions.slice(0, umbra.tuned).entries()) {
    entries.push({ world: 'moon', fiction: true, title: 'Lunar trace ' + (i + 1), detail })
  }
  if (umbra.choice) entries.push({ world: 'moon', fiction: true, title: umbra.choice === 'wake' ? 'Vault · Sent the sky' : 'Vault · Left dark', detail: umbra.log })
  return entries
}
