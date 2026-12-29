import { Color, Mesh, Quaternion, SphereGeometry, Vector3, type Texture } from 'three'
import { LOOKS } from '../data/looks.ts'
import { templateOf } from '../sim/experiment.ts'
import type { ImpactBody } from '../sim/impact-record.ts'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'
import type { Textures } from './textures.ts'

// The contact face flattens, squeezing material out around its rim. New
// fragments and a vanishing impactor lose their spherical silhouettes.
const vertexShader = `
  uniform vec3 contact;
  uniform float age, power, broken, dissolve, seed;
  varying vec2 vUV;
  varying vec3 vLocal, vNormal, vEye;
  void main() {
    vLocal = normal;
    vUV = uv;
    float face = dot(normal, contact);
    float push = smoothstep(0., .54, age) * exp(-max(0.,age) * .63) * power;
    float buckle = smoothstep(.47, 1., face);
    vec3 displaced = position - contact * (buckle * push * .265);
    displaced *= 1. + push * .105 * (1. - buckle) * smoothstep(.02, .72, face);
    float lobes = sin(5. * normal.x + 2. * normal.z + seed) * cos(4. * normal.y - 3. * normal.z + seed * 2.);
    float crags = sin(17. * normal.x - normal.y) * sin(13. * normal.y + normal.z) * cos(14. * normal.z);
    displaced *= 1. + (.11 * lobes + .065 * crags) * (broken + dissolve + push * buckle);
    vNormal = normalMatrix * normal;
    vec4 p = modelViewMatrix * vec4(displaced, 1.);
    vEye = -p.xyz;
    gl_Position = projectionMatrix * p;
  }`

const fragmentShader = noiseGlsl + `
  varying vec2 vUV;
  varying vec3 vLocal, vNormal, vEye;
  uniform sampler2D surface, clouds;
  uniform bool mapped, gas;
  uniform vec3 contact, lightDir, pigment, fallback, air;
  uniform float age, power, broken, dissolve, seed;
  void main() {
    vec3 n = normalize(vLocal);
    vec3 eye = normalize(vEye);
    vec3 normal = normalize(vNormal);
    vec3 lit = normalize((viewMatrix * vec4(lightDir, 0.)).xyz);
    float sun = max(dot(normal, lit), 0.);
    float edge = 1. - clamp(dot(normal, eye), 0., 1.);
    vec3 base = mapped ? texture2D(surface, vUV).rgb * pigment : fallback;
    float cloud = texture2D(clouds, vUV).r;
    base = mix(base, vec3(.96), cloud * .89);
    vec3 color = base * (.095 + 1.58 * sun);
    color += air * (.05 + 3. * pow(edge, 4.)) * (.11 + sun);
    // Light and damage travel away from the contact point in material
    // coordinates. The hot interior stays visible through the cooling skin.
    float radius = length(n - contact);
    float heat = power * exp(-max(0., age) * .105);
    if (age >= 0.) {
      float domain = fbm(n * 4. + seed - .019 * age, 4);
      float fine = fbm(n * 29. + domain * 4., 3);
      if (dissolve > 0. && .46 + domain + fine * .32 < dissolve) discard;
      float time = age * (1.05 + .41 * power);
      float front = radius - time + (.21 * domain + .09 * fine) * smoothstep(0., .9, age);
      float shock = exp(-24. * abs(front)) * (1. - smoothstep(1., 2.1, time));
      float flash = (1. - smoothstep(0., .75, radius)) * exp(-age * 4.8);
      float swept = 1. - smoothstep(-.17, .18, front);
      float melt = clamp(heat * (1.37 - .72 * radius + .98 * domain + .58 * fine)
        + .68 * dissolve + broken * heat * (.38 + domain), 0., 1.);
      float cracks = abs(noise(n * 9. + domain * 3. + .43 * fine));
      float fissure = gas ? 0. : 1. - smoothstep(.014, .065, cracks);
      float lava = smoothstep(.35, .9, melt) + fissure * smoothstep(.07, .48, melt);
      float burn = (broken > 0. ? 1. : swept) * lava;
      color *= 1. - .63 * swept * smoothstep(.08, .42, melt);
      color += vec3(1., .11 + .16 * melt, .014) * burn * (1.25 + 2. * domain);
      color += vec3(1., .59, .25) * power * (shock * 2.6 + flash * 8.);
    }
    gl_FragColor = vec4(max(color, vec3(0.)), 1.);
  }`

export class ImpactSurface {
  readonly mesh: Mesh
  private readonly age = { value: 0 }
  private readonly dissolve = { value: 0 }
  private readonly contact = new Vector3()
  private readonly inverse = new Quaternion()

  constructor(textures: Textures, readonly body: ImpactBody, power: number, light: Vector3) {
    const look = LOOKS[templateOf(body)]!
    const surface = { value: null as Texture | null }, clouds = { ...surface }, mapped = { value: false }
    if (look.map) void textures.lo(look.map, 'color').then(map => {
      surface.value = map
      mapped.value = true
    }).catch(() => {})
    if (look.shader === 'earth') void textures.lo('earth-clouds', 'grey').then(map => clouds.value = map).catch(() => {})
    const material = paint({
      uniforms: {
        surface, clouds, mapped, age: this.age, dissolve: this.dissolve, power: { value: power }, seed: { value: body.radius % 31 },
        broken: { value: body.remnant === 'fragment' ? 1 : 0 }, gas: { value: look.shader === 'gas' },
        contact: { value: this.contact }, lightDir: { value: light },
        pigment: { value: new Vector3().fromArray(look.tint ?? [1,1,1]) },
        fallback: { value: new Color(look.color) },
        air: { value: look.air ? new Color(look.color) : new Color(0x282324) },
      },
      vertexShader, fragmentShader,
    })
    this.mesh = new Mesh(new SphereGeometry(1, QUEST ? 64 : 128, QUEST ? 36 : 80), material)
  }

  update(age: number, radius: number, spinSeconds: number, normal: Vector3, dissolve = 0) {
    const { mesh, body } = this
    mesh.visible = radius > 0 && dissolve < 1
    if (!mesh.visible) return
    this.age.value = age
    this.dissolve.value = dissolve
    mesh.scale.setScalar(radius)
    mesh.quaternion.copy(body.orientation)
    if (body.day) mesh.rotateY(spinSeconds * (2 * Math.PI / 86400) / body.day)
    this.contact.copy(normal).applyQuaternion(this.inverse.copy(body.orientation).invert())
  }
}
