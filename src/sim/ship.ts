import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import { OrbitalKit } from './orbital-kit.ts'
import { FlightEvents } from './flight-events.ts'
import { Scouting } from './scout.ts'
import { Visitor } from './visitor.ts'
import { Echoes } from './echoes.ts'
import { Samples } from './samples.ts'
import { Voyage } from './voyage.ts'
import { Umbra } from './umbra.ts'
import { Collectors } from './collectors.ts'
import { Nightforge } from './nightforge.ts'
import { homeward } from './neighbours.ts'
import { Charting } from './discoveries.ts'
import { OtherSide } from './beyond.ts'
import { starTemperature } from './thermal.ts'
import type { StarMap } from './star-map.ts'
import type { Golf } from './golf.ts'
import { Defense, ROCK, Threat, Vantage } from './defense.ts'
import { type Contest, daylight, Grid, Race } from './race.ts'
import { Dive } from './dive.ts'
import { keepOffRing, LiftRide, RING, RingPort, ringPorts } from './orbital-ring.ts'
import { Sandbox } from './sandbox.ts'
import { LostExpedition } from './rift.ts'
import { Titan } from './titan.ts'
import { Europa } from './europa.ts'
import { landTrip, lagoon, polar, tripBlock, type Trip } from './expeditions.ts'
import { FlightLab } from './flightlab.ts'
import { isHole } from './experiment.ts'
import { landable, type Heights } from './elevation.ts'
import { canFlyPass, cloudRadius, oblateClouds, startPass, stretchPole, variableWeather, WEATHER, type Pass, type WeatherMode } from './weather.ts'
import { sourcesAt } from './light.ts'
import { Site } from './site.ts'
import { Surface } from './surface.ts'
import { SurfaceLog, SurfaceMap } from './surface-nav.ts'
import { Walker } from './walker.ts'
import { Lynx } from './parked-rover.ts'
import { Interior } from './interior.ts'
import { accelerationAt, type Assist, canOrbit, circularVelocity, gravityAt, IMPULSE, influence } from './propulsion.ts'
import { orbitSpeed } from './relativity.ts'
import { SECONDS_PER_DAY, type State, type World } from './world.ts'
import { Autopilot, type Command } from './autopilot.ts'
import { RingIce, ringBlock } from './ring-ice.ts'
import { Field } from './field.ts'
import type { Battle } from './battle.ts'
import { type Weapon, Weapons } from './weapons.ts'
import { Systems } from './systems.ts'
import { Docking, Vessel } from './vessel.ts'
import { network, Orbiter } from './traffic.ts'
import { Survey } from './survey.ts'
import { Missions } from './missions.ts'
import { Burn, BurnPlan } from './burn.ts'
import { arrivalRange, WarpDrive } from './warp.ts'
import { routeOpen, Wormhole, type Port } from './wormhole.ts'
import { ArcadeFlight, type Bearing } from './arcade.ts'
import { Chase } from './chase.ts'
import { flightReadings, type FlightReadings } from './navigation.ts'

const NORTH = new Vector3(0, 1, 0)
const altitudeOffset = new Vector3()
const gravity = new Vector3(), relative = new Vector3(), desired = new Vector3(), ahead = new Vector3()
const delta = new Vector3(), step = new Vector3(), burn = new Vector3(), turn = new Euler(), rotation = new Quaternion()
const origin = new Vector3(), drift = new Vector3(), correction = new Vector3()
const destination = ({ exists, body }: State) => exists && body.radius > 0

/** A negligible mass in the world's translating frame. Distances are km, velocities km/s, local forward is −Z. */
export class Ship {
  readonly position = new Vector3()
  readonly velocity = new Vector3()
  readonly attitude = new Quaternion()
  readonly thrust = new Vector3()
  readonly turn = new Vector3()
  /** Where a pointing hand flies the ship in chase view, a direction in the world. It takes over from `turn`. */
  course?: Vector3
  readonly angular = new Vector3()
  private readonly previous = new Map<State, Vector3>()
  boost = false
  brake = false
  power = 25
  rotationAssist = true
  assist: Assist = 'coast'
  readonly holdOffset = new Vector3()
  /** Actual engine acceleration during the last step, km/s². */
  output = 0
  /** Outflow in the hull frame while firing, including burns commanded by the autopilot. */
  readonly exhaust = new Vector3()
  /** Upward engine acceleration over the local surface, before air resistance. */
  lift = 0
  private frozen = false
  get paused() { return this.frozen }
  set paused(value: boolean) {
    if (value !== this.frozen) this.cancelPass()
    this.frozen = value
  }
  rate: 1 | 10 | 100 = 1
  chart = true
  chartClose = false
  controls = true
  sensitivity = 1
  snapTurns = false
  vignette = false
  interior?: Interior
  private outside = false
  /** The view to return to from a walk, a jump to an encounter or another ship. */
  prefersChase = false
  /** The view from behind the ship, while a headset is on. */
  chase?: Chase
  private readonly camera = new Quaternion()
  private readonly angles = new Euler(0, 0, 0, 'YXZ')
  viewDistance = 3.2
  inspecting = false
  wristMenu = false
  flightMenu = false
  holdingBattle(headset: boolean) {
    return (this.weapons.ambush || !!this.weapons.custom) && (headset ? this.wristMenu : this.flightMenu)
  }

  // The survey uses the bridge temporarily. Keep the pilot's chase distance and viewing angles.
  get external() { return this.outside && !this.surveying && !this.walker && !this.interior }
  set external(on: boolean) {
    this.outside = on
    this.centerView()
  }

  get view() {
    if (this.surveying) return this.attitude
    return this.walker?.attitude ?? this.camera.setFromEuler(this.interior?.angles ?? this.angles).premultiply(this.interior?.station.attitude ?? this.chase?.attitude ?? this.attitude)
  }

  centerView() {
    if (this.chase) {
      this.chase.settle(this)
      this.chase.cuts++
    }
    this.angles.set(this.external && !this.chase ? this.wormhole ? -.16 : -.36 : 0, 0, 0)
    this.viewDistance = 3.2
    this.inspecting = false
  }

  look(yaw: number, pitch: number, zoom = 1) {
    if (this.interior) return this.interior.look(yaw, pitch)
    // From a parked ship look around with the horizon level. The view swings back behind the ship in flight.
    if (this.chase && !this.inspecting) return void this.chase.attitude.multiply(rotation.setFromAxisAngle(NORTH, yaw)).normalize()
    this.angles.y += yaw
    this.angles.x = Math.min(Math.PI / 2, Math.max(-Math.PI / 2, this.angles.x + pitch))
    this.viewDistance = Math.max(1.48, Math.min(7, this.viewDistance * zoom))
  }

  impact: State | null = null
  ground: Surface | null = null
  readonly logs = new Map<State, SurfaceLog>()
  get surfaceLog() { return this.ground ? this.logs.get(this.ground.host) : undefined }
  gear = false
  headlights = true
  landingLights = true
  readonly suit = { visor: true, reflections: true, lamp: false, steady: false, reserve: false }
  readonly lynx = new Lynx(this)
  steadyRover = true
  grabWheel = false
  readonly weather: Record<'earth' | 'mars' | 'titan', WeatherMode> = { earth: 'Local', mars: 'Local', titan: 'Local' }
  readonly finds = new Set<string>()
  europa = new Europa()
  titan = new Titan()
  lost = new LostExpedition()
  umbra = new Umbra()
  private pass?: { route: Pass | Trip; heights?: Heights }
  preparing?: { route: { title: string }; controller: AbortController }
  cancelPass() {
    this.preparing?.controller.abort()
    this.preparing = undefined
  }
  get weatherWorld() {
    const ground = this.ground, id = ground?.host.body.id
    if (ground && id && variableWeather(id) && ground.height < .25 * ground.host.body.radius) return id
    if (variableWeather(this.target.body.id)) return this.target.body.id
    if (id && variableWeather(id)) return id
  }
  cycleWeather() {
    const id = this.weatherWorld
    if (id) this.weather[id] = WEATHER[(WEATHER.indexOf(this.weather[id]) + 1) % WEATHER.length]!
  }
  flyPass(route: Pass | Trip, heights?: Heights) {
    if ('site' in route ? tripBlock(this, route) : !canFlyPass(this, route)) return
    if (!heights && (route.title === 'Valles Marineris' || 'site' in route && route.id !== 'europa' && route !== lagoon)) return
    this.target = this.world.get(route.id)
    this.site = null
    this.jump()
    this.pass = { route, heights }
  }
  get landed() { return !!this.ground?.parked }
  get secured() { return this.landed || !!this.moored }
  get walker() { return this.ground?.walker }
  get driving() { return this.walker?.vehicle }
  get radar() {
    return this.ground && !this.drive.active && (this.gear || this.site?.host === this.ground.host || this.ground.height < 30 ||
      this.autopilot?.command === 'Land' && this.target === this.ground.host) ? this.ground : null
  }
  get waypoint() {
    return this.ground && this.site?.host === this.ground.host && !this.landed && !this.drive.active && !this.impact ? this.site : null
  }
  get hovering() { return this.gear && this.assist === 'damp' && !!this.ground && this.ground.height < 30 }
  /** Keep a chosen frame independent of subsequent navigation selections. */
  private primary: State
  get host() { return this.primary }
  pinned: State | null = null
  bodyClearance = Infinity
  get clearance() { return Math.min(this.bodyClearance, this.field?.nearest ?? Infinity) }
  private destination: State
  site: Site | null = null
  planner: Site | null = null
  /** the star map, while it is open */
  atlas: StarMap | null = null
  /** the game of golf, while it is on the table */
  golf: Golf | null = null
  /** A hologram has the pilot's attention, so the flight waits. */
  get surveying() { return !!this.planner || !!this.atlas || !!this.golf }
  get target() { return this.destination }
  set target(next: State) {
    this.beyond.tracking = false
    if (this.destination !== next) {
      this.cancelPass()
      this.planner = this.site = this.atlas = this.golf = null
      this.survey.cancel()
    }
    if (this.contact && this.docking?.target === this.contact) this.command(null)
    this.contact = this.moored
    this.destination = next
  }

