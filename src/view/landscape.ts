import { BufferAttribute, BufferGeometry, Color, DataTexture, Group, MathUtils, Matrix3, Matrix4, Mesh, Quaternion, RedFormat, RepeatWrapping, Vector3, Vector4, type WebGLRenderer } from 'three'
import { colorOf } from '../data/looks.ts'
import type { BodyId } from '../data/bodies.ts'
import { Heights, datum, groundKind } from '../sim/elevation.ts'
import { conditions } from '../sim/environment.ts'
import { hasGrid } from '../sim/site.ts'
import type { Surface } from '../sim/surface.ts'
import { AU } from '../sim/world.ts'
import type { Rig } from './camera.ts'
import type { PlanetView } from './planet.ts'
import type { Patch, Survey } from './ground.worker.ts'
import type { MapSurvey, Relief } from './topography.ts'
import groundFrag from './glsl/ground.frag?raw'
import { lightsAt, starColor } from './lighting.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'
import { UNITS_PER_AU } from './scale.ts'
import { stones } from './stones.ts'
import { fieldSites } from '../sim/expeditions.ts'
import { Expeditions } from './expeditions.ts'
import { ScoutView } from './scout.ts'
import { corer } from './corer.ts'
import { beacons } from './beacons.ts'
import { roverUniforms, roverView } from './rover.ts'
import { Weather } from './weather.ts'
import { Precipitation } from './precipitation.ts'
import { Downwash } from './downwash.ts'
import { Tracks } from './tracks.ts'
import lamps from './glsl/lamps.glsl?raw'

const units = UNITS_PER_AU / AU
const segments = 144, rings = 112
const { smoothstep } = MathUtils
const inverse = new Quaternion(), rotation = new Quaternion(), matrix = new Matrix4(), centre = new Vector3()
const origin = new Vector3(), eye = new Vector3()

async function load(id: BodyId, signal: AbortSignal) {
  const response = await fetch(import.meta.env.BASE_URL + 'data/' + id + '-heights.bin', { signal })
  if (!response.ok || !response.body) throw new Error('No height map for ' + id)
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  const data = await new Response(stream).arrayBuffer()
  return new Heights(new Int16Array(data))
}

function grid() {
  const triangles: number[] = []
  for (let j = 0; j < rings; j++) for (let i = 0; i < segments; i++) {
    const a = 1 + j * segments + i, b = 1 + j * segments + (i + 1) % segments
    triangles.push(j ? a - segments : 0, b, a)
    if (j) triangles.push(a - segments, b - segments, b)
  }
  const geo = new BufferGeometry()
  geo.setIndex(triangles)
  for (const name of ['position', 'normal']) geo.setAttribute(name, new BufferAttribute(new Float32Array((rings * segments + 1) * 3), 3))
  return geo
}

