import { DynamicDrawUsage, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OctahedronGeometry, PlaneGeometry, Vector3, type BufferGeometry } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'

type Ice = { at: Vector3; radius: number; spin: number; broken: boolean }
const capacity = 256

function instances(shape: BufferGeometry, count: number) {
  const g = new InstancedBufferGeometry()
  const indexed = mergeVertices(shape.deleteAttribute('normal').deleteAttribute('uv'))
  g.index = indexed.index
  g.attributes = indexed.attributes
  g.instanceCount = count
  return g
}

const vertex = `
  attribute vec4 aIce, aTurn;
  varying vec3 vOffset;
  varying vec4 vSight;
  varying vec4 vStone;
  vec3 turn(vec3 p, float angle) {
    vec3 axis = aTurn.xyz;
    float c = cos(angle);
    return p*c + cross(axis,p)*sin(angle) + axis*dot(axis,p)*(1.-c);
  }
  void place(vec3 at, vec3 offset) {
    vOffset = offset;
    vec4 view = modelViewMatrix * vec4(at + offset,1.);
    // Use the actual eye for glints in stereo. The group has a uniform scale in scene units per metre.
    float scale = length(modelViewMatrix[0].xyz);
    vSight = vec4(-view.xyz * mat3(modelViewMatrix) / scale, -view.z) / scale;
    gl_Position = projectionMatrix * view;
  }`

const boulder = vertex + `
  attribute vec4 aShadow;
  varying vec4 vShadow;
  void main() {
    vec3 seed = aTurn.xyz, p = position;
    // Low ridges and two broken faces cut across an otherwise rounded collision envelope.
    float lump = sin(dot(p,vec3(3.,-4.,1.)) + seed.z*7.) * sin(5.*p.z + seed.y*9.);
    p *= .94 + .067*lump + .032*sin(11.*p.y + seed.x*5.);
    p.y *= .91 + .09*seed.z;
    p -= seed * max(0.,dot(p,seed) - .72 - .09*seed.x);
    vec3 cut = vec3(.36,-.48,.8);
    p -= cut * max(0.,dot(p,cut) - .77 - .11*seed.y);
    vStone = vec4(p + seed*3., seed.x);
    vShadow = aShadow;
    place(aIce.xyz, turn(p,aTurn.w) * aIce.w);
  }`

const lighting = `
  uniform vec3 uSun;
  uniform float uDay;
  uniform bool uLamp;
  varying vec3 vOffset;
  varying vec4 vSight;
  varying vec4 vStone;
  vec3 ice(vec3 N, float frost, float sun) {
    vec3 V = normalize(vSight.xyz);
    float face = clamp(dot(N,V),0.,1.), rim = (1.-face)*(1.-face);
    float day = dot(N,uSun);
    vec3 albedo = mix(vec3(.21,.46,.59), vec3(.93,.97,1.), frost);
    // Warm Saturn light from -Z, cool light scattered up through the surrounding ice.
    vec3 fill = vec3(.026,.046,.078) + vec3(.125,.091,.052)*max(0.,-N.z);
    vec3 light = albedo * fill * (.21 + .79*uDay);
    float reflection = max(0.,dot(reflect(-uSun,N),V));
    float glint = pow(reflection, 92.) * (2.6 - 1.8*frost) * smoothstep(0.,.26,day);
    float through = rim * (.12 + .72*max(0.,-dot(V,uSun))) + .082*smoothstep(-.7,.3,day);
    light += sun * (albedo * vec3(1.,.96,.89) * max(0.,day) + vec3(.29,.72,1.)*through + glint);
    if (uLamp) {
      float beam = smoothstep(.83,.984,vSight.w / length(vSight.xyz));
      light += (albedo*face + .3*pow(face,32.)) * (2.8*beam + .12) / (1. + .036*dot(vSight.xyz,vSight.xyz));
    }
    return light;
  }`