  /** The sight and turn-to-target command must agree, including for pins beyond the horizon. */
  targetBearing(out: Vector3) {
    // The lance burns a world, whatever craft or landing site the pilot is tracking.
    const { shot } = this.forge
    if (shot?.source === 'Asteria') return out.subVectors(shot.target.position, this.position)
    if (this.race && !this.race.over) return this.race.place(this, this.race.gates[this.race.next]!.at, out).sub(this.position)
    if (this.beyond.tracking && this.beyond.gate) return out.subVectors(this.beyond.gate.position, this.position)
    const craft = this.docking?.target ?? (this.defense.burning ? this.defense.body : this.contact)
    if (craft) return out.subVectors(craft.position, this.position)
    if (this.defense.aims(this)) return out.subVectors(this.defense.body!.position, this.position)
    if (this.waypoint) return this.waypoint.aim(this.ground!, this.position, out)
    return out.subVectors(this.target.position, this.position)
  }

  get canPlan() {
    return !this.interior && !this.secured && !this.impact && !this.jumpTime && !this.systems.offline &&
      (!this.rockets || this.target === this.primary) && landable(this.target)
  }

  /** Also on the ground, as a jump can start there. */
  get canMap() { return !this.interior && !this.walker && !this.impact && !this.jumpTime }
  openAtlas(map: StarMap) {
    if (!this.canMap) return
    this.releaseControls()
    this.planner = this.golf = null
    this.atlas = map
  }
  openGolf(round: Golf) {
    if (!this.canMap) return
    this.releaseControls()
    this.planner = this.atlas = null
    this.golf = round
  }

  /** Put the hologram away and change nothing. */
  closeSurvey() {
    this.finishPlan('Cancel')
    this.atlas = this.golf = null
  }

  planLanding() {
    if (!this.canPlan) return
    this.atlas = this.golf = null
    this.releaseControls()
    const host = this.target, ground = this.ground?.host === host ? this.ground : null
    const star = sourcesAt(this.world, host.position)[0]?.source
    const sun = new Vector3()
    if (star) sun.subVectors(star.position, host.position).normalize().applyQuaternion(host.spin.clone().invert())
    const point = this.site?.local ?? ground?.local ?? (sun.lengthSq() ? sun : NORTH)
    this.planner = new Site(host, sun, point, ground?.heights ?? this.site?.ground.heights, this.site?.name)
    if (ground && ground.height <= 35) this.planner.mapped(ground.heights)
  }

  finishPlan(action: 'Cancel' | 'Automatic' | 'Guide' | 'Land') {
    const plan = this.planner
    if (!plan) return
    if ((action === 'Land' && plan.hazard) || (action === 'Guide' && plan.searching)) return
    this.planner = null
    if (action === 'Cancel') return
    this.site = action === 'Automatic' ? null : plan
    if (this.site && this.ground?.host === plan.host && !this.ground.heights && plan.ground.heights) {
      this.ground.heights = plan.ground.heights
      this.ground.sample(this)
    }
    if (action === 'Guide') this.command(null)
    else if (action === 'Land' || this.autopilot?.command === 'Land') this.command('Land')
  }

  private surface(host: State) {
    const ground = new Surface(host, this.hullMetres / 17.5)
    if (this.site?.host === host) ground.heights = this.site.ground.heights
    return ground
  }

  /** A world has another ground from now on. */
  resurface(id: BodyId) {
    if (this.site?.host.body.id === id) this.site = null
    if (this.ground?.host.body.id !== id) return
    this.ground = this.surface(this.ground.host)
    this.ground.sample(this)
    // The place that the autopilot was heading for may be under water now.
    if (this.autopilot?.command !== 'Land') return
    this.command(null)
    this.command('Land')
  }

  readonly drive = new WarpDrive()
  readonly arcade = new ArcadeFlight()
  readonly weapons = new Weapons(this)
  get arcadeMode() { return this.arcade.enabled && !this.finiteFuel && !this.systems.simulation }
  get manualArcade() {
    return this.arcadeMode && !this.drive.active && !this.secured && !this.impact && !this.jumpTime &&
      !this.hovering && !this.docking?.manual && !this.systems.offline
  }

  /** In chase view left, right and level are those of the view, unless the pilot wants a free rotation. */
  get steersByView() { return !!this.chase && (this.manualArcade || this.rotationAssist) }

  setArcade(enabled: boolean) {
    if (enabled === this.arcade.enabled) return
    this.releaseControls()
    this.arcade.reset()
    this.arcade.enabled = enabled
    this.refresh = 0
  }

  get canFaceEvent() {
    return !!this.events.active && !this.events.active.deferred && this.manualArcade && !this.paused && !this.autopilot &&
      !this.interior && !this.planning && !this.surveying && !this.weapons.selected && !this.docking && !this.burn
  }

  faceTarget(towards: Bearing = 'target') {
    if (towards === 'wormhole' && !this.canFaceWormhole) return
    if (towards === 'event' && !this.canFaceEvent) return
    if (!this.manualArcade || this.paused || this.interior || this.planning || this.surveying) return
    if (this.weapons.survival?.recovery) return
    this.command(null)
    this.weapons.tracking = false
    this.arcade.faceOnce(towards)
  }

  levelFlight() {
    if (!this.manualArcade || this.paused || this.interior || this.planning || this.surveying) return
    this.command(null)
    this.weapons.tracking = false
    this.arcade.facing = false
    this.arcade.leveling = true
  }
  readonly survey = new Survey()
  charting = new Charting()
  beyond = new OtherSide()
  orbital = new OrbitalKit(this)
  events = new FlightEvents(this)
  samples = new Samples(this)
  scouting = new Scouting()
  voyage = new Voyage()
  visitor = new Visitor()
  echoes = new Echoes()
  forge = new Nightforge(this)
  collectors = new Collectors()
  defense = new Defense()
  race?: Race
  dive?: Dive
  /** the game that the ship is in, until it is over */
  get contest(): Contest | undefined { const game = this.race ?? this.dive; return game?.over ? undefined : game }
  /** What the pilot has to know now, above all else that is going on. */
  get notice() { return this.race?.status || this.dive?.status || this.defense.status || this.forge.status || this.charting.status }
  /** Go to where it begins. Right away if the pilot only wants another try. */
  enter(game: Race | Dive) {
    const again = (this.race ?? this.dive)?.id === game.id && !this.jumpTime
    this.target = this.world.get(game.world)
    const date = again || !game.spot ? undefined : daylight(this.world, game.world, game.spot)
    game.outside = this.external
    this.jump(new Grid(game, this.target), date)
    if (!this.jumpTime) return
    if (game instanceof Race) this.race = game
    else this.dive = game
    if (again) { this.emerge(); this.finishJump() }
  }
  /** Out of a dive that went too deep, to where it began. */
  rescue(dive: Dive) {
    this.jump(new Grid(dive, this.world.get(dive.world)))
    this.dive = dive
  }
  /** down or up along a lift of the ring around Earth */
  ride?: LiftRide
  rideLift() {
    this.setAssist('coast')
    this.ride = LiftRide.board(this)
    if (!this.ride) return
    this.arcade.hold()
    // The best of it is the horizon.
    this.levelFlight()
  }
  /** Stay beside things that are not in orbit, instead of falling past them. */
  standBy(at?: Vessel) {
    if (at instanceof Grid) at.contest.ready(this)
    else if (at instanceof RingPort) this.rendezvous(at)
    else if (at instanceof Threat || at instanceof Vantage) {
      if (this.arcadeMode) this.arcade.hold()
      else if (at instanceof Threat) this.rendezvous(at)
      else this.setAssist('hold')
    }
  }
  missions = new Missions()
  readonly carrier = new Systems()
  readonly shuttle = new Systems(12)
  traffic: Orbiter[]
  contact?: Orbiter
  moored?: Orbiter
  mothership?: Vessel
  docking?: Docking
  burn?: Burn
  planning?: BurnPlan
  private jumpPort?: Vessel
  /** where the jump in progress has ended, and the date it leads to if that is not today */
  private arrived?: Vessel
  private later?: number
  private crossing?: { title: string; go: () => void }
  /** the flight that waits at home while this one is at another star, as it would be saved */
  home?: string
  /** Jump to another star. `go` puts everything there in place, half way through. */
  cross(title: string, go: () => void) {
    this.atlas = null
    this.jump()
    if (this.jumpTime) this.crossing = { title, go }
  }
  get systems() { return this.mothership ? this.shuttle : this.carrier }
  get name() { return this.mothership ? 'Kestrel' : 'Asteria' }
  get hullMetres() { return this.mothership ? 2.65 : 17.5 }
  get approachingCrater() { return this.pass?.route === polar }
  get approachingLake() { return this.pass?.route === lagoon }
  get approachingCamp() { return this.pass?.route.id === 'europa' }
  get jumpingTo() { return this.crossing?.title ?? this.pass?.route.title ?? this.jumpPort?.name ?? this.target.body.name }
  wormhole?: Wormhole

