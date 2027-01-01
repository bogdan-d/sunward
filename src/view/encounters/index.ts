import { Group, Quaternion, Scene, SRGBColorSpace, Vector3 } from 'three'
import type { Encounter, EncounterId } from '../../data/encounters.ts'
import { Playback } from '../../sim/encounter.ts'
import { Board, EMBER, INK, SOFT } from '../../ui/board.ts'
import { bridge, cruiser, exhaust } from '../hull.ts'
import { QUEST } from '../headset.ts'
import { order } from '../loader.ts'
import { blend, develops, disposeModel } from '../paint.ts'
import type { Landmark } from '../roam.ts'
import type { Stage } from '../stage.ts'
import { galaxyCore } from '../../sim/galaxy.ts'
import { collision } from './galaxy.ts'
import { galacticAge } from './settlement.ts'
import { dying, nursery } from './nebula.ts'
import { heart } from './dark.ts'
import { dance, lighthouse, magnetar } from './neutron.ts'
import { orphan } from './orphan.ts'

export type SceneSpec = Omit<Encounter, 'id'> & { id: EncounterId | 'impact-replay' }

/** Where a civilisation is on the Kardashev scale, how far through its story from 0 to 1, and how much light it has put out. */
export interface Standing { type: number; level: number; dark: number }

export interface Model {
  group: Group
  choose?(index: number): void
  /** Compose with the user's orbit and return the distance to the nearest surface. */
  orbit?(view: number, seconds: number, pivot: Vector3, back: Vector3, width: number, headset: boolean): number
  /** Where the thing in view is now, if it moves. Also what a ship turns to face. */
  centre?(view: number, seconds: number, out: Vector3): void
  update(seconds: number, eye: Vector3, headset: boolean): void
  reading(seconds: number, eye: Vector3): string
  /** The civilisation in view, for its music */
  standing?(seconds: number): Standing
  landmarks?: Landmark[]
  dispose?(): void
}

export async function prepare(id: EncounterId): Promise<() => Model> {
  switch (id) {
    case 'nursery': return nursery
    case 'dying': return dying
    case 'collision': {
      const saved = await order({ kind: 'galaxy', count: QUEST ? 6144 : 16384, url: '' })
      return () => collision(saved)
    }
    case 'galactic-age': {
      const data = await order({ kind: 'settlement', count: QUEST ? 6144 : 16384, url: '' })
      return () => galacticAge(data)
    }
    case 'heart': {
      const rays = await order({ kind: 'rays', url: '' })
      return () => heart(rays)
    }
    case 'orphan': return orphan
    case 'lighthouse': return lighthouse
    case 'magnetar': return magnetar
    case 'dance': return dance
  }
}

const inverse = new Quaternion()

class SurveyBridge {
  readonly root = new Group()
  private readonly helm = bridge()
  private hull?: { ship: ReturnType<typeof cruiser>; jets: ReturnType<typeof exhaust> }
  private readonly strip: Board
  private elapsed = 1

  constructor(stage: Stage) {
    const strip = this.strip = new Board(stage.renderer, 1440, 162, 1.92)
    const { mesh } = strip
    mesh.material.map!.colorSpace = SRGBColorSpace
    mesh.material.onBeforeCompile = develops
    mesh.material.transparent = false
    mesh.material.depthTest = mesh.material.depthWrite = true
    this.root.add(this.helm, mesh)
    this.helm.material.uniforms.sun!.value.set(.64,.45,-.62)
    this.helm.material.uniforms.tintSun!.value.setRGB(.37,.54,.79)
  }

