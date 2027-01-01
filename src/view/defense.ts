import { BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, FrontSide, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, MathUtils, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Points, Quaternion, RingGeometry, Vector3, Vector4 } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { body } from '../data/bodies.ts'
import { lot } from '../sim/collectors.ts'
import { groundAt } from '../sim/course.ts'
import { AIRBURST, type Defense, FLIGHT, type Piece, ROCK, yieldOf } from '../sim/defense.ts'
import { SECONDS_PER_DAY, type World } from '../sim/world.ts'
import { QUEST } from './headset.ts'
import { calm } from './camera.ts'
import { lightsAt } from './lighting.ts'
import { flares, lance, UNIT } from './nightforge.ts'
import { noiseGlsl } from './noise.ts'
import { additive, paint } from './paint.ts'
import type { Stage } from './stage.ts'

const { clamp, damp, smoothstep } = MathUtils
const RADIUS = ROCK.metres / 2000, TURN = 2 * Math.PI / 900
const EARTH = body('earth')
/** Kilometres from the middle of a slightly flattened Earth to the ground, where `y` is the sine of the latitude. */
const level = (y: number) => EARTH.radius * (1 - (EARTH.flattening ?? 0) * y * y)
/** Pieces with a course of their own, and the smaller ones between them that only fly apart. */
const PARTS = 40, RUBBLE = QUEST ? 110 : 340
/** All of them can come down on Earth within minutes. The air begins to glow so many kilometres up. */
const STRIKES = PARTS, AIR = 110
const veil = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const

/** A heap of rubble that its own spin has drawn out into a ridge, one unit to its mean radius. */
function shape(x: number, y: number, z: number, seed = 0) {
  const wave = (f: number, a: number, b: number, c: number) => Math.sin(f * x + a + seed) * Math.sin(f * 0.93 * y + b + 2 * seed) * Math.sin(f * 1.07 * z + c)
  return 1 + 0.1 * Math.exp(-9 * y * y) - 0.06 * y * y + 0.14 * wave(2.1, 0.3, 1.9, 4) + 0.08 * wave(4.3, 2, 0.4, 1.1) + 0.035 * wave(9.7, 1, 3, 2) + 0.018 * wave(19, 5, 1, 0.5)
}

function lump(detail: number, seed = 0) {
  const g = mergeVertices(new IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv')), p = g.attributes.position!
  for (let i = 0; i < p.count; i++) {
    const s = shape(p.getX(i), p.getY(i), p.getZ(i), seed)
    p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s)
  }
  g.computeVertexNormals()
  return g
}

/** A broken piece: a ball with flat faces cut off at every angle. */
function chunk(detail: number) {
  const g = new IcosahedronGeometry(1, detail).deleteAttribute('uv'), p = g.attributes.position!, out = new Vector3(), cut = new Vector3()
  const cuts = Array.from({ length: 17 }, (_, i) => {
    const y = 1 - 2 * (i + 0.5) / 17, a = i * 2.39996 + lot(i, 41), r = Math.sqrt(1 - y * y)
    return { n: new Vector3(r * Math.cos(a), y, r * Math.sin(a)), far: 0.66 + 0.3 * lot(i, 42) }
  })
  for (let i = 0; i < p.count; i++) {
    out.fromBufferAttribute(p, i).normalize()
    const reach = Math.min(1.12, ...cuts.map(({ n, far }) => { const along = cut.copy(n).dot(out); return along > 0.05 ? far / along : 9 }))
    p.setXYZ(i, out.x * reach, out.y * reach, out.z * reach)
  }
  g.computeVertexNormals()
  return g
}