/** One moving patch in body coordinates, shared by both eyes. Keep the previous mesh while the worker builds the next one. */
export class Landscape {
  readonly root = new Group()
  readonly lamp = { uLampEye: { value: new Vector3() }, uLampAim: { value: new Vector3() }, uFlashlight: { value: false } }
  private readonly weather = new Weather()
  private readonly precipitation = new Precipitation()
  private readonly sky = this.weather.sky
  get hidesStars() {
    const u = this.weather.uniforms
    return this.root.visible && u.uAir.value > .997 && u.uSun.value.dot(u.uUp.value) > 0
  }
  private readonly tracks = new Tracks()
  private readonly ocean = { value: null as DataTexture | null }
  private readonly grid = new Mesh(grid(), paint({
    uniforms: {
      uAnchor: { value: new Vector3() }, uViewer: { value: new Vector3() }, uTile: { value: new Vector4() },
      ...this.weather.uniforms, ...this.lamp, ...roverUniforms(), ...this.tracks.uniforms, uTint: { value: new Color() },
      uIce: { value: false }, uVolcanic: { value: false }, uLava: { value: false },
      uShip: { value: new Vector3() }, uToHull: { value: new Matrix3() }, uShadow: { value: 0 }, uHullScale: { value: 1 },
      uHeadlights: { value: false }, uLandingLights: { value: false },
      uMap: { value: null }, uFade: { value: 0 },
      uOceanMap: this.ocean, uOcean: { value: 0 }, uWaveBlur: { value: 0 },
    },
    vertexShader: `
      varying vec3 vPosition, vNormal;
      uniform float uFade;
      void main() {
        vPosition = position;
        vNormal = normal;
        vec4 p = modelViewMatrix * vec4(position,1.);
        // During the handoff the old globe can sit above a valley. Keep its silhouette while the mesh fades in.
        p.xyz *= .52 + .48 * uFade;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: noiseGlsl + lamps + groundFrag, transparent: true, depthWrite: true,
  }))
  private readonly stones = stones(this.grid.material.uniforms)
  private readonly expeditions = new Expeditions(this.grid.material.uniforms)
  private readonly beacons = beacons(this.grid.material.uniforms)
  private scouts?: ScoutView
  private drill?: ReturnType<typeof corer>
  private buggy?: ReturnType<typeof roverView>
  get steeringColumn() { return this.buggy?.column }
  private readonly dust = new Downwash(this.grid.material.uniforms)
  private worker?: Worker
  private pending = false
  private request?: { id: BodyId; controller: AbortController; loading: boolean; heights?: Heights }
  private map?: Heights
  private patch?: Surface
  private readonly up = new Vector3()
  private readonly anchor = new Vector3()
  private altitude = Infinity
  private fade = 0

  constructor(private readonly renderer: WebGLRenderer) {
    this.grid.frustumCulled = false
    this.grid.renderOrder = -4
    this.root.add(this.grid, this.sky, this.weather.deck, this.precipitation.group, this.stones.mesh, this.stones.shadows, this.dust.mesh, this.beacons.mesh, this.expeditions.root)
    this.root.visible = false
  }

  /** One request at a time so a map never reads another world's grid or queues up stale zoom levels. */
  relief(ground: Surface, up: Vector3, span: number, done: (data: Relief) => void) {
    if (!this.worker || this.pending || this.patch !== ground || this.map !== ground.heights) return
    const { id, kind, name, radius, flattening, template } = ground.host.body
    this.pending = true
    this.worker.onmessage = ({ data }: MessageEvent<Relief>) => {
      this.pending = false
      done(data)
    }
    this.worker.postMessage({ body: { id, kind, name, radius, flattening, template }, up: up.toArray(), span } satisfies MapSurvey)
  }

  private survey(ground: Surface, at: Vector3, altitude: number) {
    if (this.pending) return
    const { body } = ground.host
    const same = this.patch === ground && this.map === ground.heights
    const shifted = this.up.distanceTo(at) * body.radius > Math.max(0.003, altitude * 0.13)
    if (same && !shifted && Math.abs(altitude - this.altitude) < Math.max(0.002, altitude * 0.45)) return
    this.worker ??= new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' })
    const heights = ground.heights
    const data: Survey = {
      body: { id: body.id, name: body.name, kind: body.kind, radius: body.radius, flattening: body.flattening, template: body.template },
      up: at.toArray(), altitude, rings, segments, samples: same ? undefined : heights?.samples ?? null,
    }
    this.pending = true
    this.worker.onmessage = ({ data: patch }: MessageEvent<Patch>) => {
      this.pending = false
      this.anchor.fromArray(patch.anchor)
      this.stones.update(patch.stones)
      if (!same) {
        this.ocean.value?.dispose()
        this.ocean.value = null
        if (patch.ocean) {
          const width = Math.sqrt(patch.ocean.length * 2)
          const mask = this.ocean.value = new DataTexture(patch.ocean, width, width / 2, RedFormat)
          mask.wrapS = RepeatWrapping
          mask.needsUpdate = true
        }
      }
      // Retain sub-centimetre texture detail without moving the strata each time we rebuild the mesh.
      const { x, y, z } = this.anchor
      this.grid.material.uniforms.uTile!.value.set(x * 1000 % 4096, y * 1000 % 4096, z * 1000 % 4096, this.anchor.length() * 2100 % (2 * Math.PI))
      this.up.fromArray(data.up)
      this.altitude = altitude
      this.patch = ground
      this.map = heights
      for (const name of ['position', 'normal'] as const) {
        const a = this.grid.geometry.getAttribute(name) as BufferAttribute
        a.array = patch[name]
        a.needsUpdate = true
      }
    }
    this.worker.postMessage(data)
  }

  /** Resume on the original terrain. Never substitute procedural relief beneath a parked ship. */
  async restoreMap(id: BodyId, controller = new AbortController()) {
    if (this.request?.id === id && this.request.heights) return this.request.heights
    const timeout = setTimeout(() => controller.abort(), 20000)
    try { return await load(id, controller.signal) }
    finally { clearTimeout(timeout) }
  }

  /** Fetch the destination during transfer. Only retain one extra grid and never delay a landing indefinitely. */
  private prepare(id: BodyId) {
    if (this.request?.id === id || !hasGrid(id)) return
    this.request?.controller.abort()
    const controller = new AbortController()
    const request: typeof this.request = { id, controller, loading: true }
    this.request = request
    const timeout = setTimeout(() => controller.abort(), 20000)
    void load(id, controller.signal).then((heights) => {
      request.heights = heights
    }).catch(() => { /* Keep procedural relief offline. */ }).finally(() => {
      request.loading = false
      clearTimeout(timeout)
    })
  }

  clear() {
    this.expeditions.clear()
    this.precipitation.clear()
    this.dust.clear()
    this.tracks.clear()
    this.ocean.value?.dispose()
    this.ocean.value = null
    this.worker?.terminate()
    this.request?.controller.abort()
    this.worker = this.request = this.patch = this.map = undefined
    this.fade = 0
    this.root.visible = this.pending = false
  }

  update(rig: Rig, planet: PlanetView | undefined, dt: number, clouds: boolean) {
    const { ship } = rig, ground = ship?.ground
    this.root.visible = false
    const plan = ship?.planner
    if (plan?.searching) {
      this.prepare(plan.host.body.id)
      if (!this.request?.loading) plan.mapped(this.request?.heights)
    }
    const landing = ship?.autopilot?.command === 'Land'
    if (ship && landing && !plan && !ship.site) this.prepare(ship.target.body.id)
    if (!ship || !ground || !planet) return
    if (ship.walker?.gallery) { planet.coverGround(); return }
    const { host } = ground, { body, spin } = host
    if (!plan && !landing && ground.height < body.radius && !ground.heights) this.prepare(body.id)
    ground.surveying = false
    // A slow connection must never raise the ground through a pilot on final approach.
    if (!ground.heights && ground.height > 35 && this.request?.id === body.id) {
      ground.surveying = this.request.loading
      if (this.request.heights) {
        ground.heights = this.request.heights
        ground.sample(ship)
      }
    }
    const ratio = ground.height / body.radius
    if (ratio > 0.25) { this.fade = 0; return }
    inverse.copy(spin).invert()
    eye.subVectors(rig.observer, host.position).applyQuaternion(inverse)
    centre.copy(eye).normalize()
    const altitude = Math.max(0.001, eye.length() - ground.radius(centre))
    this.survey(ground, centre, altitude)
    if (this.patch !== ground || ratio > 0.19) { this.fade = 0; return }
    this.root.visible = true
    this.fade = Math.min(1 - smoothstep(ratio, 0.09, 0.19), this.fade + 4 * dt)
    if (this.fade === 1) planet.coverGround()
    this.root.quaternion.copy(spin)
    this.root.scale.setScalar(units)
    origin.subVectors(this.anchor, eye)
    this.root.position.copy(origin).applyQuaternion(spin).multiplyScalar(units).add(rig.eye)
    const u = this.grid.material.uniforms
    u.uFade!.value = this.fade
    u.uAnchor!.value.copy(this.anchor)
    u.uViewer!.value.copy(origin).negate()
    u.uMap!.value = planet.groundMap
    // Catalogue Earth has its full ocean. Experiments can freeze or lose that inventory.
    u.uOcean!.value = body.id === 'earth' && this.ocean.value ? smoothstep(conditions(body)?.liquid ?? 2.6e6, 3e5, 2.6e6) : 0
    // Metres swept in a fixed 5 ms exposure. Frame-time jitter must not modulate the waves.
    u.uWaveBlur!.value = ship.paused || plan ? 0 : ground.lateral * 5
    u.uTint!.value.set(body.id === 'earth' ? 0x9d926e : colorOf(body.system ? body.template! : body.id)).multiplyScalar(0.62)
    const lamp = lightsAt(ship.world, ship.position)[0]
    const sun: Vector3 = u.uSun!.value
    if (lamp) {
      sun.subVectors(lamp.source.position, host.position)
      u.uSunSize!.value = lamp.radius / Math.max(1, sun.length())
      sun.normalize().applyQuaternion(inverse)
      starColor(lamp.kelvin, u.uLight!.value).multiplyScalar(lamp.intensity)
    } else {
      sun.copy(centre).negate()
      u.uSunSize!.value = 0
      u.uLight!.value.setScalar(0)
    }
    this.weather.update(ship, ground, centre, eye.length() - datum(body, centre), this.fade, dt, planet, clouds)
    // At altitude the bridge is enlarged for depth precision. Draw clouds beyond the hull even inside the deck.
    const deck = this.weather.deck
    deck.scale.setScalar(Math.max(deck.scale.x, 6 * rig.localKm))
    deck.position.copy(origin).negate()
    this.precipitation.update(ground, this.anchor, eye, u.uTime!.value, u.uStorm!.value, u.uFlash!.value, u.uLight!.value)
    if (this.sky.visible) this.sky.position.copy(origin).negate()
    const kind = groundKind(body.template ?? body.id)
    u.uIce!.value = kind === 'ice'
    u.uVolcanic!.value = kind === 'volcanic'
    u.uLava!.value = (body.template ?? body.id) === 'io'
    u.uHeadlights!.value = ship.headlights && !ship.systems.lost && ground.height < 0.6
    u.uLandingLights!.value = ship.landingLights && ship.gear && !ship.systems.lost && ground.height < 0.6
    if (!this.drill && ship.samples.field?.core.world === body.id) {
      this.drill = corer(u)
      this.root.add(this.drill.mesh)
    }
    this.drill?.update(ship.samples, ground, this.anchor)
    this.beacons.update(ground, ship.surfaceLog, this.anchor)
    this.expeditions.update(ground, this.anchor, fieldSites(body.id), ship.finds)
    const station = ship.scouting.at(ship.world, host)
    if (!this.scouts && (station || ship.walker?.scout)) {
      this.scouts = new ScoutView(u)
      this.root.add(this.scouts.root)
    }
    this.scouts?.update(ground, station, this.anchor)
    if (ground.rover && !this.buggy) {
      this.buggy = roverView(u, this.renderer)
      this.root.add(this.buggy.root)
    }
    u.uDeployed!.value = !!ground.rover
    u.uRoverLights!.value = !!ship.driving?.lights && !!ship.driving.charge
    u.uBraking!.value = !!ship.driving?.braking
    this.buggy?.update(ground.rover, this.anchor, dt)
    this.tracks.update(ground, eye, this.anchor, dt)
    this.dust.update(ship, ground, this.anchor, dt)
    u.uShadow!.value = 1 - smoothstep(ground.height, 0.07, 0.2)
    u.uHullScale!.value = ground.scale
    u.uShip!.value.subVectors(ship.position, host.position).applyQuaternion(inverse).sub(this.anchor)
    u.uToHull!.value.setFromMatrix4(matrix.makeRotationFromQuaternion(rotation.copy(ship.attitude).invert().multiply(spin)))
  }
}
