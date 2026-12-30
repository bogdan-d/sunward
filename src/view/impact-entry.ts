import { DoubleSide, Group, MathUtils, Matrix4, Mesh, PlaneGeometry, Vector3 } from 'three'
import { pressureAt } from '../sim/hazards.ts'
import type { ImpactRecord } from '../sim/impact-record.ts'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { additive, blend, paint } from './paint.ts'

// Two open skins along the flight path. A detached bow spreads as a cone
// while the ablated material behind it contracts into a streaked wake.
const vertexShader = `
  uniform float age, reach, heat;
  uniform bool bow;
  varying vec3 vFlow, vEye, vNormal;
  void main() {
    float a = 6.2831853 * uv.x;
    vec2 side = vec2(cos(a), sin(a));
    float t = uv.y * uv.y;
    float x = t * (bow ? min(.64 * reach, 4.) : reach);
    float r = sqrt(x * (2.18 + .16 * x));
    if (!bow) {
      float ripple = sin(9. * a + x - 2. * age) * cos(5. * a - 1.7 * x + 3. * age);
      r = sqrt(2.42 * x) / (1. + .28 * x * x) * (1. + .16 * ripple * smoothstep(.1, 1.5, x));
    }
    vec3 q = vec3(x - (bow ? 1.17 : 1.04) - .10 * heat, r * side);
    vFlow = vec3(t, side);
    vNormal = normalMatrix * vec3(-1.09 - .16 * x, r * side);
    vec4 p = modelViewMatrix * vec4(q, 1.);
    vEye = -p.xyz / length(modelViewMatrix[0].xyz);
    gl_Position = projectionMatrix * p;
  }`

const fragmentShader = noiseGlsl + `
  varying vec3 vFlow, vEye, vNormal;
  uniform float age, heat;
  uniform bool bow;
  void main() {
    float t = vFlow.x;
    float rim = 1. - abs(dot(normalize(vNormal), normalize(vEye)));
    float fade = 1. - smoothstep(.08, 1., t);
    vec3 glow;
    if (bow) {
      float shock = .055 + .86 * pow(max(0., rim), 4.) + .42 * exp(-12. * t);
      glow = mix(vec3(1.,.80,.51), vec3(.33,.63,1.), smoothstep(.02,.42,t)) * shock;
    } else {
      vec3 p = vec3(3.2 * t - 1.65 * age, vFlow.yz * 4.);
      float flow = fbm(p, 3) + .38 * noise(p * vec3(1.7, 4., 4.));
      float nose = exp(-8. * t);
      float trails = smoothstep(-.17, .24, flow + nose * .58 - .18 * t);
      float temp = clamp(nose + .4 * trails + heat * .34 - t, 0., 1.);
      glow = mix(vec3(1.,.085,.009), vec3(1.,.78,.41), temp * temp)
        * (1.75 * nose + trails * (1.1 + heat) + .08);
    }
    // At ground level the observer can be inside the luminous layers.
    // Shorten the column of emitting gas instead of bleaching the sky.
    float column = smoothstep(.18, 3.8, length(vEye));
    gl_FragColor = vec4(glow * heat * fade * column, 1.);
  }`

export class ImpactEntry {
  readonly group = new Group()
  private readonly age = { value: 0 }
  private readonly heat = { value: 0 }
  private readonly reach = { value: 0 }
  private readonly strength: number
  private readonly host: number
  private readonly back: Vector3
  private readonly pole: Vector3
  private readonly radial = new Vector3()
  private readonly along = new Vector3()
  private readonly basis = new Matrix4()
  private readonly across = new Vector3()

  constructor({ a, b, axis, tangent, speed }: ImpactRecord) {
    const airA = pressureAt(a, 0), airB = pressureAt(b, 0)
    this.host = airB && (!airA || b.radius > a.radius) ? 1 : 0
    const pressure = this.host ? airB : airA
    this.strength = Math.min(1.2, Math.pow(pressure, .18)) * MathUtils.smoothstep(speed, .6, 8)
    this.back = (this.host ? b.v.clone().sub(a.v) : a.v.clone().sub(b.v)).normalize()
    this.pole = new Vector3().crossVectors(axis, tangent).normalize()
    this.group.visible = false
    if (!this.strength) return
    const uniforms = { age: this.age, heat: this.heat, reach: this.reach }
    for (const bow of [true, false]) {
      const mesh = new Mesh(new PlaneGeometry(1, 1, QUEST ? 32 : 64, QUEST ? 16 : 28), paint({
        uniforms: { ...uniforms, bow: { value: bow } }, vertexShader, fragmentShader,
        side: DoubleSide, forceSinglePass: true, ...additive,
      }))
      mesh.frustumCulled = false
      this.group.add(mesh)
    }
  }

  update(age: number, incoming: Vector3[], radii: number[], headset: boolean) {
    const { host, group } = this
    group.visible = false
    if (!this.strength || age >= .42) return 0
    const radius = radii[1 - host]!, atmosphere = radii[host]!
    group.position.copy(incoming[1 - host]!)
    const gap = this.radial.subVectors(group.position, incoming[host]!).length() - radius - atmosphere
    // Stretch the luminous part of entry to read at planetary replay scales.
    const density = 1 - MathUtils.smoothstep(gap / atmosphere, 0, .45 + .22 * this.strength)
    const heat = this.strength * density * (1 - MathUtils.smoothstep(age, 0, .42))
    if (heat <= .001) return 0
    this.heat.value = heat
    this.age.value = age
    group.visible = true
    // At comparable sizes the gas is squeezed between two curved limbs.
    const large = MathUtils.smoothstep(radius / atmosphere, .1, .9)
    this.along.copy(this.back).lerp(this.radial.normalize(), .85 * large).normalize()
    this.across.crossVectors(this.pole, this.along).normalize()
    group.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.along, this.across, this.pole))
    const scale = Math.min(radius, atmosphere) + .10 * Math.sqrt(radius * atmosphere) * (1 - large)
    if (radius > atmosphere) group.position.addScaledVector(this.radial, atmosphere - radius)
    group.scale.setScalar(scale)
    this.reach.value = (2.1 + Math.min(7, .26 * atmosphere / scale) + 3.2 * (1 - large)) * (.6 + .4 * density)
    for (const mesh of group.children) if (mesh instanceof Mesh) blend(mesh.material, headset)
    return heat
  }
}
