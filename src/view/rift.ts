import { BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry, TorusGeometry, TubeGeometry, Vector3, type ShaderMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { centre, floor, targets } from '../sim/rift.ts'
import { noiseGlsl } from './noise.ts'
import { additive, blend, disposeModel, exposure, paint } from './paint.ts'

const { sin, cos, PI } = Math
const { smoothstep } = MathUtils

function randoms(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

const route = (s: number) => new Vector3(centre(s) - 3.42, floor(s) + 0.46, -s)
const lights = [
  ...Array.from({ length: 14 }, (_, i) => route(i * 6.5)),
  ...[13, 39, 65, 84.5].map(s => route(s).setX(centre(s) + 3.42)),
]

/** Cut across the bedding. At a few bends a side fault opens into a deep, blind gallery. */
function section(s: number, random: () => number) {
  const x = centre(s), y = floor(s), ring: Vector3[] = []
  const point = (dx: number, h: number) => new Vector3(x + dx, y + h, -s)
  const bulge = (at: number, width: number) => 1 - smoothstep(Math.abs(s - at), 0, width)
  const taper = smoothstep(Math.min(s + 4, 100 - s), 0, 3)
  const wall = (side: number) => {
    const gallery = side > 0 ? bulge(15, 5) + bulge(66, 6) : bulge(41, 5) + bulge(84, 5) + 0.62 * bulge(91, 4)
    const fold = side * 0.36 * sin(s * 0.68) + 0.28 * cos(1.7 * s)
    // The thin projecting lips of hard beds alternate with hollows in the softer rock.
    return [0, 0.38, 1.1, 1.65, 1.86, 2.08, 3.4, 4.15, 4.4, 5.3, 5.86, 6.1, 6.8].map((h, i) => {
      const relief = 0.55 * sin(s * 0.28 + side * h) + 0.32 * cos(s * 1.23 + h * 0.7) + random() * 0.4
      const ledge = i === 4 || i === 8 || i === 11 ? -0.78 : 0
      const width = 4.55 + taper * (relief + ledge + gallery * 5 * sin(h * 0.46))
      return point(side * Math.max(3.69, width), h + taper * (fold + 0.1 * random()) * sin(h * 0.46))
    })
  }
  for (let i = -5; i <= 5; i++) ring.push(point(i * 0.68, 0))
  ring.push(...wall(1))
  const cleft = 0.86 * sin(s * 0.37) + 0.22 * sin(1.15 * s)
  for (let i = 5; i >= -5; i--) {
    const rise = (i === 0 ? 3.8 : Math.abs(i) === 1 ? 1.6 : 0.48) * (1 + 0.48 * cos(s * 0.34))
    ring.push(point(i * 0.66 + cleft * (1 - Math.abs(i) / 5), 6.85 + taper * (rise + 0.8 * random())))
  }
  ring.push(...wall(-1).reverse())
  return ring
}

/** One continuous inward-facing shell. Bake the pools of blue light and the last of the sun into its vertices. */
function* sandstone() {
  const random = randoms(915), positions: number[] = [], indices: number[] = []
  const rows = 160
  for (let j = 0; j <= rows; j++) {
    if (!(j % 20)) yield
    const ring = section(-4 + 104 * j / rows, random), n = ring.length
    for (const [i, p] of ring.entries()) {
      positions.push(p.x, p.y, p.z)
      const a = n * j + i, b = n * j + (i + 1) % n
      if (j) indices.push(a - n, b - n, a, a, b - n, b)
      if (j === 0) indices.push(n * (rows + 1), b, a)
      if (j === rows) indices.push(n * (rows + 1) + 1, a, b)
    }
  }
  for (const s of [-4, 100]) positions.push(centre(s), floor(s) + 3.4, -s)

  // Shale fallen from the ledges, half buried on the far side of the guide wire.
  for (let i = 0; i < 145; i++) {
    const s = 97 * random(), side = random() < 0.5 ? -1 : 1, r = 0.08 + 0.68 * random() ** 3
    const x = side * (3.64 + r + 0.4 * random()), first = positions.length / 3
    for (let k = 0; k < 5; k++) {
      const a = (k + random() * 0.4) * PI * 0.4, d = s + r * sin(a)
      positions.push(centre(d) + x + r * cos(a), floor(d) - 0.05, -d)
      positions.push(centre(d) + x + r * 0.52 * cos(a), floor(d) + r * (0.32 + random() * 0.52), -d)
      const u = first + k * 2, v = first + (k + 1) % 5 * 2
      indices.push(u, v, u + 1, u + 1, v, v + 1)
      if (k > 0 && k < 4) indices.push(first + 1, u + 1, v + 1)
    }
  }
  const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3))
  yield
  g.setIndex(indices)
  g.computeVertexNormals()
  yield
  const at = g.getAttribute('position'), normal = g.getAttribute('normal'), p = new Vector3(), n = new Vector3()
  const wash = new BufferAttribute(new Float32Array(at.count * 3), 3)
  for (let i = 0; i < at.count; i++) {
    if (!(i % 1024)) yield
    p.fromBufferAttribute(at, i)
    n.fromBufferAttribute(normal, i)
    const s = -p.z, h = p.y - floor(s), dx = p.x - centre(s)
    const shaft = (z: number, width: number) => Math.exp(-(((s - z + 0.38 * dx - 0.22 * h) / width) ** 2))
    const sun = (shaft(0, 6) + 0.34 * shaft(38, 2) + 0.19 * shaft(73, 3)) * (0.32 + Math.max(0, 0.7 * n.y + 0.55 * n.z - 0.4 * n.x))
    let blue = 0
    for (const light of lights) {
      const d = p.distanceToSquared(light)
      if (d < 12) blue += (1 - d / 12) ** 2 / (0.45 + d)
    }
    wash.setXYZ(i, sun, blue, h)
  }
  return g.setAttribute('wash', wash)
}

