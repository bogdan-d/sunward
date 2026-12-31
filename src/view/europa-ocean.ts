import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Matrix3, Matrix4, Mesh, PlaneGeometry, Sphere, SphereGeometry, TorusGeometry, Vector2, Vector3, Vector4, type ShaderMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PULSE_SPEED, type Europa } from '../sim/europa.ts'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { additive, blend, exposure, paint } from './paint.ts'

const { clamp, damp, smoothstep } = MathUtils
const TAU = 2 * Math.PI

/** The contact is a rumour at the first distance and all there at the second, in metres. */
const FAINT = 22, PLAIN = 12
/** The opening the pilot came through, in metres. */
const BORE = 2.15

const amber = new Color(1, 0.5, 0.14), cyan = new Color(0.12, 0.72, 1)

function randoms(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

/** Places around the bore, spread evenly from one distance to another. */
function scatter(count: number, from: number, to: number, seed: number) {
  const random = randoms(seed)
  return Array.from({ length: count }, (_, i) => {
    const a = i * 2.39996 + random() * 0.7, r = Math.sqrt(from ** 2 + (to ** 2 - from ** 2) * (i + random()) / count)
    return { x: r * Math.cos(a), z: r * Math.sin(a), size: 0.6 + 0.8 * random() }
  })
}

// Thin ice lets a cold light through. Hot springs warm the bed far below.
const windows = scatter(QUEST ? 13 : 18, 13, 128, 41), vents = scatter(7, 34, 124, 7)

const wave = (x: number, z: number) =>
  Math.sin(x * 0.071 + 1.7 * Math.sin(z * 0.043)) * 0.62 + Math.sin(z * 0.093 - x * 0.037 + 1.3 * Math.sin(x * 0.061)) * 0.38

/** How far from a crest, rounded so that the mesh can follow it. */
const crest = (w: number) => Math.sqrt(w * w + 0.02) - 0.14

/** Pressure ridges hang from the ice like the keels of ships. Within reach of the pilot none comes lower than 1.8 m. */
function ice(x: number, z: number) {
  const r = Math.hypot(x, z), keel = crest(wave(x, z)), small = crest(wave(z * 3.4 + 9, x * 3.4))
  const y = -1.8 + 7.5 * keel + 1.3 * small
  return MathUtils.lerp(0, y, smoothstep(r, 3, 16)) - 40 * smoothstep(r, 148, 215) * (1 - 0.7 * keel)
}

/** The bed stays at least 9 m below the deepest dive. */
function bed(x: number, z: number) {
  const r = Math.hypot(x, z), ridge = Math.exp(-4 * wave(x * 0.7 + 40, z * 0.7 - 17) ** 2), small = wave(z * 2.3 - 3, x * 2.3)
  let y = -108 + 23 * ridge + 2.2 * small + 26 * smoothstep(r, 140, 240)
  for (const v of vents) y += 6 * Math.exp(-((x - v.x) ** 2 + (z - v.z) ** 2) / 240)
  return Math.min(r < 150 ? -76 : -62, y)
}

/** Rings around the bore. `height` may fold them into a shaft. */
function* polar(radii: number[], segments: number, height: (x: number, z: number, ring: number) => number) {
  const positions: number[] = [], index: number[] = []
  for (const [j, r] of radii.entries()) {
    if (j % 6 === 5) yield
    for (let i = 0; i < segments; i++) {
      const x = r * Math.cos(i / segments * TAU), z = r * Math.sin(i / segments * TAU)
      positions.push(x, height(x, z, j), z)
      if (!j) continue
      const a = j * segments + i, b = j * segments + (i + 1) % segments
      index.push(a - segments, b, a, a - segments, b - segments, b)
    }
  }
  yield
  const g = new BufferGeometry()
  g.setIndex(index)
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.computeVertexNormals()
  return g
}

const geometric = (from: number, to: number, count: number) => Array.from({ length: count }, (_, i) => from * (to / from) ** (i / (count - 1)))

/** Ice, bed and chimneys are one draw. The light of everything that never moves is baked into it. */
function* terrain() {
  const shaft = [[0.01, 27], [BORE, 27], [BORE, 17], [BORE, 10], [BORE, 5], [BORE, 1.6], [BORE + 0.1, 0.25], [BORE + 0.45, 0]] as const
  const parts = [
    yield* polar([...shaft.map(([r]) => r), ...geometric(3.2, 300, QUEST ? 52 : 66)], QUEST ? 112 : 144, (x, z, ring) => shaft[ring]?.[1] ?? ice(x, z)),
    yield* polar(Array.from({ length: 48 }, (_, i) => 1 + 299 * (i / 47) ** 1.3), 112, bed),
  ]
  yield
  const random = randoms(83), p = new Vector3(), n = new Vector3(), ray = new Vector3()
  for (const v of vents) for (let i = 0; i < 3; i++) {
    const tall = (i ? 5 : 11) + 5 * random(), x = v.x + (i ? 4 * random() - 2 : 0), z = v.z + (i ? 4 * random() - 2 : 0)
    const g = new CylinderGeometry(0.45, 1.9, tall, 9, 7, true).deleteAttribute('uv'), at = g.getAttribute('position')
    for (let k = 0; k < at.count; k++) {
      const swell = 1 + 0.3 * Math.sin(at.getY(k) * 1.9 + i * 2) + 0.2 * Math.sin(3 * Math.atan2(at.getZ(k), at.getX(k)) + at.getY(k))
      at.setXYZ(k, at.getX(k) * swell, at.getY(k), at.getZ(k) * swell)
    }
    g.computeVertexNormals()
    parts.push(g.translate(x, Math.min(bed(x, z) - 1 + tall / 2, -74 - tall / 2), z))
  }
  const g = mergeGeometries(parts)
  for (const part of parts) part.dispose()

  yield
  const lamps = [
    ...[21, 14.5, 9, 4.6, 1.2].map(y => ({ at: new Vector3(0, y, 0), tint: amber, power: 5, soft: 1.2 })),
    { at: new Vector3(0, -2.4, 0), tint: amber, power: 9, soft: 5 },
    ...windows.map(w => ({ at: new Vector3(w.x, ice(w.x, w.z) - 3, w.z), tint: cyan, power: 5 * w.size, soft: 9 })),
    ...vents.map(v => ({ at: new Vector3(v.x, bed(v.x, v.z) + 15, v.z), tint: new Color(1, 0.3, 0.07), power: 420 * v.size, soft: 60 })),
  ]
  const points = g.getAttribute('position'), normals = g.getAttribute('normal'), glow = new Float32Array(points.count * 3)
  for (let i = 0; i < points.count; i++) {
    if (i % 512 === 0) yield
    p.fromBufferAttribute(points, i)
    n.fromBufferAttribute(normals, i)
    for (const { at, tint, power, soft } of lamps) {
      const d2 = ray.subVectors(at, p).lengthSq()
      if (d2 > 3600) continue
      const light = power * (0.25 + 0.75 * Math.abs(n.dot(ray)) / Math.sqrt(d2 + 0.01)) / (soft + d2) * (1 - d2 / 3600)
      glow[i * 3]! += light * tint.r
      glow[i * 3 + 1]! += light * tint.g
      glow[i * 3 + 2]! += light * tint.b
    }
  }
  return g.setAttribute('glow', new BufferAttribute(glow, 3))
}

type Piece = [shape: BufferGeometry, tint: number, glow?: number]

function fitting(pieces: Piece[]) {
  const shapes = pieces.map(([shape, tint, glow = 0]) => {
    const color = new Color(tint), g = shape.deleteAttribute('uv')
    const count = g.getAttribute('position').count
    const coat = new BufferAttribute(new Float32Array(count * 4), 4)
    for (let i = 0; i < count; i++) coat.setXYZW(i, color.r, color.g, color.b, glow)
    return g.setAttribute('coat', coat)
  })
  const g = mergeGeometries(shapes)
  for (const shape of shapes) shape.dispose()
  return g
}

const steel = 0x3c4650, lampAmber = 0xffa040, lampCyan = 0x55d8ff
const hoop = (r: number, tube: number, y: number) => new TorusGeometry(r, tube, 6, 40).rotateX(Math.PI / 2).translate(0, y, 0)

/** The way home: a lit collar under the ice and rings that recede up the bore. It all stays above -1.5 m. */
function collar() {
  const pieces: Piece[] = [[hoop(2.62, 0.13, -0.62), steel], [hoop(2.62, 0.035, -0.79), lampCyan, 2.6], [hoop(2.18, 0.06, 0.18), steel]]
  for (const y of [1.2, 4.6, 9, 14.5, 21]) pieces.push([hoop(1.98, 0.045, y), lampAmber, 3.4])
  for (let i = 0; i < 8; i++) {
    const turn = i / 8 * TAU
    pieces.push([new BoxGeometry(0.2, 0.3, 0.42).translate(2.62, -0.66, 0).rotateY(turn), i % 2 ? steel : lampAmber, i % 2 ? 0 : 4])
    if (i % 2) pieces.push([new CylinderGeometry(0.045, 0.045, 1.9, 5).translate(2.62, 0.3, 0).rotateY(turn), steel])
    if (i % 4 === 0) pieces.push([new BoxGeometry(0.07, 26, 0.16).translate(2.05, 13.2, 0).rotateY(turn + 0.4), steel])
  }
  return fitting(pieces)
}

/** The keepsake, 0.7 m tall. */
function lantern() {
  const pieces: Piece[] = [
    [new CylinderGeometry(0.06, 0.06, 0.34, 10), lampAmber, 2.2], [new CylinderGeometry(0.13, 0.09, 0.1, 10).translate(0, 0.22, 0), steel],
    [new CylinderGeometry(0.09, 0.13, 0.12, 10).translate(0, -0.23, 0), steel], [hoop(0.24, 0.014, 0), lampCyan, 1.6], [new CylinderGeometry(0.008, 0.008, 0.2, 5).translate(0, 0.36, 0), steel],
  ]
  for (let i = 0; i < 3; i++) pieces.push([new BoxGeometry(0.025, 0.5, 0.05).translate(0.24, 0, 0).rotateY(i / 3 * TAU), steel])
  return fitting(pieces)
}

function instances(shape: BufferGeometry, count: number, attributes: Record<string, [values: ArrayLike<number>, size: number]>) {
  const g = new InstancedBufferGeometry()
  g.index = shape.index
  g.attributes = { ...shape.attributes }
  g.instanceCount = count
  for (const [name, [values, size]] of Object.entries(attributes)) g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(values), size))
  return g
}

