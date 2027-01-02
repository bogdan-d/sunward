import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { datum } from './elevation.ts'
import { fieldClear, fieldSites, slidePast, reach, type FieldSite } from './expeditions.ts'
import { measure, reachable, scanReport, Scout, span, STATION_REACH, stationReport, survey, traction, type Station } from './scout.ts'
import type { Umbra } from './umbra.ts'
import type { Titan } from './titan.ts'
import type { Europa } from './europa.ts'
import { Rift, type LostExpedition } from './rift.ts'
import { Gallery } from './gallery.ts'
import { G } from './propulsion.ts'
import type { Ship } from './ship.ts'
import { Rover } from './rover.ts'
import type { Surface } from './surface.ts'
import { arc, type SurfaceLog, type SurfaceMap } from './surface-nav.ts'

const zero = new Vector3(), basis = new Matrix4(), direction = new Vector3(), step = new Vector3()
const want = new Vector3(), drive = new Vector3(), downhill = new Vector3()
const EYE = 0.00168
/** Turns to try, in radians, when the way ahead is under water */
const SHORE = [0.45, -0.45, 0.9, -0.9, 1.3, -1.3]

/** Body-fixed locomotion in km and real seconds. Planetary rotation is applied once, when placing the camera. */
export class Walker {
  readonly position = new Vector3()
  readonly attitude = new Quaternion()
  readonly up = new Vector3()
  readonly forward = new Vector3()
  readonly velocity = new Vector3()
  private readonly normal = new Vector3()
  private floor: number
  private readonly grip: number
  private impact = 0
  private sinceLanding = 0
  height = 0
  grounded = true
  slope = 0
  sliding = false
  map?: SurfaceMap
  vehicle?: Rover
  magnification = 1
  gallery?: Gallery | Titan | Europa | Rift | Umbra
  /** Set while the pilot flies the survey drone. Position, up and attitude then follow its camera. */
  scout?: Scout
  readonly lost?: LostExpedition
  private time = 0
  private message = ''
  private until = 0
  private checked = 0
  get lake() { return this.gallery?.kind === 'titan' ? this.gallery : undefined }
  get sub() { return this.dive ?? this.lake }
  get polar() { return this.gallery?.kind === 'umbra' ? this.gallery : undefined }
  get alternate() { return this.sub?.alternate || this.polar?.alternate || '' }
  get rift() { return this.gallery?.kind === 'rift' ? this.gallery : undefined }
  get flying() { return this.sub?.submerged || this.rift?.drone || !!this.scout }
  get dive() { return this.gallery?.kind === 'europa' ? this.gallery : undefined }
  get returnLabel() {
    if (this.scout) return 'Recall drone'
    if (this.lake) return this.lake.submerged ? 'Recall to shore' : 'Board ship'
    if (this.polar) return this.polar.inside ? 'Return outside' : 'Board ship'
    return this.rift?.drone ? 'Recall scout' : this.dive?.submerged ? 'Recall sub' : this.gallery && !this.dive ? 'Return outside' : 'Board ship'
  }
  private readonly sites: readonly FieldSite[]
  private inspected?: FieldSite

  constructor(readonly ground: Surface, pose: Quaternion, private pitch: number, readonly log: SurfaceLog,
    private readonly ship: Ship) {
    if (ship.lost.active) this.lost = ship.lost
    this.sites = fieldSites(ground.host.body.id)
    const { local, host } = ground
    log.park(ground.rover?.up)
    this.up.set(0.032, 0, 0.053).multiplyScalar(ground.scale).applyQuaternion(pose).addScaledVector(local, host.body.radius).normalize()
    this.forward.copy(local).projectOnPlane(this.up).normalize()
    this.grip = traction(host.body)
    this.floor = ground.radius(this.up)
    this.contact()
    this.place()
  }

  get distance() { return arc(this.up, this.ground.local, this.ground.host.body.radius) }
  get elevation() { return this.floor + this.height - datum(this.ground.host.body, this.up) }
  get gravity() { return this.ground.host.body.gm! / (this.floor + this.height) ** 2 }

  face(at: Vector3) {
    this.forward.copy(at).projectOnPlane(this.up).normalize()
    this.place()
  }

  private range(site: FieldSite) { return this.up.distanceTo(site.local) * this.ground.host.body.radius * 1000 }

  get entrance() {
    for (const site of this.sites) {
      if (site.kind === 'cave' && this.lost) continue
      if ((site.kind === 'cave' || site.kind === 'tube' || site.kind === 'habitat') && this.range(site) < 38) return site.kind
    }
  }

