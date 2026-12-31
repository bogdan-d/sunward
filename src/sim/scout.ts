import { Matrix4, MathUtils, Vector3, type Quaternion } from 'three'
import { isBodyId, type Body, type BodyId } from '../data/bodies.ts'
import { EARLIEST, LATEST } from './clock.ts'
import { datum, groundKind } from './elevation.ts'
import { fieldSites, reach } from './expeditions.ts'
import { pressureAt } from './hazards.ts'
import type { JournalEntry } from './journal.ts'
import { sourcesAt } from './light.ts'
import { arc, LocalFrame } from './surface-nav.ts'
import type { Surface } from './surface.ts'
import type { State, World } from './world.ts'

const { clamp, RAD2DEG } = MathUtils
const zero = new Vector3(), basis = new Matrix4(), aim = new Vector3(), next = new Vector3(), away = new Vector3()
const want = new Vector3(), probe = new Vector3(), normal = new Vector3(), sun = new Vector3()

/** Distances are in km. The drone holds height above a smoothed terrain profile, between these limits. */
export const LINK = 0.6
// The part of a site's reach that lies outside its walls, in metres.
const BOARDING = 3.5
const LOWEST = 0.0012, HIGHEST = 0.08, LAUNCH = 0.0034, BEAM = 0.12
/** Pick up the station from this far away. */
export const STATION_REACH = 0.0035

const kindOf = (body: Body) => groundKind(body.template ?? body.id)
/** Boot traction. A slope steeper than its arctangent slides. */
export const traction = (body: Body) => kindOf(body) === 'ice' ? 0.42 : 0.85

const grounds = ['outcrop', 'hollow', 'level', 'steep', 'water'] as const
export type Ground = typeof grounds[number]
/** Slope in degrees. Relief in metres above the surrounding 15 m, elevation in km above the datum. */
export interface GroundScan {
  readonly world: BodyId
  readonly ut: number
  readonly local: Vector3
  readonly ground: Ground
  readonly slope: number
  readonly relief: number
  readonly elevation: number
}
/** Gravity in m/s², pressure in bar and the height of the brightest star in degrees. */
export interface Reading { readonly ut: number; readonly gravity: number; readonly pressure: number; readonly sun?: number }
export interface Station {
  readonly world: BodyId
  readonly local: Vector3
  readonly heading: Vector3
  readonly slope: number
  readonly elevation: number
  readonly first: Reading
  last: Reading
}
/** A journal entry with a place to return to. `ut` tells a recycled guest world from the one that was visited. */
export type FieldEntry = JournalEntry & { readonly world: BodyId; readonly local: Vector3; readonly ut: number }

/** Terrain comes from the same function as the ground underfoot. The material it suggests is illustrative. */
export function survey(ground: Surface, local: Vector3, ut: number): GroundScan {
  const { body } = ground.host
  const frame = new LocalFrame(local, body.radius), radius = ground.radius(local)
  let around = 0
  for (let i = 0; i < 8; i++) around += ground.radius(frame.point(0.015 * Math.cos(i * Math.PI / 4), 0.015 * Math.sin(i * Math.PI / 4), probe)) / 8
  const slope = ground.slopeAt(local, normal, 0.0015), relief = (radius - around) * 1000
  const kind: Ground = ground.waterAt(local) ? 'water' : slope > 0.9 * Math.atan(traction(body)) * RAD2DEG ? 'steep'
    : relief < -0.35 ? 'hollow' : relief > 0.35 || slope > 15 ? 'outcrop' : 'level'
  return { world: body.id, ut, local: local.clone(), ground: kind, slope, relief, elevation: radius - datum(body, local) }
}

export function measure(world: World, ground: Surface, local: Vector3): Reading {
  const { host } = ground, radius = ground.radius(local)
  const star = sourcesAt(world, host.position)[0]?.source
  const height = star && Math.asin(clamp(sun.subVectors(star.position, host.position).normalize()
    .dot(aim.copy(local).applyQuaternion(host.spin)), -1, 1)) * RAD2DEG
  return { ut: world.ut, gravity: 1000 * host.body.gm! / radius ** 2, pressure: pressureAt(host.body, radius - datum(host.body, local)), sun: height }
}

