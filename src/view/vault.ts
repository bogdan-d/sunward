import { BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, CircleGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Matrix3, Matrix4, Mesh, PlaneGeometry, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, Vector4, type ShaderMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { buried as door, groundY, stations, type Umbra } from '../sim/umbra.ts'
import { ease } from '../ease.ts'
import { noiseGlsl } from './noise.ts'
import { additive, blend, disposeModel, exposure, paint } from './paint.ts'

const { sin, cos, PI } = Math
const { clamp, damp, lerp, smoothstep } = MathUtils
const tau = 2 * PI

const consoles = stations.map(p => p.clone().setY(1.3))
const petals = 7

const graphite = 0x252a32, alloy = 0x77808a, bronze = 0x9a6a3c, bone = 0xd9cfb8
/** The three geophones in the order they are set down. */
const survey = [0xff9418, 0x2fc8ff, 0x4dffae] as const
// How a surface shines. Consoles take LIT + 1, 2 and 3 for their own light.
const PLAIN = 0, LIT = 1, WARM = 5, SEAM = 6, SHAFT = 7
type Piece = [shape: BufferGeometry, tint: number, finish?: number]

function fittings(pieces: Piece[]) {
  const shapes = pieces.map(([g, tint, finish = PLAIN]) => {
    const color = new Color(tint), coat = new BufferAttribute(new Float32Array(g.getAttribute('position').count * 4), 4)
    for (let i = 0; i < coat.count; i++) coat.setXYZW(i, color.r, color.g, color.b, finish)
    return g.deleteAttribute('uv').setAttribute('coat', coat)
  })
  const merged = mergeGeometries(shapes)
  for (const g of shapes) g.dispose()
  return merged
}

function strut(a: Vector3, b: Vector3, radius: number, end = radius) {
  const mid = a.clone().lerp(b, 0.5)
  return new CylinderGeometry(end, radius, a.distanceTo(b), 8).rotateX(PI / 2)
    .lookAt(b.clone().sub(a)).translate(mid.x, mid.y, mid.z)
}

/** A spike in the soil, hung from three jointed legs. Every toe finds its own height on the slope. */
function geophone(foot: Vector3, tint: number): Piece[] {
  const at = (x: number, y: number, z: number) => new Vector3(foot.x + x, foot.y + y, foot.z + z)
  const drum = (r: number, h: number, y: number, end = r) => new CylinderGeometry(r, end, h, 14).translate(foot.x, foot.y + y, foot.z)
  const hoop = (r: number, y: number) => new TorusGeometry(r, 0.012, 6, 20).rotateX(PI / 2).translate(foot.x, foot.y + y, foot.z)
  const parts: Piece[] = [
    [drum(0.085, 0.11, 0.66), graphite], [drum(0.1, 0.03, 0.73), bone],
    [drum(0.062, 0.3, 0.44), alloy], [drum(0.066, 0.05, 0.4), tint, LIT],
    [drum(0.05, 0.34, 0.14, 0.004), graphite], [hoop(0.067, 0.3), bronze], [hoop(0.067, 0.54), bronze],
    [strut(at(0, 0.74, 0), at(0, 1.12, 0), 0.009), alloy],
    [new SphereGeometry(0.034, 10, 8).translate(foot.x, foot.y + 1.14, foot.z), tint, LIT],
    [new BoxGeometry(0.13, 0.09, 0.05).rotateX(-0.5).translate(foot.x, foot.y + 0.8, foot.z + 0.07), graphite],
    [new BoxGeometry(0.1, 0.055, 0.01).rotateX(-0.5).translate(foot.x, foot.y + 0.815, foot.z + 0.097), tint, LIT],
  ]
  for (let i = 0; i < 3; i++) {
    const a = i * tau / 3 + 0.5, x = cos(a), z = sin(a)
    const hip = at(0.08 * x, 0.65, 0.08 * z), knee = at(0.4 * x, 0.52, 0.4 * z), toe = at(0.56 * x, 0, 0.56 * z)
    toe.y = groundY(toe.x, toe.z) + 0.02
    parts.push([strut(hip, knee, 0.021), alloy], [strut(knee, toe, 0.017, 0.01), bone],
      [new SphereGeometry(0.032, 10, 8).translate(knee.x, knee.y, knee.z), bronze],
      [strut(at(0, 0.36, 0), knee.clone().lerp(toe, 0.3), 0.008), graphite],
      [new CylinderGeometry(0.03, 0.055, 0.025, 10).translate(toe.x, toe.y, toe.z), graphite])
  }
  return parts
}

const lip = 0.95
/** The door has its own frame, with +Z towards the artifact and y = 0 just above the highest soil it covers. */
function doorway() {
  const frame = new Group(), yaw = Math.atan2(-door.x, -door.z)
  const height = (r: number, a: number) => groundY(door.x + r * sin(a + yaw), door.z + r * cos(a + yaw))
  let top = -Infinity
  for (let i = 0; i < 16; i++) top = Math.max(top, height(lip, i * tau / 16), height(lip / 2, i * tau / 16))
  frame.position.copy(door).setY(top + 0.03)
  frame.rotation.y = yaw

  // Three arcs too regular for a crater floor.
  const positions: number[] = [], indices: number[] = []
  const row = 73
  for (let j = 0; j < 3; j++) for (let i = 0; i < row; i++) {
    const a = (j + 0.06 + 0.88 * i / (row - 1)) * tau / 3, n = positions.length / 3
    for (const r of [lip, lip + 0.028]) positions.push(r * sin(a), height(r, a) - top, r * cos(a))
    if (i) indices.push(n - 2, n - 1, n, n, n - 1, n + 1)
  }
  const seam = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3))
  seam.setIndex(indices)
  seam.computeVertexNormals()
  seam.setAttribute('uv', new Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2))

  const hoop = (r: number, tube: number, y: number) => new TorusGeometry(r, tube, 8, 56).rotateX(PI / 2).translate(0, y, 0)
  const parts: Piece[] = [
    [new CylinderGeometry(lip + 0.12, lip + 0.3, 1, 56, 1, true).translate(0, -0.18, 0), graphite],
    [hoop(lip, 0.115, 0.31), graphite], [hoop(lip - 0.08, 0.022, 0.37), bone, LIT], [hoop(lip + 0.17, 0.014, 0.12), bronze],
    [new CylinderGeometry(lip - 0.09, lip - 0.09, 0.34, 40, 1, true).scale(-1, 1, 1).translate(0, 0.17, 0), graphite],
    [new CircleGeometry(lip - 0.07, 40).rotateX(-PI / 2), graphite, SHAFT],
  ]
  for (const side of [-1, 1]) {
    const x = side * 0.27, rail = new CatmullRomCurve3([[0, -0.75], [0.6, -0.75], [1.12, -0.8], [1.28, -0.98], [1.12, -1.16], [0.1, -1.2]].map(([y, z]) => new Vector3(x, y, z)))
    parts.push([new TubeGeometry(rail, 28, 0.024, 8), bone])
    parts.push([new BoxGeometry(0.1, 0.14, 0.22).translate(side * 0.5, 0.34, -1.0), alloy])
  }
  for (const y of [0.2, 0.5, 0.8]) parts.push([strut(new Vector3(-0.27, y, -0.75), new Vector3(0.27, y, -0.75), 0.018), alloy])

  // Its origin is the hinge at the far side.
  const lid = new CylinderGeometry(lip + 0.02, lip - 0.08, 0.1, 56).translate(0, 0.05, lip)
  const cover: Piece[] = [[lid, graphite]]
  for (const r of [0.34, 0.6]) cover.push([hoop(r, 0.012, -0.004).translate(0, 0, lip), bone, LIT])
  for (let i = 0; i < 3; i++) {
    const a = i * tau / 3
    cover.push([new BoxGeometry(0.07, 0.05, 0.24).translate(0, -0.01, 0.73).rotateY(a).translate(0, 0, lip), bronze])
  }
  return { frame, seam: fittings([[seam, bone, SEAM]]), shaft: fittings(parts), lid: fittings(cover) }
}

