import type { Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import { landable } from './elevation.ts'
import type { Ship } from './ship.ts'
import { arc, coordinates, landmarks } from './surface-nav.ts'
import type { State } from './world.ts'

function expedition(id: BodyId, port: string, site: readonly [string, number, number]) {
  const [name, lat, lon] = site
  return { name, id, port, local: coordinates(lat, lon) }
}

export const EXPEDITIONS = [
  expedition('moon', 'Selene', landmarks('moon').find(([name]) => name === 'Tycho')!),
  expedition('mars', 'Meridian', landmarks('mars').find(([name]) => name === 'Jezero crater')!),
  expedition('europa', 'Borealis', ['Ice camp', 12, 72]),
]

export const FIELD_RADIUS = 30 // km, including clearance to use the planner's search for level ground
type Expedition = typeof EXPEDITIONS[number]
type Stage = 'Scan' | 'Beacon' | 'Return'

/** One assignment follows the crew as they change craft. No timers run in the background. */
export class Missions {
  active?: Expedition
  stage: Stage = 'Scan'
  readonly completed = new Set<string>()
  receipt = ''

  available(ship: Ship, job: Expedition) {
    return landable(ship.world.get(job.id)) && ship.traffic.some(c => c.name === job.port && !c.lost)
  }

  accept(ship: Ship, job: Expedition) {
    if (this.active || ship.jumpTime || !this.available(ship, job)) return
    this.active = job
    this.receipt = ''
    this.stage = 'Scan'
    ship.target = ship.world.get(job.id)
  }

  scanned(id: BodyId) {
    if (this.active?.id === id && this.stage === 'Scan') this.stage = 'Beacon'
  }

  range(host: State, local: Vector3) {
    return this.active?.id === host.body.id ? arc(local, this.active.local, host.body.radius) : Infinity
  }

  plant(host: State, local: Vector3) {
    if (this.stage === 'Beacon' && this.range(host, local) <= FIELD_RADIUS) this.stage = 'Return'
  }

  docked(port: string) {
    if (this.active?.port !== port || this.stage !== 'Return') return
    this.completed.add(this.active.name)
    this.receipt = this.active.name + ' · Survey delivered'
    this.active = undefined
  }

  get objective() {
    const job = this.active
    return !job ? '' : this.stage === 'Scan' ? 'Scan for ' + job.name
      : this.stage === 'Beacon' ? 'Beacon · ' + job.name : 'Return to ' + job.port
  }

  save() {
    return { name: this.active?.name, stage: this.stage, completed: [...this.completed] }
  }

  restore(data: ReturnType<Missions['save']>) {
    const find = (name: string) => EXPEDITIONS.find(m => m.name === name)
    const { name, stage, completed } = data
    if (!Array.isArray(completed) || !completed.every(find) || !['Scan', 'Beacon', 'Return'].includes(stage)
      || name !== undefined && !find(name)) throw new Error('Invalid mission log.')
    this.active = name === undefined ? undefined : find(name)
    this.stage = stage
    for (const entry of completed) this.completed.add(entry)
  }
}
