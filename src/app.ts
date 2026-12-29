import { MathUtils, Vector3 } from 'three'
import { BODIES, body, type Body, type BodyId } from './data/bodies.ts'
import type { Moment } from './data/moments.ts'
import { ease } from './ease.ts'
import { Clock, dateToUt } from './sim/clock.ts'
import { isHole, SOLAR_GM, type Change } from './sim/experiment.ts'
import { epoch, prepareScenario, SCENARIOS, skimOrbit, supernovaStar, type Scenario } from './sim/scenarios.ts'
import { Sandbox, type Collision } from './sim/sandbox.ts'
import { canOrbit } from './sim/propulsion.ts'
import { firstSeed } from './sim/formation.ts'
import type { Recording } from './sim/history.ts'
import { AU, World } from './sim/world.ts'
import { calm, type Shot } from './view/camera.ts'
import type { HeadsetMode } from './view/headset.ts'
import { Stage } from './view/stage.ts'

/** What a person can do here: go places, travel through time, look closer and throw things in. */
export class App {
  readonly world = new World()
  readonly clock = new Clock()
  readonly stage: Stage
  /** the whole system in view rather than one world */
  wide = true
  /** the moment being shown, if any */
  moment: Moment | null = null
  touring = false
  /** the body about to be thrown in */
  tool: 'add' | 'move' | 'push' = 'add'
  draft: Body | null = null
  get aiming() { return this.draft?.id ?? null }
  editing = false
  slow = false
  get history() { return this.world.sandbox?.recording ?? null }
  get scenario() {
    const recipe = this.history?.recipe
    const preset = recipe && SCENARIOS.find((s) => s.name === recipe.name)
    return preset ? { preset, values: recipe.values } : null
  }

  canCompare(year: number) { return this.history?.start === epoch(year) }
  /** when gravity took over from the real courses, days since J2000 */
  unrealSince: number | null = null
  /** called for every collision */
  onCollision: (c: Collision) => void = () => {}
  /** called whenever the place, the moment, the mode or what exists changes */
  onChange: () => void = () => {}
  /** darkens the picture for a cut; provided by the interface */
  curtain: (closed: boolean) => Promise<void> = async () => {}
  prepareFlight?: () => Promise<void>

  /** counts trips, so that one which had to wait can tell when it has been overtaken */
  private trip = 0
  /** trips waiting for the picture to go dark */
  private dimming = 0
  private morph: { from: number; to: number; t: number } | null = null
  private tourWait = 0
  /** What to restore on leaving the telescope or finishing a throw. */
  private before = { realism: 0, paused: false }
  private dock: { realism: number; ut: number; sandbox: Sandbox | null } | null = null
  /** changes whenever something comes into being or goes */
  private present = 0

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

