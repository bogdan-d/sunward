import { BufferAttribute, BufferGeometry, CustomBlending, DataTexture, DoubleSide, Group, LinearFilter, MathUtils, Matrix3, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, Quaternion, RGBAFormat, ShaderMaterial, Sphere, Vector2, Vector3, Vector4, type IUniform } from 'three'
import type { Heights } from '../sim/elevation.ts'
import type { FieldSite } from '../sim/expeditions.ts'
import type { Surface } from '../sim/surface.ts'
import { FINISH, model, type Model } from './expedition-models.ts'
import lamps from './glsl/lamps.glsl?raw'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'

const { clamp } = MathUtils
type Uniforms = Record<string, IUniform>

/** Sites are drawn within this range in km, and built a little earlier. */
const SIGHT = 2.5, PREPARE = 3.2
/** Milliseconds of building per frame. */
const SLICE = 1.5
/** The prepared ground around a site reaches this far, in metres. */
const REACH = 15, CELLS = 48
/** The shadow map covers a square of ±CAST metres and heights from −1 m to 15 m. */
const CAST = 16, TEXELS = 256, TALL = 16
/** Half the gauge and half the tread width of the tracks, in metres. */
const GAUGE = 1.08, TREAD = 0.21

/**
 * The ground mesh drops short wavelengths with distance. These are the point spacings, in km, for which each site keeps the
 * height of its ground. Between them, `level` finds the one the mesh has there, so nothing floats or sinks from afar.
 */
const SPACINGS = [0, 0.0008, 0.0032, 0.0128] as const
const NEAREST = 0.0046
const level = (distance: number) => clamp(Math.log2(Math.max(1e-9, distance) / NEAREST) / 2, 0, 3)
function atLevel(h: ArrayLike<number>, l: number, first = 0) {
  const i = Math.min(2, Math.floor(l)), a = h[first + i]!
  return a + (h[first + i + 1]! - a) * (l - i)
}

const shared = `
  uniform vec3 uSun, uLight, uHaze, uViewer, uAnchor;
  varying vec3 vSoil;
  uniform float uAir, uFog, uTime, uFound;
  uniform vec4 uGuides[4];
  uniform mat3 uFrame;
  uniform sampler2D uCastMap;
  uniform vec2 uCast;
  uniform bool uShaded;
  float daylight() { return smoothstep(-.04,.025,dot(normalize(uAnchor),uSun)); }
  // The lamps wait in slow amber and burn a steady cyan once the site is in the log.
  vec3 signal() { return mix(vec3(1.,.36,.055)*(.62+.38*cos(uTime*2.1)), vec3(.3,.8,1.), uFound); }
  vec3 guides(vec3 p, vec3 n) {
    float sum = 0.;
    for (int i = 0; i < 4; i++) {
      vec3 ray = uGuides[i].xyz - p;
      float d2 = dot(ray,ray);
      sum += uGuides[i].w * max(0.,.25+.75*dot(n,ray)*inversesqrt(d2+.001)) / (.35+d2);
    }
    return (1.5-1.15*daylight()) * signal() * sum;
  }
  vec4 shadows(vec2 q) {
    vec2 uv = q / ${(2 * CAST).toFixed(1)} + .5;
    vec2 edge = smoothstep(vec2(0.),vec2(.05),uv) * smoothstep(vec2(0.),vec2(.05),1.-uv);
    return texture2D(uCastMap,uv) * edge.x * edge.y;
  }`

// The same mixture of the surface map and the local tint as the ground nearby.
const local = `
  uniform sampler2D uMap;
  uniform vec3 uTint, uAnchor;
  varying vec3 vSoil;
  vec3 soil() {
    vec3 up = normalize(uAnchor);
    vec2 at = vec2(atan(-up.z,up.x)*.159154943+.5, asin(clamp(up.y,-1.,1.))*.318309886+.5);
    return mix(textureLod(uMap,at,0.).rgb,uTint,.48);
  }`

const kitVertex = local + `
  attribute vec4 tint;
  uniform vec3 uPlace;
  uniform mat3 uFrame;
  varying vec3 vAt, vLocal, vN;
  varying vec4 vCoat;
  varying vec2 vUv;
  void main() {
    vLocal = position;
    vN = normal;
    vCoat = tint;
    vSoil = soil();
    vUv = uv;
    vAt = uPlace + uFrame * position * .001;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  }`