/** Upright curtains of light that turn to the pilot: below the bore and thin ice, and above each vent. */
function columns() {
  const foot: number[] = [], span: number[] = [], tint: number[] = []
  const add = (x: number, y: number, z: number, length: number, from: number, to: number, color: Color, power: number) => {
    foot.push(x, y, z, foot.length * 1.37)
    span.push(length, from, to)
    tint.push(color.r * power, color.g * power, color.b * power)
  }
  add(0, 1, 0, -64, 2, 7.5, cyan, 0.24)
  add(0, 1, 0, -58, 1, 3, amber, 0.8)
  for (const { x, z, size } of windows) add(x, ice(x, z) + 1, z, -26 - 22 * size, 1.6 * size, 5.5 * size, cyan, 0.2 * size)
  const ember = new Color(1, 0.33, 0.08)
  for (const { x, z, size } of vents) add(x, Math.min(bed(x, z) + 9, -76), z, 36 + 18 * size, 2.4, 15 * size, ember, 1.7 * size)
  return instances(new PlaneGeometry(2, 1).translate(0, 0.5, 0), foot.length / 4, { foot: [foot, 4], span: [span, 3], tint: [tint, 3] })
}

/**
 * A colony shaped like a bell: three nested veils, filaments from the scalloped rim and frilled ribbons from the heart.
 * `position` holds the angle around it, the way down from 0 to 1 and the part. `strand` holds the side of a ribbon and a seed.
 */
