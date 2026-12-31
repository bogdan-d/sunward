import { Euler, MathUtils, Quaternion, Vector3 } from 'three'

/** Strength of the wind, from about 0.2 to 1. The suit's microphones hear the same gusts. */
export const gust = (t: number) => .62 + .25 * Math.sin(.71 * t) + .13 * Math.sin(1.73 * t + 1.3)
/** Where the wind blows, in body coordinates. It carries dust from the rover's wheels the same way. */
export const windAt = (local: Vector3, out: Vector3) => out.set(1, .26, -.38).projectOnPlane(local).normalize()

// The same centreline and bed drive the rock mesh, scanner and collision envelope.
export const centre = (s: number) => 4 * Math.sin(.14 * s) + 2 * Math.sin(.26 * s)
export const floor = (s: number) => -.24 * s + .6 * Math.sin(.12 * s)
const station = (s: number, x: number, h: number) => new Vector3(centre(s) + x, floor(s) + h, -s)
export const targets = [station(25, -2.95, 4.9), station(62, 2.95, 4.9), station(91, -2.55, 1.25)] as const

const stages = ['trail', 'bunks', 'flight', 'descent', 'recovered', 'relay', 'seal'] as const
export const relays = ['“We hear our own voices below us.”', '“The crawler is driving itself.”'] as const
export const logs = {
  trail: 'A crawler reached Jezero without its driver. Read its memory and follow the wheel tracks before the dust covers them.',
  bunks: 'Crawler 04 · No driver since sol 91. A recording repeats “Find my bunk at Saffron. Look under the leaf.”',
  flight: 'Saffron · “Three suits left. Four of us. We rigged two relays in the shaft. Fly the scout up to each amber light.”',
  descent: 'The two relays agree. The missing team left a recorder at the bottom of the shaft. Descend on foot.',
  recovered: '“All four of us made orbit. The voice on the crawler belongs to the storm. It learnt our names.” A fifth voice asks for a ride. Relay the call or seal the channel?',
  relay: 'You relayed the call. A rescue tug found four survivors. The empty crawler now answers in your voice.',
  seal: 'You sealed the channel. Four survivors checked in from orbit. The fifth heartbeat on the tape matches the wind at Saffron.',
}

/** Progress belongs to the flight. The local storm and pilot only exist during the optional trip. */
export class LostExpedition {
  active = false
  time = 0
  stage: typeof stages[number] = 'trail'
  scans = 0

  get dust() { return Math.min(1, .12 + this.time / 85) }
  get log() { return logs[this.stage] }
  get finished() { return this.stage === 'relay' || this.stage === 'seal' }
  get goal() { return this.stage === 'trail' ? 'crawler' : this.stage === 'bunks' ? 'saffron' : this.stage === 'flight' || this.stage === 'descent' ? 'shelter' : undefined }

  start() {
    this.active = true
    this.time = 0
  }

  decide(choice: 'relay' | 'seal') {
    if (this.stage === 'recovered' && !this.active) this.stage = choice
  }

  snapshot() { return { stage: this.stage, scans: this.scans } }

  load(data: ReturnType<LostExpedition['snapshot']>) {
    if (!data || !stages.includes(data.stage) || !Number.isInteger(data.scans)) return false
    const n = data.scans
    const early = data.stage === 'trail' || data.stage === 'bunks'
    if (data.stage === 'flight' ? n < 0 || n > 2 : n !== (early ? 0 : 3)) return false
    this.stage = data.stage
    this.scans = n
    return true
  }
}

export class Rift {
  readonly kind = 'rift'
  readonly position = new Vector3(0, 1.68, 0)
  readonly attitude = new Quaternion()
  private readonly angles = new Euler(0, 0, 0, 'YXZ')
  private height = 1.68
  private message = ''
  private until = 0
  time = 0
  readonly drone: boolean

  constructor(private readonly trip: LostExpedition) {
    this.drone = trip.stage === 'flight'
  }

