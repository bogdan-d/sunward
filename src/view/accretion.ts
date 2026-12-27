import { BufferAttribute, BufferGeometry, DoubleSide, Group, MathUtils, Matrix4, Mesh, PlaneGeometry, Vector3 } from 'three'
import type { SolarTide } from '../sim/sandbox.ts'
import type { AccretionState } from '../sim/accretion.ts'
import jetVert from './glsl/jet.vert?raw'
import jetFrag from './glsl/jet.frag?raw'
import diskVert from './glsl/disk.vert?raw'
import diskFrag from './glsl/disk.frag?raw'
import streamVert from './glsl/stream.vert?raw'
import streamFrag from './glsl/stream.frag?raw'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { additive, paint } from './paint.ts'

const { smoothstep } = MathUtils
const FRAME = new Matrix4(), ACROSS = new Vector3()

/** The flow is in the XY plane with the poles along Z. */
export class Accretion {
  readonly group = new Group()
  private readonly time = { value: 0 }
  private readonly spin = { value: 0 }
  private readonly tail = { value: 0 }
  private readonly feed = { value: 0 }
  private readonly light = { value: 0 }
  private readonly temperature = { value: 0 }
  private readonly jet = { value: 0 }
  private readonly jets: Mesh
  private readonly stream: Mesh
  private readonly disk: Mesh

  constructor() {
    const shared = { uTime: this.time, uSpin: this.spin }
    this.stream = new Mesh(strands(), paint({
      uniforms: { ...shared, uTail: this.tail, uFeed: this.feed },
      vertexShader: streamVert, fragmentShader: streamFrag, side: DoubleSide, forceSinglePass: true, ...additive,
    }))
    this.disk = new Mesh(new PlaneGeometry(1, 1, QUEST ? 96 : 192, QUEST ? 24 : 48), paint({
      uniforms: { ...shared, uLight: this.light, uTemperature: this.temperature },
      vertexShader: diskVert, fragmentShader: noiseGlsl + diskFrag, side: DoubleSide, forceSinglePass: true, ...additive,
    }))
    this.jets = new Mesh(new PlaneGeometry(1, 1, 1, 32), paint({
      uniforms: { uTime: this.time, uJet: this.jet },
      vertexShader: jetVert, fragmentShader: jetFrag, side: DoubleSide, forceSinglePass: true, ...additive,
    }))
    for (const mesh of [this.disk, this.stream, this.jets]) {
      mesh.frustumCulled = false
      mesh.renderOrder = 6
      this.group.add(mesh)
    }
    this.group.visible = false
  }

  update(tide: Pick<SolarTide, 'spin' | 'pull' | 'hours' | 'radial' | 'pole' | 'light'>, at: Vector3, size: number, separation: number, state?: AccretionState) {
    const { spin, pull, hours, radial, pole } = tide
    this.group.position.copy(at)
    this.group.scale.setScalar(size)
    this.group.quaternion.setFromRotationMatrix(FRAME.makeBasis(radial, ACROSS.crossVectors(pole, radial), pole))
    // A plunging encounter drains quickly. More angular momentum leaves a broader, longer lived disk.
    const swirl = Math.sqrt(spin)
    this.spin.value = swirl
    this.time.value = hours + 0.35 * pull
    this.tail.value = separation + 1.38 + 2.4 * Math.log1p(hours)
    this.feed.value = smoothstep(pull, 0.19, 0.95) * Math.exp(-hours / (0.65 + 1.7 * swirl))
    this.light.value = smoothstep(pull, 0.54, 1) * tide.light
    // Compress the enormous spectral range of the hot inner flow for the visible display.
    this.temperature.value = state ? smoothstep(Math.log10(state.kelvin), 3.3, 7.7) : 0.65
    this.jet.value = state ? state.jet * smoothstep(hours, 0, 0.45) : 0
    this.jets.visible = this.jet.value > 0.01
    this.stream.visible = this.feed.value > 0.002
    this.disk.visible = this.light.value > 0.001
    this.group.visible = this.stream.visible || this.disk.visible || this.jets.visible
  }
}

/** A bundle of ribbons. Broad ones carry the diffuse glow, fine ones trace the folds in the stream. */
function strands() {
  const steps = QUEST ? 64 : 112, count = QUEST ? 30 : 72
  const points: number[] = [], indices: number[] = []
  for (let strand = 0; strand < count; strand++) {
    for (let i = 0; i <= steps; i++) {
      const j = points.length / 3
      for (const side of [-1, 1]) points.push(i / steps, side, strand)
      if (i < steps) indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  g.setIndex(indices)
  return g
}