const is = (finish: keyof typeof FINISH) => `finish == ${FINISH[finish]}`
const kitFragment = noiseGlsl + lamps + shared + `
  uniform float uGrime;
  varying vec3 vAt, vLocal, vN;
  varying vec4 vCoat;
  varying vec2 vUv;

  vec3 bump(vec3 n, float h, vec3 dx, vec3 dy, float most) {
    vec3 a = cross(dy,n), b = cross(n,dx);
    float det = dot(dx,a);
    vec3 slope = (dFdx(h)*a + dFdy(h)*b) * sign(det) / max(1e-7,abs(det));
    return normalize(n - clamp(slope,vec3(-most),vec3(most)));
  }

  void main() {
    int finish = int(vCoat.a+.5);
    vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
    vec3 dx = dFdx(vLocal), dy = dFdy(vLocal), p = vLocal;
    float pixel = max(length(dx),length(dy));
    vec3 toEye = uViewer - vAt;
    vec3 eye = normalize(toEye * uFrame), sun = uSun * uFrame;
    float day = daylight(), high = max(0.,sun.y) * day;
    vec3 sky = uHaze * uAir;
    vec3 c = vCoat.rgb;
    float open = 1., gloss = 0., dust = uGrime;

    if (${is('rock')}) {
      // Drifts have no bedding. They stay smooth, and only the rock chips and cracks.
      float hard = step(.01,vCoat.b);
      vec3 facet = normalize(cross(dx,dy));
      n = normalize(mix(n, facet*(dot(facet,n) < 0. ? -1. : 1.), .5*hard));
      float a = noise(p*.83+3.7), b = noise(p*3.7), grit = 0.;
      if (pixel < .09) grit = noise(p*17.)*(1.-smoothstep(.02,.09,pixel));
      float seam = sin(p.y*8.4 + a*3.1 + b*.8) * (1.-smoothstep(.09,.33,pixel));
      float crack = (1.-smoothstep(.0,.05,abs(noise(p*vec3(.55,.19,.55)+.12*b+9.)))) * smoothstep(-.1,.3,a) * hard;
      n = bump(n, (a*.13 + b*.055)*(.25+.75*hard) + grit*.011 + vCoat.b*seam*.026 - crack*.045, dx, dy, .75);
      c = vSoil * vCoat.r * (1. + (.3*a + .3*b)*(.3+.7*hard) + .3*grit) * (1. - .26*vCoat.b*(.5+.5*seam)) * (1.-.4*crack);
      c = mix(c, c*vec3(1.17,.86,.72), uAir*vCoat.b*.5*smoothstep(-.2,.5,a));
      open = vCoat.g;
      dust = .5*vCoat.g;
    } else if (${is('foil')}) {
      // Loose blanket: broad pillows between sharp creases.
      float fold = abs(noise(p*4.1)), crease = pixel < .06 ? abs(noise(p*13.+5.))*(1.-smoothstep(.015,.06,pixel)) : 0.;
      n = bump(n, -.085*fold - .017*crease, dx, dy, .85);
      c *= .78 + .5*fold;
      gloss = 1.;
      dust *= .5;
    } else if (${is('metal')}) {
      gloss = .42;
    } else if (${is('glass')}) {
      gloss = .75;
      dust *= .7;
    } else if (${is('cell')}) {
      vec2 grid = vUv*vec2(9.,6.), wide = max(fwidth(grid),vec2(.001));
      vec2 line = smoothstep(vec2(.45)-wide,vec2(.47)+wide,abs(fract(grid)-.5));
      float shown = 1.-smoothstep(.25,.7,max(wide.x,wide.y));
      c = mix(c*(.85+.3*fract(sin(dot(floor(grid),vec2(41.,17.)))*97.)*shown), vec3(.31,.36,.42), max(line.x,line.y)*shown*.75);
      gloss = .5;
    } else c *= .95 + .11*noise(p*6.);

    // Fine soil settles on whatever faces up and climbs the foot of the walls.
    float film = smoothstep(.15,.95,n.y)*.95 + .55*exp(-max(0.,p.y)*1.9);
    c = mix(c, vSoil*(${is('rock')} ? .97 : 1.08), clamp(dust*film*(.8+.65*noise(p*2.3)),0.,.93));
    gloss *= 1.-.7*clamp(dust*film,0.,1.);

    float lit = max(0.,dot(n,sun)) * day;
    if (uShaded && lit > 0.) {
      vec2 q = p.xz + n.xz*.08 + uCast*p.y;
      float roof = shadows(q).g * ${TALL.toFixed(1)} - 1.;
      lit *= 1. - smoothstep(.22,.42,roof-p.y);
    }
    vec3 ambient = mix(vec3(.07,.088,.128),vec3(.082,.098,.128),day)*(.62+.38*n.y) + .24*sky;
    // Sunlit soil lights the undersides.
    ambient += vSoil*uLight*high*.17*(.55-.45*n.y);
    vec3 work = lamps(vAt,uFrame*n) * min(1.,open*2.2) + guides(p,n)*min(1.,.1+open);
    vec3 color = c * (ambient*open*open + uLight*lit*open + work);
    if (gloss > 0.) {
      vec3 r = reflect(-eye,n);
      vec3 soil = vSoil*(ambient + .8*uLight*high), space = vec3(.014,.018,.026) + .75*sky;
      float rim = pow(1.-clamp(dot(n,eye),0.,1.),4.);
      vec3 mirror = mix(soil,space,smoothstep(-.12,.12,r.y)) + uLight*lit*(2.6*pow(max(0.,dot(r,sun)),26.)) + work*.35*pow(max(0.,dot(n,eye)),6.);
      color = mix(color, mirror*mix(c*1.35,vec3(1.),${is('glass')} ? .3+.7*rim : .12*rim), gloss*(${is('glass')} ? .85 : .62));
    }
    if (${is('lamp')}) color = signal()*3.4;
    if (${is('dark')}) color = vec3(.0012);
    gl_FragColor = vec4(mix(color,uHaze,1.-exp(-uFog*length(toEye))),1.);
  }`