  get scans() { return this.trip.scans }
  get taken() { return this.trip.stage === 'recovered' }
  get status() { return this.drone ? 'Scout · ' + (this.scans === 3 ? 2 : this.scans ? 1 : 0) + '/2' : 'On foot · ' + Math.round(-floor(-this.position.z)) + ' m down' }

  look(pitch: number, yaw: number) {
    this.angles.x = MathUtils.clamp(this.angles.x + pitch, -1.55, 1.55)
    this.angles.y += yaw
    this.attitude.setFromEuler(this.angles)
  }

  lift(metres: number) {
    if (this.drone) this.height = MathUtils.clamp(this.height + metres, .75, 5.85)
  }

  step(dt: number, x: number, forward: number, boost: boolean, lift: number) {
    this.time += dt
    const c = Math.cos(this.angles.y), s = Math.sin(this.angles.y)
    const stride = dt * (this.drone ? boost ? 8 : 4 : boost ? 4 : 1.8) / Math.max(1, Math.hypot(x, forward))
    const p = this.position
    p.z = MathUtils.clamp(p.z - (x * s + forward * c) * stride, -96, 0)
    const mid = centre(-p.z)
    // Taper the boundary on approach so sliding along the wall never snaps the camera sideways.
    const shelter = targets[2]
    const edge = shelter.x + 1.05 - Math.max(0, Math.abs(p.z - shelter.z) - 2) * .8
    p.x = MathUtils.clamp(p.x + (x * c - forward * s) * stride, Math.max(mid - 2.64, edge), mid + 2.64)
    this.lift(lift * dt * 2.6)
    p.y = floor(-p.z) + this.height
  }

  private get station(): number {
    if (!this.drone) return this.taken ? -1 : 2
    if (this.scans === 3) return -1
    return this.scans === 1 || !this.scans && this.position.distanceToSquared(targets[1]) < this.position.distanceToSquared(targets[0]) ? 1 : 0
  }

  get action() {
    const target = targets[this.station]
    if (target && this.position.distanceTo(target) <= 2.5) return this.drone ? 'Scan relay' : 'Recover recorder'
    return ''
  }

  use() {
    if (!this.action) return
    if (!this.drone) this.trip.stage = 'recovered'
    else {
      const relay = this.station
      this.trip.scans |= 1 << relay
      this.message = 'Relay ' + (relay + 1) + ' · ' + relays[relay]
      this.until = this.time + 4
      if (this.scans === 3) this.trip.stage = 'descent'
    }
  }

  heading(head?: Quaternion) {
    if (!head) return this.angles.y
    const gaze = new Vector3(0, 0, -1).applyQuaternion(head)
    return this.angles.y + Math.atan2(-gaze.x, -gaze.z)
  }

  get altitude() { return this.height }

  get note() { return this.report() }

  report(head?: Quaternion) {
    if (this.taken) return 'Tape secured. Return outside and board Asteria to play it on Signal.'
    if (this.time < this.until) return this.message
    if (this.scans === 3 && this.drone) return 'Route mapped. Recall the scout, then enter on foot.'
    const target = targets[this.station]!
    // The scout holds clearance over a sloping bed. Compare altitudes above the local rock.
    const dy = target.y - floor(-target.z) - this.height
    const yaw = this.heading(head)
    const bearing = -Math.atan2(target.x - this.position.x, this.position.z - target.z) - yaw
    const steer = Math.cos(bearing) > .85 ? 'ahead' : Math.sin(bearing) > 0 ? 'left' : 'right'
    const hint = this.drone && Math.abs(dy) > 1 ? (dy > 0 ? ' · Rise' : ' · Lower') + (head ? ' · right stick' : '') : ''
    return (head ? '' : this.status + ' · ') + (this.drone ? 'Relay ' : 'Recorder ') + steer + ' · ' + Math.round(this.position.distanceTo(target)) + ' m' + hint
  }
}
