import { Euler, MathUtils, Quaternion, Vector3 } from 'three'

const look = new Vector3()
const posts = [new Vector3(-6, 0, 4), new Vector3(6, 0, 4)]
const shaft = new Vector3(0, -5, 0)
export const PULSE_SPEED = 160
const horizontal = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z)
type Outcome = 'relay' | 'silent'
type Log = { scans: number; progress: number; record?: Outcome; beacon?: number[]; flex?: (number | null)[] }

/** The ice camp stays between visits. A dive is a sortie, with its recording secured at the winch. */
export class Europa {
  readonly kind = 'europa'
  readonly position = new Vector3()
  readonly attitude = new Quaternion()
  private readonly angles = new Euler(0, 0, 0, 'YXZ')
  time = 0
  scans = 0
  readonly flex: (number | null)[] = [null, null]
  progress = 0
  private boring = false
  get stress() { return .5 + .5 * Math.sin(this.time * .86) }
  get drilling() { return this.boring && this.stress < .5 }
  get ready() { return this.progress === 1 }

  submerged = false
  private winch?: 'lower' | 'raise'
  private readonly origin = new Vector3()
  private elapsed = 0
  get inTransit() { return !!this.winch }
  readonly contact = new Vector3()
  readonly echo = new Vector3()
  private readonly outgoing = new Vector3()
  private readonly orbit = new Vector3()
  private delay = 0
  pingAge = Infinity
  ping = 0
  reply = 0
  home = false
  depthGoal = 5
  private chooseAt = Infinity
  get witnessed() { return this.chooseAt !== Infinity }
  beacon?: Vector3
  private decision?: Outcome
  record?: Outcome
  private returned = false
  get answered() { return this.decision === 'relay' }
  get depth() { return -this.position.y }
  get listening() { return this.delay > 0 }
  get fix() { return this.pingAge < 10 && !this.listening }
  get target() { return this.home ? shaft : this.echo }
  get dock() { return this.home && this.position.distanceTo(shaft) < 6 }
  get distance() { return this.position.distanceTo(this.target) }
  get yaw() { return this.angles.y }

  snapshot(): Log | undefined {
    if (this.scans) return { scans: this.scans, progress: this.progress, record: this.record, beacon: this.beacon?.toArray(), flex: [...this.flex] }
  }

  load(data: Log) {
    if (!data || ![0, 1, 2, 3].includes(data.scans) || !Number.isFinite(data.progress) ||
      data.progress < 0 || data.progress > 1 || data.progress && data.scans !== 3 ||
      data.record !== undefined && (data.progress !== 1 || !['relay', 'silent'].includes(data.record))) return false
    if (data.flex !== undefined) {
      if (!Array.isArray(data.flex) || data.flex.length !== 2 || !data.flex.every((n, i) =>
        n === null || (data.scans & (1 << i)) && Number.isInteger(n) && n >= 0 && n <= 100)) return false
      this.flex.splice(0, 2, ...data.flex)
    }
    if (data.beacon !== undefined) {
      const b = data.beacon
      if (data.progress !== 1 || !Array.isArray(b) || b.length !== 3 || !b.every(Number.isFinite) ||
        Math.hypot(b[0]!, b[2]!) > 139 || b[1]! > 0 || b[1]! < -70) return false
      this.beacon = new Vector3().fromArray(b)
    }
    this.scans = data.scans
    this.progress = data.progress
    this.record = data.record
    return true
  }

  camp() {
    this.submerged = this.boring = this.returned = false
    this.winch = undefined
    this.decision = undefined
    this.chooseAt = Infinity
    this.position.set(0, 1.68, this.ready ? 4.5 : 13)
    this.angles.set(0, 0, 0)
    this.look(0, 0)
    return this
  }

  private launch() {
    this.submerged = true
    this.home = false
    this.drift()
    this.winch = 'lower'
    this.elapsed = 0
    this.position.set(0, 7, 0)
    this.depthGoal = 5
    this.angles.set(0, 0, 0)
    this.look(0, 0)
    this.delay = 0
    this.pingAge = Infinity
  }

  look(pitch: number, yaw: number) {
    this.angles.x = MathUtils.clamp(this.angles.x + pitch, -1.5, 1.5)
    this.angles.y += yaw
    this.attitude.setFromEuler(this.angles)
  }