const steel = 0x48515b, slate = 0x1d2128, ivory = 0xd8c4a0, oxide = 0xbe582c
// Light channels 1..4 are the route, two instruments and the shelter.
type Piece = [shape: BufferGeometry, tint: number, channel?: number]

function fittings(pieces: Piece[]) {
  const shapes = pieces.map(([g, tint, channel = 0]) => {
    const color = new Color(tint), coat = new BufferAttribute(new Float32Array(g.getAttribute('position').count * 4), 4)
    for (let i = 0; i < coat.count; i++) coat.setXYZW(i, color.r, color.g, color.b, channel)
    return g.deleteAttribute('uv').setAttribute('coat', coat)
  })
  const merged = mergeGeometries(shapes)
  for (const g of shapes) g.dispose()
  return merged
}

function strut(a: Vector3, b: Vector3, radius: number) {
  const mid = a.clone().lerp(b, 0.5)
  return new CylinderGeometry(radius, radius, a.distanceTo(b), 6).rotateX(PI / 2)
    .lookAt(b.clone().sub(a)).translate(mid.x, mid.y, mid.z)
}

/** Recessed lamps, with a second marker across the trail where the rock opens up. */
function trail() {
  const cable = new CatmullRomCurve3(Array.from({ length: 96 }, (_, i) => {
    const s = i - 4
    return route(s).setY(floor(s) + 0.055 + 0.028 * cos(s * 1.93))
  }))
  const pieces: Piece[] = [[new TubeGeometry(cable, 170, 0.022, 5), 0x245d81, 1]]
  for (const { x, y, z } of lights) {
    pieces.push([new BoxGeometry(0.13, 0.61, 0.16).translate(x, y - 0.22, z), steel],
      [new BoxGeometry(0.15, 0.13, 0.18).translate(x, y, z), 0xffffff, 1],
      [new BoxGeometry(0.19, 0.05, 0.21).translate(x, y + 0.09, z), slate])
  }
  return pieces
}

/** In each instrument's frame +Z is out of the wall. */
function place(parts: Piece[], at: Vector3, yaw: number) {
  for (const [g] of parts) g.rotateY(yaw).translate(at.x, at.y, at.z)
  return parts
}