const soilVertex = local + `
  attribute vec3 lift;
  attribute vec4 mark;
  uniform vec3 uPlace, uViewer;
  uniform mat3 uFrame;
  varying vec3 vAt, vLocal;
  varying vec4 vMark;
  void main() {
    vLocal = position;
    vMark = mark;
    vSoil = soil();
    vAt = uPlace + uFrame * position * .001;
    vec3 up = normalize(uAnchor), to = vAt - uViewer;
    float above = -dot(to,up), range = length(to + up*above);
    // The same distances as in level().
    float l = clamp(log2(max(range,1e-9)/${NEAREST})*.5,0.,3.);
    vec3 p = position;
    p.y += l < 1. ? lift.x*l : l < 2. ? mix(lift.x,lift.y,l-1.) : mix(lift.y,lift.z,l-2.);
    vec4 view = modelViewMatrix * vec4(p,1.);
    // Clear the flat triangles of the ground mesh, which grow with distance.
    view.xyz *= 1. - clamp(.2*range*range*1e6/max(1e3,above*1e6),.045,.12);
    gl_Position = projectionMatrix * view;
  }`

const soilFragment = noiseGlsl + lamps + shared + `
  varying vec3 vAt, vLocal;
  varying vec4 vMark;
  void main() {
    vec3 up = vec3(0.,1.,0.), p = vLocal;
    vec3 sun = uSun * uFrame, sky = uHaze*uAir;
    float day = daylight(), light = max(0.,sun.y)*day*max(uLight.r,uLight.g);
    // How much darker the ground becomes without the Sun.
    float share = light / (light+.075+.22*max(sky.r,sky.g));
    float veil = 0.;
    vec3 glow = vec3(0.);
    int kind = int(vMark.z+.5);
    // Prints are shallow bowls. One wall catches the Sun, and the other hides from it.
    vec2 across = vec2(cos(vMark.w),-sin(vMark.w)), along = vec2(sin(vMark.w),cos(vMark.w));
    float slant = length(sun.xz) / max(.18,sun.y) * day;
    vec2 aim = normalize(sun.xz+1e-5);
    if (kind == 0) {
      float edge = 1.-smoothstep(.72,1.,length(p.xz)/${REACH.toFixed(1)});
      vec2 map = shadows(p.xz).ba;
      float shade = uShaded ? shadows(p.xz + uCast*p.y).r : 0.;
      float wear = .17*smoothstep(-.1,.45,noise(vec3(p.xz*.55,2.))+.25*noise(vec3(p.xz*2.7,8.)))*exp(-dot(p.xz,p.xz)*.021);
      veil = 1.-(1.-shade*share)*(1.-.72*map.x)*(1.-wear);
      vec3 work = lamps(vAt,uFrame*up);
      glow = vSoil*(guides(p,up)*(1.-.6*map.x) + work*shade*share*.9);
      veil *= edge;
      glow *= edge;
    } else if (kind == 1) {
      // A boot sole with bars across it.
      vec2 q = vMark.xy*vec2(1.,1.16);
      q.x *= 1.12+.3*smoothstep(.5,-.5,abs(q.y+.15));
      float rim = length(q), inside = 1.-smoothstep(.78,.95,rim);
      float bars = .72+.28*smoothstep(-.3,.3,sin(vMark.y*21.));
      float wall = dot(normalize(vMark.xy+1e-5),vec2(dot(aim,across),dot(aim,along)));
      veil = inside*(.34*bars + .4*smoothstep(.25,.9,rim)*max(0.,wall)*min(1.,slant));
    } else if (kind == 2) {
      // Scooped or dragged soil.
      vec2 q = abs(vMark.xy);
      float inside = (1.-smoothstep(.55,.85,q.x+.12*noise(p*7.)))*(1.-smoothstep(.72,.98,q.y));
      float wall = vMark.x*dot(aim,across);
      veil = inside*(.42+.4*max(0.,wall)*min(1.,slant));
    } else {
      // Grousers press chevrons into the tread and push up a crumbling berm on both sides.
      float x = vMark.x, bed = 1.-smoothstep(.66,.8,abs(x));
      float rate = fwidth(vMark.y)*4.6;
      float tooth = mix(.55,smoothstep(.12,.3,abs(fract(vMark.y*4.6+.55*abs(x))-.5)),1.-smoothstep(.2,.65,rate));
      float side = sign(x)*dot(aim,across)*min(1.,slant);
      float berm = smoothstep(.62,.8,abs(x))*(1.-smoothstep(.82,1.,abs(x)));
      float worn = smoothstep(-.52,-.1,noise(vec3(p.xz*.37,4.))+.3*noise(vec3(p.xz*1.9,1.)));
      veil = bed*(.36+.24*tooth+.22*smoothstep(.3,.7,abs(x))*max(0.,side)) + berm*(.1+.34*max(0.,side));
      veil *= mix(.45,1.,worn);
      glow = vSoil*uLight*light*berm*worn*.3*(.35+max(0.,-side));
    }
    float clear = exp(-uFog*length(uViewer-vAt));
    // How bright the ground is, for paint() to mix the veil on a headset.
    behind = max(vSoil.r,vSoil.g)*(light+.08+.2*sky.r) + sky.r*(1.-clear);
    gl_FragColor = vec4(glow*clear, clamp(veil,0.,.97)*clear);
  }`