function colony() {
  const positions: number[] = [], strands: number[] = [], index: number[] = []
  const strip = (across: number, down: number, at: (u: number, v: number) => [number, number, number, number, number]) => {
    const first = positions.length / 3
    for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) {
      const [a, v, part, side, seed] = at(i / across, j / down)
      positions.push(a, v, part)
      strands.push(side, seed)
      if (i === across || j === down) continue
      const k = first + j * (across + 1) + i
      index.push(k, k + across + 1, k + 1, k + 1, k + across + 1, k + across + 2)
    }
  }
  strip(QUEST ? 72 : 96, 22, (u, v) => [u * TAU, v, 0, 0, 0])
  strip(48, 16, (u, v) => [u * TAU, v, 1, 0, 0.3])
  strip(32, 12, (u, v) => [u * TAU, v, 2, 0, 0.6])
  const random = randoms(311)
  for (let i = 0; i < 36; i++) {
    const seed = random()
    strip(1, 26, (u, v) => [i / 36 * TAU, v, 3, 2 * u - 1, seed])
  }
  for (let i = 0; i < 6; i++) {
    const seed = random()
    strip(2, 26, (u, v) => [i / 6 * TAU, v, 4, 2 * u - 1, seed])
  }
  const g = new BufferGeometry()
  g.setIndex(index)
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setAttribute('strand', new Float32BufferAttribute(strands, 2))
  g.boundingSphere = new Sphere(new Vector3(), 2.5)
  return g
}

