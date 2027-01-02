import { Vector3 } from 'three'
import { isBodyId, type BodyId } from '../data/bodies.ts'
import type { JournalEntry } from './journal.ts'
import { RESCUES } from './missions.ts'
import type { Ship } from './ship.ts'
import { starTemperature } from './thermal.ts'

const cadence = { Off: 0, Rare: 240, Normal: 80, Frequent: 20 }
type Frequency = keyof typeof cadence
const events = {
  distress: { title: 'Distress call', seconds: 600, action: 'Accept rescue', hold: 0, lost: 'The call went out to other rescue ships.' },
  failure: { title: 'Relay failure', seconds: 180, action: 'Test relays', hold: 0, lost: 'Cooling failed. The station ordered an evacuation.' },
  evacuation: { title: 'Evacuation', seconds: 300, action: 'Guide pods', hold: 4, lost: 'The pods launched without guidance. A tug is searching for them.' },
  wreck: { title: 'Drifting wreck', seconds: 360, action: 'Read recorder', hold: 3, lost: 'The wreck tumbled out of antenna range.' },
  meteors: { title: 'Meteor shower', seconds: 120, action: 'Collect spectra', hold: 3, lost: 'The last grains scattered before a spectrum could be taken.' },
  storm: { title: 'Solar storm', seconds: 90, action: 'Tune filter', hold: 3, lost: 'The storm passed. Navigation and radio links are clear.' },
  contact: { title: 'Unknown contact', seconds: 240, action: 'Track radar', hold: 2, lost: 'The echo slipped below the noise floor.' },
  transmission: { title: 'Broken signal', seconds: 180, action: 'Decode', hold: 0, lost: 'The transmitter fell silent mid-sentence.' },
  anomaly: { title: 'Double pulse', seconds: 300, action: 'Triangulate', hold: 4, lost: 'The two sources faded before the second fix.' },
}
type Kind = keyof typeof events
type Encounter = {
  kind: Kind
  world: BodyId
  remaining: number
  deferred: boolean
  variant: boolean
  phase: 'new' | 'tracking' | 'choice'
  progress: number
}

const choices: Partial<Record<Kind, string[]>> = {
  failure: ['Cut relay A', 'Cut relay B'],
  transmission: ['Tune 3 kHz', 'Tune 5 kHz'],
  wreck: ['Mark hazard', 'Send log'],
  contact: ['Hail', 'Stay quiet'],
}
const forward = new Vector3(), axis = new Vector3()
const cone = Math.cos(Math.PI / 12)
const logLimit = 48
const kindOfEvent = (s: string): s is Kind => typeof s === 'string' && Object.hasOwn(events, s)
const delay = (mode: Frequency) => cadence[mode] * (.75 + .5 * Math.random())
// Give the pilot time to respond even when a call arrives at 100×. Changing speed
// after reception still advances the original deadline at the selected rate.
const windowSeconds = (kind: Kind, rate: number) => Math.max(events[kind].seconds, 30 * rate)
const rescue = (id: BodyId) => RESCUES.find(job => job.id === id)

/** Arrivals use pilot time so a single accelerated orbit can't queue a backlog of alerts.
 * Once received, a call has a deadline in the same simulated seconds as a rescue. */
export class FlightEvents {
  private mode: Frequency = 'Normal'
  private wait = delay(this.mode)
  private seen: Kind[] = []
  private evacuation?: BodyId
  private current?: Encounter
  private message = ''
  private notice = 0
  private blocked = ''
  readonly direction = new Vector3(0, 0, -1)
  readonly records: JournalEntry[] = []

  constructor(readonly ship: Ship) {}

  get frequency() { return this.mode }

  setFrequency(value: Frequency) {
    if (value === this.mode) return
    this.mode = value
    this.wait = delay(value)
    if (value === 'Off') {
      this.current = undefined
      this.evacuation = undefined
      this.notice = 0
    }
  }

  private get storyRadio() {
    const { signal, story } = this.ship.missions
    return signal.listening && !story.complete && !signal.wreck?.lost
  }

