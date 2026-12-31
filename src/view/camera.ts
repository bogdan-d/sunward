import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { body, type Body, type BodyId } from '../data/bodies.ts'
import { ease } from '../ease.ts'
import { LOOKS } from '../data/looks.ts'
import { isHole, templateOf } from '../sim/experiment.ts'
import { AU, type World } from '../sim/world.ts'
import { LENS_RADIUS, Scale, UNITS_PER_AU } from './scale.ts'
import type { Ship } from '../sim/ship.ts'
import { lightsAt } from './lighting.ts'
import { level } from './seat.ts'
import { Roam, type Landmark } from './roam.ts'
import { SurveyCraft } from './survey.ts'

const { clamp, damp, lerp, smoothstep } = MathUtils
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)')
/** People who ask for less motion get a cut instead of a flight, and so does anyone with a headset on, whom flying would make sick. */
export const calm = {
  headset: false,
  get matches() {
    return this.headset || lessMotion.matches
  },
}
const TURN = 2 * Math.PI
const SUN = body('sun')
/** the scale at which nothing is real, to compare with */
const MODEL = new Scale()
const MAX_PITCH = 1.54
/** A survey ship is steered along the axes of the scene, so that it keeps its course while its nose comes round. */
const STILL = new Quaternion()
/** Vertical field of view, degrees. */
const FOV = 40
/** Radians the view turns for a drag across the height of the window: about half way round. */
export const DRAG = 2.9
/** Far enough to see the Voyagers and Eris. */
const FARTHEST_AU = 420

export interface Shot {
  yaw: number
  pitch: number
  /** drawn distance from the centre of the focus, scene units */
  reach: number
}

interface Flight {
  from: Vector3
  fromWidth: number
  start: Shot
  end: Shot
  t: number
  seconds: number
}

/** Which part of the window the text leaves free. */
export interface Room {
  /** how far to move the picture right and up to its middle, as shares of the window's height */
  right: number
  up: number
  /** how much further back to stand so that things fit */
  back: number
  /** where a second world is best seen */
  beside: 'left' | 'right' | 'above'
}

/** How much curvature a flight has: higher zooms out further on the way. */
const RHO = 1.35

/** Orbit a body, fly between worlds or steer freely. */
export class Rig {
  readonly camera = new PerspectiveCamera(FOV, 1, 1e-6, 1e7)
  panoramaFov = 0
  /** Orbit a point outside the solar model, in the encounter's own units. At the helm `craft` is the ship seen from behind, or null on the bridge. */
  local?: { pivot: Vector3; near: number; far: number; helm: boolean; craft?: SurveyCraft | null; orbit?(target: Vector3, eye: Vector3): void }
  /** what the camera looks at, in drawn coordinates; the origin everything is rendered relative to */
  readonly target = new Vector3()
  /** A point on the orbital plane picked by panning, independent of any moving body. */
  private pivot?: Vector3
  /** Headset pan as a fraction of viewing distance, relative to the moving focus. */
  private lateral = 0
  private readonly pair = new Vector3()
  /** Follow the midpoint of a close encounter or the centre of mass of a binary. */
  twin?: BodyId | { barycentre: BodyId }
  focus: BodyId = 'sun'
  roam: Roam | null = null
  ship: Ship | null = null
  /** camera position relative to the target */
  readonly eye = new Vector3()
  /** Pilot's eye in physical kilometres. In chase view it may be behind the ship. */
  readonly observer = new Vector3()
  readonly hullOffset = new Vector3()
  hullScale = 1
  localKm = 1
  /** seconds since the person last touched the camera */
  idle = 0
  room: Room = { right: 0, up: 0, back: 1, beside: 'left' }
  /** where the picture is on its way there */
  private readonly shift = { right: 0, up: 0 }
  /** set while looking at the focus from another body: the field of view in degrees, and how far it is turned away, in radians */
  telescope: { from: BodyId; fov: number; x: number; y: number; limb?: boolean } | null = null
  private readonly now: Shot = { yaw: 0.6, pitch: 0.42, reach: 400 }
  private readonly goal: Shot = { ...this.now }
  private readonly drift = { yaw: 0, pitch: 0 }
  private boostFov = 0
  private passageFraming = 0
  private flight: Flight | null = null
  recalled = false
  private held = false
  /** how much further back the shape of the window made us stand, last frame */
  private fitted: { id: BodyId; room: number; radius: number; evolving: boolean; shell?: number } | null = null
  /** the direction to a planet being passed, last frame */
  private bearing: { id: BodyId; yaw: number; pitch: number } | null = null

  constructor(private readonly world: World, private readonly scale: Scale, private readonly at: (id: BodyId) => Vector3) {}

  get pitch() {
    return this.now.pitch
  }

  get flying() {
    return this.flight !== null
  }

  get panned() {
    return !!this.pivot
  }