/** The room is one lathe with twisted flutes. Each run of the profile meets the next at a crease. */
function* chamber() {
  const runs: [r: number, y: number, flute: number][][] = [
    [[0.001, -0.34, 0], [1.3, -0.34, 0], [2.5, -0.34, 0]], [[2.5, -0.34, 0], [2.56, 0.05, 0]], [[2.56, 0.05, 0], [2.92, 0.05, 0]], [[2.92, 0.05, 0], [2.98, 0, 0]],
    [2.98, 3.7, 4.5, 5.5, 6.7, 8, 9.2, 10.2, 11, 11.8, 12.5, 13.05].map(r => [r, 0, 0]),
    [[13.05, 0, 0], [13.08, 0.34, 0]], [[13.08, 0.34, 0], [13.5, 0.4, 0]],
    [[13.5, 0.4, 0], [13.85, 0.75, 0.3], [14, 1.3, 0.8], [14, 2, 1], [14, 2.8, 1], [14, 3.7, 1], [14, 4.7, 1], [13.95, 5.7, 1], [13.75, 6.7, 1], [13.2, 7.7, 1], [12.3, 8.7, 1], [11, 9.5, 1], [9.4, 10.15, 0.9], [7.6, 10.6, 0.75], [5.8, 10.9, 0.55], [4, 11.05, 0.35], [2.6, 11.1, 0.1]],
    [[2.6, 11.1, 0], [2.45, 11.9, 0]], [[2.45, 11.9, 0], [0.001, 12.1, 0]],
  ]
  const flutes = petals * 4, across = flutes * 8, parts: BufferGeometry[] = []
  for (const run of runs) {
    const positions: number[] = [], indices: number[] = []
    for (const [j, [r, y, flute]] of run.entries()) for (let i = 0; i <= across; i++) {
      const a = i * tau / across, edge = Math.abs((i % 8) / 4 - 1)
      const radius = r - 0.62 * flute * smoothstep(edge, 0.3, 1) ** 2
      const turn = a + 0.075 * y + 0.055 * Math.max(0, 14 - r) * Math.min(1, flute * 2)
      positions.push(radius * cos(turn), y, radius * sin(turn))
      const n = j * (across + 1) + i
      if (j && i) indices.push(n - across - 2, n - across - 1, n - 1, n - 1, n - across - 1, n)
    }
    const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3))
    g.setIndex(indices)
    g.computeVertexNormals()
    // Close the shading across the join of the lathe.
    const normal = g.getAttribute('normal'), a = new Vector3(), b = new Vector3()
    for (let i = 0; i < normal.count; i += across + 1) {
      a.fromBufferAttribute(normal, i).add(b.fromBufferAttribute(normal, i + across)).normalize()
      normal.setXYZ(i, a.x, a.y, a.z)
      normal.setXYZ(i + across, a.x, a.y, a.z)
    }
    parts.push(g)
    yield
  }
  const merged = mergeGeometries(parts)
  for (const g of parts) g.dispose()
  return merged
}