  private get busy() {
    const s = this.ship, { missions: m } = s
    return !!(s.jumpTime || s.drive.active || s.impact || s.systems.lost || s.secured || s.walker || s.interior ||
      s.surveying || s.planning || s.preparing || s.docking || s.burn || s.field || s.ice || s.race || s.dive || s.weapons.selected || s.weapons.drill ||
      s.lab.pass || s.radar || s.clearance < Math.min(80, s.host.body.radius * .2) ||
      s.lost.active || m.active || m.light.active || this.storyRadio ||
      s.holding || s.approaching || s.host.body.kind === 'guest' || s.world.sandbox?.system)
  }

  get active() { return this.current && !this.busy ? this.current : undefined }
  get alert() {
    const e = this.active
    if (e && !e.deferred && e.phase === 'tracking') {
      if (this.blocked) return this.blocked + ' blocks the beam · Ops → Events'
      const aligned = forward.set(0, 0, -1).applyQuaternion(this.ship.attitude).dot(this.direction) >= cone
      return (aligned ? events[e.kind].action : 'Face the green diamond') + ' · ' + this.readout
    }
    return this.notice > 0 && !this.busy ? this.message : ''
  }
  get interference() { return this.active?.kind === 'storm' }
  get canListen() { return this.mode !== 'Off' && !this.current && !this.ship.paused && !this.busy && this.ship.host.exists }

  private notify(text: string) {
    this.message = text
    this.notice = 6
  }

  private station(id: BodyId) {
    return this.ship.traffic.find(c => c.host.body.id === id && c.role === 'Station' && c !== this.ship.missions.light.port)
  }

  private available(kind: Kind, id: BodyId) {
    const { ship } = this, host = ship.world.get(id)
    if (!host.exists || host !== ship.host) return false
    if (kind === 'storm') {
      const sun = ship.world.get('sun')
      return sun.exists && !!starTemperature(sun.body)
    }
    if (kind !== 'failure' && kind !== 'evacuation' && kind !== 'distress') return true
    if (ship.position.distanceTo(host.position) > host.body.radius * 8) return false
    if (kind !== 'distress') return this.station(id)?.lost === false
    const job = rescue(id)
    return !!job && !ship.missions.completed.has(job.name) && ship.missions.available(ship, job)
  }

  listen() {
    const { ship } = this
    if (!this.canListen) return
    const world = ship.host.body.id
    const pool = (Object.keys(events) as Kind[]).filter(kind => this.available(kind, world))
    // Deal each local possibility once before repeating, even on an explicit search.
    if (pool.every(kind => this.seen.includes(kind))) this.seen = this.seen.slice(-1)
    const fresh = pool.filter(kind => !this.seen.includes(kind))
    const kind = this.evacuation === world && pool.includes('evacuation') ? 'evacuation' : fresh[Math.floor(Math.random() * fresh.length)]!
    this.evacuation = undefined
    if (!this.seen.includes(kind)) this.seen.push(kind)
    this.wait = 0
    this.current = { kind, world, remaining: windowSeconds(kind, ship.rate), deferred: false, variant: Math.random() < .5, phase: 'new', progress: 0 }
    // Place sky phenomena just beyond the limb in a normal starting orbit.
    const bearing = Math.random() * Math.PI * 2
    this.direction.set(Math.cos(bearing), Math.sin(bearing), -.8).applyQuaternion(ship.attitude).normalize()
    this.aim(this.current)
    this.notify(this.title + ' · Ops → Events')
  }

  private aim({ kind, world }: Encounter) {
    const { ship } = this
    const source = kind === 'storm' ? ship.world.get('sun')
      : kind === 'distress' ? ship.traffic.find(c => c.name === rescue(world)?.name)
      : kind === 'failure' || kind === 'evacuation' ? this.station(world) : undefined
    if (source && !source.position.equals(ship.position)) this.direction.subVectors(source.position, ship.position).normalize()
    this.blocked = ''
    if (kind !== 'evacuation' || !source) return
    const range = ship.position.distanceTo(source.position)
    for (const body of ship.world.states) {
      if (!body.exists) continue
      const projection = axis.subVectors(body.position, ship.position).dot(this.direction)
      if (projection > 0 && projection < range && axis.addScaledVector(this.direction, -projection).lengthSq() < body.body.radius ** 2) {
        this.blocked = body.body.name
        break
      }
    }
  }

