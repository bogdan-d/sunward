import { BackSide, BoxGeometry, BufferAttribute, BufferGeometry, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, MathUtils, Mesh, RepeatWrapping, Vector3 } from 'three'
import { groundY } from '../sim/umbra.ts'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { disposeModel, paint } from './paint.ts'

const { sin, cos, PI } = Math
const { smoothstep, lerp } = MathUtils

function randoms(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

// Shattered spurs run down from the lip into a skirt of scree. The low saddle faces north.
function wall(a: number, t: number, chip: number) {
  const fold = a + .055 * sin(7 * a + 3 * t) + .03 * t
  const ridge = 1 - Math.abs(sin(13 * fold + 1.4 * cos(5 * a)))
  const spur = ridge * 24 + 7 * sin(33 * fold + 5 * t) + 4 * sin(68 * a - 7 * t) + chip
  const crest = 72 + 16 * sin(3 * a + .4) + 13 * cos(7 * a) + spur
  const saddle = 11 + .7 * sin(61 * a) + .14 * chip
  const height = lerp(saddle, crest, smoothstep(1 - cos(a), .012, .16))
  const slope = t * t * (2 - t) + .035 * sin(19 * t + 5 * a) * sin(PI * t)
  return height * slope
}

function* terrain() {
  const steps = QUEST ? 224 : 320, floor = 57, rows = floor + 40, count = rows * steps + 1
  const points = new BufferAttribute(new Float32Array(count * 3), 3)
  const normals = new BufferAttribute(new Float32Array(count * 3), 3)
  const indices = new Uint16Array((2 * rows - 1) * steps * 3)
  const random = randoms(145)
  points.setXYZ(0, 0, groundY(0, 0), 0)
  normals.setXYZ(0, 0, 1, 0)
  let k = 0
  for (let j = 1; j <= rows; j++) {
    if (j % 3 === 0) yield
    const t = Math.max(0, (j - floor) / (rows - floor))
    for (let i = 0; i < steps; i++) {
      const a = i * 2 * PI / steps
      const r = t ? floor + t * (93 + 13 * sin(4 * a) + 6 * cos(11 * a)) : j
      const x = r * sin(a), z = -r * cos(a)
      const y = t ? wall(a, t, (random() - .5) * 7) + (1 - t) * groundY(x, z) : groundY(x, z)
      const left = 1 + (j - 1) * steps + i, right = i + 1 === steps ? left - i : left + 1
      points.setXYZ(left, x, y, z)
      indices[k++] = j === 1 ? 0 : left - steps
      indices[k++] = right
      indices[k++] = left
      if (j > 1) {
        indices[k++] = left - steps
        indices[k++] = right - steps
        indices[k++] = right
      }
    }
  }

  // Central differences keep the seam closed and let preparation yield between rings.
  const along = new Vector3(), across = new Vector3(), p = new Vector3()
  for (let j = 1; j <= rows; j++) {
    if (j % 6 === 0) yield
    for (let i = 0; i < steps; i++) {
      const v = 1 + (j - 1) * steps + i
      along.fromBufferAttribute(points, i + 1 === steps ? v - i : v + 1)
        .sub(p.fromBufferAttribute(points, i ? v - 1 : v + steps - 1))
      across.fromBufferAttribute(points, j === rows ? v : v + steps)
        .sub(p.fromBufferAttribute(points, j === 1 ? 0 : v - steps))
      along.cross(across).normalize()
      normals.setXYZ(v, along.x, along.y, along.z)
    }
  }
  return new BufferGeometry().setIndex(new BufferAttribute(indices, 1))
    .setAttribute('position', points).setAttribute('normal', normals)
}

// Tileable relief of small impacts, from the hollow out to the raised ejecta rim.
// Pack slopes, dust and reflective grains together so all three fade at a distance.
function* regolith() {
  const size = 256, random = randoms(61), heights = new Float32Array(size * size)
  const index = (x: number, y: number) => (x & 255) + (y & 255) * size
  for (let i = 0; i < 460; i++) {
    if (i % 40 === 0) yield
    const cx = Math.floor(random() * size), cy = Math.floor(random() * size)
    const r = 2 + 15 * random() ** 5, reach = Math.ceil(1.3 * r)
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
      const d = (x * x + y * y) / (r * r)
      const h = Math.min(d - .58, .38 * (1.5 - d))
      if (d < 1.5) {
        const at = index(cx + x, cy + y)
        heights[at] = heights[at]! + h * r * .34
      }
    }
  }
  const bytes = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++) {
    if (y % 16 === 0) yield
    for (let x = 0; x < size; x++) {
      const at = index(x, y)
      bytes[at * 4] = 128 + (heights[index(x - 1, y)]! - heights[index(x + 1, y)]!) * 60
      bytes[at * 4 + 1] = 128 + (heights[index(x, y - 1)]! - heights[index(x, y + 1)]!) * 60
      bytes[at * 4 + 2] = 74 + 108 * random() + 38 * heights[at]!
      bytes[at * 4 + 3] = 255 * random()
    }
  }
  const texture = new DataTexture(new Uint8Array(bytes.buffer), size, size)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = texture.needsUpdate = true
  return texture
}

const rockVertex = `
  bool isPerspectiveMatrix(mat4 m) { return m[2][3] == -1.; }
  #include <logdepthbuf_pars_vertex>
  varying vec3 at, face, sight;
  varying float forward;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.);
    float scale = length(modelViewMatrix[0].xyz);
    vec3 ray = view.xyz / scale;
    sight = -ray * mat3(modelViewMatrix) / scale;
    forward = -ray.z;
    at = position;
    face = normal;
    gl_Position = projectionMatrix * view;
    #include <logdepthbuf_vertex>
  }`