  get canOpenWormhole() {
    return this.canJump && !this.weapons.drill && !this.planning && !this.surveying && !this.preparing && routeOpen(this.world)
  }

  get canFaceWormhole() {
    return !!this.wormhole && !this.paused && this.manualArcade && this.canOpenWormhole
  }

  openWormhole(from: Port, guided = true) {
    if (!this.canOpenWormhole) return
    this.target = this.world.get(from)
    this.site = null
    this.jump()
    this.wormhole = new Wormhole(this.world, from, guided)
    this.centerView()
  }

  finishWormhole() {
    if (!this.wormhole || this.jumpTime && !this.wormhole.active) return
    const paused = this.paused
    if (this.wormhole.active) this.crossWormhole(this.wormhole, this.wormhole.remaining)
    this.wormhole = undefined
    this.paused = paused
  }

  private crossWormhole(gate: Wormhole, dt: number) {
    gate.advance(this, dt, to => {
      this.target = to
      this.orbit()
    })
    this.jumpTime = gate.active ? this.jumpTime + dt : 0
    if (!gate.active) this.events.sync()
  }

  get trafficRange() {
    if (this.ice) return 0
    let range = this.mothership && !this.mothership.lost ? this.mothership.range(this) : Infinity
    const { body } = this.visitor
    if (body && !body.lost) range = Math.min(range, body.range(this))
    if (this.forge.station) range = Math.min(range, this.forge.station.gap(this))
    if (this.beyond.gate) range = Math.min(range, this.beyond.gate.gap(this))
    if (this.defense.body) range = Math.min(range, this.defense.body.range(this) - ROCK.metres / 2000)
    const { wreck } = this.missions.signal
    if (wreck && !wreck.lost) range = Math.min(range, wreck.range(this))
    for (const craft of this.traffic) if (!craft.lost) range = Math.min(range, craft.range(this))
    return range
  }

  track(craft?: Orbiter) {
    if (this.moored || this.jumpTime || craft?.lost) return
    if (this.docking && this.docking.target !== craft) this.takeControl()
    if (craft) this.target = craft.host
    this.contact = craft
  }

  get finiteFuel() { return this.carrier.tank.limited }
  set finiteFuel(on: boolean) {
    if (this.rockets && !on) return
    this.carrier.tank.limited = this.shuttle.tank.limited = on
    if (this.systems.tank.empty) this.stop()
  }

  get rockets() { return this.carrier.tank.rockets }
  set rockets(on: boolean) {
    if (this.jumpTime || on === this.rockets) return
    this.carrier.tank.rockets = this.shuttle.tank.rockets = on
    if (on) {
      this.drive.cut()
      this.finiteFuel = true
      if (this.autopilot && !this.available(this.autopilot.command) || this.burn) this.command(null)
    }
  }

  get canTransferFuel() {
    return this.finiteFuel && !this.mothership && !this.jumpTime && !this.impact &&
      this.carrier.tank.fuel > 0 && this.shuttle.tank.fraction < 1
  }

  refuel() {
    if (!this.secured || this.jumpTime || this.walker) return
    this.systems.tank.fill()
    if (!this.mothership) this.shuttle.tank.fill()
  }

  refuelShuttle() {
    if (this.canTransferFuel) this.shuttle.tank.fill(this.carrier.tank)
  }

  service() {
    if (!this.moored) return
    this.systems.restore(true)
    if (!this.mothership) this.shuttle.restore(true)
  }

  get canBurn() {
    return !this.walker && !this.interior && !this.secured && !this.jumpTime && !this.impact && !this.drive.active &&
      !this.systems.offline && !this.surveying && !this.burn && this.acceleration > 0 && canOrbit(this.reference)
  }

  planBurn() {
    if (!this.canBurn || this.planning) return
    this.releaseControls()
    this.refresh = 0
    this.planning = new BurnPlan(this)
  }

  finishBurn(commit: boolean) {
    const plan = this.planning
    if (!plan || (commit && !plan.ready)) return
    this.planning = undefined
    if (!commit) return
    this.beginManeuver()
    this.gear = false
    this.burn = new Burn(plan.values.Delay, plan.delta.clone(), plan.acceleration)
  }
  readonly lab: FlightLab
  ice?: RingIce
  private leavingIce = false
  get ringDestination() { return this.jumpPort instanceof RingIce ? this.jumpPort : undefined }
  visitRings(tracking = false) {
    if (ringBlock(this) || tracking && !this.echoes.decoded) return
    this.target = this.world.get('saturn')
    this.jump(new RingIce(this, tracking))
  }

  crossGap() {
    const leg = this.ice?.nextLeg
    if (!leg || !this.manualArcade || this.paused || this.interior || this.echoes.inspected || ringBlock(this)) return
    this.stop()
    this.arcade.hold()
    this.arcade.leg = leg.at
  }

  field: Field | null = null
  private trainingJump?: 'practice' | { weapon: Weapon; battle: Battle | 1 | 3 }
  autopilot: Autopilot | null = null

  available(order: Command) {
    if (this.secured || (order === 'Land' && (!this.canPlan || this.site?.hazard))) return false
    if (order === 'Enter orbit' && !canOrbit(this.target)) return false
    // Interplanetary transfers need a pilot-planned trajectory without warp.
    if (this.rockets && (order === 'Return to Earth' || this.target !== this.primary &&
      !['Face target', 'Hold position', 'Maintain altitude', 'Match velocity'].includes(order))) return false
    return !this.jumpTime && !this.impact && !this.systems.offline && (order !== 'Return to Earth' || canOrbit(this.world.get('earth')))
  }

  takeControl() {
    this.setAssist('coast')
    this.drive.cut()
  }

  private beginManeuver() {
    this.takeControl()
    this.arcade.reset()
  }

  command(order: Command | null) {
    if (this.preparing) this.cancelPass()
    if (!order) {
      this.docking = undefined
      this.burn = undefined
      if (this.autopilot) this.drive.cut()
      this.autopilot = null
      return
    }
    if (!this.available(order)) return
    if (order !== 'Face target' || !this.arcadeMode) this.contact = undefined
    if (order === 'Return to Earth') this.target = this.world.get('earth')
    this.angular.setScalar(0)
    this.setAssist(order === 'Hold position' ? 'hold' : 'coast')
    this.drive.cut()
    if (order !== 'Face target') this.arcade.reset()
    if (order !== 'Hold position') this.autopilot = new Autopilot(this, order)
  }

  instruments = true
  private sample?: FlightReadings
  private refresh = 0

  get navigation() {
    if (!this.sample || this.refresh <= 0 || this.sample.target !== this.target || this.sample.host !== this.reference || this.sample.model !== this.world.sandbox?.gravity) {
      this.sample = flightReadings(this)
      this.refresh = 0.1
    }
    return this.sample
  }

  get alert() {
    if (this.impact) return 'impact' as const
    if (this.ice?.warning) return 'collision' as const
    if (this.secured || this.hovering && this.ground!.vertical >= -0.003) return this.systems.warning
    const { danger } = this.navigation
    if (danger && danger.seconds < 60 && this.assist === 'coast' && !this.autopilot && !this.docking) return 'collision' as const
    return this.systems.warning
  }

  /** Seconds into a fictional jump, or zero in normal flight. */
  jumpTime = 0

  constructor(readonly world: World, from: BodyId, departure?: FlightLab['origin']) {
    const here = world.get(from)
    const home = [here, world.get('earth'), ...world.states].find(destination)
    if (!home) throw new Error('No world available for orbit')
    this.primary = this.destination = home
    this.traffic = [...network(world), ...ringPorts(world)]
    this.lab = new FlightLab(this, departure ?? { home: home.body.id, start: world.ut, frame: world.sandbox?.snapshot() })
    for (const s of world.states) this.previous.set(s, new Vector3())
    this.orbit()
    if (!departure) this.voyage.observe(this)
  }

  get destinations() {
    return this.world.states.filter(destination)
  }

  get reference() { return this.pinned ?? this.primary }
  get acceleration() { return this.boost ? this.systems.thrust : Math.min(this.systems.thrust, accelerationAt(this.power, this.systems.tank.acceleration)) }

  /** Ideal full-brake distance in km, neglecting changes in external gravity. */
  get stoppingDistance() {
    const speed = this.ice?.speed(this) ?? this.velocity.distanceTo(this.world.motion(this.reference.body.id, relative))
    return this.systems.offline || speed > this.systems.tank.budget ? Infinity : speed * speed / (2 * this.systems.thrust)
  }

  setReference(frame: State | null) {
    if (this.jumpTime || this.impact || this.secured || (frame && !frame.exists)) return
    this.pinned = frame
    if (!this.arcadeMode || (!this.arcade.active && !this.hovering)) this.setAssist('coast')
  }

  get approaching() { return this.missions.signal.approaching || this.visitor.approaching }
  get holding() { return this.missions.signal.locked || this.visitor.locked }

  private releaseHold() {
    this.missions.signal.release(this)
    this.visitor.release(this)
  }

  setAssist(mode: Assist) {
    if (this.jumpTime || this.impact || this.secured || (mode !== 'coast' && this.systems.offline) || (mode === 'orbit' && !canOrbit(this.reference))) return
    // A command can be saved while paused, before the next flight tick.
    if (!this.interior) this.releaseHold()
    const hold = mode === 'coast' && this.arcadeMode &&
      (this.arcade.active || this.drive.active || this.assist === 'damp' || this.assist === 'hold')
    this.command(null)
    if (hold) this.arcade.hold()
    else if (mode === 'coast' && this.manualArcade) this.arcade.halt()
    else this.arcade.reset()
    this.refresh = 0
    if (mode !== 'coast') this.drive.cut()
    this.assist = mode
    if (mode === 'hold' || mode === 'orbit') {
      this.pinned = this.reference
      this.holdOffset.subVectors(this.position, this.ice?.position ?? this.reference.position)
    }
  }

