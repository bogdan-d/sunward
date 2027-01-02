import { MathUtils, Matrix4, Vector3 } from 'three'
import { BODIES, body, type Body, type BodyId } from './data/bodies.ts'
import { MOMENTS, type Moment } from './data/moments.ts'
import type { Encounter } from './data/encounters.ts'
import { Library } from './discovery.ts'
import { ease } from './ease.ts'
import { Clock, dateToUt, EARLIEST, LATEST, utToDate } from './sim/clock.ts'
import { AXES, Climb, POLES, RADIUS, TYPE_ONE, TYPE_TWO, type Choices } from './sim/climb.ts'
import { RING, RingPort } from './sim/orbital-ring.ts'
import { sampleAt } from './sim/history.ts'
import { impactRecord, type ImpactRecord } from './sim/impact-record.ts'
import { impactLaunch, type PlannedImpact, previousImpact } from './sim/impact-plan.ts'
import { sector } from './sim/alignment.ts'
import { EARTHRISE, SUNSETS, apolloObserver } from './sim/lunar-views.ts'
import { PHOBOS_TRANSIT } from './sim/phobos-transit.ts'
import { shoemakerObserver } from './sim/shoemaker.ts'
import { shadowAxis } from './sim/solar-eclipse.ts'
import { isHole, planetOrRock, SOLAR_GM, type Change } from './sim/experiment.ts'
import { alignment, epoch, planetaryBlackout, prepareScenario, SCENARIOS, scenarioSetup, skimOrbit, supernovaStar, type Scenario } from './sim/scenarios.ts'
import { Sandbox, type Collision } from './sim/sandbox.ts'
import { isKnown } from './sim/neighbours.ts'
import { canOrbit } from './sim/propulsion.ts'
import { firstSeed } from './sim/formation.ts'
import type { Recording } from './sim/history.ts'
import { AU, SECONDS_PER_DAY, World } from './sim/world.ts'
import { calm, type Rig, type Shot } from './view/camera.ts'
import { loadStars } from './view/catalogue.ts'
import type { HeadsetMode } from './view/headset.ts'
import { infrared } from './view/infrared.ts'
import type { Score } from './view/score.ts'
import type { Standing } from './view/encounters/index.ts'
import { Stage } from './view/stage.ts'
import { EventViews } from './view/event-views.ts'
import { shoemakerShot, TRAIN_EXTENT } from './view/shoemaker.ts'
import { studyShot } from './view/study.ts'
import { Bombardment } from './sim/bombardment.ts'

export type Viewpoint = 'arrival' | 'overhead' | 'line' | 'free' | 'orbit' | 'moon' | 'ground'
  | 'chart' | 'system' | 'uranus' | 'neptune' | 'camera' | 'planet' | 'charon' | 'haze' | 'train'
  | 'experiment' | 'detail' | 'partner'

/** Years fly by until the swarm is finished. After that there are only planets to watch. */
const climbGear = (climb: Climb, ut: number) => ut < climb.when(TYPE_TWO) ? 8 : 4
/** What the guide has to say and to offer changes with these. */
const chapter = (climb: Climb, ut: number) => (climb.progress(ut) === 1 ? 1 : 0) + (ut >= climb.when(TYPE_TWO) ? 2 : 0) + (climb.coverage(ut) > 0.9 ? 4 : 0) + (climb.mercury(ut) ? 8 : 0)
const theClimb = MOMENTS.find((m) => m.scene === 'climb')!
const crossing = { start: PHOBOS_TRANSIT.start - 6 / 86400, end: PHOBOS_TRANSIT.end + 4 / 86400 }

function localWindow(scene?: Moment['scene']) {
  if (scene === 'earthrise') return EARTHRISE
  if (scene === 'sunsets') return SUNSETS
  if (scene === 'phobos') return crossing
}

/** What a person can do here: go places, travel through time, look closer and throw things in. */
export class App {
  readonly world = new World()
  readonly clock = new Clock()
  readonly stage: Stage
  readonly library = new Library(this)
  /** the whole system in view rather than one world */
  wide = true
  /** the moment being shown, if any */
  moment: Moment | null = null
  viewpoint: Viewpoint = 'arrival'
  /** The dated observation that seeded an editable run, independent of the selected world. */
  origin?: { moment: Moment; view: ReturnType<App['savedView']>; returnTrip?: number }
  originalShadow = false
  get trial() { return this.origin && this.history && this.viewpoint !== 'arrival' && !this.ship && !this.encounter ? this.origin.moment : undefined }
  get guided() { return !!(this.encounter || this.moment || this.trial || this.gathering || this.scenario && this.viewpoint !== 'arrival') }
  get outsideRecording() {
    const clip = localWindow(this.moment?.scene)
    return !!clip && (this.world.ut < clip.start - 1e-9 || this.world.ut > clip.end + 1e-9)
  }
  get gathering() { return !!this.moment?.gathering || !!this.trial?.gathering || this.history?.recipe?.name === alignment.name && this.wide && !this.aiming }
  touring = false
  /** the body about to be thrown in */
  tool: 'add' | 'move' | 'push' = 'add'
  draft: Body | null = null
  aimAssist = true
  get canAssist() { return this.tool === 'add' && !!this.draft && planetOrRock(this.draft) }
  get throwDirection() { return Math.sign(this.clock.gear || 1) }
  get aiming() { return this.draft?.id ?? null }
  editing = false
  slow = false
  /** Where the civilisation in view stands, for its music */
  get standing(): Standing | undefined {
    if (this.encounter) return this.encounter.standing
    const { climb, ut } = this.world
    if (!climb) return
    const type = climb.kardashev(ut)
    return { type, level: (type - 0.73) / 1.27, dark: climb.coverage(ut) }
  }
  /** plays along with it. Comes with the first civilisation there is. */
  score?: Score
  private composing = false
  /** show the heat of things instead of their light, while the timeline runs */
  infrared = false
  get history() { return this.world.sandbox?.recording ?? null }
  private lastPlan?: { history: Recording; version: number; retry: ReturnType<typeof previousImpact> }
  get impactRetry() {
    const history = this.history
    if (!history) {
      this.lastPlan = undefined
      return
    }
    if (history !== this.lastPlan?.history || history.eventsVersion !== this.lastPlan.version)
      this.lastPlan = { history, version: history.eventsVersion, retry: previousImpact(history.frames) }
    return this.lastPlan.retry
  }
  get scenario() {
    const recipe = this.history?.recipe
    const preset = recipe && SCENARIOS.find((s) => s.name === recipe.name)
    return preset ? { preset, values: recipe.values } : null
  }
  get study() { return this.viewpoint !== 'arrival' && !this.moment ? this.scenario?.preset.study : undefined }
  private studySpan?: number
  private stopAt?: { ut: number; gear: number; view?: Viewpoint; thrown?: boolean }
  private interception?: { bodies: Set<BodyId>; until: number; direction: number; flyby?: BodyId }
  get findingEvent() { return !!this.stopAt }
  private readonly swarms = new WeakMap<number[], Bombardment>()
  swarm(values: number[], start: number) {
    let swarm = this.swarms.get(values)
    if (!swarm || swarm.startUt !== start) {
      swarm = new Bombardment(start, ...values.slice(1))
      this.swarms.set(values, swarm)
    }
    return swarm
  }

  canCompare(year: number) { return this.history?.start === epoch(year) }
  /** when gravity took over from the real courses, days since J2000 */
  unrealSince: number | null = null
  /** called for every collision */
  onCollision: (c: Collision) => void = () => {}
  /** called whenever the place, the moment, the mode or what exists changes */
  onChange: () => void = () => {}
  notice: (message: string) => void = () => {}
  /** darkens the picture for a cut; provided by the interface */
  curtain: (closed: boolean) => Promise<void> = async () => {}
  prepareFlight?: () => Promise<void>
  /** Start the tour that measures a headset. Provided with the headset's own menus. */
  testHeadset: () => void = () => {}
  /** Why the tour cannot start, as it takes over the solar system and must not cost anyone a flight or an experiment. */
  get busy() { return this.ship || this.history || this.aiming ? 'Finish your flight or experiment first. The tour starts from the solar system.' : '' }

  /** counts trips, so that one which had to wait can tell when it has been overtaken */
  private trip = 0
  get journey() { return this.trip }
  private boarding = 0
  /** trips waiting for the picture to go dark */
  private dimming = 0
  private morph: { from: number; to: number; t: number } | null = null
  private tourWait = 0
  /** What to restore on leaving the telescope or finishing a throw. */
  private before = { realism: 0, paused: false }
  private returnView?: { view: Viewpoint; camera: ReturnType<Rig['bookmark']>; wide: boolean; display: string; scale: number }
  private dock: { realism: number; ut: number; sandbox: Sandbox | null; climb: Climb | null; moment: Moment | null; viewpoint: Viewpoint; telescope: Rig['telescope']; headset: boolean; resumed?: boolean } | null = null
  /** changes whenever something comes into being or goes */
  private present = 0
  private readonly events = new EventViews()