// Everything is worked out in the metres of the ocean itself, so both eyes agree on it.
const water = noiseGlsl + `
  uniform vec3 uEye, uHue;
  uniform mat3 uTurn;
  uniform vec4 uPing, uColony, uBuoy;
  uniform float uTime, uLamp;

  // The two floodlights, in the frame of the craft.
  float beam(vec3 q) {
    float sum = 0.;
    for (int i = 0; i < 2; i++) {
      float side = float(i)*2.-1.;
      vec3 r = q - vec3(side*1.5,-1.05,-1.1);
      float along = dot(r,normalize(vec3(-side*.05,.045,-1.))), d2 = dot(r,r);
      float off = max(0.,d2-along*along)/max(.02,along*along);
      if (along > 0.) sum += (exp(-24.*off) + .06*exp(-3.*off)) * exp(-.04*along) / (1.+.013*d2);
    }
    return sum;
  }
  float flood(vec3 p) { return uLamp > 0. ? uLamp*beam((p-uEye)*uTurn) : 0.; }

  // A sharp front with fading ripples behind it.
  float echo(vec3 p) {
    float behind = uPing.w - distance(p,uPing.xyz);
    return smoothstep(0.,.7,behind) * exp(-.3*max(0.,behind)-.022*uPing.w) * (.6+.4*cos(behind*3.4));
  }

  // The way light glows in the water around a lamp, up to where the view ends.
  vec3 halo(vec4 lamp, vec3 tint, vec3 dir, float reach, float soft) {
    vec3 to = lamp.xyz - uEye;
    vec3 miss = to - dir*clamp(dot(to,dir),0.,reach);
    float d2 = dot(miss,miss);
    return tint * lamp.w * exp(-.03*length(to)) / ((soft+d2)*(1.+.07*d2));
  }
  vec3 halos(vec3 dir, float reach) {
    return halo(vec4(0.,-.6,0.,.32),vec3(1.,.5,.16),dir,reach,1.6)
      + halo(uColony,uHue,dir,reach,2.2)*.11 + halo(uBuoy,vec3(1.,.62,.25),dir,reach,.07)*.011;
  }
  // Open water: a cold breath from the ice above, embers below.
  vec3 sea(vec3 dir) {
    float deep = smoothstep(4.,75.,-uEye.y), up = .5+.5*dir.y;
    float drift = 1.+.4*noise(dir*2.3+vec3(0.,uTime*.012,0.));
    vec3 cold = mix(vec3(.0016,.0062,.0145),vec3(.007,.052,.072),up*up*up)*mix(1.1,.42,deep);
    return (cold + vec3(.034,.0095,.0035)*square(max(0.,-dir.y))*(.25+deep))*drift;
  }
  vec3 through(vec3 c, vec3 dir, float d) {
    float clear = exp(-.023*d)*(1.-smoothstep(115.,155.,d));
    return mix(sea(dir),c,clear) + halos(dir,d);
  }

  vec3 near(vec4 lamp, vec3 tint, vec3 p, vec3 n) {
    vec3 to = lamp.xyz - p;
    float d2 = dot(to,to);
    return tint * lamp.w * (.3+.7*max(0.,dot(n,to)*inversesqrt(d2+.01))) / (1.+.4*d2);
  }
  // All the light that moves.
  vec3 shine(vec3 p, vec3 n, vec3 dir) {
    return vec3(.8,.93,1.)*2.7*flood(p)*(.1+.9*max(0.,-dot(n,dir)))
      + near(uColony,uHue,p,n) + near(uBuoy,vec3(1.,.6,.24),p,n);
  }`

const terrainVertex = `
  attribute vec3 glow;
  varying vec3 at, face, spill;
  void main() {
    at = position;
    face = normal;
    spill = glow;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  }`

const terrainFragment = water + `
  varying vec3 at, face, spill;
  void main() {
    vec3 ray = at - uEye;
    float d = length(ray), cell = max(length(dFdx(at)),length(dFdy(at)));
    vec3 dir = ray/max(d,.01), c = vec3(0.);
    if (d < 155.) {
      vec4 h = hills(at*.42,.3,cell*.42);
      vec3 n = normalize(face);
      n = normalize(n*(dot(n,dir) > 0. ? -1. : 1.) - h.yzw*2.6);
      float broad = noise(at*vec3(.06,.02,.06)+3.), light = echo(at);
      vec3 lit = spill + shine(at,n,dir);
      if (at.y > -58.) {
        // Fractures let the cold through, and salts have rusted along the oldest of them.
        float path = abs(noise(vec3(at.xz*.052,7.)+.22*h.x)), fork = abs(noise(vec3(at.xz*.19,2.)+.3*h.x));
        float old = smoothstep(-.3,.3,broad), crack = (.8*exp(-path*75.)+.22*exp(-path*13.))*(.25+.75*old), hair = exp(-fork*55.)*exp(-cell*3.);
        float rust = exp(-9.*max(0.,path+.12*h.x))*old;
        vec3 body = mix(vec3(.16,.36,.45),vec3(.68,.83,.88),smoothstep(-.32,.42,h.x+.4*broad));
        body = mix(body,vec3(.44,.17,.07),.72*rust);
        c = body*lit;
        if (at.y > .18 && dot(at.xz,at.xz) < 5.) {
          // Bands of trapped bubbles and grooves left by the cutting head.
          float layer = noise(at*vec3(3.,16.,3.));
          float rings = fract(at.y*4. + .04*layer);
          c *= (.46+.44*layer+.16*smoothstep(.04,.12,rings));
          c += vec3(.12,.33,.41)*smoothstep(.15,.55,noise(at*53.));
        }
        // Where it arches up it is thin, and glows.
        float thin = smoothstep(-1.5,7.,at.y), slant = .5+.5*dot(n,normalize(vec3(.6,-.45,.35)));
        c += body*vec3(.007,.052,.072)*(.12+thin*thin*1.5)*(.25+1.5*slant*slant) + vec3(.02,.23,.31)*(crack+hair*.14)*(1.-.5*rust);
        // Platelets catch the lamps.
        float facet = pow(max(0.,-dot(n,dir)),24.);
        c += vec3(.85,.95,1.)*flood(at)*(.55*facet + 2.4*(cell < .15 ? smoothstep(.42,.6,noise(at*9.))*exp(-cell*26.) : 0.));
      } else {
        c = mix(vec3(.07,.075,.09),vec3(.36,.29,.22),smoothstep(-.3,.4,h.x+.3*broad))*(lit*2.+vec3(.01,.03,.042)*(1.2-n.y*.6));
      }
      float contour = smoothstep(.86,1.,cos((at.y+h.x*.8)*5.))*exp(-cell*5.);
      c += vec3(.07,.62,.8)*light*(.5+.8*h.x+1.3*contour);
    }
    gl_FragColor = vec4(through(max(c,0.),dir,d),1.);
  }`