const GROUND = noiseGlsl + `
  uniform vec3 sun, light;
  uniform float heat;
  uniform vec3 site;
  uniform vec4 pits[4];
  varying vec3 local, n;
  varying float tone;
  void main() {
    vec3 q = local * 6.;
    float cells = fwidth(q.x) + fwidth(q.y) + fwidth(q.z), near = 1. - smoothstep(.02, .3, cells);
    vec3 bump = vec3(noise(q * 2.1), noise(q * 2.1 + 9.), noise(q * 2.1 + 21.)) * .34;
    if (near > 0.) bump += near * .3 * vec3(noise(q * 9.), noise(q * 9. + 4.), noise(q * 9. + 13.));
    vec3 normal = normalize(normalize(n) + bump);
    float speck = noise(q * 5.) * .5 + near * noise(q * 23.) * .5, grit = 1. - smoothstep(.004, .03, cells);
    if (grit > 0.) { speck += grit * .6 * noise(q * 130.); normal = normalize(normal + grit * .4 * vec3(noise(q * 70.), noise(q * 70. + 5.), noise(q * 70. + 11.))); }
    vec3 rock = mix(vec3(.115, .1, .088), vec3(.2, .172, .145), .5 + .5 * noise(q * .5 + tone * 7.)) * (1. + .45 * speck) * (.75 + .5 * tone);
    vec3 glow = vec3(0.);
    for (int i = 0; i < 4; i++) if (pits[i].w > 0.) {
      float d = distance(local, pits[i].xyz) / .24, rough = d + .22 * noise(q * 3.);
      float bowl = 1. - smoothstep(.6, .8, rough);
      rock *= mix(1., .45, bowl);
      rock += vec3(.15, .14, .13) * smoothstep(.72, .9, rough) * (1. - smoothstep(.9, 3.2, rough)) * (.6 + .4 * noise(q * 7.));
      glow += vec3(2.6, .7, .14) * bowl * exp(-.35 * pits[i].w) * (.6 + .6 * noise(q * 8.));
    }
    if (heat > 0.) {
      float d = distance(local, site), reach = .12 + 2.3 * heat * heat;
      // Cracks open from where the beam bores in, until light comes out on every side.
      float crack = 1. - smoothstep(.0, .05 + .1 * heat, abs(noise(q * .85 + 3.)) + .6 * abs(noise(q * 2.3)) * (1. - .6 * heat));
      float far = 1. - smoothstep(reach * .55, reach, d);
      glow += vec3(3.4, 1.05, .22) * crack * far * (.3 + 1.9 * heat);
      glow += vec3(5., 2.6, 1.1) * exp(-d * d / (.006 + .03 * heat)) * min(1., heat * 9.);
    }
    float day = max(0., dot(normal, sun)) * smoothstep(-.12, .12, dot(normalize(n), sun));
    gl_FragColor = vec4(rock * light * (day * 3.1 + .012) + glow, 1.);
  }`

function rock() {
  const uniforms = { sun: { value: new Vector3(1, 0, 0) }, light: { value: new Vector3(1, 1, 1) }, heat: { value: 0 }, site: { value: new Vector3() }, pits: { value: Array.from({ length: 4 }, () => new Vector4()) } }
  const material = paint({ uniforms, fragmentShader: GROUND, vertexShader: `
    varying vec3 local, n;
    varying float tone;
    void main() {
      #ifdef USE_INSTANCING
        vec4 at = instanceMatrix * vec4(position, 1.);
        n = mat3(instanceMatrix) * normal;
        tone = fract(float(gl_InstanceID) * .618);
      #else
        vec4 at = vec4(position, 1.);
        n = normal;
        tone = .5;
      #endif
      local = at.xyz;
      n = normalize(n);
      gl_Position = projectionMatrix * modelViewMatrix * at;
    }` })
  const body = new Mesh(lump(QUEST ? 26 : 44), material)
  // Boulders everywhere, a few of them as large as houses.
  const count = QUEST ? 260 : 620, boulders = new InstancedMesh(lump(QUEST ? 2 : 4, 3), material, count)
  const matrix = new Matrix4(), turn = new Quaternion(), out = new Vector3(), size = new Vector3()
  for (let i = 0; i < count; i++) {
    const y = 1 - 2 * lot(i, 11), a = 2 * Math.PI * lot(i, 12), r = Math.sqrt(1 - y * y), big = 0.012 + 0.11 * lot(i, 13) ** 7 + 0.03 * lot(i, 14) ** 3
    out.set(r * Math.cos(a), y, r * Math.sin(a))
    out.multiplyScalar(shape(out.x, out.y, out.z) - 0.25 * big)
    turn.set(lot(i, 15) - 0.5, lot(i, 16) - 0.5, lot(i, 17) - 0.5, lot(i, 18) - 0.5).normalize()
    boulders.setMatrixAt(i, matrix.compose(out, turn, size.set(1, 0.6 + 0.4 * lot(i, 19), 0.7 + 0.4 * lot(i, 20)).multiplyScalar(big)))
  }
  const group = new Group()
  group.add(body, boulders)
  return { group, body, boulders, uniforms }
}