  get binaryPartner() {
    if (typeof this.twin !== 'object' || this.roam || this.ship || this.telescope) return
    const host = this.world.get(this.focus), other = this.world.get(this.twin.barycentre)
    if (host.exists && host.body.gm && other.exists && other.body.parent === this.focus && other.body.gm)
      return other.body.id
  }

  /** Drawn distance between camera and target. */
  get distance() {
    return this.eye.length()
  }

  /** On a tall screen the width sets how far back we need to stand to see all the orbits. */
  get farthest() {
    if (this.local) return this.local.far
    const system = this.scale.distance(SUN, FARTHEST_AU * AU)
    return Math.max(system, 8 * (this.fitted?.shell ?? 0)) / Math.min(1, this.camera.aspect)
  }

  // --- by hand ---

  /** Look down on the launch plane in the region already in view. */
  frameThrow() {
    const { yaw, pitch } = this.now
    // Repeated throws from an already clear view need no camera transition.
    if (this.focus === 'sun' && !this.roam && !this.flight && pitch >= 0.6) return this.grabPlane()
    const point = this.target.clone().setY(0)
    const reach = Math.max(this.distance, 4 * Math.abs(this.target.y), 2 * this.scale.radius(SUN))
    this.fly('sun', { yaw, pitch: Math.max(pitch, 0.72), reach }, 0.55)
    if (point.lengthSq()) this.pivot = point
  }

  /** Stop any pending turn or zoom so the grabbed point stays under the cursor. */
  grabPlane() {
    if (this.flight) {
      this.flight.t = 1
      this.update(0)
    }
    this.release(0, 0)
    Object.assign(this.goal, this.now)
  }

  pan(delta: Vector3) {
    this.touch()
    this.target.add(delta)
    this.pivot ??= new Vector3()
    this.pivot.copy(this.target)
  }

  slide(amount: number) {
    this.touch()
    this.lateral = clamp(this.lateral + amount, -.8, .8)
  }

  /** Keep this exact viewpoint, even halfway through a flight, and let go of the moving target. */
  detach(from: BodyId | null, drawn: readonly Landmark[]) {
    if (!this.distance) this.update(0)
    const shot = { ...this.now, reach: this.distance }
    if (this.local?.orbit) {
      // The shot includes the replay's heading as well as the user's turn.
      const { x, y, z } = this.eye
      shot.yaw = Math.atan2(x, z)
      shot.pitch = Math.atan2(y, Math.hypot(x, z))
    }
    this.place(this.focus, shot)
    this.release(0, 0)
    this.bearing = this.fitted = null
    this.roam = new Roam(this.target.clone().add(this.eye), from, this.world, drawn)
  }

  /** At the helm of a survey, sit on the bridge or look over the ship from behind. */
  seat(chase: boolean) {
    if (this.local) this.local.craft = chase ? new SurveyCraft(this.now.yaw, this.now.pitch) : null
  }

  /** Find the centre again without leaving our position. */
  faceCentre() {
    if (!this.roam) return
    const back = this.roam.position.clone().sub(this.local?.pivot ?? this.at(this.world.sandbox?.centreId ?? 'sun')).normalize()
    const turn = Math.atan2(back.x, back.z) - this.now.yaw
    this.goal.yaw = this.now.yaw + Math.atan2(Math.sin(turn), Math.cos(turn))
    this.goal.pitch = clamp(Math.asin(back.y), -MAX_PITCH, MAX_PITCH)
    if (!this.local?.craft) return
    this.local.craft.place(this.goal.yaw, this.goal.pitch)
    this.recalled = true // a headset goes dark for the turn
  }

  turn(dx: number, dy: number) {
    this.touch()
    if (this.telescope) {
      const t = this.telescope, share = (t.fov * MathUtils.DEG2RAD) / DRAG
      t.x = clamp(t.x + dx * share, -0.8, 0.8)
      t.y = clamp(t.y + dy * share, -0.8, 0.8)
      return
    }
    for (const s of this.flight ? [this.flight.start, this.flight.end] : [this.goal]) {
      s.yaw -= dx
      // In a ground panorama the horizon belongs to the viewer, not to the tabletop model.
      if (!(this.panoramaFov && calm.headset)) s.pitch = clamp(s.pitch + dy, -MAX_PITCH, MAX_PITCH)
    }
  }

  hold(on: boolean) {
    this.held = on
    if (on) this.drift.yaw = this.drift.pitch = 0
  }

  /** Let go with some speed (radians per second) and the view coasts to a stop. */
  release(yaw: number, pitch: number) {
    this.held = false
    this.drift.yaw = this.roam ? 0 : -yaw
    this.drift.pitch = this.roam || (this.panoramaFov && calm.headset) ? 0 : pitch
  }

  zoom(factor: number) {
    this.touch()
    if (this.roam) return this.roam.glide(factor)
    if (this.telescope) {
      this.telescope.fov = clamp(this.telescope.fov * factor, 0.0008, 50)
      return
    }
    const s = this.flight?.end ?? this.goal
    s.reach = this.within(s.reach * factor)
  }

