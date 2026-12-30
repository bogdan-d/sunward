import { Color, Mesh, Quaternion, SphereGeometry, Vector3, type Texture } from 'three'
import { LOOKS } from '../data/looks.ts'
import { templateOf } from '../sim/experiment.ts'
import type { ImpactBody } from '../sim/impact-record.ts'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'
import { terrain } from './terrain.ts'
import type { Textures } from './textures.ts'

// Chord distances in the rotating body's own frame. Keep the raised lip
// and the melt pool on the same growing excavation front.
const deformation = `
  uniform vec3 contact;
  uniform float age, power, basin, broken, dissolve, seed;
  uniform bool gas;
  varying vec2 vUV;
  varying vec3 vLocal, vNormal, vEye;
  varying float vCut;
  float excavation() { return (1. - broken) * smoothstep(.015, .94, age); }
  float rimDistance(float r) { return r / (basin * (.16 + .84 * sqrt(excavation()))); }
`

const vertexShader = deformation + `
  void main() {
    vLocal = normal;
    vUV = uv;
    float face = dot(normal, contact);
    float radius = length(normal - contact);
    float d = rimDistance(radius);
    float lobes = sin(5. * normal.x + 2. * normal.z + seed) * cos(4. * normal.y - 3. * normal.z + seed * 2.);
    float crags = sin(17. * normal.x - normal.y) * sin(13. * normal.y + normal.z) * cos(14. * normal.z);
    float push = smoothstep(0., .45, age) * exp(-max(0.,age) * .78) * power;
    float buckle = 1. - smoothstep(.07, 1.1, radius / basin);
    vec3 displaced = position - contact * (buckle * push * .21 * basin);
    displaced *= 1. + (.11 * lobes + .065 * crags) * (broken + dissolve + push * buckle);
    if (!gas) {
      float lip = 1. - smoothstep(.0, .23, abs(d - .91));
      float bowl = 1. - smoothstep(.22, .89, d);
      displaced *= 1. + basin * excavation() * (.068 * lip - .16 * bowl);
    }
    // Slice a ragged inward-facing facet into each new mass. The outer
    // plates of the two originals recede onto a smaller, continuous core.
    float split = max(broken, smoothstep(.0, .82, dissolve));
    float cut = face - .48 + .12 * lobes + .07 * crags;
    vCut = cut * split;
    displaced -= contact * max(0., vCut) * .69;
    vec3 slope = normal - contact * face;
    float wall = smoothstep(.15,.55,d) * (1. - smoothstep(.71,.95,d));
    float apron = 1. - smoothstep(0.,.21,abs(d - 1.02));
    vec3 up = normal;
    if (!gas) up -= slope / max(.001, length(slope)) * (.56 * wall - .38 * apron) * excavation();
    vNormal = normalMatrix * mix(up, contact, .82 * smoothstep(.0,.13,vCut));
    vec4 p = modelViewMatrix * vec4(displaced, 1.);
    vEye = -p.xyz;
    gl_Position = projectionMatrix * p;
  }`

const fragmentShader = noiseGlsl + deformation + `
  uniform sampler2D surface, clouds;
  uniform bool mapped;
  uniform vec3 lightDir, pigment, fallback, air, entryDir;
  uniform float entry, heating;
  uniform vec2 cloudCover, airDepth;
  void main() {
    vec3 n = normalize(vLocal);
    vec3 eye = normalize(vEye);
    vec3 normal = normalize(vNormal);
    vec3 lit = normalize((viewMatrix * vec4(lightDir, 0.)).xyz);
    float sun = max(dot(normal, lit), 0.);
    float edge = 1. - clamp(dot(normal, eye), 0., 1.);
    vec3 base = mapped ? texture2D(surface, vUV).rgb * pigment : fallback;
    float time = smoothstep(.3, 3.2, age);
    float cloud = texture2D(clouds, vUV).r * mix(cloudCover.x, cloudCover.y, time);
    base = mix(base, vec3(.96), cloud * .89);
    vec3 color = base * (.095 + 1.58 * sun);
    color += air * mix(airDepth.x, airDepth.y, time) * (.05 + 3. * pow(edge, 4.)) * (.11 + sun);
    if (entry > 0.) {
      float spill = length(n - entryDir) / (.06 + basin * .58);
      color += (.18 + base) * vec3(1.,.36,.083) * (2.6 * entry * exp(-spill * spill));
    }
    if (age >= 0.) {
      float r = length(n - contact);
      float d = rimDistance(r);
      float pixel = fwidth(r);
      float split = max(broken, dissolve);
      float front = age * (.74 + .65 * power) * sqrt(basin);
      float width = .032 * sqrt(basin);
      float wave = max(width, pixel);
      float pulse = exp(-square((r - front) / wave))
                  + .37 * exp(-square((r - .76 * front) / (1.6 * wave)));
      float shock = pulse * width / wave * (1. - smoothstep(.48, 2.3, age)) * (1. - smoothstep(1.46, 1.98, front));
      float flash = exp(-square(r / (.42 * basin)) - 4.2 * age);
      float swept = 1. - smoothstep(front - wave, front + wave, r);
      if (split > 0. || r < 2.35 * basin) {
        vec3 p = (n - contact) / basin;
        float domain = fbm(p * 4. + seed, 3);
        float fine = fbm(p * 24. + domain * 2., 2);
        float rock = domain + .45 * fine;
        float scar = d + .17 * rock;
        float bowl = (1. - smoothstep(.63,.91,scar)) * excavation();
        float lip = (1. - smoothstep(.0,.15,abs(scar - .92))) * excavation();
        color *= 1. - .76 * bowl + .49 * lip;
        float pool = (1. - smoothstep(.09,1.05,scar)) * swept * smoothstep(0., .09, age) * (1. - broken);
        float cooling = exp(-age * .104);
        float hot = heating * cooling;
        float exposed = smoothstep(.0,.15, vCut - .16 * rock) * smoothstep(.0,.38,split);
        float peel = smoothstep(.18,.67,dissolve - rock) * smoothstep(.0,.4,dissolve);
        float core = max(peel, exposed);
        float heat = hot * max(pool, core) + .36 * power * cooling * split;
        float fissure = abs(noise(p * 8. + domain * 2.) + .42 * fine);
        float seam = 1. - smoothstep(.008,.064,fissure);
        float fractured = max(split, swept * (1. - smoothstep(.75,2.25,r / basin)));
        float veins = seam * fractured * hot * (1. - smoothstep(.018,.075,pixel / basin));
        float lava = smoothstep(.12,.42,heat - rock * .84) * smoothstep(0.,.23,heat);
        if (gas) {
          color += vec3(1.,.28,.055) * heat * (1.25 + rock);
        } else {
          color *= 1. - .87 * max(core, lava);
          float temp = clamp(heat + .34 * veins - .47 * rock, 0., 1.);
          vec3 melt = mix(vec3(.93,.034,.002), vec3(1.,.54,.12), temp * temp);
          color += melt * (lava * heat * 2.2 + veins * 1.65 + heat * .16);
        }
      }
      color += vec3(1., .62, .29) * heating * (shock * 1.6 + flash * 3.6) * smoothstep(.0,.07,age) * (1. - broken);
    }
    gl_FragColor = vec4(max(color, vec3(0.)), 1.);
  }`