  get obscuredStation() {
    const e = this.active
    return e && this.blocked && e.kind === 'evacuation' ? this.station(e.world) : undefined
  }

  private heading({ kind, world }: Encounter) {
    const name = kind === 'distress' ? rescue(world)?.name
      : kind === 'failure' || kind === 'evacuation' ? this.station(world)?.name : undefined
    return events[kind].title + (name ? ' · ' + name : '')
  }

  get title() {
    const e = this.active
    return e ? this.heading(e) : 'Flight events'
  }

  get readout() {
    const e = this.active
    if (!e) return this.mode === 'Off' ? 'Receiver off' : this.busy ? 'Receiver on standby' : 'Listening · ' + this.mode
    const time = Math.ceil(e.remaining)
    const status = e.deferred ? 'Deferred' : e.phase === 'tracking' ? Math.floor(e.progress * 100 / events[e.kind].hold) + '%' : this.ship.host.body.name
    return status + ' · ' + Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0')
  }

  get tip() {
    const e = this.active
    if (this.mode === 'Off') return 'Choose a frequency to receive flight events.'
    if (this.ship.paused) return 'Resume flight to use the receiver.'
    if (this.ship.visitor.locked || this.ship.visitor.approaching) return 'Release the hold or abort the approach in Signal → The Visitor to listen.'
    if (this.storyRadio) return 'Mute the receiver in Ops → Signal to listen for local events.'
    if (this.ship.missions.active) return 'Finish the current assignment in Ops → Missions to receive local calls.'
    if (!e && this.alert && this.records[0]) return this.records[0].detail
    if (!e && this.ship.world.sandbox?.system) return 'Nobody calls this far from home.'
    if (!e) return this.busy ? 'Return to free flight to listen.' : 'Search now or wait for a local signal. Calls expire in flight time.'
    if (e.deferred) return 'The clock is still running. Resume to investigate or ignore to close the signal.'
    if (this.blocked) return this.blocked + ' blocks the guidance beam. Approach the station or wait for a clear line of sight.'
    const { kind, variant, phase, progress } = e
    if (phase === 'tracking') {
      const lead = kind === 'anomaly' && progress >= 2 ? 'First fix stored. Turn to the second pulse.'
        : kind === 'evacuation' && progress >= 2 ? 'First pod clear. Guide the second.'
        : events[kind].action + '.'
      return lead + ' Keep the nose within 15° of the bearing for ' + Math.ceil(events[kind].hold - progress) + ' s more.'
    }
    switch (kind) {
      case 'distress': {
        const job = rescue(e.world)!
        return job.crew + ' crew need a lift to ' + job.port + '. Accept to track ' + job.name + ' and start a three-hour rescue in Missions.'
      }
      case 'failure': return phase === 'new' ? 'Cooling pumps are tripping. Test both feeds and cut the shorted relay before the crew has to evacuate.'
        : (variant ? 'A draws 42 A · B draws 3 A.' : 'A draws 3 A · B draws 42 A.') + ' Cut the feed above 10 A. The other keeps the pumps running.'
      case 'evacuation': return 'Two escape pods need a guidance beam. Aim at the station and hold for two seconds per launch.'
      case 'wreck': return phase === 'new' ? 'A broken survey tug is shedding metal. Aim at its beacon to read the flight recorder.'
        : 'One packet left. Warn traffic about the debris or send the crew’s last log to their families.'
      case 'meteors': return 'A stream of bright grains is crossing your path. Point into the shower to measure their composition.'
      case 'storm': return 'Solar noise is disrupting navigation and radio. Aim sunward to calibrate a filter or wait for the storm to pass.'
      case 'contact': return phase === 'new' ? 'An unmarked echo is pacing us. Point the nose at it to resolve its outline.'
        : 'A sail is turning to face us. Identify yourself or keep the receiver passive.'
      case 'transmission': return phase === 'new' ? 'A damaged relay is repeating a fragment. Decode its pilot tone to find the voice channel.'
        : 'The voice channel is twice the pilot tone of ' + (variant ? '1.5' : '2.5') + ' kHz. Pick the matching frequency.'
      case 'anomaly': return 'Two pulses flash in sequence. Hold each bearing for two seconds to locate the source.'
    }
  }

