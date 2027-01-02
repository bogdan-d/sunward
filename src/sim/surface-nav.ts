import { MathUtils, Vector3 } from 'three'
import type { Body, BodyId } from '../data/bodies.ts'
import type { Surface } from './surface.ts'

const { DEG2RAD, RAD2DEG } = MathUtils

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

export function landmarks(id: BodyId) { return places[id] ?? [] }
/** Places that the instruments found, on top of those on every map. */
export const echoes = { of: (_: Body, _landing?: boolean): typeof places[BodyId] | undefined => undefined, taken: (_: Body, _at: Vector3) => false as boolean, calls: (_: Body) => false as boolean }

export function coordinates(latitude: number, longitude: number) {
  const lat = latitude * DEG2RAD, lon = longitude * DEG2RAD
  return new Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon))
}

/** Great-circle distance in km, retaining precision even for a few steps on a large world. */
export function arc(a: Vector3, b: Vector3, radius: number) {
  return 2 * radius * Math.asin(Math.min(1, a.distanceTo(b) / 2))
}

/** North-up, equidistant from the centre. The map, heading tape and ground markers use the same body-fixed axes. */
export class LocalFrame {
  readonly centre = new Vector3()
  readonly east = new Vector3()
  readonly north = new Vector3()

  constructor(up: Vector3, readonly radius: number) {
    this.align(up)
  }

  align(up: Vector3) {
    this.centre.copy(up)
    this.east.set(up.z, 0, -up.x)
    // On the axis, use the prime meridian as the reference for north.
    if (this.east.lengthSq() < 1e-20) this.east.set(0, 0, -1)
    this.east.normalize()
    this.north.crossVectors(up, this.east)
  }

  bearing(p: Vector3) {
    return (Math.atan2(p.dot(this.east), p.dot(this.north)) * RAD2DEG + 360) % 360
  }

  range(p: Vector3) { return arc(this.centre, p, this.radius) }

  /** East and north displacements, measured in km. */
  point(x: number, y: number, out = new Vector3()) {
    const d = Math.hypot(x, y), angle = d / this.radius
    const scale = d ? Math.sin(angle) / d : 0
    return out.copy(this.centre).multiplyScalar(Math.cos(angle))
      .addScaledVector(this.east, x * scale).addScaledVector(this.north, y * scale)
  }

  project(p: Vector3) {
    const angle = this.bearing(p) * DEG2RAD, distance = this.range(p)
    return { x: Math.sin(angle) * distance, y: Math.cos(angle) * distance }
  }
}

export interface Mark {
  readonly kind: 'landmark' | 'waypoint' | 'beacon' | 'rover'
  readonly local: Vector3
  name: string
  source?: 'scan' | 'station'
}

/** One log per world for the duration of a flight. Asteria always has its own bearing. */
export class SurfaceLog {
  readonly marks: Mark[]
  target?: Mark
  revision = 0
  private count = { beacon: 0, waypoint: 0 }

  constructor(body: Body) {
    this.marks = [...landmarks(body.id), ...echoes.of(body) ?? []].map(([name, lat, lon]) => ({ name, local: coordinates(lat, lon), kind: 'landmark' }))
    // The compass leads to what the pilot came for.
    if (echoes.calls(body)) this.target = this.marks.at(-1)
  }

  get editable() { return this.target?.kind === 'beacon' || this.target?.kind === 'waypoint' }

  /** Lynx is a navigation aid only while on foot. Keep it first, even on a crowded chart. */
  park(local?: Vector3) {
    if (this.marks[0]?.kind === 'rover') {
      if (this.target === this.marks[0]) this.target = undefined
      this.marks.shift()
    } else if (!local) return
    if (local) this.marks.unshift({ kind: 'rover', name: 'Lynx', local })
    this.revision++
  }

  add(kind: 'beacon' | 'waypoint', at: Vector3) {
    const name = (kind === 'beacon' ? 'Beacon ' : 'Waypoint ') + ++this.count[kind]
    const mark: Mark = { name, kind, local: at.clone() }
    this.marks.push(mark)
    this.revision++
    return mark
  }

  rename(name: string) {
    name = name.trim().slice(0, 24)
    if (!name || !this.target || !this.editable) return
    this.target.name = name
    this.target.source = undefined
    this.revision++
  }

  /** Only the instrument's own pin follows it. A renamed waypoint stays put. */
  instrument(source: 'scan' | 'station', at: Vector3) {
    const pin = this.marks.find(m => m.source === source)
    if (pin) {
      pin.local.copy(at)
      this.revision++
      return pin
    }
    const mark = this.add('waypoint', at)
    mark.source = source
    mark.name = source === 'scan' ? 'Scan site' : 'Field station'
    return mark
  }

  keepScan() {
    if (this.target?.source !== 'scan') return
    let i = 1
    while (this.marks.some(m => m.name === 'Scan ' + i)) i++
    this.rename('Scan ' + i)
  }

  remove(marker = this.target) {
    if (!marker || marker.kind !== 'waypoint' && marker.kind !== 'beacon') return
    const index = this.marks.indexOf(marker)
    if (index < 0) return
    this.marks.splice(index, 1)
    this.revision++
    if (this.target === marker) this.target = undefined
  }
}

// Width across the map, in km.
const spans = [0.1, 0.4, 2, 10, 50] as const

export class SurfaceMap {
  readonly frame: LocalFrame
  readonly home: Vector3
  private level = 1
  cursor?: Vector3
  get span() { return spans[this.level]! }
  get closest() { return this.level === 0 }
  get widest() { return this.level === spans.length - 1 }

  constructor(readonly log: SurfaceLog, centre: Vector3, ground: Surface) {
    this.frame = new LocalFrame(centre, ground.host.body.radius)
    this.home = ground.local
    this.select(log.target)
  }

  zoom(change: number) {
    this.level = MathUtils.clamp(this.level - Math.sign(change), 0, spans.length - 1)
  }

  select(mark?: Mark) {
    this.cursor = undefined
    this.log.target = mark
    const distance = this.frame.range(mark?.local ?? this.home)
    // Fit a nearby destination while keeping the local map useful for distant landmarks.
    if (distance < 0.47 * spans[spans.length - 1]!)
      while (!this.widest && distance > 0.47 * this.span) this.zoom(-1)
  }

  /** Draw and pick edge arrows in the same position, including when a destination is beyond the map. */
  locate(p: Vector3) {
    const { x, y } = this.frame.project(p)
    const extent = Math.max(Math.abs(x), Math.abs(y)) / 0.47
    const scale = Math.max(this.span, extent)
    return { u: 0.5 + x / scale, v: 0.5 - y / scale, outside: extent > this.span }
  }

  /** Normalized canvas coordinates. Tapping near a marker selects it without creating a duplicate. */
  pick(u: number, v: number) {
    const gap = (p: Vector3, visible: boolean) => {
      const location = this.locate(p)
      return location.outside && !visible ? Infinity : Math.hypot(location.u - u, location.v - v)
    }
    let nearest: Mark | undefined, limit = gap(this.home, true)
    for (const mark of this.log.marks) {
      const d = gap(mark.local, mark.kind === 'rover' || !this.cursor && mark === this.log.target)
      if (d < limit) { limit = d; nearest = mark }
    }
    if (limit < 0.028) this.select(nearest)
    else this.cursor = this.frame.point((u - 0.5) * this.span, (0.5 - v) * this.span)
  }

  save(name = '') {
    if (this.cursor) this.select(this.log.add('waypoint', this.cursor))
    this.log.rename(name)
  }
}
