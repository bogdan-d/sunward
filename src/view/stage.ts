import { MakeTime } from 'astronomy-engine'
import { AmbientLight, DirectionalLight, LinearSRGBColorSpace, LineSegments, MathUtils, Mesh, Points, Scene, type Object3D, Vector2, Vector3, WebGLRenderer, type Group } from 'three'
import { BODIES, body, type Body, type BodyId } from '../data/bodies.ts'
import { LOOKS } from '../data/looks.ts'
import { isHole, templateOf } from '../sim/experiment.ts'
import { RADIUS } from '../sim/climb.ts'
import { AU, TRACKS, type World } from '../sim/world.ts'
import { shellCentre } from '../sim/supernova.ts'
import { Accretion } from './accretion.ts'
import { Sight } from './ball.ts'
import { Belts } from './belts.ts'
import type { Bombardment } from '../sim/bombardment.ts'
import { BombardmentView } from './bombardment.ts'
import { direction, Rig, type Shot } from './camera.ts'
import { CometView } from './comet.ts'
import { cover } from './cover.ts'
import { CraftView } from './craft.ts'
import { Cutaway } from './cutaway.ts'
import { Dust } from './debris.ts'
import { drawWaypoint, waypoint } from './flyby.ts'
import { Headset } from './headset.ts'
import type { EncounterView } from './encounters/index.ts'
import type { ForgeView } from './nightforge.ts'
import { GateView } from './gate.ts'
import type { DefenseView } from './defense.ts'
import type { RaceView } from './race.ts'
import type { DiveView } from './dive.ts'
import type { SwarmView } from './swarm.ts'
import type { OrbitalRing } from './orbital-ring.ts'
import type { Starship } from './starship.ts'
import { hole } from './hole.ts'
import { LiveImpact } from './impact.ts'
import { Lighting, lightsAt, starColor } from './lighting.ts'
import { Markers } from './markers.ts'
import { Observations } from './observations.ts'
import { loadNoise } from './noise.ts'
import { Nursery } from './nursery.ts'
import { GasTransfer } from './transfer.ts'
import { blend, exposure, room } from './paint.ts'
import { Path } from './paths.ts'
import { PlanetView } from './planet.ts'
import { Post } from './post.ts'
import { Scale } from './scale.ts'
import { SectorView } from './sector.ts'
import { Shoemaker } from './shoemaker.ts'
import { Sky } from './sky.ts'
import { homeward, sunFrom, systemHere } from '../sim/neighbours.ts'
import type { StarCatalogue } from '../sim/star-map.ts'
import { loadStars } from './catalogue.ts'
import { SunView } from './sun.ts'
import { Ejecta } from './supernova.ts'
import { Textures } from './textures.ts'

const { clamp, damp, smoothstep } = MathUtils

/** How and where one body is drawn this frame. */
export interface Drawn {
  body: Body
  /** drawn position, scene units from the Sun */
  at: Vector3
  /** the same, relative to what the camera looks at */
  rel: Vector3
  /** drawn radius, scene units */
  size: number
  /** radius on screen, CSS pixels */
  pixels: number
  /** screen position, CSS pixels */
  x: number
  y: number
  /** in front of the camera and not behind another body */
  visible: boolean
  /** drawn beside its true course, to keep clear of an enlarged planet */
  astray: boolean
}

export interface Show {
  names: boolean
  orbits: boolean
  asteroids: boolean
  constellations: boolean
  clouds: boolean
}

/** How brightly the Sun lights a spacecraft. */
const LAMP = 4.2
const VIGOUR: Partial<Record<BodyId, number>> = { halley: 1, encke: 0.42, halebopp: 1.9, atlas: 0.7, straycomet: 1.3 }

/** A view that is loaded when it is first needed. */
interface Later<V> { view?: V; coming?: boolean }

/** Owns the picture: places every body, lights it, and renders the frame. */
export class Stage {
  readonly renderer: WebGLRenderer
  readonly scale: Scale
  readonly rig: Rig
  readonly headset: Headset
  vessel?: Starship
  private seat = ''

  /** The scene's lights are part of the program key even for custom materials. */
  prepareModel(model: Object3D) {
    if (this.renderer.extensions.has('KHR_parallel_shader_compile')) {
      return this.renderer.compileAsync(model, this.rig.camera, this.scene)
    }
  }

  async prepareShip() {
    if (this.vessel) return
    const { Starship } = await import('./starship.ts')
    if (this.vessel) return
    this.vessel = new Starship(this.renderer, this.textures, this.pixelScale)
    this.vessel.root.visible = false
    this.scene.add(this.vessel.root, this.vessel.landscape.root)
  }

  readonly sky: Sky
  readonly drawn: readonly Drawn[] = BODIES.map((b) => ({ body: b, at: new Vector3(), rel: new Vector3(), size: 1, pixels: 0, x: 0, y: 0, visible: false, astray: false }))
  readonly show: Show = { names: true, orbits: true, asteroids: true, constellations: false, clouds: true }
  /** the body under the pointer */
  hovered: BodyId | null = null
  readonly planets = new Map<BodyId, PlanetView>()
  width = 1
  height = 1
  private readonly scene = new Scene()
  /** A local sky replaces the astronomy scene but keeps both tracked eyes, the wrist menu and hands. */
  panorama: Scene | null = null
  encounter?: EncounterView
  private readonly post: Post
  private readonly byId = new Map(this.drawn.map((d) => [d.body.id, d]))
  private readonly time = { value: 0 }
  private readonly solarTime = { value: 0 }
  private readonly pixelScale = { value: 1 }
  private gate?: GateView
  /** how deep the sky is, once somebody has left the Sun */
  private stars3d?: StarCatalogue | 'asked'
  private readonly viewport = new Vector2(1, 1)
  /** lines closer than this would run through someone's face */
  private readonly face = { value: 0 }
  readonly cutaway = new Cutaway()
  readonly observations = new Observations()
  gathering = false
  impacts = false
  moonFlyby = false
  concealed?: BodyId
  bombardment?: Bombardment
  private swarm?: BombardmentView
  private comet?: Shoemaker
  drawSector = false
  private readonly sector = new SectorView()
  private readonly original = new SectorView(true)
  get originalSector() { return this.original.arc }
  private readonly sun: SunView
  private readonly stars = new Map<BodyId, SunView>()
  private readonly holes = new Map<BodyId, ReturnType<typeof hole>>()
  private readonly guests = new Map<BodyId, Body>()
  private readonly comets = new Map<BodyId, CometView>()
  private readonly crafts = new Map<BodyId, CraftView>()
  /** only the spacecraft use three's own lights; every world works out its sunlight itself */
  private readonly lamps = [new DirectionalLight(0xfff4e8, LAMP), new DirectionalLight(0xffffff, 0)]
  private readonly paths = new Map<BodyId, Path>()
  private readonly belts: Belts
  private nursery?: Nursery
  private transfer?: GasTransfer
  private gas?: Accretion
  private readonly disks: Accretion[] = []
  private readonly shells: Ejecta[] = []
  private dust?: Dust
  private readonly markers: Markers
  readonly textures: Textures
  private readonly sight = new Sight()
  private readonly collision = new LiveImpact()
  private forge?: ForgeView
  private readonly threat: Later<DefenseView> = {}
  private readonly track: Later<RaceView> = {}
  private readonly depths: Later<DiveView> = {}
  private fitting = false
  private collectors?: SwarmView
  private building = false
  private ring?: OrbitalRing
  private frame = 0
  private cover = 1