function relay(i: number) {
  const at = targets[i]!, side = Math.sign(at.x - centre(-at.z))
  const ring = (r: number, tube: number, z: number) => new TorusGeometry(r, tube, 6, 32).translate(0, 0, z)
  const parts: Piece[] = [
    [new BoxGeometry(0.75, 1.12, 0.21).translate(0, 0, -0.22), oxide],
    [new BoxGeometry(0.67, 1, 0.1).translate(0, 0, -0.1), ivory],
    [new CylinderGeometry(0.3, 0.32, 0.11, 24).rotateX(PI / 2).translate(0, 0, -0.026), slate],
    [ring(0.25, 0.035, 0.039), ivory, i + 2], [ring(0.16, 0.012, 0.044), steel],
    [new CylinderGeometry(0.07, 0.09, 0.07, 12).rotateX(PI / 2).translate(0, 0, 0.053), ivory, i + 2],
  ]
  for (let j = 0; j <= i; j++) parts.push([new BoxGeometry(0.12, 0.046, 0.06).translate(0.19 * (j - i / 2), 0.41, -0.03), ivory, i + 2])
  for (const sign of [-1, 1]) {
    parts.push([new BoxGeometry(0.086, 1.25, 0.22).translate(sign * 0.396, 0, -0.14), steel],
      [new CylinderGeometry(0.02, 0.038, 0.78, 6).translate(sign * 0.396, 0.97, -0.14), slate],
      [new BoxGeometry(0.065, 0.12, 0.065).translate(sign * 0.396, 1.36, -0.14), ivory, i + 2])
  }
  place(parts, at, i ? -0.86 : 1.33)
  for (const sign of [-1, 1]) {
    const foot = at.clone().setY(at.y + sign * 0.35)
    parts.push([strut(foot, foot.clone().setX(at.x + side * 4), 0.075), steel])
  }
  return parts
}

/** A buckled lean-to. The roof has lost a panel and its last rib has come down. */
function shelter() {
  const parts: Piece[] = [
    [new BoxGeometry(2.9, 3.2, 0.1).translate(0, -0.36, -1.65), slate],
    [new BoxGeometry(1.05, 0.31, 1.05).translate(0, -0.4, -0.39), steel],
    [new BoxGeometry(0.83, 1.3, 0.76).translate(0, -1.19, -0.5), slate],
    [new BoxGeometry(0.78, 0.05, 0.04).translate(0, -0.31, 0.14), ivory, 4],
    [new BoxGeometry(0.72, 0.68, 0.65).rotateZ(-0.15).translate(-0.89, -0.83, -0.87), oxide],
    [new BoxGeometry(0.64, 0.12, 0.54).rotateZ(-0.15).translate(-0.84, -0.45, -0.87), steel],
  ]
  let last: Vector3 | undefined
  for (let j = 0; j <= 6; j++) {
    const x = (j - 3) * 0.48, y = 1.28 - 0.051 * j - (j === 6 ? 0.45 : 0)
    const front = new Vector3(x, y, -0.36), back = new Vector3(x, 1.27, -1.7)
    parts.push([strut(front, back, 0.054), steel], [strut(back, back.clone().setY(-1.9), 0.05), steel])
    if (last) {
      parts.push([strut(front, last, 0.061), j === 6 ? oxide : ivory])
      if (j !== 5) {
        const panel = new BoxGeometry(0.47, 0.045, 1.38), at = panel.getAttribute('position')
        for (let i = 0; i < at.count; i++) {
          const end = at.getX(i) < 0 ? last.y : y
          at.setY(i, at.getY(i) + (at.getZ(i) > 0 ? end : 1.27))
        }
        panel.computeVertexNormals()
        parts.push([panel.translate(x - 0.24, 0, -1.03), j % 3 ? oxide : ivory])
      }
    }
    if (j === 0 || j === 6) parts.push([strut(front, new Vector3(x + 0.12, -1.95, -0.45), 0.06), ivory])
    last = front
  }
  return place(parts, targets[2]!, 1.03)
}

function recorder() {
  const parts: Piece[] = [
    [new BoxGeometry(0.47, 0.44, 0.24), 0xf02214],
    [new BoxGeometry(0.32, 0.2, 0.03).translate(0, 0.035, 0.12), slate],
    [new BoxGeometry(0.37, 0.039, 0.05).translate(0, 0.315, 0), ivory],
    [new BoxGeometry(0.14, 0.025, 0.02).translate(0, -0.13, 0.12), ivory, 4],
  ]
  for (const side of [-1, 1]) {
    parts.push([new BoxGeometry(0.052, 0.51, 0.26).translate(side * 0.229, 0, 0), slate],
      [new BoxGeometry(0.04, 0.11, 0.05).translate(side * 0.168, 0.26, 0), steel],
      [new TorusGeometry(0.052, 0.012, 5, 16).translate(side * 0.076, 0.035, 0.14), ivory])
  }
  return fittings(place(parts, targets[2]!, 1.03))
}