  update(stage: Stage, visit: EncounterView, dt: number) {
    const { rig, headset } = stage, { strip, root } = this
    const vr = headset.on
    if (vr) {
      root.position.copy(headset.seat.home.position)
      root.quaternion.copy(headset.seat.home.quaternion)
      root.scale.copy(headset.seat.home.scale)
    } else {
      root.position.copy(rig.eye)
      root.quaternion.copy(rig.camera.quaternion)
      root.scale.setScalar(rig.distance * .01)
    }
    const thrust = rig.roam!.input.length(), { craft } = visit.local
    this.helm.visible = !craft
    // The same places as aboard the ship in the solar system.
    if (craft) strip.mesh.position.set(0,-.72,-.94)
    else strip.mesh.position.set(0,-.529,-.989)
    strip.mesh.rotation.x = craft ? -.6 : .37
    if (craft && !this.hull) {
      const ship = cruiser(), jets = exhaust()
      blend(jets.material, true)
      ship.position.set(0,-.96,-3.2)
      ship.scale.setScalar(.78)
      ship.material.uniforms.tintSun!.value.setRGB(.74,.8,.9)
      ship.add(jets)
      root.add(ship)
      this.hull = { ship, jets }
    }
    if (this.hull) {
      const { ship, jets } = this.hull, u = ship.material.uniforms
      ship.visible = !!craft
      if (craft) {
        ship.quaternion.copy(craft.tail.attitude).invert().multiply(craft.hull)
        // Light it from over the pilot's shoulder, wherever the scene itself is bright.
        u.sun!.value.set(.5,.7,.51).applyQuaternion(inverse.copy(ship.quaternion).invert())
        u.power!.value = thrust
        u.time!.value = jets.material.uniforms.time!.value += dt
        jets.visible = thrust > .02
        jets.scale.z = .09 + Math.min(1, thrust) * .62
        jets.material.uniforms.power!.value = Math.min(1, thrust)
      }
    }
    this.helm.material.uniforms.power!.value = thrust
    this.helm.material.uniforms.time!.value = visit.clock.seconds
    if ((this.elapsed += dt) < .24) return
    this.elapsed = 0
    const [first, second, third] = visit.reading().split('\n')
    const pace = rig.roam!.speed + '×'
    // On a phone the local clock occupies the strip, with the readout next to the controls.
    strip.mesh.visible = vr || (innerWidth > 860 && innerHeight > 520)
    if (!strip.mesh.visible) return
    const compact = !vr && rig.camera.aspect < 1.4
    const map = strip.mesh.material.map!
    map.offset.x = compact ? .234 : 0
    map.repeat.x = 1 - map.offset.x * 2
    strip.mesh.scale.setScalar(visit.local.craft ? .5 : 1)
    if (compact) strip.mesh.scale.x = .54
    strip.write([first,second,third,pace,compact,visit.clock.status].join('|'), () => {
      const centre = 720
      strip.ink.textAlign = 'center'
      strip.line(visit.spec.title,centre,48,44,INK,600)
      strip.line(second ?? first!,centre,108,36,EMBER,600)
      if (!compact) {
        strip.line('Asteria   /   Survey',209,48,34,SOFT,380)
        strip.line(first!,209,108,31,INK,380)
        strip.line('Flight   ' + pace,1232,48,34,SOFT,360)
        strip.line(third ?? visit.clock.status,1232,108,31,INK,360)
      }
      strip.ground(1440,162,12)
    })
  }
}

/** A local coordinate system and transport clock. The solar model remains exactly where it was. */
export class EncounterView {
  readonly scene = new Scene()
  readonly clock: Playback
  readonly eye = new Vector3()
  readonly local: NonNullable<Stage['rig']['local']> = { pivot: new Vector3(), near: .08, far: 400, helm: false }
  radius: number
  private readonly restore: () => void
  private readonly landmarks: Landmark[]
  private readonly docks: { restore: () => void; seconds: number; paused: boolean; rate: number }[] = []
  private cabin?: SurveyBridge
  view = 0
  choice = 0
  infrared = false
  cut = true

  constructor(private readonly stage: Stage, readonly spec: SceneSpec, private readonly model: Model) {
    this.clock = new Playback(spec.duration, spec.loop)
    this.landmarks = model.landmarks ?? [{ at: new Vector3(), size: spec.radius, pace: spec.radius ? undefined : 2 }]
    this.scene.add(model.group)
    this.restore = stage.rig.suspend()
    this.radius = spec.radius
    const { orbit } = model
    if (orbit) this.local.orbit = (pivot, back) => {
      const { camera, room } = stage.rig
      const gap = orbit(this.view, this.clock.seconds, pivot, back, camera.aspect - 2 * Math.abs(room.right), stage.headset.on)
      this.local.pivot.copy(pivot)
      this.radius = Math.max(0, back.length() - gap)
    }
    stage.rig.local = this.local
    this.frame(0)
  }