  constructor(canvas: HTMLCanvasElement, private readonly world: World) {
    // the canvas only shows finished pictures, but three r188 makes a headset's buffer after its example, and that one needs both
    const context = canvas.getContext('webgl2', { depth: false, antialias: false, powerPreference: 'high-performance' })!, given = context.getContextAttributes()!
    context.getContextAttributes = () => ({ ...given, depth: true, antialias: true })
    this.renderer = new WebGLRenderer({ canvas, context, reversedDepthBuffer: true })
    context.getContextAttributes = () => given
    this.renderer.outputColorSpace = LinearSRGBColorSpace // the post pipeline encodes for the screen itself
    this.renderer.setClearColor(0x000000, 1)
    this.renderer.info.autoReset = false
    this.renderer.autoClear = false // the glow is built up in layers
    this.post = new Post(this.renderer)
    this.textures = new Textures(this.renderer)
    this.scale = new Scale(world)
    this.rig = new Rig(world, this.scale, (id) => this.get(id).at)
    this.headset = new Headset(this.renderer)
    this.textures.onSend = () => this.headset.pace.excuse(2)

    this.sky = new Sky(this.textures, this.pixelScale)
    this.sun = new SunView(this.solarTime, this.cutaway.uniforms)
    this.belts = new Belts(this.pixelScale, this.scale, this.rig.target)
    this.markers = new Markers(this.pixelScale)
    this.scene.add(this.sky.group, this.sun.group, this.belts.points, this.markers.points, this.observations.lines, this.sector.mesh, this.original.mesh)
    for (const b of BODIES) if (b.kind === 'planet') this.addPath(b.id)
    for (const lamp of this.lamps) this.scene.add(lamp, lamp.target)
    this.scene.add(new AmbientLight(0x8fa6d0, 0.10), this.headset.seat.home)
    for (const b of BODIES) if (b.kind !== 'guest' && b.id !== 'sun') this.build(b)
  }

  private addPath(id: BodyId) {
    const path = new Path(id, this.viewport, this.face)
    this.paths.set(id, path)
    this.scene.add(path.mesh)
    blend(path.mesh.material, this.headset.on)
    return path
  }

  private build(b: Body) {
    const id = b.id, template = templateOf(b)
    const add = (o: Object3D) => {
      if (this.headset.on) o.traverse((child) => { if (child instanceof Mesh) blend(child.material, true) })
      this.scene.add(o)
    }
    if (body(template).kind === 'craft') {
      const craft = new CraftView(template)
      this.crafts.set(id, craft)
      add(craft.group)
    } else if (isHole(b)) {
      const lens = hole()
      this.holes.set(id, lens)
      add(lens)
    } else if (LOOKS[template]?.shader === 'sun') {
      const star = new SunView(this.time, this.cutaway.uniforms)
      this.stars.set(id, star)
      add(star.group)
    } else {
      const view = new PlanetView(b, this.textures, new Lighting(b), this.time, this.cutaway.uniforms)
      this.planets.set(id, view)
      add(view.group)
      if (VIGOUR[template]) {
        const comet = new CometView(this.time, VIGOUR[template]!)
        this.comets.set(id, comet)
        add(comet.group)
      }
    }
  }