  adjustPower(by: number) {
    this.power = Math.max(0, Math.min(100, this.power + by))
  }

  get altitude() {
    const offset = altitudeOffset.subVectors(this.position, this.reference.position)
    return offset.length() - cloudRadius(this.reference, offset)
  }

  /** Optical and false-colour cloud detail near Jupiter, even at local midnight. */
  get cloudSurvey() {
    const s = this.host
    return s.body.id === 'jupiter' && !this.drive.active
      ? 1 - MathUtils.smoothstep(this.position.distanceTo(s.position) / s.body.radius, 1.28, 1.46) : 0
  }

  cycleRate() {
    if (this.drive.active) return
    this.rate = this.rate === 1 ? 10 : this.rate === 10 ? 100 : 1
  }

  select(amount: number) {
    if (this.jumpTime) return
    const list = this.destinations
    if (list.length) this.target = list[(list.indexOf(this.target) + amount + list.length) % list.length]!
  }

  private releaseControls() {
    this.cancelPass()
    this.weapons.release()
    this.weapons.tracking = false
    this.arcade.halt()
    this.thrust.setScalar(0)
    this.turn.setScalar(0)
    this.course = undefined
    this.angular.setScalar(0)
    this.boost = this.brake = false
  }

  stopFlight() {
    if (this.drive.active && this.arcadeMode) {
      this.arcade.hold()
      this.refresh = 0
    }
    this.command(null)
    this.drive.cut()
    this.releaseControls()
  }

  stop() {
    this.stopFlight()
    this.interior?.stop()
  }

  /** Leaving the controls keeps the ship's trajectory, time rate, assists and flight plan active. */
  changeSeat() {
    if (this.walker || this.jumpTime || this.surveying || this.mothership || this.interior?.seatBlocked || this.approaching) return
    this.weapons.safe()
    this.releaseControls()
    this.outside = this.prefersChase
    this.centerView()
    this.interior = this.interior ? undefined : new Interior(this)
  }

  get launchBlock() { return this.ice ? 'Leave the ice before launching Kestrel' : this.departureBlock }

  get departureBlock() {
    if (this.mothership) return 'Shuttle away'
    if (this.defense.tow) return 'Finish the gravity tug first'
    if (this.moored) return 'Undock first'
    if (this.drive.active || this.jumpTime) return 'Exit warp first'
    if (this.impact || this.systems.offline) return 'Systems offline'
    if (this.walker || this.surveying || this.landed || this.bodyClearance < 30) return 'Climb above 30 km'
    if (this.clearance < 30) return 'Rocks nearby · Clear practice field'
    if (this.autopilot || this.burn || this.assist !== 'coast') return 'Set the helm to Coast'
    const impact = this.navigation.coastImpact
    if (impact < 60) return 'Unsafe trajectory'
    // A pinned remote reference cannot predict a fall into the local gravity well.
    if (this.arcade.active && (this.reference !== this.primary || Number.isFinite(impact))) return 'Jump into orbit before launch'
    return ''
  }

  launch() {
    this.refresh = 0
    if (this.launchBlock) return
    this.releaseHold()
    const ship = new Vessel('Asteria', this.primary)
    ship.position.copy(this.position)
    ship.velocity.copy(this.velocity)
    ship.attitude.copy(this.attitude)
    this.shuttle.mode(this.carrier.simulation)
    this.mothership = ship
    ship.place(this, 0.1, 0.0015)
    this.transfer(ship.host)
  }

  private transfer(host: State) {
    this.weapons.safe()
    this.lab.endPass()
    this.arcade.reset()
    this.stop()
    this.interior = undefined
    this.assist = 'coast'
    this.gear = false
    this.output = this.lift = 0
    this.pinned = this.field = this.impact = this.site = this.planner = this.atlas = this.golf = null
    this.primary = host
    this.external = this.prefersChase
    this.ground = landable(host) ? this.surface(host) : null
    this.ground?.sample(this)
    this.bodyClearance = this.altitude
    this.refresh = 0
  }

  canMeet(port: Vessel) {
    return !this.walker && !this.interior && !this.surveying && !this.secured && !this.impact && !this.jumpTime &&
      !this.drive.active && !this.systems.offline && !port.lost && port.host.exists &&
      (this.primary === port.host || port.range(this) < 15)
  }

  rendezvous(port = this.mothership) {
    if (!port || !this.canMeet(port)) return
    if (this.contact !== port) this.contact = undefined
    this.beginManeuver()
    this.releaseControls()
    this.docking = new Docking(port, 'Rendezvous')
  }

  canDock(port: Vessel) {
    if (port instanceof Orbiter && port.role !== 'Station') return false
    if (this.mothership && port === this.missions.light.port) return false
    return this.canMeet(port) && port.range(this) <= 15 && port.speed(this) < 0.25
  }

  canHandFly(port: Vessel) {
    return this.canDock(port) && port.range(this) <= 0.5 && port.speed(this) < 0.01 && port.offset(this, relative).z > 0
  }

  dock(port = this.mothership, manual = false) {
    if (!port || !(manual ? this.canHandFly(port) : this.canDock(port))) return
    if (this.contact !== port) this.contact = undefined
    this.beginManeuver()
    this.releaseControls()
    this.docking = new Docking(port, manual ? 'Manual' : 'Dock')
  }

  private capture(port: Vessel) {
    if (port instanceof Orbiter) {
      this.moored = this.contact = port
      this.missions.docked(port.name)
      this.stop()
      this.gear = false
      this.output = this.lift = 0
      this.pinned = null
      this.primary = port.host
      port.place(this, port.captureRange(this))
      return
    }
    if (port !== this.mothership) return
    this.position.copy(port.position)
    this.velocity.copy(port.velocity)
    this.attitude.copy(port.attitude)
    this.mothership = undefined
    this.samples.transfer()
    this.transfer(port.host)
  }

  undock() {
    const port = this.moored
    if (!port || this.interior) return
    this.stop()
    this.moored = undefined
    this.missions.receipt = ''
    port.place(this, port.captureRange(this), 0.0015)
    if (port === this.missions.light.port) this.missions.light.separate(this)
    // From behind the ship the view eases from the dock's horizon to that of the world below.
    if (this.chase) this.inspecting = false
    else this.centerView()
    this.standBy(port)
  }

  steer(pitch: number, yaw: number, roll = 0) {
    if (this.paused || this.impact || this.jumpTime || this.walker?.map || this.docking?.manual) return
    if (this.walker) return this.walker.look(pitch, yaw)
    if (this.secured) return this.look(yaw, pitch)
    if (!pitch && !yaw && !roll) return
    if (!this.interior) this.releaseHold()
    if (this.preparing) this.cancelPass()
    this.weapons.tracking = false
    if (this.manualArcade && (this.arcade.facing || this.arcade.leveling || this.autopilot?.command === 'Face target')) {
      if (Math.hypot(pitch, yaw) < 0.005 && this.turn.lengthSq() < 0.04) return
      this.arcade.facing = this.arcade.leveling = false
    }
    if (this.autopilot || this.docking || this.burn) this.command(null)
    if (this.manualArcade) {
      if (pitch || yaw) this.arcade.entering = false
      return this.chase ? this.chase.steer(this, pitch, yaw, 0) : this.arcade.steer(this.attitude, pitch, yaw)
    }
    this.arcade.reset()
    if (this.steersByView) return this.chase!.steer(this, pitch, yaw, roll)
    this.attitude.multiply(rotation.setFromEuler(turn.set(pitch, yaw, roll, 'YXZ'))).normalize()
  }

  get canWarp() { return !this.rockets && !this.secured && !this.impact && !this.jumpTime && !this.paused && !this.systems.offline }

  toggleWarp() {
    if (!this.canWarp) return
    if (this.autopilot && this.drive.active) return this.command(null)
    this.setAssist('coast')
    this.gear = false
    this.weapons.safe()
    this.drive.toggle()
  }

  get canToggleGear() { return !this.impact && !this.secured && !this.jumpTime && !this.drive.active }

  toggleGear() {
    if (!this.canToggleGear) return
    if (this.autopilot?.command === 'Land' || this.autopilot?.command === 'Lift off') this.command(null)
    if (this.arcadeMode && this.hovering) this.takeControl()
    this.gear = !this.gear
    this.ground?.sample(this)
  }

  hover() {
    const ground = this.ground
    if (!ground || this.secured || ground.height >= 30 || this.impact || this.jumpTime || this.systems.offline) return
    if (this.arcadeMode && this.hovering) return this.takeControl()
    this.gear = true
    this.pinned = ground.host
    this.setAssist('damp')
    ground.sample(this)
  }

  liftOff() {
    const ground = this.ground
    if (!ground?.parked || ground.walker || this.interior || this.systems.offline || this.jumpTime) return
    this.lynx.depart()
    if (ground.rover !== this.lynx.left) ground.rover = undefined
    ground.parked = null
    this.paused = false
    this.target = ground.host
    this.position.addScaledVector(ground.up, 0.00001)
    ground.sample(this)
    this.command('Lift off')
  }

  hop() {
    if (!this.paused && !this.walker?.map) this.walker?.jump(this.suit.steady)
  }

