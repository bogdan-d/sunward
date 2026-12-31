import type { Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import { landable } from './elevation.ts'
import { LastLight } from './last-light.ts'
import { Investigation } from './investigation.ts'
import type { Ship } from './ship.ts'
import { Signal } from './signal.ts'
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

export const RESCUES = [
  { name: 'Tern', id: 'moon', port: 'Selene', crew: 2 },
  { name: 'Osprey', id: 'earth', port: 'Aurora', crew: 3 },
  { name: 'Kite', id: 'mars', port: 'Meridian', crew: 4 },
] as const
const jobs = [...EXPEDITIONS, ...RESCUES]

export const FIELD_RADIUS = 30 // km, including clearance to use the planner's search for level ground
type Assignment = typeof jobs[number]
type Stage = 'Scan' | 'Beacon' | 'Return' | 'Intercept' | 'Transfer' | 'Expired'

/** One assignment follows the crew as they change craft. Only active flight advances the clock. */
export class Missions {
  light = new LastLight()
  readonly signal = new Signal()
  readonly story = new Investigation()
  active?: Assignment
  stage: Stage = 'Scan'
  readonly completed = new Set<string>()
  receipt = ''
  remaining = 0
  progress = 0

  available(ship: Ship, job: Assignment) {
    const present = (name: string) => ship.traffic.some(c => c.name === name && !c.lost)
    if (!present(job.port)) return false
    // The source can be lost after the crew or science data have already left.
    if (this.active === job && this.stage === 'Return') return true
    return 'crew' in job ? present(job.name) : landable(ship.world.get(job.id))
  }

  accept(ship: Ship, job: Assignment) {
    if (this.active || ship.jumpTime || !this.available(ship, job)) return
    this.active = job
    this.receipt = ''
    this.progress = this.remaining = 0
    if ('crew' in job) {
      this.stage = 'Intercept'
      this.remaining = 3 * 3600
      ship.track(ship.traffic.find(c => c.name === job.name))
      ship.events.accepted(job)
      return
    }
    this.stage = 'Scan'
    ship.target = ship.world.get(job.id)
  }

  get rescue() { return this.active && 'crew' in this.active ? this.active : undefined }

  get distress() {
    return this.stage === 'Intercept' || this.stage === 'Transfer' ? this.rescue : undefined
  }

  canTransfer(ship: Ship) {
    const craft = ship.contact
    if (!craft || craft.name !== this.distress?.name || craft.lost || ship.jumpTime || ship.impact || ship.secured ||
      ship.drive.active || ship.systems.cutout || ship.systems.lost) return false
    const range = craft.range(ship)
    return range >= 0.07 && range <= 0.16 && craft.speed(ship) < 0.001
  }

  transfer(ship: Ship) {
    if (this.stage === 'Intercept' && this.canTransfer(ship)) this.stage = 'Transfer'
  }

  /** Life support uses flight seconds. The five-second lock uses uninterrupted pilot time. */
  advance(seconds: number) {
    if (!this.distress) return
    this.remaining = Math.max(0, this.remaining - seconds)
    if (!this.remaining) this.stage = 'Expired'
  }

  lock(ship: Ship, dt: number) {
    if (this.stage !== 'Transfer' || !this.active) return
    if (!this.canTransfer(ship)) {
      this.stage = 'Intercept'
      this.progress = 0
      return
    }
    this.progress = Math.min(1, this.progress + dt / 5)
    if (this.progress >= 1) this.stage = 'Return'
  }

  scanned(id: BodyId) {
    if (this.active?.id === id && this.stage === 'Scan') this.stage = 'Beacon'
  }

  range(host: State, local: Vector3) {
    return this.active?.id === host.body.id && 'local' in this.active ? arc(local, this.active.local, host.body.radius) : Infinity
  }

  plant(host: State, local: Vector3) {
    if (this.stage === 'Beacon' && this.range(host, local) <= FIELD_RADIUS) this.stage = 'Return'
  }

  docked(port: string) {
    if (this.active?.port !== port || this.stage !== 'Return') return
    this.completed.add(this.active.name)
    this.receipt = this.rescue ? this.rescue.name + ' · ' + this.rescue.crew + ' crew safe' : this.active.name + ' · Survey delivered'
    this.end()
  }

  end() {
    this.active = undefined
    this.stage = 'Scan'
    this.remaining = this.progress = 0
  }

  get objective() {
    const job = this.active
    if (this.stage === 'Expired' && job) return job.name + ' · Signal lost'
    if (this.distress) return this.stage === 'Transfer' ? 'Transfer · ' + Math.floor(this.progress * 100) + '%'
      : 'SOS · ' + this.distress.name + ' · ' + Math.ceil(this.remaining / 60) + ' min'
    return !job ? '' : this.stage === 'Scan' ? 'Scan for ' + job.name
      : this.stage === 'Beacon' ? 'Beacon · ' + job.name : 'Return to ' + job.port
  }

  save() {
    return { name: this.active?.name, stage: this.stage, completed: [...this.completed], remaining: this.remaining, progress: this.progress }
  }

  restore(data: ReturnType<Missions['save']>) {
    const find = (name: string) => jobs.find(m => m.name === name)
    const { name, stage, completed, remaining = 0, progress = 0 } = data
    const job = name === undefined ? undefined : find(name)
    const stages = job && 'crew' in job ? ['Intercept', 'Transfer', 'Expired', 'Return'] : ['Scan', 'Beacon', 'Return']
    if (!Array.isArray(completed) || completed.length > jobs.length || !completed.every(find)
      || name !== undefined && (!job || !stages.includes(stage)) || !Number.isFinite(progress) || progress < 0 || progress > 1
      || !Number.isFinite(remaining) || remaining < 0 || remaining > 10800) throw new Error('Invalid mission log.')
    this.active = job
    this.stage = job ? stage : 'Scan'
    this.remaining = remaining
    this.progress = progress
    for (const entry of completed) this.completed.add(entry)
  }
}
