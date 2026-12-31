import type { Quaternion } from 'three'
import { body, BODIES, isBodyId, type BodyId } from '../data/bodies.ts'
import { EARLIEST, LATEST } from './clock.ts'
import { archive, retired, type JournalEntry } from './journal.ts'
import type { Ship } from './ship.ts'
import { approachRadius, arrivalRange } from './warp.ts'
import type { State } from './world.ts'

type Visit = { world: BodyId; name: string; ut: number; pad?: [number, number, number] }
const same = (a: JournalEntry, b: JournalEntry) => a.world === b.world && a.title === b.title && a.detail === b.detail

/** One first encounter and one return point per world. Surface markers remain in the map's own log. */
export class Voyage {
  readonly visits: Visit[] = []
  private readonly latest = new Map<BodyId, Visit>()
  private readonly previous: JournalEntry[] = []
  private parked?: Quaternion | null

  observe(ship: Ship) {
    if (ship.jumpTime || ship.impact) return
    const site = ship.landed ? ship.ground : undefined
    const host = site?.host ?? ship.host
    const here = this.approach(ship, host)
    if (here && site?.parked && site.parked !== this.parked) here.pad = site.local.toArray()
    this.parked = site?.parked
    // Tiny moons can be reached without ever dominating the local gravity.
    if (ship.target !== host) this.approach(ship, ship.target)
  }

  private approach(ship: Ship, host: State) {
    if (!host.exists) return
    const world = host.body.id, prior = this.latest.get(world)
    if (prior && !retired(ship, world, prior.ut)) return prior
    const range = Math.max(arrivalRange(host), 6 * approachRadius(host))
    if (ship.position.distanceTo(host.position) > range * 1.01) return
    const visit: Visit = { world, name: host.body.name, ut: ship.world.ut }
    this.latest.set(world, visit)
    this.visits.push(visit)
    if (this.visits.length > BODIES.length + 128) {
      this.visits.splice(this.visits.findIndex(v => this.latest.get(v.world) !== v), 1)
    }
    return visit
  }

  // Replaying a case replaces its live state. Retain the records that would otherwise disappear.
  preserve(ship: Ship, world: BodyId) {
    for (const entry of archive(ship)) {
      if (entry.world === world && entry.fiction && !this.previous.some(p => same(p, entry))) this.previous.push(entry)
    }
    if (this.previous.length > 128) this.previous.splice(0, this.previous.length - 128)
  }

  records(ship: Ship) {
    const current = archive(ship)
    const older = this.previous.filter(e => !current.some(c => same(c, e)))
    return [...current, ...older.map(e => ({ ...e, title: 'Prior · ' + e.title }))]
  }

  snapshot() {
    return { visits: this.visits.map(v => ({ ...v })), previous: [...this.previous] }
  }

  load(data: ReturnType<Voyage['snapshot']>) {
    if (!data || !Array.isArray(data.visits) || data.visits.length > BODIES.length + 128 ||
      !Array.isArray(data.previous) || data.previous.length > 128) return false
    this.visits.length = 0
    this.latest.clear()
    this.parked = undefined
    for (const { world, name, ut, pad } of data.visits) {
      if (!isBodyId(world) || name !== undefined && (typeof name !== 'string' || name.length > 96) || !Number.isFinite(ut) || ut < EARLIEST || ut > LATEST) return false
      if (pad !== undefined && (!Array.isArray(pad) || pad.length !== 3 || !pad.every(Number.isFinite) || Math.abs(Math.hypot(...pad) - 1) > 1e-5)) return false
      const visit = { world, name: name ?? body(world).name, ut, pad }
      this.visits.push(visit)
      this.latest.set(world, visit)
    }
    this.previous.length = 0
    for (const { world, title, detail, fiction } of data.previous) {
      if (!world || !isBodyId(world) || typeof title !== 'string' || title.length > 64 ||
        typeof detail !== 'string' || detail.length > 500 || fiction !== true) return false
      this.previous.push({ world, title, detail, fiction })
    }
    return true
  }
}