/** Height of the ground around a site at each level, in metres from its centre. */
class Plot {
  readonly heights = new Float32Array((CELLS + 1) ** 2 * 4)
  readonly up = new Vector3()
  readonly east = new Vector3()
  readonly south = new Vector3()
  readonly rotation = new Quaternion()
  /** From the centre of the world to the site at each level, in km. */
  readonly radii: number[]

  constructor(private readonly ground: Surface, { local }: FieldSite) {
    this.up.copy(local).normalize()
    this.east.set(this.up.z, 0, -this.up.x)
    if (this.east.lengthSq() < 1e-20) this.east.set(0, 0, -1)
    this.east.normalize()
    this.south.crossVectors(this.east, this.up)
    this.rotation.setFromRotationMatrix(new Matrix4().makeBasis(this.east, this.up, this.south))
    this.radii = SPACINGS.map(s => ground.radius(this.up, s))
  }

  /** Measure one point at every level, in metres. */
  sample(x: number, z: number, out: Float32Array | number[], first: number) {
    const r = this.radii[0]!
    point.copy(this.up).multiplyScalar(r).addScaledVector(this.east, x / 1000).addScaledVector(this.south, z / 1000).normalize()
    const drop = point.dot(this.up)
    for (let i = 0; i < 4; i++) out[first + i] = (this.ground.radius(point, SPACINGS[i]) * drop - r) * 1000
  }

  *survey() {
    for (let j = 0; j <= CELLS; j++) {
      for (let i = 0; i <= CELLS; i++) this.sample((i / CELLS * 2 - 1) * REACH, (j / CELLS * 2 - 1) * REACH, this.heights, (j * (CELLS + 1) + i) * 4)
      yield
    }
  }

  at(x: number, z: number, l = 0) {
    const u = clamp((x / REACH + 1) / 2, 0, 1) * CELLS, v = clamp((z / REACH + 1) / 2, 0, 1) * CELLS
    const i = Math.min(CELLS - 1, Math.floor(u)), j = Math.min(CELLS - 1, Math.floor(v)), fx = u - i, fz = v - j
    const h = (a: number, b: number) => this.heights[((j + b) * (CELLS + 1) + i + a) * 4 + l]!
    return (h(0, 0) * (1 - fx) + h(1, 0) * fx) * (1 - fz) + (h(0, 1) * (1 - fx) + h(1, 1) * fx) * fz
  }

  /** East and south of the centre, in metres. */
  locate(local: Vector3): [number, number] {
    const r = this.radii[0]! * 1000
    return [local.dot(this.east) * r, local.dot(this.south) * r]
  }

  /** Rest hardware on a plane through the ground under it, or level on a foundation near the top of the slope. */
  pose({ footprint, leans }: Model, yaw: number) {
    let sum = 0, a = 0, b = 0, square = 0, top = -Infinity
    const count = 24
    for (let i = 0; i < count; i++) {
      const t = i * 2 * Math.PI / 8, r = footprint * (1 + Math.floor(i / 8)) / 3, x = Math.cos(t) * r, z = Math.sin(t) * r, h = this.at(x, z)
      top = Math.max(top, h)
      sum += h; a += h * x; b += h * z; square += x * x
    }
    const lean = new Vector3(-a / square, 0, -b / square).clampLength(0, leans ? 0.24 : 0)
    const tilt = new Quaternion().setFromUnitVectors(Y, lean.setY(1).normalize())
    return new Matrix4().compose(new Vector3(0, leans ? sum / count : MathUtils.lerp(sum / count, top, 0.75), 0), tilt.multiply(new Quaternion().setFromAxisAngle(Y, yaw)), new Vector3(1, 1, 1))
  }
}

const Y = new Vector3(0, 1, 0)
const point = new Vector3(), normal = new Vector3(), turn = new Matrix3(), offset = new Vector3(), away = new Vector3()