const surface = noiseGlsl + lighting + `
  varying vec4 vShadow;
  void main() {
    vec3 p = vStone.xyz;
    float pixel = length(fwidth(p));
    float cloud = noise(3.2*p);
    float grain = noise(15.*p), dust = noise(76.*p);
    vec3 relief = vOffset * (1. + .008*cloud + .004*grain + .0007*dust);
    grain *= 1.-smoothstep(.017,.07,pixel);
    dust *= 1.-smoothstep(.003,.013,pixel);
    float frost = clamp(.54 + .23*vStone.w + .62*cloud + .37*grain + .31*dust, .04, 1.);

    // One lip catches the light, with a deeper, blue seam immediately behind it.
    vec3 planes = vec3(p.x+.41*p.y, p.z-.57*p.y+.23*p.x, p.y+.49*p.z-.65*p.x);
    planes += vec3(.14,-.095,.18)*cloud + .044*grain + .009*dust;
    vec3 gap = fract(planes * vec3(.88,1.14,1.52)) - .5;
    float seam = min(abs(gap.x),min(abs(gap.y),abs(gap.z)*1.8));
    float width = max(.001,pixel*.6);
    float crack = (1.-smoothstep(.003,.009+width,seam)) * (1.-smoothstep(.006,.055,pixel));
    float lip = (1.-smoothstep(.008,.025+width,seam)) * (1.-smoothstep(.02,.09,pixel));
    frost = mix(frost,1.,lip);

    vec3 facet = mix(cross(dFdx(relief),dFdy(relief)), cross(dFdx(vOffset),dFdy(vOffset)), smoothstep(.003,.025,pixel));
    vec3 N = normalize(normalize(facet) + .24*normalize(vOffset));
    vec3 delta = vShadow.xyz - vOffset;
    float miss = length(delta - uSun*dot(delta,uSun));
    float shade = vShadow.w > 0. ? smoothstep(.75,1.,miss/vShadow.w) : 1.;
    vec3 c = ice(N,frost,shade*uDay);
    gl_FragColor = vec4(c * mix(vec3(1.),vec3(.12,.29,.43),crack),1.);
  }`

// Small chips repeat in the ring plane. Only wrap at the far, tapered edge of each field.
const chips = vertex + `
  uniform vec3 uEye, uImpact;
  uniform float uTime, uAge;
  void main() {
    float span = aIce.w < .5 ? 210. : 910.;
    vec3 at = aIce.xyz;
    at.z -= 2.*span * floor((at.z-uEye.z+span)/(2.*span));
    at.x += uTime * (.00034*at.z + .11*aTurn.y);
    at.x -= 2.*span * floor((at.x-uEye.x+span)/(2.*span));
    float size = aIce.w;
    // Spend the first few chip instances on the nearest breakup.
    if (gl_InstanceID < 144 && uAge < 2.5) {
      at = uImpact + aTurn.xyz * (4. + (8. + aTurn.w * 5.) * uAge);
      size = (1.3 + .8 * size) * (1. - smoothstep(.5, 2.5, uAge));
    }
    float d = distance(at,uEye);
    size *= smoothstep(2.+4.*size, 6.+10.*size,d) * (1.-smoothstep(.81*span,span,d));
    vec3 p = position * vec3(.75+.23*aTurn.x,.51+.28*aTurn.y,1.);
    p.xy += vec2(.27*p.z, .23*abs(p.x)*aTurn.z);
    float angle = aTurn.w + uTime*(.23 + .17*aTurn.z);
    vStone = vec4(p,aTurn.y);
    place(at,turn(p,angle)*size);
  }`

const shard = lighting + `
  void main() {
    vec3 N = normalize(cross(dFdx(vOffset),dFdy(vOffset)));
    gl_FragColor = vec4(ice(N,.55+.34*vStone.w,uDay),1.);
  }`

// Farther out, groups of unresolved fragments trace narrow lanes parallel to the orbit.
const lanes = `
  uniform vec3 uEye, uSun;
  uniform float uTime, uDay;
  attribute vec4 aIce;
  varying vec2 vUV, vLight;
  varying vec4 vTint;
  void main() {
    vec3 at = aIce.xyz;
    at.x = mod(at.x + uTime*.00034*at.z + 6500.,13000.) - 6500.;
    float d = distance(at,uEye);
    float fade = smoothstep(670.,1450.,d) * (1.-smoothstep(4400.,5500.,d));
    float phase = dot((uEye-at)/max(d,1.),uSun);
    float flash = sin(aIce.w*15. + uTime*(.23+.01*aIce.w));
    float value = .24 + .13*phase + .34*smoothstep(.83,1.,flash);
    vTint = vec4(vec3(.71,.84,1.)*(.012+uDay*value),fade*.89);
    vUV = position.xy;
    vLight = normalize(mat3(modelViewMatrix)*uSun).xy*uDay;
    vec4 p = modelViewMatrix * vec4(at,1.);
    p.xy += position.xy * length(modelViewMatrix[0].xyz) * aIce.w * step(.001,fade);
    gl_Position = projectionMatrix * p;
  }`

const speck = `
  varying vec2 vUV, vLight;
  varying vec4 vTint;
  void main() {
    float r = dot(vUV,vUV);
    gl_FragColor = vec4(vTint.rgb*(1.+.67*dot(vUV,vLight)),vTint.a*(1.-smoothstep(.24,1.,r)));
  }`

