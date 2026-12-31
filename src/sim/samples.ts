import { Vector3 } from 'three'
import { body, isBodyId, type BodyId } from '../data/bodies.ts'
import { EARLIEST, utToDate } from './clock.ts'
import { datum, groundKind, landable } from './elevation.ts'
import { fieldClear, fieldSites } from './expeditions.ts'
import { EXPEDITIONS, FIELD_RADIUS } from './missions.ts'
import { retired } from './journal.ts'
import type { Ship } from './ship.ts'
import { arc, LocalFrame } from './surface-nav.ts'
import type { Walker } from './walker.ts'

export const LAB_ACTIONS = ['Analyse sample', 'Next core', 'Recall without core'] as const
export type LabAction = typeof LAB_ACTIONS[number]
type Core = { world: BodyId; point: [number, number, number]; ut: number; height: number; slope: number; site: string }
type Container = 'Drill' | 'Suit' | 'Kestrel' | 'Asteria' | 'Analyser'
type Cargo = { core: Core; in: Container; progress: number }
const capacity = 64
const normal = new Vector3()
const date = (core: Core) => utToDate(core.ut).toISOString().slice(0, 10)
const title = (core: Core) => core.site || body(core.world).name
const round = (n: number) => Math.round(n * 100)

// These are fictional mixtures, stable at a site. Height and slope come from the terrain actually sampled.
export function assay(core: Core) {
  const { world, point: [x, y, z], height, slope } = core
  const kind = groundKind(world)
  const bands = kind === 'ice' ? ['Water ice', 'Salts', 'Rock'] : kind === 'volcanic' ? ['Basalt', 'Sulphur', 'Ash'] :
    world === 'mars' ? ['Silicates', 'Iron oxides', 'Clay'] : ['Silicates', 'Glass', 'Oxides']
  const vein = .5 + .5 * Math.sin(x * 91 + z * 173 + y * 61 + height * 8)
  const a = Math.round(47 + 28 * vein + 8 * Math.abs(y)), b = Math.round((100 - a) * (.28 + Math.min(.56, slope / 40)))
  return bands.map((name, i) => ({ name, amount: [a, b, 100 - a - b][i]! }))
}

export function result(core: Core) {
  return assay(core).map(b => b.name + ' ' + b.amount + '%').join(' · ')
}

function source(w: Walker, at: Vector3) {
  const { id, radius } = w.ground.host.body
  const job = EXPEDITIONS.find(j => j.id === id && arc(at, j.local, radius) <= FIELD_RADIUS)
  if (job) return job.name
  return fieldSites(id).find(p => arc(at, p.local, radius) <= .5)?.name ?? ''
}

/** One sealed canister follows the crew from the drill to the ship. A remote reading can't fill it. */
export class Samples {
  cargo?: Cargo
  readonly records: Core[] = []
  readonly local = new Vector3()
  private index = 0

  constructor(private readonly ship: Ship) {}

  get field() { return this.cargo?.in === 'Drill' ? this.cargo : undefined }
  get analysing() { return this.cargo?.in === 'Analyser' }
  get selected() {
    if (!this.cargo) return this.records[this.index]
    if (this.cargo.in === 'Asteria' || this.analysing) return this.cargo.core
  }
  get status() {
    const item = this.cargo
    if (!item) return 'Drill ready'
    if (item.in === 'Drill') return item.progress < 1 ? 'Cutting core · ' + Math.floor(item.progress * 100) + '%' : 'Core ready'
    return item.in + ' · ' + title(item.core) + ' core'
  }

  private range(w: Walker) {
    return this.field?.core.world === w.ground.host.body.id ? arc(w.up, this.local, w.ground.host.body.radius) : Infinity
  }

  canCollect(w: Walker) { return w.grounded && this.field?.progress === 1 && this.range(w) < .004 }

  hint(w: Walker) {
    if (!this.field) return ''
    const distance = this.range(w)
    if (distance > 2) return ''
    if (distance < .004) return this.status + ' · ' + title(this.field.core)
    const bearing = new LocalFrame(w.up, w.ground.host.body.radius).bearing(this.local)
    return this.status + ' · ' + Math.round(1000 * distance) + ' m · ' + Math.round(bearing) % 360 + '°'
  }

  deploy() {
    const { walker: w, world } = this.ship
    if (!w?.ready || this.cargo) return
    const { ground, up, forward, station } = w, b = ground.host.body
    for (const turn of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      this.local.copy(forward).applyAxisAngle(up, turn).multiplyScalar(.0026 / b.radius).add(up).normalize()
      if (ground.waterAt(this.local) || station && arc(this.local, station.local, b.radius) < .001 ||
        !fieldClear(fieldSites(b.id), this.local, b.radius, .35) ||
        ground.rover && arc(this.local, ground.rover.up, b.radius) < .003) continue
      const core: Core = { world: b.id, point: this.local.toArray(), ut: world.ut, site: source(w, this.local),
        height: ground.radius(this.local) - datum(b, this.local), slope: ground.slopeAt(this.local, normal, .0005) }
      this.cargo = { core, in: 'Drill', progress: 0 }
      return w.say('Drill deployed · Stay within 4 m to collect the core.', 1)
    }
    w.say('No room for the drill. Move to open, solid ground.')
  }