/** Put the pieces in place and pack them into one buffer, a piece at a time. */
function* pack({ pieces }: Model, plot: Plot, pose: Matrix4) {
  let vertices = 0, corners = 0
  const shapes: BufferGeometry[] = []
  for (const { make } of pieces) {
    const geometry = make(), count = geometry.getAttribute('position').count
    shapes.push(geometry)
    vertices += count
    corners += geometry.index?.count ?? count
    yield
  }
  const position = new Float32Array(vertices * 3), normals = new Float32Array(vertices * 3), tint = new Float32Array(vertices * 4), uv = new Float32Array(vertices * 2)
  const index = new Uint32Array(corners)
  let v = 0, c = 0
  turn.setFromMatrix4(pose)
  const lean = turn.clone()
  for (const [k, { stand, color, finish }] of pieces.entries()) {
    const geometry = shapes[k]!, { position: p, normal: n, uv: t, tint: own } = geometry.attributes as Record<string, BufferAttribute | undefined>
    const count = p!.count, height = typeof stand === 'string' ? 0 : plot.at(...stand)
    for (let i = 0; i < count; i++) {
      point.fromBufferAttribute(p!, i)
      normal.fromBufferAttribute(n!, i)
      if (stand === 'rigid') {
        point.applyMatrix4(pose)
        normal.applyMatrix3(lean)
      } else point.y += stand === 'drape' ? plot.at(point.x, point.z) : height
      point.toArray(position, (v + i) * 3)
      normal.toArray(normals, (v + i) * 3)
      if (t) uv.set([t.getX(i), t.getY(i)], (v + i) * 2)
      if (own) tint.set([own.getX(i), own.getY(i), own.getZ(i), own.getW(i)], (v + i) * 4)
      else tint.set([color.r, color.g, color.b, finish], (v + i) * 4)
    }
    const corner = geometry.index
    if (corner) for (let i = 0; i < corner.count; i++) index[c++] = v + corner.getX(i)
    else for (let i = 0; i < count; i++) index[c++] = v + i
    v += count
    yield
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(position, 3))
  g.setAttribute('normal', new BufferAttribute(normals, 3))
  g.setAttribute('tint', new BufferAttribute(tint, 4))
  g.setAttribute('uv', new BufferAttribute(uv, 2))
  g.setIndex(new BufferAttribute(index, 1))
  g.computeBoundingSphere()
  return g
}

/** Everything pressed into or cast onto the ground: a patch for shadows, and quads for prints and tracks. */
class Soil {
  private readonly position: number[] = []
  private readonly lift: number[] = []
  private readonly mark: number[] = []
  private readonly index: number[] = []
  get next() { return this.position.length / 3 }

  add(x: number, z: number, h: ArrayLike<number>, first: number, u: number, v: number, kind: number, yaw: number) {
    const y = h[first]!
    this.position.push(x, y + 0.015, z)
    this.lift.push(h[first + 1]! - y, h[first + 2]! - y, h[first + 3]! - y)
    this.mark.push(u, v, kind, yaw)
  }

  quad(a: number, b: number, c: number, d: number) { this.index.push(a, c, b, b, c, d) }

  geometry() {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3))
    g.setAttribute('lift', new BufferAttribute(new Float32Array(this.lift), 3))
    g.setAttribute('mark', new BufferAttribute(new Float32Array(this.mark), 4))
    g.setIndex(this.index)
    // The shader moves vertices to other levels and towards the eye.
    g.computeBoundingSphere()
    g.boundingSphere = new Sphere(g.boundingSphere!.center, g.boundingSphere!.radius * 1.15 + 4)
    return g
  }
}

function* soil(plot: Plot, { prints }: Model, route: readonly Vector2[] | undefined) {
  const s = new Soil(), row = CELLS + 1
  for (let j = 0; j <= CELLS; j++) for (let i = 0; i <= CELLS; i++) {
    s.add((i / CELLS * 2 - 1) * REACH, (j / CELLS * 2 - 1) * REACH, plot.heights, (j * row + i) * 4, 0, 0, 0, 0)
    // The marks fade out before the corners.
    if (i && j && Math.hypot(i - (CELLS + 1) / 2, j - (CELLS + 1) / 2) < CELLS / 2 + 1) s.quad((j - 1) * row + i - 1, (j - 1) * row + i, j * row + i - 1, j * row + i)
  }
  yield
  const h = [0, 0, 0, 0]
  for (const { x, z, yaw, kind } of prints) {
    const [w, l] = kind === 'boot' ? [0.075, 0.17] : [0.09, 0.34], n = s.next, cos = Math.cos(yaw), sin = Math.sin(yaw)
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const px = x + cos * w * u + sin * l * v, pz = z - sin * w * u + cos * l * v
      for (let i = 0; i < 4; i++) h[i] = plot.at(px, pz, i)
      s.add(px, pz, h, 0, u, v, kind === 'boot' ? 1 : 2, yaw)
    }
    s.quad(n, n + 1, n + 2, n + 3)
  }
  yield
  if (!route) return s.geometry()
  let along = 0
  for (let i = 0; i < route.length; i++) {
    const { x, y } = route[i]!, a = route[Math.max(0, i - 1)]!, b = route[Math.min(route.length - 1, i + 1)]!
    const yaw = Math.atan2(b.x - a.x, b.y - a.y), cos = Math.cos(yaw), sin = Math.sin(yaw), n = s.next
    if (i) along += Math.hypot(x - a.x, y - a.y)
    for (const side of [-GAUGE, GAUGE]) for (const u of [-1, 1]) {
      const off = side + u * TREAD, px = x + cos * off, pz = y - sin * off
      plot.sample(px, pz, h, 0)
      s.add(px, pz, h, 0, u, along, 3, yaw)
    }
    if (i) for (const k of [0, 2]) s.quad(n + k - 4, n + k - 3, n + k, n + k + 1)
    if (i % 6 === 0) yield
  }
  return s.geometry()
}

