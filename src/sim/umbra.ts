import { Euler, MathUtils, Quaternion, Vector3 } from 'three'

/** Metres above the local crater floor. Keep the centre level under the installation. */
export function groundY(x: number, z: number) {
  return MathUtils.smoothstep(x * x + z * z, 16, 160) * (.31 * Math.sin(x * .21) * Math.cos(z * .16) +
    .15 * Math.sin(z * .35 + x * .26) + .061 * Math.sin(.42 * x - .72 * z))
}

export const stations = [new Vector3(-10, 0, -4), new Vector3(0, 0, -11), new Vector3(10, 0, -4)]
export const buried = new Vector3(13, 0, -9)
const rock = new Vector3()
const distance = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z)
const colors = ['amber', 'blue', 'green']
export const arcHalfWidth = Math.acos(.91)
const sector = (i: number) => i * 2 * Math.PI / 3
const guide = (angle: number) => new Vector3(22 * Math.sin(angle), 0, 22 * Math.cos(angle))
const lanes = [0, 1, 2].map(i => guide(sector(i)))
function inSector(v: Vector3, i: number) {
  const r = Math.hypot(v.x, v.z)
  return r >= 14 && r <= 30 && v.dot(lanes[i]!) >= 22 * r * Math.cos(arcHalfWidth) && distance(v, buried) >= 3
}

// A controlled pulse travels through an ideal, uniform layer at 1 m/ms.
// Subtract the squared range equations in pairs to cancel the quadratic terms.
function fix([a, b, c]: Vector3[], ranges: number[]) {
  if (!a || !b || !c) return
  const side = (p: Vector3, i: number) => (p.x ** 2 + p.z ** 2 - ranges[i]! ** 2) / 2
  const dx = b.x - a.x, dz = b.z - a.z, ex = c.x - a.x, ez = c.z - a.z
  const ab = side(b, 1) - side(a, 0), ac = side(c, 2) - side(a, 0)
  const det = dx * ez - dz * ex
  return new Vector3((ab * ez - ac * dz) / det, 0, (dx * ac - ex * ab) / det)
}

type Trace = { probes: number[][], open: boolean, tuned: number, choice?: 'wake' | 'rest' }
export const captions = [
  'A voice under the static. “We put our first sky here.”',
  '“We carried the stars with us when our sky went dark.”',
  '“Is there still someone up there to see them?”',
]

export class Umbra {
  readonly kind = 'umbra'
  readonly position = new Vector3()
  readonly attitude = new Quaternion()
  private readonly angles = new Euler(0, 0, 0, 'YXZ')
  readonly instruments: Vector3[] = []
  readonly ranges: number[] = []
  private readonly arrivals: number[] = []
  source?: Vector3
  inside = false
  private raised = -Infinity
  open = false
  get hatch() { return this.open ? Math.min(1, (this.time - this.raised) / 3) : 0 }
  tuned = 0
  choice?: Trace['choice']
  time = 0
  pulse = 0
  dial = 0
  private until = 0
  private message = ''

  snapshot(): Trace | undefined {
    if (this.instruments.length) return {
      probes: this.instruments.map(p => [p.x, p.z]), open: this.open, tuned: this.tuned, choice: this.choice,
    }
  }

