import { BufferAttribute, BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Matrix3, Matrix4, Mesh, PlaneGeometry, Vector3, Vector4, type IUniform } from 'three'
import { body } from '../data/bodies.ts'
import { AU, type State } from '../sim/world.ts'
import type { SolarTide } from '../sim/sandbox.ts'
import { SOLAR_TEMPERATURE, starTemperature } from '../sim/thermal.ts'
import { starColor } from './lighting.ts'
import cutGlsl from './glsl/cut.glsl?raw'
import coronaFrag from './glsl/corona.frag?raw'
import coronaVert from './glsl/corona.vert?raw'
import glareFrag from './glsl/glare.frag?raw'
import loopFrag from './glsl/loop.frag?raw'
import loopVert from './glsl/loop.vert?raw'
import sunFrag from './glsl/sun.frag?raw'
import sunVert from './glsl/sun.vert?raw'
import { ROUND } from './ball.ts'
import { trackEye } from './eye.ts'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { additive, paint } from './paint.ts'

const REGIONS = 7
/** How far the corona is drawn, in radii of the star. */
const EXTENT = 7
/** Radius of the glare around it, as a share of its distance from the eye. */
const GLARE = 0.42

const SUN_RADIUS = body('sun').radius

/** Repeatable random numbers, so the Sun has the same face every time. */
function randoms(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class SunView {
  readonly group = new Group()
  /** 0 to 1: how much of the disc the camera can see past other bodies */
  exposed = 1
  /** how much light a swarm around it lets out to the camera */
  unveiled = 1
  /** where its light seems to come from when something covers part of it, in radii from the centre */
  readonly showing = new Vector3()
  private readonly eye = new Vector3()
  private readonly spin = new Matrix3()
  private readonly tide = new Vector4(0, 0, 0, 0)
  private readonly across = new Vector3()
  private readonly core = { value: 1 }
  private readonly compact = { value: 0 }
  private readonly dim = { value: 0 }
  private readonly white = { value: 0 }
  private readonly face = { value: new Vector4(1, 1, 1, 0) }
  private readonly strength = { value: 1 }
  private readonly halo = new Color()
  private readonly surface: Mesh
  private readonly corona: Mesh
  private readonly loops: Mesh
  readonly glare: Mesh<PlaneGeometry, ReturnType<typeof paint>>

  /** how far the star has been cut open, 0 to 1 */
  readonly cut: IUniform<number> = { value: 0 }

  constructor(time: IUniform<number>, cutaway: Record<string, IUniform>, private readonly tint = new Color(1, 1, 1)) {
    const random = randoms(11)
    const regions = Array.from({ length: REGIONS }, (_, i) => {
      // sunspots keep to two belts either side of the equator
      const lat = ((i % 2 ? 1 : -1) * (10 + random() * 18) * Math.PI) / 180
      const lon = (i / REGIONS + random() * 0.09) * 2 * Math.PI
      return new Vector4(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon), 0.07 + random() * 0.09)
    })
    const shared = { ...cutaway, uCut: this.cut, uTime: time, uEye: { value: this.eye }, uSpin: { value: this.spin }, uDim: this.dim, uTide: { value: this.tide }, uStar: { value: tint }, uWhite: this.white, uCompact: this.compact }

    this.surface = new Mesh(ROUND.at(1), paint({ uniforms: { ...shared, uFace: this.face, uAcross: { value: this.across }, uCore: this.core, uRegions: { value: regions } }, vertexShader: sunVert, fragmentShader: noiseGlsl + cutGlsl + sunFrag }))

    this.corona = new Mesh(new PlaneGeometry(2, 2), paint({ uniforms: { ...shared, uStar: { value: this.halo }, uExtent: { value: EXTENT } }, vertexShader: (QUEST ? '#define LEAN\n' : '') + coronaVert, fragmentShader: noiseGlsl + coronaFrag, ...additive }))
    this.corona.renderOrder = 4

    const loops = (this.loops = new Mesh(archGeometry(regions, random), paint({ uniforms: { ...shared, uStar: { value: this.halo } }, vertexShader: loopVert, fragmentShader: noiseGlsl + loopFrag, ...additive, side: 2 })))
    loops.renderOrder = 5

    this.glare = new Mesh(
      new PlaneGeometry(2, 2),
      paint({
        uniforms: { uStrength: this.strength, uStar: { value: tint }, uWhite: this.white },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0) + vec4(position.xy * length(modelMatrix[0].xyz), 0.0, 0.0)); }',
        fragmentShader: glareFrag, ...additive, depthTest: false,
      }),
    )
    this.glare.renderOrder = 20

    this.group.add(this.surface, this.corona, loops, this.glare)
    this.group.traverse((o) => (o.frustumCulled = false))
    trackEye(this.group, this.eye)
  }

  /** How far from its middle there is anything to see. */
  reach(range: number, size: number) {
    return Math.max(EXTENT * Math.SQRT2 * size, GLARE * range)
  }

  /** `range` is how far away the camera is, `size` its drawn radius, `pixels` its radius on screen, `km` its true distance. */
  update(state: State, range: number, size: number, pixels: number, km: number, tide?: Pick<SolarTide, 'core' | 'pull' | 'radial' | 'pole' | 'spin'> | null) {
    const kelvin = starTemperature(state.body) ?? SOLAR_TEMPERATURE
    this.compact.value = 1 - MathUtils.smoothstep(state.body.radius, 20000, 70000)
    starColor(kelvin, this.tint)
    // The colours that the eye would see of hot gas, a little stronger, as bright ones burn out to white.
    if (kelvin > 6500 && this.compact.value < 0.5) {
      const hot = 1 - 6500 / kelvin
      this.tint.lerp(HOT.setRGB(Math.max(0.3, 1 - 1.4 * hot), Math.max(0.42, 1 - 1.05 * hot), 1), MathUtils.smoothstep(kelvin, 6500, 8000))
    }
    this.tint.multiplyScalar(Math.min(this.compact.value < 0.5 ? 1.4 : 2, kelvin / SOLAR_TEMPERATURE))
    this.white.value = MathUtils.smoothstep(kelvin, 5900, 9500)
    // Giants boil in a few huge cells. Stars much hotter than the Sun barely boil at all, and have no spots.
    const wide = MathUtils.smoothstep(Math.log10(state.body.radius / SUN_RADIUS), 0.7, 2.2), calm = MathUtils.smoothstep(kelvin, 6800, 9000)
    this.face.value.set(1 - 0.8 * wide, (1 - calm) * (1 - wide), 1 - 0.62 * calm + 0.25 * wide * (1 - calm), state.body.system ? state.body.radius % 97 / 9 : 0)
    this.halo.copy(this.tint).multiplyScalar(this.unveiled)
    this.core.value = tide?.core ?? 1
    this.group.scale.setScalar(size * (0.55 + 0.45 * this.core.value))
    this.spin.setFromMatrix4(M.makeRotationFromQuaternion(state.spin))
    if (tide?.pull) {
      this.tide.set(-tide.radial.x, -tide.radial.y, -tide.radial.z, tide.pull)
      this.across.crossVectors(tide.pole, tide.radial).multiplyScalar(Math.sqrt(tide.spin))
    } else this.tide.set(0, 0, 0, 0)
    this.surface.geometry = ROUND.at(pixels)
    // the larger it appears, the darker the filter: a small disc is only a blinding point of light
    this.dim.value = 1 - MathUtils.smoothstep(Math.log(pixels), Math.log(14), Math.log(230))
    this.dim.value *= 1 - MathUtils.smoothstep(this.tide.w, 0, 0.5)
    this.corona.visible = this.tide.w < 0.45 && this.unveiled > 0.01
    this.loops.visible = this.compact.value < 0.1 && this.face.value.y > 0.4 && this.dim.value < 1 && this.tide.w < 0.08
    // up close the glare would drown the surface
    this.strength.value = this.unveiled * this.exposed * this.dim.value * (1 - this.tide.w) ** 3
    // A faint star far away dazzles less than a near one. Ours does as it always did.
    if (state.body.system) this.strength.value *= MathUtils.clamp((state.body.radius / SUN_RADIUS * (kelvin / SOLAR_TEMPERATURE) ** 2 / (Math.max(km, 1) / AU)) ** 0.25, 0.12, 1)
    this.glare.visible = this.strength.value > 0
    this.glare.scale.setScalar((range / size) * GLARE)
    this.glare.position.copy(this.showing)
  }
}