/** The way from the crawler past the airlock of the habitat to the mouth of the cave, in metres around the crawler. */
function wayfaring(plot: Plot, sites: readonly FieldSite[]) {
  const home = sites.find(s => s.kind === 'habitat'), end = sites.find(s => s.kind === 'cave')
  const stops = [home, end].flatMap(s => s ? [plot.locate(s.local)] : [])
  if (!stops.length) return
  // Each place is passed or reached on its south side, outside the walls.
  const clear = 8.9
  const via = [new Vector2(0, 0), ...stops.map(([x, z], i) => new Vector2(x, z + (home && !i ? 11.5 : 9)))]
  const path: Vector2[] = []
  for (let leg = 1; leg < via.length; leg++) {
    const a = via[leg - 1]!, b = via[leg]!, before = via[leg - 2] ?? a, after = via[leg + 1] ?? b
    const length = a.distanceTo(b), count = Math.ceil(length / 0.8)
    const nx = (b.y - a.y) / length, ny = -(b.x - a.x) / length
    for (let i = leg > 1 ? 1 : 0; i <= count; i++) {
      const t = i / count, t2 = t * t, t3 = t2 * t
      const blend = (p: 'x' | 'y') => 0.5 * (2 * a[p] + (b[p] - before[p]) * t + (2 * before[p] - 5 * a[p] + 4 * b[p] - after[p]) * t2 + (3 * a[p] - before[p] - 3 * b[p] + after[p]) * t3)
      // Nobody drives in a straight line for long.
      const weave = Math.sin(t * Math.PI) ** 2 * Math.sin(t * length * 0.11 + leg) * Math.min(1.8, length * 0.03)
      path.push(new Vector2(blend('x') + nx * weave, blend('y') + ny * weave))
    }
  }
  for (const p of path) for (const [x, z] of stops) {
    const dx = p.x - x, dz = p.y - z, d = Math.hypot(dx, dz) || 1, far = (d ** 6 + clear ** 6) ** (1 / 6)
    p.set(x + dx / d * far, z + dz / d * far)
  }
  return path
}

/**
 * Draw the silhouette of a site onto the level through its centre along one direction, a slice at a time. Each texel keeps
 * the greatest height that casts on it, so the same map shades the ground and the hardware itself.
 */
function* silhouette(solid: BufferGeometry, floor: Float32Array, cast: Vector2, map: Float32Array, below = Infinity) {
  const p = solid.getAttribute('position').array, tint = solid.getAttribute('tint').array, index = solid.index!.array, scale = TEXELS / (2 * CAST)
  const x = [0, 0, 0], y = [0, 0, 0], h = [0, 0, 0]
  const stamp = (u: number, v: number, height: number) => {
    const i = Math.floor(u), j = Math.floor(v)
    if (i < 0 || j < 0 || i >= TEXELS || j >= TEXELS) return
    const k = j * TEXELS + i
    if (height > map[k]!) map[k] = height
  }
  map.fill(-1)
  for (let t = 0; t < index.length; t += 3) {
    if (t % 3600 === 0) yield
    // Sand drifts belong to the ground.
    if (tint[index[t]! * 4 + 3] === FINISH.rock && !tint[index[t]! * 4 + 2]) continue
    let above = -Infinity, lowest = Infinity
    for (let k = 0; k < 3; k++) {
      const i = index[t + k]!, height = Math.max(p[i * 3 + 1]!, floor[i]!)
      above = Math.max(above, p[i * 3 + 1]! - floor[i]!)
      lowest = Math.min(lowest, height - floor[i]!)
      h[k] = height
      x[k] = (p[i * 3]! + cast.x * height + CAST) * scale
      y[k] = (p[i * 3 + 2]! + cast.y * height + CAST) * scale
    }
    if (above <= 0.02 || lowest > below) continue
    const x0 = Math.max(0, Math.floor(Math.min(...x as [number]))), x1 = Math.min(TEXELS - 1, Math.floor(Math.max(...x as [number])))
    const y0 = Math.max(0, Math.floor(Math.min(...y as [number]))), y1 = Math.min(TEXELS - 1, Math.floor(Math.max(...y as [number])))
    if (x0 > x1 || y0 > y1) continue
    const area = (x[1]! - x[0]!) * (y[2]! - y[0]!) - (x[2]! - x[0]!) * (y[1]! - y[0]!)
    const longest = Math.max(x1 - x0, y1 - y0)
    if (Math.abs(area) < 2 * longest + 2) {
      // Struts are thinner than a texel, so follow their edges.
      for (let k = 0; k < 3; k++) {
        const m = (k + 1) % 3, steps = Math.min(TEXELS * 2, Math.ceil(Math.max(Math.abs(x[m]! - x[k]!), Math.abs(y[m]! - y[k]!))))
        for (let s = 0; s <= steps; s++) {
          const f = steps ? s / steps : 0
          stamp(x[k]! + (x[m]! - x[k]!) * f, y[k]! + (y[m]! - y[k]!) * f, h[k]! + (h[m]! - h[k]!) * f)
        }
      }
    }
    if (!area) continue
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const b = ((i + 0.5 - x[0]!) * (y[2]! - y[0]!) - (x[2]! - x[0]!) * (j + 0.5 - y[0]!)) / area
      const c = ((x[1]! - x[0]!) * (j + 0.5 - y[0]!) - (i + 0.5 - x[0]!) * (y[1]! - y[0]!)) / area
      if (b >= 0 && c >= 0 && b + c <= 1) stamp(i, j, h[0]! + (h[1]! - h[0]!) * b + (h[2]! - h[0]!) * c)
    }
  }
}