  get expeditionGoal() {
    const goal = this.lost?.goal
    return goal && this.sites.find(s => s.key === goal)
  }

  get objective() {
    if (this.lost) return this.expeditionGoal
    let best = 400, next: FieldSite | undefined
    for (const site of this.sites) {
      const d = this.range(site)
      if (d < best && !this.ship.finds.has(site.key)) { best = d; next = site }
    }
    return next
  }

  get nearby() {
    if (this.vehicle || !this.grounded || this.map || this.magnification > 1) return
    return this.sites.find(s => this.range(s) <= reach(s))
  }

  private get bunk() {
    return this.lost && this.gallery?.kind === 'habitat' && this.gallery.nearby?.key === 'habitat-bunks'
  }

  get inField() { return !this.gallery && !this.flying && !this.map && !this.lost && !this.vehicle && this.magnification === 1 }

  get action() {
    if (this.inField && this.ship.samples.canCollect(this)) return 'Collect sample'
    if (this.scout) return 'Scan ground'
    if (this.bunk && this.lost?.stage === 'bunks') return 'Lift pressed leaf'
    if (this.gallery) return this.gallery.action
    const site = this.nearby
    if (!site) return ''
    if (this.lost && site.kind === 'cave') {
      if (this.lost.stage === 'flight') return 'Launch scout'
      return this.lost.stage === 'descent' ? 'Descend on foot' : ''
    }
    if (site.kind === 'tube' || site.kind === 'cave' || site.kind === 'habitat') return 'Enter ' + site.name
    return (this.inspected === site ? 'Close report' : 'Inspect ' + site.name)
  }

  get note() {
    if (this.bunk && this.lost?.stage === 'flight') return '“Fly the scout to both amber relays.” Return outside and head to the cave.'
    if (this.gallery?.kind === 'habitat' && this.lost?.stage === 'bunks' && !this.gallery.note) return 'Search the bunks. Look beneath the pressed leaf.'
    if (this.gallery) return this.gallery.note
    if (this.time < this.until) return this.message
    if (this.scout) return this.scout.status
    const site = this.nearby
    if (this.lost) {
      if (this.lost.stage === 'recovered' && site?.kind === 'cave') return 'Board Asteria and play the tape in Ops · Signal · The Lost Expedition.'
      if (site?.kind === 'rover' && this.inspected === site) return this.lost.log
      if (site?.kind === 'cave') return this.lost.log
      if (site?.kind === 'habitat' && this.lost.stage === 'bunks') return 'Search the bunks inside Saffron.'
    }
    if (site && (this.inspected === site || site.kind === 'tube' || site.kind === 'cave' || site.kind === 'habitat')) return site.note
    if (!this.inField) return ''
    const station = this.grounded && this.station
    if (station && this.near(station)) return 'Field station · ' + stationReport(station)
    return this.ship.samples.hint(this)
  }

  say(message: string, duration = 8) {
    this.message = message
    this.until = this.time + duration
  }

  get ready() { return this.inField && this.grounded && !this.ship.paused }
  private near({ local }: Station) { return arc(this.up, local, this.ground.host.body.radius) < STATION_REACH }

  launchScout() {
    if (!this.ready) return
    const scout = new Scout(this.ground, this.up.clone(), this.forward.clone(), this.station)
    if (scout.blocked) return this.say('Step into the open to launch.')
    this.ship.stop()
    this.impact = 0
    this.sliding = this.grounded = false
    this.until = 0
    this.scout = scout
    this.hover(scout)
  }

  /** Back to the suit, exactly where and how the pilot stood. */
  recallScout() {
    const { scout } = this
    if (!scout) return
    this.scout = undefined
    this.until = 0
    this.up.copy(scout.home)
    this.forward.copy(scout.heading)
    this.velocity.setScalar(0)
    this.floor = this.ground.radius(this.up)
    this.height = 0
    this.grounded = true
    this.contact()
    this.place()
  }

  private hover(scout: Scout) {
    this.up.copy(scout.up)
    this.forward.copy(scout.forward)
    this.velocity.copy(scout.velocity)
    this.floor = scout.floor
    this.height = scout.height
    scout.view(this.position, this.attitude)
  }