const colonyVertex = water + `
  attribute vec2 strand;
  uniform float uPulse;
  uniform vec3 uTrail;
  varying vec3 at, face;
  varying vec4 part;
  varying float side;

  // A quick squeeze and a slow release.
  float beat(float x) { x = fract(x); return smoothstep(0.,.2,x)*(1.-smoothstep(.2,1.,x)); }
  vec3 lean(vec3 p) { p.y += .07*beat(uPulse-.2)-.04; p.xz -= uTrail.xz*.03*square(1.5-p.y); return p; }
  // Eight petals flare at the lip like a cast bell. The smaller bells hang inside, each a little lower.
  vec3 veil(float a, float s, float layer) {
    float squeeze = beat(uPulse-.17*s-.13*layer), size = 1.-.3*layer, lip = s*s*s*s;
    float r = size*(.66*pow(sin(min(1.,s*1.55)*1.5708)+.0001,.72)+.4*lip)*(1.-.22*squeeze*s*s)*(1.+.13*lip*cos(a*8.));
    float y = size*(1.18+.12*squeeze)*(1.-1.12*s*s*(1.3-.3*s))+.12-.36*layer-.15*size*lip*cos(a*8.);
    a += layer*(.4+uTime*.05)+.12*s;
    return lean(vec3(r*cos(a),y,r*sin(a)));
  }
  vec3 strandAt(float a, float w, float seed, bool rim) {
    vec3 p = rim ? veil(a,1.,0.) : vec3(.1*cos(a),-.1,.1*sin(a));
    float sway = .14*w*(rim ? 1. : .8), kick = beat(uPulse-.2-.55*w);
    p.xz *= 1.+w*(rim ? .12*sin(seed*20.)-.16*kick : 1.1);
    p += vec3(sway*sin(w*5.6-uTime*1.05+seed*31.),-w*(rim ? 1.+.5*seed : 1.35+.3*seed)*(1.-.07*kick),sway*cos(w*4.7-uTime*.85+seed*47.));
    p.xz -= uTrail.xz*.2*w*w;
    return p;
  }
  void main() {
    float a = position.x, s = position.y;
    part = vec4(a,s,position.z,strand.y);
    side = strand.x;
    vec3 p;
    if (position.z < 2.5) {
      p = veil(a,s,position.z);
      face = cross(veil(a+.02,max(s,.02),position.z)-veil(a-.02,max(s,.02),position.z),veil(a,s+.02,position.z)-veil(a,max(0.,s-.02),position.z));
    } else {
      bool rim = position.z < 3.5;
      p = strandAt(a,s,strand.y,rim);
      vec3 along = strandAt(a,s+.03,strand.y,rim)-p, toEye = uEye-uColony.xyz-p;
      vec3 across = normalize(cross(along,toEye));
      float wide = rim ? max(.008*(1.-.6*s),.0009*length(toEye)) : .085*(1.-.75*s)*(1.+.3*sin(s*46.-uTime*2.));
      p += across*side*wide;
      face = toEye;
    }
    at = uColony.xyz+p;
    face = normalize(face);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
  }`