const metres = (km: number) => Math.round(km * 1000).toLocaleString('en') + ' m'
export const span = (km: number) => km < 1 ? metres(km) : km.toLocaleString('en', { maximumFractionDigits: km < 100 ? 1 : 0 }) + ' km'

function words(body: Body, ground: Ground): readonly [title: string, advice: string] {
  const kind = kindOf(body), rock = kind === 'ice' ? 'ice' : 'rock'
  const loose = kind === 'ice' ? 'frost' : kind === 'volcanic' ? 'ash' : body.id === 'earth' ? 'soil' : 'dust'
  switch (ground) {
    case 'outcrop': return ['Exposed ' + rock, 'Good place for a solid sample.']
    case 'hollow': return ['Sheltered hollow', 'Good place for loose ' + loose + '.']
    case 'level': return ['Level ground', 'Easy footing and mixed cover.']
    case 'steep': return ['Too steep', 'Boots would slip here. Scan nearby.']
    case 'water': return ['Open water', 'No ground to sample.']
  }
}

/** Report for the pilot. Only ground they can stand on becomes a destination. */
export function scanReport(scan: GroundScan, body: Body, walk: number) {
  const [title, advice] = words(body, scan.ground)
  const slope = scan.ground === 'water' ? '' : ' · Slope ' + Math.round(scan.slope) + '°'
  return title + slope + ' · ' + span(walk) + ' from your suit. ' + advice + (reachable(scan) ? ' Compass set.' : '')
}
export const reachable = ({ ground }: GroundScan) => ground !== 'steep' && ground !== 'water'

function air(bar: number) {
  return bar <= 0 ? 'No air' : bar >= 0.1 ? bar.toFixed(2) + ' bar' : Number((bar * 1000).toPrecision(2)) + ' mbar'
}
const sky = ({ sun }: Reading) => sun === undefined ? 'No sunlight' : sun < 0 ? 'Sun below horizon' : 'Sun ' + Math.round(sun) + '° up'
function elapsed(days: number) {
  const minutes = days * 1440
  return minutes < 90 ? Math.round(minutes) + ' min' : minutes < 2880 ? Math.round(minutes / 60) + ' h' : Math.round(days).toLocaleString('en') + ' days'
}

export function stationReport({ first, last, slope, elevation }: Station) {
  const days = last.ut - first.ut
  const change = Math.abs(days) * 1440 < 1 ? sky(last) : sky(first) + ' → ' + sky(last) + ' after ' + elapsed(Math.abs(days))
  return [last.gravity.toPrecision(4) + ' m/s²', air(last.pressure), 'Slope ' + Math.round(slope) + '°', 'Elevation ' + metres(elevation), change].join(' · ')
}

/** Everything that outlasts a walk. One station per world, plus the most recent scans and retrieved records. */
export class Scouting {
  readonly stations = new Map<BodyId, Station>()
  private scans: GroundScan[] = []
  private records: Station[] = []

  /** A recycled guest slot is a different world. Its predecessor's station went with it. */
  at(world: World, { body }: State) {
    const station = this.stations.get(body.id)
    if (station && !(body.kind === 'guest' && (world.sandbox?.spinSince(body.id) ?? station.first.ut) > station.first.ut)) return station
  }

  record(scan: GroundScan, radius: number) {
    // A second look at the same spot replaces the first.
    this.scans = this.scans.filter(s => s.world !== scan.world || s.local.distanceTo(scan.local) * radius > 0.008)
    this.scans.push(scan)
    if (this.scans.length > 24) this.scans.shift()
  }

  retrieve(station: Station) {
    if (this.stations.get(station.world) !== station) return
    this.stations.delete(station.world)
    this.records.push(station)
    if (this.records.length > 12) this.records.shift()
  }

