import { MathUtils, Quaternion, Vector3 } from 'three'
import { body, isBodyId, type BodyId, type Kind } from '../data/bodies.ts'
import { EARLIEST, LATEST, utToDate } from './clock.ts'
import { datum } from './elevation.ts'
import { pressureAt } from './hazards.ts'
import type { JournalEntry } from './journal.ts'
import { sourcesAt } from './light.ts'
import { canOrbit } from './propulsion.ts'
import { LIGHT_SPEED } from './relativity.ts'
import type { Ship } from './ship.ts'
import type { State } from './world.ts'

export const instruments = ['Satellite', 'Descent probe', 'Telescope'] as const
export type Instrument = typeof instruments[number]
export const duration = { Satellite: 12, 'Descent probe': 48, Telescope: 8 }
const recovery = 8
const epsilon = 1e-8
const capacity = 128
const value = (x: number) => Number(x.toPrecision(4))
const degrees = (sine: number) => Math.asin(MathUtils.clamp(sine, -1, 1)) * MathUtils.RAD2DEG
const worlds: Kind[] = ['planet', 'moon', 'dwarf', 'asteroid']
const catalogued = (id: BodyId) => isBodyId(id) && worlds.includes(body(id).kind)
export const canStudy = (s: State) => s.exists && catalogued(s.body.id) && s.body.radius > 0
const unit = (a: number[]) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) && Math.abs(Math.hypot(...a) - 1) < 1e-5
const up = new Vector3(), ray = new Vector3(), local = new Vector3()
const rotation = new Quaternion(), identity = new Quaternion()

interface Flight {
  kind: Instrument
  host: State
  target: State
  position: Vector3
  normal: Vector3
  radial: Vector3
  radius: number
  elapsed: number
  returning: number
}
type Result = { kind: Instrument; world: BodyId; ut: number; detail: string }

function occulted(f: Flight) {
  if (f.host === f.target) return false
  ray.subVectors(f.target.position, f.position)
  up.subVectors(f.host.position, f.position)
  const t = MathUtils.clamp(up.dot(ray) / ray.lengthSq(), 0, 1)
  return up.addScaledVector(ray, -t).lengthSq() < f.host.body.radius ** 2
}

function period(f: Flight) {
  return 2 * Math.PI * Math.sqrt(f.radius ** 3 / f.host.body.gm!)
}

/** Circular coasting orbit. The powered probe clears the bay before its compressed dive,
 * then holds the rotating reference level (cloud tops on giants, no terrain simulation). */
function place(f: Flight, ship: Ship) {
  const { host, position, radial, radius, elapsed, returning } = f
  const probe = f.kind === 'Descent probe'
  const down = probe && elapsed === duration[f.kind]
  position.copy(radial)
  if (down) position.applyQuaternion(host.spin)
  let range = radius
  if (probe) {
    local.copy(position).applyQuaternion(rotation.copy(host.spin).invert())
    const level = datum(host.body, local)
    const p = Math.max(0, (elapsed - 5) / (duration[f.kind] - 5))
    range = level + (radius - level) * (1 - p) ** 4 * (1 + 4 * p)
  }
  if (returning) {
    const p = 1 - returning / recovery
    // Stop at the bow so a returning payload never passes through the cockpit.
    const bow = ray.set(0, 0, -.045).applyQuaternion(ship.attitude)
    const distance = up.subVectors(ship.position, host.position).add(bow).length()
    rotation.setFromUnitVectors(position, up.normalize())
    position.applyQuaternion(rotation.slerp(identity, 1 - p))
    range += (distance - range) * p
  }
  position.multiplyScalar(range).add(host.position)
}

export class OrbitalKit {
  readonly flights = new Map<Instrument, Flight>()
  private readonly log: Result[] = []
  selected: Instrument = 'Satellite'

  constructor(readonly ship: Ship) {}

  get block() {
    const { ship } = this, { host } = ship
    if (ship.mothership || ship.secured) return 'Return to Asteria and lift off or undock.'
    if (ship.impact || ship.systems.offline || ship.systems.lost) return 'Restore ship systems.'
    if (ship.jumpTime || ship.drive.active || ship.docking || ship.weapons.drill || ship.planning || ship.surveying) return 'Return to free flight.'
    if (host.body.system) return 'The kit is made for the worlds of the Sun.'
    const r = ship.position.distanceTo(host.position)
    if (!canStudy(host) || !canOrbit(host) || r > 6 * host.body.radius || r < host.body.radius + 1)
      return 'Enter orbit around a planet, moon or dwarf planet.'
    return ''
  }