  private syncGuest(id: BodyId, object?: Body) {
    const old = this.guests.get(id)
    if (old === object) return
    if (old && object && templateOf(old) === templateOf(object) && old.world?.seed === object.world?.seed && old.world?.kind === object.world?.kind) {
      this.guests.set(id, object)
      return
    }
    if (old) {
      this.planets.get(id)?.dispose()
      this.comets.get(id)?.dispose()
      for (const map of [this.planets, this.comets, this.crafts, this.stars, this.holes]) {
        const view = map.get(id)
        if (!view) continue
        const group = view instanceof Mesh ? view : view.group
        group.traverse((o) => {
          if (!(o instanceof Mesh)) return
          for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
            if (map === this.crafts) material.map?.dispose()
            material.dispose()
          }
          if (map === this.holes || map === this.crafts || (map === this.stars && o !== group.children[0])) o.geometry.dispose()
        })
        this.scene.remove(group)
        map.delete(id)
      }
      this.guests.delete(id)
    }
    if (object) {
      this.build(object)
      this.guests.set(id, object)
    }
  }

  /** What the scene is seen with. */
  private get camera() {
    return this.headset.on ? this.headset.camera : this.rig.camera
  }

  /** Where it is seen from, relative to what we are looking at. */
  private get eye() {
    return this.headset.on ? this.headset.eye : this.rig.eye
  }

  /** Choose the angle among the planets first, so they stay well separated even in the full overview. */
  wideShot(framing: 'system' | 'planets' = 'system'): Shot {
    this.place()
    // In a headset the gap between the two panels matters, not the shape of the browser window we came from.
    const { on } = this.headset, aspect = on ? 0.86 : this.width / this.height
    // on a tall screen look down more steeply, so that the orbits fill it; with a headset on, step in among the planets
    const reach = this.scale.distance(body('sun'), 28 * AU) * (on ? 0.8 : Math.max(1, 0.7 / aspect))
    const pitch = on ? 0.43 : aspect < 1 ? 0.85 : 0.38
    const eye = new Vector3(), right = new Vector3(), up = new Vector3(), ahead = new Vector3()
    let best = { score: -Infinity, yaw: 0 }
    const half = Math.tan((this.camera.fov * Math.PI) / 360)
    for (let k = 0; k < 72; k++) {
      const yaw = (k / 72) * 2 * Math.PI
      direction(yaw, pitch, eye).multiplyScalar(reach)
      ahead.copy(eye).normalize().negate()
      right.set(0, 1, 0).cross(ahead).normalize().negate()
      up.crossVectors(right, ahead)
      let score = 0
      for (const d of this.drawn) {
        if (d.body.kind !== 'planet' || !this.exists(d)) continue
        V.subVectors(d.at, eye)
        const depth = V.dot(ahead)
        if (depth < 20) continue
        const [x, y] = [V.dot(right) / (depth * half * aspect), V.dot(up) / (depth * half)]
        // clear of the edges, the side panels and the Sun; the giants count for more
        const inside = (1 - smoothstep(Math.abs(x), 0.7, 0.86)) * (1 - smoothstep(Math.abs(y), 0.6, 0.9))
        score += inside * smoothstep(Math.hypot(x * aspect, y), 0.10, 0.28) * (1 + d.size / 8)
      }
      if (score > best.score) best = { score, yaw }
    }
    return { yaw: best.yaw, pitch, reach: on || framing === 'planets' ? reach : this.rig.farthest }
  }

  get(id: BodyId): Drawn {
    return this.byId.get(id)!
  }

  /** Load the sky, the planets, and whatever else we `start` at, reporting progress from 0 to 1. */
  async load(start: BodyId | null, progress: (share: number) => void) {
    const first = [...this.planets].filter(([id]) => body(id).kind === 'planet' || id === start).map(([, view]) => view.load())
    const jobs = Promise.all([this.sky.load(), loadNoise(), ...first])
    let done = 0
    this.textures.onArrival = () => progress(++done / (this.textures.asked + 1))
    await jobs
    this.textures.onArrival = () => {}
  }

  /** Three compiles even hidden objects. Only wait for materials the opening shot will use. */
  async warm() {
    this.update(1 / 72)
    const first = new Scene()
    this.scene.traverseVisible(o => {
      if (o instanceof Mesh || o instanceof Points || o instanceof LineSegments) first.children.push(o)
    })
    this.renderer.setRenderTarget(this.post.sceneTarget)
    if (this.renderer.extensions.has('KHR_parallel_shader_compile')) await this.renderer.compileAsync(first, this.rig.camera, this.scene)
    else this.renderer.compile(first, this.rig.camera, this.scene)
  }

  /** Smaller worlds ask for their own maps and terrain on first sight. */
  async loadRest() {
    await Promise.allSettled([this.belts.load(), this.sky.sharpen()])
  }

  /** Fill a window. A headset keeps its own size. */
  resize(width: number, height: number, pixelRatio: number) {
    if (this.headset.on) return
    this.fit(width, height, pixelRatio)
    this.post.resize(this.viewport.x, this.viewport.y)
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(this.viewport.x, this.viewport.y, false)
    this.rig.camera.aspect = width / height
  }

  private fit(width: number, height: number, pixelRatio: number) {
    this.width = width
    this.height = height
    this.pixelScale.value = pixelRatio
    this.viewport.set(width, height).multiplyScalar(pixelRatio).round()
  }

  /** Get ready to draw for a headset, or for the screen again. */
  wear(on: boolean) {
    exposure.value = on ? 0 : -1
    room.value = this.headset.mixed
    this.sky.group.visible = !room.value
    this.renderer.setClearAlpha(room.value ? 0 : 1)
    this.blending(this.scene, on)
    if (this.encounter) this.blending(this.encounter.scene, on)
    if (on) this.post.resize(1, 1) // it needs the memory
  }

  private blending(scene: Object3D, on: boolean) {
    scene.traverse((o) => { if (o instanceof Mesh || o instanceof Points || o instanceof LineSegments) blend(o.material, on) })
  }

  depart(encounter: EncounterView) {
    this.encounter = encounter
    this.panorama = encounter.scene
    this.sky.glow.value = 1
    this.sky.last = false
    this.sky.figures.visible = false
    this.sky.lens.value.w = 0
    this.panorama.add(this.sky.group)
    if (this.headset.on) this.blending(this.panorama, true)
  }

  returnHome() {
    if (!this.encounter) return
    this.scene.add(this.sky.group, this.headset.seat.home)
    this.sky.lens.value.w = 0
    this.encounter.close()
    this.encounter = undefined
    this.panorama = null
  }

  /** Work out where everything is drawn, move the camera, then update every view. */
  update(dt: number) {
    this.time.value += dt
    this.textures.tick()
    const { rig, headset, encounter } = this, { ship } = rig
    if (!encounter) this.place()
    const seat = encounter ? 'survey' : ship?.driving ? ship.driving.chase ? 'chase' : 'driver'
      : ship?.walker?.polar?.inside ? 'vault' : ship?.walker?.scout || ship?.walker?.rift?.drone ? 'scout'
      : ship?.walker?.lake ? 'lake' + ship.walker.lake.launches
      : ship?.walker?.dive?.submerged ? 'sub' : ship?.walker?.gallery ? 'gallery' : ship?.walker ? 'suit' : ship?.interior ? 'aboard' : ship?.external ? 'outside' + (ship.chase?.cuts ?? '') : ''
    const cut = !!ship !== !!this.vessel?.root.visible || (!ship && rig.flying) || rig.recalled || seat !== this.seat || !!encounter?.cut
    rig.recalled = false
    this.seat = seat
    if (headset.on && ship?.walker?.vehicle) {
      const { walker } = ship
      walker.vehicle!.view(walker.position, walker.attitude, true, ship.steadyRover)
    }
    rig.update(dt, this.camera.quaternion)
    if (this.vessel) {
      this.vessel.root.visible = !!ship
      if (ship) {
        this.vessel.update(ship, this, dt)
        this.vessel.audio.update(ship, headset)
      } else if (this.vessel.audio.enabled) this.vessel.audio.close()
    }
    if (headset.on) {
      const pose = encounter?.local.helm ? encounter.local.craft?.tail.attitude ?? rig.camera.quaternion : ship?.external || ship?.walker || ship?.interior ? ship.view : ship?.attitude
      const size = rig.roam ? 0 : encounter ? encounter.radius : this.get(rig.focus).size
      headset.follow(rig.eye, size, cut, dt, pose, ship?.walker?.magnification, encounter ? .01 * rig.distance : undefined)
      this.fit(headset.full.x, headset.full.y, headset.share)
    }
    this.face.value = headset.on ? 0.2 * headset.seat.metre : 0
    const active = this.panorama ?? this.scene
    this.sky.group.visible = !room.value
    if (headset.seat.home.parent !== active) active.add(headset.seat.home)
    if (this.panorama) {
      encounter?.update(dt)
      this.post.hole = null
      this.hovered = null
      for (const d of this.drawn) d.visible = false
      return
    }
    this.project()
    if (this.bombardment && !this.swarm) {
      this.swarm = new BombardmentView()
      this.scene.add(this.swarm.group)
    }
    if (this.swarm) {
      this.swarm.group.visible = !!this.bombardment
      if (this.bombardment) this.swarm.update(this, this.bombardment, this.world.ut)
    }
    if (this.impacts && !this.comet) {
      this.comet = new Shoemaker()
      this.scene.add(this.comet.group)
    }
    if (this.comet) {
      this.comet.group.visible = this.impacts
      if (this.impacts) this.comet.update(this, this.world)
    }
    this.sector.update(this, this.world, this.drawSector)
    this.updateViews(dt)
    const sky = this.observations.unchangedSky
    this.original.update(this, sky ?? this.world, this.gathering && !!sky)
    this.original.mesh.visible &&= this.drawSector
  }

  render() {
    this.renderer.info.reset()
    this.frame++
    // Let the first picture reach the screen before precompiling the close-ups in the background.
    if (this.frame === 3 && !this.headset.on && this.renderer.extensions.has('KHR_parallel_shader_compile')) {
      this.renderer.setRenderTarget(this.post.sceneTarget)
      void this.renderer.compileAsync(this.scene, this.rig.camera)
    }
    const scene = this.panorama ?? this.scene
    if (!this.headset.on) return this.post.render(scene, this.camera, this.frame)
    // straight into the headset's own buffer, and only once: its chip saves work at the edges of the view and smooths edges for
    // next to nothing, as long as nothing else is drawn in between
    exposure.value = (1 - this.headset.dark) ** 2
    this.renderer.clear()
    this.renderer.render(scene, this.camera)
  }

  /** Intersect the drawn orbital plane before applying the nonlinear distance scale. */
  planePoint(x: number, y: number, out: Vector3): Vector3 {
    const { camera, target } = this.rig
    const dir = V.set((x / this.width) * 2 - 1, 1 - (y / this.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize()
    const from = W.copy(camera.position).add(target)
    // a ray that never comes down is stopped far out
    const limit = this.rig.farthest * 3
    const along = dir.y < -1e-3 ? Math.min(-from.y / dir.y, limit) : limit
    return out.copy(from).addScaledVector(dir, along).setY(0)
  }

  /** Where a point on screen (CSS pixels) meets the plane of Earth's orbit, as a true position in km. */
  onPlane(x: number, y: number, out: Vector3): Vector3 {
    return this.scale.launchPosition(this.planePoint(x, y, out))
  }

  /** Screen position of a true position, CSS pixels, or null behind the camera. */
  toScreen(km: Vector3): [number, number] | null {
    const { camera, target } = this.rig
    this.scale.apply(body('sun'), V.copy(km)).sub(target).applyMatrix4(camera.matrixWorldInverse)
    if (V.z > -camera.near) return null
    V.applyMatrix4(camera.projectionMatrix)
    return [(V.x * 0.5 + 0.5) * this.width, (0.5 - V.y * 0.5) * this.height]
  }

  rescale(value: number, spanKm?: number) {
    this.rig.rescale(() => {
      this.scale.realism = value
      if (this.rig.roam) this.place() // free flight needs the new locations before it can restore a close-up
    }, spanKm)
  }

  /** Work out where everything is drawn. */
  place() {
    const { tt } = MakeTime(this.world.ut)
    const partner = this.rig.binaryPartner
    const where = (id: BodyId) => this.world.get(id).position
    const separation = (a: Drawn, b: Drawn) => where(a.body.id).distanceTo(where(b.body.id)) / (a.body.radius + b.body.radius)
    // At low speeds an approaching planet can become a moon. Its radius and
    // its orbit then use different scales, but contact must still look like contact.
    const localPosition = (d: Drawn, host: Drawn, offset: Vector3) => {
      this.scale.apply(host.body, offset.subVectors(where(d.body.id), where(host.body.id)))
      const size = d.size + host.size, gap = offset.length() / size
      if (this.world.sandbox && gap < 1.6 && this.planets.has(d.body.id) && !isHole(host.body))
        offset.setLength(size * this.scale.encounter(separation(d, host), gap, 1.6))
      return offset.add(host.at)
    }
    // A captured object can precede its new host in the catalogue.
    const place = (d: Drawn) => {
      if (d.size) return
      const { id, parent } = d.body
      const { position, exists } = this.world.get(id)
      d.size = this.scale.radius(d.body)
      d.astray = false
      if (parent && exists) {
        const host = this.get(parent)
        place(host)
        // The shared-centre view needs the same units for both surfaces and
        // their separation. Compression can put the barycentre inside Venus.
        if (id === partner) {
          const unit = host.size / host.body.radius
          d.size = d.body.radius * unit
          d.at.subVectors(position, where(parent)).multiplyScalar(unit).add(host.at)
          return
        }
        localPosition(d, host, d.at)
        return
      }
      this.scale.apply(body('sun'), d.at.copy(position))
      // Even at escape speed the enlarged Earth and Saturn can overlap for days.
      // Place Earth before its moons so the whole group stays together.
      if (id === 'earth' && exists && this.world.sandbox && this.scale.realism < 1 && this.world.get('saturn').exists) {
        const saturn = this.get('saturn')
        if (!saturn.body.parent) {
          place(saturn)
          const gap = saturn.at.distanceTo(d.at) / (saturn.size + d.size)
          if (gap < 6) {
            const local = localPosition(d, saturn, V)
            d.at.lerp(local, 1 - smoothstep(gap, 1.5, 6))
            d.astray = true
          }
        }
      }
      if (!TRACKS[id] || this.world.sandbox) return
      V.copy(d.at)
      d.astray = drawWaypoint(this.scale, waypoint(id, tt, where), d.at).distanceTo(V) > this.get('earth').size / 5
    }
    for (const d of this.drawn) {
      const state = this.world.get(d.body.id)
      d.body = state.body
      d.size = 0
      if (d.body.kind === 'guest') this.syncGuest(d.body.id, state.exists ? d.body : undefined)
    }
    for (const d of this.drawn) place(d)
    if (this.world.sandbox && this.scale.realism < 1) {
      // Changing the Moon's host in the middle of a pass must not move either body onscreen.
      // Use Earth's distance scale for the entire encounter, fading back to the solar view far away.
      if (this.moonFlyby && this.world.get('earth').exists) {
        const earth = this.get('earth'), moon = this.get('moon'), visitor = this.get('strayplanet')
        const local = 1 - smoothstep(where('earth').distanceTo(where('strayplanet')), 4e6, 12e6)
        for (const d of [moon, visitor]) {
          d.at.lerp(localPosition(d, earth, V), local)
          d.astray = local > 0 && d.body.parent !== 'earth'
        }
        if (this.world.get('moon').exists && this.world.get('strayplanet').exists) {
          const axis = V.subVectors(moon.at, visitor.at)
          const apart = (moon.size + visitor.size) * (1 + 0.3 * (1 - this.scale.realism) * smoothstep(separation(moon, visitor), 1, 2))
          if (axis.length() < apart) moon.at.lerp(axis.setLength(apart).add(visitor.at), local)
        }
      }
      // Enlarged pieces can occupy the same pixels even after physically separating. Spread
      // their displayed centres along the separation axis, leaving the true trajectories alone.
      const pieces = this.drawn.filter((d) => d.body.remnant && this.world.get(d.body.id).exists)
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < pieces.length; i++) for (let j = 0; j < i; j++) {
          const a = pieces[i]!, b = pieces[j]!
          const gap = V.subVectors(a.at, b.at).length()
          const spread = a.body.remnant === 'core' || b.body.remnant === 'core' ? 0.9 : 0.25
          const apart = (a.size + b.size) * (1 + spread * (1 - this.scale.realism) * smoothstep(separation(a, b), 1, 2))
          if (!gap || gap >= apart) continue
          const share = a.body.remnant === 'core' ? 0 : b.body.remnant === 'core' ? 1 : 0.5
          V.multiplyScalar((apart - gap) / gap)
          a.at.addScaledVector(V, share)
          b.at.addScaledVector(V, share - 1)
        }
      }
      // Preserve the pair's apparent centre of mass while bringing enlarged
      // surfaces together. The same displacement carries each world's moons.
      const free = this.drawn.filter(d => !d.body.parent && !d.astray && this.planets.has(d.body.id) && this.world.get(d.body.id).exists)
      const edge = 3.5
      const close: { d: Drawn; host: Drawn; gap: number; radii: number }[] = []
      for (let i = 1; i < free.length; i++) for (let j = 0; j < i; j++) {
        const d = free[i]!, host = free[j]!
        if (d.body.remnant && host.body.remnant) continue
        const gap = d.at.distanceTo(host.at) / (d.size + host.size)
        if (!gap || gap >= edge) continue
        close.push({ d, host, gap, radii: separation(d, host) })
      }
      // Resolve contact first. Weight more distant passes by the smaller disc
      // so stripped moons can't lock both planets into overlapping positions.
      const priority = ({ radii, d, host }: typeof close[number]) => (radii - 1) / Math.min(d.size, host.size)
      for (const { d, host, gap, radii } of close.sort((a, b) => priority(a) - priority(b))) {
        if (d.astray && host.astray) continue
        const axis = V.subVectors(where(d.body.id), where(host.body.id))
        const apart = this.scale.encounter(radii, gap, edge) * (d.size + host.size)
        const offset = W.subVectors(d.at, host.at)
        axis.normalize().lerp(offset.normalize(), smoothstep(gap, 1, edge)).setLength(apart)
        axis.sub(offset.subVectors(d.at, host.at))
        const a = d.body.gm ?? 0, b = host.body.gm ?? 0
        const share = d.astray ? 1 : host.astray ? 0 : a + b ? a / (a + b) : 0.5
        for (const member of this.drawn) {
          if (member === d || member.body.parent === d.body.id) member.at.addScaledVector(axis, 1 - share)
          if (member === host || member.body.parent === host.body.id) member.at.addScaledVector(axis, -share)
        }
        d.astray = host.astray = true
      }
    }
    // At contact gravity changes its origin from the Sun to the hole. Ease the picture across that last radius.
    const tide = this.world.sandbox?.tide
    if (!this.rig.ship && tide && !this.world.get('sun').exists && tide.hours < 0.75)
      this.get(this.world.sandbox!.holeId!).at.copy(tide.radial).multiplyScalar(-this.get('sun').size * (1 - smoothstep(tide.hours, 0, 0.75)))
  }

  private project() {
    const { camera, eye } = this, { target } = this.rig
    const perRadian = this.height / (2 * Math.tan((camera.fov * Math.PI) / 360))
    this.sight.look(this.headset.on ? this.headset.eyes : [camera])
    for (const d of this.drawn) {
      d.rel.subVectors(d.at, target)
      const range = V.subVectors(d.rel, eye).length()
      d.pixels = (d.size / Math.sqrt(Math.max(range * range - d.size * d.size, 1e-30))) * perRadian
      V.copy(d.rel).applyMatrix4(camera.matrixWorldInverse)
      d.visible = V.z < 0 && this.exists(d)
      V.applyMatrix4(camera.projectionMatrix)
      d.x = (V.x * 0.5 + 0.5) * this.width
      d.y = (0.5 - V.y * 0.5) * this.height
    }
    for (const d of this.drawn) if (d.visible && this.hidden(d)) d.visible = false
  }

  /** Are we close enough to a planet for its moons to be worth naming and clicking? */
  isOpen(planet: BodyId): boolean {
    const near = this.rig.roam?.nearest ?? this.rig.focus
    return (this.get(near).body.parent ?? near) === planet || this.get(planet).pixels > 40
  }

  /** There to be seen: not destroyed, not launched later, and not the ground the telescope stands on. */
  private exists(d: Drawn) {
    return this.world.get(d.body.id).exists && d.body.id !== this.rig.telescope?.from
  }

  /** Is a body's centre behind another body? */
  private hidden(d: Drawn): boolean {
    const { eye } = this
    const dir = W.subVectors(d.rel, eye)
    const range = dir.length()
    dir.divideScalar(range)
    for (const o of this.drawn) {
      if (o === d || o.pixels < 2 || !this.exists(o)) continue
      const along = V.subVectors(o.rel, eye).dot(dir)
      if (along <= 0 || along >= range) continue
      if (V.lengthSq() - along * along < o.size * o.size) return true
    }
    // A nearly finished swarm hides what is behind it, and inside it.
    if (!this.world.climb || this.world.climb.coverage(this.world.ut) < 0.7 || !this.world.get('sun').exists) return false
    const size = this.scale.distance(body('sun'), RADIUS), centre = V.subVectors(this.get('sun').rel, eye), along = centre.dot(dir)
    if (centre.length() < size || along <= 0) return false
    const inside = size * size - (centre.lengthSq() - along * along)
    return inside > 0 && range > along - Math.sqrt(inside)
  }

  /** Cut the focused world open towards the camera, or close it again. */
  lookInside(on: boolean) {
    const id = this.rig.focus
    const cut = id === 'sun' ? this.sun.cut : this.planets.get(id)?.cut
    if (on && cut) this.cutaway.open(id, cut, V.subVectors(this.rig.eye, this.get(id).rel))
    else this.cutaway.close()
  }

  private updateViews(dt: number) {
    const { world, rig, show, eye } = this
    const crossing = rig.ship?.wormhole?.progress ?? 0
    // The full-screen section of the throat has no view of the local sky.
    const tunnel = crossing > .17 && crossing < .68
    const tt = world.ut + 0.0008 // terrestrial time runs about 69 s ahead; close enough for the drift of a line
    const nearby = rig.ship?.reference.body.id ?? rig.roam?.nearest ?? rig.focus, focusSystem = this.get(nearby).body.parent ?? nearby

    const sun = this.get('sun')
    this.updateSun(dt)
    if (tunnel) this.sun.group.visible = false
    if (this.transfer) this.transfer.points.visible = false
    const pair = world.sandbox?.binary
    if (!tunnel && pair?.flowing) {
      const a = this.get(pair.donor.id), b = this.get(pair.receiver.id)
      const gap = a.rel.distanceTo(b.rel)
      if (Math.max(a.pixels, b.pixels) > 2 && gap > a.size + b.size && this.sight.has(b.rel, gap)) {
        if (!this.transfer) {
          this.transfer = new GasTransfer(this.pixelScale)
          this.scene.add(this.transfer.points)
          blend(this.transfer.points.material, this.headset.on)
        }
        this.transfer.update(a, b, V.subVectors(pair.donor.v, pair.receiver.v), pair.fill, world.ut, this.headset.on)
      }
    }
    for (const [id, star] of this.stars) {
      const d = this.get(id)
      star.group.visible = !tunnel && this.exists(d) && this.sight.has(d.rel, star.reach(eye.distanceTo(d.rel), d.size))
      star.group.position.copy(d.rel)
      if (star.group.visible) {
        star.glare.material.depthTest = !!rig.ship
        star.exposed = damp(star.exposed, this.sunExposure(d, star.showing), 18, dt)
        const tide = world.sandbox?.stretch.get(id)
        const state = world.get(id)
        let flow
        if (tide) {
          const host = world.get(tide.host)
          const radial = V.subVectors(state.position, host.position)
          const pole = W.crossVectors(radial, world.velocity(id).sub(world.velocity(tide.host)))
          const spin = Math.min(1, pole.length() / Math.sqrt(host.body.gm! * Math.max(1, radial.length())))
          flow = { pull: tide.pull, radial: radial.normalize(), core: 1, spin, pole: pole.normalize() }
        }
        star.update(state, eye.distanceTo(d.rel), d.size, d.pixels, d.body.radius * eye.distanceTo(d.rel) / d.size, flow)
      }
    }
    this.bendLight()
    this.cutaway.update(dt)
    this.sky.glow.value = smoothstep(this.camera.fov, 1, 22)
    const system = rig.ship ? systemHere(world) : undefined
    if (system && !this.stars3d) {
      this.stars3d = 'asked'
      loadStars().then((map) => (this.stars3d = map), () => { /* The stars stay as they are from home. */ })
    }
    this.sky.stand(system, typeof this.stars3d === 'object' ? this.stars3d : undefined)
    this.sky.sol(system && homeward(world, W), system ? sunFrom(system) : 0)
    // a headset counts depth in whole numbers, too few of them for the real distances between tiny things and planets
    this.sky.last = this.renderer.capabilities.reversedDepthBuffer && !(this.headset.on && this.scale.realism > 0.3)

    for (const [id, view] of this.planets) {
      const d = this.get(id)
      view.group.position.copy(d.rel)
      const strain = world.sandbox?.stretch.get(id)
      const ring = world.sandbox?.ringAt(id)
      const reach = Math.max(view.reach, strain ? 2.6 : 0, ring ? ring.outer / d.body.radius : 0)
      view.group.visible = !tunnel && d.pixels > 0.4 && this.exists(d) && this.sight.has(d.rel, d.size * reach)
      if (!view.group.visible) continue
      if (strain) {
        const axis = V.subVectors(this.get(strain.host).at, d.at).normalize()
        view.strain.set(axis.x, axis.y, axis.z, strain.pull)
      } else view.strain.set(0, 0, 0, 0)
      view.lighting.update(world)
      // At metre scale the particle field replaces the edge-on ring sheet.
      if (id === 'saturn') view.localIce = !!rig.ship?.ice
      // A planet elsewhere borrows a surface, but no rings.
      if (d.body.system) view.localIce = !d.body.world
      if (id === 'jupiter') view.cloudSurvey = rig.ship?.cloudSurvey ?? 0
      const birth = d.body.remnant === 'fragment' ? world.sandbox?.spinSince(id) : undefined
      const embers = birth == null ? 0 : 0.48 * (1 - smoothstep(Math.abs(world.ut - birth), 0, 0.12))
      view.impact.w = 0
      if (world.sandbox && d.pixels > 1) for (const s of world.sandbox.streams) {
        if (!s.site || !s.plume || s.host !== id) continue
        // Show the largest remaining hot patch as its edge cools inwards.
        const scale = Math.cbrt(s.plume)
        const radius = scale * (1 - smoothstep(Math.abs(world.ut - s.ut), 0, 0.04 + 2 * scale))
        if (radius > view.impact.w) view.impact.set(s.site[0]!, s.site[1]!, s.site[2]!, radius)
      }
      view.update(world.get(id), d.size, d.pixels, embers, ring, !!world.sandbox, world.ut, id === 'earth' ? world.climb?.earth(world.ut) : undefined)
    }
    this.collision.update(this, world, this.scene)
    this.updateForge(dt)
    this.updateGate(dt)
    this.updateThreat(dt)
    this.updateRace(dt)
    this.updateDive(dt)
    this.updateSwarm(dt)
    const earth = this.planets.get('earth')!
    earth.city = this.planets.get('moon')!.city = world.climb?.progress(world.ut) ?? 0
    this.planets.get('mercury')!.mined = world.climb ? 1 - world.climb.remains(world.ut) : 0
    earth.cloudTurn = (this.time.value * 0.00006) % 1
    earth.cloudCover = this.cover = damp(this.cover, show.clouds ? 1 : 0, 4, dt)
    if (rig.ship) this.vessel?.landscape.update(rig, rig.ship.ground ? this.planets.get(rig.ship.ground.host.body.id) : undefined, dt, show.clouds)
    this.streamTextures()

    const obscured = tunnel || rig.ship && (this.vessel?.landscape.hidesStars || !!rig.ship.walker?.gallery)
    // Comet tails and markers normally draw after translucent objects.
    // Do not put them in front of an opaque daytime storm.
    this.markers.points.visible = !obscured
    for (const [id, view] of this.comets) {
      const d = this.get(id)
      const position = world.get(id).position
      view.group.position.copy(d.rel)
      const source = !obscured && this.exists(d) && lightsAt(world, position)[0]?.source
      if (!source) { view.group.visible = false; continue }
      const velocity = world.velocity(id, V).normalize()
      view.update(W.subVectors(source.position, position).normalize(), velocity, world.solarDistance(id), eye.distanceTo(d.rel), d.size)
      view.group.visible &&= this.sight.has(d.rel, 1.2 * view.group.scale.x)
    }

    for (const [id, view] of this.crafts) {
      const d = this.get(id)
      const position = world.get(id).position
      view.group.position.copy(d.rel)
      view.update(V.subVectors(world.get('earth').position, position).normalize(), d.size, this.exists(d) && this.sight.has(d.rel, d.size) ? d.pixels : 0)
      if (id !== nearby && id !== rig.ship?.target.body.id) continue
      const lights = lightsAt(world, position)
      for (const [i, lamp] of this.lamps.entries()) {
        const l = lights[i]
        if (!l) { lamp.intensity = 0; continue }
        lamp.position.subVectors(l.source.position, position).normalize()
        starColor(l.kelvin, lamp.color)
        lamp.intensity = LAMP * l.intensity * (world.sandbox ? 1 : this.daylight(id))
      }
    }

    const width = eye.length()
    const near = 1 - smoothstep(width / this.get(nearby).size, 12, 60)
    const overview = !rig.roam && rig.focus === 'sun' && width > 200
    const partner = rig.binaryPartner
    const primary = this.get(rig.focus)
    const binary = partner && this.get(partner)
    this.markers.centre(show.orbits && binary ? V.copy(primary.rel).lerp(binary.rel, binary.body.gm! / (primary.body.gm! + binary.body.gm!)) : undefined)
    for (const d of this.drawn) {
      const { kind, parent, id } = d.body
      if (id === 'sun') continue
      let p = this.paths.get(id)
      if (rig.ship || id === this.concealed) {
        if (p?.opacity) { p.opacity = 0; p.mesh.visible = false }
        continue
      }
      let want = 0
      if (show.orbits && !rig.telescope && world.get(id).exists) {
        if (kind === 'planet' || (kind === 'moon' && !parent)) want = 0.62 * (1 - 0.72 * near)
        else if (kind === 'moon' && parent) {
          const host = this.get(parent)
          if (parent === focusSystem || host.pixels > 30) {
            const span = Math.hypot(d.at.x - host.at.x, d.at.z - host.at.z) / width
            want = 0.42 * smoothstep(span, 0.05, 0.2) * (1 - 0.35 * near)
          }
        } else want = (kind === 'craft' ? 0.16 : 0.20) * (1 - 0.8 * near)
        if (id === this.hovered || (!rig.roam && id === rig.focus)) want = Math.max(want * 1.6, kind === 'moon' ? 0.5 : 0.45 * (1 - 0.55 * near))
        if (kind === 'guest') want = world.sandbox?.formation && id !== this.hovered && id !== rig.focus ? 0.24 : 0.8
        if (binary && (d === primary || d === binary)) want = .72
        // a line that passes its body by would only confuse; those of spacecraft go astray with them
        if (kind === 'craft' ? world.sandbox : d.astray) want = 0
        if (this.gathering && kind !== 'planet') want = 0
      }
      if (!want && !p?.mesh.visible) continue
      p ??= this.addPath(id)
      p.opacity = damp(p.opacity, want, 6, dt)
      const centre = parent ? this.get(parent).rel : this.get(world.sandbox?.centreId ?? sun.body.id).rel
      const companion = binary && (d === primary || d === binary) ? binary : undefined
      const offset = companion ? V.subVectors(companion.rel, primary.rel) : V.subVectors(d.rel, centre)
      p.update(world, tt, this.scale, offset, d.rel, d.size, (id === this.hovered ? 2.4 : 1.5) * this.pixelScale.value, overview, companion?.body.id)
    }

    const daylight = world.climb ? (1 - world.climb.coverage(world.ut)) ** 0.22 : 1
    this.belts.opacity.value = damp(this.belts.opacity.value, show.asteroids && !this.gathering ? (0.10 + 0.90 * smoothstep(width, 10, 110)) * daylight : 0, 5, dt)
    this.belts.update(tt, world.sandbox)
    if (obscured) {
      // Avoid submitting both point catalogues behind the opaque dome or tunnel.
      this.sky.group.visible = this.belts.points.visible = false
    }
    if (world.sandbox?.formation && show.asteroids && world.get('sun').exists) {
      if (!this.nursery) {
        this.nursery = new Nursery(this.pixelScale, rig.target)
        this.scene.add(this.nursery.points)
        blend(this.nursery.points.material, this.headset.on)
      }
      this.nursery.update(world, world.sandbox.formation, this.scale, this.headset.on)
    } else if (this.nursery) this.nursery.points.visible = false
    if (!this.dust && world.sandbox?.streams.length) {
      this.dust = new Dust(this.pixelScale)
      blend(this.dust.points.material, this.headset.on)
      this.scene.add(this.dust.points)
    }
    this.dust?.update(this, world)
    this.updateDisks()
    this.updateShells()
    this.observations.update(this, world)

    for (const d of this.drawn) {
      const { id, kind, parent } = d.body
      let s = kind === 'planet' ? 1 : kind === 'star' ? 0 : kind === 'dwarf' ? 0.7 : kind === 'guest' ? 1.2 : kind === 'craft' ? 0.42 : 0.5
      s *= 1 - smoothstep(d.pixels, 0.9, 2.6)
      if (parent) s *= smoothstep(Math.hypot(d.x - this.get(parent).x, d.y - this.get(parent).y) - this.get(parent).pixels, 5, 22)
      if (!this.exists(d) || this.concealed === id) s = 0
      this.markers.set(id, d.rel, id === this.hovered ? s * 1.5 : s)
    }
    this.markers.flush()

    const lines = this.sky.figures.material.uniforms.uOpacity!
    lines.value = damp(lines.value, show.constellations ? 1 : 0, 6, dt)
    this.sky.figures.visible = lines.value > 0.01
  }

  /** While gravity treats the pair as one mass, the last of the star is still coming apart. */
  private updateSun(dt: number) {
    const sun = this.get('sun'), hole = this.get(this.world.sandbox?.holeId ?? 'blackhole'), tide = this.world.sandbox?.tide
    // Once gas peels off, its pattern follows the tide so pausing also freezes the ragged edge.
    if (!tide || tide.pull < 0.19) this.solarTime.value += dt
    const present = this.world.get('sun').exists
    const core = tide?.core ?? (present ? 1 : 0)
    const at = this.sun.group.position.copy(sun.rel)
    // Inside a ship the near bulkheads and consoles can hide the Sun, too.
    this.sun.glare.material.depthTest = !!this.rig.ship
    if (tide && !present) at.copy(hole.rel).addScaledVector(tide.radial, sun.size * (1 + 0.6 * (1 - core)))
    const range = this.eye.distanceTo(at), size = sun.size
    this.sun.group.visible = core > 0.001 && this.rig.telescope?.from !== 'sun' && this.sight.has(at, this.sun.reach(range, size))
    this.sun.exposed = damp(this.sun.exposed, this.sunExposure(sun, this.sun.showing) * (this.drawSector ? 0.16 : 1), 18, dt)
    // A swarm around the Sun hides it, except from where its gap faces.
    const { climb } = this.world, outside = climb && range > this.scale.distance(sun.body, RADIUS)
    this.sun.unveiled = outside ? climb.transmission(this.world, V.subVectors(this.eye, at).setLength(2 * RADIUS)) : 1
    if (this.sun.group.visible) this.sun.update(this.world.get('sun'), range, size, sun.pixels, sun.body.radius * range / size, tide)
    if (tide?.visible && (present || !this.world.sandbox?.accreting(hole.body.id)) && tide.pull > 0.19 && this.sight.has(hole.rel, 10 * sun.size)) {
      this.gas ??= this.addDisk()
      this.gas.update(tide, hole.rel, sun.size, present ? hole.rel.distanceTo(sun.rel) / sun.size : 1)
    } else if (this.gas) this.gas.group.visible = false
  }

  private addDisk() {
    const gas = new Accretion()
    if (this.headset.on) gas.group.traverse((o) => { if (o instanceof Mesh) blend(o.material, true) })
    this.scene.add(gas.group)
    return gas
  }

  private updateShells() {
    let active = 0
    const sim = this.world.sandbox
    if (sim) for (const star of sim.blasts) {
      const state = this.scale.shell(star), d = this.get(star.id)
      if (!state) continue
      const centre = shellCentre(star.blast!, this.world.ut, V)
      const at = centre ? this.scale.apply(body('sun'), centre.sub(sim.origin)).sub(this.rig.target) : d.rel
      if (!this.sight.has(at, 1.25 * state.size) || !centre && d.pixels * state.size / d.size < 0.5) continue
      let shell = this.shells[active++]
      if (!shell) {
        shell = new Ejecta()
        if (this.headset.on) shell.group.traverse((o) => { if (o instanceof Mesh) blend(o.material, true) })
        this.shells.push(shell)
        this.scene.add(shell.group)
      }
      shell.update(at, state.size, state.days, state.brightness)
    }
    for (let i = active; i < this.shells.length; i++) this.shells[i]!.group.visible = false
  }

  /** Reuse the gas, stream and jets for each visible feeding hole. */
  private updateDisks() {
    let active = 0
    const sim = this.world.sandbox
    if (sim) for (const state of sim.accretion) {
      const { disk, hours } = state
      const hole = this.get(disk.host), size = this.scale.diskRadius(hole.body, state)
      if (!this.sight.has(hole.rel, 6 * size) || hole.pixels * size / hole.size < 0.5) continue
      const light = Math.min(2.4, (state.luminosity / 3.828e26) ** 0.18)
      if (light < 0.005) continue
      const gas = this.disks[active++] ??= this.addDisk()
      gas.update({ radial: V.fromArray(disk.radial), pole: W.fromArray(disk.pole),
        spin: disk.spin, pull: 1, hours, light }, hole.rel, size, 1, state)
    }
    for (let i = active; i < this.disks.length; i++) this.disks[i]!.group.visible = false
  }

  /** A black hole gives off no light. What gives it away is the sky behind it, wrapped into a ring. */
  private bendLight() {
    this.post.hole = null
    this.sky.lens.value.w = 0
    // The desktop pass also distorts distant planets. In stereo, bend the sky directly in each eye.
    const primary = this.headset.on ? null : [...this.holes.keys()].map((id) => this.get(id)).filter((d) => d.visible).sort((a, b) => b.pixels - a.pixels)[0]
    for (const [id, lens] of this.holes) {
      const d = this.get(id)
      const state = this.world.sandbox?.accreting(id)
      const u = lens.material.uniforms, pole: Vector3 = u.uPole!.value
      if (state) pole.fromArray(state.disk.pole)
      else pole.set(0, 0, 0)
      const gas = u.uGas!.value = state ? Math.min(1, (state.luminosity / 3.828e26) ** 0.18) : 0
      const searching = this.concealed === id
      if (d === primary) this.post.hole = { at: d.rel, ring: clamp((d.pixels * 0.9) / this.height, searching ? 0.045 : 0.010, 1.9), pole, gas }
      lens.visible = d !== primary && this.exists(d)
      lens.position.copy(d.rel)
      const radius = Math.max(d.size * 0.45, this.eye.distanceTo(d.rel) * (searching ? 0.025 : 0.008))
      lens.scale.setScalar(radius)
      if (this.headset.on && lens.visible && id === this.world.sandbox?.holeId)
        this.sky.lens.value.set(d.rel.x, d.rel.y, d.rel.z, 2 * radius)
    }
  }

  /** The station and the end of a world. Built and compiled as soon as either is on its way. */
  private updateForge(dt: number) {
    const forge = this.rig.ship?.forge
    if (!forge?.active) return this.forge?.hide()
    if (this.forge) return this.forge.update(this, this.world, forge, this.pixelScale.value, dt)
    if (this.fitting) return
    this.fitting = true
    void import('./nightforge.ts').then(({ ForgeView }) => ForgeView.make()).then((view) => {
      this.blending(view.group, this.headset.on)
      this.headset.pace.excuse(4)
      void Promise.resolve(this.prepareModel(view.group)).then(() => {
        this.forge = view
        this.blending(view.group, this.headset.on) // the headset may have gone on in the meantime
        this.scene.add(view.group)
      })
    }).catch(() => { this.fitting = false })
  }

  /** The gate of those who set up the stones, where the ship is near one. */
  private updateGate(dt: number) {
    const { ship } = this.rig
    if (!ship?.beyond.gate) {
      if (this.gate) this.gate.root.visible = false
      return
    }
    if (!this.gate) {
      this.gate = new GateView(this.sky.map)
      this.scene.add(this.gate.root)
    }
    this.gate.update(ship, this.rig.target, ship.paused ? 0 : dt)
  }

  /** Load a view the first time it is needed. Until then, nothing is drawn. */
  private bring<V extends { group: Group; hide(): void }>(slot: Later<V>, load: () => Promise<V>) {
    if (slot.coming) return
    slot.coming = true
    void load().then(async (view) => {
      this.blending(view.group, this.headset.on)
      this.headset.pace.excuse(4)
      await this.prepareModel(view.group)
      slot.view = view
      view.hide()
      this.blending(view.group, this.headset.on) // the headset may have gone on in the meantime
      this.scene.add(view.group)
    }).catch(() => { slot.coming = false })
  }

  /** The asteroid of a defense mission. */
  private updateThreat(dt: number) {
    const defense = this.rig.ship?.defense, { view } = this.threat
    if (!defense?.active) view?.hide()
    else if (view) view.update(this, this.world, defense, this.pixelScale.value, dt)
    else this.bring(this.threat, async () => new (await import('./defense.ts')).DefenseView())
  }

  /** The gates of a race. */
  private updateRace(dt: number) {
    const ship = this.rig.ship, race = ship?.race, { view } = this.track
    if (race && !view) this.bring(this.track, async () => new (await import('./race.ts')).RaceView())
    else if (!race || ship.jumpTime) view?.hide()
    else view!.update(this, race, dt)
  }

  /** What there is to catch on a dive. */
  private updateDive(dt: number) {
    const ship = this.rig.ship, dive = ship?.dive, { view } = this.depths
    if (dive && !view) this.bring(this.depths, async () => new (await import('./dive.ts')).DiveView())
    else if (!dive || ship.jumpTime) view?.hide()
    else view!.update(this, dive, dt)
  }

  /** The swarm around the Sun, on its way as soon as the timeline is opened. */
  private updateSwarm(dt: number) {
    if (!this.world.climb) {
      this.collectors?.hide()
      if (this.ring) this.ring.group.visible = false
      return
    }
    this.ring?.update(this, this.world, dt)
    if (this.collectors) return this.collectors.update(this, this.world, this.pixelScale.value, dt)
    if (this.building) return
    this.building = true
    void Promise.all([import('./swarm.ts'), import('./orbital-ring.ts')]).then(async ([{ SwarmView }, { OrbitalRing }]) => {
      const view = new SwarmView(), ring = new OrbitalRing(), parts = [view.group, view.field, view.quarry.group, ring.group]
      for (const part of parts) this.blending(part, this.headset.on)
      this.headset.pace.excuse(4)
      await Promise.all(parts.map((part) => this.prepareModel(part)))
      for (const part of parts) this.blending(part, this.headset.on) // the headset may have gone on in the meantime
      this.collectors = view
      this.ring = ring
      this.scene.add(...parts)
    }).catch(() => { this.building = false })
  }

  /** Whether anything that belongs to the scene is still being loaded or built. */
  get loading() {
    if (this.encounter) return false
    return !!this.world.climb && !this.collectors || !!this.rig.ship?.forge.station && !this.forge || !!this.rig.ship?.defense.active && !this.threat.view || !!this.rig.ship?.race && !this.track.view || !!this.rig.ship?.dive && !this.depths.view
      || [...this.planets.values()].some((view) => view.isDetailed && view.isLoading)
  }

  /** Keep full-size maps for the body in focus and anything large on screen. */
  private streamTextures() {
    if (this.frame % 12) return
    const focus = this.rig.ship || this.rig.roam ? null : this.rig.focus
    const wreck = this.rig.ship?.forge.wreck, lost = wreck && wreck.age < 90 ? wreck.world.id : undefined
    /** size on screen of whatever is on screen */
    const size = (id: BodyId) => {
      if (id === lost) return 1000 // its pieces still wear the map
      const d = this.get(id), view = this.planets.get(id)!
      if (view.isMade && view.isDetailed) return d.pixels
      const behind = V.copy(d.rel).applyMatrix4(this.camera.matrixWorldInverse).z > d.size
      const outside = Math.max(Math.abs(d.x - this.width / 2) - this.width / 2, Math.abs(d.y - this.height / 2) - this.height / 2)
      return this.exists(d) && !behind && outside < d.pixels ? d.pixels : 0
    }
    const wanted = [...this.planets].map(([id, view]) => ({ view, size: id === focus ? Infinity : size(id) })).filter((w) => w.size > (w.view.isDetailed ? 90 : 190))
    const keep = new Set(wanted.sort((a, b) => b.size - a.size).slice(0, 3).map((w) => w.view))
    for (const view of this.planets.values()) if (!keep.has(view)) view.detail(false)
    keep.forEach((view) => view.detail(true)) // the one in focus first, as maps come one at a time
  }

  /** How much of the Sun's disc the camera can see, and the middle of the part that shows, in Sun radii from its centre. */
  private sunExposure(sun: Drawn, showing: Vector3): number {
    showing.set(0, 0, 0)
    if (!this.exists(sun)) return 0
    const to = W.subVectors(sun.rel, this.eye)
    const range = to.length()
    to.divideScalar(range)
    const size = sun.size / range
    let seen = 1
    for (const o of this.drawn) {
      if (o === sun || o.pixels < 1 || !this.exists(o)) continue
      V.subVectors(o.rel, this.eye)
      const r = V.length()
      if (r > range || V.dot(to) <= 0) continue
      const apart = Math.acos(clamp(V.dot(to) / r, -1, 1)), other = Math.asin(Math.min(1, o.size / r))
      const part = cover(apart / size, other / size)
      if (part.seen === 1) continue
      seen *= part.seen
      if (apart > 0) showing.add(V.divideScalar(r).subVectors(to, V).setLength(part.aside))
    }
    // off the edge of the frame there is nothing to glare
    const [dx, dy] = [Math.abs(sun.x / this.width - 0.5), Math.abs(sun.y / this.height - 0.5)]
    return seen * (1 - smoothstep(Math.max(dx, dy), 0.5, 0.75))
  }

  /** How much of the Sun a spacecraft sees past the planet it is passing. */
  private daylight(id: BodyId): number {
    const { position, passing } = this.world.get(id)
    if (!passing) return this.world.sunlight
    const sun = Math.asin(body('sun').radius / position.length()), range = passing.offset.length()
    // both seen from the spacecraft, looking back along its own position and its offset from the planet
    const apart = passing.offset.angleTo(position)
    return cover(apart / sun, Math.asin(Math.min(1, body(passing.planet).radius / range)) / sun).seen
  }
}

const [V, W] = [new Vector3(), new Vector3()]