  private within(reach: number) {
    if (this.local) return clamp(reach, this.local.near, this.local.far)
    return clamp(reach, this.nearest(this.focus), this.farthest)
  }

  /** Save a settled direction, not the live drag or the headset's tracking pose. */
  bookmark() {
    const { focus, telescope, roam, twin } = this
    return {
      focus, shot: { ...(this.flight?.end ?? this.now) }, twin, pivot: this.pivot?.toArray(), lateral: this.lateral,
      lens: telescope && { ...telescope },
      flight: roam && { at: roam.position.toArray(), speed: roam.speed, from: roam.from },
    }
  }

  recall(view: ReturnType<Rig['bookmark']>, landmarks: readonly Landmark[]) {
    this.recalled = true
    this.fitted = this.bearing = null
    this.place(view.focus, view.shot)
    if (view.pivot) this.pivot = new Vector3().fromArray(view.pivot)
    if (calm.headset) this.lateral = view.lateral ?? 0
    this.twin = view.twin
    this.telescope = view.lens && { ...view.lens }
    if (view.flight) {
      const { at, from, speed } = view.flight
      this.roam = new Roam(new Vector3().fromArray(at), from, this.world, landmarks)
      this.roam.speed = speed
    }
    this.release(0, 0)
    this.update(0)
  }

  /** Leave even a partly completed flight intact while visiting a different scene. */
  suspend() {
    const { focus, telescope, flight, twin, roam, bearing, fitted, panoramaFov, idle, pivot, lateral } = this
    const now = { ...this.now }, goal = { ...this.goal }, target = this.target.clone(), eye = this.eye.clone()
    const fov = this.camera.fov
    roam?.stop()
    this.telescope = this.roam = this.flight = null
    this.pivot = undefined
    this.lateral = 0
    this.release(0, 0)
    this.panoramaFov = 0
    return () => {
      Object.assign(this, { focus, telescope, flight, twin, roam, bearing, fitted, panoramaFov, idle, pivot, lateral })
      Object.assign(this.now, now)
      Object.assign(this.goal, goal)
      this.camera.fov = fov
      this.target.copy(target)
      this.eye.copy(eye)
      this.release(0, 0)
    }
  }

  /** Change how the scene is scaled without losing the view. */
  rescale(change: () => void, spanKm?: number) {
    if (this.roam) {
      this.now.reach *= this.roam.rescale(this.scale, change)
      this.goal.reach = this.now.reach
      return
    }
    const shots = this.flight ? [this.now, this.goal, this.flight.end] : [this.now, this.goal]
    // A wide shot of a local event must keep its outer edge in frame even at a planetary overview distance.
    if (spanKm) {
      const focus = this.world.get(this.focus).body
      const span = () => this.binaryPartner ? this.scale.radius(focus) : this.scale.distance(focus, spanKm)
      const old = span()
      change()
      const ratio = span() / old
      for (const shot of shots) shot.reach = this.within(shot.reach * ratio)
      return
    }
    if (this.fitted?.shell) {
      change()
      this.refit()
      return
    }
    const same = shots.map((s) => this.inModel(s.reach))
    const km = this.pivot && this.scale.km(SUN, this.pivot.length())
    change()
    if (this.pivot && km) this.pivot.setLength(this.scale.distance(SUN, km))
    shots.forEach((s, i) => (s.reach = this.within(this.fromModel(same[i]!))))
  }

  /**
   * How far to stand from the focus for the same view as from `reach` in the model. Close-ups keep the world's size
   * on screen. From further back the same moons stay in frame, and from further still the same planets.
   */
  private fromModel(reach: number): number {
    const { scale, world } = this
    const focus = world.get(this.focus).body, hub = world.get(focus.parent ?? focus.id).body, place = world.get(hub.id).position
    /** what `reach` takes in around something, when the focus is `km` away from its middle */
    const around = (centre: Body, km: number) => {
      const drawn = (s: Scale) => (km ? s.distance(centre, km) : 0)
      return Math.log(scale.distance(centre, MODEL.km(centre, drawn(MODEL) + reach)) - drawn(scale))
    }
    // Keep the star and the gas in frame as the scale changes. The hole itself is much smaller.
    const size = (s: Scale) => {
      if (focus.id !== world.sandbox?.holeId || !world.sandbox?.tide?.visible) return s.radius(focus)
      const gap = place.length()
      return Math.max(s.radius(SUN), gap ? s.distance(SUN, gap) / 2.5 : 0)
    }
    const radii = reach / size(MODEL), hubs = reach / MODEL.radius(hub)
    const far = lerp(around(hub, world.get(focus.id).position.distanceTo(place)), around(SUN, place.length()), smoothstep(Math.log(hubs), Math.log(12), Math.log(60)))
    return Math.exp(lerp(Math.log(radii * size(scale)), far, smoothstep(Math.log(radii), Math.log(9), Math.log(70))))
  }