  /** Fly on a separate timeline, including a private copy of any experiment. */
  async pilot() {
    const { stage, world, clock } = this, { rig } = stage
    if (this.ship) {
      this.disembark()
      return this.onChange()
    }
    if (this.editing || this.aiming || !world.states.some(canOrbit)) return
    this.touring = false
    const trip = this.setOut()
    if (!(await this.stepBack(trip)) || trip !== this.trip) return
    const [{ Ship }] = await Promise.all([import('./sim/ship.ts'), stage.prepareShip(), this.prepareFlight?.()])
    if (trip !== this.trip) return
    if (clock.travelling) clock.set(world.ut)
    this.dock = { realism: stage.scale.realism, ut: world.ut, sandbox: world.sandbox }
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
    const from = rig.roam?.nearest ?? (this.wide ? home : this.focus)
    rig.release(0, 0)
    rig.ship = new Ship(world, from)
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
    const maps = new Map(await Promise.all([...file.grids].map(async id => {
      const current = ship.ground?.host.body.id === id ? ship.ground.heights : undefined
      return [id, current ?? await landscape.restoreMap(id)] as const
    })))
    if (this.ship !== ship) return false
    const restored = resumeFlight(this.world, file, maps)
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

  private disembark() {
    if (!this.dock) return
    const { stage, world } = this, { rig } = stage
    world.sandbox?.dispose()
    world.sandbox = this.dock.sandbox
    world.update(this.dock.ut, true)
    stage.scale.realism = this.dock.realism
    this.dock = null
    stage.vessel?.audio.close()
    stage.vessel?.landscape.clear()
    rig.ship = null
    stage.place()
    rig.update(0)
  }

  // --- setting out ---

  /** Put away what was going on and overtake any trip still on its way. Returns the number of the new one. */
  private setOut(): number {
    this.disembark()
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
    if (!this.world.get(id).exists || !(await this.stepBack(this.setOut()))) return
    if (!this.world.get(id).exists) return this.changed()
    this.wide = false
    if (this.touring && !this.world.sandbox) this.clock.gear = this.world.glows(id) ? 5 : pace(id)
    this.stage.rig.fly(id, shot)
    this.onChange()
  }

  async overview(seconds?: number) {
    this.touring = false
    if (!(await this.stepBack(this.setOut()))) return
    this.wide = true
    this.stage.rig.fly('sun', this.stage.wideShot(), seconds)
    this.onChange()
  }

  /** Leave orbit where we are, or return to the world we were exploring. */
  async toggleRoam() {
    const { stage } = this, { rig } = stage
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

  /** The next or previous world in the list, or the next or previous planet. */
  neighbour(step: 1 | -1, planet = false) {
    const count = BODIES.length, here = BODIES.findIndex((b) => b.id === this.focus)
    for (let i = 1; i <= count; i++) {
      const b = BODIES[(here + i * step + count) % count]!
      if (this.world.get(b.id).exists && (!planet || b.kind === 'planet')) return void this.visit(b.id)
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
    this.forget()
    const trip = this.setOut()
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
      return this.peer(m.from, m.focus, m.fov)
    }
    if (!(await this.stepBack(trip))) return
    this.moment = m
    // run the clock, then go and look
    if ((far || this.roaming) && !lost) this.pullBack()
    this.changed()
    await this.clock.travel(ut, calm.matches ? 0 : far ? 2.6 : 1.2)
    if (trip !== this.trip) return
    this.wide = false
    this.clock.gear = m.gear
    this.world.update(this.clock.ut, true)
    this.stage.place()
    const { rig } = this.stage
    rig.fly(m.focus, m.sunward ? rig.sunward(m.focus, m.radii) : rig.compose(m.focus, m))
    this.onChange()
  }

  private pullBack() {
    this.wide = true
    this.stage.rig.fly('sun', this.stage.wideShot('planets'), 1.8)
  }

  /** Stop talking about the moment and describe the world instead. */
  dismiss() {
    this.moment = null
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
    if (this.roaming || !this.wide || this.stage.rig.pitch < (calm.headset ? 0.3 : 0.6)) {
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
  async startScenario(preset: Scenario, values: number[]) {
    const trip = this.setOut()
    if (!(await this.stepBack(trip)) || trip !== this.trip) return
    const { sim, start, view } = prepareScenario(preset, values)
    const { stage, world, clock, slow } = this
    const previous = this.history
    this.touring = false
    this.forget()
    this.slow = slow
    if (previous?.start === start) {
      previous.addRun(sim.recording!)
      sim.recording = previous
    }
    clock.set(start)
    this.unrealSince = start
    world.sandbox = sim
    world.update(start, true)
    stage.place()
    this.wide = !!view.span && view.focus === 'sun'
    const shot = view.span ? {
      yaw: 0.22, pitch: 0.6,
      reach: stage.scale.distance(body('sun'), view.span) * (sim.formation ? 2.8 : 3.6) / Math.min(1, stage.rig.camera.aspect),
    } : stage.rig.compose(view.focus, view)
    if (view.yaw != null) shot.yaw = view.yaw
    stage.rig.fly(view.focus, shot, 0.01)
    this.changed()
  }

  /** Let go. From now on every body moves by gravity alone. */
  launch(id: BodyId, position: Vector3, velocity: Vector3) {
    const { clock } = this
    if (!this.draft || id !== this.draft.id) return
    const object = this.draft
    this.draft = null
    clock.paused = this.before.paused
    if (this.tool === 'move') this.apply({ kind: 'move', id, at: position })
    else if (this.tool === 'push') this.apply({ kind: 'push', id, delta: velocity })
    else this.apply({ kind: 'add', object, at: position, velocity })
  }

  /** All controls, including headset shortcuts, use the same physical operations. */
  apply(change: Change) {
    this.touring = false
    this.setOut()
    this.holdSample()
    const { world, clock } = this
    clock.set(world.ut)
    this.unrealSince ??= world.ut
    if (!world.sandbox) {
      world.sandbox = new Sandbox(world)
      world.sandbox.record()
    }
    world.sandbox.change(change)
    world.update(world.ut)
    this.stage.place()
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
    this.touring = false
    this.setOut()
    const frame = history.select(index)
    this.clock.set(frame.ut)
    this.clock.paused = true
    sim.restore(frame)
    this.world.update(frame.ut, true)
    this.stage.place()
    this.changed()
    if (focus && this.world.get(focus).exists) void this.visit(focus)
  }

  load(history: Recording, gear: number, focus?: BodyId) {
    this.forget()
    this.world.update(history.start, true)
    this.world.sandbox = new Sandbox(this.world)
    this.world.sandbox.recording = history
    this.unrealSince = history.start
    this.clock.gear = gear
    this.seek(history.cursor, focus)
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
    history.switchTo(id)
    this.seek(history.cursor)
  }

  /** Back to the real courses. */
  restore() {
    this.forget()
    this.changed()
  }

  private forget() {
    this.slow = false
    this.world.sandbox?.dispose()
    this.world.sandbox = null
    this.unrealSince = null
    this.world.update(this.clock.ut)
  }

  // --- time ---

  /** Stop time or let it run on. While aiming it stands still. */
  pause() {
    if (this.aiming) return
    this.clock.paused = !this.clock.paused
    if (this.clock.paused) this.holdSample()
  }

  shift(step: 1 | -1) {
    if (this.aiming) return
    this.clock.paused = false
    this.clock.gear = MathUtils.clamp(this.clock.gear + step, -8, 8)
  }

  async goTo(date: Date) {
    const trip = ++this.trip // a moment still on its way must not take us off to its own date
    this.forget()
    this.moment = null
    this.changed()
    await this.clock.travel(dateToUt(date), calm.matches ? 0 : 2)
    // the planets are somewhere else now, so turn to where most of them can be seen
    const { rig } = this.stage
    if (trip === this.trip && this.wide && !this.roaming) rig.fly('sun', { yaw: this.stage.wideShot().yaw, pitch: rig.pitch, reach: rig.distance }, 1.4)
  }

  backToNow() {
    this.clock.gear = 0
    this.clock.paused = false
    void this.goTo(new Date(Date.now() + 2000))
  }

  // --- scale ---

  /** 0 is the model, 1 is real proportions. */
  setRealism(x: number) {
    this.morph = null
    this.stage.rescale(MathUtils.clamp(x, 0, 1))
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
    if (this.ship) this.ship.step(dt, this.stage.headset.on)
    else this.advance(dt)
    this.stage.update(dt)
    beforeRender?.()
    this.stage.render()
  }

  private advance(dt: number) {
    const { clock, world, stage } = this
    if (!this.editing) clock.tick(this.slow ? dt / 4 : dt)
    const previous = world.ut, revision = world.sandbox?.revision
    let successor = this.focus
    world.update(clock.ut, false, true, this.editing || clock.paused ? 0 : this.slow ? dt / 4 : dt)
    if (world.sandbox) {
      const history = this.history
      if (history && history.direction * (clock.ut - previous) < 0 && world.ut === history.start) clock.paused = true
      if (!clock.travelling) clock.ut = world.ut // gravity may need longer than one frame for a close encounter
      for (const event of world.sandbox.takeCollisions()) {
        if ((successor === event.lost || successor === event.alsoLost) && event.message) successor = event.into
        this.onCollision(event)
      }
    }
    // Rebuild labels and menus on a capture or escape as well as a disappearance.
    const present = world.states.reduce((sum, s, i) => s.exists ? (sum * 31 + i + 1 + (s.body.parent ? world.states.indexOf(world.get(s.body.parent)) * 100 : 0)) | 0 : sum, 0)
    if (present !== this.present || revision !== world.sandbox?.revision) {
      this.present = present
      this.changed(successor)
    }
    if (this.morph) {
      const m = this.morph
      m.t = calm.matches ? 1 : Math.min(1, m.t + dt / 2.6)
      const x = MathUtils.lerp(m.from, m.to, ease(m.t))
      stage.rescale(x)
      if (m.t === 1) this.morph = null
    }
    if (this.touring && !this.editing) this.stepTour(dt)
    // the overview and a visit to the Sun are the same place, from further away or closer by
    if (this.focus === 'sun' && !this.roaming && !this.aiming && !this.telescope && !stage.rig.flying && world.get('sun').exists) {
      const wide = stage.rig.distance > stage.get('sun').size * (this.wide ? 6 : 14)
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
