import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import { lakeFloor, landmarks } from './shore.ts'
import type { WeatherMode } from './weather.ts'

const layers = ['Shore air', 'Upper lake', 'Deep liquid']
const eye = 1.65

/** Metres in a fictional polar basin. Ballast sets a depth, while the
 * sounding below the hull always takes precedence over that command. */
export class Titan {
  readonly kind = 'titan'
  readonly position = new Vector3()
  readonly attitude = new Quaternion()
  private readonly angles = new Euler(0, 0, 0, 'YXZ')
  private readonly velocity = new Vector3()
  private readonly desired = new Vector3()
  private weather: WeatherMode = 'Local'
  private target = 0
  private floor = 0
  private samples: (number | null)[] = [null, null, null]
  private display = 0
  private result = ''
  time = 0
  launches = 0

  get speed() { return this.velocity.length() }
  get depth() { return Math.max(0, -this.position.y) }
  get submerged() { return this.position.y < 0 }
  get storm() {
    return this.weather === 'Storm' ? 1 : this.weather === 'Clear' ? 0 : .5 + .5 * Math.cos(this.time / 17)
  }
  get sounding() { return Math.max(0, -this.floor) }
  get action() { return !this.sounding ? 'Sample air' : this.depth >= 15 ? 'Sample deep liquid' : 'Sample lake' }
  get alternate() { return this.target || this.submerged ? 'Surface' : this.sounding > 5 ? 'Dive' : '' }
  get status() { return this.samples.filter(n => n !== null).length + '/3 samples' }
  private bearing() {
    const [x, z] = this.submerged ? landmarks.garden : landmarks.mouth
    const dx = x - this.position.x, dz = z - this.position.z
    const range = Math.hypot(dx, dz)
    const angle = Math.atan2(dx, -dz) + this.angles.y
    const turn = Math.round(Math.atan2(Math.sin(angle), Math.cos(angle)) * 180 / Math.PI)
    const name = this.submerged ? 'Crystals' : 'River mouth'
    if (range < 9) return name + ' nearby'
    return name + ' ' + Math.round(range) + ' m · ' + (Math.abs(turn) < 6 ? 'Ahead' : Math.abs(turn) + '° ' + (turn > 0 ? 'right' : 'left'))
  }

  get note() {
    if (this.display > 0) return this.result
    if (Math.hypot(this.position.x, this.position.z) > 348) return 'Survey limit · Turn back toward the basin'
    if (!this.sounding) return (this.storm > .35 ? 'Methane rain' : 'Coastal haze') + ' · Drive into the lake · ' + this.status
    return 'Depth ' + this.depth.toFixed(1) + ' m · Bed ' + this.sounding.toFixed(1) + ' m · ' +
      (!this.samples.includes(null) ? this.bearing() : this.sounding <= 5 ? 'Head into deeper water'
        : this.samples[2] == null && this.depth < 15 ? 'Sample below 15 m' : this.status)
  }

  launch(weather: WeatherMode) {
    this.launches++
    this.weather = weather
    this.display = this.target = this.time = 0
    this.velocity.setScalar(0)
    this.floor = lakeFloor(0, 0)
    this.position.set(0, this.floor + eye, 0)
    this.angles.set(0, 0, 0)
    this.look(0, 0)
    return this
  }

  look(pitch: number, yaw: number) {
    this.angles.x = MathUtils.clamp(this.angles.x + pitch, -1.4, 1.4)
    this.angles.y += yaw
    this.attitude.setFromEuler(this.angles)
  }

  ballast(metres: number) {
    this.display = 0
    this.target = MathUtils.clamp(this.target + metres, 0, Math.max(0, this.sounding - 2))
  }

  step(dt: number, x: number, forward: number, boost: boolean, lift = 0) {
    this.time += dt
    this.display -= dt
    const c = Math.cos(this.angles.y), s = Math.sin(this.angles.y), p = this.position
    this.desired.set(c * x - s * forward, 0, -s * x - c * forward).clampLength(0, 1)
      .multiplyScalar((boost ? 11 : 5) * (this.submerged ? .68 : 1))
    this.velocity.lerp(this.desired, 1 - Math.exp(-dt * 4))
    const x0 = p.x, z0 = p.z
    p.addScaledVector(this.velocity, dt)
    const radius = Math.hypot(p.x, p.z)
    if (radius > 350) { p.x *= 350 / radius; p.z *= 350 / radius }
    const land = lakeFloor(p.x, p.z)
    // Keep wheels on traversable banks and out of the landing station.
    if (land > Math.max(0, this.floor) + .8 * this.speed * dt || (this.submerged && land > p.y - 1)) {
      p.x = x0
      p.z = z0
      this.velocity.setScalar(0)
    } else this.floor = land
    if (lift && this.submerged) this.ballast(-lift * dt * 6)
    this.target = Math.min(this.target, Math.max(0, this.sounding - 2))
    const y = this.target > 0 ? -this.target : eye + Math.max(0, this.floor)
    p.y = Math.max(this.floor + (this.floor <= -2 ? 2 : eye), p.y + MathUtils.clamp(y - p.y, -dt * 4, dt * 4))
  }

  use(second = false) {
    if (second) {
      if (this.alternate) this.ballast(this.target || this.submerged ? -this.target : 18)
      return
    }
    const i = !this.sounding ? 0 : this.depth >= 15 ? 2 : 1
    const value = i ? Math.round(this.depth * 10) / 10 : Math.round(100 * this.storm)
    this.samples[i] = value
    this.result = this.reading(i, value) + ' · ' + this.status
    this.display = 4
  }

  private reading(i: number, value: number) {
    if (!i) return 'Nitrogen with methane · Rain intensity ' + value + '%'
    const bar = 1.47 + value * .0062
    return (i === 1 ? 'Methane-rich liquid' : 'Ethane-enriched layer') + ' · ' + value + ' m · ' + bar.toFixed(2) + ' bar'
  }

  get records() {
    return this.samples.flatMap((n, i) => n === null ? [] : [{
      title: 'Titan · ' + layers[i], world: 'titan' as const, fiction: true, detail: this.reading(i, n),
    }])
  }

  snapshot() { return [...this.samples] }
  load(values: unknown) {
    if (!Array.isArray(values) || values.length !== 3 || !values.every((n, i) =>
      n === null || Number.isFinite(n) && n >= (i === 2 ? 15 : 0) && n <= (i === 1 ? 15 : 100))) return false
    this.samples = [...values]
    return true
  }
}