  /** One waypoint follows the latest scan. Rename it on the map to keep it. */
  private scan(scout: Scout) {
    if (scout.obstructed) return this.say('Scan blocked · Steer the cyan ring onto open ground.')
    const { ground } = this, { body } = ground.host
    const scan = survey(ground, scout.spot, this.ship.world.ut)
    scout.flash = 1
    this.say(scanReport(scan, body, arc(scan.local, scout.home, body.radius)))
    if (!reachable(scan)) return
    this.ship.scouting.record(scan, body.radius)
    this.log.target = this.log.instrument('scan', scan.local)
  }

  get station() { return this.ship.scouting.at(this.ship.world, this.ground.host) }

  get instrumentAction() {
    if (!this.inField || !this.grounded) return ''
    const { station } = this
    if (!station) return 'Deploy station'
    if (this.near(station)) return 'Retrieve station'
    return this.log.target?.local.equals(station.local) ? '' : 'Find station'
  }

  instrument() {
    const { instrumentAction: action, station, ground, log } = this, { body } = ground.host
    const { scouting, world, samples, paused } = this.ship
    if (!action || paused) return
    if (station && action === 'Find station') {
      log.target = log.instrument('station', station.local)
      return this.say('Station ' + span(arc(this.up, station.local, body.radius)) + ' away. Compass set.')
    }
    if (station) {
      station.last = measure(world, ground, station.local)
      scouting.retrieve(station)
      const mark = log.marks.find(m => m.source === 'station')
      if (mark) log.remove(mark)
      return this.say('Station packed. Its record is in your Journal.')
    }
    // Set it down a step ahead, clear of the helmet.
    const at = this.up.clone().addScaledVector(this.forward, 0.0017 / this.floor).normalize()
    const { ground: kind, slope, elevation } = survey(ground, at, world.ut)
    if (kind === 'water' || slope > 20) return this.say(kind === 'water' ? 'Open water ahead. Face solid ground.' : 'Too steep ahead. Face level ground.')
    if (!fieldClear(this.sites, at, body.radius, 1) || ground.rover && arc(at, ground.rover.up, body.radius) < 0.0035 ||
      samples.field?.core.world === body.id && arc(at, samples.local, body.radius) < .001) return this.say('No room ahead. Face open ground.')
    const first = measure(world, ground, at)
    const heading = this.forward.clone().projectOnPlane(at).normalize()
    const placed: Station = { world: body.id, local: at, heading, slope, elevation, first, last: first }
    scouting.stations.set(body.id, placed)
    log.instrument('station', at)
    this.say('Station running · ' + stationReport(placed))
  }

  /** Refresh the log while the pilot is beside the station. */
  private consult() {
    this.checked = this.time + 0.5
    const { station } = this
    if (station && this.near(station)) station.last = measure(this.ship.world, this.ground, station.local)
  }

  inspect() {
    if (this.inField && this.ship.samples.canCollect(this)) return this.ship.samples.collect(this)
    if (this.scout) return this.scan(this.scout)
    if (this.bunk && this.lost?.stage === 'bunks') this.lost.stage = 'flight'
    if (this.gallery) return this.gallery.use()
    const site = this.nearby
    if (!site || this.lost && site.kind === 'cave' && this.lost.goal !== 'shelter') return
    this.until = 0
    this.ship.finds.add(site.key)
    if (site.kind === 'rover' && this.lost?.stage === 'trail') this.lost.stage = 'bunks'
    if (site.kind === 'tube' || site.kind === 'cave' || site.kind === 'habitat') {
      this.gallery = this.lost && site.kind === 'cave'
        ? new Rift(this.lost) : new Gallery(site.kind, this.ship.finds)
      this.velocity.setScalar(0)
      this.place()
    } else this.inspected = this.inspected === site ? undefined : site
  }

  leave() {
    this.gallery = undefined
    this.place()
  }

  plant() {
    if (this.gallery || !this.grounded) return
    // Place the mast a step ahead so it clears the helmet.
    const p = this.up.clone().addScaledVector(this.forward, (this.vehicle ? 0.0032 : 0.0016) / this.floor).normalize()
    const nearby = this.log.marks.find(m => m.kind === 'beacon' && m.local.distanceTo(p) * this.floor < 0.001)
    this.log.target = nearby ?? this.log.add('beacon', p)
    this.ship.missions.plant(this.ground.host, this.log.target.local)
    if (this.map) this.map.cursor = undefined
  }

  binoculars() {
    if (!this.gallery && !this.map && !this.vehicle && !this.scout) this.magnification = this.magnification === 1 ? 4 : 1
  }

  zoom(change: number) {
    if (this.map) this.map.zoom(change)
    else if (this.magnification > 1) this.magnification = MathUtils.clamp(this.magnification * 2 ** Math.sign(change), 2, 8)
  }