  /** The other way round. */
  private inModel(reach: number): number {
    let [low, high] = [-25, 20]
    for (let i = 0; i < 50; i++) {
      const middle = (low + high) / 2
      if (this.fromModel(Math.exp(middle)) < reach) low = middle
      else high = middle
    }
    return Math.exp((low + high) / 2)
  }

  /** Rise or sink to a height above the orbit plane, radians. */
  tilt(pitch: number) {
    this.goal.pitch = pitch
  }

  /** Drift around the focus without counting as a touch. */
  coast(angle: number) {
    this.goal.yaw += angle
  }

  private touch() {
    this.idle = 0
  }

  // --- through a telescope ---

  /** Stand at the centre of one body and look at another. Without a field of view, the target fills a third of the frame. */
  lookFrom(from: BodyId, id: BodyId, fov?: number) {
    this.pivot = undefined
    this.roam = null
    this.flight = null
    this.focus = id
    const { rings } = LOOKS[templateOf(this.world.get(id).body)] ?? {}
    let across = 2 * (rings?.ice === 1 ? rings.span[1] : this.world.get(id).body.radius)
    if (isHole(this.world.get(id).body)) {
      // Frame what can be seen through the telescope, including the star and the returning gas.
      across = this.world.sandbox?.tide?.visible ? Math.max(3 * SUN.radius, this.world.get(id).position.length()) : 2 * LENS_RADIUS
    }
    const range = this.world.get(from).position.distanceTo(this.world.get(id).position)
    this.telescope = { from, fov: fov ? fov * this.roomFor(id) : clamp((across / range) * MathUtils.RAD2DEG * 2.6, 0.0008, 40), x: 0, y: 0 }
    this.camera.fov = this.telescope.fov
  }

  leaveTelescope() {
    this.telescope = null
    this.fitted = null
    this.camera.fov = FOV
    Object.assign(this.now, this.compose(this.focus))
    Object.assign(this.goal, this.now)
  }

  private nearest(id: BodyId) {
    const b = this.world.get(id).body
    if (isHole(b)) return (this.scale.radius(b) * 3) / Math.min(1, this.camera.aspect) // any closer and all is dark
    const air = LOOKS[templateOf(b)]?.air?.top ?? 0
    return this.scale.radius(b) * (LOOKS[templateOf(b)]?.shape ? 2.0 : 1.14 + air * 1.4)
  }

  // --- flights ---

  /** Fly to a body. */
  fly(id: BodyId, shot: Partial<Shot> = {}, seconds?: number, keepPitch = false) {
    this.pivot = undefined
    this.lateral = 0
    this.twin = undefined
    this.bearing = null
    this.roam = null
    this.refit() // the shot is meant for the window as it is now, so it must not be fitted to it again
    this.drift.yaw = this.drift.pitch = 0
    const end = { ...this.compose(id), ...shot }
    if (calm.headset && !keepPitch) end.pitch = level(end.pitch)
    // take the short way round
    end.yaw = this.now.yaw + (((((end.yaw - this.now.yaw) % TURN) + TURN * 1.5) % TURN) - Math.PI)
    const fromWidth = this.distance || this.now.reach
    const trip = zoomPath(fromWidth, end.reach, this.target.distanceTo(this.at(id)))
    this.focus = id
    this.flight = { from: this.target.clone(), fromWidth, start: { ...this.now }, end, t: 0, seconds: seconds ?? clamp(0.9 + trip.length * 0.42, 1.4, 5.2) }
  }

  /** Jump straight to a view, without flying. */
  place(id: BodyId, shot: Shot) {
    this.pivot = undefined
    this.lateral = 0
    this.twin = undefined
    this.roam = null
    this.flight = null
    this.focus = id
    Object.assign(this.now, shot)
    Object.assign(this.goal, shot)
  }