  get roverAction() {
    const { ground, walker, lynx } = this
    if (!ground?.parked || this.jumpTime || this.interior || walker?.map || walker?.gallery || walker?.scout) return
    if (!ground.rover) {
      if (this.mothership || lynx.left) return
      if (!walker || walker.grounded && walker.distance >= 0.03 && walker.distance < 0.09) return 'Deploy rover'
      return
    }
    if (!walker) return lynx.canRetrieve ? 'Retrieve rover' : undefined
    if (walker.vehicle) return walker.vehicle.canExit ? 'Exit rover' : undefined
    if (walker.grounded && walker.up.distanceTo(ground.rover.up) * ground.host.body.radius < 0.006) return 'Enter rover'
  }

  useRover() {
    const action = this.roverAction, { ground } = this
    if (!action || !ground) return
    this.stop()
    if (action === 'Retrieve rover') this.lynx.stow()
    else if (action === 'Deploy rover') {
      if (!this.walker) this.walk()
      this.walker!.deploy()
    } else if (action === 'Enter rover') this.walker!.enter(ground.rover!)
    else this.walker!.exit()
  }

  roverView() {
    const rover = this.driving
    if (!rover || this.walker?.map) return
    rover.chase = !rover.chase
    rover.centerView()
    this.walker!.look(0, 0)
  }

  recoverRover() {
    if (!this.driving || this.walker?.map) return
    this.stop()
    this.driving.recover()
    this.walker!.walk(this, 0)
  }

  toggleMap() {
    const walker = this.walker
    if (!walker || walker.gallery || walker.scout) return
    this.stop()
    walker.magnification = 1
    walker.map = walker.map ? undefined : new SurfaceMap(walker.log, walker.up, walker.ground)
  }

  interact(second = false) {
    const w = this.walker
    if (!w || this.paused) return
    if (w.lake) return w.lake.use(second)
    if (w.polar) {
      this.stop()
      w.polar.use(second)
      return w.walk(this, 0)
    }
    if (!w.dive) return w.inspect()
    const before = w.dive.submerged
    if (!before && w.dive.record && w.action === 'Launch submarine') this.voyage.preserve(this, 'europa')
    w.dive.use(second)
    if (before !== w.dive.submerged) {
      this.stop()
      w.walk(this, 0)
    }
  }

  walk(pitch = 0.14) {
    const ground = this.ground
    if (!ground?.parked || this.jumpTime || this.interior) return
    if (this.driving) return this.useRover()
    if (ground.walker?.scout) {
      this.stop()
      return ground.walker.recallScout()
    }
    if (ground.walker?.dive?.submerged) {
      this.stop()
      ground.walker.dive.camp()
      ground.walker.walk(this, 0)
      return
    }
    if (ground.walker?.lake?.submerged) {
      this.stop()
      ground.walker.lake.launch(this.weather.titan)
      ground.walker.walk(this, 0)
      return
    }
    if (ground.walker?.polar?.inside) {
      this.stop()
      ground.walker.polar.leave()
      ground.walker.walk(this, 0)
      return
    }
    if (ground.walker?.gallery && !ground.walker.dive && !ground.walker.lake && !ground.walker.polar) {
      this.stop()
      ground.walker.leave()
      return
    }
    this.stop()
    this.external = this.prefersChase
    this.paused = false
    if (ground.walker) {
      this.lost.active = false
      this.samples.transfer()
      ground.walker.log.park()
      ground.walker = null
    } else {
      const log = this.surfaceLog ?? new SurfaceLog(ground.host.body)
      this.logs.set(ground.host, log)
      ground.walker = new Walker(ground, ground.parked, pitch, log, this)
    }
    this.centerView()
  }

  flyField() {
    if (this.jumpTime) return
    if (this.field) { this.weapons.safe(); this.field = null; return }
    if (this.rockets || this.moored || this.walker || this.interior) return
    const host = this.world.get('vesta')
    if (!canOrbit(host)) return
    this.target = host
    this.trainingJump = 'practice'
    this.jump()
  }

  battleBlock(site: Battle['site']) {
    if (this.paused) return 'Resume flight to start a battle.'
    if (site === 'Here') return this.weapons.drillBlock
    if (this.weapons.block) return this.weapons.block
    if (this.rockets) return 'Rocket only disables jumps. Choose Here to fight at your position.'
    const host = this.world.get(site === 'Vesta' ? 'vesta' : 'moon')
    return canOrbit(host) ? '' : host.body.name + ' is unavailable. Choose another location.'
  }

  get canAmbush() { return !this.battleBlock('Vesta') }

  flyBattle(battle: Battle) {
    if (this.battleBlock(battle.site)) return
    if (battle.site === 'Here') return this.weapons.beginBattle(this.weapons.gun, battle)
    this.jumpToBattle(battle.site === 'Vesta' ? 'vesta' : 'moon', battle)
  }

  flyAmbush(waves: 1 | 3 = 1) {
    if (this.canAmbush) this.jumpToBattle('vesta', waves)
  }

  private jumpToBattle(id: 'vesta' | 'moon', battle: Battle | 1 | 3) {
    const retry = id === 'vesta' ? this.weapons.ambush : this.weapons.custom?.site === 'Lunar orbit'
    this.trainingJump = { weapon: this.weapons.gun, battle }
    this.target = this.world.get(id)
    this.jump()
    if (retry) {
      this.orbit()
      this.finishJump()
    }
  }

  private finishJump() {
    this.jumpTime = 0
    this.events.sync()
    if (this.wormhole?.guided) {
      this.wormhole.time = 0
      this.jumpTime = .001
    } else if (this.arcadeMode && (this.wormhole || this.forge.arriving || this.beyond.arriving)) this.arcade.hold()
    else if (this.forge.arriving || this.beyond.arriving) this.setAssist('hold')
    this.beyond.arriving = false
    this.forge.arriving = false
    if (this.pass && 'site' in this.pass.route) {
      if (this.pass.route.title === 'The Lost Expedition') {
        if (this.lost.finished) {
          this.voyage.preserve(this, 'mars')
          this.lost = new LostExpedition()
        }
        this.lost.start()
        this.suit.lamp = true
      }
      this.walk(0)
      if (!this.walker) this.lost.active = false
      if (this.walker && (this.approachingCamp || this.approachingLake || this.approachingCrater)) {
        this.walker.gallery = this.approachingLake ? this.titan.launch(this.weather.titan)
          : this.approachingCrater ? this.umbra.visit() : this.europa.camp()
        this.walker.walk(this, 0)
        this.suit.lamp = true
      } else this.walker?.face(this.walker.expeditionGoal?.local ?? this.pass.route.site.local)
    } else if (this.pass && !this.arcade.active && this.pass.route.title !== 'Earth reentry') {
      if (this.ground && this.ground.height < 30) this.hover()
      else this.setAssist('hold')
    }
    this.pass = undefined
    this.standBy(this.arrived)
    this.arrived = undefined
    const jump = this.trainingJump
    this.trainingJump = undefined
    if (!jump || jump === 'practice') return
    const lunar = typeof jump.battle !== 'number' && jump.battle.site === 'Lunar orbit'
    if (this.weapons.drillBlock || (lunar ? this.primary !== this.world.get('moon') : !this.field?.ambush)) {
      this.field = null
      return
    }
    if (typeof jump.battle === 'number') this.weapons.beginAmbush(jump.weapon, jump.battle)
    else this.weapons.beginBattle(jump.weapon, jump.battle)
  }

  /** The middle of a jump, when the ship is where it leads to. */
  private emerge() {
    const { crossing } = this
    if (crossing) {
      this.crossing = undefined
      return crossing.go()
    }
    const port = this.jumpPort
    this.jumpPort = undefined
    this.arrived = port
    if (this.later !== undefined) this.leap(this.later)
    this.later = undefined
    if (port && !port.lost) {
      if (this.impact || this.systems.lost) this.systems.restore()
      port.place(this, port.standoff)
      this.transfer(port.host)
      if (port instanceof RingIce) {
        this.ice = port
        port.sweep(this, 0)
      }
    } else {
      this.orbit()
      this.wormhole?.place(this, false)
    }
  }

  get canJump() { return !this.rockets && !this.moored && !this.walker && !this.interior && !this.jumpTime && destination(this.target) }

  /** A jump changes orbit at the midpoint. It never gives the ship a superluminal velocity. */
  jump(port?: Vessel, date?: number) {
    if (!this.canJump || port?.lost) return
    this.lynx.depart()
    this.releaseHold()
    this.pass = this.ride = this.race = this.dive = undefined
    this.wormhole = undefined
    this.weapons.safe()
    if (port !== this.contact) this.contact = undefined
    this.survey.cancel()
    this.charting.asked = undefined
    this.lab.endPass()
    this.stop()
    this.arcade.reset()
    this.ice = undefined
    this.leavingIce = false
    this.jumpPort = port
    this.crossing = undefined
    this.later = date
    this.forge.arriving = false
    if (port !== this.visitor.body || !port) this.visitor.active = false
    this.systems.space.clearAir()
    this.assist = 'coast'
    this.output = this.lift = 0
    this.jumpTime = 0.001
    this.missions.lock(this, 0)
    this.paused = false
  }