  constructor(canvas: HTMLCanvasElement) {
    this.world.update(this.clock.ut, true)
    this.stage = new Stage(canvas, this.world)
  }

  get focus(): BodyId {
    return this.stage.rig.focus
  }

  get telescope() {
    return this.stage.rig.telescope
  }

  get roaming() {
    return this.stage.rig.roam !== null
  }

  get ship() { return this.stage.rig.ship }
  get encounter() { return this.stage.encounter }
  private get display() {
    return this.stage.headset.on ? 'headset' : this.stage.rig.camera.aspect < 1 ? 'portrait' : 'landscape'
  }
  private homeDisplay?: string

  watchImpact(index: number) {
    const record = this.history && impactRecord(this.history.frames, index)
    if (record) return this.explore(record)
    this.notice('This recording does not have both sides of the impact.')
  }

  /** A throw can take weeks at real time. Only jump on an explicit request,
   * and wait for the solver to confirm contact before playing the scene. */
  impactAction() {
    if (this.stopAt?.thrown) return { text: 'Stop search', press: () => this.pause() }
    if (this.interception && this.history?.live && !this.stopAt) {
      const { until } = this.interception
      return { text: this.interception.flyby ? 'Find flyby' : 'Find impact', press: () => {
        this.world.sandbox!.advance(this.world.ut)
        this.stopAt = { ut: until, gear: this.clock.gear, thrown: true }
        this.clock.paused = false
        this.onChange()
      } }
    }
    if (this.history && this.history.lastImpact >= 0)
      return { text: 'Watch impact', press: () => void this.watchImpact(this.history!.lastImpact) }
  }

  /** Visit an independent scene without advancing a pending experiment. */
  async explore(visit: Encounter | ImpactRecord) {
    if (this.ship || this.editing) return
    this.touring = false
    if (this.aiming) await this.aim(null)
    if (this.clock.travelling && this.moment) {
      this.clock.set(dateToUt(Date.parse(this.moment.when)))
      this.arriveAtMoment(this.moment)
    }
    const trip = ++this.trip
    this.boarding = trip
    try {
      const { EncounterView, prepare } = await import('./view/encounters/index.ts')
      if (trip !== this.trip) return
      const make = 'id' in visit
        ? await prepare(visit.id).then(build => () => ({ spec: visit, scene: build() }))
        : await import('./view/encounters/impact.ts').then(({ reconstruction }) => () => reconstruction(this.stage.textures, visit))
      if (trip !== this.trip) return
      const { spec, scene } = make()
      if (!this.encounter) this.homeDisplay = this.display
      this.stage.returnHome()
      this.stage.depart(new EncounterView(this.stage, spec, scene))
    } catch (error) {
      if (trip !== this.trip) return
      console.warn('Encounter unavailable', error)
      return this.notice('Could not load this encounter. Check your connection and try again, or reload the page.')
    } finally {
      if (this.boarding === trip) this.boarding = 0
    }
    this.onChange()
  }

  leaveEncounter() {
    if (!this.encounter) return
    ++this.trip
    this.stage.returnHome()
    if (this.homeDisplay !== this.display && !this.roaming) {
      if (this.guided) return this.frameEvent(this.viewpoint)
      if (this.wide) this.stage.rig.fly('sun', this.stage.wideShot(), 0.01)
    }
    if (this.stage.headset.on && this.telescope) return void this.visit(this.focus)
    this.onChange()
  }

  encounterView(view: number, seconds?: number) {
    if (!this.encounter) return
    this.encounter.frame(view)
    if (seconds != null) this.encounter.clock.seek(seconds)
    this.onChange()
  }

  /** Fly on a separate timeline, including a private copy of any experiment. */
  async pilot() {
    const { stage, world, clock } = this, { rig } = stage
    if (this.encounter) {
      this.encounter.fly(true)
      return this.onChange()
    }
    if (this.ship) {
      const switched = this.dock?.headset !== stage.headset.on
      this.disembark()
      if (switched && !this.roaming && this.guided) return this.frameEvent(this.viewpoint)
      if (stage.headset.on && this.telescope) return this.visit(this.focus)
      return this.onChange()
    }
    if (this.editing || this.aiming || !world.states.some(canOrbit)) return
    this.stopAt = undefined
    this.touring = false
    // Boarding during the date animation finishes the journey before taking a snapshot.
    if (clock.travelling && this.moment) {
      clock.set(dateToUt(Date.parse(this.moment.when)))
      this.arriveAtMoment(this.moment)
    }
    const { moment, viewpoint, telescope, study } = this
    const trip = ++this.trip
    if (!moment && !(await this.stepBack(trip))) return
    if (moment || this.history) this.boarding = trip
    const [{ Ship }] = await Promise.all([import('./sim/ship.ts'), stage.prepareShip(), this.prepareFlight?.()]).finally(() => {
      if (this.boarding === trip) this.boarding = 0
    })
    if (trip !== this.trip) return
    if (clock.travelling) clock.set(world.ut)
    this.dock = { realism: stage.scale.realism, ut: world.ut, sandbox: world.sandbox, climb: world.climb, moment, viewpoint, telescope: moment && telescope, headset: stage.headset.on }
    this.moment = null
    rig.telescope = null
    stage.lookInside(false)
    if (world.sandbox) {
      const initial = new World()
      initial.update(world.ut, true)
      const copy = new Sandbox(initial)
      copy.restore(world.sandbox.snapshot())
      world.sandbox = copy
    }
    world.update(world.ut, true)
    this.morph = null
    stage.scale.realism = 1
    stage.hovered = null
    const home = world.sandbox?.formation && world.get(firstSeed).exists ? firstSeed : 'earth'
    const from = rig.roam?.nearest ?? (moment?.scene === 'climb' && viewpoint === 'camera' ? 'earth' : undefined) ?? moment?.flyby ?? (viewpoint === 'camera' ? moment?.from : undefined) ?? (this.wide ? home : this.focus)
    rig.release(0, 0)
    rig.ship = new Ship(world, from)
    const moon = world.get(study === 'second' ? 'guest11' : 'moon')
    if (moment?.flyby && world.get(moment.focus).passing?.planet === moment.flyby) {
      const planet = world.get(moment.flyby), probe = world.get(moment.focus)
      const offset = probe.position.clone().sub(planet.position).setLength(0.15)
      rig.ship.arrive(planet, probe.position.clone().add(offset), world.motion(moment.focus))
    } else if (moment?.from && viewpoint === 'camera') {
      const source = world.get(moment.from), target = world.get(moment.focus)
      const offset = target.position.clone().sub(source.position).setLength(moment.from === 'earth' ? 7050 : 0.15)
      rig.ship.arrive(moment.from === 'earth' ? source : world.get('sun'), source.position.clone().add(offset), world.motion(moment.from), target.position)
      if (moment.from === 'earth') rig.ship.setAssist('hold')
    } else if (moment?.eclipse || (this.origin?.moment.eclipse || study === 'double' || study === 'second') && world.get('earth').exists && moon.exists) {
      const earth = world.get('earth')
      const offset = (shadowAxis(world, moon) ?? moon.position.clone().sub(earth.position)).setLength(earth.body.radius * 2.45)
      rig.ship.arrive(earth, earth.position.clone().add(offset), world.motion('earth'))
      rig.ship.setAssist('hold')
    } else if (moment?.scene === 'climb' && world.climb && (viewpoint === 'detail' || viewpoint === 'orbit') && world.climb.orbital(world.ut).arc) {
      this.boardRing(rig.ship)
    } else if (moment?.scene === 'climb' && ['arrival', 'free'].includes(viewpoint) && world.climb?.bands(world.ut)[0]!.half) {
      // Just on the sunny side of the first ring, drifting along with it.
      const [across, along] = AXES[0]!, { arc } = world.climb.bands(world.ut)[0]!, sun = world.get('sun'), home = world.get('earth').position.clone().sub(sun.position)
      const place = (share: number) => across.clone().multiplyScalar(Math.cos(share * 2 * Math.PI)).addScaledVector(along, Math.sin(share * 2 * Math.PI))
      // Keep well away from the gap that follows Earth.
      const out = [0.05, 0.3, 0.55, 0.8].map((share) => place(share * arc)).sort((a, b) => b.angleTo(home) - a.angleTo(home))[0]!
      const ahead = POLES[0]!.clone().cross(out)
      const at = out.multiplyScalar(RADIUS - 420).add(sun.position)
      rig.ship.arrive(sun, at, world.motion('sun').addScaledVector(ahead, Math.sqrt(sun.body.gm! / RADIUS)), at.clone().addScaledVector(ahead, 1000))
      // The mirrors stretch out below like a landscape, with the Sun overhead.
      rig.ship.attitude.setFromRotationMatrix(new Matrix4().lookAt(at, at.clone().addScaledVector(ahead, 1000).addScaledVector(out, 60 / RADIUS), out.clone().negate()))
    } else if (moment?.scene === 'impact') {
      const { at, face } = shoemakerObserver(world)
      rig.ship.arrive(world.get('jupiter'), at, world.motion('jupiter'), face)
      rig.ship.setAssist('hold')
    } else if (moment?.scene === 'earthrise' && world.ut >= EARTHRISE.start && world.ut <= EARTHRISE.end) {
      const { at, velocity } = apolloObserver(world)
      rig.ship.arrive(world.get('moon'), at, velocity, world.get('earth').position)
    }
    stage.vessel!.board(rig.ship)
    const { sensitivity, arcade, speed } = stage.vessel!.inputs.settings
    rig.ship.sensitivity = sensitivity
    rig.ship.arcade.enabled = arcade
    rig.ship.arcade.speed = speed
    rig.ship.instruments = stage.headset.on || rig.camera.aspect >= 0.78
    rig.ship.chart = stage.headset.on || rig.camera.aspect >= 1.15
    this.onChange()
  }