  /** Stations in the field, for the equipment page. */
  equipment(): FieldEntry[] {
    return [...this.stations.values()].map(station => entry('Field station', station))
  }

  /** Newest first. */
  readings(world: World): FieldEntry[] {
    const scans = this.scans.map((s): FieldEntry => {
      const [title, advice] = words(world.get(s.world).body, s.ground)
      const relief = Math.abs(s.relief).toFixed(1) + ' m ' + (s.relief < 0 ? 'below' : 'above') + ' nearby ground'
      return { world: s.world, local: s.local, ut: s.ut, fiction: true, title,
        detail: ['Drone scan', 'Slope ' + Math.round(s.slope) + '°', relief, 'Elevation ' + metres(s.elevation)].join(' · ') + '. ' + advice }
    })
    return [...scans, ...this.records.map(s => entry('Station record', s))].sort((a, b) => b.ut - a.ut)
  }

  snapshot() {
    const pack = ({ local, heading, ...rest }: Station) => ({ ...rest, local: local.toArray(), heading: heading.toArray() })
    return {
      scans: this.scans.map(({ local, ...rest }) => ({ ...rest, local: local.toArray() })),
      stations: [...this.stations.values()].map(pack), records: this.records.map(pack),
    }
  }

  /** Leaves the current records alone if any part of the save is invalid. */
  load(data: ReturnType<Scouting['snapshot']>) {
    if (!data || ![data.scans, data.stations, data.records].every(Array.isArray)) return false
    const { scans, stations, records } = data
    if (scans.length > 24 || records.length > 12 || new Set(stations.map(s => s?.world)).size !== stations.length) return false
    if (!scans.every(s => s && placed(s) && bounded(s.ut, EARLIEST, LATEST) && grounds.includes(s.ground) && Number.isFinite(s.relief))) return false
    if (![...stations, ...records].every(s => s && placed(s) && unit(s.heading) && valid(s.first) && valid(s.last))) return false
    const unpack = ({ world, local, heading, slope, elevation, first, last }: typeof stations[number]): Station =>
      ({ world, local: new Vector3().fromArray(local), heading: new Vector3().fromArray(heading), slope, elevation, first: { ...first }, last: { ...last } })
    this.scans = scans.map(({ world, ut, local, ground, slope, relief, elevation }) =>
      ({ world, ut, local: new Vector3().fromArray(local), ground, slope, relief, elevation }))
    this.records = records.map(unpack)
    this.stations.clear()
    for (const s of stations) this.stations.set(s.world, unpack(s))
    return true
  }
}

function entry(title: string, station: Station): FieldEntry {
  const { world: id, local, last } = station
  return { title, world: id, local, ut: last.ut, fiction: true, detail: stationReport(station) }
}

const bounded = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
const unit = (a: number[]) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) && Math.abs(Math.hypot(...a) - 1) < 1e-5
const placed = (s: { world: BodyId; local: number[]; slope: number; elevation: number }) =>
  isBodyId(s.world) && unit(s.local) && bounded(s.slope, 0, 90) && Number.isFinite(s.elevation)
const valid = (r: Reading) => r && bounded(r.ut, EARLIEST, LATEST) && bounded(r.gravity, 0, 1e9) && bounded(r.pressure, 0, 1e9) &&
  (r.sun === undefined || bounded(r.sun, -90, 90))

/** An upright elliptical column around something solid. The drone slides around it or passes over the top. */
interface Column { readonly at: Vector3; readonly right: Vector3; readonly fore: Vector3; readonly a: number; readonly c: number; readonly top: number }

