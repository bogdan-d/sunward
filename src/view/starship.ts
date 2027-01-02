import { BackSide, Group, MathUtils, Mesh, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, Vector3, type IUniform, type WebGLRenderer } from 'three'
import type { Ship } from '../sim/ship.ts'
import { G, IMPULSE } from '../sim/propulsion.ts'
import { warpSpeed } from '../sim/warp.ts'
import { Board } from '../ui/board.ts'
import { flightControls } from '../ui/flight-controls.ts'
import { FlightGuide } from '../ui/flight-guide.ts'
import { records } from '../ui/survival-records.ts'
import { distance, FINGERS } from '../ui/dom.ts'
import { countdown, directions, drawNavigation, speed } from './instruments.ts'
import { AU } from '../sim/world.ts'
import { BridgeAudio, prepareFieldSounds } from './audio.ts'
import { Armrests, blinders } from './armrests.ts'
import { rocks } from './rocks.ts'
import { CombatView } from './combat.ts'
import { Chart, engineering } from './chart.ts'
import { lightsAt, starColor } from './lighting.ts'
import { bridge, cruiser, exhaust, kestrel, undercarriage } from './hull.ts'
import { clock } from '../sim/race.ts'
import { Reentry } from './reentry.ts'
import { lifeboat, trafficModel } from './outpost.ts'
import { freighter, type Freighter } from './freighter.ts'
import { decks } from './decks.ts'
import { DOOR } from '../sim/interior.ts'
import { EchoRelay } from './echo-relay.ts'
import { RingIceView } from './ring-ice.ts'
import { visitorModel } from './visitor.ts'
import { BOW } from '../sim/spacewalk.ts'
import { OrbitalView } from './orbital-kit.ts'
import { Sightings } from './flight-events.ts'
import { station } from './station.ts'
import { ringAngle } from '../sim/station.ts'
import { workshop } from './maintenance.ts'
import { spacewalk } from './spacewalk.ts'
import { burnStatus } from '../ui/burn.ts'
import { blastStatus, braking } from '../ui/systems.ts'
import type { Stage } from './stage.ts'
import { Passage } from './wormhole.ts'
import { Helmet } from './helmet.ts'
import { FieldMap } from './field-map.ts'
import type { CraterView } from './crater.ts'
import type { JezeroView } from './jezero.ts'
import type { TitanView } from './titan.ts'
import type { EuropaView } from './europa.ts'
import { GalleryCache } from './gallery.ts'
import { Landscape } from './landscape.ts'
import { Globe } from './globe.ts'
import { GolfView } from './golf.ts'
import { StarMapView } from './star-map.ts'
import type { Textures } from './textures.ts'
import { develops, paint } from './paint.ts'

const cyan = '#77e6ff', amber = '#ffae5d', chalk = '#e2f5fc', grey = '#7d9bac'
const relative = new Vector3(), bearing = new Vector3(), inverse = new Quaternion()

/** Advance one batch per frame, finishing synchronously only if someone arrives early. */
class Fitting<T extends { root: Group }> {
  private work?: Generator<void, T>
  model?: T
  constructor(private readonly build: () => Generator<void, T>) {}

  install(parent: Group, stage: Stage, needed: boolean, budget = 0) {
    this.work ??= this.build()
    const end = budget && performance.now() + budget
    let step = this.work.next()
    while (!step.done && (needed || end && performance.now() < end)) step = this.work.next()
    if (!step.done) return
    this.model = step.value
    this.work = undefined
    parent.add(this.model.root)
    if (!needed) stage.prepareModel(this.model.root)
  }
}

function severity(ship: Ship) {
  const alert = ship.alert
  if (alert === 'impact' || alert === 'collision' || alert === 'hull' || ship.systems.cutout) return 2
  return alert || ship.systems.offline ? 1 : 0
}

