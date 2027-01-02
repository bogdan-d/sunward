import { MathUtils, Vector3, type Quaternion } from 'three'
import type { Body } from '../data/bodies.ts'
import { datum, hasSea, type Heights, shore } from './elevation.ts'
import { lunarStops, occupied } from './expeditions.ts'
import { arc, coordinates, echoes, landmarks } from './surface-nav.ts'
import { Surface } from './surface.ts'
import type { State } from './world.ts'

/** Worlds whose large landforms are known: measured, or made together with the view from space. */
export const hasGrid = ({ id, world }: Body) => !!world || ['moon', 'mars', 'mercury', 'earth'].includes(id)

const { RAD2DEG } = MathUtils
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
  readonly places: ReturnType<typeof landmarks>
  name = ''
  elevation = 0
  slope = 0
  daylight = 0
  searching = false
  noMatch = false
  alternative?: { from: string; distance: number }

  constructor(readonly host: State, readonly sun: Vector3, start: Vector3, heights?: Heights, name = '') {
    const places = [...landmarks(host.body.id), ...echoes.of(host.body, true) ?? []]
    this.places = host.body.id === 'moon' ? [...places, ...lunarStops] : places
    this.ground = new Surface(host)
    this.ground.heights = heights
    this.searching = !heights && hasGrid(host.body)
    this.pick(start, name)
  }

  get latitude() { return Math.asin(MathUtils.clamp(this.local.y, -1, 1)) * RAD2DEG }
  get longitude() { return Math.atan2(-this.local.z, this.local.x) * RAD2DEG }
  get canSearch() { return !this.searching && !this.noMatch && (!hasSea(this.host.body) || !!this.ground.heights) }
  private occupied(point: Vector3) {
    const { id, radius } = this.host.body
    return occupied(id, point, radius) || echoes.taken(this.host.body, point)
  }
  get hazard() {
    if (this.searching) return 'Surveying…'
    if (hasSea(this.host.body) && !this.ground.heights) return 'Water mask unavailable'
    if (this.ground.water) return 'Open water'
    if (this.occupied(this.local)) return 'Occupied site'
    if (this.slope > 12) return 'Too steep'
    return null
  }
  get status() { return this.hazard ?? 'Clear to land' }

  locate(latitude: number, longitude: number, name = '') {
    this.pick(coordinates(latitude, longitude), name)
    this.shift()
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
    this.shift()
  }

  /** Next to what the scan found, any level spot will do. */
  private shift() {
    if ((this.name === 'Echo' || this.name === 'Ruins') && this.hazard === 'Too steep') this.nearby()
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
      if (shore(this.host.body, ground.heights?.at(p) ?? 0)) continue
      if (!this.occupied(p) && ground.slopeAt(p) < 7) {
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
    return arc(this.local, ground.local, this.host.body.radius)
  }
}