/** An instrument at the end of a stem from the wall. It touches no floor, so there is room to walk around and beneath. */
function dial(i: number): Piece[] {
  const at = consoles[i]!, light = LIT + 1 + i, tilt = -0.62
  const face = (g: BufferGeometry) => g.rotateX(PI / 2 + tilt)
  const hoop = (r: number, tube: number, y: number) => new TorusGeometry(r, tube, 8, 44).rotateX(PI / 2).translate(0, y, 0)
  const stem = new CatmullRomCurve3([[1.32, -0.12, -0.02], [1.24, -0.3, -0.12], [1.5, -0.62, -0.26], [2.5, -1.02, -0.42], [3.6, -1.75, -0.36], [4.5, -3.3, 0]]
    .map(([y, z, x]) => new Vector3(x, y! - at.y, z)))
  const parts: Piece[] = [
    [new TubeGeometry(stem, 40, 0.062, 10), graphite],
    [new SphereGeometry(0.15, 18, 12).translate(0, 0, -0.1), graphite],
    [face(new CylinderGeometry(0.42, 0.13, 0.14, 44).translate(0, -0.02, 0)), graphite],
    [face(hoop(0.42, 0.024, 0.05)), bronze], [face(hoop(0.335, 0.014, 0.058)), bone, light],
    [face(new SphereGeometry(0.115, 20, 10).scale(1, 0.55, 1).translate(0, 0.05, 0)), bone, light],
  ]
  // One small moon on the dial for each step of the sequence.
  for (let j = 0; j <= i; j++) parts.push([face(new SphereGeometry(0.03, 10, 8).translate(0, 0.07, 0.225).rotateY((j - i / 2) * 0.48)), bone, light])
  for (let j = 0; j < 24; j++) parts.push([face(new BoxGeometry(0.008, 0.012, j % 6 ? 0.03 : 0.055).translate(0, 0.055, 0.385).rotateY(j * tau / 24)), alloy])
  const yaw = Math.atan2(-at.x, -at.z)
  for (const [g] of parts) g.rotateY(yaw).translate(at.x, at.y, at.z)
  return parts
}

function way(): Piece[] {
  const hoop = (r: number, tube: number, y: number, z: number) => new TorusGeometry(r, tube, 8, 44).rotateX(PI / 2).translate(0, y, z)
  const parts: Piece[] = [
    [hoop(0.42, 0.018, 0.018, 12.55), bone, WARM],
    [new CylinderGeometry(0.66, 0.66, 2, 40, 1, true).translate(0, 8.6, 12.62), graphite],
    [hoop(0.66, 0.07, 7.6, 12.62), bronze],
    [new CircleGeometry(0.6, 40).rotateX(PI / 2).translate(0, 7.68, 12.62), bone, WARM],
  ]
  for (const side of [-1, 1]) {
    parts.push([strut(new Vector3(side * 0.27, 0.34, 13.12), new Vector3(side * 0.27, 7.75, 13.0), 0.027), alloy],
      [new BoxGeometry(0.035, 2.1, 0.05).translate(side * 0.46, 1.55, 13.3), bone, WARM])
  }
  for (let y = 0.6; y < 7.6; y += 0.32) parts.push([strut(new Vector3(-0.27, y, 13.1), new Vector3(0.27, y, 13.1), 0.018), y > 1 && y < 2.4 ? bone : alloy])
  return parts
}

// Which part of the sculpture a vertex belongs to. Rings are RING + 0, 1 and 2, and so are the beads they carry.
const RING = 1, BEAD = 4, CORE = 7, HUB = 8

/** The petals only carry (along, around, which). Their shader bends them, so the same black bud can open. */
function* sculpture() {
  const positions: number[] = [], normals: number[] = [], kinds: number[] = [], indices: number[] = []
  const rows = 52, around = 14
  for (let k = 0; k < petals; k++) {
    const first = positions.length / 3
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= around; i++) {
      positions.push(j / rows, i * tau / around, k)
      normals.push(0, 1, 0)
      kinds.push(0)
      const n = first + j * (around + 1) + i
      if (j && i) indices.push(n - around - 2, n - around - 1, n - 1, n - 1, n - around - 1, n)
    }
  }
  yield
  function add(g: BufferGeometry, kind: number) {
    const first = positions.length / 3
    positions.push(...g.getAttribute('position').array)
    normals.push(...g.getAttribute('normal').array)
    for (let i = positions.length / 3 - first; i > 0; i--) kinds.push(kind)
    for (const i of g.index!.array) indices.push(first + i)
    g.dispose()
  }
  for (const [i, r] of [1.06, 1.42, 1.8].entries()) {
    add(new TorusGeometry(r, 0.03, 8, 88).scale(1, 1, 2.3), RING + i)
    add(new SphereGeometry(0.125 - 0.02 * i, 20, 14).translate(0, r, 0), BEAD + i)
    // An uneven counterweight tells the rings apart while they tumble.
    add(new TorusGeometry(r, 0.062, 8, 10, 0.32 + 0.14 * i).rotateZ(-PI / 2 - 0.16 - 0.07 * i), RING + i)
  }
  add(new SphereGeometry(0.6, 40, 26), CORE)
  add(new SphereGeometry(0.56, 28, 14).scale(1, 0.32, 1), HUB)
  const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  g.setAttribute('kind', new Float32BufferAttribute(kinds, 1))
  return g.setIndex(indices)
}

// Everything is shaded in local metres, from each eye. The lamp follows the middle of the view.
const project = `
  varying vec3 at, face, ray, sight, spill;
  uniform vec3 uCentre, uCore, uLight[4], uConsole[3];
  uniform float uInside;
  void project() {
    vec4 view = modelViewMatrix * vec4(at,1.);
    float scale = length(modelViewMatrix[0].xyz);
    ray = view.xyz/scale;
    sight = -ray*mat3(modelViewMatrix)/scale;
    gl_Position = projectionMatrix*view;
  }
  // Four small lamps and whatever comes from the middle of the room.
  void light(vec3 n) {
    spill = vec3(.021,.026,.036)*(.8+.35*n.y)*(1.+uInside);
    if (uInside < .5) return;
    for (int i = 0; i < 4; i++) {
      vec3 to = (i < 3 ? uConsole[i]+vec3(0.,.25,0.) : vec3(0.,1.7,12.75))-at;
      float d2 = dot(to,to);
      spill += uLight[i]*(.35+.65*max(0.,dot(n,to)*inversesqrt(d2+.01)))*.62/(.5+d2);
    }
    vec3 to = uCentre-at;
    float d2 = dot(to,to);
    spill += uCore*(.1+.9*max(0.,dot(n,to)*inversesqrt(d2)))*2.4/(2.+.16*d2);
  }`