  heading(head?: Quaternion) {
    if (!head) return this.yaw
    look.set(0, 0, -1).applyQuaternion(head)
    return this.yaw + Math.atan2(-look.x, -look.z)
  }

  bearing(point: Vector3, yaw = this.yaw) {
    const delta = Math.atan2(this.position.x - point.x, this.position.z - point.z) - yaw
    return Math.atan2(Math.sin(delta), Math.cos(delta))
  }

  private get post() {
    return posts.findIndex((point, i) => !(this.scans & (1 << i)) && horizontal(this.position, point) < 3)
  }
  private get rig() { return horizontal(this.position, shaft) < 5 }
  get choosing() { return this.witnessed && !this.decision }
  private get close() { return this.position.distanceTo(this.contact) < 12 }

  get action() {
    if (this.winch) return ''
    if (!this.submerged) {
      if (this.scans !== 3) return this.post < 0 ? '' : this.post ? 'Read east gauge' : 'Read west gauge'
      if (!this.rig) return ''
      if (this.ready) return 'Launch submarine'
      if (this.boring || this.stress >= .5) return ''
      return this.progress ? 'Resume drill' : 'Start drill'
    }
    if (this.choosing) return this.time < this.chooseAt ? '' : 'Leave a beacon'
    if (this.dock) return 'Winch up'
    if (this.listening) return ''
    return this.home ? 'Ping shaft' : 'Ping contact'
  }

  get alternate() {
    if (!this.submerged || this.winch) return ''
    if (this.choosing) return this.time < this.chooseAt ? '' : 'Keep silent'
    if (this.decision) return ''
    return this.home ? 'Track contact' : 'Track shaft'
  }

  use(second = false) {
    if (!(second ? this.alternate : this.action)) return
    if (!this.submerged) {
      if (this.scans !== 3) {
        const post = this.post
        this.flex[post] = Math.round(this.stress * 100)
        this.scans |= 1 << post
      } else if (this.ready) this.launch()
      else this.boring = true
    } else if (this.choosing) {
      this.decision = second ? 'silent' : 'relay'
      if (!second) this.beacon = this.position.clone().add(new Vector3(0, 1.8, 0))
      this.home = true
      this.sound()
    } else if (second) {
      this.home = !this.home
      this.sound()
    } else if (this.dock) {
      this.winch = 'raise'
      this.elapsed = 0
      this.origin.copy(this.position)
    } else this.sound()
  }

  private sound() {
    this.ping++
    this.pingAge = 0
    this.outgoing.copy(this.home ? shaft : this.contact)
    // Compress the survey and slow the return for a perceptible, range-dependent delay.
    this.delay = .28 + 2 * this.position.distanceTo(this.outgoing) / PULSE_SPEED
  }

  ballast(metres: number) {
    if (this.submerged && !this.winch) this.depthGoal = MathUtils.clamp(this.depthGoal + metres, 3, 65)
  }

  step(dt: number, x: number, forward: number, boost: boolean, lift = 0) {
    this.time += dt
    if (this.winch) {
      this.elapsed += dt
      const up = this.winch === 'raise'
      // The winch centres the capsule under the bore before taking up the cable.
      const ride = this.elapsed - (up ? 2.4 : 0)
      if (ride < 0) this.position.lerpVectors(this.origin, shaft, MathUtils.smoothstep(this.elapsed, 0, 2.4))
      else {
        const f = MathUtils.smoothstep(ride, 0, 5)
        this.position.set(0, up ? -5 + 12 * f : 7 - 12 * f, 0)
        if (f === 1) {
          this.winch = undefined
          if (up) {
            const result = this.decision
            if (result) this.record = result
            this.camp()
            this.returned = !!result
          } else this.drift()
        }
      }
      return
    }
    const speed = this.submerged ? boost ? 9 : 5 : boost ? 3.8 : 1.7
    const stride = dt * speed / Math.max(1, Math.hypot(x, forward))
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), p = this.position
    p.x += (x * c - forward * s) * stride
    p.z -= (x * s + forward * c) * stride
    const scale = Math.min(1, (this.submerged ? 138 : 24) / Math.hypot(p.x, p.z))
    p.x *= scale
    p.z *= scale
    if (!this.submerged) {
      this.clear(shaft, 3.15)
      for (const post of posts) this.clear(post, 1.35)
      if (this.drilling) {
        this.progress = Math.min(1, this.progress + dt / 5)
        if (this.ready) this.boring = false
      }
      return
    }