  /**
   * Choose where to stand on arrival: the terminator in view for depth, a moon's planet in the background,
   * rings seen from their sunlit side, and as little turning as possible. `beside` asks for another world in view,
   * `radii` for a certain distance.
   */
  compose(id: BodyId, { beside, radii, pole }: { beside?: BodyId; radii?: number; pole?: Vector3 } = {}): Shot {
    const b = this.world.get(id).body
    const s = this.world.get(id)
    const size = this.scale.radius(b)
    if (id === 'sun') return { yaw: this.now.yaw, pitch: 0.16, reach: size * 4.4 }
    const shell = this.scale.shell(b)
    if (shell) return { yaw: 0.6, pitch: 0.21, reach: 4.2 * shell.size * this.roomFor(id) }
    const tide = this.world.sandbox?.tide
    const gas = this.world.sandbox?.accreting(id)
    if (gas && gas.luminosity > 1e20) {
      const { disk } = gas
      const pole = new Vector3().fromArray(disk.pole)
      const eye = new Vector3().fromArray(disk.radial).cross(pole).addScaledVector(pole, 0.52).normalize()
      const fit = calm.headset ? 1 : Math.max(this.room.back, 1.24 / this.camera.aspect)
      return { yaw: Math.atan2(eye.x, eye.z), pitch: Math.asin(eye.y), reach: this.scale.diskRadius(b, gas) * (3.4 + 0.8 * gas.jet) * fit }
    }
    if (id === this.world.sandbox?.holeId && tide?.visible) {
      // Look across the line of approach and a little down onto the orbital plane.
      const eye = new Vector3().crossVectors(tide.pole, tide.radial).addScaledVector(tide.pole, 0.58).addScaledVector(tide.radial, -0.28).normalize()
      const radius = this.scale.radius(SUN), gap = s.position.length() ? this.scale.distance(SUN, s.position.length()) : 0
      const fit = calm.headset ? 1 : Math.max(this.room.back, 1.24 / this.camera.aspect)
      const reach = Math.max(radius * (4.6 + 2.4 * tide.spin), (gap + radius) * 2.4) * fit
      return { yaw: Math.atan2(eye.x, eye.z), pitch: Math.asin(eye.y), reach }
    }
    const key = lightsAt(this.world, s.position)[0]?.source.position
    const sun = (key ? key.clone().sub(s.position) : s.position.clone().negate()).normalize()
    // See both embryos side-on through a close encounter, even when model
    // scale has moved the drawn centres apart to keep the surfaces distinct.
    if (this.world.sandbox?.formation && b.kind === 'guest' && !radii && !beside && !pole) {
      const partner = this.world.states.find(other => other !== s && other.exists && other.body.kind === 'guest'
        && s.position.distanceTo(other.position) < 4 * (b.radius + other.body.radius))
      if (partner) {
        const pair = this.at(partner.body.id).clone().sub(this.at(id))
        const eye = new Vector3(pair.z, 0, -pair.x)
        if (eye.dot(sun) < 0) eye.negate()
        const reach = 3.2 * (pair.length() + this.scale.radius(partner.body)) * this.roomFor(id)
        return { yaw: Math.atan2(eye.x, eye.z), pitch: 0.26, reach }
      }
    }
    const look = LOOKS[templateOf(b)]
    const debris = this.world.sandbox?.ringAt(id)
    const ringed = hasBroadRings(templateOf(b))
    const north = pole ?? (debris ? new Vector3().fromArray(debris.ring.pole) : new Vector3(0, 1, 0).applyQuaternion(s.spin))
    const elevation = (debris || pole ? 0.42 : 0.30) * (Math.sign(sun.dot(north)) || 1)
    const host = beside ?? b.parent ?? s.passing?.planet
    const planet = host ? this.at(host).clone().sub(this.at(id)) : null
    const planetSize = planet ? this.scale.radius(this.world.get(host!).body) / planet.length() : 0
    planet?.normalize()
    let best = { score: -Infinity, yaw: 0, pitch: 0 }
    const dir = new Vector3(), right = new Vector3(), up = new Vector3()
    const above = this.room.beside === 'above'
    // a comet can pass right over or under a planet, and only a steep look has both in view
    const steepest = beside ? 1.3 : 0.6
    for (let pitch = -steepest; pitch <= steepest + 0.01; pitch += 0.1)
      for (let k = 0; k < 48; k++) {
        const yaw = (k / 48) * TURN
        direction(yaw, pitch, dir)
        const phase = Math.acos(clamp(dir.dot(sun), -1, 1))
        let score = -Math.abs(phase - 0.98) * 2.2 - Math.abs(pitch - 0.14) * 0.9
        score -= Math.abs(((yaw - this.now.yaw) % TURN + TURN * 1.5) % TURN - Math.PI) * 0.10
        if (ringed || debris || pole) score -= Math.abs(dir.dot(north) - elevation) * 5
        if (planet) {
          // the planet should sit next to the moon, not behind or in front of it
          const behind = Math.acos(clamp(-dir.dot(planet), -1, 1))
          const want = above ? clamp(0.06 + planetSize, 0.10, 0.8) : clamp(0.20 + planetSize * 1.15, 0.24, 0.5)
          score += (beside || s.passing ? 7 : 2.1) * Math.exp(-(((behind - want) / 0.16) ** 2)) * (beside ? 1 : clamp(planetSize * 12, 0, 1))
          if (Math.acos(clamp(dir.dot(planet), -1, 1)) < planetSize * 1.3) score -= 5
          // and on the side where no text covers it
          right.set(dir.z, 0, -dir.x).normalize()
          const x = planet.dot(right), y = planet.dot(up.crossVectors(dir, right))
          if (above) score -= 3 * smoothstep(-y, -0.05, 0.2) + 8 * Math.max(0, Math.abs(x) - 0.04)
          else score -= (beside || s.passing ? 2.5 : 0.7) * smoothstep(this.room.beside === 'left' ? x : -x, -0.05, 0.25)
          if (beside || s.passing) score -= 6 * Math.max(0, Math.abs(y - 0.04) - (above ? 0.5 : 0.12))
        }
        if (score > best.score) best = { score, yaw, pitch }
      }
    const fit = ringed || b.remnant || this.world.sandbox?.stretch.has(id) ? 8.2 : look?.shape || b.kind === 'craft' ? 5.5 : 4.3
    const reach = radii ? size * radii : this.world.glows(id) ? 9 : size * Math.max(fit, debris ? 3.4 * Math.max(debris.outer, debris.ring.radius + debris.ring.width) / b.radius : 0)
    return { yaw: best.yaw, pitch: best.pitch, reach: reach * this.roomFor(id) }
  }