/** What an impactor throws out: a hollow cone of dust and chips that keeps on widening. One unit is a kilometre. */
function spray() {
  let seed = 40503
  const data = new Float32Array((QUEST ? 2400 : 12000) * 3)
  for (let i = 0; i < data.length; i++) data[i] = (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296
  const uniforms = { age: { value: 0 }, axis: { value: new Vector3() }, from: { value: new Vector3() }, light: { value: new Vector3() }, pixel: { value: 1 }, all: { value: 0 } }
  const points = new Points(new BufferGeometry().setAttribute('position', new BufferAttribute(data, 3)), paint({
    ...additive, uniforms,
    vertexShader: `
      uniform float age, pixel, all;
      uniform vec3 axis, from, light;
      varying vec3 tint;
      void main() {
        vec3 side = normalize(cross(axis, abs(axis.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), other = cross(axis, side);
        float a = position.x * 6.2831853, quick = pow(position.z, 2.4);
        // Strings of clods, as DART's picture of Dimorphos showed.
        a += .09 * sin(a * 17.) + .05 * sin(a * 41.);
        float lean = mix(.68, .98, position.y * position.y);
        vec3 dir = axis * cos(lean) + (side * cos(a) + other * sin(a)) * sin(lean);
        float y = 2. * position.y - 1.;
        dir = mix(dir, vec3(sqrt(1. - y * y) * cos(a), y, sqrt(1. - y * y) * sin(a)), all);
        float speed = mix(.004, mix(.16, .05, all), quick), t = max(0., age - .5 * all * position.y);
        vec4 p = modelViewMatrix * vec4(from + dir * (speed * t + .002 + .13 * all), 1.);
        gl_Position = projectionMatrix * p;
        float coarse = pow(fract(position.y * 917.), 5.), screen = length(modelViewMatrix[1].xyz) * projectionMatrix[1].y / max(-p.z, 1e-12);
        gl_PointSize = clamp((.0006 + .0026 * coarse) * screen * 600. * pixel, 1.2 * pixel, 5. * pixel);
        float hot = exp(-t * 2.2);
        tint = (light * vec3(.3, .26, .22) * (.35 + 1.4 * coarse) / (1. + .03 * t) + vec3(3., 1.2, .36) * hot) * (1. - smoothstep(45., 110., t)) * smoothstep(0., .04, t);
      }`,
    fragmentShader: `
      varying vec3 tint;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        gl_FragColor = vec4(tint * exp(-3.2 * dot(p, p)), 1.);
      }`,
  }))
  points.frustumCulled = false
  points.renderOrder = 5
  return { points, uniforms }
}

/** The pieces after the breakup, and the same pieces as they come in over Earth. */
function shards() {
  const uniforms = { sun: { value: new Vector3() }, light: { value: new Vector3() }, hot: { value: 0 } }
  const mesh = new InstancedMesh(chunk(QUEST ? 5 : 12), paint({
    uniforms,
    vertexShader: `
      varying vec3 local, n;
      varying float tone;
      void main() {
        tone = float(gl_InstanceID);
        local = position + tone * 3.7;
        n = normalize(mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: noiseGlsl + `
      uniform vec3 sun, light;
      uniform float hot;
      varying vec3 local, n;
      varying float tone;
      void main() {
        vec3 normal = normalize(n + .32 * vec3(noise(local * 5.), noise(local * 5. + 7.), noise(local * 5. + 19.)));
        float fresh = smoothstep(-.1, .5, noise(local * .9)), seam = 1. - smoothstep(0., .16, abs(noise(local * 2.2)));
        vec3 rock = mix(vec3(.085, .074, .066), vec3(.19, .165, .14), fresh) * (1. + .4 * noise(local * 11.));
        gl_FragColor = vec4(rock * light * (3.1 * max(0., dot(normal, sun)) + .012) + vec3(3., .75, .12) * hot * seam * (.4 + fresh), 1.);
      }`,
  }), PARTS + RUBBLE)
  mesh.frustumCulled = false
  return { mesh, uniforms }
}

/** Trails of fire through the air, one narrow ribbon each. Kilometres from the middle of Earth. */
function trails() {
  const geometry = new PlaneGeometry(1, 2, 24, 1)
  const ends = new InstancedBufferAttribute(new Float32Array(STRIKES * 3), 3), fire = new InstancedBufferAttribute(new Float32Array(STRIKES * 3), 3)
  geometry.setAttribute('end', ends)
  geometry.setAttribute('fire', fire) // share of the way that is done, width in km and seconds since the fall ended
  const mesh = new InstancedMesh(geometry, paint({
    ...additive, side: DoubleSide,
    vertexShader: `
      attribute vec3 end, fire;
      varying vec2 at;
      varying float done, past;
      void main() {
        vec3 start = instanceMatrix[3].xyz;
        float share = uv.x * fire.x;
        at = vec2(uv.x, position.y);
        done = fire.x;
        past = fire.z;
        vec4 p = modelViewMatrix * vec4(mix(start, end, share), 1.);
        vec3 way = mat3(modelViewMatrix) * (end - start), side = normalize(cross(way, p.xyz));
        // The head is the brightest and widest. What is left behind drifts apart.
        float wide = fire.y * (.25 + .75 * pow(uv.x, 3.) + .22 * past);
        p.xyz += side * max(wide * length(modelViewMatrix[0].xyz), -p.z * .0011) * position.y;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: noiseGlsl + `
      varying vec2 at;
      varying float done, past;
      void main() {
        float core = exp(-7. * at.y * at.y), head = pow(at.x, 5.), smoke = .5 + .5 * noise(vec3(at.x * 26., at.y * 2., past * .3));
        vec3 glow = mix(vec3(1.1, .34, .1), vec3(5., 4.1, 3.), head) * (core + .25 * (1. - at.y * at.y)) * (.25 + 2.6 * head);
        gl_FragColor = vec4(glow * step(1e-4, done) * exp(-past * mix(.8, .12, smoke)) * mix(1., smoke, smoothstep(0., 3., past)), 1.);
      }`,
  }), STRIKES)
  mesh.frustumCulled = false
  mesh.renderOrder = 6
  return { mesh, ends, fire }
}

/** The ground around a strike: glowing rock, a wall of dust on its way out, and the front of the blast ahead of it. */
function scars() {
  const geometry = new RingGeometry(0, 1, 48, 24), state = new InstancedBufferAttribute(new Float32Array(STRIKES * 3), 3)
  geometry.setAttribute('state', state) // seconds since the strike, size of its fire in km, kilometres across the disc
  const sun = { value: new Vector3() }
  const mesh = new InstancedMesh(geometry, paint({
    ...veil, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -40, uniforms: { sun },
    vertexShader: `
      attribute vec3 state;
      varying vec2 at;
      varying vec3 info, up;
      void main() {
        at = position.xy * state.z;
        info = state;
        // Wrap the disc around the globe.
        float r = length(at), bend = r / 6371.;
        vec3 p = vec3(at * (r > 0. ? sin(bend) / bend : 1.), 6371. * (cos(bend) - 1.) + .4);
        up = normalize(instanceMatrix[2].xyz);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.);
      }`,
    fragmentShader: noiseGlsl + `
      uniform vec3 sun;
      varying vec2 at;
      varying vec3 info, up;
      void main() {
        float age = info.x, fire = info.y, r = length(at), day = .03 + .9 * max(0., dot(up, sun));
        vec3 q = vec3(at / fire * 2.2, age * .02);
        float rough = fbm(q, 4);
        // The dust runs out with the wind behind the blast and slows down.
        float front = fire * (1.2 + 2.9 * (1. - exp(-age / 30.))), edge = r + rough * fire * .55;
        float dust = (1. - smoothstep(front * .86, front, edge)) * smoothstep(0., 1.2, age) * (.66 + .34 * noise(q * 3.));
        float heat = exp(-age / (18. + 30. * (.5 + rough)));
        float pool = exp(-r * r / (fire * fire * .35));
        vec3 glow = vec3(6., 2.3, .5) * pool * heat * (1. + .8 * rough) + vec3(1.6, .42, .07) * exp(-r * r / (fire * fire * 2.2)) * exp(-age / 9.);
        // The blast itself, seen as a ring of cloud that forms and clears again.
        float blast = .34 * age + fire * .8, ring = exp(-square((r - blast) / (.9 + .035 * blast))) * smoothstep(1., 5., age) * exp(-age / 70.) * .55;
        float late = 1. - smoothstep(600., 880., age), cover = clamp(dust * .93 + ring, 0., 1.) * (1. - smoothstep(info.z * .86, info.z, r)) * late;
        vec3 brown = vec3(.34, .26, .19) * (.75 + .5 * rough);
        gl_FragColor = vec4((brown * dust + vec3(.8) * ring) * day * late + glow, cover);
      }`.replaceAll('square(', 'sq(').replace('uniform vec3 sun;', 'uniform vec3 sun;\n      float sq(float x) { return x * x; }'),
  }), STRIKES)
  mesh.frustumCulled = false
  mesh.renderOrder = 3
  return { mesh, state, sun }
}

/** Clouds that rise from a strike. Light is followed through each of them in small steps, so they have a near and a far side. */
function clouds() {
  // A box around the cloud, 1 high and with its foot at the origin.
  const geometry = new BoxGeometry(1.5, 1.06, 1.5).translate(0, 0.5, 0), state = new InstancedBufferAttribute(new Float32Array(STRIKES * 4), 4)
  geometry.setAttribute('state', state) // seconds, height now in km, seed, and 1 where it burst in the air
  const sun = { value: new Vector3() }
  const mesh = new InstancedMesh(geometry, paint({
    ...veil, uniforms: { sun }, defines: { STEPS: QUEST ? 14 : 40 },
    vertexShader: `
      attribute vec4 state;
      uniform vec3 sun;
      varying vec3 at, eye, toSun;
      varying vec4 info;
      void main() {
        info = state;
        at = position;
        mat3 turn = mat3(instanceMatrix);
        vec3 from = (inverse(modelViewMatrix) * vec4(0., 0., 0., 1.)).xyz - instanceMatrix[3].xyz;
        eye = from * turn / state.y;
        toSun = sun * turn;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(instanceMatrix[3].xyz + turn * position * state.y, 1.);
      }`,
    fragmentShader: noiseGlsl + `
      varying vec3 at, eye, toSun;
      varying vec4 info;
      float past;
      /** How thick the cloud is, and how near the hot heart of it. */
      vec2 cloud(vec3 p) {
        float r = length(p.xz), t = 1. - exp(-past / 24.);
        vec3 q = p * 6.5 - vec3(0., past * .05, 0.) + info.z;
        float n = noise(q);
      #ifndef LEAN
        n += .5 * noise(q * 2.2 + n) + .25 * noise(q * 4.7);
      #else
        n *= 1.5;
      #endif
        // The head rolls outwards as it climbs, around a ring rather than a ball.
        float high = mix(.42, .76, t), wide = mix(.16, .33, t);
        vec2 ring = vec2((r - wide * .45) / (wide * .62), (p.y - high) / mix(.2, .14, t));
        float head = 1. - length(ring);
        float stem = 1. - r / (.055 + .05 * t + .16 * exp(-p.y * 9.)) - 6. * max(0., p.y - high);
        float skirt = 1. - length(vec2((r - .2 - .26 * t) / (.15 + .05 * t), (p.y - .02) / (.05 + .05 * t)));
        float fallen = .8 - abs(r - .06 - p.y * .8) / .05 - 3. * max(0., p.y - .12) - past / 26.;
        float burst = 1. - length(p - vec3(0., .5, 0.)) / (.2 + .2 * t);
        float thick = mix(max(max(head, stem), max(skirt, fallen)), burst, info.w);
        return vec2(smoothstep(.04, .5, thick + .55 * n), clamp(max(head, mix(stem * .7, burst, info.w)) + .35 * n, 0., 1.));
      }
      void main() {
        past = info.x;
        vec3 d = normalize(at - eye), a = (vec3(-.75, -.03, -.75) - eye) / d, b = (vec3(.75, 1.03, .75) - eye) / d, low = min(a, b), top = max(a, b);
        float near = max(0., max(low.x, max(low.y, low.z))), far = min(top.x, min(top.y, top.z));
        // Nothing under the ground.
        if (d.y < 0.) far = min(far, (-.004 - eye.y) / d.y);
        if (far <= near) discard;
        float stride = (far - near) / float(STEPS), jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        float through = 1., day = smoothstep(-.1, .3, toSun.y), fade = smoothstep(0., .6, past) * (1. - smoothstep(420., 800., past));
        vec3 sum = vec3(0.);
        for (int i = 0; i < STEPS; i++) {
          vec3 p = eye + d * (near + stride * (float(i) + jitter));
          vec2 c = cloud(p);
          if (c.x < .01) continue;
          float shade = exp(-2.6 * cloud(p + toSun * .07).x);
          vec3 dust = mix(vec3(.36, .27, .2), vec3(.8, .74, .68), smoothstep(.25, .8, p.y)) * (vec3(1.5, 1.3, 1.08) * shade * (.06 + day) + vec3(.1, .13, .18) * (.15 + day));
          float t = c.y * exp(-past / 26.) * 1.5;
          vec3 fire = vec3(7., 2.2, .42) * t * t + vec3(5., 4., 2.6) * pow(t, 5.);
          float stop = 1. - exp(-c.x * stride * 26.);
          sum += through * stop * (dust + fire);
          through *= 1. - stop;
          if (through < .03) break;
        }
        gl_FragColor = vec4(sum, 1. - through) * fade;
      }`,
  }), STRIKES)
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  return { mesh, state, sun }
}

const at = new Vector3(), to = new Vector3(), way = new Vector3(), sun = new Vector3(), site = new Vector3()
const inverse = new Quaternion(), turn = new Quaternion(), ground = new Quaternion(), matrix = new Matrix4(), size = new Vector3()
const east = new Vector3(), north = new Vector3(), pole = new Vector3(0, 1, 0)
const white = new Color(2.4, 2.1, 1.8), amber = new Color(2.6, 1.05, 0.3), pearl = new Color(2.6, 4.2, 4.8), coral = new Color(3.4, 0.75, 0.3), glint = new Color(1, 0.94, 0.86)

interface Strike { ut: number; seed: number; site: Vector3; from: Vector3; metres: number; fire: number; air: boolean }

/** The asteroid on course for Earth, what is done to it, and what comes down in the end. */
export class DefenseView {
  readonly group = new Group()
  private readonly rock = rock()
  private readonly beam = lance()
  private readonly glows = flares(3 * STRIKES + 6)
  private readonly chips = spray()
  private readonly shards = shards()
  /** kilometres from the middle of Earth, in the scene's axes */
  private readonly fall = new Group()
  private readonly trails = trails()
  private readonly scars = scars()
  private readonly clouds = clouds()
  private time = 0
  private power = 0
  private head = 0
  private strikes: Strike[] = []
  private known = ''
  /** where each impactor dug into the rock, which has turned since */
  private readonly pits = new WeakMap<object, Vector3>()

  constructor() {
    this.fall.add(this.scars.mesh, this.clouds.mesh, this.trails.mesh)
    this.group.add(this.rock.group, this.shards.mesh, this.chips.points, this.beam, this.glows.mesh, this.fall)
  }

  hide() { this.group.visible = false }

  update(stage: Stage, world: World, defense: Defense, pixel: number, dt: number) {
    const { rig } = stage, ship = rig.ship!, threat = defense.body!
    const place = (km: Vector3, out: Vector3) => out.copy(km).multiplyScalar(UNIT).sub(rig.target)
    if (ship.paused) dt = 0
    this.time += dt
    this.group.visible = true
    this.glows.begin()
    const range = threat.range(ship), key = lightsAt(world, threat.position)[0], light = key ? 1.15 * key.intensity : 0
    if (key) sun.subVectors(key.source.position, threat.position).normalize()
    turn.setFromAxisAngle(pole, this.time * TURN)

    // --- the rock ---
    const { rock, shards, chips } = this, whole = !defense.broken || defense.replay, close = range < 400 && !(threat.course.hit && world.ut >= threat.course.hit)
    rock.group.visible = close && whole
    if (close && whole) {
      place(threat.position, rock.group.position)
      rock.group.scale.setScalar(RADIUS * UNIT)
      rock.group.quaternion.copy(turn)
      rock.boulders.visible = range < 30
      const { uniforms } = rock
      inverse.copy(turn).invert()
      uniforms.sun.value.copy(sun).applyQuaternion(inverse)
      uniforms.light.value.setScalar(light)
      uniforms.heat.value = defense.heat
      if (defense.burning) uniforms.site.value.subVectors(ship.position, threat.position).normalize().applyQuaternion(inverse)
      const on = uniforms.site.value
      if (defense.burning) on.multiplyScalar(shape(on.x, on.y, on.z))
      uniforms.pits.value.forEach((pit, i) => {
        const strike = defense.strikes[i]
        pit.w = strike && !defense.replay ? strike.age + 0.01 : 0
        if (!strike) return
        let spot = this.pits.get(strike)
        if (!spot) {
          spot = strike.at.clone().applyQuaternion(ground.setFromAxisAngle(pole, (strike.age - this.time) * TURN))
          this.pits.set(strike, spot.multiplyScalar(shape(spot.x, spot.y, spot.z)))
        }
        pit.set(spot.x, spot.y, spot.z, pit.w)
      })
    }

    // --- impactors ---
    const last = defense.strikes.at(-1), fresh = last && last.age < 110 && !defense.replay, blown = defense.since < 110
    chips.points.visible = close && !!(fresh || blown)
    if (chips.points.visible) {
      place(threat.position, chips.points.position)
      chips.points.scale.setScalar(UNIT)
      const u = chips.uniforms
      u.age.value = blown ? defense.since : last!.age
      u.all.value = +blown
      // The ground it came from turns on meanwhile, but what flies does not.
      u.axis.value.copy(blown ? pole : last!.at)
      u.from.value.copy(u.axis.value).multiplyScalar(blown ? 0 : RADIUS)
      u.light.value.setScalar(light)
      u.pixel.value = pixel
    }
    if (defense.shot && close) {
      const left = FLIGHT - defense.shot.age, { way: push } = defense.shot
      way.copy(threat.velocity).normalize().multiplyScalar(-push)
      if (left < 1.1) {
        // It covers the last 12 km in a second.
        at.copy(way).multiplyScalar(12 * left + RADIUS).add(threat.position)
        place(at, at)
        this.glows.draw(at, Math.max(0.02 * UNIT, at.distanceTo(rig.eye) * 0.012), white, 1.2, 0.05)
      }
    }
    if (fresh && last!.age < 3) {
      at.copy(chips.uniforms.from.value).multiplyScalar(1.05).add(threat.position)
      place(at, at)
      const t = last!.age
      this.glows.draw(at, (0.03 + 0.15 * (1 - Math.exp(-6 * t))) * UNIT, white, 1.3 * Math.exp(-4 * t), 0.3)
      this.glows.draw(at, (0.07 + 0.2 * t) * UNIT, amber, 0.5 * Math.exp(-1.8 * t), 0.3)
    }

    // --- the lance ---
    this.power = damp(this.power, defense.burning && defense.ahead(ship) ? 1 : 0, defense.burning ? 9 : 5, dt)
    this.head = defense.burning ? Math.min(1, this.head + dt * 1.9) : 0
    this.beam.visible = this.power > 0.01 && whole
    if (this.beam.visible) {
      const u = this.beam.material.uniforms, { localKm } = rig, from = at.copy(rig.observer), h = ship.external ? rig.hullScale : 1
      if (ship.external) from.add(to.copy(rig.hullOffset).applyQuaternion(ship.view).multiplyScalar(localKm))
      from.add(to.set(0, ship.external ? -0.06 * h : -0.62, ship.external ? -0.62 * h : -1.5).applyQuaternion(ship.attitude).multiplyScalar(localKm))
      to.subVectors(from, threat.position).setLength(RADIUS * 0.98).add(threat.position)
      const reach = from.distanceTo(to), start = 0.03 * localKm
      place(from, u.from!.value)
      place(to, u.to!.value)
      u.width!.value.set(start * UNIT, Math.max(start, 0.005) * UNIT, 0)
      u.reach!.value = Math.max(1, reach / (4 * localKm))
      u.head!.value = smoothstep(this.head, 0, 1)
      u.power!.value = this.power
      u.time!.value = this.time
      u.core!.value.copy(pearl)
      u.strand!.value.copy(coral)
      const lit = this.power * smoothstep(this.head, 0.8, 1)
      place(to, to)
      this.glows.draw(to, (0.06 + 0.05 * defense.heat) * UNIT, white, lit * 1.3, 0.6)
      this.glows.draw(to, (0.2 + 0.2 * defense.heat) * UNIT, amber, lit * 0.5, 0.6)
    }

    // --- its pieces ---
    shards.mesh.visible = close && !whole
    if (shards.mesh.visible) {
      // Side by side at first, and then apart by metres per second.
      const seconds = (world.ut - defense.broken!.ut) * SECONDS_PER_DAY, first = defense.shards[0]!
      place(threat.position, shards.mesh.position)
      shards.mesh.scale.setScalar(UNIT)
      shards.uniforms.sun.value.copy(sun)
      shards.uniforms.light.value.setScalar(light)
      shards.uniforms.hot.value = Math.exp(-defense.since / 9)
      let count = 0
      defense.shards.forEach(({ metres, kick }, i) => {
        at.copy(kick).sub(first.kick).multiplyScalar(seconds)
        if (i) at.addScaledVector(to.copy(kick).normalize(), RADIUS * 0.72)
        if (at.length() > 500) return
        turn.setFromAxisAngle(to.set(lot(i, 31) - 0.5, lot(i, 32) - 0.5, lot(i, 33) - 0.5).normalize(), (0.01 + 0.09 * lot(i, 34) * (ROCK.metres / metres) ** 0.5) * this.time + i)
        size.set(1, 0.72 + 0.2 * lot(i, 35), 0.85).multiplyScalar(metres / 2000)
        shards.mesh.setMatrixAt(count++, matrix.compose(at, turn, size))
      })
      // Loose boulders fill the space between them, and the quickest soon leave.
      for (let i = 0; i < RUBBLE; i++) {
        const y = 1 - 2 * lot(i, 51), a = 2 * Math.PI * lot(i, 52), r = Math.sqrt(1 - y * y), metres = 7 + 34 * lot(i, 53) ** 4
        at.set(r * Math.cos(a), y, r * Math.sin(a)).multiplyScalar(RADIUS * (0.25 + 0.85 * lot(i, 54)) + seconds * (0.0012 + 0.011 * lot(i, 55) ** 2))
        if (at.length() > 40) continue
        turn.setFromAxisAngle(to.set(lot(i, 56) - 0.5, lot(i, 57) - 0.5, lot(i, 58) - 0.5).normalize(), (0.1 + 0.5 * lot(i, 59)) * this.time + i)
        shards.mesh.setMatrixAt(count++, matrix.compose(at, turn, size.set(1, 0.7, 0.85).multiplyScalar(metres / 2000)))
      }
      shards.mesh.count = count
      shards.mesh.instanceMatrix.needsUpdate = true
      if (defense.since < 6) {
        place(threat.position, at)
        this.glows.draw(at, (0.2 + 0.3 * (1 - Math.exp(-2.5 * defense.since))) * UNIT, white, 0.8 * smoothstep(defense.since, 0, 0.25) * Math.exp(-1.5 * defense.since), 0.3)
        this.glows.draw(at, (0.35 + 0.1 * defense.since) * UNIT, amber, 0.5 * Math.exp(-0.7 * defense.since), 0.3)
      }
    }
    this.meet(stage, world, defense, place)
    this.glows.end()
  }

  /** Work out once where everything comes down. */
  private list(pieces: Piece[]) {
    this.strikes = pieces.filter(({ course }) => course.hit).map(({ course, metres }) => {
      const ut = course.hit!, from = new Vector3(), place = course.fromEarth(ut, new Vector3(), from), speed = from.length()
      const spin = groundAt(ut, ground).invert(), energy = yieldOf(metres, speed)
      return { ut, metres, site: place.normalize().applyQuaternion(spin), from: from.normalize().negate().applyQuaternion(spin), fire: clamp(1.5 * Math.cbrt(energy), 1.5, 20), air: metres < AIRBURST }
    }).sort((one, two) => one.ut - two.ut).map((strike, i) => ({ ...strike, seed: i * 7.3 }))
  }

  private inside = false

  /** The fall through the air and what it leaves behind. Everything follows from the date alone. */
  private meet(stage: Stage, world: World, defense: Defense, place: (km: Vector3, out: Vector3) => Vector3) {
    const earth = world.get('earth'), { shown } = defense, key = [defense.replay, shown.length, shown[0]!.near.ut].join()
    if (this.known !== key) {
      this.known = key
      this.list(shown)
    }
    const { trails, scars, clouds } = this, now = world.ut
    const near = this.strikes.filter(({ ut }) => (now - ut) * SECONDS_PER_DAY > -90 && (now - ut) * SECONDS_PER_DAY < 900)
    this.fall.visible = near.length > 0 && stage.get('earth').pixels > 20
    if (!this.fall.visible) return
    place(earth.position, this.fall.position)
    this.fall.scale.setScalar(UNIT)
    this.inside = false
    const light = way.subVectors(world.get('sun').position, earth.position).normalize()
    scars.sun.value.copy(light)
    clouds.sun.value.copy(light)
    near.forEach((strike, i) => {
      const age = (now - strike.ut) * SECONDS_PER_DAY, { fire, metres } = strike
      site.copy(strike.site).applyQuaternion(earth.spin)
      east.copy(strike.from).applyQuaternion(earth.spin)
      const land = level(strike.site.y), floor = land + (strike.air ? 14 : 0), steep = Math.max(0.15, east.dot(site)), length = (AIR - (strike.air ? 14 : 0)) / steep, seconds = length / 17
      const done = clamp(1 + age / seconds, 0, 1)
      at.copy(site).multiplyScalar(floor)
      matrix.makeTranslation(to.copy(at).addScaledVector(east, length))
      trails.mesh.setMatrixAt(i, matrix)
      trails.ends.setXYZ(i, at.x, at.y, at.z)
      trails.fire.setXYZ(i, done, 0.6 + fire * 0.22, Math.max(0, age))
      // A point of sunlight until it meets the air, and a ball of fire after that.
      to.copy(at).addScaledVector(east, age < 0 ? -age * 17 : 0).add(earth.position)
      place(to, to)
      const apart = to.distanceTo(stage.rig.eye) / UNIT
      if (age < 0) {
        const burning = smoothstep(done, 0, 0.5)
        this.glows.draw(to, Math.max(apart * 0.006, fire * (0.5 + 1.6 * burning)) * UNIT, burning ? white : glint, 0.35 + 1.4 * burning * Math.cbrt(metres / 100), 0.1)
      } else if (age < 25) {
        // The ball of fire on the way down becomes the flash. Half way to the eye, and no larger than this, its glow clears the ground.
        if (age < 0.3) this.glows.draw(to, Math.max(apart * 0.006, fire * 2.1) * UNIT, white, (0.35 + 1.4 * Math.cbrt(metres / 100)) * (1 - smoothstep(age, 0, 0.3)), 0.1)
        this.glows.draw(to, Math.min(apart * 0.15, fire * (2 + 6 * Math.exp(-age * 0.9))) * UNIT, white, (calm.matches ? 0.6 : 1.3) * smoothstep(age, 0, 0.3) * Math.exp(-age * 0.75), 4)
        this.glows.draw(to, Math.min(apart * 0.16, fire * (5 + 5 * Math.exp(-age / 6))) * UNIT, amber, 0.7 * smoothstep(age, 0, 0.3) * Math.exp(-age / 6), 4)
      }
      // A disc on the ground, with its third axis straight up.
      north.crossVectors(site, Math.abs(site.y) < 0.9 ? pole : way.set(1, 0, 0)).normalize()
      east.crossVectors(north, site)
      const after = Math.max(0, age), wide = age < 0 || strike.air ? 0.001 : fire * 5 + 0.36 * after
      at.copy(site).multiplyScalar(land + 1.5)
      scars.mesh.setMatrixAt(i, matrix.makeBasis(north, east, site).setPosition(at))
      scars.state.setXYZ(i, after, fire, Math.min(260, wide))
      const high = fire * (strike.air ? 3 : 2.4 + 10 * (1 - Math.exp(-after / 30)))
      at.copy(site).multiplyScalar(strike.air ? floor - high / 2 : land)
      // Draw the near walls of the box around a cloud, or the far ones from within.
      if (age > 0 && to.copy(at).addScaledVector(site, high / 2).add(earth.position).distanceTo(stage.rig.ship!.position) < high) this.inside = true
      clouds.mesh.setMatrixAt(i, matrix.makeBasis(north, site, east).setPosition(at))
      clouds.state.setXYZW(i, after, age < 0 ? 0.0001 : high, strike.seed, +strike.air)
    })
    clouds.mesh.material.side = this.inside ? BackSide : FrontSide
    for (const { mesh } of [trails, scars, clouds]) {
      mesh.count = near.length
      mesh.instanceMatrix.needsUpdate = true
    }
    for (const attribute of [trails.ends, trails.fire, scars.state, clouds.state]) attribute.needsUpdate = true
  }
}