  get actions(): string[] {
    const e = this.active
    if (!e || this.ship.paused || e.deferred || e.phase === 'tracking') return []
    return e.phase === 'choice' ? [...choices[e.kind]!] : [events[e.kind].action]
  }

  use(label: string) {
    const e = this.active
    const option = this.actions.indexOf(label)
    if (!e || option < 0 || !this.available(e.kind, e.world)) return
    const { kind, variant, world } = e
    if (kind === 'distress') {
      const job = rescue(world)!
      this.ship.missions.accept(this.ship, job)
    } else if (e.phase === 'new') {
      e.phase = events[kind].hold ? 'tracking' : 'choice'
    } else if (kind === 'failure') {
      if ((option === 0) === variant) this.finish('Isolated the short. Cooling is back online and the crew stayed aboard.', 'Cooling restored')
      else this.evacuate(e)
    } else if (kind === 'transmission') {
      if ((option === 0) === variant) this.finish(variant ? '“Tell the night shift the seeds took. We have green leaves.”' : '“The mirrors are open. Look for three flashes at dawn.”', 'Message recovered')
      else this.finish('The wrong channel carried only static. The last packet was lost.', 'Signal lost')
    } else if (kind === 'wreck') {
      this.finish(option === 0 ? 'Traffic control diverted two ships around the broken tug.' : 'The families received the last recording from the survey tug.', 'Packet delivered')
    } else if (kind === 'contact') {
      this.finish(option === 0 ? 'The sail flashed our call sign back, then folded into darkness.' : 'We kept quiet. The sail released a cloud of tiny listening dishes.', 'Contact logged')
    }
  }

  accepted(job: typeof RESCUES[number]) {
    if (this.current?.kind === 'distress' && this.current.world === job.id)
      this.finish('Accepted the call to take ' + job.crew + ' crew to ' + job.port + '.')
  }

  defer() {
    if (this.active) {
      this.active.deferred = true
      this.notice = 0
    }
  }

  resume() {
    if (this.active) this.active.deferred = false
  }

  ignore() {
    const e = this.active
    if (!e) return
    if (e.kind === 'failure') this.evacuation = e.world
    this.finish(e.kind === 'storm' ? 'Switched to the backup link and skipped the storm reading.' : this.expiry(e))
  }

  private expiry(e: Encounter) {
    return e.kind === 'evacuation' && e.progress >= 2 ? 'The first pod reached the tug. The second lost guidance.' : events[e.kind].lost
  }

  private finish(detail: string, notice = '') {
    const e = this.current!
    this.records.unshift({ title: this.heading(e), detail, world: e.world, fiction: true })
    if (this.records.length > logLimit) this.records.pop()
    this.current = undefined
    this.wait = 3 * delay(this.mode)
    this.notice = 0
    if (notice && !e.deferred && !this.busy) this.notify(notice)
  }

  private evacuate(e: Encounter, elapsed = 0) {
    this.finish(events.failure.lost)
    if (!this.seen.includes('evacuation')) this.seen.push('evacuation')
    this.current = { ...e, kind: 'evacuation', phase: 'new', remaining: windowSeconds('evacuation', this.ship.rate) - elapsed }
    this.aim(this.current)
    if (!e.deferred && !this.busy) this.notify(this.title + ' · Ops → Events')
  }

  /** Reconcile coverage even across a jump or save restore, when no flight time has passed. */
  sync() {
    if (this.evacuation && !this.available('evacuation', this.evacuation)) this.evacuation = undefined
    const e = this.current
    if (!e) return
    if (!this.available(e.kind, e.world)) return this.finish('Signal lost outside local coverage.')
    this.aim(e)
  }