  load(data: Trace) {
    if (!data || this.instruments.length || !Array.isArray(data.probes) || data.probes.length > 3 || typeof data.open !== 'boolean'
      || data.open && data.probes.length !== 3 || !Number.isInteger(data.tuned) || data.tuned < 0 || data.tuned > (data.open ? 3 : 0)
      || data.choice !== undefined && (data.tuned !== 3 || !['wake', 'rest'].includes(data.choice))) return false
    const positions: Vector3[] = []
    for (const point of data.probes) {
      if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) return false
      const at = new Vector3(point[0], 0, point[1])
      if (!inSector(at, positions.length)) return false
      positions.push(at)
    }
    positions.forEach(at => this.deploy(at))
    this.open = data.open
    this.tuned = data.tuned
    this.choice = data.choice
    return true
  }

  private deploy(at: Vector3) {
    this.instruments.push(new Vector3(at.x, groundY(at.x, at.z), at.z))
    this.arrivals.push(this.ranges.length)
    this.ranges.push(distance(at, buried))
    this.arrivals.sort((a, b) => this.ranges[a]! - this.ranges[b]!)
    this.source = fix(this.instruments, this.ranges)
  }

  visit() {
    this.inside = false
    this.headYaw = 0
    this.until = 0
    this.position.set(0, 1.68 + groundY(0, 38), 38)
    this.angles.set(0, 0, 0)
    this.look(0, 0)
    return this
  }

  private cross() {
    this.inside = !this.inside
    this.until = 0
    if (this.inside) this.position.set(0, 1.68, 10)
    else {
      this.position.copy(buried).setLength(12.7)
      this.position.y = 1.68 + groundY(this.position.x, this.position.z)
    }
    this.angles.set(0, 0, 0)
    this.look(0, 0)
  }

  leave() { if (this.inside) this.cross() }

  look(pitch: number, yaw: number) {
    this.angles.x = MathUtils.clamp(this.angles.x + pitch, -1.55, 1.55)
    this.angles.y += yaw
    this.attitude.setFromEuler(this.angles)
  }

  headYaw = 0
  get heading() { return this.angles.y + this.headYaw }

  step(dt: number, x: number, forward: number, boost: boolean) {
    this.time += dt
    if (!x && !forward) return
    const c = Math.cos(this.angles.y), s = Math.sin(this.angles.y)
    const stride = dt * (boost ? 4.2 : 1.7) / Math.max(1, Math.hypot(x, forward))
    const p = this.position, count = Math.ceil(stride / .3)
    const avoid = (v: Vector3, min: number) => {
      const d = distance(p, v)
      if (d >= min) return
      if (!d) { p.x = v.x + min; return }
      p.x = v.x + (p.x - v.x) * min / d
      p.z = v.z + (p.z - v.z) * min / d
    }
    for (let i = 0; i < count; i++) {
      p.x += (x * c - forward * s) * stride / count
      p.z -= (x * s + forward * c) * stride / count
      const factor = Math.min(1, (this.inside ? 12.5 : 52) / Math.hypot(p.x, p.z))
      p.x *= factor
      p.z *= factor
      avoid(rock, this.inside ? 3.5 : 4.7)
      for (const item of this.inside ? stations : this.instruments) avoid(item, 1.1)
      if (!this.inside && this.source) avoid(buried, 1.5)
    }
    p.y = 1.68 + (this.inside ? 0 : groundY(p.x, p.z))
  }

  get target() { return this.inside ? stations[this.tuned] : this.source ?? lanes[this.instruments.length] }
  get close() { return !!this.target && distance(this.position, this.target) <= 3.4 }
  get matching() { return this.inside && this.close && this.tuned < 3 }
  get channel() { return this.arrivals[this.tuned] }
  private get foot() {
    return new Vector3(this.position.x - 1.6 * Math.sin(this.heading), 0, this.position.z - 1.6 * Math.cos(this.heading))
  }
  get action() {
    if (this.inside) {
      if (this.choice || this.time < this.until) return ''
      if (this.tuned === 3) return 'Send the sky'
      return this.close ? 'Lock trace' : ''
    }
    if (this.source) return !this.close ? '' : !this.open ? 'Lift cover' : this.hatch === 1 ? 'Enter shaft' : ''
    return inSector(this.foot, this.instruments.length) ? 'Set geophone' : ''
  }

  get alternate() {
    if (!this.inside || this.choice || this.time < this.until) return ''
    return this.tuned === 3 ? 'Leave it dark' : this.close ? 'Next trace' : ''
  }

  use(second = false) {
    if (!(second ? this.alternate : this.action)) return
    this.pulse++
    if (!this.inside) {
      if (!this.source) this.deploy(this.foot)
      else if (this.open) this.cross()
      else {
        this.open = true
        this.raised = this.time
      }
    } else if (this.tuned === 3) this.choice = second ? 'rest' : 'wake'
    else if (second) this.dial = (this.dial + 1) % 3
    else {
      const match = this.dial === this.channel
      this.message = match ? captions[this.tuned++]! : 'Out of phase. Cycle traces until the two pulses overlap.'
      this.until = this.time + (match ? 3.5 : 1.2)
      if (match) this.dial = 0
    }
  }

  get log() {
    if (this.choice === 'wake') return 'The ceiling lit up with the stars above Asteria. A point of light stepped out of the picture and took a place beside Earth.'
    if (this.choice === 'rest') return 'The vault shut its eyes. In the silence the geophones recorded one last word, in your own language. “Goodnight.”'
    if (this.open) return 'The cover is open. Follow the white fix on the map. Carry the three recorded traces below.'
    if (this.source) return 'All three circles intersect at one point. Follow the white fix to investigate.'
    return 'A pulse is coming through the rock in a shadowed crater. Place three geophones around the dark structure and locate the pulse.'
  }

  get status() {
    if (this.inside) return this.choice ? 'Archive' : 'Traces matched · ' + this.tuned + '/3'
    return this.open ? 'Shaft open' : this.source ? 'Signal located' : 'Geophones · ' + this.instruments.length + '/3'
  }
  get note() {
    if (this.inside) {
      if (this.choice) return this.log
      if (this.time < this.until) return this.message
      if (this.tuned === 3) return 'Look back to the centre. Send a picture of Earth’s sky or leave the vault dark.'
      if (this.close) return 'Match the white pulse. Selected · ' + colors[this.dial]
    } else if (!this.source && this.action) return 'Plant the ' + colors[this.instruments.length] + ' sensor here. Its circle shows the range to the pulse.'
    if (this.open && this.hatch < 1) return 'Cover rising…'
    const p = this.target!
    const bearing = -Math.atan2(p.x - this.position.x, this.position.z - p.z) - this.heading
    const steer = Math.cos(bearing) > .95 ? 'ahead' : Math.sin(bearing) > 0 ? 'left' : 'right'
    const label = this.inside ? 'Pulsing panel' : this.source ? this.open ? 'Shaft' : 'Echo' : 'Survey arc ' + (this.instruments.length + 1)
    return label + ' · ' + steer + ' · ' + Math.round(distance(this.position, p)) + ' m'
  }
}