const colonyFragment = water + `
  uniform float uMood, uPulse;
  uniform vec2 uReply;
  varying vec3 at, face;
  varying vec4 part;
  varying float side;
  void main() {
    float s = part.y, layer = part.z, a = part.x;
    vec3 dir = normalize(at-uEye);
    float way = layer < 2.5 ? s*1.2 : 1.2+s*1.9;
    // A soft light runs down it at every beat, and a bright one answers each ping.
    float run = .5*exp(-9.*abs(way-fract(uPulse-.05)*3.8)) + uReply.y*exp(-5.*abs(way-uReply.x));
    vec3 cool = mix(vec3(.03,.5,1.),vec3(.3,.12,1.),smoothstep(.05,.95,s)), warm = vec3(1.,.5,.13), rose = vec3(1.,.16,.42);
    vec3 c;
    if (layer < 2.5) {
      float edge = pow(max(0.,1.-abs(dot(normalize(face),dir))),2.6), lip = smoothstep(.55,1.,s);
      float ribs = exp(-28.*abs(sin(a*4.)))*smoothstep(.06,.3,s);
      float veins = exp(-9.*abs(sin(a*20.+3.*sin(s*9.+a*4.))))*smoothstep(.3,.8,s);
      float beads = smoothstep(.93,.975,s)*smoothstep(.25,1.,cos(a*32.));
      vec3 skin = mix(cool,rose,.3*layer+.35*lip*lip);
      // Combs along the ribs split the light, as if each were a row of tiny prisms.
      vec3 comb = .5+.5*cos(vec3(0.,2.1,4.2)+s*19.-uTime*1.7+a);
      c = skin*(.014+.34*edge+.05*lip) + skin*veins*(.07+.5*run) + comb*ribs*(.3+.7*square(sin(s*70.)))*(.2+1.2*run) + skin*run*.16;
      c += mix(rose,warm,.5+.5*uMood)*beads*(.8+1.6*run) + mix(rose,warm,uMood)*layer*.5*exp(-5.*s)*(.25+run);
    } else {
      float soft = 1.-side*side, bead = smoothstep(.86,1.,cos(s*(34.+20.*part.w)-uTime*.7));
      c = layer < 3.5
        ? mix(cool,rose,.5*s)*soft*(.13+.9*bead+1.7*run)
        : mix(rose,cool,s)*(.05+.22*smoothstep(.5,1.,abs(side))+.6*run)*(.6+.4*sin(s*46.-uTime*2.+side*2.));
      c *= 1.-smoothstep(.65,1.,s);
    }
    c = mix(c,dot(c,vec3(.45,.4,.3))*warm*1.5,.42*uMood);
    gl_FragColor = vec4(c*uColony.w*1.5*exp(-.03*distance(at,uEye)),1.);
  }`

/** The sea under the ice, in metres with +Y up. The ice begins at zero and the pilot arrives below its one opening. */
export class EuropaOcean {
  readonly root = new Group()
  private readonly uniforms = {
    uEye: { value: new Vector3() }, uTurn: { value: new Matrix3() }, uTime: { value: 0 }, uLamp: { value: 0 },
    // Where a ping began and how far it has come; where a light is and how strong.
    uPing: { value: new Vector4() }, uColony: { value: new Vector4() }, uBuoy: { value: new Vector4() }, uHue: { value: new Color() },
    uPulse: { value: 0 }, uTrail: { value: new Vector3() }, uReply: { value: new Vector2() }, uMood: { value: 0 },
  }
  private readonly backdrop: Mesh
  private readonly haze: Mesh
  private readonly contact: Mesh
  private readonly buoy: Mesh
  private readonly glowing: ShaderMaterial[] = []
  private readonly keepsake = new Vector3()
  private readonly last = new Vector3()
  private readonly drift = new Vector3()
  private readonly turn = new Matrix4()
  private pingAge = Infinity

  static *prepare() {
    const floor = yield* terrain()
    yield
    const ring = collar()
    yield
    const body = colony()
    yield
    return new EuropaOcean(floor, ring, body)
  }