export class ImpactSurface {
  readonly mesh: Mesh
  private readonly age = { value: 0 }
  private readonly dissolve = { value: 0 }
  private readonly entry = { value: 0 }
  private readonly entryDir = new Vector3()
  private readonly contact = new Vector3()
  private readonly inverse = new Quaternion()

  constructor(textures: Textures, readonly body: ImpactBody, power: number, light: Vector3, basin = 1, heating = power, survivor?: ImpactBody) {
    const look = LOOKS[templateOf(body)]!
    const before = terrain(body), after = survivor ? terrain(survivor) : before
    const surface = { value: null as Texture | null }, clouds = { ...surface }, mapped = { value: false }
    if (look.map) void textures.lo(look.map, 'color').then(map => {
      surface.value = map
      mapped.value = true
    }).catch(() => {})
    if (look.shader === 'earth') void textures.lo('earth-clouds', 'grey').then(map => clouds.value = map).catch(() => {})
    const material = paint({
      uniforms: {
        surface, clouds, mapped, age: this.age, dissolve: this.dissolve, power: { value: power }, seed: { value: body.radius % 31 },
        broken: { value: body.remnant === 'fragment' ? 1 : 0 }, gas: { value: look.shader === 'gas' && !look.surface },
        basin: { value: basin }, heating: { value: heating }, entry: this.entry, entryDir: { value: this.entryDir },
        contact: { value: this.contact }, lightDir: { value: light },
        cloudCover: { value: [before.clouds, after.clouds] }, airDepth: { value: [before.air, after.air] },
        pigment: { value: new Vector3().fromArray(look.tint ?? [1,1,1]) },
        fallback: { value: new Color(look.color) },
        air: { value: look.air ? new Color(look.color) : new Color(0x282324) },
      },
      vertexShader, fragmentShader,
    })
    // At breakup up to eight jagged clumps share the view with both globes.
    // A coarser silhouette suits these pieces and keeps the stereo peak down.
    const fragment = body.remnant === 'fragment'
    const segments = QUEST ? (fragment ? 40 : 64) : (fragment ? 80 : 128)
    this.mesh = new Mesh(new SphereGeometry(1, segments, Math.ceil(segments * (QUEST ? .56 : .625))), material)
  }

  update(age: number, radius: number, spinSeconds: number, normal: Vector3, dissolve = 0, entry = 0, toward = normal) {
    const { mesh, body } = this
    mesh.visible = radius > 0 && dissolve < 1
    if (!mesh.visible) return
    this.age.value = age
    this.dissolve.value = dissolve
    this.entry.value = entry
    mesh.scale.setScalar(radius)
    mesh.quaternion.copy(body.orientation)
    if (body.day) mesh.rotateY(spinSeconds * (2 * Math.PI / 86400) / body.day)
    if (entry) this.entryDir.copy(toward).applyQuaternion(this.inverse.copy(mesh.quaternion).invert())
    else this.entryDir.setScalar(0)
    this.contact.copy(normal).applyQuaternion(this.inverse.copy(body.orientation).invert())
  }
}