  deploy(kind: Instrument) {
    if (this.block || this.flights.has(kind)) return false
    const { ship } = this, { host, world } = ship
    const side = instruments.indexOf(kind) - 1
    const position = new Vector3(side * .035, side ? .022 : .041, -.12).applyQuaternion(ship.attitude).add(ship.position)
    const radial = position.clone().sub(host.position), radius = radial.length()
    radial.normalize()
    const normal = radial.clone().cross(ray.subVectors(ship.velocity, world.motion(host.body.id)))
    if (normal.lengthSq() < 1e-12) normal.crossVectors(radial, Math.abs(radial.y) < .9 ? up.set(0, 1, 0) : up.set(1, 0, 0))
    const target = kind === 'Telescope' && canStudy(ship.target) ? ship.target : host
    this.flights.set(kind, { kind, host, target, position, normal: normal.normalize(), radial, radius, elapsed: 0, returning: 0 })
    return true
  }

  recall(kind: Instrument) {
    const f = this.flights.get(kind)
    if (!f || f.returning || this.block || this.ship.host !== f.host) return false
    f.returning = recovery
    return true
  }

  observe(kind: Instrument, target?: State) {
    const f = this.flights.get(kind)
    if (!f || f.returning || kind === 'Descent probe') return false
    if (target) {
      if (kind !== 'Telescope' || !canStudy(target) || this.ship.world.get(target.body.id) !== target) return false
      f.target = target
    }
    f.elapsed = 0
    return true
  }

  /** Flight seconds, after the world moves. Navigation changes never redirect a live exposure. */
  step(seconds: number) {
    if (!this.flights.size || seconds <= 0) return
    for (const [kind, f] of this.flights) {
      if (!canStudy(f.host) || !canOrbit(f.host) || f.host.body.radius >= f.radius) {
        this.flights.delete(kind)
        continue
      }
      if (f.returning) {
        if (this.ship.host !== f.host || this.block) f.returning = 0
        else if ((f.returning -= seconds) < epsilon) {
          this.flights.delete(kind)
          continue
        }
      }
      const probe = kind === 'Descent probe', done = f.elapsed === duration[kind]
      if (!probe || !done) f.radial.applyAxisAngle(f.normal, seconds * 2 * Math.PI / period(f))
      // Test visibility from the new orbit. A probe's height follows its descent clock instead.
      if (!probe) place(f, this.ship)
      if (!done && !f.returning && (probe || !this.ship.events.interference) && canStudy(f.target) && !occulted(f)) {
        const time = f.elapsed + seconds
        f.elapsed = time + epsilon >= duration[kind] ? duration[kind] : time
        // At the reference level the probe switches to a body-fixed radial.
        if (probe && f.elapsed === duration[kind]) f.radial.applyQuaternion(rotation.copy(f.host.spin).invert())
      }
      if (probe) place(f, this.ship)
      if (!done && f.elapsed === duration[kind]) {
        this.log.unshift({ kind, world: f.target.body.id, ut: this.ship.world.ut, detail: this.telemetry(f) })
        if (this.log.length > capacity) this.log.pop()
      }
    }
  }

  status(f: Flight) {
    if (f.returning) return 'Returning · ' + Math.ceil(f.returning - epsilon) + ' s'
    if (!canStudy(f.target)) return 'Target lost'
    const left = Math.ceil(duration[f.kind] - f.elapsed - epsilon)
    if (!left) return f.kind === 'Descent probe' ? 'At datum' : 'Logged'
    if (f.kind !== 'Descent probe' && this.ship.events.interference) return 'Solar noise · Reading held'
    if (occulted(f)) return 'Behind ' + f.host.body.name
    return (f.kind === 'Descent probe' ? 'Descending' : f.kind === 'Satellite' ? 'Mapping' : 'Exposing') + ' · ' + left + ' s'
  }