const shade = `
  varying vec3 at, face, ray, sight, spill;
  uniform vec3 uCentre, uCore, uLight[4], uConsole[3];
  uniform float uInside, uLamp, uTime;
  float beam() {
    float d2 = max(.001,dot(ray,ray));
    return uLamp*(.1+2.9*smoothstep(.84,.985,-ray.z*inversesqrt(d2)))/(1.+.045*d2);
  }
  // What polished black gives back: the lamps of the room, or the last light along the rim of the crater.
  vec3 mirrored(vec3 r) {
    if (uInside < .5) return vec3(.05,.065,.1)*exp(-22.*square(r.y-.12));
    vec3 c = vec3(.014,.018,.026)*smoothstep(-.2,.7,r.y);
    for (int i = 0; i < 3; i++) {
      float near = max(0.,dot(r,normalize(uConsole[i]-at)));
      c += uLight[i]*(.5*pow(near,90.)+.05*pow(near,9.));
    }
    float near = max(0.,dot(r,normalize(uCentre-at)));
    return c + uCore*(.6*pow(near,60.)+.12*pow(near,8.));
  }`

const metalVertex = project + `
  attribute vec4 coat;
  uniform vec4 uFresh;
  varying vec4 surface;
  void main() {
    at = position;
    // The geophone that was just put down spreads its legs.
    if (distance(at.xz,uFresh.xy) < .9) {
      at.xz = mix(uFresh.xy,at.xz,mix(.22,1.,uFresh.z));
      at.y += .3*(1.-uFresh.z);
    }
    face = normal;
    surface = coat;
    light(normal);
    project();
  }`

const metal = noiseGlsl + shade + `
  uniform vec3 uSeam;
  varying vec4 surface;
  const float across = ${(lip - 0.09).toFixed(3)};
  // The opening is a disc on the soil. Follow the sight line down an imaginary well behind it.
  vec3 well(vec3 d) {
    float a = max(1e-5,dot(d.xz,d.xz)), b = dot(at.xz,d.xz), c = dot(at.xz,at.xz)-across*across;
    float t = min((-b+sqrt(max(0.,b*b-a*c)))/a, 7./max(.02,-d.y));
    vec3 p = at+d*t;
    float deep = -p.y, pixel = .002*t+.004;
    vec3 warm = vec3(1.,.63,.29);
    if (deep > 6.99) return warm*(1.05-.5*smoothstep(.1,across,length(p.xz)));
    float hoop = abs(fract(deep/1.4)-.5)*1.4;
    vec3 c3 = warm*(.05+.32*smoothstep(1.,7.,deep)+.3*exp(-hoop*7.));
    c3 += warm*1.5*(1.-smoothstep(.02,.02+pixel*3.,hoop));
    if (p.z < 0. && abs(p.x) < .3) {
      float rung = abs(fract(deep/.3)-.5)*.3, rail = abs(abs(p.x)-.27);
      float bar = max(1.-smoothstep(.016,.016+pixel,rung),1.-smoothstep(.02,.02+pixel,rail));
      c3 = mix(c3*.5,vec3(.92,.8,.6)*(.35+.1*deep),bar);
    }
    return c3;
  }
  void main() {
    vec3 V = normalize(sight), N = normalize(face), c = surface.rgb;
    float facing = clamp(dot(N,V),0.,1.);
    int finish = int(surface.a+.5);
    if (finish == ${SHAFT}) c = well(-V);
    else if (finish == ${SEAM}) c = uSeam;
    else if (finish == ${LIT}) c *= .7+.8*facing;
    else if (finish > ${LIT}) c *= uLight[finish-2]*(.45+facing);
    else {
      float lamp = beam(), sheen = .06+.6*pow(1.-facing,5.);
      c = c*(spill*1.6+lamp*facing) + lamp*(.05*pow(facing,8.)+.32*pow(facing,90.));
      c += mirrored(reflect(-V,N))*(sheen+surface.rgb*.6);
    }
    gl_FragColor = vec4(c,1.);
  }`

const bloomVertex = project + `
  attribute float kind;
  uniform vec4 uBlade, uBend;
  uniform mat3 uRing[3];
  uniform float uScale, uTurn;
  varying vec3 grain;
  varying float part;
  // uBlade is the foot (radius, height), length and half width. uBend is the first heading, how far it curls, twist and
  // how much of the narrow foot is cut away. A petal follows an arc in its own upright plane, and that plane turns with it.
  vec3 petal(float s, float q, float k) {
    if (uInside < .5 && k == 2.) s *= .57; // time has broken one of them
    float bend = uBend.y, heading = uBend.x+bend*s;
    vec2 p = uBlade.xy + uBlade.z/bend*vec2(sin(heading)-sin(uBend.x),cos(uBend.x)-cos(heading));
    float w = uBlade.w*sin(3.1*mix(uBend.w,1.,s))+.006;
    if (k == 2. && uInside < .5) w *= 1.-smoothstep(.52,.57,s+.03*cos(q));
    float x = w*cos(q);
    p += vec2(sin(heading),-cos(heading))*(.13*w*sin(q)-.34*x*x/(w+.25));
    float a = (k*${(tau / petals).toFixed(6)})+uTurn+uBend.z*s;
    return vec3(p.x*cos(a)-x*sin(a),p.y,p.x*sin(a)+x*cos(a));
  }
  void main() {
    part = kind;
    if (kind < .5) {
      float s = clamp(position.x,.001,.999), e = s > .5 ? -.004 : .004;
      at = petal(s,position.y,position.z);
      face = normalize(cross(petal(s,position.y+.02,position.z)-at,(petal(s+e,position.y,position.z)-at)*sign(e))+1e-9);
      grain = vec3(s,cos(position.y),sin(position.y));
    } else {
      grain = position;
      if (kind < ${CORE - 0.5}) {
        mat3 turn = uRing[int(kind+.5) < ${BEAD} ? int(kind+.5)-${RING} : int(kind+.5)-${BEAD}];
        face = turn*normal;
        at = uCentre+turn*position*uScale;
      } else {
        face = normal;
        at = position*(kind > ${HUB - 0.5} ? 1. : uScale)+(kind > ${HUB - 0.5} ? vec3(0.,uBlade.y,0.) : uCentre);
      }
    }
    light(face);
    project();
  }`