  /** How much further back to stand so that a world, with its rings, fits on a narrow screen. */
  private roomFor(id: BodyId) {
    if (calm.headset) return 1 // there is room all around
    const ringed = hasBroadRings(templateOf(this.world.get(id).body)) || this.world.sandbox?.rings.some((r) => r.host === id)
    return Math.max(this.room.back, (ringed ? 1.5 : 0.95) / this.camera.aspect)
  }

  /** When the window changes shape, as when a phone is turned, keep the world as large as it was in the room there is. */
  private refit() {
    const room = this.roomFor(this.focus), last = this.fitted
    if (last?.id === this.focus && last.room !== room)
      for (const s of this.flight ? [this.now, this.goal, this.flight.end] : [this.now, this.goal]) s.reach = this.within((s.reach * room) / last.room)
    const b = this.world.get(this.focus).body
    const shell = this.scale.shell(b)?.size
    if (shell && last?.id === this.focus && last.shell !== shell) {
      for (const shot of this.flight ? [this.flight.end] : [this.now, this.goal])
        shot.reach = last.shell ? Math.max(this.nearest(this.focus), shot.reach * shell / last.shell) : 4.2 * shell * room
    }
    // Keep an evolving star in frame without pulling an overview down to the surface.
    if (!shell && last?.id === this.focus && last.radius !== b.radius && (b.stellar || last.evolving)) {
      const size = this.scale.radius(b)
      const factor = (b.radius / last.radius) ** (0.5 + 0.5 * this.scale.realism)
      for (const shot of this.flight ? [this.flight.end] : [this.now, this.goal]) {
        shot.reach = shot.reach * factor < 14 * size ? this.within(shot.reach * factor) : Math.max(shot.reach, 14 * size)
      }
    }
    this.fitted = { id: this.focus, room, radius: b.radius, evolving: !!b.stellar, shell }
  }

  /** Stand between the Sun and a body, a little to one side, where shadows falling on it can be seen. */
  sunward(id: BodyId, radii = 4.1, aside = 0.16): Shot {
    const sun = this.world.get(id).position.clone().negate().normalize()
    return { yaw: Math.atan2(sun.x, sun.z) + aside, pitch: clamp(Math.asin(sun.y) + 0.12, -MAX_PITCH, MAX_PITCH), reach: this.scale.radius(this.world.get(id).body) * radii * this.roomFor(id) }
  }

  // --- every frame ---

  /** Frame both bodies during a disruption, returning to the hole itself when someone zooms in. */
  private aimPoint(reach: number) {
    if (this.local) return this.local.pivot
    if (this.pivot) return this.pivot
    const at = this.at(this.focus)
    const second = typeof this.twin === 'string' ? this.twin : this.twin?.barycentre
    if (second && this.world.get(second).exists) {
      const other = this.at(second), gap = at.distanceTo(other)
      const a = this.world.get(this.focus).body.gm, b = this.world.get(second).body.gm
      const share = typeof this.twin === 'object' && a && b ? b / (a + b) : .5
      return this.pair.copy(at).lerp(other, share * smoothstep(reach, 0.36 * gap, 1.15 * gap))
    }
    const tide = this.world.sandbox?.tide
    if (this.focus !== this.world.sandbox?.holeId || !tide?.pull) return at
    const share = 0.39 * smoothstep(tide.pull, 0, 0.007) * smoothstep(reach / this.scale.radius(SUN), 2, 5)
    return this.pair.copy(at).lerp(this.at('sun'), share)
  }