// Shade in local metres for both eyes. Fixed sources only need evaluating at the vertices.
const vertex = `
  uniform vec3 uTarget[3], uLight[4];
  varying vec3 at, face, spill;
  varying vec4 surface;
  #ifdef ROCK
    attribute vec3 wash;
  #else
    attribute vec4 coat;
  #endif
  void main() {
    at = position;
    face = normal;
    spill = vec3(.034,.04,.055)*(.83+.32*normal.y);
    for (int i = 0; i < 3; i++) {
      vec3 ray = uTarget[i]-at;
      float d2 = dot(ray,ray);
      spill += uLight[i+1]*max(0.,1.-d2*.06)*.58/(.7+d2);
    }
    #ifdef ROCK
      spill += wash.x*vec3(1.16,.58,.29) + wash.y*vec3(.04,.33,.95);
      surface = vec4(wash,0.);
    #else
      surface = coat;
      if (coat.w > .5) surface.rgb *= uLight[int(coat.w)-1];
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * vec4(at,1.);
  }`

const light = `
  uniform vec3 uEye, uLamp;
  varying vec3 at, face, spill;
  varying vec4 surface;
  vec3 illuminate(vec3 n, vec3 ray, float d2) {
    float cosine = max(0.,dot(n,ray)*inversesqrt(d2+.001));
    return spill + uLamp*(.17+.83*cosine)/(1.+.085*d2);
  }
  vec3 through(vec3 c, float d2) {
    return mix(vec3(.019,.011,.013),c,1./(1.+d2*.0025));
  }`

const rock = noiseGlsl + light + `
  void main() {
    vec3 ray = uEye-at;
    float d2 = dot(ray,ray);
    float cell = max(length(dFdx(at)),length(dFdy(at)));
    float broad = noise(at*.41), chips = noise(at*vec3(1.9,5.4,1.9));
    float grain = noise(at*25.), fine = 1.-smoothstep(.012,.036,cell), grit = grain*fine;
    // Tilted iron-rich beds, with broken filaments of sulphur along the joints.
    float level = at.y + .074*at.x - .042*at.z + .28*broad + .046*chips;
    float beds = sin(level*5.2) + .43*sin(level*16.1+.5*broad);
    float seam = abs(fract(level*.54+.5)-.5);
    float sulphur = (1.-smoothstep(.006,.034+cell,seam))*smoothstep(-.06,.28,broad+.24*chips);
    float sand = 1.-smoothstep(.02,.55,surface.z);
    vec3 stone = mix(vec3(.18,.044,.026),vec3(.59,.24,.105),smoothstep(-1.,1.,beds+.75*broad));
    float ripple = sin(at.z*22.+at.x*7.+9.*broad);
    stone = mix(stone,vec3(.49,.206,.103)*(.9+.12*ripple+.38*broad),sand);
    stone = mix(stone,vec3(.92,.62,.107),sulphur*(1.-sand));
    // Frost survives in pockets under the high ledges. Tiny crystal faces flash in the moving light.
    float ice = smoothstep(2.8,6.6,surface.z)*smoothstep(.17,.48,-broad+.24*chips);
    stone = mix(stone,vec3(.45,.65,.76),ice);
    float height = chips*.055 + beds*.014*(1.-sand);
    vec3 n = normalize(face);
    vec3 dx = dFdx(at), dy = dFdy(at), r = cross(dy,n), t = cross(n,dx);
    vec2 slope = vec2(dFdx(height),dFdy(height)) + .007*fine*vec2(dFdx(grain),dFdy(grain));
    n = normalize(n-(r*slope.x+t*slope.y)/max(.000001,dot(dx,r)));
    vec3 c = stone*illuminate(n,ray,d2)*max(.25,1.+.38*chips+.46*grit);
    float glint = smoothstep(.83,1.,dot(n,ray)*inversesqrt(.001+d2));
    c += ice*vec3(.18,.63,1.)*(.035 + uLamp.b*(.25*glint+2.*smoothstep(.43,.58,grit))/(1.+.15*d2));
    gl_FragColor = vec4(through(c,d2),1.);
  }`

const metal = light + `
  void main() {
    vec3 ray = uEye-at;
    float d2 = dot(ray,ray);
    vec3 c = surface.rgb * (surface.a > .5 ? vec3(2.8) : illuminate(normalize(face),ray,d2)+.052);
    gl_FragColor = vec4(through(c,d2),1.);
  }`