  /** A prepared encounter starts with a fresh ship and keeps the pilot's controls, rate and mode. */
  arrive(target: State, at?: Vector3, velocity?: Vector3, face = target.position) {
    this.walker?.log.park()
    for (const log of this.logs.values()) {
      for (const marker of log.marks.filter(m => m.source)) log.remove(marker)
    }
    this.orbital = new OrbitalKit(this)
    const frequency = this.events.frequency
    this.events = new FlightEvents(this)
    this.events.setFrequency(frequency)
    this.samples = new Samples(this)
    this.scouting = new Scouting()
    this.voyage = new Voyage()
    this.lab.endPass()
    this.traffic = [...network(this.world), ...ringPorts(this.world)]
    this.survey.cancel()
    this.survey.log.clear()
    this.charting = new Charting()
    this.beyond = new OtherSide()
    this.finds.clear()
    this.lynx.stow()
    this.europa = new Europa()
    this.titan = new Titan()
    this.lost = new LostExpedition()
    this.umbra = new Umbra()
    this.visitor = new Visitor()
    this.echoes = new Echoes()
    this.forge = new Nightforge(this)
    this.collectors = new Collectors()
    this.defense = new Defense()
    this.ride = this.race = this.dive = undefined
    this.missions = new Missions()
    this.moored = undefined
    this.planning = undefined
    this.ice = undefined
    this.leavingIce = false
    this.mothership = this.jumpPort = undefined
    this.shuttle.restore()
    this.shuttle.tank.fill()
    this.carrier.tank.fill()
    this.interior = undefined
    this.planner = this.site = this.atlas = this.golf = null
    this.target = target
    this.systems.restore()
    this.assist = 'coast'
    this.trainingJump = undefined
    this.pass = undefined
    this.wormhole = undefined
    this.jumpTime = 0
    this.external = this.prefersChase
    this.orbit()
    if (at && velocity) {
      this.position.copy(at)
      this.velocity.copy(velocity)
      this.attitude.setFromRotationMatrix(new Matrix4().lookAt(at, face, NORTH))
      this.bodyClearance = this.altitude
      this.ground?.sample(this)
    }
    this.chase?.settle(this)
    this.voyage.observe(this)
  }

  private orbit() {
    this.weapons.safe()
    this.systems.space.clearAir()
    const s = this.target
    const disk = this.world.sandbox?.accreting(s.body.id)
    // Another star may be far hotter than ours. Stay where the hull can take it.
    const heat = s.body.system && this.systems.simulation ? (starTemperature(s.body) ?? 0) / 650 : 0
    const r = Math.max(arrivalRange(s), disk ? disk.radius * 2.8 : 0, s.body.radius / 2 * heat * heat)
    const radial = s.position.clone().negate().normalize().applyAxisAngle(NORTH, 0.83)
    radial.y += 0.29
    if (!s.position.lengthSq()) radial.z = 1
    radial.setLength(r)
    this.position.copy(s.position).add(radial)
    const tangent = delta.crossVectors(NORTH, radial).setLength(orbitSpeed(s.body.gm ?? 0, r, this.world.sandbox?.gravity))
    this.world.motion(s.body.id, this.velocity).add(tangent)
    this.field = null
    if (this.impact || this.systems.lost) this.systems.restore()
    this.attitude.setFromRotationMatrix(new Matrix4().lookAt(this.position, s.position, NORTH))
    this.stop()
    this.arcade.reset()
    this.impact = null
    this.paused = false
    this.pinned = canOrbit(s) ? null : s
    this.refresh = 0
    this.primary = s
    this.gear = false
    this.ground = landable(s) ? this.surface(s) : null
    this.bodyClearance = this.altitude
    // Leave room under the planet for the helm.
    this.attitude.multiply(rotation.setFromEuler(turn.set(-0.09, 0.13, 0)))
    if (this.trainingJump && this.trainingJump !== 'practice') this.centerView()
    if (this.trainingJump && s.body.id === 'vesta' && canOrbit(s)) {
      const ambush = this.trainingJump !== 'practice'
      this.field = new Field(s, this.position, tangent, this.world.ut, ambush ? this.attitude : undefined)
    }
    this.ground?.sample(this)
    // Place the ship behind the jump curtain so the surface can load before we exit.
    if (this.pass) {
      const { route, heights } = this.pass
      if ('site' in route) landTrip(this, route, heights)
      else startPass(this, route, heights)
    }
    this.lynx.meet()
  }

  /** Return a bounded change of velocity. Thrust takes over from position and orbit holds. */
  private engines(seconds: number) {
    const manual = this.thrust.lengthSq() > 0
    if (this.hovering) {
      const { up, motion, host } = this.ground!
      // Vertical control follows the surface even with the nose pitched down.
      desired.set(this.thrust.x, 0, this.thrust.z).applyQuaternion(this.attitude).projectOnPlane(up)
      desired.addScaledVector(up, this.thrust.y).clampLength(0, 1)
      desired.multiplyScalar(this.brake ? 0 : this.boost ? 0.045 : 0.00165)
      gravityAt(this.world, host, burn).add(this.ground!.centripetal).sub(gravity).multiplyScalar(seconds)
      return burn.add(desired).add(motion).sub(this.velocity)
    }
    if ((manual || this.brake) && this.assist !== 'damp') this.assist = 'coast'
    if (!this.brake && (manual || this.assist === 'coast')) {
      return burn.copy(this.thrust).clampLength(0, 1).applyQuaternion(this.attitude).multiplyScalar(seconds * this.acceleration)
    }
    const host = this.reference
    // Braking in the ring should retain the orbital velocity shared with the ice.
    const frame = this.assist === 'orbit' ? undefined : this.ice
    relative.subVectors(this.velocity, frame?.velocity ?? this.world.motion(host.body.id, delta))
    if (this.assist === 'orbit') {
      // Natural gravity already supplies the centripetal acceleration.
      circularVelocity(host, this.position, relative, desired, this.world.sandbox?.gravity)
    } else {
      // Match the translating frame, including the pull on both it and the ship.
      gravityAt(this.world, frame ?? host, desired).sub(gravity).multiplyScalar(seconds)
      if (this.assist === 'hold') {
        const offset = delta.subVectors(this.position, frame?.position ?? host.position).sub(this.holdOffset)
        const speed = Math.min(offset.length() / Math.max(4, 2 * seconds), Math.sqrt(this.systems.thrust * offset.length()))
        desired.sub(offset.setLength(speed))
      }
    }
    const limit = this.assist === 'damp' && !this.brake ? 0.25 : IMPULSE
    return burn.subVectors(desired, relative).clampLength(0, limit * seconds)
  }

  /** Sweep in each body's moving frame so a fast pass can't skip through a small moon. */
  private checkPath(seconds: number) {
    let fraction = Infinity, strongest = 0
    let nearby: State | null = null, nearest = Infinity
    this.bodyClearance = Infinity
    for (const s of this.world.states) {
      if (!s.exists) continue
      const r = s.body.radius
      const end = delta.subVectors(this.position, s.position)
      const range = end.length()
      // The active terrain is sampled after movement. A moon like Phobos can be
      // closer than the landable world supplying that terrain.
      if (s !== this.ground?.host || range >= 4 * r || !landable(s))
        this.bodyClearance = Math.min(this.bodyClearance, range - cloudRadius(s, end))
      if (s.body.kind === 'craft') continue
      if (range < 4 * r && range / r < nearest && landable(s)) {
        nearest = range / r
        nearby = s
      }
      const pull = influence(s, range)
      if (pull > strongest) {
        strongest = pull
        this.primary = s
      }
      const begin = this.previous.get(s)!
      // A new fragment has no trajectory before its birth.
      if (Number.isNaN(begin.x)) begin.copy(end)
      this.systems.space.sweep(this.world, s, begin, end, seconds)
      if (s === this.ground?.host && landable(s)) {
        const hit = this.ground.crossing(begin, end, this.gear)
        if (hit < fraction) {
          this.impact = s
          fraction = hit
        }
        continue
      }
      // Test oblate cloud decks in scaled space. Keep the
      // original endpoints intact for the inertial contact position.
      const oblate = oblateClouds(s)
      const from = oblate ? stretchPole(s, relative.copy(begin)) : begin
      if (oblate) stretchPole(s, end)
      step.subVectors(end, from)
      const a = step.lengthSq(), b = from.dot(step), c = from.lengthSq() - r * r
      if (c > 0 && (b >= 0 || b * b < a * c)) continue
      const hit = c <= 0 ? 0 : (-b - Math.sqrt(b * b - a * c)) / a
      if (hit <= 1 && hit < fraction) {
        this.impact = s
        fraction = hit
      }
    }
    const swept = this.ground
    if (nearby !== swept?.host) this.ground = nearby ? this.surface(nearby) : null
    if (this.impact) {
      const s = this.impact
      this.refresh = 0
      if (swept?.host === s) this.position.copy(swept.contact)
      else {
        this.position.sub(s.position).lerp(this.previous.get(s)!, 1 - fraction)
        this.position.setLength(cloudRadius(s, this.position)).add(s.position)
      }
      this.pinned = null
      this.primary = s
      this.assist = 'coast'
      this.output = this.lift = 0
      this.bodyClearance = this.altitude
      if (canOrbit(s)) this.target = s
      this.stop()
      if (this.ground?.host === s) {
        this.velocity.addScaledVector(gravityAt(this.world, this, gravity), seconds / 2)
        if (this.ground.touchDown(this)) {
          this.impact = null
          this.pinned = s
          this.refresh = 0
          return
        }
      }
      if (this.systems.simulation) this.systems.hull = 0
    }
  }