  choose(index = 0) {
    if (!this.spec.choices?.[index] || !this.model.choose) return
    this.model.choose(index)
    this.choice = index
  }

  frame(view: number) {
    this.docks.length = 0
    this.view = view
    const { rig, headset } = this.stage, { local } = this
    const [,eye,pivot,framing] = this.spec.views[view]!
    if (pivot === 'primary') galaxyCore(this.clock.seconds, false, local.pivot)
    else local.pivot.fromArray(pivot ?? [0,0,0])
    local.near = Math.max(.05,1.08 * this.spec.radius)
    local.helm = false
    local.craft = undefined
    const back = this.eye.fromArray(eye)
    if (pivot !== 'primary') back.sub(local.pivot)
    // Wide systems need more horizontal room, especially beside the guide on a tablet.
    const span = this.spec.id === 'collision' || this.spec.id === 'galactic-age' ? 1.55 : this.spec.id === 'heart' ? 1.23 : 1
    const width = rig.camera.aspect - (innerWidth > 860 || innerHeight <= 520 ? 300 / innerHeight : 0)
    const fit = framing === 'fixed' ? 1 : headset.on ? .82 : Math.max(1, Math.min(5, span / Math.max(.25,width)))
    const reach = Math.max(local.near, back.length() * fit)
    back.normalize()
    rig.place(rig.focus, { yaw: Math.atan2(back.x, back.z), pitch: Math.asin(back.y), reach })
    rig.release(0,0)
    rig.update(0)
    this.eye.addVectors(rig.eye,rig.target)
    this.cut = true
  }

  /** Fly in the same frame and direction. Return to the observation with its clock untouched. */
  fly(helm: boolean) {
    const { rig } = this.stage
    // A pilot can board at a point reached in free flight, then disembark there.
    if (this.local.helm || (!helm && rig.roam)) {
      const { restore, ...time } = this.docks.pop()!
      restore()
      Object.assign(this.clock, time)
      this.local.helm = false
      this.local.craft = undefined
      this.cut = true
      return
    }
    const { seconds, paused, rate } = this.clock
    this.docks.push({ restore: rig.suspend(), seconds, paused, rate })
    this.local.helm = helm
    rig.detach(null, this.landmarks)
    this.cut = true
  }

  /** On the bridge or behind the ship. */
  seat(chase: boolean) {
    this.stage.rig.seat(chase)
    this.cut = true
  }

  tick(dt: number) {
    this.clock.tick(dt)
    if (this.spec.views[this.view]![2] === 'primary') galaxyCore(this.clock.seconds, false, this.local.pivot)
    this.model.centre?.(this.view, this.clock.seconds, this.local.pivot)
  }

  reading() { return this.model.reading(this.clock.seconds, this.eye) }
  get standing() { return this.model.standing?.(this.clock.seconds) }

  recall(view: number, seconds: number, rate: number, camera: ReturnType<Stage['rig']['bookmark']>, helm: boolean) {
    this.clock.seek(seconds)
    this.clock.rate = rate
    this.frame(view)
    if (camera.flight) this.fly(helm)
    this.stage.rig.recall(camera, this.landmarks)
  }

  update(dt: number) {
    const { rig, headset, sky } = this.stage
    this.cut = false
    this.eye.addVectors(rig.target, headset.on ? headset.eye : rig.eye)
    this.model.group.position.copy(rig.target).negate()
    this.model.update(this.clock.seconds, this.eye, headset.on)
    if (this.spec.id === 'heart') sky.lens.value.set(-rig.target.x,-rig.target.y,-rig.target.z, this.choice === 2 ? 0 : Math.sqrt(2 * this.eye.length()))
    if (this.local.helm && !this.cabin) {
      this.cabin = new SurveyBridge(this.stage)
      this.scene.add(this.cabin.root)
    }
    if (this.cabin) {
      this.cabin.root.visible = this.local.helm
      if (this.local.helm) this.cabin.update(this.stage,this,dt)
    }
  }

  close() {
    this.stage.rig.local = undefined
    this.restore()
    this.model.dispose?.()
    // The shared sky and headset have already gone back to the solar scene.
    disposeModel(this.scene)
  }
}