const bloomFragment = noiseGlsl + shade + `
  uniform vec3 uLit;
  uniform float uAwake;
  varying vec3 grain;
  varying float part;
  void main() {
    vec3 N = normalize(face), V = normalize(sight), c;
    int kind = int(part+.5);
    float facing = clamp(dot(N,V),0.,1.), lamp = beam(), rim = pow(1.-facing,5.);
    vec3 to = uCentre-at;
    float d2 = dot(to,to), toward = dot(N,to)*inversesqrt(d2+.001);
    vec3 glow = uCore*max(0.,toward)*1.6/(.7+.3*d2);
    if (kind == ${CORE}) {
      float edge = pow(1.-facing,2.4);
      c = uCore*mix(1.7*edge,1.5+.5*facing,uAwake) + lamp*.5*pow(facing,120.);
    } else if (kind >= ${BEAD} && kind < ${CORE}) {
      int i = kind-${BEAD};
      c = uLight[i]*(.35+1.5*uLit[i])*(.55+.6*facing) + lamp*(.02+.3*pow(facing,40.));
    } else if (kind >= ${RING} && kind < ${BEAD}) {
      vec3 tint = mix(vec3(.62,.56,.47),vec3(.42,.27,.13),float(kind-${RING})*.5);
      c = tint*(spill*1.4+glow+lamp*(.25+.6*facing)) + lamp*.4*pow(facing,50.) + mirrored(reflect(-V,N))*tint*1.4;
      float groove = 1.-smoothstep(.008,.013+fwidth(grain.z),abs(grain.z));
      c += uLight[kind-${RING}]*uLit[kind-${RING}]*groove*.9;
    } else {
      // Black glass outside, worn gold within.
      float inner = kind == ${HUB} ? 0. : 1.-smoothstep(-.12,.08,grain.z);
      float wear = noise(at*3.1)+.5*noise(at*9.7);
      vec3 tint = mix(vec3(.018,.021,.027),vec3(.55,.34,.145)*(.85+.4*wear),inner);
      float dust = (1.-uInside)*(1.-smoothstep(.1,1.9,at.y+wear*.9))*(1.-inner)*(.35+.65*max(0.,N.y+.45));
      tint = mix(tint,vec3(.21,.205,.195),dust*.8);
      c = tint*(spill*(1.+inner)+glow+lamp*(.2+.8*facing));
      float gloss = (1.-dust)*(1.-.75*inner);
      c += lamp*gloss*(.035*pow(facing,5.)+.09*pow(facing,24.)+.9*pow(facing,260.));
      c += mirrored(reflect(-V,N))*(.12+rim*.9+inner*tint*1.2)*(1.-dust);
      c += (1.-dust)*rim*vec3(.028,.036,.055);
      if (kind == 0) {
        // Broken hairlines, like the grooves of a recording. A thought runs along them now and then.
        float lane = grain.y*4.5, fine = fwidth(lane), track = floor(lane);
        float line = (1.-smoothstep(.03,.045+fine,abs(fract(lane)-.5)))*(1.-smoothstep(.25,.7,fine));
        float code = step(-.35,random3(ivec3(int(floor(grain.x*54.)),int(track)+9,3)).x);
        float pass = pow(max(0.,.5+.5*sin(grain.x*7.+track*.55-uTime*.42)),22.);
        vec3 ink = mix(vec3(.23,.42,.62),uCore,uInside);
        c += line*code*(1.-dust)*ink*mix(.035+.75*pass,.09+.13*max(inner,uAwake)+pass,uInside)*(1.+.8*inner);
      }
    }
    gl_FragColor = vec4(c,1.);
  }`

const shellVertex = project + `
  void main() {
    at = position;
    face = normal;
    light(normal);
    project();
  }`