  /** Replace the private flight only. The timeline waiting at the dock stays untouched. */
  async loadFlight(raw: unknown) {
    const { stage, ship } = this
    if (!ship || !this.dock || !stage.vessel) return false
    const { landscape } = stage.vessel
    const { readFlight, resumeFlight } = await import('./sim/flight-save.ts')
    const file = readFlight(raw)
    const away = file.frame?.layout.bodies.find(({ system }) => system)?.system
    if (away && !isKnown(away)) {
      const stars = await loadStars(), at = stars.index(away)
      if (at !== undefined) stars.system(at)
    }
    const maps = new Map(await Promise.all([...file.grids].map(async id => {
      const current = ship.ground?.host.body.id === id ? ship.ground.heights : undefined
      return [id, current ?? await landscape.restoreMap(file.frame?.layout.bodies.find((b) => b.id === id) ?? body(id))] as const
    })))
    if (this.ship !== ship) return false
    const restored = resumeFlight(this.world, file, maps)
    this.dock.resumed = true
    landscape.clear()
    restored.instruments = ship.instruments
    restored.chart = ship.chart
    stage.rig.ship = restored
    stage.vessel.board(restored)
    stage.hovered = null
    stage.place()
    stage.rig.update(0)
    this.onChange()
    return true
  }

  /** Beside the ring around Earth, low over the night with the Sun about to rise. A station is ahead if there is one in such a place. */
  private boardRing(ship: NonNullable<Rig['ship']>) {
    const { world } = this, earth = world.get('earth'), sun = earth.position.clone().negate().applyQuaternion(earth.spin.clone().invert())
    const noon = Math.atan2(-sun.z, sun.x), lift = 2 * Math.PI / RING.lifts
    // One to four hours before sunrise down on the ground.
    const port = ship.traffic.find((craft) => craft instanceof RingPort && Math.abs(MathUtils.euclideanModulo(noon - craft.lift * lift, 2 * Math.PI) - 2.2) < 0.45)
    // Start a few kilometres short of it, or of the nearest lift.
    const turn = (port instanceof RingPort ? port.lift : Math.round((noon - 1.95) / lift)) * lift - 0.0016
    const out = new Vector3(Math.cos(turn), 0, -Math.sin(turn)), ahead = new Vector3(-Math.sin(turn), 0, -Math.cos(turn)), north = new Vector3(0, 1, 0)
    for (const v of [out, ahead, north]) v.applyQuaternion(earth.spin)
    const at = earth.position.clone().addScaledVector(out, earth.body.radius + RING.altitude + 13).addScaledVector(north, 15)
    // The ring turns once a day.
    const velocity = world.motion('earth').addScaledVector(ahead, 2 * Math.PI / 86164 * (earth.body.radius + RING.altitude))
    ship.arrive(earth, at, velocity, at.clone().add(ahead))
    ship.attitude.setFromRotationMatrix(new Matrix4().lookAt(at, at.clone().addScaledVector(ahead, 10).addScaledVector(out, -1.7).addScaledVector(north, -2.6), out))
    // Arriving has put new craft in place of the old ones.
    const near = port && ship.traffic.find(({ name }) => name === port.name)
    ship.track(near)
    ship.arcade.enabled = this.stage.vessel!.inputs.settings.arcade
    if (ship.arcadeMode) ship.arcade.hold()
    else if (near) ship.rendezvous(near)
    else ship.setAssist('hold')
  }

  private disembark() {
    if (!this.dock) return
    const { stage, world } = this, { rig } = stage
    world.sandbox?.dispose()
    world.sandbox = this.dock.sandbox
    // A world broken up in flight comes back, all but Mercury, which the timeline had plans for.
    const { climb, ut, resumed } = this.dock, cracked = world.climb?.choices.cracked
    const broken = !resumed && climb && cracked !== undefined && cracked !== climb.choices.cracked
    world.climb = broken ? climb.with({ cracked: Math.min(cracked, ut) }) : climb
    if (broken) {
      const end = world.climb!.when(TYPE_TWO)
      this.notice('Mercury lies in pieces.' + (end > ut ? ' The swarm will be finished in ' + utToDate(end).getUTCFullYear() + '.' : ''))
    }
    world.update(this.dock.ut, true)
    stage.scale.realism = this.dock.realism
    this.moment = this.dock.moment
    this.viewpoint = this.dock.viewpoint
    rig.telescope = this.dock.telescope
    if (rig.telescope) rig.camera.fov = rig.telescope.fov
    this.dock = null
    stage.vessel?.disembark()
    rig.ship = null
    stage.place()
    rig.update(0)
  }

  // --- setting out ---

  /** Put away what was going on and overtake any trip still on its way. Returns the number of the new one. */
  private setOut(keepGuide = false): number {
    this.stage.returnHome()
    this.disembark()
    this.stopAt = undefined
    if (!keepGuide) {
      this.returnView = undefined
      this.viewpoint = 'arrival'
    }
    if (this.aiming) this.clock.paused = this.before.paused
    this.draft = this.moment = null
    this.stage.lookInside(false)
    return ++this.trip
  }

  /** Darken the picture for a cut. False if another trip has started meanwhile. */
  private async dim(trip: number): Promise<boolean> {
    this.dimming++
    await this.curtain(true)
    this.dimming--
    if (trip === this.trip) return true
    if (!this.dimming) void this.curtain(false)
    return false
  }

  /** Step away from the telescope, if someone is looking through it. False if overtaken. */
  private async stepBack(trip: number): Promise<boolean> {
    if (!this.telescope) return true
    if (!(await this.dim(trip))) return false
    this.setRealism(this.before.realism)
    this.stage.rig.leaveTelescope()
    void this.curtain(false)
    return true
  }

  /** Tell the interface, once we have moved off anything that is no longer there. */
  private changed(successor?: BodyId) {
    const here = this.wide || this.world.get(this.focus).exists
    if (!here && this.guided && (this.scenario || this.trial)) return this.showStudy()
    if (here && this.telescope && !this.world.get(this.telescope.from).exists) void this.visit(this.focus)
    else if (here) this.onChange()
    else if (successor && this.world.get(successor).exists) void this.visit(successor)
    else if (this.focus === 'sun' && this.world.sandbox?.holeId) void this.visit(this.world.sandbox.holeId)
    else void this.overview()
  }

  // --- places ---

  /** Start at the current time, even if the maps took a while to load. A link can name a world to open on. */
  start(id: BodyId | null) {
    this.clock.ut = dateToUt(Date.now())
    this.world.update(this.clock.ut, true)
    this.wide = !id
    const { rig } = this.stage
    if (id) {
      this.stage.place()
      rig.place(id, rig.compose(id))
    } else rig.place('sun', this.stage.wideShot())
    rig.update(0) // the overview check needs a camera distance even on the first frame
    this.onChange()
  }

  /** Leave the guided tour and visit a world at the current speed of time. */
  visit(id: BodyId) {
    this.touring = false
    return this.go(id)
  }

  private async go(id: BodyId, shot?: Shot) {
    if (!this.world.get(id).exists) return
    const trip = this.setOut()
    if (!(await this.stepBack(trip)) || trip !== this.trip) return
    if (!this.world.get(id).exists) return this.changed()
    this.wide = false
    if (this.touring && !this.world.sandbox) this.clock.gear = this.world.glows(id) ? 5 : pace(id)
    this.stage.rig.fly(id, shot)
    this.onChange()
  }

  async overview(seconds?: number) {
    this.touring = false
    const trip = this.setOut()
    if (!(await this.stepBack(trip)) || trip !== this.trip) return
    this.wide = true
    this.stage.rig.fly('sun', this.stage.wideShot(), seconds)
    this.onChange()
  }