const M = new Matrix4(), HOT = new Color()

function archGeometry(regions: Vector4[], random: () => number): BufferGeometry {
  const steps = 44
  const g = new InstancedBufferGeometry()
  const strip: number[] = [], index: number[] = []
  for (let i = 0; i <= steps; i++) {
    for (const s of [-1, 1]) strip.push(i / steps, s, 0)
    if (i < steps) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2)
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(strip), 3))
  g.setIndex(index)
  const foot: number[] = [], across: number[] = [], form: number[] = []
  const add = (at: Vector3, turn: number, span: number, height: number, width: number) => {
    const n = at.clone().normalize()
    const east = new Vector3(0, 1, 0).cross(n).normalize()
    const dir = east.multiplyScalar(Math.cos(turn)).addScaledVector(new Vector3().crossVectors(n, east.clone().normalize()), Math.sin(turn)).normalize()
    foot.push(n.x, n.y, n.z)
    across.push(dir.x, dir.y, dir.z)
    form.push(span, height, width, random())
  }
  for (const r of regions) {
    // nested loops over every active region
    for (let k = 0; k < 11; k++) {
      const at = new Vector3(r.x, r.y, r.z).add(new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(r.w * 0.8))
      const reach = 0.3 + 0.9 * random()
      add(at, (random() - 0.5) * 1.1, r.w * reach, r.w * reach * (0.7 + 0.8 * random()), 0.0035 + 0.004 * random())
    }
  }
  // a few great prominences elsewhere
  for (let k = 0; k < 14; k++) {
    const [lat, lon] = [(random() - 0.5) * 2.0, random() * 2 * Math.PI]
    add(new Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)), random() * Math.PI, 0.05 + 0.10 * random(), 0.06 + 0.13 * random(), 0.012 + 0.014 * random())
  }
  g.setAttribute('aFoot', new InstancedBufferAttribute(new Float32Array(foot), 3))
  g.setAttribute('aAcross', new InstancedBufferAttribute(new Float32Array(across), 3))
  g.setAttribute('aForm', new InstancedBufferAttribute(new Float32Array(form), 4))
  g.instanceCount = foot.length / 3
  return g
}