  cycleZoom() {
    if (this.magnification === 8) this.magnification = 2
    else this.zoom(1)
  }

  look(pitch: number, yaw: number) {
    if (this.vehicle) {
      this.vehicle.look(pitch, yaw)
      return this.vehicle.view(this.position, this.attitude)
    }
    if (this.scout) {
      this.scout.look(pitch, yaw)
      return this.hover(this.scout)
    }
    if (this.gallery) {
      this.gallery.look(pitch, yaw)
      return this.place()
    }
    this.forward.applyAxisAngle(this.up, yaw)
    this.pitch = MathUtils.clamp(this.pitch + pitch, -1.55, 1.55)
    this.place()
  }

  jump(steady: boolean) {
    if (this.gallery || this.vehicle || !this.grounded) return
    // Equal push-off speed gives longer, higher arcs on small moons. Short hops limit airtime on level ground.
    const impulse = steady ? Math.min(0.0016, 0.6 * this.gravity) : 0.0022
    this.velocity.addScaledVector(this.up, impulse)
    this.grounded = this.sliding = false
    this.impact = 0
  }

  deploy() {
    const { up, forward, ground } = this
    const at = new Vector3()
    const radius = ground.host.body.radius
    // Keep Lynx within boarding reach. Try either side before placing it behind the pilot.
    for (const angle of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      direction.copy(forward).applyAxisAngle(up, angle)
      at.copy(up).addScaledVector(direction, 0.00565 / radius).normalize()
      if (fieldClear(this.sites, at, radius, 2)) break
    }
    ground.rover = new Rover(ground, { at, heading: forward.clone().applyAxisAngle(up, -2.38) })
    this.log.park(ground.rover.up)
    forward.copy(ground.rover.up).projectOnPlane(up).normalize()
    this.pitch = -0.09
    this.magnification = 1
    this.place()
  }

  enter(rover: Rover) {
    this.log.park()
    this.vehicle = rover
    this.magnification = 1
    this.impact = this.height = 0
    this.sliding = false
    rover.centerView()
    this.ride(rover)
  }

  exit() {
    const rover = this.vehicle
    if (!rover?.canExit) return
    this.vehicle = undefined
    this.log.park(rover.up)
    direction.crossVectors(rover.forward, rover.up).normalize()
    const step = 4.6 / rover.centre.length()
    this.up.copy(rover.up).addScaledVector(direction, -step).normalize()
    if (!fieldClear(this.sites, this.up, this.ground.host.body.radius, 0)) {
      direction.negate()
      this.up.copy(rover.up).addScaledVector(direction, -step).normalize()
    }
    this.forward.copy(direction).projectOnPlane(this.up).normalize()
    this.velocity.setScalar(0)
    rover.velocity.setScalar(0)
    rover.angular.setScalar(0)
    this.pitch = -0.15
    this.grounded = true
    this.floor = this.ground.radius(this.up)
    this.contact()
    this.place()
  }

  private ride(rover: Rover) {
    this.up.copy(rover.up)
    this.forward.copy(rover.forward)
    this.velocity.copy(rover.velocity).multiplyScalar(0.001)
    this.floor = rover.centre.length() * 0.001
    this.grounded = rover.canExit
    this.slope = rover.tilt
    rover.view(this.position, this.attitude)
  }

  walk(ship: Ship, dt: number) {
    if (this.lost) this.lost.time += dt
    this.time += dt
    if (this.scout) {
      this.scout.look(ship.turn.x * dt, ship.turn.y * dt * 1.4)
      this.scout.step(dt, ship.thrust.x, -ship.thrust.z, ship.thrust.y, ship.boost)
      return this.hover(this.scout)
    }
    if (this.time >= this.checked) this.consult()
    if (this.gallery) {
      this.gallery.look(ship.turn.x * dt, ship.turn.y * dt * 1.4)
      this.gallery.step(dt, ship.thrust.x, -ship.thrust.z, ship.boost, ship.thrust.y)
      return this.place()
    }
    if (this.vehicle) {
      this.vehicle.step(dt, -ship.thrust.z, ship.thrust.x, ship.brake, ship.boost)
      this.vehicle.look(ship.turn.x * dt, ship.turn.y * dt * 1.4)
      return this.ride(this.vehicle)
    }
    const { up, forward } = this
    forward.applyAxisAngle(up, ship.turn.y * dt * 1.4 / this.magnification)
    want.crossVectors(forward, up).multiplyScalar(ship.thrust.x).addScaledVector(forward, -ship.thrust.z).clampLength(0, 1)
    const stride = MathUtils.clamp((this.gravity / G) ** 0.25, 0.4, 1.2)
    want.multiplyScalar((ship.boost ? 0.0045 : 0.00165) * stride)
    // Keep individual footfalls small even when a frame is late.
    const count = Math.ceil(dt * 60)
    for (let i = 0; i < count; i++) this.advance(dt / count, ship.suit.steady)
    forward.projectOnPlane(up).normalize()
    this.look(ship.turn.x * dt / this.magnification, 0)
  }