    this.pingAge += dt
    const q = this.contact
    if (!this.witnessed) this.drift()
    else if (this.beacon && this.answered) {
      const t = this.time * .35
      const delta = this.orbit.set(this.beacon.x + 5 * Math.cos(t), this.beacon.y, this.beacon.z + 5 * Math.sin(t)).sub(q)
      q.addScaledVector(delta.clampLength(0, 3), 1 - Math.exp(-dt))
    } else if (this.decision) q.y = Math.max(-65, q.y - 1.7 * dt)
    if (this.delay > 0) {
      this.delay -= dt
      if (this.delay <= 0) {
        this.reply++
        this.echo.copy(this.outgoing)
        this.depthGoal = -this.target.y
        // Give the reply time to play before a repeated sonar input can commit a choice.
        if (!this.home && this.close) this.chooseAt = this.time + 2
      }
    }
    if (lift) this.ballast(-lift * dt * 6)
    p.y += MathUtils.clamp(-this.depthGoal - p.y, -dt * 4, dt * 4)
    if (Math.abs(p.y - q.y) < 3) this.clear(q, Math.sqrt(9 - (p.y - q.y) ** 2))
  }

  private drift() {
    this.contact.set(29 * Math.sin(this.time * .061), -32 + 5 * Math.sin(this.time * .08), -70 + 12 * Math.cos(this.time * .061))
  }

  private clear(centre: Vector3, radius: number) {
    const p = this.position, d = horizontal(p, centre)
    if (d >= radius) return
    p.x = centre.x + (d ? (p.x - centre.x) * radius / d : 0)
    p.z = centre.z + (d ? (p.z - centre.z) * radius / d : radius)
  }

  get log() {
    if (this.record === 'relay') return 'The beacon is still calling. A second voice joined it at dawn. The two have never repeated the same exchange.'
    if (this.record === 'silent') return 'The hydrophones are quiet now. On the last frame a thousand tiny lights close together like a single eye.'
    return ''
  }

  private guide(name: string, point: Vector3, head?: Quaternion) {
    const angle = this.bearing(point, this.heading(head)) * 180 / Math.PI
    const turn = Math.abs(angle) < 10 ? 'Ahead' : (angle > 0 ? 'Left ' : 'Right ') + Math.round(Math.abs(angle)) + '°'
    return name + ' · ' + turn + ' · ' + Math.ceil(horizontal(point, this.position)) + ' m'
  }

  report(head?: Quaternion) {
    if (this.winch) return this.winch === 'raise' ? 'Cable secured · Returning to camp' : 'Lowering through the ice…'
    if (this.submerged) {
      if (this.choosing) return 'It repeated our pulse backwards. Leave it a voice or let it go?'
      if (this.dock) return this.decision ? 'Winch in reach · Bring the recording up.' : 'Winch in reach · No recording yet.'
      if (this.home) return 'Follow the shaft beacon to the winch.'
      if (this.close) return 'In range · Send a pulse and listen.'
      if (this.listening) return 'Listening for the return…'
      if (this.fix) return 'Steer toward the amber dot. Ping again to refresh.'
      return 'Send a pulse. Ballast follows the echo depth.'
    }
    if (this.scans !== 3) {
      const point = posts[this.scans & 1 ? 1 : 0]!
      if (this.post >= 0) return 'Measure ice flex · ' + Math.round(this.stress * 100) + '%'
      return this.guide(this.scans ? 'One more gauge' : 'Read both amber gauges', point, head)
    }
    if (this.boring) return (this.drilling ? 'Boring' : 'Ice shifting · Drill on hold') + ' · ' + Math.floor(this.progress * 100) + '%'
    if (!this.rig) return this.guide('Approach the drill', shaft, head)
    if (this.returned) return this.log
    if (this.ready) return 'Shaft open · Floodlights ready.'
    return this.stress < .5 ? 'Ice slack · Engage now.' : 'Wait for slack ice · Stress ' + Math.round(this.stress * 100) + '%'
  }

  get status() { return this.report() }
  get note() { return this.status }
}