const shell = noiseGlsl + shade + `
  uniform vec3 uLit;
  uniform float uAwake, uOpen, uTurn;
  float stroke(float d, float w, float pixel) { return (1.-smoothstep(w,w+pixel,d))*min(1.,2.*w/pixel+.25); }
  void main() {
    vec3 N = normalize(face), V = normalize(sight);
    vec2 p = at.xz;
    float r = length(p), pixel = length(fwidth(at))+1e-5, lamp = beam();
    float broad = noise(at*.62), fine = noise(at*vec3(7.,2.6,7.))*(1.-smoothstep(.05,.22,pixel));
    bool ground = at.y < .02 && r > 2.9;
    vec3 stone = mix(vec3(.052,.058,.07),vec3(.105,.108,.112),smoothstep(-.6,.7,broad+.4*fine));
    vec3 emit = vec3(0.);
    float gloss = .22, inlay = 0.;
    if (ground) {
      // Three orbits laid in the floor, crossed by a line from each instrument.
      float orbit = min(min(abs(r-4.3),abs(r-6.5)),abs(r-9.1));
      inlay = max(stroke(orbit,.014,pixel),stroke(abs(r-12.55),.05,pixel));
      stone *= 1.-.45*stroke(abs(abs(r-7.8)-3.9),.02,pixel);
      for (int i = 0; i < 3; i++) {
        vec2 d = normalize(uConsole[i].xz);
        float along = dot(p,d), side = abs(p.x*d.y-p.y*d.x), mask = step(3.,along)*step(along,length(uConsole[i].xz)+.05);
        float lane = stroke(side,.022,pixel)*mask;
        inlay = max(inlay,max(lane,stroke(abs(side-.13),.007,pixel)*mask));
        float node = abs(length(p-d*(i == 0 ? 4.3 : i == 1 ? 6.5 : 9.1))-.24);
        inlay = max(inlay,stroke(node,.02,pixel));
        float flow = .55+.45*pow(max(0.,.5+.5*sin(along*2.1+uTime*2.3)),4.);
        emit += uLight[i]*uLit[i]*((lane*1.1+.05*exp(-side*side*22.)*mask)*flow+stroke(node,.02,pixel));
      }
      gloss = .55+.3*fine;
    } else if (r < 2.6 && at.y < 0.) {
      float wave = stroke(abs(fract(r*4.)-.5)*.25,.012,pixel);
      emit += uCore*(.1+.5*wave)*(1.-.25*r);
    } else if (at.y > .3) {
      // Fine courses climb the wall. Points of light wait in the stone of the vault.
      float course = abs(fract(at.y*1.6+.12*broad)-.5)/1.6;
      stone *= 1.-.35*stroke(course,.008,pixel);
      if (at.y < .42) emit += vec3(.05,.085,.12)*stroke(abs(r-13.3),.05,pixel);
      vec3 cell = normalize(at-vec3(0.,2.,0.))*31., star = random3(ivec3(floor(cell)));
      float spot = length(fract(cell)-.5-.3*star), size = max(.1,length(fwidth(cell))*.7);
      float turn = .5+.5*sin(star.y*20.+uTime*.7);
      emit += mix(vec3(.5,.75,1.),vec3(1.,.8,.5),star.z*.5+.5)*(1.-smoothstep(.3*size,size,spot))*smoothstep(1.4,3.4,at.y)
        *step(.1,star.x)*(.06+uAwake*(.8+1.4*turn));
    }
    stone = mix(stone,vec3(.46,.33,.19),inlay);
    float facing = clamp(dot(N,V),0.,1.);
    vec3 lit = spill*2.1;
    // The opened petals wheel as shadows over the wall.
    float gap = smoothstep(-.35,.55,cos(${petals}.*(atan(p.y,p.x)-uTurn)-3.));
    lit *= 1.-.42*uOpen*uAwake*(1.-gap)*smoothstep(3.,9.,r);
    vec3 c = stone*(lit+lamp*(.25+.75*facing)*(1.+.35*fine)) + emit;
    float fresnel = .05+.7*pow(1.-facing,5.);
    c += mirrored(reflect(-V,normalize(N+.05*vec3(fine,0.,broad*.4))))*gloss*(fresnel+.12+inlay*.4);
    c += lamp*gloss*.05*pow(facing,30.);
    gl_FragColor = vec4(c,1.);
  }`

/** Soft light around five lamps, and dust in the still air of the room, in one additive draw. */
function haze() {
  const quad = new PlaneGeometry(2, 2), g = new InstancedBufferGeometry(), seeds: number[] = []
  g.setIndex(quad.index)
  g.setAttribute('position', quad.getAttribute('position'))
  for (let i = 0; i < 5; i++) seeds.push(0, 0, 0, i)
  for (let i = 0; i < 260; i++) seeds.push((i * 0.61803) % 1, (i * 0.7549 + 0.3) % 1, (i * 0.5698 + 0.1) % 1, -1)
  g.instanceCount = seeds.length / 4
  return g.setAttribute('seed', new InstancedBufferAttribute(new Float32Array(seeds), 4))
}

const hazeVertex = `
  uniform vec4 uGlow[5];
  uniform vec3 uShine[5], uCore;
  uniform float uTime, uInside, uAwake, uLamp;
  attribute vec4 seed;
  varying vec2 across;
  varying vec3 tint;
  void main() {
    float scale = length(modelViewMatrix[0].xyz), size, pull = 0.;
    vec4 view;
    if (seed.w < -.5) {
      // Slow orbits around the sculpture. They lift once it wakes.
      float r = 2.6+9.*seed.x, a = seed.y*6.2832+uTime*.11/sqrt(r);
      float y = .3+fract(seed.z+uTime*(.002+.016*uAwake))*8.;
      view = modelViewMatrix*vec4(r*cos(a),y,r*sin(a),1.);
      float d = length(view.xyz)/scale;
      size = uInside*max(.007,.0022*d);
      tint = (uCore*.5+vec3(.05,.06,.075)+vec3(.24,.22,.19)*uLamp)*smoothstep(.5,1.6,d)/(1.+.03*d*d);
    } else {
      int i = int(seed.w);
      view = modelViewMatrix*vec4(uGlow[i].xyz,1.);
      float d = length(view.xyz)/scale;
      size = uGlow[i].w;
      tint = uShine[i]*smoothstep(.4,i == 0 ? 1.4 : 4.,d);
      // Bring it in front of whatever holds the lamp, without a change in apparent size.
      if (i > 0) pull = min(.6,(i < 4 ? .2 : 1.3)/max(d,.01));
    }
    across = position.xy;
    view.xyz *= 1.-pull;
    view.xy += across*size*scale*(1.-pull);
    gl_Position = projectionMatrix*view;
  }`
const hazeFragment = `
  varying vec2 across;
  varying vec3 tint;
  void main() {
    float d2 = dot(across,across), fade = max(0.,1.-d2);
    gl_FragColor = vec4(tint*fade*fade/(1.+14.*d2),1.);
  }`