/** One shared instrument strip for both eyes, mounted on the sloping console. */
function instruments(board: Board, ship: Ship, throttle: number) {
  const { reference, target, position, drive } = ship
  const { v: velocity, closing, danger, compact } = ship.navigation
  const ground = ship.radar
  const v = ship.ice ? ship.ice.speed(ship) : ship.arcade.active ? ship.arcade.velocity.length() : ground ? Math.hypot(ground.vertical, ground.lateral) : velocity.length()
  const alt = Math.max(0, ground?.height ?? (ship.ground?.host === reference && ship.ground.height < 0.25 * reference.body.radius
    ? ship.ground.height : ship.altitude))
  const pin = ship.waypoint
  const craft = ship.docking?.target ?? ship.contact
  const gate = ship.wormhole, race = ship.race && !ship.race.over && !ship.jumpTime ? ship.race : undefined, dive = ship.dive && !ship.dive.over && !ship.jumpTime ? ship.dive : undefined
  const range = dive ? Math.round(100 * dive.depth) + '%' : race ? distance(ship.targetBearing(relative).length()) : gate?.active ? gate.progress > 0 ? Math.floor(gate.progress * 100) + '%'
    : distance(Math.max(0, relative.subVectors(position, gate.near.host.position).distanceTo(gate.near.offset) - gate.near.radius))
    : craft ? distance(craft.range(ship)) : pin && ground ? distance(pin.range(ground)) : distance(position.distanceTo(target.position))
  const destination = dive ? 'DEPTH   /   ' + dive.site.title.toUpperCase() : race ? 'GATE   /   ' + (race.next + 1) + ' OF ' + race.gates.length : gate?.active ? 'WORMHOLE   /   ' + gate.far.host.body.name.toUpperCase() : craft ? 'NAV   /   ' + craft.name.toUpperCase()
    : pin ? 'SITE   /   ' + (pin.hazard || pin.name || target.body.name).toUpperCase() : 'NAV   /   ' + target.body.name.toUpperCase()
  const alert = danger && danger.seconds < 120
  const drag = ship.systems.simulation && ship.systems.space.density > 0
  const state = ship.surveying ? 'SURVEY' : ship.paused ? 'PAUSED' : ship.systems.offline ? 'OFFLINE' : gate?.active ? 'TRANSIT' : ship.jumpTime ? 'JUMP' : ship.impact ? 'CONTACT' : race ? race.time < 0 ? 'READY' : clock(race.total) : dive ? dive.time < 0 ? 'READY' : clock(dive.left)
    : ship.moored ? 'DOCKED' : ship.landed ? 'LANDED' : ship.burn ? ship.burn.delay ? 'ARMED' : 'BURN' : ship.docking ? ship.docking.phase.toUpperCase() : ship.autopilot ? ship.autopilot.phase.toUpperCase()
    : drive.active ? 'WARP' : ship.brake ? 'BRAKING' : ship.hovering ? 'HOVER'
    : ship.arcade.active ? ship.arcade.dodging ? 'DODGE' : ship.boost ? 'BOOST' : !v ? 'HOLDING' : ship.thrust.lengthSq() ? 'CRUISE' : 'SLOWING'
    : ship.thrust.lengthSq() && throttle ? ship.boost ? 'IMPULSE' : 'THRUST' : ship.assist.toUpperCase()
  const level = severity(ship)
  const warning = level || ship.brake || ship.paused
  const issue = ship.alert?.toUpperCase() ?? 'DRIVES OFFLINE'
  const blast = blastStatus(ship)
  const power = Math.round((race ? race.tank : dive ? 1 - dive.strain : throttle) * 16)
  const departure = ship.missions.light.departure(ship)
  const message = gate?.active ? gate.status : ship.impact ? ship.rockets ? 'Reset flight in Lab' : 'Jump to recover' : ship.jumpTime ? target.body.gm ? 'Orbit insertion' : 'Rendezvous'
    : dive ? dive.news
    : ship.notice ? ship.notice
    : ship.systems.warning || ship.systems.offline ? ship.systems.status
    : departure ? departure
    : ship.missions.light.active && ship.contact === ship.missions.light.port && !ship.docking ? ship.missions.light.status
    : ship.moored ? ship.missions.receipt || blast || 'Station services · Ops'
    : ship.landed ? ship.missions.objective || blast || 'Touchdown · Engines idle'
    : ship.burn ? burnStatus(ship.burn)
    : ship.missions.rescue && (ship.missions.stage !== 'Intercept' || ship.missions.remaining < 600) ? ship.missions.objective
    : ship.docking ? ship.docking.target.name + ' · ' + distance(ship.docking.target.range(ship)) + ' · ' + speed(ship.docking.target.speed(ship))
    : ground && ship.autopilot?.command === 'Land' ? 'Auto · ' + ship.autopilot.phase
    : alert && !ship.hovering ? (drag ? 'Vacuum impact · ' : 'Coast impact · ') + danger.body.body.name + ' in ' + countdown(danger.seconds)
    : blast ? blast
    : ship.ice ? ship.ice.status
    : ship.visitor.locked ? 'Spin matched · Airlock ready'
    : ship.visitor.approaching ? 'Matching spin · ' + distance(ship.visitor.body!.range(ship))
    : ship.events.alert ? ship.events.alert
    : ship.forge.readiness ? ship.forge.readiness
    : craft ? craft.host.body.name + ' · ' + speed(craft.speed(ship)) + ' relative'
    : pin ? directions(ship)
    : ship.hovering ? 'Hover · Gear down'
    : ship.lab.pass && ship.lab.message ? ship.lab.message : ship.lab.message ? ship.lab.brief
    : ship.missions.active ? ship.missions.objective
    : ship.autopilot ? 'Auto · ' + ship.autopilot.command
    : drive.active ? drive.limitedBy ? 'Limited · ' + drive.limitedBy.body.name : 'Manual warp'
    : drive.droppedAt ? 'Warp cut · ' + drive.droppedAt.body.name : speed(Math.abs(closing)) + (closing < -0.0005 ? ' receding' : ' closing')
  const engine = race ? 'BOOST' : dive ? 'HULL' : drive.active ? 'SET   ' + warpSpeed(drive.requested) : ship.manualArcade && !ship.autopilot && !ship.burn && !ship.docking
    ? 'ARCADE    ' + ship.arcade.speed + '×' : (ship.acceleration / G).toFixed(1) + ' g' + (ship.rotationAssist ? '    AUTO ROT' : '    FREE ROT')
  const stop = ship.systems.offline ? 'Drives offline' : drive.active ? 'Impulse · ' + speed(v)
    : ship.ice?.tracking ? ship.ice.guidance(ship)
    : ship.ice ? 'Avoid large ice' : ground ? 'Landing gear · ' + (ship.gear ? 'Down' : 'Up') : braking(ship)
  const tank = ship.systems.tank
  const fuel = tank.limited ? 'FUEL   ' + Math.ceil(tank.fraction * 100) + '%' : 'SURVEY   07'
  const reading = drive.active ? warpSpeed(drive.speed) : compact && !ship.arcade.active ? ship.impact || compact.speed == null ? '—' : speed(compact.speed) : speed(v)
  board.write([ship.name, destination, state, ship.rate, target.body.id, reference.body.id, range, reading, distance(alt), message, power, engine, stop, fuel, level, issue].join('|'), (c) => {
    const rect = (x: number, y: number, w: number, h: number, color: string) => {
      c.fillStyle = color
      c.fillRect(x, y, w, h)
    }
    const label = (text: string, x: number, y: number, size: number, color = chalk, room = 360) => {
      c.font = '500 ' + size + 'px system-ui, sans-serif'
      c.fillStyle = color
      c.fillText(text, x, y, room)
    }
    rect(0, 0, board.width, board.height, '#091322')
    for (const x of [409, 703, 1221, 1508]) rect(x, 15, 2, 185, '#2f4d61')
    for (const [x, w, color] of [[10, 391, grey], [418, 277, cyan], [712, 501, amber], [1230, 270, cyan], [1518, 392, grey]] as const) {
      rect(x, 0, w, 5, color)
      rect(x, 208, w, 2, '#395465')
    }
    label(ship.name.toUpperCase().split('').join(' '), 38, 77, 44, chalk)
    label(fuel + '     /     ' + (drive.active ? 1 : ship.rate) + '×', 40, 130, 27, tank.limited && tank.fraction < 0.1 ? amber : cyan)
    label(stop, 40, 175, 27, grey, 342)
    label(drive.active ? 'WARP SPEED' : compact ? 'LOCAL SPEED' : ship.impact ? 'IMPACT SPEED' : 'SPEED', 439, 49, 25, cyan)
    label(reading, 437, 112, 42, chalk, 239)
    label(drive.active ? 'Set ' + warpSpeed(drive.requested) : ship.ice ? 'Rel. ring ice' : ship.arcade.active ? 'Adaptive speed' : ground ? 'Over ground' : 'Rel. ' + reference.body.name, 439, 172, 28, grey, 238)
    if (level) {
      rect(714, 0, 497, 71, level === 2 ? '#902522' : '#643813')
      label((level === 2 ? 'ALERT   /   ' : 'CAUTION   /   ') + issue, 744, 47, 33, '#fff3de', 441)
    } else label(destination, 744, 52, 33, pin && !pin.hazard ? '#87fbd5' : amber, 441)
    label(range, 743, 118, 49, chalk, 441)
    label(message, 745, 172, 30, ship.impact || alert ? amber : grey, 441)
    label(ground ? 'CLEARANCE' : 'ALTITUDE', 1250, 49, 25, cyan)
    label(distance(alt), 1249, 112, 40, chalk, 238)
    label((ground?.host ?? reference).body.name, 1250, 172, 28, grey, 238)
    label(engine, 1550, 49, 25, grey)
    label(state, 1549, 114, 46, warning ? amber : cyan)
    for (let i = 0; i < 16; i++) rect(1551 + i * 20, 148, 14, 29, i < power ? ship.boost || warning ? amber : cyan : '#214358')
  })
}