  /** Leave orbit where we are, or return to the world we were exploring. */
  async toggleRoam() {
    const { stage } = this, { rig } = stage
    if (this.encounter) {
      this.encounter.fly(false)
      return this.onChange()
    }
    if (this.guided && !this.clock.travelling) {
      if (!rig.roam) return this.frameEvent('free')
      const saved = this.returnView
      this.frameEvent(saved?.view ?? (this.gathering ? 'overhead' : this.moment ? 'arrival' : 'experiment'))
      if (saved && saved.display === this.display && saved.scale === stage.scale.realism && this.world.get(saved.camera.focus).exists
        && (!saved.camera.lens || this.world.get(saved.camera.lens.from).exists) && saved.view === this.viewpoint) {
        this.wide = saved.wide
        rig.recall(saved.camera, stage.drawn)
        this.onChange()
      }
      return
    }
    if (rig.roam) {
      const { from } = rig.roam
      return from && this.world.get(from).exists ? this.visit(from) : this.overview()
    }
    this.touring = false
    const telescope = this.telescope
    const trip = this.setOut()
    if (telescope) {
      if (!(await this.stepBack(trip))) return
      stage.place()
      rig.update(0)
    }
    rig.detach(this.wide ? null : this.focus, stage.drawn)
    this.wide = true
    this.onChange()
  }

  /** The next or previous world in the list. */
  neighbour(step: 1 | -1) {
    if (this.encounter) {
      const n = this.encounter.spec.views.length
      return this.encounterView((this.encounter.view + n + step) % n)
    }
    const count = BODIES.length, here = BODIES.findIndex((b) => b.id === this.focus)
    for (let i = 1; i <= count; i++) {
      const b = BODIES[(here + i * step + count) % count]!
      if (this.world.get(b.id).exists) return void this.visit(b.id)
    }
  }

  // --- seeing one world from another ---

  /** Stand on one body and look at another through a telescope, at true scale. */
  async lookFrom(from: BodyId, id: BodyId) {
    this.touring = false
    if (await this.dim(this.setOut())) this.peer(from, id)
  }

  private peer(from: BodyId, id: BodyId, fov?: number) {
    if (!this.telescope) this.before.realism = this.stage.scale.realism
    this.setRealism(1)
    this.stage.rig.lookFrom(from, id, fov)
    this.wide = false
    this.changed()
    void this.curtain(false)
  }

  // --- looking inside ---

  get opened() {
    return this.stage.cutaway.opened === this.focus
  }

  lookInside(on: boolean) {
    this.stage.lookInside(on)
    if (on) this.stage.rig.tilt(Math.max(this.stage.rig.pitch, 0.52)) // the cut is above the equator, so look down into it
    this.onChange()
  }

  /** Radar and infrared views, for worlds that hide under clouds. */
  get unveiled() {
    return !!this.stage.planets.get(this.focus)?.unveiled
  }

  unveil(on: boolean) {
    this.stage.planets.get(this.focus)!.unveiled = on
    this.onChange()
  }

  // --- moments ---

  /** Travel to a date and stand where the event is best seen. */
  async relive(m: Moment) {
    this.touring = false
    this.stage.returnHome()
    this.disembark()
    this.forget()
    const trip = this.setOut()
    if (m.scene === 'climb') this.world.climb = new Climb()
    const ut = dateToUt(new Date(m.when))
    this.clock.paused = false
    // pull back for a long journey, or when what we were looking at went with the experiment
    const lost = !this.world.get(this.focus).exists, far = lost || Math.abs(ut - this.clock.ut) > 20
    if (lost) this.pullBack()
    if (m.from) {
      if (!(await this.dim(trip))) return
      this.clock.set(ut)
      this.clock.gear = m.gear
      this.world.update(ut, true)
      this.moment = m
      this.frameEvent('camera')
      void this.curtain(false)
      return
    }
    if (!(await this.stepBack(trip)) || trip !== this.trip) return
    this.moment = m
    // run the clock, then go and look
    if ((far || this.roaming) && !lost) this.pullBack()
    const journey = this.clock.travel(ut, calm.matches ? 0 : far ? 2.6 : 1.2)
    this.changed()
    await journey
    if (trip !== this.trip) return
    this.arriveAtMoment(m)
  }

  private arriveAtMoment(m: Moment) {
    this.wide = false
    this.clock.gear = m.gear
    this.world.update(this.clock.ut, true)
    this.stage.place()
    if (m.scene === 'climb') return this.frameEvent('detail')
    if (m.gathering) return this.frameEvent('overhead')
    if (m.eclipse || m.scene === 'sunsets') return this.frameEvent('orbit')
    if (m.scene === 'parade') return this.frameEvent('chart')
    if (m.scene === 'earthrise' || m.scene === 'phobos') return this.frameEvent('ground')
    if (m.flyby || m.scene) return this.frameEvent('arrival')
    const { rig } = this.stage
    rig.fly(m.focus, m.sunward ? rig.sunward(m.focus, m.radii) : rig.compose(m.focus, m))
    this.onChange()
  }

  /** All observers share the same clock, including while paused or reversing. */
  frameEvent(view: Viewpoint, seconds = 0.01): void {
    const { stage, world } = this, { rig } = stage
    const moment = this.moment ?? this.origin?.moment
    if (this.ship || this.aiming || this.clock.travelling) return
    if (view === 'arrival' && this.gathering) view = 'overhead'
    if (view === 'ground' && this.outsideRecording) view = 'orbit'
    ++this.trip
    if (view === 'free' && !rig.roam) {
      this.returnView = { view: this.viewpoint, camera: rig.bookmark(), wide: this.wide, display: this.display, scale: stage.scale.realism }
    } else if (view !== 'free') this.returnView = undefined
    if (this.telescope) {
      rig.leaveTelescope()
      this.setRealism(this.before.realism)
    }
    stage.place()
    this.viewpoint = view
    if (view === 'free') {
      if (rig.panoramaFov || this.returnView?.camera.lens) {
        rig.panoramaFov = 0
        rig.place(this.focus, rig.compose(this.focus))
        rig.update(0)
      }
      if (!rig.roam) rig.detach(this.wide ? null : this.focus, stage.drawn)
      this.wide = true
    } else if (view === 'camera' && moment?.scene === 'climb' && !stage.headset.on) {
      this.wide = false
      this.before.realism = stage.scale.realism
      this.setRealism(1)
      rig.lookFrom('earth', 'sun', 46)
    } else if (view === 'camera' && moment?.from) {
      this.wide = false
      if (stage.headset.on) rig.fly(moment.focus, { yaw: 0, pitch: 0 }, 0.01, true)
      else {
        this.before.realism = stage.scale.realism
        this.setRealism(1)
        rig.lookFrom(moment.from, moment.focus, moment.fov)
      }
    } else if (this.study) {
      const shot = studyShot(stage, world, this.study, view)
      this.wide = shot.focus === 'sun'
      this.studySpan = shot.km
      rig.fly(shot.focus, shot.shot, 0.01, true)
      rig.twin = shot.pair
    } else if (view === 'system') {
      this.wide = true
      rig.fly('sun', stage.wideShot(), 0.01)
    } else if (view === 'overhead' || view === 'line') {
      this.wide = true
      const arc = sector(world)
      if (!arc) return this.frameEvent('system')
      const reach = stage.get('neptune').at.distanceTo(stage.get('sun').at)
      const n = stage.get('neptune').at
      const aspect = stage.headset.on ? 1 : rig.camera.aspect
      const shot = view === 'line'
        ? { yaw: Math.atan2(n.x, n.z), pitch: Math.asin(n.y / n.length()) + 0.048, reach: reach * 1.24 }
        : { yaw: arc.start + arc.width / 2 - (aspect < 1 ? Math.PI / 2 : Math.PI), pitch: 1.54,
          reach: reach * (stage.headset.on ? 1.75 : aspect < 1 ? Math.max(5.1, 2.45 / aspect) : 3.32 / Math.min(1.38, aspect)) }
      rig.fly('sun', shot, 0.01, true)
    } else if (view === 'ground' || view === 'chart') {
      this.wide = false
      const west = view === 'ground' && moment?.scene === 'parade'
      const pitch = stage.headset.on ? 0.1 : view === 'chart' ? 0.03 : west ? -0.18 : -0.15
      const yaw = west ? 0.09 : 0
      rig.fly(moment?.focus ?? 'earth', { yaw, pitch }, 0.01, true)
    } else if (view === 'moon' || view === 'uranus' || view === 'neptune' || view === 'camera' || view === 'charon' || view === 'haze') {
      const from = view === 'moon' ? 'moon' : view === 'camera' || view === 'charon' || view === 'haze' ? moment?.focus : 'earth'
      const target = view === 'camera' || view === 'haze' ? moment?.flyby : view === 'moon' ? 'earth' : view
      if (!from || !target || !world.get(from).exists) return this.frameEvent('arrival')
      this.wide = false
      if (stage.headset.on) {
        const d = world.get(from).position.clone().sub(world.get(target).position).normalize()
        const shot = rig.compose(target, view === 'haze' ? { radii: 1.65 } : {})
        rig.fly(target, { ...shot, yaw: Math.atan2(d.x, d.z), pitch: Math.asin(d.y) }, 0.01, true)
      } else {
        this.before.realism = stage.scale.realism
        this.setRealism(1)
        rig.lookFrom(from, target, view === 'moon' ? 4 : undefined)
        if (view === 'haze' && rig.telescope) {
          rig.telescope.limb = true
          rig.camera.fov = rig.telescope.fov *= 0.17
        }
      }
    } else if (moment?.scene === 'impact' && (view === 'arrival' || view === 'train')) {
      this.wide = false
      rig.fly('jupiter', shoemakerShot(stage, view === 'train'), 0.01, true)
    } else if (moment?.scene === 'climb' && view === 'arrival') {
      this.wide = true
      const { on } = stage.headset, reach = stage.scale.distance(body('sun'), RADIUS)
      rig.fly('sun', { yaw: 0.6, pitch: 0.34, reach: reach * (on ? 2.6 : 3.5 / Math.min(1, rig.camera.aspect)) }, seconds)
    } else if (moment?.scene === 'climb' && (view === 'detail' || view === 'partner')) {
      this.wide = false
      const id = view === 'detail' ? 'earth' : 'moon'
      rig.fly(id, { ...rig.sunward(id, view === 'detail' ? 4.3 : 3.8, 2.2), pitch: 0.24 }, seconds, true)
    } else if (view === 'orbit' || view === 'planet') {
      this.wide = false
      const focus = moment?.scene === 'climb' ? 'earth' : moment?.flyby ?? moment?.focus ?? 'earth'
      const shot = view === 'planet' ? rig.compose(focus, { beside: focus === 'pluto' ? 'charon' : undefined }) : rig.sunward(focus, 4.2)
      const axis = moment?.eclipse && world.get('moon').exists && shadowAxis(world)
      if (axis) {
        shot.yaw = Math.atan2(axis.x, axis.z)
        shot.pitch = Math.asin(axis.y)
      }
      rig.fly(focus, shot, 0.01, true)
    } else if (view === 'partner' && moment?.beside && world.get(moment.beside).exists) {
      this.wide = false
      rig.fly(moment.beside, rig.compose(moment.beside, { beside: moment.focus }), 0.01)
    } else if (moment && world.get(moment.focus).exists) {
      this.wide = false
      rig.fly(moment.focus, moment.sunward ? rig.sunward(moment.focus, moment.radii) : rig.compose(moment.focus, moment), 0.01)
    } else if (view === 'experiment' && this.scenario) {
      const { preset, values } = this.scenario
      this.frameSetup(scenarioSetup(preset, values, this.history!.start).view)
    }
    this.onChange()
  }