function debris(far: boolean) {
  let seed = far ? 2389 : 710
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const count = far ? (QUEST ? 14000 : 28000) : (QUEST ? 4200 : 7800)
  const g = instances(far ? new PlaneGeometry(2, 2) : new OctahedronGeometry(), count)
  const ice = new InstancedBufferAttribute(new Float32Array(count * 4), 4)
  const turns = far ? null : new InstancedBufferAttribute(new Float32Array(count * 4), 4)
  const axis = new Vector3()
  for (let i = 0; i < count; i++) {
    const fine = i % 3 === 0, span = far ? 6500 : fine ? 210 : 910
    const x = (2 * random() - 1) * span, y = (random() - random()) * 79
    let z = (2 * random() - 1) * span
    if (turns) {
      ice.setXYZW(i, x, y, z, fine ? .09 + .4 * random() ** 2 : .5 + 2.3 * random() ** 3)
      axis.set(random() - .5, random() - .5, random() - .5).normalize()
      turns.setXYZW(i, axis.x, axis.y, axis.z, random() * 2 * Math.PI)
    } else {
      z += 87 * Math.sin(z * .011) + 26 * Math.sin(z * .034) + 32 * Math.sin(x * .0014)
      ice.setXYZW(i, x, y, z, (2.2 + 11 * random() ** 2) * (QUEST ? 1.35 : 1))
    }
  }
  g.setAttribute('aIce', ice)
  if (turns) g.setAttribute('aTurn', turns)
  return g
}

/** Approximate the strongest shadow on each boulder by one cylinder pointing away from the Sun. */
function caster(rock: Ice, rocks: readonly Ice[], sun: Vector3) {
  let best = 0, shadow: Ice | undefined
  for (let j = 0; j < rocks.length; j++) {
    const other = rocks[j]!
    if (other.broken || rock === other) continue
    const x = other.at.x - rock.at.x, y = other.at.y - rock.at.y, z = other.at.z - rock.at.z
    const along = x * sun.x + y * sun.y + z * sun.z
    if (along <= 0) continue
    const miss = x * x + y * y + z * z - along * along, reach = rock.radius + other.radius
    if (miss >= reach * reach) continue
    const overlap = other.radius - Math.max(0, Math.sqrt(Math.max(0, miss)) - rock.radius)
    if (overlap > best) { best = overlap; shadow = other }
  }
  return shadow
}

function stream() {
  return new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage)
}

export class RingIceView {
  readonly root = new Group()
  private readonly uniforms = {
    uImpact: { value: new Vector3() }, uAge: { value: 3 },
    uEye: { value: new Vector3() }, uSun: { value: new Vector3() }, uDay: { value: 1 }, uTime: { value: 0 }, uLamp: { value: false },
  }
  private readonly rocks = instances(new IcosahedronGeometry(1, QUEST ? 2 : 3), 0)
  private readonly ice = stream()
  private readonly turns = stream()
  private readonly shadows = stream()
  private readonly axis = new Vector3()

  constructor() {
    const uniforms = this.uniforms
    this.rocks.setAttribute('aIce', this.ice).setAttribute('aTurn', this.turns).setAttribute('aShadow', this.shadows)
    const solid = new Mesh(this.rocks, paint({ uniforms, vertexShader: boulder, fragmentShader: surface }))
    const drift = new Mesh(debris(false), paint({ uniforms, vertexShader: chips, fragmentShader: shard }))
    const distant = new Mesh(debris(true), paint({
      uniforms, vertexShader: lanes, fragmentShader: speck, transparent: true, depthWrite: false,
    }))
    distant.renderOrder = 4
    solid.frustumCulled = drift.frustumCulled = distant.frustumCulled = false
    this.root.add(solid, drift, distant)
  }

  update(rocks: readonly Ice[], time: number, sun: Vector3, shade: number, eye: Vector3, lamp: boolean, impact: Vector3, age: number) {
    const u = this.uniforms
    u.uImpact.value.copy(impact)
    u.uAge.value = Math.min(3, age)
    u.uEye.value.copy(eye)
    u.uSun.value.copy(sun)
    u.uDay.value = 1 - shade
    u.uLamp.value = lamp
    u.uTime.value = time
    let count = 0
    for (let i = 0; i < rocks.length; i++) {
      const rock = rocks[i]!
      if (rock.broken) continue
      const { at, radius, spin } = rock
      this.ice.setXYZW(count, at.x, at.y, at.z, radius)
      // Keep the original axis and surface when an earlier neighbour breaks.
      const axis = this.axis.set(Math.sin(7.31 * i + 1), Math.cos(5.17 * i), Math.sin(2.39 * i)).normalize()
      this.turns.setXYZW(count, axis.x, axis.y, axis.z, i * 2.4 + spin * time)
      const shadow = shade < 1 && caster(rock, rocks, sun)
      if (shadow) this.shadows.setXYZW(count, shadow.at.x - at.x, shadow.at.y - at.y, shadow.at.z - at.z, shadow.radius)
      else this.shadows.setXYZW(count, 0, 0, 0, 0)
      count++
    }
    this.rocks.instanceCount = count
    this.ice.needsUpdate = this.turns.needsUpdate = this.shadows.needsUpdate = true
  }
}