  private constructor(floor: BufferGeometry, ring: BufferGeometry, body: BufferGeometry) {
    this.mesh(floor, { vertexShader: terrainVertex, fragmentShader: terrainFragment, side: DoubleSide })

    // Nothing of the world above may show through. The terrain has faded into this long before it ends.
    this.backdrop = this.mesh(new SphereGeometry(250, 24, 16), {
      side: DoubleSide,
      vertexShader: 'varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: water + 'varying vec3 at; void main() { vec3 dir = normalize(at); gl_FragColor = vec4(sea(dir)+halos(dir,250.),1.); }',
    })

    const metal = {
      vertexShader: `
        attribute vec4 coat;
        varying vec3 at, face;
        varying vec4 paintwork;
        uniform vec3 uPlace;
        void main() {
          at = position + uPlace;
          face = normal;
          paintwork = coat;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }`,
      fragmentShader: water + `
        varying vec3 at, face;
        varying vec4 paintwork;
        void main() {
          vec3 ray = at - uEye;
          float d = length(ray);
          vec3 dir = ray/max(d,.01), n = normalize(face);
          vec3 c = paintwork.rgb*(shine(at,n,dir) + vec3(.05,.1,.12)*(.6-.4*n.y) + echo(at)*vec3(.1,.6,.8));
          if (paintwork.a > 0.) c = paintwork.rgb*paintwork.a*(.8+.2*sin(uTime*1.6-at.y*.45));
          gl_FragColor = vec4(through(c,dir,d),1.);
        }`,
    }
    this.mesh(ring, { ...metal, uniforms: { uPlace: { value: new Vector3() } } })
    this.buoy = this.mesh(lantern(), { ...metal, uniforms: { uPlace: { value: this.keepsake } } })

    this.glow(1, columns(), {
      side: DoubleSide,
      vertexShader: `
        attribute vec4 foot;
        attribute vec3 span, tint;
        uniform vec3 uEye;
        varying vec4 curtain;
        varying vec3 light;
        void main() {
          vec2 to = uEye.xz - foot.xz;
          float range = length(to), wide = mix(span.y,span.z,position.y);
          vec3 p = foot.xyz + vec3(to.y,0.,-to.x)/max(range,.01)*position.x*wide;
          p.y += span.x*position.y;
          curtain = vec4(position.xy,foot.w,sign(span.x));
          // It thins out as the pilot swims into it.
          light = tint * exp(-.0125*distance(p,uEye)) * smoothstep(.4*wide,1.5+2.4*wide,range);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
        }`,
      fragmentShader: noiseGlsl + `
        uniform float uTime;
        varying vec4 curtain;
        varying vec3 light;
        void main() {
          float x = curtain.x, t = curtain.y;
          vec3 c = light;
          if (curtain.w < 0.) {
            float rays = .72+.75*noise(vec3(x*3.2+curtain.z,t*.5,uTime*.09+curtain.z));
            c *= square(1.-x*x)*max(0.,rays)*square(1.-t)*smoothstep(0.,.09,t);
          } else {
            // Smoke widens and cools as it climbs.
            float roll = noise(vec3(x*1.7,t*5.-uTime*.16,curtain.z)), curl = noise(vec3(x*4.1+roll,t*13.-uTime*.34,curtain.z+9.));
            float thick = max(0.,1.-square(x+.45*roll*t))*(.55+.75*roll+.5*curl);
            c *= max(0.,thick)*square(1.-x*x)*square(1.-t)*smoothstep(0.,.05,t)*mix(vec3(.24,.3,.36),vec3(1.),exp(-3.5*t))*(.5+1.8*exp(-9.*t));
          }
          gl_FragColor = vec4(c,1.);
        }`,
    }).frustumCulled = false

    // Lit water in front of the lamps. A few hundred corners sum the beams, as they have no edges to lose.
    this.haze = this.glow(2, new PlaneGeometry(2, 2, 44, 36), {
      vertexShader: water + `
        varying vec3 at;
        varying float scatter;
        void main() {
          vec3 dir = normalize(vec3(position.xy*vec2(1.7,1.4),-1.));
          scatter = 0.;
          for (int i = 0; i < 26; i++) {
            float t = .9*pow(1.17,float(i));
            scatter += beam(dir*t)*t*exp(-.085*t)/(1.+.6*t);
          }
          vec2 edge = 1.-smoothstep(.6,1.,abs(position.xy));
          scatter *= edge.x*edge.y;
          at = uEye + uTurn*dir*7.;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(dir*2.9,1.);
        }`,
      fragmentShader: water + `
        varying vec3 at;
        varying float scatter;
        void main() {
          float swirl = 1.+.42*noise(at*.42-vec3(0.,uTime*.05,uTime*.03));
          gl_FragColor = vec4(vec3(.1,.27,.33)*.09*scatter*swirl,1.);
        }`,
    })
    this.haze.frustumCulled = false

    const count = QUEST ? 2000 : 3600, random = randoms(189)
    this.glow(3, instances(new PlaneGeometry(2, 2), count, { flake: [Array.from({ length: count * 4 }, random), 4] }), {
      vertexShader: water + `
        attribute vec4 flake;
        varying vec2 across;
        varying vec3 light;
        void main() {
          const float span = 21.;
          float seed = flake.w;
          vec3 rel = (fract(flake.xyz + (vec3(.09,-.15,.06)*uTime-uEye)/span)-.5)*span;
          rel += .3*sin(vec3(.31,.23,.27)*uTime+seed*vec3(61.,83.,47.));
          vec3 p = uEye+rel;
          float d = length(rel), size = mix(.007,.032,pow(seed,6.)), seen = max(size,.0013*d);
          // None may drift through the cabin or the ice.
          float fade = smoothstep(2.2,3.6,d)*(1.-smoothstep(7.5,10.3,d))*smoothstep(-.2,1.6,-p.y);
          float alive = step(.86,fract(seed*37.))*square(.5+.5*sin(uTime*(.4+seed)+seed*90.));
          vec3 to = p-uColony.xyz;
          light = vec3(.72,.9,1.)*flood(p)*(1.+3.5*fract(seed*91.)) + vec3(.03,.34,.42)*(.1+1.6*alive) + vec3(.05,.5,.65)*echo(p)
            + uHue*uColony.w*1.3/(1.+dot(to,to));
          light *= fade*min(1.,square(size/seen)*1.8);
          across = position.xy;
          vec4 view = modelViewMatrix*vec4(p,1.);
          view.xy += position.xy*seen*length(modelViewMatrix[0].xyz);
          gl_Position = fade > 0. ? projectionMatrix*view : vec4(2.,2.,2.,1.);
        }`,
      fragmentShader: `
        varying vec2 across;
        varying vec3 light;
        void main() {
          float r2 = dot(across,across);
          gl_FragColor = vec4(light*max(0.,1.-r2)*(1.-.5*r2),1.);
        }`,
    }).frustumCulled = false

    this.contact = this.glow(4, body, { vertexShader: colonyVertex, fragmentShader: colonyFragment, side: DoubleSide, forceSinglePass: true })
  }