  jumpEvent(ut: number, pause = true, view = this.viewpoint) {
    if (!this.moment || this.ship || this.world.sandbox) return
    ++this.trip
    this.clock.set(ut)
    this.clock.paused = pause
    if (this.moment.scene === 'climb' && this.world.climb) this.clock.gear = climbGear(this.world.climb, ut)
    else if (!pause) this.clock.gear = this.moment.gear
    this.world.update(this.clock.ut, true)
    this.frameEvent(view)
  }

  compareGathering(moment: Moment) {
    if (!this.moment?.gathering || !moment.gathering || !moment.peak) return
    this.moment = moment
    this.jumpEvent(dateToUt(Date.parse(moment.peak)), true, 'overhead')
  }

  makeExact() {
    if (!this.moment?.gathering || this.clock.travelling) return
    const start = this.world.ut
    return this.startScenario(alignment, [utToDate(start).getUTCFullYear()], start)
  }

  /** Begin at the actual observing instant. The unchanged sky remains available alongside the run. */
  whatIf() {
    const { moment, world, clock, stage } = this
    if (!moment || this.encounter || this.ship || clock.travelling || world.sandbox) return
    const view = this.savedView()
    this.setOut()
    if (this.telescope) {
      stage.rig.leaveTelescope()
      this.setRealism(this.before.realism)
    }
    clock.set(world.ut)
    clock.paused = true
    world.update(clock.ut, true)
    this.origin = { moment, view }
    this.originalShadow = false
    this.unrealSince = clock.ut
    world.sandbox = new Sandbox(world)
    world.sandbox.record().comparison = 'sky'
    world.update(clock.ut, true)
    this.showStudy()
  }

  returnToMoment() {
    if (!this.origin || !this.history) return
    if ((this.history.last || this.history.branches.size) && this.origin.returnTrip !== this.trip) {
      this.origin.returnTrip = this.trip
      return this.onChange()
    }
    const { moment, view } = this.origin
    this.recall({ ...this.bookmark(), ...view, ut: this.history.start }, moment)
  }

  /** Rewinding alone would replay the discarded changes as soon as the pilot pressed Play. */
  resetTrial() {
    if (!this.trial || !this.history) return
    this.seek(0)
    if (this.history.last) this.branch()
    this.originalShadow = false
    this.showStudy()
  }

  /** Reopen an observation instantly, paused at a precise time, without adopting its replay speed. */
  atMoment(moment: Moment, ut: number, view: Viewpoint) {
    this.touring = false
    this.setOut()
    this.forget()
    this.clock.set(ut)
    this.clock.paused = true
    if (moment.scene === 'climb') this.world.climb = new Climb()
    this.world.update(this.clock.ut, true)
    this.moment = moment
    this.frameEvent(view)
  }

  /** The underlying scale matters when the bookmark opens in a telescope. */
  private savedView() {
    return {
      display: this.display, camera: this.stage.rig.bookmark(), viewpoint: this.viewpoint, wide: this.wide,
      scale: this.telescope ? this.before.realism : this.stage.scale.realism, free: this.returnView,
    }
  }

  bookmark() {
    const { encounter } = this
    return {
      ...this.savedView(), origin: this.origin?.view, originalShadow: this.originalShadow,
      climb: this.world.climb?.choices,
      comparison: this.history?.comparison, slow: this.slow, gear: this.clock.gear, ut: this.world.ut,
      encounter: encounter && { view: encounter.view, seconds: encounter.clock.seconds, rate: encounter.clock.rate, helm: encounter.local.helm, choice: encounter.choice, infrared: encounter.infrared },
    }
  }

  recall(saved: ReturnType<App['bookmark']>, moment?: Moment, history?: Recording) {
    const { camera, viewpoint, encounter } = saved, { stage, world, clock } = this
    if (encounter && this.encounter) {
      this.encounter.choose(encounter.choice)
      this.encounter.infrared = !!encounter.infrared && !!this.encounter.spec.infrared
      // Before core selection, the first nursery view was Clouds.
      const clouds = this.encounter.spec.id === 'nursery' && encounter.view === 0 && encounter.choice === undefined
      this.encounter.recall(clouds ? 3 : encounter.view, encounter.seconds, encounter.rate, camera, encounter.helm)
      return this.onChange()
    }
    this.touring = false
    this.setOut()
    if (this.telescope) stage.rig.leaveTelescope()
    this.morph = null
    this.forget()
    stage.scale.realism = saved.scale
    clock.gear = saved.gear
    clock.paused = true
    if (history) {
      this.install(history)
      const frame = sampleAt(history.frames, saved.ut, history.cursor) ?? history.frames[history.cursor]!
      world.sandbox!.restore(frame)
      clock.set(frame.ut)
      this.slow = saved.slow
      if (saved.comparison === 'sky' || typeof saved.comparison === 'number' && history.branches.has(saved.comparison))
        history.comparison = saved.comparison
      if (moment && saved.origin) this.origin = { moment, view: saved.origin }
      this.originalShadow = saved.originalShadow
    } else {
      this.moment = moment ?? null
      if (moment?.scene === 'climb') world.climb = new Climb(saved.climb)
      clock.set(saved.ut)
    }
    world.update(clock.ut, true)
    stage.place()
    this.wide = saved.wide
    this.viewpoint = viewpoint
    this.returnView = saved.free
    if (viewpoint !== 'free' && this.guided) this.frameEvent(viewpoint)
    if (saved.display === this.display || camera.flight || !this.guided) {
      this.wide = saved.wide
      stage.rig.recall(camera, stage.drawn)
    }
    this.changed()
  }

  private pullBack() {
    this.wide = true
    this.stage.rig.fly('sun', this.stage.wideShot('planets'), 1.8)
  }

  /** Come back to the guide after visiting a world. */
  showClimb() {
    if (!this.world.climb || this.ship || this.aiming) return
    this.touring = false
    this.setOut()
    this.clock.arrive()
    this.world.update(this.clock.ut, true)
    this.clock.gear = climbGear(this.world.climb, this.clock.ut)
    this.moment = theClimb
    this.frameEvent(this.world.climb.progress(this.clock.ut) < 1 ? 'detail' : 'arrival')
  }

  /** Tell the same story with other choices, from the same point in it. */
  steerClimb(choices: Partial<Choices>) {
    const { world, clock } = this, before = world.climb
    if (!before || clock.travelling) return
    const next = world.climb = before.with(choices), ut = next.when(before.stage(clock.ut)), moved = Math.abs(ut - clock.ut) > 1e-6
    if (moved) clock.set(ut)
    world.update(clock.ut, moved || 'cracked' in choices)
    this.onChange()
  }