const scratch = new Float32Array(TEXELS * TEXELS), covered = new Float32Array(TEXELS * TEXELS), smooth = new Float32Array(TEXELS * TEXELS)

/** Soften the outline of a silhouette over a few texels. */
function* soften(map: Float32Array, reach: number) {
  for (let i = 0; i < map.length; i++) covered[i] = map[i]! > -1 ? 1 : 0
  for (const step of [1, TEXELS]) {
    for (let i = 0; i < covered.length; i++) {
      let sum = 0, weight = 0
      const line = step === 1 ? i % TEXELS : Math.floor(i / TEXELS)
      for (let k = -reach; k <= reach; k++) {
        if (line + k < 0 || line + k >= TEXELS) continue
        const w = reach + 1 - Math.abs(k)
        sum += covered[i + k * step]! * w
        weight += w
      }
      smooth[i] = sum / weight
      if (i % 16384 === 0) yield
    }
    covered.set(smooth)
  }
}

class Site {
  readonly plot: Plot
  readonly solid: Mesh<BufferGeometry, ShaderMaterial>
  readonly ground: Mesh<BufferGeometry, ShaderMaterial>
  ready = false
  range = Infinity
  private floor = new Float32Array(0)
  private readonly map = new DataTexture(new Uint8Array(TEXELS * TEXELS * 4), TEXELS, TEXELS, RGBAFormat)
  private readonly sun = new Vector3()
  private readonly own = {
    uFound: { value: 0 }, uGrime: { value: 0 }, uGuides: { value: Array.from({ length: 4 }, () => new Vector4(0, 0, 0, 0)) },
    uFrame: { value: new Matrix3() }, uCastMap: { value: this.map }, uCast: { value: new Vector2() }, uShaded: { value: false },
  }

  constructor(ground: Surface, readonly site: FieldSite, private readonly sites: readonly FieldSite[], uniforms: Uniforms, found: boolean) {
    this.plot = new Plot(ground, site)
    this.map.magFilter = this.map.minFilter = LinearFilter
    this.own.uFound.value = found ? 1 : 0
    this.own.uFrame.value.setFromMatrix4(new Matrix4().makeRotationFromQuaternion(this.plot.rotation))
    this.solid = new Mesh(new BufferGeometry(), paint({
      uniforms: { ...uniforms, ...this.own, uPlace: { value: new Vector3() } }, vertexShader: kitVertex, fragmentShader: kitFragment,
      // Drawn after the ground and its marks, which reach a little towards the eye.
      side: DoubleSide, transparent: true, depthWrite: true,
    }))
    this.ground = new Mesh(new BufferGeometry(), paint({
      uniforms: { ...uniforms, ...this.own, uPlace: { value: new Vector3() } }, vertexShader: soilVertex, fragmentShader: soilFragment,
      side: DoubleSide, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    }))
    this.ground.renderOrder = -3
    this.solid.renderOrder = -2.5
    for (const mesh of [this.solid, this.ground]) {
      mesh.visible = false
      mesh.quaternion.copy(this.plot.rotation)
      mesh.scale.setScalar(0.001)
    }
  }