const amber = new Color(1, 0.4, 0.05), mint = new Color(0.1, 1, 0.55), warm = new Color(1, 0.6, 0.27)
const pale = new Color(0.4, 0.62, 0.95), gold = new Color(1, 0.72, 0.36)

// [foot radius, foot height, length, half width], [heading, curl, twist, cut]
type Pose = readonly [blade: Vector4, bend: Vector4]
const bud: Pose = [new Vector4(0.35, 0.95, 6.9, 0.56), new Vector4(0, PI, 1.25, 0)]
const flower: Pose = [new Vector4(0.35, 0.95, 6.9, 0.74), new Vector4(0.42, 1.02, 0.6, 0)]
const spire: Pose = [new Vector4(2.55, -0.7, 8.3, 1.02), new Vector4(1.27, 1.12, 1.75, 0.42)]

export class Vault {
  readonly root = new Group()
  private readonly uniforms = {
    uTime: { value: 0 }, uInside: { value: 0 }, uLamp: { value: 0 }, uAwake: { value: 0 }, uOpen: { value: 0 },
    uCentre: { value: new Vector3() }, uCore: { value: new Color() }, uConsole: { value: consoles },
    uLight: { value: Array.from({ length: 4 }, () => new Color()) }, uLit: { value: new Vector3() }, uSeam: { value: new Color() },
    uBlade: { value: new Vector4() }, uBend: { value: new Vector4() }, uScale: { value: 1 }, uTurn: { value: 0 },
    uRing: { value: Array.from({ length: 3 }, () => new Matrix3()) }, uFresh: { value: new Vector4(0, 0, 1) },
    uGlow: { value: Array.from({ length: 5 }, () => new Vector4()) }, uShine: { value: Array.from({ length: 5 }, () => new Color()) },
  }
  private readonly metal = paint({ uniforms: this.uniforms, vertexShader: metalVertex, fragmentShader: metal })
  private readonly outside = new Group()
  private readonly inside = new Group()
  private readonly geophones = new Mesh(new BufferGeometry(), this.metal)
  private readonly seam: Mesh
  private readonly shaft: Mesh
  private readonly lid: Mesh
  private readonly haze: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private readonly feet: Vector3[] = []
  private time?: number
  private hatch = 0
  /** Seconds since the choice was made. */
  private since = 0
  private spin = 0
  private rollTime = 0
  private readonly turn = new Quaternion()
  private readonly rest = new Quaternion()
  private readonly pose = new Matrix4()

  static *prepare(): Generator<void, Vault> {
    const room = yield* chamber()
    yield
    const fixtures: Piece[] = way()
    for (let i = 0; i < 3; i++) {
      yield
      fixtures.push(...dial(i))
    }
    yield
    const furniture = fittings(fixtures)
    yield
    const bloom = yield* sculpture()
    yield
    const entrance = doorway()
    yield
    return new Vault(room, furniture, bloom, entrance)
  }

  private constructor(room: BufferGeometry, furniture: BufferGeometry, bloom: BufferGeometry, entrance: ReturnType<typeof doorway>) {
    const { uniforms, metal } = this
    const petals = new Mesh(bloom, paint({ uniforms, vertexShader: bloomVertex, fragmentShader: bloomFragment }))
    this.haze = new Mesh(haze(), paint({ uniforms, ...additive, vertexShader: hazeVertex, fragmentShader: hazeFragment }))
    // Their shaders place them, so the bounds of the raw vertices mean nothing.
    petals.frustumCulled = this.haze.frustumCulled = false
    this.seam = new Mesh(entrance.seam, metal)
    this.shaft = new Mesh(entrance.shaft, metal)
    this.lid = new Mesh(entrance.lid, metal)
    this.lid.position.set(0, 0.36, -lip)
    this.shaft.add(this.lid)
    entrance.frame.add(this.seam, this.shaft)
    this.geophones.visible = false
    this.outside.add(this.geophones, entrance.frame)
    this.inside.add(new Mesh(room, paint({ uniforms, vertexShader: shellVertex, fragmentShader: shell })), new Mesh(furniture, metal))
    this.root.add(this.outside, this.inside, petals, this.haze)
  }

  update(u: Umbra, lamp: boolean): void {
    const v = this.uniforms, first = this.time === undefined
    const dt = clamp(u.time - (this.time ?? u.time), 0, 0.1)
    this.time = v.uTime.value = u.time
    v.uInside.value = u.inside ? 1 : 0
    v.uLamp.value = lamp ? 1 : 0
    this.outside.visible = !u.inside
    this.inside.visible = u.inside

    // A place seen again shows how it was left, without playing the change once more.
    this.since = u.choice ? first ? 60 : this.since + dt : 0
    const lit = v.uLit.value
    for (let i = 0; i < 3; i++) {
      const to = u.tuned > i ? 1 : 0
      lit.setComponent(i, first ? to : damp(lit.getComponent(i), to, 1.3, dt))
    }
    this.plant(u, first, dt)
    this.openDoor(u)
    this.stir(u, (lit.x + lit.y + lit.z) / 3, dt)
    this.shine(u)
    blend(this.haze.material, exposure.value >= 0)
  }

  /** Build the survey again whenever a geophone is put down or taken back. */
  private plant({ instruments }: Umbra, first: boolean, dt: number) {
    const fresh = this.uniforms.uFresh.value
    fresh.z = Math.min(1, fresh.z + dt * 1.1)
    if (instruments.length === this.feet.length && instruments.every((p, i) => p.equals(this.feet[i]!))) return
    const added = !first && instruments.length > this.feet.length
    this.feet.length = 0
    this.feet.push(...instruments.map(p => p.clone()))
    this.geophones.geometry.dispose()
    this.geophones.visible = this.feet.length > 0
    if (!this.feet.length) return
    this.geophones.geometry = fittings(this.feet.flatMap((p, i) => geophone(p, survey[i]!)))
    const last = this.feet.at(-1)!
    fresh.set(last.x, last.z, added ? 0 : 1, 0)
  }