  /** Stop talking about the moment and describe the world instead. */
  dismiss() {
    ++this.trip
    this.stopAt = undefined
    this.world.climb = null
    if (this.viewpoint === 'ground' || this.viewpoint === 'chart') this.frameEvent('orbit')
    this.moment = null
    this.viewpoint = 'arrival'
    this.onChange()
  }

  // --- throwing things in ---

  /** Set a starting point or direction on the picture. Hold the clock only while aiming. */
  async aim(object: Body | null, tool: App['tool'] = 'add') {
    this.touring = false
    if (!(await this.stepBack(this.setOut())) || !object) return this.changed()
    this.holdSample()
    this.draft = object
    this.tool = tool
    this.clock.set(this.clock.ut)
    this.before.paused = this.clock.paused
    this.clock.paused = true
    if (!calm.headset && matchMedia('(any-pointer: fine)').matches) {
      this.wide = true
      this.stage.rig.frameThrow()
    } else if (this.roaming || !this.wide || this.stage.rig.pitch < (calm.headset ? 0.3 : 0.6)) {
      this.wide = true
      this.stage.rig.fly('sun', { ...this.stage.wideShot('planets'), pitch: 0.72 }, 1.6)
    }
    this.onChange()
  }

  /** Throw it for someone who would rather not aim: from beyond Mars, so that it dives in among the planets. */
  toss() {
    const angle = Math.random() * 2 * Math.PI
    if (this.aiming) this.launch(this.aiming, new Vector3(Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(2.2 * AU), new Vector3(Math.cos(angle), 0, -Math.sin(angle)).multiplyScalar(12))
  }

  /** A glancing throw close enough to tear the Sun apart, with enough angular momentum for a disk. */
  disruptSun() {
    if (!this.draft || !isHole(this.draft) || !this.world.get('sun').exists) return
    const { id } = this.draft
    this.launch(id, new Vector3(4.5e6, 0, 0), new Vector3(0, 0, -74))
    void this.visit(id)
  }

  get canSkimEarth() {
    const earth = this.world.get('earth')
    return this.tool === 'add' && this.draft?.template === 'moon' && earth.exists && !!earth.body.gm
      && !earth.body.remnant
  }

  /** Launch a second moon on a close, tilted orbit. The usual tidal calculation decides its fate. */
  skimEarth() {
    if (!this.canSkimEarth || !this.draft) return
    const { at, velocity, pole } = skimOrbit(this.world, this.draft)
    this.launch(this.draft.id, at, velocity)
    void this.go('earth', this.stage.rig.compose('earth', { radii: 6.1, pole }))
  }

  get canExplodeStar() {
    return this.tool === 'add' && this.draft?.template === 'sun' && this.draft.radius > 1000
  }

  /** Keep the initial star as its own replay step so the encounter can be branched before collapse. */
  nearbySupernova() {
    if (!this.canExplodeStar || !this.draft) return
    const { id } = this.draft
    const mass = (this.draft.gm ?? 0) / SOLAR_GM
    const { object, at, velocity } = supernovaStar(this.draft, mass >= 8 && mass <= 120 ? mass : 12, 60)
    this.draft = object
    this.launch(id, at, velocity)
    this.apply({ kind: 'supernova', id })
    void this.visit(id)
  }

  /** Something to try a throw on before letting go. */
  rehearsal(): Sandbox {
    return this.world.sandbox ?? new Sandbox(this.world)
  }

  /** Cut straight to the experiment so a fast clock cannot skip an encounter during the flight. */
  async startScenario(preset: Scenario, values: number[], instant?: number) {
    const trip = this.setOut()
    if (!(await this.stepBack(trip)) || trip !== this.trip) return
    const { sim, start, view } = prepareScenario(preset, values, instant)
    const { stage, world, clock, slow } = this
    const previous = this.history
    this.touring = false
    this.forget()
    this.slow = slow
    if (previous?.start === start) {
      previous.addRun(sim.recording!)
      previous.comparison = null
      sim.recording = previous
    }
    clock.set(start)
    this.unrealSince = start
    world.sandbox = sim
    world.update(start, true)
    stage.place()
    if (preset === alignment) return this.frameEvent('overhead')
    if (preset === planetaryBlackout) return this.frameEvent('orbit')
    if (preset.study) {
      if (preset.study === 'intruder' || preset.study === 'wander') this.history!.comparison = 'sky'
      return this.showStudy()
    }
    this.viewpoint = 'experiment'
    this.frameSetup(view)
    this.changed()
  }

  private frameSetup(view: ReturnType<typeof scenarioSetup>['view']) {
    const { stage, world } = this
    const exists = world.get(view.focus).exists
    this.wide = !exists || (!!view.span && view.focus === 'sun')
    if (!exists) return stage.rig.fly('sun', stage.wideShot(), 0.01)
    const shot = view.span ? {
      yaw: 0.22, pitch: 0.6,
      reach: stage.scale.distance(body('sun'), view.span) * (world.sandbox?.formation ? 2.8 : 3.6) / Math.min(1, stage.rig.camera.aspect),
    } : stage.rig.compose(view.focus, view)
    if (view.yaw != null) shot.yaw = view.yaw
    stage.rig.fly(view.focus, shot, 0.01)
  }

  showStudy() {
    const preset = this.scenario?.preset, study = preset?.study
    if (this.origin) {
      const { moment } = this.origin
      return this.frameEvent(moment.eclipse && this.world.get('earth').exists ? 'ground' : moment.gathering ? 'overhead'
        : this.world.get(moment.focus).exists ? 'experiment' : 'system')
    }
    if (preset === alignment) return this.frameEvent('overhead')
    if (preset === planetaryBlackout && this.world.get('earth').exists) return this.frameEvent('orbit')
    if (preset) this.frameEvent(study === 'double' ? 'ground' : study === 'saturn' ? 'partner' : study === 'second' ? 'detail' : 'experiment')
  }

  /** Let go. From now on every body moves by gravity alone. */
  launch(id: BodyId, position: Vector3, velocity: Vector3, seconds?: number) {
    const { clock } = this
    if (!this.draft || id !== this.draft.id) return
    const object = this.draft
    this.draft = null
    clock.paused = this.before.paused
    if (this.tool === 'move') this.apply({ kind: 'move', id, at: position })
    else if (this.tool === 'push') this.apply({ kind: 'push', id, delta: velocity })
    else {
      this.apply({ kind: 'add', object, at: position, velocity })
      if (seconds) this.trackPass(id, seconds)
    }
  }

  private trackPass(id: BodyId, seconds: number, flyby?: BodyId) {
    const direction = this.throwDirection
    if (this.history?.direction && this.history.direction !== direction) return
    const span = flyby ? seconds : seconds * 1.05 + 60
    const until = MathUtils.clamp(this.world.ut + direction * span / SECONDS_PER_DAY, EARLIEST, LATEST)
    this.interception = { bodies: new Set([id]), until, direction, flyby }
    this.onChange()
  }

  /** Launch a local approach. A repeat forks immediately before the previous
   * insertion, even when both bodies have since been destroyed. */
  launchImpact(object: Body, shot: PlannedImpact, retry?: ReturnType<typeof previousImpact>) {
    const { world, clock, history, stage } = this
    const { target, speed, offset } = shot
    // The wrist menu can stay open while the recording thins quiet samples.
    const cursor = retry ? history?.frames.indexOf(retry.before) ?? -1 : -1
    if (retry && cursor < 0) {
      this.notice('That launch is no longer in this recording.')
      return false
    }
    const ut = retry?.before.ut ?? history?.frames[history.cursor]?.ut ?? world.ut
    if (history && ut !== history.start && (ut - history.start) * this.throwDirection < 0) {
      this.notice('Match the time direction of this run or restart at its first sample.')
      return false
    }
    if (!retry) {
      this.holdSample()
      if (!world.sandbox) world.update(ut, true)
    }
    const launch = impactLaunch(world, shot, this.throwDirection, retry?.before)
    if (!launch) {
      this.notice('No clear launch point. Try a smaller projectile or another target.')
      return false
    }
    if (retry && history) {
      const previous = history.run
      history.addRun({ frames: history.frames.slice(0, cursor + 1), cursor, recipe: history.recipe })
      history.comparison = previous
      world.sandbox!.restore(retry.before)
      clock.set(ut)
      world.update(ut, true)
    }
    if (this.telescope) {
      this.setRealism(this.before.realism)
      stage.rig.leaveTelescope()
    }
    this.viewpoint = 'arrival'
    this.wide = true
    this.apply({ kind: 'add', object, ...launch, plan: { target, speed, offset } })
    const a = stage.get(target), b = stage.get(object.id)
    // See both limbs, even when the approach is directly along the Sun line.
    // Frame the pair vertically on a phone so the controls don't cover it.
    const pair = b.at.clone().sub(a.at)
    const radius = Math.max(a.size, b.size), span = pair.length() * .5 + radius
    const portrait = this.display === 'portrait'
    const aspect = stage.headset.on ? 1 : stage.rig.camera.aspect
    const yaw = Math.atan2(pair.x, pair.z) + (portrait ? 2.45 : 1.36)
    const reach = Math.max(3.6 * radius / Math.min(1, aspect), span * (portrait ? 5.95 : 4.45 / Math.min(1.38, aspect)))
    this.wide = false
    stage.rig.place(target, { yaw, pitch: portrait ? 1.46 : .83, reach })
    stage.rig.twin = object.id
    stage.rig.update(0)
    this.trackPass(object.id, shot.seconds, shot.gap ? target : undefined)
    return true
  }

  // Fit both worlds at their new separation only if the pilot is still in Flyby when the solver arrives.
  private milestoneView(requested?: Viewpoint) {
    return requested ?? (this.viewpoint === 'experiment' && this.study === 'nomad' ? this.viewpoint : undefined)
  }

  /** Follow an existing recording or advance the solver in bounded jobs. Keep the chosen time gear. */
  findEvent(ut: number, view?: Viewpoint) {
    const { history, clock, world } = this
    if (!this.study || !history || !world.sandbox || ut < history.start || ut > LATEST) return
    if (history.direction < 0 && ut > history.start) {
      this.seek(history.setup)
      this.branch()
    }
    this.stopAt = undefined
    const frame = sampleAt(history.frames, ut)
    if (frame) {
      history.playback(ut)
      world.sandbox.restore(frame)
      world.update(ut, true)
      this.stage.place()
      clock.set(ut)
      clock.paused = true
      const shot = this.milestoneView(view)
      if (shot) return this.frameEvent(shot)
    } else {
      world.sandbox.advance(world.ut) // cancel any outstanding step past the target
      this.stopAt = { ut, gear: clock.gear, view }
      clock.paused = false
    }
    this.changed()
  }

  /** All controls, including headset shortcuts, use the same physical operations. */
  apply(change: Change) {
    this.interception = undefined
    this.touring = false
    this.setOut(this.guided && !!this.history)
    this.holdSample()
    const { world, clock } = this
    clock.set(world.ut)
    if (world.climb) {
      world.climb = null
      world.update(world.ut, true) // with a whole Mercury
      this.notice('The Climb has ended. Experiments take place in the solar system as it is.')
    }
    this.unrealSince ??= world.ut
    if (!world.sandbox) {
      world.sandbox = new Sandbox(world)
      world.sandbox.record()
    }
    world.sandbox.change(change)
    world.update(world.ut)
    this.stage.place()
    this.originalShadow = false
    this.changed(change.kind === 'supernova' && change.id === 'sun' ? world.sandbox.centreId : undefined)
  }

  /** Interpolated playback is for viewing. Make edits and measurements on a real solver sample. */
  holdSample() {
    const r = this.history
    if (!r || r.live || r.frames[r.cursor]!.ut === this.world.ut) return
    const frame = r.frames[r.cursor]!
    this.world.sandbox!.restore(frame)
    this.clock.set(frame.ut)
    this.world.update(frame.ut, true)
    this.stage.place()
  }

  /** Inspect an exact sample without changing any run. */
  seek(index: number, focus?: BodyId) {
    const history = this.history, sim = this.world.sandbox
    if (!sim || !history || this.aiming) return
    this.interception = undefined
    this.touring = false
    this.setOut(!focus && this.guided)
    const frame = history.select(index)
    this.clock.set(frame.ut)
    this.clock.paused = true
    sim.restore(frame)
    this.world.update(frame.ut, true)
    this.stage.place()
    this.changed()
    if (focus && this.world.get(focus).exists) void this.visit(focus)
  }

  private install(history: Recording) {
    this.world.update(history.start, true)
    this.world.sandbox = new Sandbox(this.world)
    this.world.sandbox.recording = history
    this.unrealSince = history.start
  }

  load(history: Recording, gear: number, focus?: BodyId) {
    this.forget()
    this.install(history)
    this.clock.gear = gear
    this.seek(history.cursor, focus)
    if (!focus && this.scenario?.preset.study) return this.showStudy()
    if (!focus && !this.wide) void this.overview()
  }

  branch() {
    const sim = this.world.sandbox
    if (!sim?.recording || this.aiming) return
    this.holdSample()
    sim.recording.branch(sim.snapshot())
    this.seek(sim.recording.cursor)
  }

  switchRun(id: number) {
    const history = this.history
    if (!history?.branches.has(id) || this.aiming) return
    const preset = this.scenario?.preset, guided = this.guided
    history.switchTo(id)
    this.seek(history.cursor)
    const next = this.scenario?.preset
    if (next && next !== preset && (guided || next.study)) this.showStudy()
  }

  /** Back to the real courses. */
  restore() {
    ++this.trip
    this.forget()
    this.changed()
  }

  private forget() {
    this.interception = undefined
    this.stopAt = undefined
    if (this.origin || this.scenario) this.viewpoint = 'arrival'
    this.origin = undefined
    this.originalShadow = false
    this.stage.rig.twin = undefined
    this.slow = this.infrared = false
    this.world.climb = null
    this.world.sandbox?.dispose()
    this.world.sandbox = null
    this.unrealSince = null
    this.world.update(this.clock.ut)
  }

  // --- time ---

  /** Stop time or let it run on. While aiming it stands still. */
  pause() {
    if (this.encounter) {
      const { clock } = this.encounter
      if (clock.paused) clock.play()
      else clock.paused = true
      return
    }
    if (this.aiming) return
    if (this.stopAt) {
      this.stopAt = undefined
      this.onChange()
    }
    this.clock.paused = !this.clock.paused
    // Ordinary replay may pause between samples. A century-scale orbit fit is display-only.
    if (this.clock.paused && this.world.sandbox?.baseline) this.holdSample()
  }

  shift(step: 1 | -1) {
    if (this.encounter) return this.encounter.clock.shift(step)
    if (this.aiming) return
    this.clock.paused = false
    this.clock.gear = MathUtils.clamp(this.clock.gear + step, -8, 8)
  }

  async goTo(date: Date) {
    this.stage.returnHome()
    if (this.viewpoint === 'ground' || this.viewpoint === 'chart') this.frameEvent('orbit')
    const trip = ++this.trip // a moment still on its way must not take us off to its own date
    const { climb } = this.world
    this.forget()
    this.world.climb = climb // it knows every date
    this.moment = null
    this.changed()
    await this.clock.travel(dateToUt(date), calm.matches ? 0 : 2)
    // the planets are somewhere else now, so turn to where most of them can be seen
    const { rig } = this.stage
    if (trip === this.trip && this.wide && !this.roaming) rig.fly('sun', { yaw: this.stage.wideShot().yaw, pitch: rig.pitch, reach: rig.distance }, 1.4)
  }

  backToNow() {
    this.world.climb = null
    this.clock.gear = 0
    this.clock.paused = false
    void this.goTo(new Date(Date.now() + 2000))
  }

  // --- scale ---

  /** 0 is the model, 1 is real proportions. */
  setRealism(x: number) {
    this.morph = null
    this.rescale(MathUtils.clamp(x, 0, 1))
  }

  private rescale(x: number) {
    this.stage.rescale(x, this.viewpoint === 'train' ? TRAIN_EXTENT : this.moment?.scene === 'climb' && this.viewpoint === 'arrival' ? RADIUS : this.study ? this.studySpan : undefined)
  }

  morphTo(x: number) {
    if (calm.matches) return this.setRealism(x)
    this.morph = { from: this.stage.scale.realism, to: x, t: 0 }
  }

  // --- with a headset ---

  /** Put it on, and stand in front of what we are looking at. To be called straight from a click, or the browser refuses. */
  async wear(mode: HeadsetMode = 'immersive-vr') {
    await this.stage.headset.enter(mode)
    // The telescope and any drag in progress belong to the flat page.
    if (this.telescope) void this.visit(this.focus)
    else if (this.aiming) void this.aim(null)
  }

  // --- the tour ---

  tour(on: boolean) {
    this.touring = on
    if (on) this.nextStop()
    else this.onChange()
  }

  /** On to the next stop. From a telescope, that is the world it was looking at. */
  private nextStop() {
    this.tourWait = 0
    const after = TOUR.slice(this.wide ? 0 : TOUR.indexOf(this.focus) + 1)
    const stop = this.telescope ? this.focus : [...after, ...TOUR].find((id) => this.world.get(id).exists)
    if (stop) void this.go(stop)
  }

  private stepTour(dt: number) {
    const { rig } = this.stage
    // wait while someone is having a look around
    if (rig.flying || rig.idle < 3) return
    if (!calm.headset) rig.coast(0.045 * dt)
    if ((this.tourWait += dt) >= 15) this.nextStop()
  }

  // --- every frame ---

  step(dt: number, beforeRender?: () => void) {
    const { climb } = this.world, warm = this.encounter ? this.encounter.infrared && !this.encounter.local.helm : this.infrared && !this.ship && climb?.progress(this.world.ut) === 1
    infrared.value = MathUtils.damp(infrared.value, warm ? 1 : 0, 9, dt)
    if (infrared.value < 0.004) infrared.value = 0
    if (this.encounter) this.encounter.tick(dt)
    else this.stepSystem(dt)
    this.stage.update(dt)
    beforeRender?.()
    this.stage.render()
    this.playAlong(dt)
  }

  private playAlong(dt: number) {
    const { standing, score } = this, { headset } = this.stage, aboard = !!this.ship || !!this.encounter?.local.helm
    // Aboard, one button turns off all there is to hear.
    if (score) return score.update(this.ship && !this.stage.vessel?.audio.enabled ? undefined : standing, aboard, headset.on ? !headset.visible : document.hidden, dt)
    if (!standing || this.composing) return
    this.composing = true
    void Promise.all([import('./view/score.ts'), import('./ui/flight-controls.ts')]).then(([{ Score }, { flightControls }]) => {
      this.score = new Score(flightControls().settings.sound)
      this.onChange()
    }, () => { this.composing = false })
  }

  private stepSystem(dt: number) {
    if (this.ship) this.ship.step(dt, this.stage.headset.on)
    else this.advance(dt)
    this.stage.gathering = this.gathering && !this.ship && !this.roaming && !this.clock.travelling
    this.stage.drawSector = this.stage.gathering && this.viewpoint !== 'line'
    this.stage.impacts = !this.dock?.resumed && (this.dock?.moment ?? this.moment)?.scene === 'impact' && !this.clock.travelling
    const swarm = this.world.sandbox?.bombardment
    this.stage.bombardment = swarm ? this.swarm(swarm, epoch(swarm[0]!)) : undefined
    this.stage.concealed = this.study === 'intruder' && this.viewpoint !== 'detail' ? 'blackhole' : undefined
    this.stage.moonFlyby = this.study === 'stolen' && this.viewpoint === 'experiment'
    this.events.update(this.stage, this.world, this.moment, this.viewpoint, this.study, this.trial?.eclipse, this.originalShadow)
  }

  /** Announce the great moments of the timeline, and keep the guide in step with it. */
  private followClimb(climb: Climb, previous: number) {
    const { clock } = this, passes = (stage: number) => previous < climb.when(stage) && clock.ut >= climb.when(stage)
    const year = utToDate(clock.ut + 1).getUTCFullYear()
    if (passes(TYPE_ONE)) this.notice(year + ' · Type I. Humanity uses 10¹⁶ watts, 500 times as much as in 2027.')
    if (passes(TYPE_TWO)) {
      // Let the worlds slow down to a pace at which they can be watched.
      clock.gear = Math.min(clock.gear, climbGear(climb, clock.ut))
      this.notice(year + ' · Type II. The swarm captures the whole output of the Sun.')
    }
    // From Type I on the story goes on around the Sun.
    if (passes(TYPE_ONE) && this.moment?.scene === 'climb' && ['detail', 'orbit', 'partner'].includes(this.viewpoint)) this.frameEvent('arrival', calm.matches ? 0.01 : 4)
    else if (chapter(climb, previous) !== chapter(climb, clock.ut)) this.onChange()
  }

  private advance(dt: number) {
    const { clock, world, stage } = this
    if (this.boarding && this.boarding === this.trip) return
    if (this.stopAt && (clock.gear !== this.stopAt.gear || clock.paused || this.editing)) {
      this.stopAt = undefined
      this.onChange()
    }
    if (this.stopAt) clock.set(MathUtils.clamp(this.stopAt.ut, world.ut - 3, world.ut + 3))
    else if (!this.editing) clock.tick(this.slow ? dt / 4 : dt)
    const previous = world.ut, revision = world.sandbox?.revision
    // Pause on the last available frame in either direction. Continuing leaves the recording.
    const clip = !clock.travelling && localWindow(this.moment?.scene)
    const outside = clip && this.outsideRecording
    if (clip && this.viewpoint === 'ground') {
      if ((previous < clip.end && clock.ut >= clip.end) || (previous > clip.start && clock.ut <= clip.start)) {
        clock.set(clock.ut >= clip.end ? clip.end : clip.start)
        clock.paused = true
      }
    }
    world.beat = world.climb ? dt : 0
    let successor = this.focus, replay = -1
    world.update(clock.ut, false, true, this.editing || clock.paused ? 0 : this.slow ? dt / 4 : dt, this.stopAt?.ut)
    if (world.climb && !clock.travelling && clock.ut !== previous) this.followClimb(world.climb, previous)
    const collisions = world.sandbox?.takeCollisions()
    if (this.interception && this.history) {
      const { bodies, until, direction, flyby } = this.interception
      // A tidally disrupted projectile can still strike the target in pieces.
      for (const event of collisions ?? []) {
        if (event.fragments && bodies.delete(event.lost))
          for (const id of event.fragments) bodies.add(id)
      }
      const contact = world.sandbox?.revision !== revision
        ? this.history.frames.findLastIndex(f => (f.ut - previous) * direction >= 0 && f.events.some(e =>
          e.contact && bodies.has(e.contact[0]) !== bodies.has(e.contact[1]))) : -1
      for (const id of bodies) if (!world.get(id).exists) bodies.delete(id)
      if (contact >= 0 || !bodies.size || (world.ut - until) * direction >= 0 || !this.history.live) {
        if (this.stopAt?.thrown) {
          replay = contact
          this.stopAt = undefined
          clock.paused = true
          if (contact < 0) {
            const b = flyby && world.get(flyby)
            if (bodies.size && b?.exists) {
              const gap = Math.min(...Array.from(bodies, id => {
                const a = world.get(id)
                return a.position.distanceTo(b.position) - a.body.radius - b.body.radius
              }))
              this.notice('Predicted flyby time · ' + +Math.max(0, gap).toPrecision(4) + ' km between surfaces')
            } else this.notice('No planetary contact on this pass. Check the Timeline for what happened.')
          }
        }
        this.interception = undefined
        this.onChange()
      }
    }
    if (this.stopAt && world.ut === this.stopAt.ut) {
      const view = this.milestoneView(this.stopAt.view)
      this.stopAt = undefined
      clock.paused = true
      if (view) this.frameEvent(view)
      else this.onChange()
    }
    if (clip && outside !== this.outsideRecording) {
      if (this.viewpoint === 'ground') this.frameEvent('orbit')
      else this.onChange()
    }
    if (world.sandbox) {
      const history = this.history
      if (history && history.direction * (clock.ut - previous) < 0 && world.ut === history.start) clock.paused = true
      if (!clock.travelling) clock.ut = world.ut // gravity may need longer than one frame for a close encounter
      for (const event of collisions!) {
        if ((successor === event.lost || successor === event.alsoLost) && event.message) successor = event.into
        this.onCollision(event)
      }
    }
    // Rebuild labels and menus on a capture or escape as well as a disappearance.
    const present = world.states.reduce((sum, s, i) => s.exists ? (sum * 31 + i + 1 + (s.body.parent ? world.states.indexOf(world.get(s.body.parent)) * 100 : 0)) | 0 : sum, 0)
    if (present !== this.present || revision !== world.sandbox?.revision) {
      this.present = present
      // Resolve the new focus before a replay suspends the camera. An
      // asynchronous visit would be cancelled by opening the replay.
      if ((replay >= 0 || this.stopAt?.thrown) && !this.wide && !world.get(this.focus).exists) {
        stage.place()
        this.wide = !world.get(successor).exists
        if (this.wide) stage.rig.fly('sun', stage.wideShot())
        else stage.rig.fly(successor)
      }
      this.changed(successor)
    }
    if (replay >= 0) void this.watchImpact(replay)
    if (this.morph) {
      const m = this.morph
      m.t = calm.matches ? 1 : Math.min(1, m.t + dt / 2.6)
      const x = MathUtils.lerp(m.from, m.to, ease(m.t))
      this.rescale(x)
      if (m.t === 1) this.morph = null
    }
    if (this.touring && !this.editing) this.stepTour(dt)
    // the overview and a visit to the Sun are the same place, from further away or closer by
    if (this.focus === 'sun' && !this.roaming && !this.aiming && !this.telescope && !stage.rig.flying && world.get('sun').exists) {
      const wide = stage.rig.panned || stage.rig.distance > stage.get('sun').size * (this.wide ? 6 : 14)
      if (wide !== this.wide) {
        this.wide = wide
        if (wide) stage.lookInside(false)
        this.onChange()
      }
    }
    stage.observations.focus = this.wide ? null : this.focus
  }
}

const TOUR: BodyId[] = ['earth', 'moon', 'mars', 'jupiter', 'io', 'europa', 'saturn', 'enceladus', 'titan', 'iapetus', 'uranus', 'neptune', 'triton', 'pluto', 'charon', 'haumea', 'encke', 'sun', 'mercury', 'venus']

/** The gear at which a world turns or travels at a watchable speed. */
function pace(id: BodyId): number {
  const b = body(id)
  if (b.kind === 'craft' || b.kind === 'comet' || id === 'apophis') return 3
  if (id === 'sun') return 4
  if (b.kind === 'moon') return b.radius < 300 ? 2 : 3
  return Math.abs(b.day ?? 1) > 5 ? 4 : 2
}