const rockFragment = noiseGlsl + `
  #include <logdepthbuf_pars_fragment>
  varying vec3 at, face, sight;
  varying float forward;
  uniform bool lamp;
  uniform vec3 earth, sun;
  uniform sampler2D dust;
  void main() {
    #include <logdepthbuf_fragment>
    float d2 = max(.001, dot(sight,sight));
    vec3 V = sight * inversesqrt(d2);
    vec4 grit = texture2D(dust, at.xz * .38);
    vec3 pits = texture2D(dust, at.zx * .073).grb;
    vec2 tilt = (grit.rg + pits.rg - 1.) * 1.5;
    float fleck = grit.b + pits.b - 1.;
    float drift = noise(at * .23) + .43 * noise(at * 1.4);
    float frost = smoothstep(.19, .62, drift + .5*fleck) * smoothstep(.6,.95,face.y);
    vec3 N = normalize(face + vec3(tilt.x, fleck*.23, tilt.y));
    vec3 soil = mix(vec3(.30,.28,.27), vec3(.52,.67,.79), frost);
    soil *= max(.19, 1. + fleck + .49*drift);

    // Earthshine reaches the floor. Direct light only grazes exposed summits.
    float bounce = .32 + .55*max(N.y,0.) + 1.6*max(dot(N,earth),0.);
    float sunlit = smoothstep(65.,69.,at.y + drift*5. - dot(at,sun)*.09);
    vec3 light = vec3(.014,.028,.060) * bounce;
    light += vec3(1.8,1.52,1.22) * sunlit * max(dot(N,sun),0.);
    float spot = smoothstep(.87,.982,forward * inversesqrt(d2));
    float beam = lamp ? (.09 + 2.45*spot) / (1. + .038*d2) : 0.;
    light += vec3(.91,.95,1.) * beam * (.17 + .83*max(dot(N,V),0.));
    float flash = smoothstep(.92,.995,grit.a) * (.11 + frost) * (.065 + 1.5*beam);
    vec3 colour = soil * light + vec3(.68,.87,1.) * flash;

    // Three pairs of recessed amber markers at the landing point.
    vec2 offset = vec2(abs(at.x)-1.4, at.z-clamp(round(at.z/3.),11.,13.)*3.);
    float r2 = dot(offset,offset);
    colour += vec3(1.,.34,.056) * (.006/(.05+r2) + 2.*(1.-smoothstep(.003,.012,r2)));
    gl_FragColor = vec4(colour,1.);
  }`

const skyFragment = noiseGlsl + `
  #include <logdepthbuf_pars_fragment>
  varying vec3 direction;
  uniform vec3 earth, sun;
  void main() {
    #include <logdepthbuf_fragment>
    vec3 d = normalize(direction);
    vec3 cell = d * 83.;
    vec3 star = random3(ivec3(floor(cell)));
    float point = length(fract(cell)-.5-.32*star);
    float pixel = length(fwidth(cell));
    float size = clamp(.64*pixel,.063,.17);
    vec3 light = vec3(.67,.79,1.) * (1.-smoothstep(0.,size,point)) * (.08 + star.x*star.x);
    float r = length(d-earth) / .0167;
    float aa = max(.001, fwidth(r)*.62);
    if (r < 1.+aa) {
      vec3 n = (d-earth)/.0167 - earth*sqrt(max(0.,1.-r*r));
      float day = smoothstep(-.06,.28,dot(n,sun));
      float land = smoothstep(.06,.14,fbm(n*3.,3));
      float clouds = smoothstep(-.08,.23,fbm(n*vec3(6.,14.,6.) + land*.28,3));
      vec3 sea = mix(vec3(.025,.16,.53),vec3(.23,.32,.16),land);
      vec3 globe = mix(sea,vec3(1.25,1.37,1.42),clouds);
      globe *= .009 + day*(.22 + .88*max(dot(n,sun),0.));
      globe += vec3(.092,.34,.81)*(.14+day)*smoothstep(.78,1.,r);
      light = mix(globe,light,smoothstep(1.-aa,1.+aa,r));
    }
    gl_FragColor = vec4(light,1.);
  }`

export class Basin {
  readonly root = new Group()
  private readonly sky: Mesh
  private readonly uniforms = {
    lamp: { value: false }, earth: { value: new Vector3() }, sun: { value: new Vector3() },
  }
  private readonly dust: DataTexture

  static *prepare(): Generator<void, Basin> {
    const ground = yield* terrain()
    const dust = yield* regolith()
    yield
    return new Basin(ground, dust)
  }

  private constructor(ground: BufferGeometry, dust: DataTexture) {
    this.dust = dust
    const rock = paint({
      uniforms: { ...this.uniforms, dust: { value: dust } },
      vertexShader: rockVertex, fragmentShader: rockFragment,
    })
    this.sky = new Mesh(new BoxGeometry(600, 600, 600), paint({
      side: BackSide, uniforms: this.uniforms, fragmentShader: skyFragment,
      vertexShader: `
        bool isPerspectiveMatrix(mat4 m) { return m[2][3] == -1.; }
        #include <logdepthbuf_pars_vertex>
        varying vec3 direction;
        void main() {
          direction = position;
          gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.);
          #include <logdepthbuf_vertex>
        }`,
    }))
    this.sky.renderOrder = 1
    this.root.add(new Mesh(ground, rock), this.sky)
  }

  update(eye: Vector3, lamp: boolean, earth: Vector3, sun: Vector3): void {
    this.sky.position.copy(eye)
    this.uniforms.lamp.value = lamp
    this.uniforms.earth.value.copy(earth)
    this.uniforms.sun.value.copy(sun)
  }

  dispose(): void {
    this.dust.dispose()
    disposeModel(this.root)
    this.root.clear()
  }
}