  /** The ring around Earth stops a hull that flies into it without the help of the arcade controls. */
  private grazeRing() {
    const { world } = this, earth = world.get('earth')
    if (!world.climb || !earth.exists || this.secured) return 0
    const at = relative.subVectors(this.position, earth.position)
    if (Math.abs(at.length() - earth.body.radius - RING.altitude) > 60 || !keepOffRing(world, at)) return 0
    this.position.addVectors(earth.position, at)
    const held = world.motion('earth').add(delta.set(0, 2 * Math.PI / 86_164, 0).applyQuaternion(earth.spin).cross(at))
    const speed = held.distanceTo(this.velocity)
    this.velocity.copy(held)
    // Lying on it does no harm.
    if (speed < 0.02) return 0
    this.lab.say('The ring around Earth is in the way')
    return Math.min(1, speed / 3)
  }

  /** seconds that have passed but are too short for the date */
  private spare = 0
  /** One shared drift, including while exploring a surface. Captures can shift the experiment origin. */
  private advanceWorld(seconds: number, dt: number) {
    const { world, mothership } = this, sim = world.sandbox
    mothership?.drift(world, seconds)
    this.missions.signal.wreck?.drift(world, seconds)
    this.ice?.drift(world, seconds)
    this.visitor.body?.drift(world, seconds)
    this.forge.station?.drift(world, seconds)
    this.forge.wreck?.drift(world, seconds)
    for (const craft of this.traffic) craft.drift(world, seconds)
    this.collectors.drift(this, seconds)
    origin.setScalar(0)
    drift.setScalar(0)
    if (sim) {
      drift.copy(sim.originVelocity)
      origin.copy(sim.origin).addScaledVector(drift, seconds)
    }
    // A date cannot hold less than a sixth of a microsecond. What is lost would add up to a metre per second beside a fast planet.
    const from = world.ut, due = seconds + this.spare
    world.update(from + due / SECONDS_PER_DAY, true, false, dt)
    this.spare = due - (world.ut - from) * SECONDS_PER_DAY
    this.missions.advance(seconds)
    if (sim) {
      this.position.add(origin.sub(sim.origin))
      this.velocity.add(drift.sub(sim.originVelocity))
      this.lab.events(sim)
    }
    this.orbital.step(seconds)
    mothership?.finish(world, seconds, origin, drift)
    this.missions.signal.wreck?.finish(world, seconds, origin, drift)
    this.ice?.finish(world, seconds, origin, drift)
    this.visitor.body?.finish(world, seconds, origin, drift)
    this.defense.body?.finish(world)
    this.forge.station?.finish(world, seconds, origin, drift)
    this.forge.wreck?.finish(world, seconds, origin, drift)
    this.beyond.gate?.finish(world)
    for (const craft of this.traffic) craft.finish(world, seconds, origin, drift)
    this.collectors.finish(this, seconds, origin, drift)
    this.missions.light.advance(this, seconds)
    if (this.contact?.lost) this.contact = undefined
    if (this.docking?.target.lost) this.command(null)
  }

  /** Let months or years pass at once. Every craft stays where it is around its own world. */
  leap(ut: number) {
    const { world, mothership, missions, ice, visitor, forge } = this, motion = new Vector3()
    const crafts = [mothership, missions.signal.wreck, ice, visitor.body, forge.station, forge.wreck, ...this.traffic].filter((craft) => !!craft)
    for (const { host, position, velocity } of crafts) {
      position.sub(host.position)
      velocity.sub(world.motion(host.body.id, motion))
    }
    world.update(ut, true)
    for (const { host, position, velocity } of crafts) {
      position.add(host.position)
      velocity.add(world.motion(host.body.id, motion))
    }
    this.defense.body?.finish(world)
    this.collectors.anchor = undefined
    this.refresh = 0
  }

  step(dt: number, headset = false) {
    const elapsed = dt
    const chasing = headset && this.external
    if (chasing !== !!this.chase) {
      this.chase = chasing ? new Chase() : undefined
      this.centerView()
    }
    // Resolve tight passes without changing the pilot's speed setting. Bound the work
    // on very small holes, whose horizon crossing time can be shorter than a frame.
    if (dt && !this.paused && !this.secured && !this.jumpTime && !this.drive.active && !this.arcade.active &&
      isHole(this.primary.body) && this.world.sandbox?.gravity !== 'Newtonian') {
      for (let remaining = 16; remaining > 1 && dt > 0 && !this.impact; remaining--) {
        const host = this.primary, r = this.position.distanceTo(host.position)
        const v2 = this.velocity.distanceToSquared(this.world.motion(host.body.id, relative))
        const limit = 0.04 * r / Math.sqrt(v2 + host.body.gm! / r) / this.rate
        if (!(limit < dt)) break
        const h = Math.max(dt / remaining, limit)
        this.tick(h, headset)
        dt -= h
      }
    }
    this.collectors.update(this)
    this.tick(dt, headset)
    if (!this.paused && !this.planning && !this.holdingBattle(headset)) this.chase?.follow(this, elapsed)
    // The lance runs on the pilot's clock, also while they watch from the ground or through a jump.
    if (elapsed && !this.paused && !this.surveying && !this.planning && !this.walker?.map && !this.holdingBattle(headset)) this.forge.step(elapsed)
    this.voyage.observe(this)
  }

  /** Take a world out of this flight and let go of everything that referred to it. */
  shatter(lost: State) {
    const { world } = this
    const sim = world.sandbox ??= new Sandbox(world)
    sim.change({ kind: 'remove', id: lost.body.id })
    // The swarm builders could not have asked for more.
    if (lost.body.id === 'mercury' && world.climb) world.climb = world.climb.with({ cracked: world.ut })
    world.update(world.ut, true)
    if (this.primary === lost) {
      let strongest = 0
      for (const s of world.states) {
        const pull = s.exists ? influence(s, this.position.distanceTo(s.position)) : 0
        if (pull > strongest) { strongest = pull; this.primary = s }
      }
    }
    for (const craft of [...this.traffic, this.mothership, this.visitor.body, this.missions.signal.wreck, this.forge.station]) {
      if (craft?.host === lost) craft.host = this.primary
    }
    if (this.autopilot?.goal === lost) this.command(null)
    if (this.ground?.host === lost) this.ground = null
    if (this.impact === lost) this.impact = null
    if (this.pinned === lost) this.setReference(null)
    if (this.target === lost) this.target = this.primary
    const gate = this.wormhole
    if (gate && (gate.near.host === lost || gate.far.host === lost)) {
      this.wormhole = undefined
      if (gate.active) {
        // The route collapses around the ship. Drop it beside the mouth that is left.
        const { host } = gate.near.host === lost ? gate.far : gate.near
        this.target = host.exists ? host : this.primary
        this.orbit()
        this.jumpTime = 0
      }
    }
    this.refresh = 0
  }