/** Dust motes and the soft aureoles of lamps share one additive draw. */
function dust() {
  const g = new InstancedBufferGeometry()
  const quad = new PlaneGeometry(2, 2)
  g.setIndex(quad.index)
  g.setAttribute('position', quad.getAttribute('position'))
  const seeds: number[] = [], random = randoms(357)
  for (let i = 0; i < 470; i++) seeds.push(random(), random(), random(), -random())
  for (const p of lights) seeds.push(p.x, p.y, p.z, 1)
  for (const [i, p] of targets.entries()) seeds.push(p.x, p.y, p.z, i + 2)
  g.instanceCount = seeds.length / 4
  return g.setAttribute('seed', new InstancedBufferAttribute(new Float32Array(seeds), 4))
}

const dustVertex = `
  uniform vec3 uEye, uLamp, uLight[4];
  uniform float uTime;
  attribute vec4 seed;
  varying vec2 across;
  varying vec3 tint;
  void main() {
    vec3 delta = seed.xyz-uEye;
    float size;
    if (seed.w < 0.) {
      delta = (fract(seed.xyz+(vec3(.042,-.031,.066)*uTime-uEye)/12.)-.5)*12.;
      delta += .19*sin(vec3(.38,.51,.28)*uTime+seed.w*57.);
      float d = length(delta);
      size = max(.005*d/4.,.006+.006*seed.w);
      tint = vec3(1.,.68,.37)*(.04+.42*uLamp)*smoothstep(.48,1.25,d)*(1.-smoothstep(3.,5.7,d));
      tint *= .85+.58*seed.w;
    } else {
      float d = length(delta);
      size = min(.45*d,seed.w < 1.5 ? .52 : 1.15);
      tint = uLight[int(seed.w)-1]*.32*smoothstep(.35,1.6,d)/(1.+.003*d*d);
      delta *= 1.-min(.46,.29/max(d,.01));
    }
    across = position.xy;
    vec4 view = modelViewMatrix*vec4(uEye+delta,1.);
    view.xy += across*size*length(modelViewMatrix[0].xyz);
    gl_Position = projectionMatrix*view;
  }`
const dustFragment = `
  varying vec2 across;
  varying vec3 tint;
  void main() {
    float d2 = dot(across,across), fade = max(0.,1.-d2);
    gl_FragColor = vec4(tint*fade*fade/(1.+18.*d2),1.);
  }`

const amber = new Color(1, .41, .049), mint = new Color(.09, 1, .56), red = new Color(1, .055, .019)

export class RiftView {
  readonly root = new Group()
  private readonly uniforms = {
    uEye: { value: new Vector3() }, uTime: { value: 0 }, uLamp: { value: new Color() },
    uTarget: { value: targets }, uLight: { value: [new Color(.075, .52, 1), amber, amber, red] },
  }
  private readonly box: Mesh
  private readonly mist: Mesh<InstancedBufferGeometry, ShaderMaterial>

  static *prepare() {
    const stone = yield* sandstone()
    yield
    const metalwork = trail()
    yield
    metalwork.push(...relay(0), ...relay(1), ...shelter())
    yield
    const equipment = fittings(metalwork)
    yield
    return new RiftView(stone, equipment)
  }

  private constructor(stone: BufferGeometry, equipment: BufferGeometry) {
    const uniforms = this.uniforms
    const metalwork = (geometry: BufferGeometry) => new Mesh(geometry, paint({ uniforms, vertexShader: vertex, fragmentShader: metal }))
    const walls = new Mesh(stone, paint({ uniforms, defines: { ROCK: 1 }, vertexShader: vertex, fragmentShader: rock }))
    const fixtures = metalwork(equipment)
    this.box = metalwork(recorder())
    this.mist = new Mesh(dust(), paint({ uniforms, ...additive, vertexShader: dustVertex, fragmentShader: dustFragment }))
    this.mist.frustumCulled = false
    this.root.add(walls, fixtures, this.box, this.mist)
  }

  update(position: Vector3, time: number, lamp: boolean, drone: boolean, scans: number, taken: boolean) {
    const u = this.uniforms
    u.uEye.value.copy(position)
    u.uTime.value = time
    if (drone && lamp) u.uLamp.value.setRGB(1.52, 1.92, 2.24)
    else if (lamp) u.uLamp.value.setRGB(1.96, 1.74, 1.49)
    else u.uLamp.value.setRGB(0, 0, 0)
    u.uLight.value[1] = scans & 1 ? mint : amber
    u.uLight.value[2] = scans & 2 ? mint : amber
    u.uLight.value[3] = taken ? mint : red
    this.box.visible = !taken
    blend(this.mist.material, exposure.value >= 0)
  }

  dispose() {
    disposeModel(this.root)
    this.root.clear()
  }
}