function locator(kind: 'bearing' | 'course' | 'nose') {
  const mesh = new Mesh(new PlaneGeometry(0.23, 0.23), paint({
    uniforms: { pin: { value: false }, caution: { value: false }, edge: { value: false }, retro: { value: false }, course: { value: kind === 'course' }, nose: { value: kind === 'nose' } },
    vertexShader: `varying vec2 p; void main(){p = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `
      varying vec2 p; uniform bool edge, course, retro, nose, pin, caution;
      void main(){
        if (nose) {
          float d = min(length(p), max(abs(p.y),.46-abs(p.x)));
          gl_FragColor = vec4(vec3(.83,.94,1.)*(1.-smoothstep(.06,.14,d)), .68*(1.-smoothstep(.14,.28,d)));
          return;
        }
        if (course) {
          float d = min(abs(length(p)-.38), max(abs(p.y), .38-abs(p.x)));
          if (retro) d = min(d, max(abs(abs(p.x)-abs(p.y))*.7, length(p)-.38));
          gl_FragColor = vec4((retro ? vec3(1.,.34,.4) : vec3(.16,.85,1.))*(1.-smoothstep(.04,.11,d)), .9*(1.-smoothstep(.12,.2,d)));
          return;
        }
        if (pin) {
          float d = edge ? abs(p.x + abs(p.y)*.86 - .34) : abs(abs(p.x) + abs(p.y) - .74);
          if (edge && abs(p.y)>.62) discard;
          vec3 color = caution ? vec3(1.,.44,.08) : vec3(.18,1.,.64);
          gl_FragColor = vec4(color*(1.-smoothstep(.07,.14,d)), .97*(1.-smoothstep(.15,.23,d)));
          return;
        }
        float d = edge ? abs(p.x + abs(p.y)*.86 - .34) : abs(length(p)-.68);
        if(edge ? abs(p.y)>.62 : min(abs(p.x),abs(p.y))<.32) discard;
        gl_FragColor = vec4(vec3(1.,.51,.15)*(1.-smoothstep(.045,.1,d)), .88*(1.-smoothstep(.1,.18,d)));
      }`,
    transparent: true, depthWrite: false,
  }))
  return mesh
}

/** A direction outside the windscreen becomes an arrow along its edge. */
function point(marker: ReturnType<typeof locator>, dir: Vector3, limit: number) {
  const edge = Math.max(Math.abs(dir.x) / limit, Math.abs(dir.y) / .34)
  const away = edge > -dir.z
  marker.material.uniforms.edge!.value = away
  marker.rotation.z = away ? Math.atan2(dir.y, dir.x) : 0
  const scale = 3 / Math.max(1e-8, edge, -dir.z)
  marker.position.set(edge < 1e-8 && away ? limit * 3 : dir.x * scale, dir.y * scale, -3)
}

/** A brief optical transition around the cut between two orbits. It never rotates the pilot's seat. */
function corridor() {
  return new Mesh(new SphereGeometry(7, 32, 16), paint({
    uniforms: { time: { value: 0 }, cruise: { value: 0 } },
    vertexShader: `varying vec3 p; void main(){p = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `
      varying vec3 p; uniform float time, cruise;
      void main(){
        vec3 n = normalize(p);
        float a = atan(n.x,n.y) * 55.;
        float seed = fract(sin(floor(a)*78.41)*271.92);
        float streak = 1.-smoothstep(.01,.14,abs(fract(a)-.5));
        float r = length(n.xy);
        float tail = fract(seed*10. + time*(.4+seed) - n.z*.9);
        if (cruise > 0.) {
          float trace = streak * pow(tail,6.) * smoothstep(.16,.88,r);
          gl_FragColor = vec4(vec3(.26,.65,1.),trace*cruise*.68);
          return;
        }
        float drive = smoothstep(0.,.86,1.-abs(time-1.));
        vec3 tunnel = vec3(.005,.019,.052) + vec3(.13,.5,1.) * (0.18*pow(1.-r,4.)+streak*pow(tail,9.)*r*2.);
        gl_FragColor = vec4(tunnel,drive);
      }`,
    side: BackSide, depthWrite: false, transparent: true,
  }))
}

export class Starship {
  readonly root = new Group()
  readonly landscape: Landscape
  private readonly orbital = new OrbitalView()
  private readonly sightings = new Sightings()
  private readonly gallery = new GalleryCache()
  private titan?: TitanView
  private europa?: EuropaView
  private jezero?: JezeroView
  private crater?: CraterView
  readonly chart = new Chart()
  readonly globe: Globe
  readonly atlas: StarMapView
  readonly golf: GolfView
  readonly fieldMap: FieldMap
  private readonly swarm = rocks()
  private combat?: CombatView
  readonly inputs = flightControls()
  /** The hologram that has the pilot's attention, if there is one. */
  get hologram() { return this.golf.root.visible ? this.golf : this.atlas.root.visible ? this.atlas : this.globe }
  readonly audio = new BridgeAudio(this.inputs)
  readonly guide = new FlightGuide(this.inputs)
  get vibration() { return this.inputs.settings.vibration }
  set vibration(on: boolean) { this.inputs.adjust({ vibration: on }) }
  rumble = 0
  readonly arms: Armrests
  private readonly helmet: Helmet
  private readonly shade = blinders()
  private readonly last = new Quaternion()
  private readonly helm = bridge()
  private readonly cabin = new Group()
  private readonly hull = new Fitting(() => spacewalk(this.renderer, this.ship))
  private readonly tools = new Fitting(() => workshop(this.renderer))
  private readonly station = new Fitting(() => station(this.renderer))
  private readonly decks: ReturnType<typeof decks>
  private readonly ship = cruiser()
  private shuttle?: ReturnType<typeof kestrel>
  private readonly traffic = new Map<string, ReturnType<typeof trafficModel>>()
  private fittingWreck?: ReturnType<typeof freighter>
  private ice?: RingIceView
  private relay?: EchoRelay
  private readonly interstellar = new Fitting(visitorModel)
  private wreck?: Freighter
  private capsule?: ReturnType<typeof lifeboat>
  private readonly jets = exhaust()
  private readonly entry = new Reentry()
  private readonly legs = undercarriage()
  private readonly nav = locator('bearing')
  private readonly beacon = locator('bearing')
  private readonly course = locator('course')
  private readonly nose = locator('nose')
  private readonly jump = corridor()
  private passage?: Passage
  private readonly panel: Board
  private readonly display: Board
  private readonly systems: Board
  private time = 0
  private elapsed = 1
  private lastHit = 0
  private travel = 0
  private gear = 0
  private shutters = 0

  constructor(private readonly renderer: WebGLRenderer, textures: Textures, scale: IUniform<number>) {
    this.landscape = new Landscape(renderer)
    this.globe = new Globe(renderer, textures)
    this.atlas = new StarMapView(renderer, scale)
    this.golf = new GolfView(renderer, textures, scale)
    this.fieldMap = new FieldMap(renderer)
    this.root.add(this.globe.root, this.atlas.root, this.golf.root, this.fieldMap.board.mesh)
    this.arms = new Armrests(renderer, this.helm.material)
    this.helmet = new Helmet(renderer)
    this.root.add(this.shade, this.swarm.mesh, this.helmet.root)
    this.legs.mesh.material = this.ship.material
    Object.assign(this.ship.material.uniforms, this.landscape.lamp)
    this.ship.add(this.jets, this.legs.mesh)
    this.panel = new Board(renderer, 1920, 216, 1.92)
    const { mesh } = this.panel
    this.display = new Board(renderer, 600, 860, 0.422)
    this.systems = new Board(renderer, 600, 860, 0.422)
    this.root.add(this.display.mesh, this.systems.mesh, this.chart.root)
    for (const { mesh } of [this.panel, this.display, this.systems]) {
      mesh.material.map!.colorSpace = SRGBColorSpace
      mesh.material.onBeforeCompile = develops
      mesh.material.transparent = false
      mesh.material.depthTest = mesh.material.depthWrite = true
    }
    this.jets.renderOrder = 22
    this.nav.renderOrder = this.course.renderOrder = this.nose.renderOrder = 25
    this.beacon.material.uniforms.pin!.value = true
    this.beacon.material.depthTest = false
    this.beacon.renderOrder = 26
    this.nose.position.z = -5
    this.decks = decks(renderer, this.helm.material)
    this.cabin.add(this.helm, this.arms.root, this.decks.root)
    this.root.add(this.cabin, mesh, this.ship, this.nav, this.beacon, this.course, this.nose, this.jump)
  }

  async prepareCrater() {
    const [{ CraterView }] = await Promise.all([
      import('./crater.ts'),
      prepareFieldSounds().catch(() => console.warn('Lunar instrument sound unavailable.')),
    ])
    this.crater ??= new CraterView()
  }

  async prepareJezero() {
    const [{ JezeroView }] = await Promise.all([
      import('./jezero.ts'),
      prepareFieldSounds().catch(() => console.warn('Jezero ambient sound unavailable.')),
    ])
    this.jezero ??= new JezeroView()
  }

  async prepareTitan() {
    if (this.titan) return
    const [{ TitanView }] = await Promise.all([
      import('./titan.ts'),
      prepareFieldSounds().catch(() => console.warn('Titan ambient sound unavailable.')),
    ])
    this.titan ??= new TitanView()
  }

  async prepareEuropa() {
    if (this.europa) return
    const { EuropaView } = await import('./europa.ts')
    this.europa ??= new EuropaView()
  }

  disembark() {
    this.audio.close()
    this.landscape.clear()
    this.gallery.clear()
    this.europa?.clear()
    this.titan?.clear()
    this.jezero?.clear()
    this.crater?.clear()
  }

  board(pilot: Ship) {
    this.gallery.clear()
    this.europa?.clear()
    this.titan?.clear()
    this.jezero?.clear()
    this.crater?.clear()
    void this.audio.start()
    pilot.weapons.onSurvivalEnd = run => records[run.mode]?.finish(run)
    this.guide.stop()
    this.gear = pilot.gear ? 1 : 0
    this.shutters = this.rumble = 0
    this.elapsed = 1
  }

  chartHit(at: Vector3, ahead: Vector3, touch?: Vector3) {
    return this.chart.hit(this.systems, at, ahead, touch)
  }

  update(pilot: Ship, stage: Stage, dt: number) {
    const { rig, headset } = stage
    const vr = headset.on
    const device = vr ? headset.hands.some(h => h.source.hand) ? 'hand' : 'controller' : FINGERS ? 'touch' : 'keyboard'
    this.guide.tick(pilot, dt, device)
    const { eye, camera: { aspect } } = rig
    const { root, helm, nav, course, jump, panel } = this
    const home = pilot.mothership
    if (home && !this.shuttle) {
      this.shuttle = kestrel()
      Object.assign(this.shuttle.material.uniforms, this.landscape.lamp)
      root.add(this.shuttle)
    }
    if (this.shuttle) this.shuttle.visible = false
    const ship = home ? this.shuttle! : this.ship
    if (this.jets.parent !== ship) {
      ship.add(this.jets, this.legs.mesh)
      this.legs.mesh.material = ship.material
    }
    root.position.copy(eye)
    root.quaternion.copy(pilot.external || pilot.walker ? pilot.view : pilot.interior?.station.attitude ?? pilot.attitude)
    root.scale.setScalar(eye.length())
    const interior = pilot.walker?.gallery
    this.titan?.show(stage, root, pilot.walker?.lake, pilot.suit.lamp, pilot.approachingLake)
    this.europa?.show(stage, root, pilot.walker?.dive, pilot.suit.lamp, pilot.approachingCamp)
    this.jezero?.show(stage, root, pilot)
    this.crater?.show(stage, root, pilot)
    this.gallery.show(root, interior && 'plan' in interior ? interior : undefined, pilot.walker?.entrance, pilot.suit.lamp, pilot.paused ? 0 : dt)
    ship.visible = pilot.external || !!pilot.walker
    this.cabin.visible = !ship.visible
    const visitor = pilot.interior
    helm.visible = !ship.visible && (!visitor || visitor.deck === 'Bridge' && (visitor.position.z < DOOR || visitor.door > 0))
    // From behind the ship a headset has the instruments at its feet, clear of the view ahead. In combat the gunsight's take their place.
    panel.mesh.visible = helm.visible || !!pilot.chase && !pilot.weapons.armed
    if (pilot.interior) this.cabin.position.copy(pilot.interior.position).negate()
    else this.cabin.position.setScalar(0)
    if (this.cabin.visible) this.decks.update(visitor, this.time)
    const linked = visitor?.station.linked && (visitor.airlock.departing || visitor.airlock.outer > 0)
    if (visitor && pilot.moored) {
      if (!this.station.model) this.station.install(this.cabin, stage, !!linked)
    } else if (visitor && (visitor.destination === 'Airlock' || visitor.deck === 'Airlock')) {
      if (!this.hull.model) this.hull.install(this.cabin, stage, visitor.eva)
      if (this.hull.model && !this.tools.model && pilot.systems.maintenance.fault) {
        this.tools.install(this.cabin, stage, visitor.eva)
      }
    }
    const hub = this.station.model, exterior = this.hull.model, service = this.tools.model
    if (hub) {
      hub.root.visible = !!linked
      if (visitor && (linked || visitor.station.light)) hub.update(visitor, headset, this.time)
    }
    if (exterior) {
      exterior.root.visible = !!visitor?.eva
      if (visitor?.eva) exterior.update(visitor, headset, this.time)
    }
    if (service) {
      if (visitor?.eva) service.update(visitor, headset, this.time)
      else service.root.visible = false
    }
    if (pilot.walker?.gallery) ship.visible = false
    this.globe.update(pilot.planner, vr)
    this.atlas.update(pilot, vr, dt)
    this.golf.update(pilot, vr, dt)
    this.fieldMap.update(pilot.walker, vr, this.landscape)
    this.arms.root.visible = helm.visible && !pilot.surveying
    if (this.arms.root.visible) this.arms.update(pilot, vr, dt, this.guide.cue)
    const shade = this.shade.material.uniforms
    // The car and the floor stay still to the pilot as the wheel turns beneath them.
    const facing = visitor && pilot.moored ? inverse.setFromEuler(visitor.angles) : pilot.view
    const rate = this.last.angleTo(facing) / Math.max(dt, 0.001)
    this.last.copy(facing)
    const stride = visitor ? visitor.station.transit ? 0 : visitor.move.length() * 0.56
      : pilot.paused ? 0 : pilot.walker?.gallery ? .56 * Math.min(1, pilot.thrust.length())
      : pilot.walker ? Math.min(0.65, pilot.walker.velocity.length() * 270) : 0.6 * pilot.arcade.load
    const dim = vr && pilot.vignette ? Math.min(0.9, Math.max(stride, rate * 1.6)) : 0
    shade.amount!.value += (dim - shade.amount!.value) * (1 - Math.exp(-dt * 8))
    this.shade.visible = shade.amount!.value > 0.01
    const width = vr ? 1 : Math.min(1, aspect)
    const cruise = pilot.drive.active ? Math.log1p(pilot.drive.speed) / 20 : 0
    const power = pilot.paused || pilot.impact || pilot.systems.lost ? 0 : pilot.jumpTime ? 1 : cruise || pilot.arcade.load || Math.log1p(pilot.output * 1000) / Math.log1p(IMPULSE * 1000)
    const heat = MathUtils.smoothstep(pilot.systems.kelvin, 490, 1010)
    const load = Math.max(heat, power, pilot.systems.space.plasma)
    if (!pilot.paused) {
      this.time += dt
      this.shutters = MathUtils.damp(this.shutters, load, load > this.shutters ? 6 : 1.8, dt)
      this.gear = pilot.landed ? 1 : MathUtils.clamp(this.gear + (pilot.gear ? dt : -dt) / 0.72, 0, 1)
    }
    this.entry.update(pilot, ship, this.cabin, this.time, vr)
    if (ship.visible) {
      ship.position.copy(rig.hullOffset)
      ship.scale.setScalar(rig.hullScale)
      ship.quaternion.copy(pilot.view).invert().multiply(pilot.attitude)
      this.legs.mesh.visible = this.gear > 0
      if (this.gear) this.legs.settle(pilot.ground, MathUtils.smoothstep(this.gear, 0, 1))
      const aft = cruise || (pilot.output || pilot.arcade.active ? Math.max(0, pilot.exhaust.z) * power : 0)
      this.jets.visible = aft > 0.02
      this.jets.scale.z = 0.09 + aft * 0.62
      this.jets.material.uniforms.time!.value = this.time
      this.jets.material.uniforms.power!.value = aft
    }
    // Both terrain and hull shaders measure the helmet light from the centre of the ship, in metres.
    const { uLampEye, uLampAim, uFlashlight } = this.landscape.lamp
    uFlashlight.value = visitor?.eva ? visitor.suit.lamp : !!pilot.walker && !pilot.driving && pilot.suit.lamp
    if (uFlashlight.value) {
      if (visitor?.eva) inverse.setFromEuler(visitor.angles)
      else inverse.copy(ship.quaternion).invert()
      uLampEye.value.setScalar(0)
      uLampAim.value.set(0, 0, -1)
      if (vr) {
        uLampEye.value.add(headset.face)
        uLampAim.value.applyQuaternion(headset.orientation)
      }
      uLampEye.value.applyQuaternion(inverse)
      if (visitor?.eva) {
        uLampEye.value.add(visitor.position)
        uLampEye.value.z -= BOW
      } else uLampEye.value.sub(relative.copy(rig.hullOffset).applyQuaternion(inverse))
      uLampAim.value.applyQuaternion(inverse)
    }
    const level = severity(pilot)
    const uniforms = (ship.visible ? ship : helm).material.uniforms
    uniforms.metres!.value = pilot.hullMetres
    uniforms.time!.value = this.time
    uniforms.power!.value = power
    uniforms.alert!.value = level
    uniforms.shutters!.value = this.shutters
    uniforms.ripple!.value = this.vibration ? 1 : 0
    uniforms.headlights!.value = pilot.headlights && !pilot.systems.lost
    uniforms.landingLights!.value = pilot.landingLights && pilot.gear && !pilot.systems.lost
    const lamp = lightsAt(pilot.world, pilot.position)[0]
    const light: Vector3 = uniforms.sun!.value
    if (lamp) {
      light.subVectors(lamp.source.position, pilot.position)
      const flux = pilot.world.sandbox ? lamp.intensity : lamp.intensity * Math.min(4, (AU / Math.max(1, light.length())) ** 0.44)
      starColor(lamp.kelvin, uniforms.tintSun!.value).multiplyScalar(flux)
      light.normalize()
    } else {
      uniforms.tintSun!.value.setScalar(0)
      light.setScalar(0)
    }
    if (home) {
      const hull = this.ship
      hull.visible = !home.lost && home.range(pilot) < 70
      if (hull.visible) {
        inverse.copy(root.quaternion).invert()
        hull.position.subVectors(home.position, rig.observer).applyQuaternion(inverse).divideScalar(rig.localKm)
        hull.scale.setScalar(0.0175 / rig.localKm)
        hull.quaternion.multiplyQuaternions(inverse, home.attitude)
        const u = hull.material.uniforms
        u.sun!.value.copy(light).applyQuaternion(inverse.copy(home.attitude).invert())
        u.tintSun!.value.copy(uniforms.tintSun!.value)
        u.time!.value = this.time
        u.power!.value = 0
      }
    }
    const { signal, story } = pilot.missions
    const wreck = signal.wreck
    const nearWreck = wreck && !wreck.lost && signal.located && wreck.range(pilot) < 3
    if (!this.wreck && signal.located) {
      // Start on the second bearing so the model and shaders are ready before the intercept.
      this.fittingWreck ??= freighter(this.renderer)
      let step = this.fittingWreck.next()
      while (nearWreck && !step.done) step = this.fittingWreck.next()
      if (step.done) {
        this.wreck = step.value
        this.fittingWreck = undefined
        this.wreck.root.visible = false
        root.add(this.wreck.root)
      }
    }
    if (nearWreck && this.wreck) {
      const model = this.wreck.root
      model.visible = true
      inverse.copy(root.quaternion).invert()
      model.position.subVectors(wreck.position, rig.observer).applyQuaternion(inverse).divideScalar(rig.localKm)
      model.scale.setScalar(.001 / rig.localKm)
      model.quaternion.multiplyQuaternions(inverse, wreck.attitude)
      this.wreck.sun.copy(light).applyQuaternion(inverse.copy(wreck.attitude).invert())
      this.wreck.tintSun.copy(uniforms.tintSun!.value)
      this.wreck.update(signal.locked ? visitor : undefined, this.time, story, headset)
    } else if (this.wreck) this.wreck.root.visible = false

    const ice = pilot.ice, rings = ice ?? pilot.ringDestination
    if (!this.ice && rings) {
      this.ice = new RingIceView()
      root.add(this.ice.root)
      if (!ice) stage.prepareModel(this.ice.root)
    }
    if (rings?.relay && this.ice && !this.relay) {
      this.relay = new EchoRelay()
      this.relay.root.position.copy(rings.relay)
      this.ice.root.add(this.relay.root)
      if (!ice) stage.prepareModel(this.relay.root)
    } else if (this.relay && !rings?.tracking) {
      this.relay.dispose()
      this.relay = undefined
    }
    if (this.ice) this.ice.root.visible = !!ice
    if (ice && this.ice) {
      const model = this.ice.root
      inverse.copy(root.quaternion).invert()
      model.position.subVectors(ice.position, rig.observer).applyQuaternion(inverse).divideScalar(rig.localKm)
      model.scale.setScalar(.001 / rig.localKm)
      model.quaternion.multiplyQuaternions(inverse, ice.attitude)
      const inward = bearing.subVectors(ice.host.position, ice.position)
      const shade = !lamp || inward.dot(light) > 0 && inward.cross(light).length() < ice.host.body.radius ? 1 : 0
      inverse.copy(ice.attitude).invert()
      const sun = relative.copy(light).applyQuaternion(inverse), lampOn = !!visitor?.eva && visitor.suit.lamp
      this.ice.update(ice.rocks, ice.time, sun, shade,
        bearing.subVectors(rig.observer, ice.position).multiplyScalar(1000).applyQuaternion(inverse), lampOn, ice.impact, ice.strikeAge)
      if (this.relay) {
        this.relay.sun.copy(sun).multiplyScalar(1 - shade)
        this.relay.lamp = lampOn
        this.relay.update(ice.time, pilot.echoes.inspected, pilot.echoes.choice)
      }
    }

    const rock = pilot.visitor.body
    if (rock && !rock.lost && !this.interstellar.model) this.interstellar.install(root, stage, false, rock.range(pilot) < 4 ? 4 : 1)
    if (this.interstellar.model) {
      const { root: model, update } = this.interstellar.model
      model.visible = !!rock && !rock.lost && rock.range(pilot) < 4
      if (rock && model.visible) {
        inverse.copy(root.quaternion).invert()
        model.position.subVectors(rock.position, rig.observer).applyQuaternion(inverse).divideScalar(rig.localKm)
        model.scale.setScalar(.001 / rig.localKm)
        model.quaternion.multiplyQuaternions(inverse, rock.attitude)
        model.rotateZ(pilot.visitor.phase)
        update(relative.copy(light).applyQuaternion(inverse.copy(rock.attitude).invert()).applyAxisAngle(bearing.set(0, 0, 1), -pilot.visitor.phase), this.time,
          !!visitor?.eva && visitor.suit.lamp, !!visitor?.anchored)
      }
    }

    this.orbital.update(pilot.orbital, root, rig, light, uniforms.tintSun!.value)
    const events = pilot.events, active = events.active
    const event = active && !active.deferred ? active : undefined
    if (events.frequency !== 'Off') this.sightings.prepare(stage)
    this.sightings.update(root, event?.kind, events.direction, pilot.paused ? 0 : dt, vr, light)
    for (const model of this.traffic.values()) model.root.visible = false
    if (this.capsule) this.capsule.visible = false
    for (const port of pilot.traffic) {
      if (linked && port === pilot.moored) continue
      if (port.lost || port.range(pilot) > (port.role === 'Station' ? 160 : 50)) continue
      let craft = this.traffic.get(port.name)
      if (!craft) {
        craft = trafficModel(port.role)
        this.traffic.set(port.name, craft)
        root.add(craft.root)
      }
      const { root: model, pieces, ring } = craft
      model.visible = true
      inverse.copy(root.quaternion).invert()
      model.position.subVectors(port.position, rig.observer).applyQuaternion(inverse).divideScalar(rig.localKm)
      model.scale.setScalar(0.001 / rig.localKm)
      model.quaternion.multiplyQuaternions(inverse, port.attitude)
      if (ring) ring.rotation.z = ringAngle(pilot.world.ut, port === pilot.missions.light.port ? pilot.missions.light.stoppedSeconds : 0)
      for (const part of pieces) {
        const u = part.material.uniforms
        u.sun!.value.copy(light).applyQuaternion(inverse.copy(port.attitude).invert()).applyQuaternion(inverse.copy(part.quaternion).invert())
        u.tintSun!.value.copy(uniforms.tintSun!.value)
        u.time!.value = this.time
      }
      if (pilot.missions.distress?.name === port.name && port.range(pilot) < 3) {
        if (!this.capsule) {
          this.capsule = lifeboat()
          root.add(this.capsule)
        }
        const pod = this.capsule, u = pod.material.uniforms
        pod.visible = true
        // Ease out from the cradle and brake at the receiving hull. Both endpoints move during transfer.
        const t = MathUtils.smoothstep(pilot.missions.progress, 0, 1)
        pod.position.set(0, -0.003, 0.015).applyQuaternion(port.attitude).add(port.position)
        if (home) relative.set(-0.0045, -0.001, -0.001)
        else relative.set(-0.009, 0.001, -0.027)
        relative.applyQuaternion(pilot.attitude).add(pilot.position)
        pod.position.lerp(relative, t).sub(rig.observer)
        relative.set(home ? -0.0008 : -0.006, home ? 0.0058 : -0.004, 0).applyQuaternion(pilot.attitude)
        inverse.copy(root.quaternion).invert()
        pod.position.addScaledVector(relative, 4 * t * (1 - t)).applyQuaternion(inverse).divideScalar(rig.localKm)
        pod.scale.copy(model.scale)
        pod.quaternion.copy(port.attitude).slerp(pilot.attitude, t)
        u.sun!.value.copy(light).applyQuaternion(inverse.copy(pod.quaternion).invert())
        u.tintSun!.value.copy(uniforms.tintSun!.value)
        u.time!.value = this.time
        pod.quaternion.premultiply(inverse.copy(root.quaternion).invert())
      }
    }
    this.swarm.update(pilot, eye.length(), light, this.time)
    if (this.swarm.mesh.visible) this.swarm.mesh.position.subVectors(pilot.position, rig.observer).applyQuaternion(this.swarm.mesh.quaternion).divideScalar(rig.localKm)
    // Missiles in flight stay in sight when the trigger moves on to the lance.
    if (pilot.weapons.armed || this.combat && pilot.weapons.selected) {
      if (!this.combat) {
        this.combat = new CombatView(this.renderer)
        root.add(this.combat.root)
        // Explosions and debris have to be ready before the first kill.
        stage.prepareModel(this.combat.root)
      }
      this.combat.update(pilot, rig, device, this.inputs, light, uniforms.tintSun!.value, dt)
    } else if (this.combat) this.combat.root.visible = false
    this.helmet.update(pilot, headset, rig.camera, light, dt)
    light.applyQuaternion(inverse.copy(pilot.attitude).invert())
    if (visitor?.eva) {
      const u = this.ship.material.uniforms
      u.sun!.value.copy(light)
      u.tintSun!.value.copy(uniforms.tintSun!.value)
      u.metres!.value = pilot.hullMetres
      u.time!.value = this.time
      u.power!.value = power
      u.headlights!.value = pilot.headlights
      u.landingLights!.value = false
    }

    // The pilot's pose and all touch targets stay fixed. Only the dash and chassis vibrate.
    const air = Math.min(1, pilot.systems.space.pressure / 100000)
    this.rumble = this.vibration && !pilot.paused && !pilot.secured && !pilot.impact && !pilot.interior && !pilot.surveying && !pilot.planning
      ? Math.max(pilot.weapons.vibration, pilot.dive?.over === false ? 0.8 * pilot.dive.depth ** 2 : 0, Math.min(1, 0.75 * power + 0.55 * air + (this.gear > 0 && this.gear < 1 ? 0.19 : 0))) : 0
    const vibration = this.rumble * (Math.sin(this.time * 87) * 0.0014 + Math.sin(this.time * 43) * 0.00072)
    helm.position.y = vibration
    if (pilot.chase) panel.mesh.position.set(0, -0.72, -0.94)
    else panel.mesh.position.set(0, -0.529 + vibration, -0.989).add(this.cabin.position)
    panel.mesh.rotation.x = pilot.chase ? -0.6 : 0.37
    const compact = !vr && !pilot.interior && aspect < 1.52
    const map = panel.mesh.material.map!
    map.offset.x = compact ? 0.21 : 0
    map.repeat.x = 1 - map.offset.x * 2
    panel.mesh.scale.setScalar(pilot.chase ? 0.5 : 1)
    if (compact) panel.mesh.scale.x = 0.61 * width
    const { display } = this
    const ratio = vr ? 1 : Math.min(1, aspect / 1.6)
    const portrait = !vr && aspect < 0.78
    const size = portrait ? Math.min(1, aspect * 1.65) : ratio
    const transit = pilot.wormhole?.active
    display.mesh.visible = !transit && !pilot.interior && !pilot.surveying && (helm.visible ? pilot.instruments : !!pilot.chase && !!pilot.docking?.manual) && !(portrait && (pilot.chart || pilot.weapons.armed))
    display.mesh.scale.setScalar(size)
    display.mesh.rotation.y = portrait ? 0 : 0.38
    display.mesh.position.set(portrait ? 0 : -0.716 * ratio, -0.024, -0.984)
    const { chart, systems } = this
    systems.mesh.visible = !transit && !pilot.interior && !pilot.surveying && pilot.chart && helm.visible && !(portrait && pilot.weapons.armed)
    chart.lab = pilot.lab.open
    // Leave the in-reach chart and Lab interactive when a pilot calls them up in combat.
    const close = vr && pilot.chartClose && pilot.controls
    const chartInUse = systems.mesh.visible && (chart.lab || close)
    const radar = pilot.weapons.armed && pilot.chart && !chartInUse ? this.combat?.radar : undefined
    chart.tactical = !!radar && !!pilot.weapons.shields && !pilot.weapons.result
    chart.root.visible = systems.mesh.visible && !chart.lab && !radar
    systems.mesh.scale.setScalar(size)
    systems.mesh.rotation.y = -display.mesh.rotation.y
    systems.mesh.position.set(-display.mesh.position.x, -0.024, -0.984)
    chart.root.scale.setScalar(size)
    chart.root.position.set(portrait ? 0 : 0.532 * ratio, 0.098 * size - 0.018, -0.731)
    chart.root.rotation.set(0.69, portrait ? 0 : -0.62 * ratio, 0, 'YXZ')
    if (close) {
      systems.mesh.position.set(0.267, -0.09, -0.54)
      systems.mesh.rotation.y = -0.45
      systems.mesh.scale.setScalar(0.66)
      chart.root.position.set(0.25, -0.01, -0.445)
      chart.root.rotation.set(0.48, -0.44, 0, 'YXZ')
      chart.root.scale.setScalar(1.3)
    }
    if (this.combat) this.combat.radar.root.visible = !!radar
    radar?.update(pilot, chart.root, !systems.mesh.visible, vr ? 1 : aspect)
    this.elapsed += dt
    if (this.elapsed >= 0.12 || chart.tactical && this.lastHit !== pilot.weapons.hits) {
      this.lastHit = pilot.weapons.hits
      if (panel.mesh.visible) instruments(panel, pilot, power)
      if (chart.root.visible) chart.update(pilot)
      if (systems.mesh.visible) engineering(systems, pilot, power, level, chart.hover, radar?.elevation)
      if (display.mesh.visible) drawNavigation(display, pilot)
      this.elapsed = 0
    }

    if (!pilot.paused) this.travel += dt * cruise
    if (pilot.wormhole && !this.passage) {
      this.passage = new Passage()
      root.add(this.passage.mesh)
      // Start linking during the departure fade, a second before the mouth appears.
      if (stage.renderer.extensions.has('KHR_parallel_shader_compile')) void stage.renderer.compileAsync(this.passage.mesh, rig.camera)
    }
    this.passage?.update(pilot, stage, this.time)
    jump.visible = !transit && !pilot.surveying && (!!pilot.jumpTime || !!cruise)
    jump.material.uniforms.time!.value = pilot.jumpTime || this.travel
    jump.material.uniforms.cruise!.value = cruise
    jump.renderOrder = cruise ? -1 : 22
    nav.visible = !pilot.weapons.armed && !pilot.interior && !pilot.surveying && !pilot.jumpTime && !pilot.impact && !pilot.secured
    this.nose.visible = nav.visible && !pilot.external
    const tracked = pilot.docking?.target ?? pilot.contact
    const pin = tracked ? null : pilot.waypoint
    nav.material.uniforms.pin!.value = !!pin
    nav.material.uniforms.caution!.value = !!pin?.hazard
    nav.material.depthTest = !pin
    const widthLimit = .49 * (vr ? 1.25 : Math.min(1.48, aspect))
    inverse.copy(root.quaternion).invert()
    point(nav, pilot.targetBearing(bearing).applyQuaternion(inverse), widthLimit)
    this.beacon.visible = !!event
    if (event) point(this.beacon, bearing.copy(events.direction).applyQuaternion(inverse), widthLimit * .85)
    // A crossed ring marks the opposite direction when the ship flies backwards.
    const path = (pilot.arcade.active ? relative.copy(pilot.arcade.velocity) :
      pilot.world.motion(pilot.reference.body.id, relative).sub(pilot.velocity).negate()).applyQuaternion(inverse)
    course.visible = nav.visible && !pilot.drive.active && Math.abs(path.z) > 0.001
    course.material.uniforms.retro!.value = path.z > 0
    if (course.visible) course.position.copy(path).multiplyScalar(-3 / path.z)
    if (events.interference && !pin && !tracked && !pilot.autopilot) nav.visible = false
  }
}
