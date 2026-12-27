import { MathUtils, Vector3, type Quaternion } from 'three'
import type { BodyId } from '../data/bodies.ts'
import { datum, type Heights } from './elevation.ts'
import { Surface } from './surface.ts'
import type { State } from './world.ts'

type Landmark = readonly [name: string, latitude: number, longitude: number]

// Lunar module locations (NASA NSSDCA), feature centres (USGS Gazetteer). East is positive.
const places: Partial<Record<BodyId, readonly Landmark[]>> = {
  moon: [
    ['Tycho', -43.3, -11.22],
    ['Apollo 11', 0.67416, 23.47314],
    ['Apollo 12', -3.0128, -23.4219],
    ['Apollo 14', -3.64589, -17.47194],
    ['Apollo 15', 26.13239, 3.6333],
    ['Apollo 16', -8.9734, 15.5011],
    ['Apollo 17', 20.1911, 30.7723],
  ],
  mars: [
    ['Olympus Mons', 18.65, -133.8],
    ['Valles Marineris', -14.01, -58.59],
    ['Jezero crater', 18.41, 77.69],
    ['Gale crater', -5.37, 137.81],
  ],
}

export const hasGrid = (id: BodyId) => ['moon', 'mars', 'mercury', 'earth'].includes(id)

const { DEG2RAD, RAD2DEG } = MathUtils
const forward = new Vector3(), across = new Vector3(), tangent = new Vector3()

function horizon(v: Vector3, up: Vector3) {
  v.projectOnPlane(up)
  // At the antipode every direction is equally short. Use one bearing for both the marker and the readout.
  if (v.lengthSq() < 1e-16) v.set(0, 1, 0).projectOnPlane(up)
  if (v.lengthSq() < 1e-16) v.set(1, 0, 0)
  return v.normalize()
}

/** A point fixed in the terrain's rotating frame. A separate probe keeps previews from tilting the live landing pads. */
export class Site {
  readonly ground: Surface
  get local() { return this.ground.local }
  readonly places: readonly Landmark[]
  name = ''
  elevation = 0
  slope = 0
  daylight = 0
  searching = false
  noMatch = false
  alternative?: { from: string; distance: number }

  constructor(readonly host: State, readonly sun: Vector3, start: Vector3, heights?: Heights, name = '') {
    this.places = places[host.body.id] ?? []
    this.ground = new Surface(host)
    this.ground.heights = heights
    this.searching = !heights && hasGrid(host.body.id)
    this.pick(start, name)
  }

  get latitude() { return Math.asin(MathUtils.clamp(this.local.y, -1, 1)) * RAD2DEG }
  get longitude() { return Math.atan2(-this.local.z, this.local.x) * RAD2DEG }
  get canSearch() { return !this.searching && !this.noMatch && (this.host.body.id !== 'earth' || !!this.ground.heights) }
  get hazard() {
    if (this.searching) return 'Surveying…'
    if (this.host.body.id === 'earth' && !this.ground.heights) return 'Water mask unavailable'
    if (this.ground.water) return 'Open water'
    if (this.slope > 12) return 'Too steep'
    return null
  }
  get status() { return this.hazard ?? 'Clear to land' }

  locate(latitude: number, longitude: number, name = '') {
    const lat = latitude * DEG2RAD, lon = longitude * DEG2RAD
    this.pick(new Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)), name)
  }

  pick(point: Vector3, name = '') {
    this.local.copy(point).normalize()
    this.name = name
    this.noMatch = false
    this.alternative = undefined
    this.daylight = Math.asin(MathUtils.clamp(this.local.dot(this.sun), -1, 1)) * RAD2DEG
    this.elevation = this.ground.radius(this.local) - datum(this.host.body, this.local)
    this.slope = this.ground.slopeAt(this.local)
  }

  mapped(heights?: Heights) {
    this.ground.heights = heights
    this.searching = false
    this.pick(this.local, this.name)
  }

  /** Move only on request. Search from a pad's width out to 25 km, keeping the original pin on failure. */
  nearby() {
    if (!this.canSearch) return
    const { local, ground } = this, r = this.host.body.radius
    const u = new Vector3(Math.abs(local.y) > 0.95 ? 1 : 0, 1, 0).projectOnPlane(local).normalize()
    const v = u.clone().cross(local), p = new Vector3()
    for (let i = 0; i < 320; i++) {
      const a = i * 2.4, radius = 0.012 * Math.pow(25 / 0.012, i / 319) / r
      p.copy(local).addScaledVector(u, Math.cos(a) * radius).addScaledVector(v, Math.sin(a) * radius).normalize()
      if (this.host.body.id === 'earth' && (ground.heights?.at(p) ?? 0) < 0.02) continue
      if (ground.slopeAt(p) < 7) {
        const from = this.name || 'previous pin'
        this.pick(p)
        this.alternative = { from, distance: r * Math.atan(radius) }
        return
      }
    }
    this.noMatch = true
  }

  /** Point at the actual pin once visible. On the far side guide along the horizon, never into the planet. */
  aim(ground: Surface, position: Vector3, out: Vector3) {
    const radius = datum(this.host.body, this.local) + this.elevation
    out.copy(this.local).applyQuaternion(this.host.spin)
    if (out.dot(ground.up) * position.distanceTo(this.host.position) >= radius)
      return out.multiplyScalar(radius).add(this.host.position).sub(position)
    return horizon(out, ground.up)
  }

  /** Downrange and crossrange, relative to the bow projected onto the local horizontal. */
  offsets(ground: Surface, attitude: Quaternion) {
    const { up } = ground
    horizon(tangent.copy(this.local).applyQuaternion(this.host.spin), up).multiplyScalar(this.range(ground))
    forward.set(0, 0, -1).applyQuaternion(attitude).projectOnPlane(up)
    if (forward.lengthSq() < 1e-12) forward.set(1, 0, 0).applyQuaternion(attitude).cross(up).negate()
    forward.normalize()
    across.crossVectors(forward, up)
    return { ahead: tangent.dot(forward), right: tangent.dot(across) }
  }

  /** Great-circle range avoids measuring through the planet, including when a pin is beyond the horizon. */
  range(ground: Surface) {
    return 2 * this.host.body.radius * Math.asin(Math.min(1, this.local.distanceTo(ground.local) / 2))
  }
}