  update(dt: number, view = this.camera.quaternion) {
    const { ship, camera } = this
    if (!calm.headset) this.lateral = 0
    if (ship) {
      // Keep the near plane useful for distant rings on headsets with fixed-point
      // depth. Close to a surface, bring the bridge down to its true scale.
      const { walker, ground } = ship
      const traffic = ship.trafficRange
      // Bring the chase model and its gun mounts to the same scale as nearby targets.
      const lock = ship.interior?.deck === 'Airlock'
      const km = this.localKm = walker || lock ? 0.001 : clamp(Math.min(ship.clearance - 0.18, traffic - 0.5) / 10, 0.001, ship.weapons.armed ? 0.04 : 1)
      const metre = km * UNITS_PER_AU / AU
      this.eye.set(0, 0, metre).applyQuaternion(ship.view)
      this.observer.copy(walker?.position ?? ship.position)
      if (ship.interior) {
        this.pair.copy(ship.interior.position)
        ship.interior.station.observer(this.pair)
        this.observer.addScaledVector(this.pair.applyQuaternion(ship.attitude), .001)
      }
      if (ship.external || walker) {
        const width = calm.headset ? 1 : Math.min(1, camera.aspect)
        this.hullScale = Math.max(ship.hullMetres * 0.001 / km, 0.78 * width)
        if (walker) this.hullOffset.subVectors(ship.position, this.observer).applyQuaternion(ship.view.clone().invert()).divideScalar(km)
        else {
          const d = ship.viewDistance * this.hullScale / (0.78 * width)
          // Lower the hull in frame near the opening. The route can stay open all the way to touchdown.
          const gate = ship.wormhole
          const near = gate && (gate.active || this.pair.subVectors(gate.near.host.position, ship.position)
            .add(gate.near.offset).lengthSq() < (8 * gate.near.radius) ** 2)
          this.passageFraming = damp(this.passageFraming, near ? 1 : 0, 5, dt)
          // A headset looks level over the top of the ship, with the way ahead clear.
          this.hullOffset.set(0, (ship.chase ? -.3 : lerp(-.09, -.25, this.passageFraming)) * d, -d)
          const gap = Math.min(ground?.height ?? Infinity, traffic)
          if (gap < 0.6 || ship.weapons.armed) {
            // Ease from the distant chase model to an actual 60 m ship, then keep the lens above the ground.
            this.pair.copy(this.hullOffset).applyQuaternion(ship.view).multiplyScalar(-km * (ship.weapons.armed ? 1 : 1 - smoothstep(gap, 0.36, 0.6)))
            const lift = ground ? Math.max(0, -ground.height - ground.stand * 0.4 - this.pair.dot(ground.up)) : 0
            this.observer.add(this.pair)
            if (lift && ground) {
              this.observer.addScaledVector(ground.up, lift)
              this.hullOffset.addScaledVector(this.pair.copy(ground.up).applyQuaternion(ship.view.clone().invert()), -lift / km)
            }
          }
        }
      }
      // At contact leave the bridge above ground while the simulated ship is on the surface.
      if (ship.impact) this.observer.addScaledVector(this.pair.subVectors(ship.position, ship.impact.position).normalize(), 20 * km)
      this.target.copy(this.observer).multiplyScalar(UNITS_PER_AU / AU).sub(this.eye)
      camera.position.copy(this.eye)
      camera.quaternion.copy(ship.view)
      // Retain enough horizontal room for the buggy or a close pair of stars in portrait.
      const wide = walker || (!ship.external && !ship.interior && this.world.sandbox?.binary)
      const lens = wide ? clamp(0.5 / camera.aspect, Math.tan(34 * Math.PI / 180), 1.12) : 0
      this.boostFov = calm.matches || !ship.arcade.active ? 0 : damp(this.boostFov, ship.arcade.dodging || ship.boost ? 5 : 0, 9, dt)
      camera.fov = wide ? 360 / Math.PI * Math.atan(lens / (walker?.magnification ?? 1)) : 68 + this.boostFov
      camera.near = metre * 0.05
      camera.clearViewOffset()
      camera.updateMatrixWorld()
      return
    }
    this.idle += dt
    if (this.telescope) return this.updateTelescope()
    camera.fov = this.local?.helm ? 68 : this.panoramaFov || FOV
    if (!this.roam && !this.local) {
      this.refit()
      if (!calm.headset) this.followFlyby() // or the whole sky would turn around them
    }
    const { now, goal } = this
    let width: number
    if (this.flight) {
      const f = this.flight
      f.t = calm.matches ? 1 : Math.min(f.t + dt / f.seconds, 1)
      const eased = ease(f.t)
      const to = this.aimPoint(f.end.reach)
      const [along, w] = zoomPath(f.fromWidth, f.end.reach, f.from.distanceTo(to)).at(eased)
      this.target.lerpVectors(f.from, to, along)
      width = w
      // arrive facing the right way a little before the zoom ends
      const swing = 1 - (1 - eased) ** 1.6
      now.yaw = f.start.yaw + (f.end.yaw - f.start.yaw) * swing
      now.pitch = f.start.pitch + (f.end.pitch - f.start.pitch) * swing
      if (f.t === 1) {
        now.reach = f.end.reach
        Object.assign(goal, now)
        this.flight = null
      }
    } else {
      if (!this.held) {
        goal.yaw += this.drift.yaw * dt
        goal.pitch = clamp(goal.pitch + this.drift.pitch * dt, -MAX_PITCH, MAX_PITCH)
        this.drift.yaw = damp(this.drift.yaw, 0, 2.6, dt)
        this.drift.pitch = damp(this.drift.pitch, 0, 3.4, dt)
      }
      const quick = calm.headset ? 40 : 14 // what is held in a hand must not lag behind it
      now.yaw = damp(now.yaw, goal.yaw, quick, dt)
      now.pitch = damp(now.pitch, goal.pitch, quick, dt)
      const craft = this.local?.craft
      if (craft) {
        if (this.recalled) craft.place(now.yaw, now.pitch)
        craft.step(dt)
        const back = this.pair.set(0, 0, 1).applyQuaternion(craft.tail.attitude)
        now.yaw = goal.yaw = Math.atan2(back.x, back.z)
        now.pitch = goal.pitch = Math.asin(clamp(back.y, -1, 1))
      }
      if (this.roam) {
        const gap = this.roam.move(dt, craft ? STILL : view, this.farthest, calm.headset)
        if (this.local) this.roam.position.clampLength(0, this.local.far)
        // Keep the headset's scale steady until the nearest surface is outside arm's reach.
        now.reach = goal.reach = clamp(now.reach, gap, 2 * gap)
      } else {
        now.reach = Math.exp(damp(Math.log(now.reach), Math.log(goal.reach), 7, dt))
        this.target.copy(this.aimPoint(now.reach))
      }
      width = now.reach
    }
    direction(now.yaw, now.pitch, this.eye).multiplyScalar(width)
    // Keep the floating origin ahead of us for rendering precision. Turning leaves our position fixed.
    if (this.roam) this.target.subVectors(this.roam.position, this.eye)
    else this.local?.orbit?.(this.target, this.eye)
    if (this.lateral) {
      const right = this.pair.set(this.eye.z, 0, -this.eye.x).normalize()
      this.target.addScaledVector(right, this.lateral * this.distance)
    }
    this.aim(camera)
  }