function columns(ground: Surface, home: Vector3, station?: Station) {
  const { host: { body }, local, parked, rover, stand, scale } = ground
  const column = (at: Vector3, a: number, height: number, c = a, turn?: Quaternion): Column => {
    const fore = turn ? new Vector3(0, 0, -1).applyQuaternion(turn).projectOnPlane(at).normalize() : new LocalFrame(at, 1).north.clone()
    return { at, fore, right: new Vector3().crossVectors(fore, at), a, c, top: ground.radius(at) + height }
  }
  const list = fieldSites(body.id).filter(s => arc(s.local, home, body.radius) < LINK + 0.02).map(s => column(s.local, (reach(s) - BOARDING) / 1000, 0.007))
  // The pilot, who stands still until recalled.
  list.push(column(home, 0.0007, 0.0021))
  // The hull with its wings and engines, from the feet to the top of the fins.
  if (parked) list.push(column(local, 0.025 * scale, stand + 0.012 * scale, 0.037 * scale, parked))
  if (rover) list.push(column(rover.up, 0.0026, 0.0024))
  if (station) list.push(column(station.local, 0.0011, 0.0018))
  return list
}

/** Square of the distance from the axis, where 1 is the wall. */
function depth({ at, right, fore, a, c }: Column, p: Vector3, radius: number) {
  away.subVectors(p, at)
  return (away.dot(right) * radius / a) ** 2 + (away.dot(fore) * radius / c) ** 2
}

/** A small survey drone, flown from its own camera while the pilot stands still. Positions are body-fixed, in km and real seconds. */
export class Scout {
  readonly up = new Vector3()
  readonly forward = new Vector3()
  readonly velocity = new Vector3()
  /** Direction to the ground under the survey ring, and its distance from the drone. */
  readonly spot = new Vector3()
  reach = 0
  /** Fades from 1 after each scan. */
  flash = 0
  floor: number
  radius: number
  private base: number
  private altitude = LAUNCH
  private pitch = 0
  private readonly columns: Column[]

  /** Keeps where the pilot stands and faces, so recall is exact. */
  constructor(readonly ground: Surface, readonly home: Vector3, readonly heading: Vector3, station?: Station) {
    this.up.copy(home)
    this.forward.copy(heading)
    this.floor = this.base = ground.radius(home)
    this.radius = this.base + LAUNCH
    this.columns = columns(ground, home, station)
    this.point()
  }

  /** There is no way up from beneath the hull. */
  get blocked() { return this.columns.some(c => depth(c, this.up, this.ground.host.body.radius) < 1 && this.radius < c.top) }
  /** The beam must see the surface, even when a vehicle hides the ring. */
  get obstructed() {
    const start = probe.copy(this.up).multiplyScalar(this.radius)
    const delta = next.copy(this.spot).multiplyScalar(this.ground.radius(this.spot)).sub(start)
    for (const c of this.columns) {
      const x = start.dot(c.right) / c.a, z = start.dot(c.fore) / c.c
      const dx = delta.dot(c.right) / c.a, dz = delta.dot(c.fore) / c.c
      // Minimize horizontal distance only on the part of the beam below the roof.
      const from = start.dot(c.at) - c.top, to = from + delta.dot(c.at)
      if (from > 0 && to > 0) continue
      const first = from > 0 ? from / (from - to) : 0
      const last = to > 0 ? from / (from - to) : 1
      const t = clamp(-(x * dx + z * dz) / Math.max(1e-12, dx * dx + dz * dz), first, last)
      if ((x + t * dx) ** 2 + (z + t * dz) ** 2 < 1) return true
    }
    return false
  }
  /** Clearance over the ground directly below. */
  get height() { return this.radius - this.floor }
  get range() { return arc(this.up, this.home, this.ground.host.body.radius) }
  get status() {
    const { range } = this
    return range > LINK - 0.01 ? 'Link limit · Turn back or recall the drone' : 'Drone · ' + metres(range) + ' out · ' + metres(this.height) + ' up'
  }

  look(pitch: number, yaw: number) {
    this.forward.applyAxisAngle(this.up, yaw)
    this.pitch = clamp(this.pitch + pitch, -1.5, 1.2)
  }

  /** A nudge from an on-screen button, in metres. */
  lift(distance: number) { this.altitude = clamp(this.altitude + distance / 1000, LOWEST, HIGHEST) }