  collect(w: Walker) {
    if (this.cargo && this.canCollect(w)) {
      this.cargo.in = 'Suit'
      this.cargo.progress = 0
      w.say('Core sealed · Board ' + this.ship.name + ' to transfer it.', 4)
    }
  }

  transfer() {
    const c = this.cargo
    if (c?.in === 'Suit' || c?.in === 'Kestrel' && !this.ship.mothership) c.in = this.ship.name
  }

  step(dt: number) {
    const c = this.cargo
    if (c?.in === 'Drill') {
      if (!landable(this.ship.world.get(c.core.world)) || retired(this.ship, c.core.world, c.core.ut)) this.cargo = undefined
      else c.progress = Math.min(1, c.progress + dt / 3)
    } else if (c && this.analysing && !this.ship.mothership) {
      c.progress += dt / 4
      if (c.progress < 1) return
      this.records.unshift(c.core)
      if (this.records.length > capacity) this.records.pop()
      this.index = 0
      this.cargo = undefined
    }
  }

  get page() {
    const { cargo, records, ship } = this
    const actions: LabAction[] = []
    const title = 'Science lab'
    if (cargo) {
      if (cargo.in === 'Drill') {
        actions.push('Recall without core')
        return { title, readout: this.status + ' · ' + body(cargo.core.world).name,
          tip: 'Land near the drill using Journal → Equipment. Collect the core on foot. Remote recall discards the core.', actions }
      }
      if (ship.mothership) return { title, readout: this.status, tip: 'Dock with Asteria to use the analyser.', actions }
      if (!this.analysing && !ship.paused) actions.push('Analyse sample')
      return { title, readout: this.status, actions, tip: ship.paused ? 'Resume flight to run the analyser.' :
        this.analysing ? 'Separating minerals · ' + round(cargo.progress) + '%' : 'Sealed core · Run a four-second analysis. The result will appear in Journal → Readings.' }
    }
    const selected = this.selected
    if (!selected) return { title, readout: 'Drill ready', tip: 'Land and walk outside. Open Field kit, deploy the drill and collect a core. Bring it aboard Asteria.', actions }
    if (records.length > 1) actions.push('Next core')
    return { title, readout: selected.site || body(selected.world).name, actions,
      tip: date(selected) + ' · ' + result(selected) + ' · Simulated mix. Drill ready for another sample.' }
  }

  use(key: string) {
    if (!this.page.actions.some(k => k === key)) return
    if (key === 'Analyse sample' && this.cargo) this.cargo.in = 'Analyser'
    if (key === 'Next core') this.index = (this.index + 1) % this.records.length
    if (key === 'Recall without core') this.cargo = undefined
  }

  readings() {
    return this.records.map(core => ({
      world: core.world, retired: retired(this.ship, core.world, core.ut), local: new Vector3().fromArray(core.point), title: 'Core · ' + title(core), fiction: true,
      detail: date(core) + ' · ' + Math.round(core.height * 1000) + ' m elevation · ' + core.slope.toFixed(1) + '° slope · ' + result(core),
    }))
  }

  snapshot() { return { cargo: this.cargo && { ...this.cargo }, records: [...this.records] } }

  load(data: ReturnType<Samples['snapshot']>) {
    const valid = ({ world, point, ut, height, slope, site }: Core) => isBodyId(world) && Array.isArray(point) &&
      point.length === 3 && point.every(Number.isFinite) && Math.abs(Math.hypot(...point) - 1) < 1e-5 &&
      Number.isFinite(ut) && ut >= EARLIEST && ut <= this.ship.world.ut &&
      Number.isFinite(height) && Number.isFinite(slope) && slope >= 0 && slope <= 90 && typeof site === 'string' && site.length <= 64
    const { cargo, records } = data
    if (!Array.isArray(records) || records.length > capacity || !records.every(valid)) return false
    if (cargo) {
      const { progress, core } = cargo
      if (!valid(core) || !Number.isFinite(progress) || progress < 0 || progress > 1 ||
        !(cargo.in === 'Asteria' && !progress || cargo.in === 'Analyser' && progress < 1 || cargo.in === 'Drill' || cargo.in === 'Kestrel' && this.ship.mothership && !progress)) return false
      this.local.fromArray(core.point)
    }
    this.cargo = cargo
    this.records.splice(0, this.records.length, ...records)
    return true
  }
}