  step(seconds: number, dt: number) {
    const { ship } = this
    if (this.mode === 'Off' || ship.paused || dt <= 0) return
    if (this.notice > 0) this.notice -= dt
    this.sync()
    const e = this.current
    if (!e) {
      if (!this.busy && ship.host.exists && (this.wait -= dt) <= 0) this.listen()
      return
    }
    e.remaining -= seconds
    if (e.remaining <= 0) {
      if (e.kind === 'failure' && e.remaining > -windowSeconds('evacuation', ship.rate)) this.evacuate(e, -e.remaining)
      else this.finish(this.expiry(e), 'Signal ended')
      return
    }
    if (e.deferred || this.busy || this.blocked || e.phase !== 'tracking') return
    if (forward.set(0, 0, -1).applyQuaternion(ship.attitude).dot(this.direction) < cone) return
    const previous = e.progress
    const hold = events[e.kind].hold
    e.progress = Math.min(hold, e.progress + dt)
    if (e.kind === 'anomaly' && e.progress >= 2 && previous < 2) {
      // A second fix requires a new pointing, even if a long frame spans both exposures.
      e.progress = 2
      axis.set(0, 1, 0).applyQuaternion(ship.attitude)
      this.direction.applyAxisAngle(axis, e.variant ? .9 : -.9)
      return
    }
    if (e.progress < hold) return
    switch (e.kind) {
      case 'contact': case 'wreck':
        e.phase = 'choice'
        this.notify('Reply ready · Ops → Events')
        break
      case 'evacuation': this.finish('Both pods reached the waiting tug. Every seat is accounted for.', 'Both pods safe'); break
      case 'storm': this.finish('Subtracted the solar noise. Navigation and radio links are clear.', 'Filter tuned'); break
      case 'meteors': this.finish(e.variant ? 'Strong sodium lines marked a trail of fragile comet dust.' : 'Iron and nickel dominated the shower. The grains came from a broken core.', 'Spectrum logged'); break
      case 'anomaly': this.finish(e.variant ? 'Two reflections traced the edges of a tumbling mirror.' : 'The pulses share a clock. A pair of dormant mapping probes woke together.', 'Sources located'); break
    }
  }

  snapshot() {
    return {
      frequency: this.mode, wait: this.wait, seen: [...this.seen], evacuation: this.evacuation, active: this.current && { ...this.current },
      direction: this.direction.toArray(), records: this.records.map(r => ({ ...r })),
    }
  }

  load(data: unknown): boolean {
    if (!data || typeof data !== 'object') return false
    const { frequency, wait, seen, evacuation, active: e, direction, records } = data as ReturnType<FlightEvents['snapshot']>
    if (typeof frequency !== 'string' || !Object.hasOwn(cadence, frequency) ||
      !Number.isFinite(wait) || wait < 0 || wait > 900 ||
      evacuation !== undefined && (frequency === 'Off' || e !== undefined || !isBodyId(evacuation)) ||
      !Array.isArray(seen) || seen.length > Object.keys(events).length || ![...seen].every(kindOfEvent) || new Set(seen).size !== seen.length ||
      !Array.isArray(direction) || direction.length !== 3 || ![...direction].every(Number.isFinite) || Math.abs(Math.hypot(...direction) - 1) > 1e-5 ||
      !Array.isArray(records) || records.length > logLimit) return false
    for (const r of records) {
      if (!r || r.fiction !== true || !r.world || !isBodyId(r.world) || typeof r.title !== 'string' || r.title.length > 64 ||
        typeof r.detail !== 'string' || r.detail.length > 145) return false
    }
    if (e !== undefined) {
      if (!e || frequency === 'Off' || !kindOfEvent(e.kind) || !isBodyId(e.world) || typeof e.variant !== 'boolean' || typeof e.deferred !== 'boolean' ||
        !Number.isFinite(e.remaining) || e.remaining <= 0 || e.remaining > windowSeconds(e.kind, 100) ||
        !Number.isFinite(e.progress) || e.progress < 0 || e.progress > events[e.kind].hold ||
        !['new', 'tracking', 'choice'].includes(e.phase) || e.phase === 'new' && e.progress !== 0 ||
        e.phase === 'tracking' && e.progress >= events[e.kind].hold ||
        e.phase === 'choice' && (!(e.kind in choices) || e.progress !== events[e.kind].hold) ||
        e.kind === 'distress' && !rescue(e.world)) return false
    }
    this.mode = frequency
    this.wait = wait
    this.seen = [...seen]
    this.evacuation = evacuation
    this.current = e && { ...e }
    this.direction.fromArray(direction).normalize()
    this.records.splice(0, this.records.length, ...records.map(({ title, detail, world }) => ({ title, detail, world, fiction: true })))
    this.notice = 0
    this.sync()
    return true
  }
}