  step(dt: number, x: number, ahead: number, climb: number, boost: boolean) {
    this.flash = Math.max(0, this.flash - dt / 0.8)
    // Keep each move shorter than the thinnest obstacle, even when a frame is late.
    const count = Math.ceil(dt * 60)
    for (let i = 0; i < count; i++) this.advance(dt / count, x, ahead, climb, boost)
    this.point()
  }

  private advance(dt: number, x: number, ahead: number, climb: number, boost: boolean) {
    const { up, forward, velocity, ground, home } = this, { radius } = ground.host.body
    want.crossVectors(forward, up).multiplyScalar(x).addScaledVector(forward, ahead).clampLength(0, 1).multiplyScalar(boost ? 0.022 : 0.009)
    want.addScaledVector(up, clamp(climb, -1, 1) * (boost ? 0.012 : 0.006))
    velocity.lerp(want, 1 - Math.exp(-4 * dt))
    const move = () => next.copy(up).multiplyScalar(this.radius).addScaledVector(velocity, dt).normalize()
    move()
    let deck = 0
    for (const column of this.columns) {
      const d = depth(column, next, radius)
      if (d >= 1) continue
      if (this.radius >= column.top) { deck = Math.max(deck, column.top); continue }
      if (d >= depth(column, up, radius)) continue
      // Outward normal of the ellipse at the current position.
      away.subVectors(up, column.at)
      const u = away.dot(column.right) / column.a ** 2, v = away.dot(column.fore) / column.c ** 2
      this.stop(away.copy(column.right).multiplyScalar(-u).addScaledVector(column.fore, -v))
      move()
    }
    if (arc(next, home, radius) > LINK && next.distanceToSquared(home) > up.distanceToSquared(home)) {
      this.stop(away.subVectors(up, home))
      move()
    }
    const rise = velocity.dot(up) * dt
    up.copy(next)
    forward.projectOnPlane(up).normalize()
    this.floor = ground.radius(up)
    // Ride over broad relief without passing every bump to the camera.
    this.base = MathUtils.damp(this.base, this.floor, 4, dt)
    const lowest = Math.max(LOWEST, deck && deck + LOWEST - this.base)
    this.altitude += rise
    if (this.altitude < lowest || this.altitude > HIGHEST) {
      velocity.projectOnPlane(up)
      this.altitude = Math.max(lowest, Math.min(HIGHEST, this.altitude))
    }
    this.radius = Math.max(this.base + this.altitude, this.floor + LOWEST)
  }

  /** Cancel motion along a direction in the local horizontal plane. */
  private stop(along: Vector3) {
    along.projectOnPlane(this.up).normalize()
    this.velocity.addScaledVector(along, -Math.max(0, this.velocity.dot(along)))
  }

  /** The ring follows the camera down to the terrain. With a level view it rests a little below the horizon, in easy reach. */
  private point() {
    const { up, ground, spot } = this
    const dip = Math.max(-this.pitch, 0.3, Math.asin(clamp(1.1 * this.height / BEAM, 0, 0.99)))
    aim.copy(this.forward).multiplyScalar(Math.cos(dip)).addScaledVector(up, -Math.sin(dip))
    const above = (t: number) => {
      const r = spot.copy(up).multiplyScalar(this.radius).addScaledVector(aim, t).length()
      return r > ground.radius(spot.divideScalar(r), 0.001)
    }
    let near = 0, far = 0
    for (let i = 1; i <= 12; i++) {
      far = BEAM * (i / 12) ** 2
      if (!above(far)) break
      near = far
    }
    for (let i = 0; i < 9 && far > near; i++) {
      const middle = (near + far) / 2
      if (above(middle)) near = middle
      else far = middle
    }
    above(far)
    this.reach = far
  }

  view(position: Vector3, attitude: Quaternion) {
    const { spin, position: origin } = this.ground.host
    position.copy(this.up).multiplyScalar(this.radius).applyQuaternion(spin).add(origin)
    aim.copy(this.forward).addScaledVector(this.up, Math.tan(this.pitch))
    attitude.setFromRotationMatrix(basis.lookAt(zero, aim, this.up)).premultiply(spin)
  }
}