  private tick(dt: number, headset: boolean) {
    this.interior?.step(dt)
    if (this.weapons.selected && this.weapons.block) this.weapons.safe()
    if (this.holdingBattle(headset)) return this.weapons.release()
    if (this.paused) this.weapons.release()
    if (!dt || this.paused || this.surveying || this.planning || this.walker?.map) return
    this.refresh -= dt
    this.lab.tick(dt)
    this.samples.step(dt)
    if (this.jumpTime) {
      if (this.wormhole?.active) return this.crossWormhole(this.wormhole, dt)
      const elapsed = this.jumpTime + dt
      if (this.jumpTime < 1 && elapsed >= 1) this.emerge()
      if (elapsed >= 2) this.finishJump()
      else this.jumpTime = elapsed
      return
    }
    if (this.impact || this.systems.lost) return
    if (this.defense.tow) return this.defense.haul(this, dt)
    const sim = this.world.sandbox
    if (sim?.blasts.length) this.systems.space.inertialStart.addVectors(this.position, sim.origin)
    if (this.moored || this.ground?.parked) {
      const { moored, ground, world, systems } = this, seconds = dt * this.rate
      // The station or ground carries the hull, but a passing shell can still strike it.
      const sources = world.sandbox?.blasts
      if (sources) for (const { id } of sources) {
        const s = world.get(id)
        this.previous.get(s)!.subVectors(this.position, s.position)
      }
      this.advanceWorld(seconds, dt)
      if (moored) {
        moored.place(this, moored.captureRange(this))
        this.primary = moored.host
        if (moored.lost) {
          if (moored === this.missions.light.port) {
            this.interior = undefined
            this.stop()
            this.centerView()
            this.missions.light.separate(this)
          } else if (this.interior?.station.linked) this.interior = undefined
          this.moored = undefined
        }
        this.bodyClearance = this.altitude
        ground?.sample(this)
      } else if (ground) {
        if (!landable(ground.host)) {
          this.lost.active = false
          this.samples.transfer()
          this.lynx.depart()
          this.ground = null
          this.pinned = null
          if (!this.target.exists) this.select(1)
          return
        }
        if (!ground.walker) this.look(this.turn.y * dt, this.turn.x * dt)
        ground.follow(this, dt)
      }
      systems.space.sample(this, seconds)
      if (sources) for (const { id } of sources) {
        const s = world.get(id)
        if (s.exists) systems.space.sweep(world, s, this.previous.get(s)!, delta.subVectors(this.position, s.position), seconds)
      }
      systems.update(seconds, 0, false)
      this.events.step(seconds, dt)
      this.defense.step(this, dt)
      this.charting.step(this, dt)
      this.beyond.step(this, dt)
      return
    }

    if (this.rockets && this.drive.active) this.drive.cut()
    this.drive.tick(dt)
    if (this.manualArcade && (this.arcade.facing || this.arcade.leveling || this.autopilot?.command === 'Face target') &&
      this.turn.lengthSq() < 0.04) this.turn.setScalar(0)
    // A dodge pressed before releasing thrust cannot run or decay outside the patch.
    if (this.leavingIce && this.arcade.dodging) this.arcade.halt()
    const accelerating = this.manualArcade && (this.boost || this.arcade.dodging)
    const course = this.steersByView ? this.course : undefined
    const manual = this.brake || course || this.turn.lengthSq() || this.thrust.lengthSq() || accelerating
    if (manual && !this.interior) this.releaseHold()
    if (manual && this.preparing) this.cancelPass()
    if (this.burn && (manual || this.systems.offline)) this.command(null)
    if (this.docking && (!this.docking.manual && manual ||
      this.drive.active || this.docking.target.lost || this.docking.manual && this.docking.target.range(this) > 0.65)) this.command(null)
    if (this.docking && this.gear && (this.ground?.height ?? Infinity) > 3) this.gear = false
    if (this.autopilot && (!this.autopilot.goal.exists || (this.autopilot.command !== 'Maintain altitude' && this.target !== this.autopilot.goal) ||
      manual)) this.command(null)
    if (this.manualArcade) this.angular.set(this.turn.x, this.turn.y, 0)
    else if (this.rotationAssist) this.angular.lerp(this.turn, 1 - Math.exp(-8 * dt))
    else this.angular.addScaledVector(this.turn, dt * 1.5).clampLength(0, 1.2)
    if (course) {
      this.angular.setScalar(0)
      this.arcade.facing = this.arcade.leveling = false
      const { pitch, yaw } = this.chase!.towards(this.attitude, course, dt, this.sensitivity, this.hovering)
      this.steer(pitch, yaw)
    } else this.steer(this.angular.x * dt, this.angular.y * dt, this.angular.z * dt)
    // Speed up the trajectory alone. Sticks and head tracking still respond in real time.
    if (this.brake) this.drive.cut()
    const { world, velocity } = this
    const arcade = this.manualArcade && !this.docking && !this.burn && (!this.autopilot || this.autopilot.command === 'Face target')
    if (!arcade) this.arcade.reset()
    const guns = this.weapons
    if (!arcade || this.autopilot) guns.tracking = false
    if (guns.tracking && guns.pinned && !this.inspecting && !(headset && this.wristMenu)) {
      // Assist only in the forward 30° cone. A pass behind the ship never initiates a turn.
      const bearing = guns.lead ?? guns.pinned.at
      if (ahead.set(0, 0, -1).applyQuaternion(this.attitude).dot(bearing) > 0.866 * bearing.length())
        this.arcade.face(this, dt, headset ? 0.38 : 0.82, bearing)
    }
    if (arcade && this.arcade.facing) {
      const { facing } = this.arcade, near = this.wormhole?.near
      const bearing = facing === 'event' && this.canFaceEvent ? this.events.direction
        : facing === 'signal' && this.ice?.tracking ? this.ice.signalDirection(ahead)
        : facing === 'home' ? homeward(this.world, ahead)
        : facing === 'wormhole' && near ? ahead.subVectors(near.host.position, this.position).add(near.offset) : undefined
      if (facing !== 'target' && !bearing || this.arcade.face(this, dt, headset ? 1 : 4, bearing)) this.arcade.facing = false
    }
    if (arcade && this.arcade.leveling && !this.chase) this.arcade.level(this, dt, headset)
    // Leave an untouched orbit or lab trajectory alone until the first manual translation.
    if (this.leavingIce && (!arcade || !(this.thrust.lengthSq() || this.boost))) this.leavingIce = false
    const moving = arcade && !this.leavingIce && (this.arcade.active || this.thrust.lengthSq() > 0 || this.brake || accelerating)
    if (!moving) this.ride = undefined
    if (moving) {
      if (!this.arcade.active) {
        this.refresh = 0
        this.lab.endPass()
      }
      this.assist = 'coast'
      this.arcade.move(this, dt, headset)
      this.exhaust.copy(this.arcade.velocity).normalize().negate().applyQuaternion(rotation.copy(this.attitude).invert())
    } else gravityAt(world, this, gravity)
    const guided = this.docking?.update(this, dt, gravity, burn) ?? this.autopilot?.update(this, dt, gravity, burn)
    const cruising = this.drive.active
    const seconds = cruising ? dt : dt * this.rate
    const { systems } = this
    const impulse = guided ?? (moving || this.leavingIce || cruising || this.burn ? burn.setScalar(0) : this.engines(seconds))
    correction.setScalar(0)
    if (this.burn) {
      const midpoint = this.burn.impulse(seconds, systems.thrust, impulse, systems.tank.budget)
      correction.copy(impulse).multiplyScalar(midpoint - seconds / 2)
      if (this.burn.remaining.lengthSq() < 1e-20) this.burn = undefined
    }
    systems.space.sample(this, seconds)
    if (systems.simulation && (this.hovering || this.autopilot?.command === 'Land' || this.autopilot?.command === 'Lift off'))
      impulse.sub(systems.space.drag)
    impulse.clampLength(0, Math.min(systems.thrust * seconds, systems.tank.budget))
    const dv = impulse.length()
    systems.tank.spend(dv)
    this.output = dv / seconds
    // Capture the engine impulse before drag is added to the change in velocity.
    if (dv) this.exhaust.copy(impulse).multiplyScalar(-1 / dv).applyQuaternion(rotation.copy(this.attitude).invert())
    this.lift = this.ground ? Math.max(0, impulse.dot(this.ground.up)) / seconds : 0
    if (systems.simulation) impulse.add(systems.space.drag)
    for (const [s, p] of this.previous) {
      if (s.exists) p.subVectors(this.position, s.position)
      else p.x = NaN
    }
    if (cruising) {
      this.drive.adjust(-this.thrust.z * 28 * dt)
      ahead.set(0, 0, -1).applyQuaternion(this.attitude)
      const distance = this.drive.advance(world, this.position, ahead, dt, this.autopilot?.warpLimit)
      this.position.addScaledVector(ahead, distance)
    }
    if (!moving) {
      velocity.addScaledVector(gravity, seconds / 2)
      this.position.addScaledVector(velocity, seconds).addScaledVector(impulse, seconds / 2).add(correction)
      velocity.add(impulse)
    }
    this.advanceWorld(seconds, dt)
    if (moving) this.arcade.follow(this)
    if (cruising && !this.drive.active && !this.autopilot && this.arcadeMode) {
      this.arcade.hold()
      this.refresh = 0
    }
    if (this.hovering) this.ground!.rotateWithGround(this.attitude)
    this.checkPath(seconds)
    let strike = moving ? 0 : this.collectors.strike(this) + this.grazeRing()
    if (this.field && !this.field.host.exists) {
      if (this.field.ambush) guns.safe()
      this.field = null
    }
    if (this.field && !this.field.ambush) {
      const host = this.field.host
      strike = this.field.sweep(this.previous.get(host)!, delta.subVectors(this.position, host.position), world.ut)
    }
    if (this.ice) {
      strike += this.ice.sweep(this, dt, moving ? dt : seconds)
      if (this.ice.lost || this.ice.host !== world.get('saturn') || !this.ice.host.exists || this.ice.pilot.lengthSq() > 1000 ** 2) {
        this.ice = undefined
        if (this.assist === 'hold' || this.assist === 'damp') this.assist = 'coast'
        // At the edge, Arcade speed jumps from metres to planetary distances.
        this.leavingIce = moving && !!(this.thrust.lengthSq() || this.boost)
        if (this.leavingIce) this.lab.say('Clear of the ice · Release thrust to resume free flight')
        this.arcade.reset()
      }
    }
    systems.update(seconds, this.output, cruising, strike)
    if (systems.offline || strike) {
      this.drive.cut()
      this.command(null)
      this.assist = 'coast'
      if (systems.lost) this.stop()
    }
    if (this.impact || this.landed) {
      this.systems.space.clearAir()
      this.arcade.reset()
    }
    if (!this.impact && !this.landed) {
      // The relay stop already copied the ice's end-of-step velocity.
      if (!moving && !this.ice?.stopped) velocity.addScaledVector(gravityAt(world, this, gravity), seconds / 2)
      if (this.ground) {
        this.ground.sample(this)
        this.bodyClearance = Math.min(this.bodyClearance, this.ground.height + this.ground.stand)
      }
    }
    if (!this.impact) this.lynx.meet()
    if (this.pinned && !this.pinned.exists) this.setReference(null)
    if (this.docking?.captured(this)) this.capture(this.docking.target)
    this.weapons.step(dt, impulse, this.previous)
    if (!destination(this.target)) this.select(1)
    this.missions.signal.step(this, dt)
    this.visitor.step(this, dt)
    this.defense.step(this, dt)
    this.race?.step(this, dt, strike > 0)
    this.dive?.step(this, dt, strike > 0)
    this.missions.lock(this, dt)
    // Both endpoints of a radio bearing must refer to the same instant, including Arcade drift.
    this.events.step(seconds, dt)
    if (this.secured) this.survey.cancel()
    else this.survey.step(this, dt)
    this.charting.step(this, dt)
    this.beyond.step(this, dt)
    const gate = this.wormhole
    if (gate) {
      if (!routeOpen(world) || this.impact || this.secured || this.rockets) this.wormhole = undefined
      else if (!cruising && !systems.offline && !this.interior && !this.weapons.drill &&
        gate.crosses(this, this.previous.get(gate.near.host)!)) {
        this.jump()
        this.wormhole = gate
        gate.enter()
      }
    }
  }
}