  private openDoor(u: Umbra) {
    this.hatch = u.hatch
    const rise = ease(Math.min(1, this.hatch * 2)), swing = ease(clamp(this.hatch * 2 - 1, 0, 1))
    this.shaft.visible = this.hatch > 0
    this.shaft.position.y = -1.5 * (1 - rise)
    this.lid.rotation.x = -1.9 * swing
    this.uniforms.uSeam.value.copy(pale).multiplyScalar(0.03 + 0.012 * this.feet.length + 0.02 * sin(u.time * 0.9) ** 8 + 1.2 * this.hatch)
  }

  /** Pose the sculpture. Each tuned instrument brings one ring to rest facing the way in. */
  private stir(u: Umbra, tuned: number, dt: number) {
    const v = this.uniforms, t = u.time
    const open = u.choice ? 0.1 + 0.9 * ease(clamp(this.since / 7, 0, 1)) : 0.1 * tuned
    const wake = u.choice === 'wake' ? smoothstep(this.since, 2, 8) : 0
    const gasp = u.choice === 'rest' ? smoothstep(this.since, 1, 5) * (1 - smoothstep(this.since, 6, 12)) : 0
    const quiet = u.choice === 'rest' ? smoothstep(this.since, 6, 12) : 0
    this.spin = (this.spin + dt * .035 * (1 - quiet)) % tau
    this.rollTime += dt * wake
    v.uAwake.value = Math.max(wake, 0.5 * gasp)
    v.uOpen.value = open
    if (u.inside) {
      v.uBlade.value.lerpVectors(bud[0], flower[0], open)
      v.uBend.value.lerpVectors(bud[1], flower[1], open)
      v.uCentre.value.set(0, 3.2 + 0.06 * sin(t * 0.5) * (1 - quiet), 0)
      v.uCore.value.copy(pale).lerp(gold, Math.max(wake, gasp))
        .multiplyScalar(lerp(0.2 + 0.4 * tuned, 0.025, quiet) + wake * (2.1 + 0.18 * sin(t * 1.1)) + gasp * 0.9)
      v.uTurn.value = this.spin
    } else {
      v.uBlade.value.copy(spire[0])
      v.uBend.value.copy(spire[1])
      v.uCentre.value.set(0, 2.3, 0)
      v.uCore.value.copy(pale).multiplyScalar(0.3 + 0.12 * sin(t * 0.37))
      v.uTurn.value = 0.4
    }
    v.uScale.value = u.inside ? 1 : 0.85
    for (let i = 0; i < 3; i++) {
      const pace = u.inside ? 0.16 : 0.05, spin = (i % 2 ? -1 : 1) * t * pace
      this.turn.setFromAxisAngle(axes[i]!, 1.1 + i * 1.9 + spin)
      // Three full moons in a row, one ring behind the other. Awake, they keep time around the core.
      this.rest.setFromAxisAngle(side, -0.12).multiply(roll.setFromAxisAngle(ahead, this.rollTime * (0.3 - 0.08 * i) * (i % 2 ? -1 : 1)))
      if (u.inside) this.turn.slerp(this.rest, ease(v.uLit.value.getComponent(i)))
      v.uRing.value[i]!.setFromMatrix4(this.pose.makeRotationFromQuaternion(this.turn))
    }
  }

  private shine(u: Umbra) {
    const { uLight, uLit, uGlow, uShine, uCore, uCentre, uAwake } = this.uniforms
    const dim = u.choice === 'rest' ? lerp(1, 0.12, smoothstep(this.since, 6, 12)) : 1
    for (let i = 0; i < 3; i++) {
      const next = !u.choice && u.tuned === i
      const strength = next ? 0.85 + 0.5 * sin(u.time * 3.2) : lerp(0.2, 0.9, uLit.value.getComponent(i))
      uLight.value[i]!.copy(amber).lerp(mint, uLit.value.getComponent(i)).multiplyScalar(strength * dim)
    }
    uLight.value[3]!.copy(warm).multiplyScalar(1.15)

    const { x, y, z } = uCentre.value
    uGlow.value[0]!.set(x, y, z, u.inside ? 2.3 + 2.6 * uAwake.value : 1.9)
    uShine.value[0]!.copy(uCore.value).multiplyScalar(u.inside ? 0.75 : 0.5)
    for (let i = 0; i < 3; i++) {
      const glow = uGlow.value[i + 1]!, shine = uShine.value[i + 1]!, foot = this.feet[i]
      if (u.inside) {
        glow.set(consoles[i]!.x, consoles[i]!.y, consoles[i]!.z, 0.95)
        shine.copy(uLight.value[i]!).multiplyScalar(0.3)
      } else if (foot) {
        glow.set(foot.x, foot.y + 1.14, foot.z, 0.42)
        shine.setHex(survey[i]!).multiplyScalar(0.55 + 0.3 * sin(u.time * 2.4 - i * 2.1) ** 6)
      } else glow.w = 0
    }
    if (u.inside) {
      uGlow.value[4]!.set(0, 1.6, 13.1, 1.7)
      uShine.value[4]!.copy(warm).multiplyScalar(0.3)
    } else {
      uGlow.value[4]!.set(door.x, this.seam.parent!.position.y + 0.55, door.z, 2.3 * this.hatch)
      uShine.value[4]!.copy(warm).multiplyScalar(0.4 * this.hatch)
    }
  }

  dispose(): void {
    disposeModel(this.root)
    this.root.clear()
  }
}

const side = new Vector3(1, 0, 0), ahead = new Vector3(0, 0, 1), roll = new Quaternion()
const axes = [new Vector3(0.8, 0.5, 0.33).normalize(), new Vector3(-0.35, 0.9, 0.25).normalize(), new Vector3(0.62, -0.2, 0.76).normalize()] as const