  private contact() {
    this.slope = this.ground.slopeAt(this.up, this.normal, 0.00045)
  }

  private advance(dt: number, steady: boolean) {
    const { up, velocity, normal, gravity } = this
    this.sinceLanding += dt
    if (this.grounded) {
      // The boot force counters both drift and the component of gravity along the slope.
      const traction = this.grip * gravity * normal.dot(up)
      const limit = steady ? Math.max(traction, 0.003) : traction
      downhill.copy(up).projectOnPlane(normal).multiplyScalar(-gravity)
      this.sliding = downhill.lengthSq() > limit * limit
      velocity.projectOnPlane(normal).addScaledVector(downhill, dt)
      drive.copy(want).projectOnPlane(normal).sub(velocity).clampLength(0, limit * dt)
      velocity.add(drive)
      if (velocity.lengthSq() < 1e-22) return
    } else velocity.addScaledVector(up, -gravity * dt / 2)

    const { rover } = this.ground
    if (rover && this.height < 0.0025) {
      // Slide around the parked rover rather than passing through the seat and wheels.
      direction.subVectors(up, rover.up).multiplyScalar(rover.centre.length())
      direction.addScaledVector(rover.forward, -MathUtils.clamp(direction.dot(rover.forward), -0.85, 0.85))
      if (direction.lengthSq() < 1.54 ** 2) {
        direction.projectOnPlane(up).normalize()
        velocity.addScaledVector(direction, -Math.min(0, velocity.dot(direction)))
      }
    }
    step.copy(up).multiplyScalar(this.floor + this.height).addScaledVector(velocity, dt)
    if (this.sites.length && slidePast(this.sites, up, direction.copy(step).normalize(), this.ground.host.body.radius, velocity)) {
      step.copy(up).multiplyScalar(this.floor + this.height).addScaledVector(velocity, dt)
    }
    if (this.ground.waterAt(direction.copy(step).normalize()) && !this.ground.waterAt(up)) {
      // Nobody wades out to sea. Go along the shore as far as it leads the same way.
      const dry = SHORE.find((turn) => !this.ground.waterAt(direction.copy(velocity).applyAxisAngle(up, turn).multiplyScalar(dt).addScaledVector(up, this.floor).normalize()))
      if (dry === undefined) velocity.projectOnVector(up)
      else velocity.applyAxisAngle(up, dry).multiplyScalar(Math.cos(dry))
      step.copy(up).multiplyScalar(this.floor + this.height).addScaledVector(velocity, dt)
    }
    const radius = step.length()
    up.copy(step).normalize()
    this.floor = this.ground.radius(up)
    this.height = Math.max(0, radius - this.floor)
    if (!this.grounded) velocity.addScaledVector(up, -gravity * dt / 2)
    if (this.height > (this.grounded ? 0.00018 : 0)) {
      this.grounded = this.sliding = false
      return
    }
    this.contact()
    if (!this.grounded) {
      const speed = Math.max(0, -velocity.dot(normal))
      this.impact = steady ? 0 : Math.min(0.00013, speed * 0.035 * Math.cbrt(gravity / G))
      this.sinceLanding = 0
      velocity.projectOnPlane(normal)
    }
    this.grounded = true
    this.height = 0
  }

  private place() {
    const { host } = this.ground
    const t = this.sinceLanding / 0.09
    const flex = this.impact * t * Math.exp(1 - t)
    this.position.copy(this.up).multiplyScalar(this.floor + this.height + EYE - flex).applyQuaternion(host.spin).add(host.position)
    if (this.gallery) {
      this.attitude.copy(this.gallery.attitude)
      return
    }
    direction.copy(this.forward).addScaledVector(this.up, Math.tan(this.pitch))
    this.attitude.setFromRotationMatrix(basis.lookAt(zero, direction, this.up)).premultiply(host.spin)
  }
}