  telemetry(f: Flight) {
    const { host, position, target, kind } = f
    if (!canStudy(target)) return 'Choose another world.'
    if (kind === 'Telescope') {
      if (occulted(f)) return 'Below the horizon. Wait for the target to rise or choose another world.'
      const km = position.distanceTo(target.position)
      const angle = 2 * degrees(target.body.radius / km)
      const width = angle < 1 ? value(angle * 3600) + '″' : value(angle) + '°'
      return 'Disc ' + width + ' · Light time ' + value(km / LIGHT_SPEED) + ' s · Range ' + value(km) + ' km'
    }
    up.subVectors(position, host.position)
    const range = up.length()
    local.copy(up.normalize()).applyQuaternion(rotation.copy(host.spin).invert())
    if (kind === 'Descent probe') {
      const down = f.elapsed === duration[kind]
      const h = down ? 0 : Math.max(0, range - datum(host.body, local))
      const g = 1000 * host.body.gm! / range ** 2
      const pressure = pressureAt(host.body, h)
      const level = down ? 'Datum' : 'Altitude ' + value(h) + ' km'
      return level + ' · ' + value(g) + ' m/s² · ' + value(pressure) + ' bar' +
        (down && pressure ? ' · At 10 km ' + value(pressureAt(host.body, 10)) + ' bar' : '')
    }
    const source = sourcesAt(this.ship.world, host.position)[0]?.source
    const elevation = source && degrees(up.dot(ray.subVectors(source.position, host.position).normalize()))
    const light = elevation === undefined ? 'Dark' : 'Star altitude ' + elevation.toFixed(1) + '°'
    return degrees(local.y).toFixed(2) + '° lat · ' + (Math.atan2(-local.z, local.x) * MathUtils.RAD2DEG).toFixed(2) +
      '° lon · ' + light + ' · Orbit ' + value(period(f) / 60) + ' min'
  }

  equipment(): JournalEntry[] {
    return Array.from(this.flights.values(), f => ({
      title: f.kind, world: f.host.body.id, fiction: true,
      detail: this.status(f) + (f.kind === 'Telescope' ? ' · Aim ' + f.target.body.name : '') +
        ' · Range ' + value(f.position.distanceTo(this.ship.position)) + ' km. Recall from local orbit in Science → Orbital kit.',
    }))
  }

  readings(): JournalEntry[] {
    return this.log.map(({ kind, world, ut, detail }) => ({
      title: kind + ' · ' + body(world).name, world, fiction: true,
      detail: utToDate(ut).toISOString().slice(0, 19).replace('T', ' ') + ' UT · ' + detail,
    }))
  }

  snapshot() {
    return {
      selected: this.selected, log: this.log.map(r => ({ ...r })),
      flights: Array.from(this.flights.values(), ({ kind, host, target, normal, radial, radius, elapsed, returning }) => ({
        kind, host: host.body.id, target: target.body.id, normal: normal.toArray(), radial: radial.toArray(), radius, elapsed, returning,
      })),
    }
  }

  load(data: ReturnType<OrbitalKit['snapshot']>) {
    if (!data || !instruments.includes(data.selected) || !Array.isArray(data.log) || data.log.length > capacity ||
      !Array.isArray(data.flights) || data.flights.length > instruments.length) return false
    for (const r of data.log) {
      if (!r || !instruments.includes(r.kind) || !catalogued(r.world) || !Number.isFinite(r.ut) || r.ut < EARLIEST ||
        r.ut > LATEST || typeof r.detail !== 'string' || r.detail.length > 115) return false
    }
    const restored = new Map<Instrument, Flight>()
    for (const d of data.flights) {
      if (!d || !instruments.includes(d.kind) || restored.has(d.kind) || !catalogued(d.host) || !catalogued(d.target) ||
        d.kind !== 'Telescope' && d.host !== d.target || !unit(d.normal) || !unit(d.radial)) return false
      const { kind, radius, elapsed, returning } = d
      const host = this.ship.world.get(d.host), target = this.ship.world.get(d.target)
      if (!canStudy(host) || !canOrbit(host) || ![radius, elapsed, returning].every(Number.isFinite) || radius <= host.body.radius ||
        radius > 1e9 || elapsed < 0 || elapsed > duration[kind] || returning < 0 || returning > recovery) return false
      const normal = new Vector3().fromArray(d.normal), radial = new Vector3().fromArray(d.radial)
      if ((kind !== 'Descent probe' || elapsed < duration[kind]) && Math.abs(normal.dot(radial)) > 1e-5) return false
      const f = { kind, host, target, normal, radial, radius, elapsed, returning, position: new Vector3() }
      place(f, this.ship)
      restored.set(kind, f)
    }
    this.selected = data.selected
    this.log.splice(0, this.log.length, ...data.log.map(({ kind, world, ut, detail }) => ({ kind, world, ut, detail })))
    this.flights.clear()
    for (const [kind, f] of restored) this.flights.set(kind, f)
    return true
  }
}