  /** While a spacecraft swings past a planet, turn with it, so that the planet stays in the picture. */
  private followFlyby() {
    const pass = this.world.get(this.focus).passing
    const away = pass && this.at(this.focus).clone().sub(this.at(pass.planet))
    const from = away && { id: this.focus, yaw: Math.atan2(away.x, away.z), pitch: Math.asin(away.y / away.length()) }
    if (from && this.bearing?.id === from.id) {
      const yaw = MathUtils.euclideanModulo(from.yaw - this.bearing.yaw + Math.PI, TURN) - Math.PI, pitch = from.pitch - this.bearing.pitch
      for (const s of this.flight ? [this.flight.end, this.goal] : [this.goal]) {
        s.yaw += yaw
        s.pitch = clamp(s.pitch + pitch, -MAX_PITCH, MAX_PITCH)
      }
    }
    this.bearing = from
  }

  private updateTelescope() {
    const { from, fov, x, y, limb } = this.telescope!
    this.target.copy(this.at(this.focus))
    this.eye.subVectors(this.at(from), this.target)
    this.camera.fov = damp(this.camera.fov, fov, 9, 1 / 60)
    // Keep a flyby centred on the changing limb, with manual panning relative to it.
    const target = this.world.get(this.focus)
    const angle = limb ? Math.asin(Math.min(1, target.body.radius / target.position.distanceTo(this.world.get(from).position))) : 0
    this.aim(this.camera, x - angle, y)
  }

  private aim(camera: PerspectiveCamera, x = 0, y = 0) {
    const { shift, room } = this
    shift.right = damp(shift.right, room.right, 5, 1 / 60)
    shift.up = damp(shift.up, room.up, 5, 1 / 60)
    if (!this.local?.helm && Math.abs(shift.right) + shift.up > 0.001) camera.setViewOffset(camera.aspect, 1, -shift.right, shift.up, camera.aspect, 1)
    else camera.clearViewOffset()
    camera.position.copy(this.eye)
    camera.up.set(0, 1, 0)
    camera.lookAt(0, 0, 0)
    camera.rotateY(x)
    camera.rotateX(y)
    camera.near = this.eye.length() * 1e-4
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
}

/** Rings that belong in the picture as much as the planet does. */
const hasBroadRings = (id: BodyId) => (LOOKS[id]?.rings?.ice ?? 0) > 0.6 && id !== 'haumea'

export const direction = (yaw: number, pitch: number, out: Vector3) =>
  out.set(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw))

/**
 * The smoothest way to pan and zoom between two views, from van Wijk and Nuij's "Smooth and efficient
 * zooming and panning": pull back until both places fit, travel, close in.
 * `at` returns the share of the way covered and the viewing distance.
 */
function zoomPath(w0: number, w1: number, distance: number) {
  if (distance < 1e-6 * Math.min(w0, w1)) {
    const length = Math.abs(Math.log(w1 / w0)) / RHO
    return { length, at: (s: number): [number, number] => [s, w0 * (w1 / w0) ** s] }
  }
  const r2 = RHO * RHO, d2 = distance * distance
  const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * d2) / (2 * w0 * r2 * distance)
  const b1 = (w1 * w1 - w0 * w0 - r2 * r2 * d2) / (2 * w1 * r2 * distance)
  const [r, end] = [-Math.asinh(b0), -Math.asinh(b1)]
  const length = (end - r) / RHO
  return {
    length,
    at: (s: number): [number, number] => {
      const x = RHO * s * length + r
      return [((w0 / r2) * (Math.cosh(r) * Math.tanh(x) - Math.sinh(r))) / distance, (w0 * Math.cosh(r)) / Math.cosh(x)]
    },
  }
}