  *build() {
    const { plot, site, own } = this
    yield* plot.survey()
    const made = model(site)
    yield
    const route = site.kind === 'rover' ? wayfaring(plot, this.sites) : undefined
    // The crawler stopped with its bow away from its tracks.
    const second = route?.[Math.min(4, route.length - 1)]
    const pose = plot.pose(made, second ? Math.atan2(second.x, second.y) : 0)
    own.uGrime.value = made.grime
    made.lamps.slice(0, 4).forEach(({ at, stand, strength }, i) => {
      if (stand === 'rigid') at.applyMatrix4(pose)
      else at.y += stand === 'drape' ? plot.at(at.x, at.z) : plot.at(...stand)
      own.uGuides.value[i]!.set(at.x, at.y, at.z, strength)
    })
    this.solid.geometry = yield* pack(made, plot, pose)
    yield
    const p = this.solid.geometry.getAttribute('position'), floor = this.floor = new Float32Array(p.count)
    for (let i = 0; i < p.count; i++) floor[i] = plot.at(p.getX(i), p.getZ(i))
    yield
    this.ground.geometry = yield* soil(plot, made, route)
    // Contact with the ground stays the same whatever the Sun does.
    const data = this.map.image.data!
    yield* silhouette(this.solid.geometry, floor, new Vector2(), scratch, 0.75)
    yield* soften(scratch, 5)
    for (let i = 0; i < covered.length; i++) data[i * 4 + 2] = covered[i]! * 255
    this.map.needsUpdate = true
    this.ready = true
  }

  /** The Sun in body coordinates has moved far enough to show. */
  stale(sun: Vector3) { return sun.dot(this.plot.up) > 0 && this.sun.distanceToSquared(sun) > 0.00012 }

  *shade(sun: Vector3) {
    const { map, own, plot } = this, at = sun.clone(), data = map.image.data!
    this.sun.copy(at)
    const cast = new Vector2(at.dot(plot.east), at.dot(plot.south)).multiplyScalar(-1 / Math.max(0.07, at.dot(plot.up)))
    yield* silhouette(this.solid.geometry, this.floor, cast, scratch)
    yield* soften(scratch, 1)
    for (let i = 0; i < covered.length; i++) {
      data[i * 4] = covered[i]! * 255
      data[i * 4 + 1] = clamp((scratch[i]! + 1) / TALL, 0, 1) * 255
    }
    map.needsUpdate = true
    own.uCast.value.copy(cast)
    own.uShaded.value = true
  }

  /** Distance to the viewer over the ground, in km. */
  approach(viewer: Vector3, anchor: Vector3) {
    offset.copy(this.plot.up).multiplyScalar(this.plot.radii[0]!).sub(anchor)
    away.subVectors(offset, viewer)
    this.range = away.length()
  }

  place(anchor: Vector3, found: boolean) {
    const { plot, solid, ground, own, range } = this
    solid.visible = ground.visible = this.ready && range < SIGHT
    if (!solid.visible) return
    const over = Math.sqrt(Math.max(0, away.lengthSq() - away.dot(plot.up) ** 2))
    ground.position.copy(offset)
    solid.position.copy(plot.up).multiplyScalar(atLevel(plot.radii, level(over))).sub(anchor)
    for (const mesh of [solid, ground]) mesh.material.uniforms.uPlace!.value.copy(mesh.position)
    own.uFound.value += ((found ? 1 : 0) - own.uFound.value) * 0.06
  }

  dispose() {
    for (const mesh of [this.solid, this.ground]) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    this.map.dispose()
  }
}

/**
 * Field destinations on the surface: two draws for each one in sight. Models are in metres, with +X east, +Y up and −Z north
 * of the site. They are built once, a slice per frame, as the viewer comes near.
 */
export class Expeditions {
  /** Add this under the root of the landscape. */
  readonly root = new Group()
  private ground?: Surface
  private heights?: Heights
  private sites?: readonly FieldSite[]
  private readonly spots: Site[] = []
  private work?: Generator<undefined, void>

  /** The uniforms of the ground mesh, which the landscape keeps up to date. */
  constructor(private readonly uniforms: Uniforms) {}

  /** Call once per frame after the uniforms are set. `sites` must stay the same array while the world does. */
  update(ground: Surface, anchor: Vector3, sites: readonly FieldSite[], found: ReadonlySet<string>) {
    if (this.ground !== ground || this.heights !== ground.heights || this.sites !== sites) {
      this.clear()
      this.ground = ground
      this.heights = ground.heights
      this.sites = sites
      for (const site of sites) this.spots.push(new Site(ground, site, sites, this.uniforms, found.has(site.key)))
      for (const { solid, ground: marks } of this.spots) this.root.add(marks, solid)
    }
    if (!this.spots.length) return
    const viewer: Vector3 = this.uniforms.uViewer!.value, sun: Vector3 = this.uniforms.uSun!.value
    let next: Site | undefined
    for (const spot of this.spots) {
      spot.approach(viewer, anchor)
      spot.place(anchor, found.has(spot.site.key))
      const waiting = spot.ready ? spot.range < 0.6 && spot.stale(sun) : spot.range < PREPARE
      if (waiting && (!next || spot.range < next.range)) next = spot
    }
    this.work ??= next?.ready ? next.shade(sun) : next?.build()
    const until = performance.now() + SLICE
    while (this.work && performance.now() < until) if (this.work.next().done) this.work = undefined
  }

  clear() {
    this.work = undefined
    for (const spot of this.spots) spot.dispose()
    this.spots.length = 0
    this.ground = this.heights = this.sites = undefined
  }
}