  private mesh(geometry: BufferGeometry, look: Parameters<typeof paint>[0]) {
    const mesh = new Mesh(geometry, paint({ ...look, uniforms: { ...this.uniforms, ...look.uniforms } }))
    this.root.add(mesh)
    return mesh
  }

  private glow(order: number, geometry: BufferGeometry, look: Parameters<typeof paint>[0]) {
    const mesh = this.mesh(geometry, { ...look, ...additive })
    mesh.renderOrder = order
    this.glowing.push(mesh.material)
    return mesh
  }

  update(dive: Europa, lamp: boolean) {
    const { position, attitude, contact, beacon, time, pingAge } = dive, u = this.uniforms, { last, drift } = this
    const dt = clamp(time - u.uTime.value, 0, 0.1), range = position.distanceTo(contact)
    u.uTime.value = time
    u.uEye.value.copy(position)
    u.uTurn.value.setFromMatrix4(this.turn.makeRotationFromQuaternion(attitude))
    u.uLamp.value = lamp ? 1 : 0
    this.backdrop.position.copy(position)
    this.haze.position.copy(position)
    this.haze.quaternion.copy(attitude)
    this.haze.visible = lamp

    if (pingAge < this.pingAge) u.uPing.value.set(position.x, position.y, position.z, 0)
    this.pingAge = pingAge
    u.uPing.value.w = Math.min(PULSE_SPEED * pingAge, 1e3)

    // Once the front arrives, light runs through the colony a few times and it beats faster.
    const heard = pingAge - range / PULSE_SPEED, stir = heard > 0 ? Math.exp(-0.45 * heard) : 0
    u.uReply.value.x = stir ? heard * 1.9 % 4 : 0
    u.uReply.value.y = 1.9 * stir
    u.uMood.value = damp(u.uMood.value, dive.answered ? 1 : dive.witnessed ? 0.3 : 0, 0.7, dt)
    u.uPulse.value += dt * (0.27 + 0.3 * stir + 0.1 * u.uMood.value)
    if (dt) {
      drift.subVectors(contact, last).divideScalar(dt).clampLength(0, 0.7)
      u.uTrail.value.lerp(drift, 1 - Math.exp(-1.4 * dt))
    }
    last.copy(contact)

    const shown = 1 - smoothstep(range, PLAIN, FAINT)
    this.contact.visible = shown > 0
    this.contact.position.copy(contact)
    u.uColony.value.set(contact.x, contact.y, contact.z, shown * (0.8 + 0.7 * stir))
    u.uHue.value.setRGB(0.16, 0.5, 1).lerp(amber, 0.65 * u.uMood.value)

    this.buoy.visible = !!beacon
    if (beacon) {
      this.buoy.position.copy(this.keepsake.copy(beacon))
      this.buoy.rotation.y = time * 0.2
      u.uBuoy.value.set(beacon.x, beacon.y, beacon.z, 1.6 + 0.5 * Math.sin(time * 1.6))
    } else u.uBuoy.value.w = 0

    // The scene may enter or leave a headset, or be built while one is worn.
    for (const material of this.glowing) blend(material, exposure.value >= 0)
  }

  dispose() {
    for (const mesh of [...this.root.children]) if (mesh instanceof Mesh) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    this.root.clear()
  }
}
